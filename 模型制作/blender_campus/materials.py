"""Photorealistic procedural PBR material library for a Taisho-era coastal Tohoku high school."""

import bpy


def _get_bsdf_and_out(mat: bpy.types.Material):
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    if out is None:
        out = nt.nodes.new("ShaderNodeOutputMaterial")
    if not out.inputs["Surface"].is_linked:
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return nt, bsdf, out


def _set(node, name: str, val) -> None:
    s = node.inputs.get(name)
    if s is not None:
        s.default_value = val


def _mix_color(nt, blend_type: str, fac, col_a, col_b):
    """Blender 5.3 ShaderNodeMix wrapper for RGBA blending."""
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = blend_type
    if isinstance(fac, (int, float)):
        mix.inputs[0].default_value = fac
    else:
        nt.links.new(fac, mix.inputs[0])
    if isinstance(col_a, tuple):
        mix.inputs[6].default_value = col_a
    else:
        nt.links.new(col_a, mix.inputs[6])
    if isinstance(col_b, tuple):
        mix.inputs[7].default_value = col_b
    else:
        nt.links.new(col_b, mix.inputs[7])
    return mix.outputs[2]


def _map_range(nt, val_sock, in_min, in_max, out_min, out_max):
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = in_min
    mr.inputs["From Max"].default_value = in_max
    mr.inputs["To Min"].default_value = out_min
    mr.inputs["To Max"].default_value = out_max
    nt.links.new(val_sock, mr.inputs["Value"])
    return mr.outputs["Result"]


def _add_ao_darken(nt, color_sock, distance: float = 1.1, strength: float = 0.35):
    """Multiply realistic crevice ambient occlusion into Base Color."""
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = distance
    # Remap AO [0,1] -> [1-strength, 1.0] and multiply
    ao_factor = _map_range(nt, ao.outputs["AO"], 0.0, 1.0, 1.0 - strength, 1.0)
    return _mix_color(nt, "MULTIPLY", 1.0, color_sock, ao_factor)


def _add_triplanar_brick_tex(
    nt,
    vec_sock,
    col1,
    col2,
    mortar_col,
    scale=1.0,
    brick_w=0.25,
    row_h=0.085,
    mortar_sz=0.014,
    offset=0.5,
):
    """Create a clean Brick texture driven by UV or world coordinates."""
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = offset
    brick.inputs["Color1"].default_value = col1
    brick.inputs["Color2"].default_value = col2
    brick.inputs["Mortar"].default_value = mortar_col
    brick.inputs["Scale"].default_value = scale
    brick.inputs["Mortar Size"].default_value = mortar_sz
    brick.inputs["Mortar Smooth"].default_value = 0.15
    brick.inputs["Brick Width"].default_value = brick_w
    brick.inputs["Row Height"].default_value = row_h
    nt.links.new(vec_sock, brick.inputs["Vector"])
    return brick


