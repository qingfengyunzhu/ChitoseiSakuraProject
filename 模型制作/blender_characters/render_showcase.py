"""Endfield-style bright studio lighting, cameras, and verification showcase renderers."""

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

from . import config
from . import materials
from .build_character import BuiltCharacter, ensure_collection, build_character
from .character_specs import SPEC_BY_ID
from . import actions_module


def setup_studio_lighting_and_render(col: bpy.types.Collection) -> None:
    """Configure bright, crisp Arknights: Endfield character studio lighting & EEVEE render settings."""
    scene = bpy.context.scene
    scene.render.fps = config.FPS

    # Clean luminous studio sky/backdrop (soft cool-white studio gradient)
    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("Studio_World")
        scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.76, 0.79, 0.84, 1.0)
    bg.inputs["Strength"].default_value = 0.75
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Soft front-3/4 warm Key Sun
    key_d = bpy.data.lights.new("Studio_KeySun", type="SUN")
    key_d.energy = 2.6
    key_d.angle = math.radians(14.0)
    key_d.color = (1.0, 0.96, 0.92)
    key_o = bpy.data.objects.new("Studio_KeySun", key_d)
    key_o.rotation_euler = (math.radians(48.0), math.radians(8.0), math.radians(26.0))
    col.objects.link(key_o)

    # Gentle cool Fill Sun from front-right to keep anime faces bright and shadow-clean
    fill_d = bpy.data.lights.new("Studio_FillSun", type="SUN")
    fill_d.energy = 1.05
    fill_d.color = (0.86, 0.92, 1.0)
    fill_d.use_shadow = False
    fill_o = bpy.data.objects.new("Studio_FillSun", fill_d)
    fill_o.rotation_euler = (math.radians(65.0), 0.0, math.radians(-38.0))
    col.objects.link(fill_o)

    # Crisp Endfield Rim Backlight for hair & shoulder silhouette separation
    rim_d = bpy.data.lights.new("Studio_RimSun", type="SUN")
    rim_d.energy = 1.65
    rim_d.color = (0.84, 0.93, 1.0)
    rim_d.use_shadow = False
    rim_o = bpy.data.objects.new("Studio_RimSun", rim_d)
    rim_o.rotation_euler = (math.radians(52.0), 0.0, math.radians(165.0))
    col.objects.link(rim_o)

    # Studio matte neutral floor plane at Z = 0.0
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=60.0)
    m_floor = bpy.data.meshes.new("Studio_Floor_Mesh")
    bm.to_mesh(m_floor)
    bm.free()
    mat_floor = materials.make_endfield_pbr(
        "Mat_Studio_Floor", (0.82, 0.84, 0.87), roughness=0.88, specular=0.12, emission_lift=0.05, rim_strength=0.0
    )
    m_floor.materials.append(mat_floor)
    floor_obj = bpy.data.objects.new("Studio_Floor", m_floor)
    floor_obj.location = (0.0, 0.0, -0.001)
    col.objects.link(floor_obj)

    # EEVEE settings (fast, crisp, AgX color management)
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = config.RENDER_RES_X
    scene.render.resolution_y = config.RENDER_RES_Y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = config.EEVEE_SAMPLES
    if hasattr(scene.eevee, "use_shadows"):
        scene.eevee.use_shadows = True

    if hasattr(scene.view_settings, "view_transform"):
        try:
            scene.view_settings.view_transform = "AgX"
            scene.view_settings.look = "AgX - Punchy"
        except TypeError:
            try:
                scene.view_settings.view_transform = "Standard"
            except TypeError:
                pass
    scene.view_settings.exposure = 0.0


def create_lookat_camera(
    name: str,
    location: tuple[float, float, float],
    target: tuple[float, float, float],
    col: bpy.types.Collection,
    lens: float = 55.0,
) -> bpy.types.Object:
    cam_d = bpy.data.cameras.new(name)
    cam_d.lens = lens
    cam_d.clip_start = 0.05
    cam_d.clip_end = 200.0
    cam_o = bpy.data.objects.new(name, cam_d)
    cam_o.location = Vector(location)
    direction = Vector(target) - Vector(location)
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    col.objects.link(cam_o)
    return cam_o


