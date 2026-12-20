"""Arknights: Endfield hybrid stylized-PBR material & procedural shader library for Blender 5.3."""

import bpy

from . import config


def _srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def rgba(rgb: tuple[float, float, float], a: float = 1.0) -> tuple[float, float, float, float]:
    """Convert sRGB (0..1) tuple to linear RGBA for Blender shader nodes."""
    return (_srgb_to_linear(rgb[0]), _srgb_to_linear(rgb[1]), _srgb_to_linear(rgb[2]), a)


def _new_material(name: str, overwrite: bool = False) -> bpy.types.Material:
    if not overwrite and name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.node_tree.nodes.clear()
    return mat


def _set_input(node, name: str, value) -> None:
    sock = node.inputs.get(name)
    if sock is not None:
        sock.default_value = value


def make_endfield_pbr(
    name: str,
    color_srgb: tuple[float, float, float],
    roughness: float = 0.68,
    metallic: float = 0.0,
    specular: float = 0.25,
    sheen: float = 0.0,
    emission_lift: float = 0.05,
    rim_strength: float = 0.08,
    rim_color_srgb: tuple[float, float, float] | None = None,
    alpha: float = 1.0,
    coat: float = 0.0,
    overwrite: bool = False,
) -> bpy.types.Material:
    """Create a crisp Arknights: Endfield stylized-PBR material with soft shadow lift & Fresnel rim."""
    if not overwrite and name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = _new_material(name, overwrite=True)
    nt = mat.node_tree

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    lin = rgba(color_srgb)
    _set_input(bsdf, "Base Color", lin)
    _set_input(bsdf, "Roughness", roughness)
    _set_input(bsdf, "Metallic", metallic)
    _set_input(bsdf, "Specular IOR Level", specular)
    _set_input(bsdf, "Sheen Weight", sheen)
    _set_input(bsdf, "Coat Weight", coat)
    _set_input(bsdf, "Alpha", alpha)

    if emission_lift > 0.0 or rim_strength > 0.0:
        lw = nt.nodes.new("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.28
        pow_n = nt.nodes.new("ShaderNodeMath")
        pow_n.operation = "POWER"
        pow_n.inputs[1].default_value = 3.2
        nt.links.new(lw.outputs["Facing"], pow_n.inputs[0])

        mul_rim = nt.nodes.new("ShaderNodeMath")
        mul_rim.operation = "MULTIPLY"
        mul_rim.inputs[1].default_value = rim_strength
        nt.links.new(pow_n.outputs[0], mul_rim.inputs[0])

        add_e = nt.nodes.new("ShaderNodeMath")
        add_e.operation = "ADD"
        add_e.inputs[1].default_value = emission_lift
        nt.links.new(mul_rim.outputs[0], add_e.inputs[0])

        rim_col = rgba(rim_color_srgb if rim_color_srgb else (
            min(1.0, color_srgb[0] * 1.12 + 0.06),
            min(1.0, color_srgb[1] * 1.12 + 0.06),
            min(1.0, color_srgb[2] * 1.12 + 0.06),
        ))
        _set_input(bsdf, "Emission Color", rim_col)
        nt.links.new(add_e.outputs[0], bsdf.inputs["Emission Strength"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def get_skin_material(skin_tone: str = "fair") -> bpy.types.Material:
    name = f"Mat_Skin_{skin_tone}"
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    pal = {
        "fair": config.SKIN_BASE,
        "pale": config.SKIN_PALE,
        "tan": config.SKIN_TAN,
    }.get(skin_tone, config.SKIN_BASE)

    # Endfield anime skin: luminous, clean shadow lift so face never looks muddy/gray
    mat = make_endfield_pbr(
        name,
        color_srgb=pal,
        roughness=0.58,
        specular=0.18,
        sheen=0.12,
        emission_lift=0.12,
        rim_strength=0.10,
        rim_color_srgb=(1.0, 0.90, 0.85),
    )
    return mat


def get_hair_material(
    mat_name: str,
    base_rgb: tuple[float, float, float],
    tip_rgb: tuple[float, float, float] | None = None,
    gloss_boost: float = 0.0,
) -> bpy.types.Material:
    """Create stylized Endfield anime hair shader with angel-ring highlight band & optional UV tip ombre."""
    if mat_name in bpy.data.materials:
        return bpy.data.materials[mat_name]
    mat = _new_material(mat_name, overwrite=True)
    nt = mat.node_tree

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    uv = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])

    base_lin = rgba(base_rgb)

    if tip_rgb is not None:
        tip_lin = rgba(tip_rgb)
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.50
        ramp.color_ramp.elements[0].color = base_lin
        ramp.color_ramp.elements[1].position = 0.94
        ramp.color_ramp.elements[1].color = tip_lin
        nt.links.new(sep.outputs["Y"], ramp.inputs["Fac"])
        color_sock = ramp.outputs["Color"]
    else:
        # Subtle root-to-tip tonal depth for richer 3D hair locks
        dark_root = (
            max(0.0, base_rgb[0] * 0.82),
            max(0.0, base_rgb[1] * 0.82),
            max(0.0, base_rgb[2] * 0.85),
        )
        bright_tip = (
            min(1.0, base_rgb[0] * 1.08 + 0.02),
            min(1.0, base_rgb[1] * 1.08 + 0.02),
            min(1.0, base_rgb[2] * 1.08 + 0.02),
        )
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = rgba(dark_root)
        e_mid = ramp.color_ramp.elements.new(0.28)
        e_mid.color = base_lin
        ramp.color_ramp.elements[2].position = 1.0
        ramp.color_ramp.elements[2].color = rgba(bright_tip)
        nt.links.new(sep.outputs["Y"], ramp.inputs["Fac"])
        color_sock = ramp.outputs["Color"]

    # Stylized anime angel-ring specular sheen band along UV.Y ~ 0.24..0.38
    ring_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ring_ramp.color_ramp.elements[0].position = 0.16
    ring_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    e_peak = ring_ramp.color_ramp.elements.new(0.28)
    e_peak.color = (1.0, 1.0, 1.0, 1.0)
    ring_ramp.color_ramp.elements[2].position = 0.42
    ring_ramp.color_ramp.elements[2].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(sep.outputs["Y"], ring_ramp.inputs["Fac"])

    mix_hi = nt.nodes.new("ShaderNodeMix")
    mix_hi.data_type = "RGBA"
    mix_hi.blend_type = "MIX"
    hi_rgb = (
        min(1.0, base_rgb[0] * 1.30 + 0.16),
        min(1.0, base_rgb[1] * 1.30 + 0.16),
        min(1.0, base_rgb[2] * 1.32 + 0.18),
    )
    mix_hi.inputs[7].default_value = rgba(hi_rgb)
    mul_hi = nt.nodes.new("ShaderNodeMath")
    mul_hi.operation = "MULTIPLY"
    mul_hi.inputs[1].default_value = 0.22 + gloss_boost
    nt.links.new(ring_ramp.outputs["Color"], mul_hi.inputs[0])
    nt.links.new(mul_hi.outputs[0], mix_hi.inputs[0])
    nt.links.new(color_sock, mix_hi.inputs[6])

    nt.links.new(mix_hi.outputs[2], bsdf.inputs["Base Color"])
    _set_input(bsdf, "Roughness", 0.54)
    _set_input(bsdf, "Specular IOR Level", 0.28)
    _set_input(bsdf, "Coat Weight", 0.08)
    _set_input(bsdf, "Coat Roughness", 0.42)
    _set_input(bsdf, "Sheen Weight", 0.18)

    # Gentle Fresnel rim + subtle shadow lift so dark hair still reveals strand sculpting
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.25
    pow_n = nt.nodes.new("ShaderNodeMath")
    pow_n.operation = "POWER"
    pow_n.inputs[1].default_value = 3.0
    nt.links.new(lw.outputs["Facing"], pow_n.inputs[0])
    mul_r = nt.nodes.new("ShaderNodeMath")
    mul_r.operation = "MULTIPLY"
    mul_r.inputs[1].default_value = 0.14
    nt.links.new(pow_n.outputs[0], mul_r.inputs[0])
    add_l = nt.nodes.new("ShaderNodeMath")
    add_l.operation = "ADD"
    add_l.inputs[1].default_value = 0.045
    nt.links.new(mul_r.outputs[0], add_l.inputs[0])

    nt.links.new(color_sock, bsdf.inputs["Emission Color"])
    nt.links.new(add_l.outputs[0], bsdf.inputs["Emission Strength"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def get_iris_material(
    mat_name: str,
    iris_rgb: tuple[float, float, float],
    eye_style: str = "normal",
    outer_ring_rgb: tuple[float, float, float] | None = None,
) -> bpy.types.Material:
    """Procedural Endfield jewel-eye iris shader mapped over UV [0..1] x [0..1] (center at 0.5, 0.5)."""
    if mat_name in bpy.data.materials:
        return bpy.data.materials[mat_name]
    mat = _new_material(mat_name, overwrite=True)
    nt = mat.node_tree

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    uv = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])

    # Centered coordinates dx = u - 0.5, dy = v - 0.5
    sub_x = nt.nodes.new("ShaderNodeMath")
    sub_x.operation = "SUBTRACT"
    sub_x.inputs[1].default_value = 0.5
    nt.links.new(sep.outputs["X"], sub_x.inputs[0])

    sub_y = nt.nodes.new("ShaderNodeMath")
    sub_y.operation = "SUBTRACT"
    sub_y.inputs[1].default_value = 0.5
    nt.links.new(sep.outputs["Y"], sub_y.inputs[0])

    # Radius r = sqrt(dx^2 + dy^2)
    sq_x = nt.nodes.new("ShaderNodeMath")
    sq_x.operation = "MULTIPLY"
    nt.links.new(sub_x.outputs[0], sq_x.inputs[0])
    nt.links.new(sub_x.outputs[0], sq_x.inputs[1])

    sq_y = nt.nodes.new("ShaderNodeMath")
    sq_y.operation = "MULTIPLY"
    nt.links.new(sub_y.outputs[0], sq_y.inputs[0])
    nt.links.new(sub_y.outputs[0], sq_y.inputs[1])

    add_sq = nt.nodes.new("ShaderNodeMath")
    add_sq.operation = "ADD"
    nt.links.new(sq_x.outputs[0], add_sq.inputs[0])
    nt.links.new(sq_y.outputs[0], add_sq.inputs[1])

    rad = nt.nodes.new("ShaderNodeMath")
    rad.operation = "SQRT"
    nt.links.new(add_sq.outputs[0], rad.inputs[0])

    # Palette tones
    dark_top = (iris_rgb[0] * 0.28, iris_rgb[1] * 0.28, iris_rgb[2] * 0.34)
    glow_bot = (
        min(1.0, iris_rgb[0] * 1.25 + 0.22),
        min(1.0, iris_rgb[1] * 1.25 + 0.22),
        min(1.0, iris_rgb[2] * 1.25 + 0.22),
    )
    if eye_style == "deadfish":
        glow_bot = (iris_rgb[0] * 0.85, iris_rgb[1] * 0.85, iris_rgb[2] * 0.85)
    limbal_rgb = outer_ring_rgb if outer_ring_rgb else (iris_rgb[0] * 0.16, iris_rgb[1] * 0.16, iris_rgb[2] * 0.22)
    pupil_rgb = (0.97, 0.97, 0.99) if eye_style == "white_pupil" else (
        iris_rgb[0] * 0.10, iris_rgb[1] * 0.10, iris_rgb[2] * 0.14
    )

    # Vertical gradient (top dark crescent -> main iris -> bright bottom crescent)
    v_ramp = nt.nodes.new("ShaderNodeValToRGB")
    v_ramp.color_ramp.elements[0].position = 0.18
    v_ramp.color_ramp.elements[0].color = rgba(glow_bot)
    e_mid = v_ramp.color_ramp.elements.new(0.48)
    e_mid.color = rgba(iris_rgb)
    v_ramp.color_ramp.elements[2].position = 0.78
    v_ramp.color_ramp.elements[2].color = rgba(dark_top)
    nt.links.new(sep.outputs["Y"], v_ramp.inputs["Fac"])

    # Outer limbal / dual-color ring (r > 0.38..0.48)
    ring_mask = nt.nodes.new("ShaderNodeMapRange")
    ring_mask.clamp = True
    ring_mask.inputs["From Min"].default_value = 0.36 if outer_ring_rgb else 0.42
    ring_mask.inputs["From Max"].default_value = 0.45 if outer_ring_rgb else 0.49
    nt.links.new(rad.outputs[0], ring_mask.inputs["Value"])

    mix_ring = nt.nodes.new("ShaderNodeMix")
    mix_ring.data_type = "RGBA"
    nt.links.new(ring_mask.outputs["Result"], mix_ring.inputs[0])
    nt.links.new(v_ramp.outputs["Color"], mix_ring.inputs[6])
    mix_ring.inputs[7].default_value = rgba(limbal_rgb)

    # Pupil (r < 0.155)
    pupil_mask = nt.nodes.new("ShaderNodeMapRange")
    pupil_mask.clamp = True
    pupil_mask.inputs["From Min"].default_value = 0.13
    pupil_mask.inputs["From Max"].default_value = 0.175
    pupil_mask.inputs["To Min"].default_value = 1.0
    pupil_mask.inputs["To Max"].default_value = 0.0
    nt.links.new(rad.outputs[0], pupil_mask.inputs["Value"])

    mix_pupil = nt.nodes.new("ShaderNodeMix")
    mix_pupil.data_type = "RGBA"
    nt.links.new(pupil_mask.outputs["Result"], mix_pupil.inputs[0])
    nt.links.new(mix_ring.outputs[2], mix_pupil.inputs[6])
    mix_pupil.inputs[7].default_value = rgba(pupil_rgb)

    final_col_sock = mix_pupil.outputs[2]

    # Dual crisp white anime specular catchlights (suppressed on deadfish eyes)
    if eye_style != "deadfish":
        def _dot_mask(cx: float, cy: float, r_in: float, r_out: float):
            dx = nt.nodes.new("ShaderNodeMath")
            dx.operation = "SUBTRACT"
            dx.inputs[1].default_value = cx
            nt.links.new(sep.outputs["X"], dx.inputs[0])

            dy = nt.nodes.new("ShaderNodeMath")
            dy.operation = "SUBTRACT"
            dy.inputs[1].default_value = cy
            nt.links.new(sep.outputs["Y"], dy.inputs[0])

            sx = nt.nodes.new("ShaderNodeMath")
            sx.operation = "MULTIPLY"
            nt.links.new(dx.outputs[0], sx.inputs[0])
            nt.links.new(dx.outputs[0], sx.inputs[1])

            sy = nt.nodes.new("ShaderNodeMath")
            sy.operation = "MULTIPLY"
            nt.links.new(dy.outputs[0], sy.inputs[0])
            nt.links.new(dy.outputs[0], sy.inputs[1])

            sm = nt.nodes.new("ShaderNodeMath")
            sm.operation = "ADD"
            nt.links.new(sx.outputs[0], sm.inputs[0])
            nt.links.new(sy.outputs[0], sm.inputs[1])

            sr = nt.nodes.new("ShaderNodeMath")
            sr.operation = "SQRT"
            nt.links.new(sm.outputs[0], sr.inputs[0])

            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.clamp = True
            mr.inputs["From Min"].default_value = r_in
            mr.inputs["From Max"].default_value = r_out
            mr.inputs["To Min"].default_value = 1.0
            mr.inputs["To Max"].default_value = 0.0
            nt.links.new(sr.outputs[0], mr.inputs["Value"])
            return mr.outputs["Result"]

        dot1 = _dot_mask(0.36, 0.65, 0.070, 0.092)
        dot2 = _dot_mask(0.65, 0.34, 0.036, 0.052)
        max_dot = nt.nodes.new("ShaderNodeMath")
        max_dot.operation = "MAXIMUM"
        nt.links.new(dot1, max_dot.inputs[0])
        nt.links.new(dot2, max_dot.inputs[1])

        mix_hi = nt.nodes.new("ShaderNodeMix")
        mix_hi.data_type = "RGBA"
        nt.links.new(max_dot.outputs[0], mix_hi.inputs[0])
        nt.links.new(final_col_sock, mix_hi.inputs[6])
        mix_hi.inputs[7].default_value = (1.0, 1.0, 1.0, 1.0)
        final_col_sock = mix_hi.outputs[2]

    nt.links.new(final_col_sock, bsdf.inputs["Base Color"])
    nt.links.new(final_col_sock, bsdf.inputs["Emission Color"])
    em_strength = 0.78 if eye_style == "glow_red" else (0.18 if eye_style == "deadfish" else 0.42)
    _set_input(bsdf, "Emission Strength", em_strength)
    _set_input(bsdf, "Roughness", 0.14)
    _set_input(bsdf, "Coat Weight", 0.5)

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def get_common_materials() -> dict[str, bpy.types.Material]:
    """Create and return shared uniform, facial, and utility materials."""
    mats: dict[str, bpy.types.Material] = {}
    mats["uniform_navy"] = make_endfield_pbr(
        "Mat_Uniform_Navy", config.UNIFORM_NAVY, roughness=0.76, sheen=0.25, emission_lift=0.03, rim_strength=0.10
    )
    mats["uniform_skirt"] = make_endfield_pbr(
        "Mat_Uniform_Skirt", config.UNIFORM_NAVY_DARK, roughness=0.78, sheen=0.28, emission_lift=0.025, rim_strength=0.10
    )
    mats["uniform_white"] = make_endfield_pbr(
        "Mat_Uniform_White", config.UNIFORM_WHITE, roughness=0.68, sheen=0.15, emission_lift=0.08, rim_strength=0.08
    )
    mats["uniform_emblem"] = make_endfield_pbr(
        "Mat_Uniform_Emblem", config.UNIFORM_EMBLEM_GOLD, roughness=0.35, metallic=0.3, emission_lift=0.12
    )
    mats["socks_white"] = make_endfield_pbr(
        "Mat_Socks_White", config.UNIFORM_WHITE, roughness=0.82, sheen=0.12, emission_lift=0.07
    )
    mats["tights_black"] = make_endfield_pbr(
        "Mat_Tights_Black", config.TIGHTS_BLACK, roughness=0.70, sheen=0.32, emission_lift=0.02, rim_strength=0.12
    )
    mats["tights_white"] = make_endfield_pbr(
        "Mat_Tights_White", config.TIGHTS_WHITE, roughness=0.72, sheen=0.22, emission_lift=0.09
    )
    mats["knee_socks_dark"] = make_endfield_pbr(
        "Mat_KneeSocks_Dark", config.KNEE_SOCK_DARK, roughness=0.78, sheen=0.20, emission_lift=0.025
    )
    mats["loafers_black"] = make_endfield_pbr(
        "Mat_Loafers_Black", config.LOAFER_BLACK, roughness=0.26, specular=0.55, coat=0.35, emission_lift=0.02
    )
    mats["sneakers_white"] = make_endfield_pbr(
        "Mat_Sneakers_White", config.SNEAKER_WHITE, roughness=0.55, specular=0.30, emission_lift=0.07
    )
    mats["sneakers_sole"] = make_endfield_pbr(
        "Mat_Sneakers_Sole", (0.76, 0.77, 0.79), roughness=0.72, emission_lift=0.05
    )

    # Facial essentials
    mats["sclera"] = make_endfield_pbr(
        "Mat_Eye_Sclera", (0.97, 0.97, 0.99), roughness=0.22, specular=0.25, emission_lift=0.30, rim_strength=0.0
    )
    mats["lash_dark"] = make_endfield_pbr(
        "Mat_Eye_Lash", (0.06, 0.045, 0.05), roughness=0.50, emission_lift=0.02, rim_strength=0.0
    )
    mats["mouth_interior"] = make_endfield_pbr(
        "Mat_Mouth_Interior", (0.52, 0.14, 0.18), roughness=0.60, emission_lift=0.12, rim_strength=0.0
    )
    mats["mouth_tongue"] = make_endfield_pbr(
        "Mat_Mouth_Tongue", (0.88, 0.42, 0.46), roughness=0.45, emission_lift=0.14, rim_strength=0.0
    )
    mats["mouth_teeth"] = make_endfield_pbr(
        "Mat_Mouth_Teeth", (0.97, 0.96, 0.95), roughness=0.25, emission_lift=0.22, rim_strength=0.0
    )
    mats["mouth_line"] = make_endfield_pbr(
        "Mat_Mouth_Line", (0.58, 0.30, 0.28), roughness=0.55, emission_lift=0.08, rim_strength=0.0
    )
    mats["blush"] = make_endfield_pbr(
        "Mat_Face_Blush", (0.96, 0.48, 0.50), roughness=0.80, emission_lift=0.25, rim_strength=0.0, alpha=0.48
    )
    mats["tears"] = make_endfield_pbr(
        "Mat_Face_Tears", (0.72, 0.90, 1.0), roughness=0.06, specular=0.8, coat=0.8, emission_lift=0.35, alpha=0.82
    )
    mats["dark_circle"] = make_endfield_pbr(
        "Mat_Face_DarkCircle", (0.48, 0.40, 0.48), roughness=0.85, emission_lift=0.05, rim_strength=0.0, alpha=0.38
    )

    # Accessories & glasses
    mats["glass_lens"] = make_endfield_pbr(
        "Mat_Glass_Lens", (0.88, 0.95, 1.0), roughness=0.05, specular=0.85, coat=0.7, emission_lift=0.05, alpha=0.18
    )
    mats["metal_silver"] = make_endfield_pbr(
        "Mat_Metal_Silver", (0.82, 0.84, 0.88), roughness=0.22, metallic=0.92, emission_lift=0.04
    )
    mats["metal_gold"] = make_endfield_pbr(
        "Mat_Metal_Gold", (0.92, 0.74, 0.28), roughness=0.24, metallic=0.90, emission_lift=0.05
    )
    mats["metal_bronze"] = make_endfield_pbr(
        "Mat_Metal_Bronze", (0.72, 0.44, 0.22), roughness=0.30, metallic=0.82, emission_lift=0.04
    )
    mats["frame_black"] = make_endfield_pbr(
        "Mat_Frame_Black", (0.06, 0.06, 0.07), roughness=0.28, metallic=0.2, emission_lift=0.02
    )
    mats["frame_red"] = make_endfield_pbr(
        "Mat_Frame_Red", (0.78, 0.10, 0.14), roughness=0.26, coat=0.4, emission_lift=0.06
    )
    mats["cardboard"] = make_endfield_pbr(
        "Mat_Cardboard_Box", (0.74, 0.56, 0.36), roughness=0.86, emission_lift=0.05, rim_strength=0.06
    )
    mats["cardboard_red"] = make_endfield_pbr(
        "Mat_Cardboard_Red", (0.82, 0.22, 0.14), roughness=0.80, emission_lift=0.06
    )
    mats["cardboard_yellow"] = make_endfield_pbr(
        "Mat_Cardboard_Yellow", (0.95, 0.74, 0.12), roughness=0.75, emission_lift=0.08
    )
    mats["accent_red"] = make_endfield_pbr(
        "Mat_Accent_Red", (0.82, 0.14, 0.18), roughness=0.55, sheen=0.2, emission_lift=0.05
    )
    mats["accent_pink"] = make_endfield_pbr(
        "Mat_Accent_Pink", (0.95, 0.54, 0.70), roughness=0.55, sheen=0.2, emission_lift=0.07
    )
    mats["accent_cyan"] = make_endfield_pbr(
        "Mat_Accent_Cyan", (0.36, 0.80, 0.88), roughness=0.50, emission_lift=0.08
    )
    mats["accent_green"] = make_endfield_pbr(
        "Mat_Accent_Green", (0.16, 0.76, 0.42), roughness=0.30, coat=0.4, emission_lift=0.10
    )
    mats["accent_yellow"] = make_endfield_pbr(
        "Mat_Accent_Yellow", (0.96, 0.80, 0.22), roughness=0.40, emission_lift=0.10
    )

    # Teacher outfits
    mats["teacher_charcoal"] = make_endfield_pbr(
        "Mat_Teacher_Charcoal", (0.12, 0.13, 0.16), roughness=0.74, sheen=0.24, emission_lift=0.03
    )
    mats["teacher_burgundy"] = make_endfield_pbr(
        "Mat_Teacher_Burgundy", (0.42, 0.12, 0.18), roughness=0.70, sheen=0.22, emission_lift=0.04
    )
    mats["teacher_beige"] = make_endfield_pbr(
        "Mat_Teacher_Beige", (0.76, 0.68, 0.56), roughness=0.72, sheen=0.20, emission_lift=0.05
    )
    mats["teacher_olive"] = make_endfield_pbr(
        "Mat_Teacher_Olive", (0.16, 0.20, 0.16), roughness=0.76, sheen=0.18, emission_lift=0.03
    )
    mats["teacher_black"] = make_endfield_pbr(
        "Mat_Teacher_Black", (0.05, 0.05, 0.06), roughness=0.72, sheen=0.25, emission_lift=0.025
    )

    # Dustie robot
    mats["robot_white"] = make_endfield_pbr(
        "Mat_Robot_White", (0.86, 0.88, 0.90), roughness=0.34, coat=0.25, emission_lift=0.06
    )
    mats["robot_slate"] = make_endfield_pbr(
        "Mat_Robot_Slate", (0.16, 0.18, 0.22), roughness=0.45, metallic=0.35, emission_lift=0.03
    )
    mats["robot_orange"] = make_endfield_pbr(
        "Mat_Robot_Orange", (0.94, 0.42, 0.10), roughness=0.38, emission_lift=0.12
    )
    mats["robot_visor"] = make_endfield_pbr(
        "Mat_Robot_Visor", (0.18, 0.88, 0.98), roughness=0.12, emission_lift=0.95
    )
    return mats