def _build_brick_material(
    mat: bpy.types.Material,
    col1,
    col2,
    mortar_col,
    brick_w=0.24,
    row_h=0.08,
    mortar_sz=0.013,
    weather_col=(0.14, 0.09, 0.07, 1.0),
    bump_strength=0.38,
    rough_range=(0.72, 0.92),
):
    """Photorealistic weathered Taisho red brick (赤レンガ) or ashlar masonry."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    # Use UV (our mesh_utils generates world-proportional box UVs at 0.25 scale -> 4m per UV unit)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (4.0, 4.0, 4.0)
    nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

    brick = _add_triplanar_brick_tex(
        nt, mapping.outputs["Vector"], col1, col2, mortar_col, scale=1.0, brick_w=brick_w, row_h=row_h, mortar_sz=mortar_sz
    )

    # Macro coastal weathering streaks & moss/soot mottling in Object space
    n_macro = nt.nodes.new("ShaderNodeTexNoise")
    n_macro.inputs["Scale"].default_value = 0.28
    n_macro.inputs["Detail"].default_value = 6.0
    n_macro.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], n_macro.inputs["Vector"])

    n_micro = nt.nodes.new("ShaderNodeTexNoise")
    n_micro.inputs["Scale"].default_value = 18.0
    n_micro.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n_micro.inputs["Vector"])

    w_fac = _map_range(nt, n_macro.outputs["Fac"], 0.35, 0.78, 0.0, 0.38)
    col_weathered = _mix_color(nt, "MIX", w_fac, brick.outputs["Color"], weather_col)
    col_final = _add_ao_darken(nt, col_weathered, distance=1.4, strength=0.38)
    nt.links.new(col_final, bsdf.inputs["Base Color"])

    rough_sock = _map_range(nt, n_macro.outputs["Fac"], 0.2, 0.8, rough_range[0], rough_range[1])
    nt.links.new(rough_sock, bsdf.inputs["Roughness"])

    # Dual-stage bump: mortar grooves + clay micro grain
    b_micro = nt.nodes.new("ShaderNodeBump")
    b_micro.inputs["Strength"].default_value = 0.14
    b_micro.inputs["Distance"].default_value = 0.008
    nt.links.new(n_micro.outputs["Fac"], b_micro.inputs["Height"])

    b_brick = nt.nodes.new("ShaderNodeBump")
    b_brick.inputs["Strength"].default_value = bump_strength
    b_brick.inputs["Distance"].default_value = 0.018
    nt.links.new(brick.outputs["Fac"], b_brick.inputs["Height"])
    nt.links.new(b_micro.outputs["Normal"], b_brick.inputs["Normal"])
    nt.links.new(b_brick.outputs["Normal"], bsdf.inputs["Normal"])


def _build_plaster_material(
    mat: bpy.types.Material,
    col_base,
    col_aged,
    rough_range=(0.74, 0.90),
    bump_str=0.10,
    ao_str=0.30,
):
    """Authentic Taisho hand-troweled Japanese lime plaster (漆喰) with subtle aging."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    n_macro = nt.nodes.new("ShaderNodeTexNoise")
    n_macro.inputs["Scale"].default_value = 0.22
    n_macro.inputs["Detail"].default_value = 5.0
    n_macro.inputs["Roughness"].default_value = 0.60
    nt.links.new(tc.outputs["Object"], n_macro.inputs["Vector"])

    n_fine = nt.nodes.new("ShaderNodeTexNoise")
    n_fine.inputs["Scale"].default_value = 14.0
    n_fine.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], n_fine.inputs["Vector"])

    fac = _map_range(nt, n_macro.outputs["Fac"], 0.30, 0.75, 0.0, 0.55)
    col = _mix_color(nt, "MIX", fac, col_base, col_aged)
    col = _add_ao_darken(nt, col, distance=1.3, strength=ao_str)
    nt.links.new(col, bsdf.inputs["Base Color"])

    rough = _map_range(nt, n_macro.outputs["Fac"], 0.25, 0.75, rough_range[0], rough_range[1])
    nt.links.new(rough, bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_str
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(n_fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _build_wood_material(
    mat: bpy.types.Material,
    col_light,
    col_dark,
    plank_w=1.8,
    plank_h=0.14,
    rough_range=(0.26, 0.48),
    coat=0.30,
    vertical=False,
    add_planks=True,
):
    """Realistic oiled Japanese cedar/cypress wood planks (飴色フローリング / 腰壁板張り)."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    # Wood grain stretched naturally along plank direction (fine subtle Japanese timber grain)
    mp_grain = nt.nodes.new("ShaderNodeMapping")
    mp_grain.inputs["Scale"].default_value = (0.7, 9.0, 0.7) if not vertical else (9.0, 9.0, 0.7)
    nt.links.new(tc.outputs["Object"], mp_grain.inputs["Vector"])

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.inputs["Scale"].default_value = 1.6
    wave.inputs["Distortion"].default_value = 2.1
    wave.inputs["Detail"].default_value = 4.0
    wave.inputs["Detail Scale"].default_value = 1.4
    nt.links.new(mp_grain.outputs["Vector"], wave.inputs["Vector"])

    wood_col = _mix_color(nt, "MIX", _map_range(nt, wave.outputs["Fac"], 0.15, 0.85, 0.20, 0.80), col_dark, col_light)

    bump_height = wave.outputs["Fac"]
    if add_planks:
        mp_uv = nt.nodes.new("ShaderNodeMapping")
        mp_uv.inputs["Scale"].default_value = (4.0, 4.0, 4.0)
        if vertical:
            mp_uv.inputs["Rotation"].default_value = (0.0, 0.0, 1.5708)
        nt.links.new(tc.outputs["UV"], mp_uv.inputs["Vector"])
        plank = _add_triplanar_brick_tex(
            nt,
            mp_uv.outputs["Vector"],
            (1.0, 1.0, 1.0, 1.0),
            (0.84, 0.80, 0.76, 1.0),
            (0.18, 0.12, 0.08, 1.0),
            scale=1.0,
            brick_w=plank_w,
            row_h=plank_h,
            mortar_sz=0.006,
            offset=0.38,
        )
        wood_col = _mix_color(nt, "MULTIPLY", 1.0, wood_col, plank.outputs["Color"])
        bump_height = plank.outputs["Fac"]

    wood_col = _add_ao_darken(nt, wood_col, distance=0.8, strength=0.28)
    nt.links.new(wood_col, bsdf.inputs["Base Color"])

    rough = _map_range(nt, wave.outputs["Fac"], 0.0, 1.0, rough_range[0], rough_range[1])
    nt.links.new(rough, bsdf.inputs["Roughness"])
    _set(bsdf, "Coat Weight", coat)
    _set(bsdf, "Coat Roughness", 0.18)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.16 if add_planks else 0.08
    bump.inputs["Distance"].default_value = 0.008
    nt.links.new(bump_height, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _build_kawara_roof_material(mat: bpy.types.Material):
    """Authentic Japanese smoked silver-charcoal clay roof tiles (燻し瓦 / Ibushi-Kawara)."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (4.0, 4.0, 4.0)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    # Tile grid courses
    brick = _add_triplanar_brick_tex(
        nt,
        mp.outputs["Vector"],
        (0.11, 0.12, 0.14, 1.0),
        (0.17, 0.19, 0.22, 1.0),
        (0.04, 0.045, 0.055, 1.0),
        scale=1.0,
        brick_w=0.30,
        row_h=0.34,
        mortar_sz=0.018,
        offset=0.0,
    )

    # Corrugated cylindrical tile ridges along slope
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 2.6
    wave.inputs["Distortion"].default_value = 0.2
    nt.links.new(mp.outputs["Vector"], wave.inputs["Vector"])

    # Subtle coastal moss / weathering patina
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.25
    noise.inputs["Detail"].default_value = 5.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    col = _mix_color(nt, "MIX", _map_range(nt, noise.outputs["Fac"], 0.35, 0.78, 0.0, 0.35), brick.outputs["Color"], (0.09, 0.11, 0.10, 1.0))
    col = _add_ao_darken(nt, col, distance=1.2, strength=0.35)
    nt.links.new(col, bsdf.inputs["Base Color"])

    _set(bsdf, "Metallic", 0.20)
    rough = _map_range(nt, noise.outputs["Fac"], 0.2, 0.8, 0.32, 0.58)
    nt.links.new(rough, bsdf.inputs["Roughness"])

    b1 = nt.nodes.new("ShaderNodeBump")
    b1.inputs["Strength"].default_value = 0.42
    b1.inputs["Distance"].default_value = 0.03
    nt.links.new(wave.outputs["Fac"], b1.inputs["Height"])

    b2 = nt.nodes.new("ShaderNodeBump")
    b2.inputs["Strength"].default_value = 0.35
    b2.inputs["Distance"].default_value = 0.02
    nt.links.new(brick.outputs["Fac"], b2.inputs["Height"])
    nt.links.new(b1.outputs["Normal"], b2.inputs["Normal"])
    nt.links.new(b2.outputs["Normal"], bsdf.inputs["Normal"])


def _build_copper_verdigris_material(mat: bpy.types.Material):
    """Taisho oxidized verdigris copper dome patina (緑青銅板)."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 0.75
    n1.inputs["Detail"].default_value = 7.0
    n1.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])

    col = _mix_color(
        nt,
        "MIX",
        _map_range(nt, n1.outputs["Fac"], 0.28, 0.72, 0.0, 1.0),
        (0.11, 0.22, 0.19, 1.0),
        (0.24, 0.46, 0.38, 1.0),
    )
    nt.links.new(col, bsdf.inputs["Base Color"])
    _set(bsdf, "Metallic", 0.58)
    nt.links.new(_map_range(nt, n1.outputs["Fac"], 0.2, 0.8, 0.30, 0.62), bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _build_coastal_landscape_material(mat: bpy.types.Material, col_a, col_b, col_c, scale=0.06, bump_str=0.22):
    """Natural mottled Tohoku coastal grass / hillside forest / aged ground."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    n_macro = nt.nodes.new("ShaderNodeTexNoise")
    n_macro.inputs["Scale"].default_value = scale
    n_macro.inputs["Detail"].default_value = 7.0
    n_macro.inputs["Roughness"].default_value = 0.68
    nt.links.new(tc.outputs["Object"], n_macro.inputs["Vector"])

    n_mid = nt.nodes.new("ShaderNodeTexNoise")
    n_mid.inputs["Scale"].default_value = scale * 9.0
    n_mid.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n_mid.inputs["Vector"])

    c1 = _mix_color(nt, "MIX", _map_range(nt, n_macro.outputs["Fac"], 0.25, 0.75, 0.0, 1.0), col_a, col_b)
    c2 = _mix_color(nt, "MIX", _map_range(nt, n_mid.outputs["Fac"], 0.35, 0.80, 0.0, 0.45), c1, col_c)
    nt.links.new(c2, bsdf.inputs["Base Color"])
    _set(bsdf, "Roughness", 0.92)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_str
    bump.inputs["Distance"].default_value = 0.05
    nt.links.new(n_mid.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _build_ocean_material(mat: bpy.types.Material):
    """Realistic Tohoku Pacific Ocean / Onagawa Bay water surface."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    n_swell = nt.nodes.new("ShaderNodeTexNoise")
    n_swell.inputs["Scale"].default_value = 0.08
    n_swell.inputs["Detail"].default_value = 6.0
    n_swell.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], n_swell.inputs["Vector"])

    n_ripple = nt.nodes.new("ShaderNodeTexNoise")
    n_ripple.inputs["Scale"].default_value = 0.55
    n_ripple.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n_ripple.inputs["Vector"])

    col = _mix_color(nt, "MIX", n_swell.outputs["Fac"], (0.015, 0.055, 0.095, 1.0), (0.035, 0.11, 0.16, 1.0))
    nt.links.new(col, bsdf.inputs["Base Color"])
    _set(bsdf, "Roughness", 0.07)
    _set(bsdf, "IOR", 1.333)
    _set(bsdf, "Coat Weight", 0.6)
    _set(bsdf, "Coat Roughness", 0.04)

    b1 = nt.nodes.new("ShaderNodeBump")
    b1.inputs["Strength"].default_value = 0.18
    b1.inputs["Distance"].default_value = 0.08
    nt.links.new(n_swell.outputs["Fac"], b1.inputs["Height"])

    b2 = nt.nodes.new("ShaderNodeBump")
    b2.inputs["Strength"].default_value = 0.10
    b2.inputs["Distance"].default_value = 0.02
    nt.links.new(n_ripple.outputs["Fac"], b2.inputs["Height"])
    nt.links.new(b1.outputs["Normal"], b2.inputs["Normal"])
    nt.links.new(b2.outputs["Normal"], bsdf.inputs["Normal"])


def _build_asphalt_material(mat: bpy.types.Material, base_dark, base_light):
    """Weathered Japanese coastal road asphalt with fine aggregate grain."""
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    n_wear = nt.nodes.new("ShaderNodeTexNoise")
    n_wear.inputs["Scale"].default_value = 0.25
    n_wear.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], n_wear.inputs["Vector"])

    n_grit = nt.nodes.new("ShaderNodeTexNoise")
    n_grit.inputs["Scale"].default_value = 35.0
    n_grit.inputs["Detail"].default_value = 10.0
    nt.links.new(tc.outputs["Object"], n_grit.inputs["Vector"])

    col = _mix_color(nt, "MIX", _map_range(nt, n_wear.outputs["Fac"], 0.25, 0.78, 0.0, 1.0), base_dark, base_light)
    nt.links.new(col, bsdf.inputs["Base Color"])
    nt.links.new(_map_range(nt, n_wear.outputs["Fac"], 0.2, 0.8, 0.72, 0.94), bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.20
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(n_grit.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _build_simple_pbr(
    mat: bpy.types.Material,
    color,
    roughness=0.5,
    metallic=0.0,
    ior=None,
    transmission=None,
    alpha=None,
    thin_wall=False,
    emission=None,
    emission_strength=0.0,
    noise_bump=None,
):
    nt, bsdf, _ = _get_bsdf_and_out(mat)
    _set(bsdf, "Base Color", color)
    _set(bsdf, "Roughness", roughness)
    _set(bsdf, "Metallic", metallic)
    if ior is not None:
        _set(bsdf, "IOR", ior)
    if transmission is not None:
        _set(bsdf, "Transmission Weight", transmission)
    if alpha is not None:
        _set(bsdf, "Alpha", alpha)
    if thin_wall:
        _set(bsdf, "Thin Wall", True)
    if emission is not None:
        _set(bsdf, "Emission Color", emission)
        _set(bsdf, "Emission Strength", emission_strength)
    if noise_bump is not None:
        scale, strength = noise_bump
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n = nt.nodes.new("ShaderNodeTexNoise")
        b = nt.nodes.new("ShaderNodeBump")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = 6.0
        b.inputs["Strength"].default_value = strength
        b.inputs["Distance"].default_value = 0.015
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
        nt.links.new(n.outputs["Fac"], b.inputs["Height"])
        nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])


# Registry of all material keys (preserving compatibility + adding rich Taisho/Tohoku materials)
ALL_MATERIAL_KEYS = [
    "ext_wall_cream",
    "ext_wall_accent",
    "ext_brick_warm",
    "concrete_plinth",
    "roof_membrane",
    "roof_metal_bluegray",
    "roof_tile_terracotta",
    "observatory_dome",
    "int_wall_white",
    "ceiling_white",
    "floor_wood_classroom",
    "floor_wood_gym",
    "floor_terrazzo",
    "floor_tile_wc",
    "floor_tatami",
    "frame_dark_alu",
    "metal_steel_light",
    "glass_window",
    "door_wood",
    "stair_tread",
    "site_grass",
    "pitch_turf_dark",
    "pitch_turf_light",
    "track_red",
    "road_asphalt",
    "road_curb",
    "marking_white",
    "courtyard_paver",
    "parking_asphalt",
    "tree_bark",
    "tree_foliage",
    "tree_foliage_autumn",
    "ocean_pacific",
    "mountain_forest",
    "wood_wainscot",
    "wood_beam",
    "lamp_milk_glass",
    "furn_desk_top",
    "furn_dark_wood",
    "furn_metal_leg",
    "furn_blackboard",
    "furn_fabric_blue",
    "furn_white_ceramic",
    "furn_book_accent",
    "furn_screen_dark",
    # Tiers 1-3 Expansion PBR Materials
    "sakura_blossom",
    "curtain_white",
    "stainless_steel",
    "brass_gold",
    "vending_red",
    "vending_blue",
    "green_felt",
    "velvet_purple",
    "leather_brown",
    "cork_board",
    "mirror_chrome",
    "screen_glow",
    "pond_water",
    "plant_leaf",
    "terracotta_pot",
    "court_blue",
]


def get_or_create_material(key: str) -> bpy.types.Material:
    """Create or retrieve a photorealistic Taisho-era Tohoku PBR material."""
    mat_name = f"Mat_{key}"
    existing = bpy.data.materials.get(mat_name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=mat_name)

    if key == "ext_wall_cream":
        # Aged Taisho lime plaster (漆喰) upper facade
        _build_plaster_material(mat, (0.76, 0.71, 0.62, 1.0), (0.58, 0.53, 0.45, 1.0), (0.72, 0.90), 0.12, 0.34)
    elif key == "ext_wall_accent":
        # Carved Tohoku stone belt courses, lintels, corner quoins
        _build_brick_material(
            mat,
            (0.56, 0.53, 0.47, 1.0),
            (0.49, 0.46, 0.41, 1.0),
            (0.32, 0.30, 0.27, 1.0),
            brick_w=0.65,
            row_h=0.30,
            mortar_sz=0.012,
            weather_col=(0.28, 0.27, 0.24, 1.0),
            bump_strength=0.28,
        )
    elif key == "ext_brick_warm":
        # Classic Taisho aged red brick (赤レンガ) with coastal salt-air weathering
        _build_brick_material(
            mat,
            (0.34, 0.11, 0.07, 1.0),
            (0.22, 0.07, 0.045, 1.0),
            (0.48, 0.45, 0.39, 1.0),
            brick_w=0.24,
            row_h=0.08,
            mortar_sz=0.013,
            weather_col=(0.14, 0.08, 0.06, 1.0),
            bump_strength=0.42,
        )
    elif key == "concrete_plinth":
        # Coastal granite / dressed Oya-stone foundation masonry
        _build_brick_material(
            mat,
            (0.32, 0.31, 0.29, 1.0),
            (0.24, 0.24, 0.23, 1.0),
            (0.16, 0.16, 0.15, 1.0),
            brick_w=0.58,
            row_h=0.28,
            mortar_sz=0.015,
            weather_col=(0.14, 0.16, 0.12, 1.0),
            bump_strength=0.36,
        )
    elif key == "roof_membrane":
        # Weathered dark slate-felt flat roof deck (where flat terraces exist)
        _build_asphalt_material(mat, (0.16, 0.17, 0.19, 1.0), (0.24, 0.25, 0.27, 1.0))
    elif key == "roof_metal_bluegray":
        # Aged dark verdigris-slate standing seam gymnasium roof
        _build_kawara_roof_material(mat)
    elif key == "roof_tile_terracotta":
        # Authentic Japanese Ibushi-Kawara smoked dark slate-charcoal tiles (燻し瓦)
        _build_kawara_roof_material(mat)
    elif key == "observatory_dome":
        # Oxidized Taisho verdigris copper dome (緑青銅板)
        _build_copper_verdigris_material(mat)
    elif key == "int_wall_white":
        # Warm aged Taisho interior lime plaster (漆喰)
        _build_plaster_material(mat, (0.82, 0.78, 0.70, 1.0), (0.71, 0.66, 0.58, 1.0), (0.75, 0.88), 0.07, 0.28)
    elif key == "ceiling_white":
        _build_plaster_material(mat, (0.85, 0.82, 0.75, 1.0), (0.75, 0.71, 0.64, 1.0), (0.82, 0.92), 0.05, 0.22)
    elif key == "floor_wood_classroom":
        # Aged amber Japanese oiled floorboards (飴色フローリング)
        _build_wood_material(mat, (0.36, 0.20, 0.09, 1.0), (0.22, 0.11, 0.045, 1.0), 1.8, 0.14, (0.22, 0.44), 0.38)
    elif key == "floor_wood_gym":
        _build_wood_material(mat, (0.46, 0.28, 0.13, 1.0), (0.31, 0.17, 0.075, 1.0), 2.0, 0.12, (0.18, 0.34), 0.48)
    elif key == "floor_terrazzo":
        # Aged Taisho corridor floorboards (deep oiled chestnut)
        _build_wood_material(mat, (0.30, 0.16, 0.075, 1.0), (0.19, 0.10, 0.045, 1.0), 1.9, 0.13, (0.24, 0.46), 0.35)
    elif key == "floor_tile_wc":
        _build_brick_material(
            mat,
            (0.68, 0.69, 0.66, 1.0),
            (0.62, 0.64, 0.61, 1.0),
            (0.38, 0.38, 0.36, 1.0),
            brick_w=0.20,
            row_h=0.20,
            mortar_sz=0.01,
            bump_strength=0.14,
            rough_range=(0.25, 0.42),
        )
    elif key == "floor_tatami":
        # Woven igusa rush tatami mats
        _build_brick_material(
            mat,
            (0.45, 0.46, 0.25, 1.0),
            (0.41, 0.42, 0.22, 1.0),
            (0.08, 0.11, 0.08, 1.0),
            brick_w=1.80,
            row_h=0.90,
            mortar_sz=0.025,
            bump_strength=0.12,
            rough_range=(0.76, 0.88),
        )
    elif key in ("frame_dark_alu", "wood_wainscot", "wood_beam"):
        # Aged Taisho dark lacquered walnut/cedar wood (窗框 / 腰壁 / 天花梁 / 雕栏)
        _build_wood_material(
            mat,
            (0.18, 0.095, 0.048, 1.0),
            (0.095, 0.048, 0.024, 1.0),
            plank_w=1.6,
            plank_h=0.15,
            rough_range=(0.30, 0.50),
            coat=0.25,
            vertical=(key == "wood_wainscot"),
            add_planks=(key == "wood_wainscot"),
        )
    elif key == "door_wood":
        _build_wood_material(
            mat,
            (0.28, 0.145, 0.068, 1.0),
            (0.16, 0.08, 0.036, 1.0),
            rough_range=(0.32, 0.50),
            coat=0.25,
            add_planks=False,
        )
    elif key == "metal_steel_light":
        # Aged wrought iron / antique dark brass hardware (replaces modern chrome)
        _build_simple_pbr(mat, (0.14, 0.13, 0.11, 1.0), roughness=0.42, metallic=0.82, noise_bump=(20.0, 0.06))
    elif key == "glass_window":
        # Slightly rippled vintage Taisho architectural glass with realistic reflection
        _build_simple_pbr(
            mat,
            (0.58, 0.68, 0.72, 1.0),
            roughness=0.05,
            ior=1.52,
            transmission=0.82,
            alpha=0.28,
            thin_wall=True,
            noise_bump=(2.5, 0.015),
        )
    elif key == "stair_tread":
        # Worn granite stone / dark timber stair treads
        _build_wood_material(mat, (0.26, 0.15, 0.075, 1.0), (0.16, 0.09, 0.045, 1.0), rough_range=(0.36, 0.58), coat=0.18, add_planks=False)
    elif key == "site_grass":
        # Earthy Tohoku coastal grass & autumn-tinged meadow (Onagawa, Miyagi)
        _build_coastal_landscape_material(
            mat,
            (0.10, 0.17, 0.065, 1.0),
            (0.16, 0.22, 0.085, 1.0),
            (0.17, 0.15, 0.085, 1.0),
            scale=0.045,
            bump_str=0.25,
        )
    elif key == "pitch_turf_dark":
        _build_coastal_landscape_material(
            mat,
            (0.085, 0.19, 0.06, 1.0),
            (0.11, 0.22, 0.075, 1.0),
            (0.14, 0.16, 0.07, 1.0),
            scale=0.14,
            bump_str=0.18,
        )
    elif key == "pitch_turf_light":
        _build_coastal_landscape_material(
            mat,
            (0.12, 0.24, 0.08, 1.0),
            (0.15, 0.27, 0.095, 1.0),
            (0.16, 0.19, 0.085, 1.0),
            scale=0.14,
            bump_str=0.18,
        )
    elif key == "track_red":
        # Realistic weathered Tohoku clay/cinder-red running track (not neon pink)
        _build_coastal_landscape_material(
            mat,
            (0.36, 0.14, 0.095, 1.0),
            (0.42, 0.18, 0.12, 1.0),
            (0.28, 0.13, 0.09, 1.0),
            scale=0.22,
            bump_str=0.22,
        )
    elif key == "road_asphalt":
        _build_asphalt_material(mat, (0.09, 0.10, 0.11, 1.0), (0.16, 0.17, 0.18, 1.0))
    elif key == "parking_asphalt":
        _build_asphalt_material(mat, (0.12, 0.13, 0.14, 1.0), (0.19, 0.20, 0.21, 1.0))
    elif key == "road_curb":
        _build_plaster_material(mat, (0.48, 0.47, 0.44, 1.0), (0.34, 0.34, 0.31, 1.0), (0.76, 0.90), 0.18, 0.32)
    elif key == "marking_white":
        _build_plaster_material(mat, (0.84, 0.83, 0.78, 1.0), (0.68, 0.67, 0.62, 1.0), (0.68, 0.85), 0.08, 0.15)
    elif key == "courtyard_paver":
        # Traditional Japanese stone flagstone plaza (石畳) with mossy mortar crevices
        _build_brick_material(
            mat,
            (0.31, 0.29, 0.26, 1.0),
            (0.23, 0.22, 0.20, 1.0),
            (0.11, 0.13, 0.09, 1.0),
            brick_w=0.62,
            row_h=0.42,
            mortar_sz=0.022,
            weather_col=(0.15, 0.16, 0.11, 1.0),
            bump_strength=0.34,
            rough_range=(0.68, 0.90),
        )
    elif key == "tree_bark":
        _build_wood_material(mat, (0.16, 0.11, 0.075, 1.0), (0.08, 0.055, 0.038, 1.0), rough_range=(0.82, 0.95), coat=0.0, vertical=True, add_planks=False)
    elif key == "tree_foliage":
        # Deep Japanese black pine / cedar foliage (東北黒松・杉)
        _build_coastal_landscape_material(
            mat,
            (0.055, 0.13, 0.045, 1.0),
            (0.095, 0.18, 0.065, 1.0),
            (0.04, 0.085, 0.035, 1.0),
            scale=1.6,
            bump_str=0.35,
        )
    elif key == "tree_foliage_autumn":
        # Subtle Tohoku autumn zelkova/maple foliage accent
        _build_coastal_landscape_material(
            mat,
            (0.32, 0.15, 0.055, 1.0),
            (0.44, 0.24, 0.075, 1.0),
            (0.19, 0.12, 0.045, 1.0),
            scale=1.8,
            bump_str=0.32,
        )
    elif key == "ocean_pacific":
        _build_ocean_material(mat)
    elif key == "mountain_forest":
        _build_coastal_landscape_material(
            mat,
            (0.045, 0.10, 0.055, 1.0),
            (0.085, 0.14, 0.075, 1.0),
            (0.11, 0.11, 0.075, 1.0),
            scale=0.015,
            bump_str=0.35,
        )
    elif key == "lamp_milk_glass":
        # Warm glowing Taisho milk-glass globe pendant lamp
        _build_simple_pbr(
            mat,
            (0.98, 0.93, 0.82, 1.0),
            roughness=0.18,
            emission=(1.0, 0.84, 0.56, 1.0),
            emission_strength=3.2,
        )
    elif key == "furn_desk_top":
        # Vintage solid chestnut school desk wood (subtle natural satin grain)
        _build_wood_material(mat, (0.36, 0.21, 0.10, 1.0), (0.28, 0.16, 0.075, 1.0), rough_range=(0.32, 0.48), coat=0.25, add_planks=False)
    elif key == "furn_dark_wood":
        _build_wood_material(mat, (0.20, 0.105, 0.05, 1.0), (0.11, 0.055, 0.025, 1.0), rough_range=(0.32, 0.50), coat=0.25, add_planks=False)
    elif key == "furn_metal_leg":
        # Aged solid dark timber / cast-iron vintage frame
        _build_wood_material(mat, (0.22, 0.12, 0.058, 1.0), (0.13, 0.068, 0.032, 1.0), rough_range=(0.38, 0.56), coat=0.15, add_planks=False)
    elif key == "furn_blackboard":
        _build_plaster_material(mat, (0.045, 0.11, 0.075, 1.0), (0.075, 0.14, 0.10, 1.0), (0.55, 0.72), 0.04, 0.20)
    elif key == "furn_fabric_blue":
        # Vintage Taisho deep burgundy-velvet / dark navy upholstery
        _build_plaster_material(mat, (0.16, 0.09, 0.10, 1.0), (0.11, 0.06, 0.07, 1.0), (0.80, 0.92), 0.10, 0.25)
    elif key == "furn_white_ceramic":
        _build_simple_pbr(mat, (0.86, 0.85, 0.81, 1.0), roughness=0.18)
    elif key == "furn_book_accent":
        _build_plaster_material(mat, (0.32, 0.13, 0.09, 1.0), (0.18, 0.14, 0.08, 1.0), (0.65, 0.82), 0.08, 0.25)
    elif key == "furn_screen_dark":
        _build_simple_pbr(mat, (0.05, 0.05, 0.06, 1.0), roughness=0.22)
    elif key == "sakura_blossom":
        # Soft spring Somei-Yoshino cherry blossom petals (染井吉野桜)
        _build_coastal_landscape_material(
            mat,
            (0.95, 0.68, 0.77, 1.0),
            (0.99, 0.84, 0.89, 1.0),
            (0.84, 0.52, 0.64, 1.0),
            scale=2.4,
            bump_str=0.24,
        )
    elif key == "curtain_white":
        # Warm semi-sheer ivory linen classroom & infirmary privacy curtains
        _build_plaster_material(mat, (0.92, 0.90, 0.85, 1.0), (0.85, 0.82, 0.77, 1.0), (0.84, 0.94), 0.05, 0.18)
    elif key == "stainless_steel":
        # Brushed stainless steel for Home-Ec kitchens, canteen counters, sinks & appliances
        _build_simple_pbr(mat, (0.74, 0.76, 0.78, 1.0), roughness=0.28, metallic=0.86, noise_bump=(24.0, 0.03))
    elif key == "brass_gold":
        # Polished antique brass for gate plaques, instruments, trophies & observatory fittings
        _build_simple_pbr(mat, (0.78, 0.60, 0.24, 1.0), roughness=0.28, metallic=0.88, noise_bump=(18.0, 0.03))
    elif key == "vending_red":
        # Lacquered red enamel for vending machines, fire hydrants, guitars & retro bikes
        _build_simple_pbr(mat, (0.64, 0.11, 0.10, 1.0), roughness=0.30, metallic=0.14)
    elif key == "vending_blue":
        # Cool enamel blue for beverage machines, lockers & sports equipment
        _build_simple_pbr(mat, (0.15, 0.34, 0.54, 1.0), roughness=0.34, metallic=0.12)
    elif key == "green_felt":
        # Emerald felt / banker lamp shade / sand-table terrain / ping-pong tabletop
        _build_plaster_material(mat, (0.10, 0.34, 0.19, 1.0), (0.07, 0.26, 0.14, 1.0), (0.70, 0.86), 0.06, 0.20)
    elif key == "velvet_purple":
        # Deep plum-indigo drapery for Magic Research Club & vintage rugs
        _build_plaster_material(mat, (0.24, 0.11, 0.28, 1.0), (0.16, 0.07, 0.20, 1.0), (0.82, 0.94), 0.09, 0.24)
    elif key == "leather_brown":
        # Warm chestnut leather for principal's chair, jazz lounge seating & bicycle saddles
        _build_plaster_material(mat, (0.28, 0.13, 0.06, 1.0), (0.20, 0.09, 0.04, 1.0), (0.38, 0.54), 0.08, 0.22)
    elif key == "cork_board":
        # Warm cork bulletin / confession wall pinboard
        _build_plaster_material(mat, (0.56, 0.40, 0.24, 1.0), (0.46, 0.32, 0.18, 1.0), (0.80, 0.92), 0.14, 0.22)
    elif key == "mirror_chrome":
        # Restroom mirrors & drama studio practice wall mirror
        _build_simple_pbr(mat, (0.86, 0.90, 0.92, 1.0), roughness=0.06, metallic=0.95)
    elif key == "screen_glow":
        # Soft backlit PC monitors, CRT screens, vending displays & ON AIR signs
        _build_simple_pbr(
            mat,
            (0.50, 0.74, 0.90, 1.0),
            roughness=0.20,
            emission=(0.48, 0.72, 0.92, 1.0),
            emission_strength=0.45,
        )
    elif key == "pond_water":
        # Tranquil school grove artificial pond teal water
        _build_simple_pbr(mat, (0.07, 0.23, 0.25, 1.0), roughness=0.10, metallic=0.06, noise_bump=(6.0, 0.02))
    elif key == "plant_leaf":
        # Fresh green potted plants & garden club vegetables
        _build_coastal_landscape_material(
            mat,
            (0.12, 0.32, 0.09, 1.0),
            (0.19, 0.42, 0.13, 1.0),
            (0.08, 0.24, 0.07, 1.0),
            scale=3.2,
            bump_str=0.20,
        )
    elif key == "terracotta_pot":
        # Baked clay flower pots & garden bed soil/brick accents
        _build_plaster_material(mat, (0.48, 0.22, 0.12, 1.0), (0.36, 0.16, 0.09, 1.0), (0.78, 0.90), 0.14, 0.24)
    elif key == "court_blue":
        # Outdoor basketball / tennis court acrylic surface
        _build_plaster_material(mat, (0.18, 0.31, 0.45, 1.0), (0.14, 0.25, 0.37, 1.0), (0.74, 0.86), 0.10, 0.20)
    else:
        _build_simple_pbr(mat, (0.5, 0.5, 0.5, 1.0), roughness=0.6)

    return mat


def build_material_library() -> dict[str, bpy.types.Material]:
    """Instantiate all Taisho-era Tohoku PBR materials."""
    return {key: get_or_create_material(key) for key in ALL_MATERIAL_KEYS}