def _add_chair_prop(col: bpy.types.Collection, location: tuple[float, float, float], mats: dict) -> bpy.types.Object:
    """Create a minimalist school chair prop (seat height 0.44m) for the Act_Sit showcase."""
    bm = bmesh.new()
    m_wood = materials.make_endfield_pbr("Mat_Prop_ChairWood", (0.68, 0.50, 0.32), roughness=0.55)
    m_metal = mats["teacher_charcoal"]

    def _box(cx, cy, cz, sx, sy, sz, mat_idx):
        res = bmesh.ops.create_cube(bm, size=1.0)
        for v in res["verts"]:
            v.co.x = v.co.x * sx + cx
            v.co.y = v.co.y * sy + cy
            v.co.z = v.co.z * sz + cz
        for f in bm.faces:
            if all(v in res["verts"] for v in f.verts):
                f.material_index = mat_idx

    # Seat at Z = 0.44
    _box(0.0, 0.02, 0.44, 0.42, 0.40, 0.028, 0)
    # Backrest
    _box(0.0, 0.21, 0.72, 0.40, 0.025, 0.22, 0)
    # 4 legs
    for sx in (-0.18, 0.18):
        for sy in (-0.15, 0.18):
            _box(sx, sy, 0.22, 0.024, 0.024, 0.44, 1)
        _box(sx, 0.20, 0.60, 0.022, 0.022, 0.34, 1)

    mesh = bpy.data.meshes.new("Mesh_SchoolChair_Prop")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(m_wood)
    mesh.materials.append(m_metal)
    obj = bpy.data.objects.new("Prop_SchoolChair", mesh)
    obj.location = Vector(location)
    col.objects.link(obj)
    return obj


def _render_cam(
    cam_obj: bpy.types.Object,
    filepath: Path,
    res_x: int = 1600,
    res_y: int = 900,
    visible_collections: set[bpy.types.Collection] | None = None,
) -> None:
    """Render from cam_obj, optionally isolating only visible_collections so backdrop stays crystal clean!"""
    scene = bpy.context.scene
    scene.camera = cam_obj
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    filepath.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(filepath)

    prev_states: dict[bpy.types.Collection, bool] = {}
    if visible_collections is not None:
        for col in scene.collection.children:
            prev_states[col] = col.hide_render
            col.hide_render = (col not in visible_collections)
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        for col, st in prev_states.items():
            col.hide_render = st


def build_and_render_action_expression_stages(
    mats: dict[str, bpy.types.Material],
    studio_col: bpy.types.Collection,
    do_render: bool = True,
) -> tuple[bpy.types.Collection, bpy.types.Collection]:
    """Create dedicated Action Showcase Row (8 poses) and Expression Showcase Row (6 portraits) and render them."""
    # --- 1) Universal Expressions Showcase Stage (Y = -8.0) ---
    expr_col = ensure_collection("00_Showcase_Expressions")
    expr_list = ["Neutral", "Smile", "Cry", "Angry", "Surprised", "Thinking"]
    # Use 小林美园 (爱洛伊丝) for crystal-clear expression comparison
    hero_spec = SPEC_BY_ID["01_kobayashi_misono"]
    expr_y = -8.0
    expr_spacing = 0.56
    expr_x0 = -expr_spacing * (len(expr_list) - 1) * 0.5
    for idx, ename in enumerate(expr_list):
        x = expr_x0 + idx * expr_spacing
        bc = build_character(hero_spec, mats=mats, parent_collection=expr_col, location=(x, expr_y, 0.0), name_suffix=f"_Expr_{ename}")
        actions_module.apply_action(bc.root_obj, "Act_Idle", frame=1)
        if bc.face_obj is not None:
            actions_module.apply_expression(bc.face_obj, ename, use_action=False)

    cam_expr = create_lookat_camera(
        "Cam_Showcase_Expressions",
        location=(0.0, expr_y - 5.4, 1.59),
        target=(0.0, expr_y, 1.57),
        col=studio_col,
        lens=52.0,
    )

    # --- 2) Universal Actions Showcase Stage (Y = -4.0) ---
    act_col = ensure_collection("00_Showcase_Actions")
    act_showcase = [
        ("Act_Idle", 1, "Neutral"),
        ("Act_Walk", 1, "Smile"),
        ("Act_Run", 1, "Angry"),
        ("Act_Jump", 22, "Smile"),
        ("Act_Sit", 1, "Neutral"),
        ("Act_Lie", 1, "Neutral"),
        ("Act_Wave", 12, "Smile"),
        ("Act_Think", 1, "Thinking"),
    ]
    # Showcase actions across diverse iconic characters to verify universal compatibility across heights!
    act_chars = [
        "01_kobayashi_misono",  # 172cm
        "02_kamiya_endzu",      # 167cm
        "04_uejou_ise",         # 155cm
        "23_mori_kureimo",      # 163cm
        "05_sakuraba_hoshiki",  # 157cm
        "08_akutagawa_hare",    # 160cm
        "10_chihoshi_aisora",   # 161cm
        "07_yagyu_ayase",       # 161cm
    ]
    act_y = -4.0
    act_spacing = 1.05
    act_x0 = -act_spacing * (len(act_showcase) - 1) * 0.5
    for idx, ((aname, fr, ename), cid) in enumerate(zip(act_showcase, act_chars)):
        x = act_x0 + idx * act_spacing
        bc = build_character(SPEC_BY_ID[cid], mats=mats, parent_collection=act_col, location=(x, act_y, 0.0), name_suffix=f"_{aname}")
        # Freeze exact showcase pose directly onto pose bones so every pose shows simultaneously at frame 1!
        actions_module.apply_action(bc.root_obj, aname, frame=fr)
        bpy.context.view_layer.update()
        # Snapshot evaluated pose values & clear action link so all 8 distinct poses coexist in 1 still render
        snap = {
            pb.name: (pb.location.copy(), pb.rotation_euler.copy())
            for pb in bc.root_obj.pose.bones
        }
        bc.root_obj.animation_data.action = None
        for pb in bc.root_obj.pose.bones:
            pb.location = snap[pb.name][0]
            pb.rotation_euler = snap[pb.name][1]
        if bc.face_obj is not None:
            actions_module.apply_expression(bc.face_obj, ename, use_action=False)
        if aname == "Act_Sit":
            _add_chair_prop(act_col, (x, act_y + 0.04, 0.0), mats)

    cam_act = create_lookat_camera(
        "Cam_Showcase_Actions",
        location=(0.0, act_y - 10.5, 1.25),
        target=(0.0, act_y, 0.85),
        col=studio_col,
        lens=44.0,
    )

    if do_render:
        bpy.context.scene.frame_set(1)
        _render_cam(cam_expr, config.RENDERS_DIR / "showcase_expressions.png", 1800, 620, visible_collections={expr_col, studio_col})
        _render_cam(cam_act, config.RENDERS_DIR / "showcase_actions.png", 1920, 760, visible_collections={act_col, studio_col})

    return expr_col, act_col


def render_roster_sheets(
    built_by_group: dict[str, list[BuiltCharacter]],
    studio_col: bpy.types.Collection,
) -> None:
    """Render clean full-body class lineups & a close-up hero lineup of key illustrated characters."""
    bpy.context.scene.frame_set(1)

    # 1) Hero close-up showcase of 6 iconic characters in front row
    hero_ids = [
        "01_kobayashi_misono",
        "02_kamiya_endzu",
        "03_amemiya_nauta",
        "04_uejou_ise",
        "05_sakuraba_hoshiki",
        "14_kube_sachiko",
    ]
    hero_col = ensure_collection("00_Showcase_Heroes")
    mats = materials.get_common_materials()
    hy = -12.0
    hsp = 0.85
    hx0 = -hsp * (len(hero_ids) - 1) * 0.5
    for idx, cid in enumerate(hero_ids):
        spec = SPEC_BY_ID[cid]
        bc = build_character(spec, mats=mats, parent_collection=hero_col, location=(hx0 + idx * hsp, hy, 0.0), name_suffix="_Hero")
        actions_module.apply_action(bc.root_obj, "Act_Wave" if idx in (0, 3) else "Act_Idle", frame=12 if idx in (0, 3) else 1)
        if bc.face_obj is not None:
            actions_module.apply_expression(bc.face_obj, spec.default_expr, use_action=False)

    cam_hero_full = create_lookat_camera(
        "Cam_Heroes_Full",
        location=(0.0, hy - 7.4, 1.00),
        target=(0.0, hy, 0.88),
        col=studio_col,
        lens=46.0,
    )
    cam_hero_bust = create_lookat_camera(
        "Cam_Heroes_Closeup",
        location=(0.0, hy - 6.0, 1.44),
        target=(0.0, hy, 1.40),
        col=studio_col,
        lens=50.0,
    )
    _render_cam(cam_hero_full, config.RENDERS_DIR / "showcase_heroes_full.png", 1800, 900, visible_collections={hero_col, studio_col})
    _render_cam(cam_hero_bust, config.RENDERS_DIR / "showcase_heroes_closeup.png", 1800, 720, visible_collections={hero_col, studio_col})

    # 2) Class Lineup Renders (each group sits neatly along its own row Y = 0, 3.2, 6.4, 9.6)
    row_col_map = {
        "1A": bpy.data.collections.get("01_Students_1A"),
        "1B": bpy.data.collections.get("02_Students_1B"),
        "2A": bpy.data.collections.get("03_Students_2A"),
        "Teachers_Mascot": bpy.data.collections.get("04_Teachers_And_Mascot"),
    }
    for gname, chars in built_by_group.items():
        if not chars:
            continue
        xs = [c.root_obj.location.x for c in chars]
        ys = [c.root_obj.location.y for c in chars]
        cx = 0.5 * (min(xs) + max(xs))
        cy = ys[0]
        span = max(2.4, max(xs) - min(xs) + 1.8)
        dist = span * 1.18 + 2.6
        cam = create_lookat_camera(
            f"Cam_Roster_{gname}",
            location=(cx, cy - dist, 1.15),
            target=(cx, cy, 0.88),
            col=studio_col,
            lens=42.0,
        )
        gcol = row_col_map.get(gname)
        vis = {gcol, studio_col} if gcol is not None else None
        _render_cam(cam, config.RENDERS_DIR / f"roster_{gname}.png", 1920, 720, visible_collections=vis)
