"""Stage 4B: Coastal Tohoku golden-afternoon lighting, EEVEE raytracing, and 6 verification views."""

import math
from pathlib import Path
import bpy
from mathutils import Vector

from . import config
from . import mesh_utils


def setup_world_and_lighting() -> bpy.types.Collection:
    """Configure photorealistic Tohoku coastal afternoon sun, sky dome & EEVEE raytracing."""
    col = mesh_utils.ensure_collection("07_Cameras_Lights")
    scene = bpy.context.scene

    # Realistic coastal horizon sky gradient (crisp Pacific sky blue fading to soft coastal mist)
    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("Campus_World")
        scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.76, 0.80, 0.84, 1.0)  # Soft sea-mist horizon
    e_mid = ramp.color_ramp.elements.new(0.14)
    e_mid.color = (0.44, 0.62, 0.82, 1.0)
    ramp.color_ramp.elements[2].position = 0.55
    ramp.color_ramp.elements[2].color = (0.16, 0.34, 0.62, 1.0)  # Deep Tohoku clear zenith
    bg.inputs["Strength"].default_value = 0.68
    nt.links.new(tex_coord.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Warm crisp late-afternoon coastal Tohoku sun (lower elevation ~32 deg for dramatic raking shadows)
    sun_data = bpy.data.lights.new("Campus_Sun", type="SUN")
    sun_data.energy = 5.0
    sun_data.angle = math.radians(1.0)
    sun_data.color = (1.0, 0.90, 0.76)
    sun_obj = bpy.data.objects.new("Campus_Sun", sun_data)
    sun_obj.location = (160.0, 90.0, 120.0)
    sun_obj.rotation_euler = (math.radians(56.0), math.radians(16.0), math.radians(-38.0))
    col.objects.link(sun_obj)

    # Subtle cool ocean-sky bounce fill
    fill_data = bpy.data.lights.new("Campus_SkyFill", type="SUN")
    fill_data.energy = 0.22
    fill_data.color = (0.68, 0.82, 1.0)
    fill_data.use_shadow = False
    fill_obj = bpy.data.objects.new("Campus_SkyFill", fill_data)
    fill_obj.location = (160.0, 90.0, 120.0)
    fill_obj.rotation_euler = (math.radians(52.0), 0.0, math.radians(140.0))
    col.objects.link(fill_obj)

    # Warm tungsten-amber interior point lights matching the 4 Taisho milk-glass lamps in 1F showcase classroom
    for idx, (lx, ly) in enumerate(((117.6, 19.3), (122.4, 19.3), (117.6, 22.6), (122.4, 22.6)), 1):
        pt = bpy.data.lights.new(f"Classroom_TaishoLamp_{idx}", type="POINT")
        pt.energy = 115.0
        pt.color = (1.0, 0.83, 0.56)
        pt.shadow_soft_size = 0.22
        po = bpy.data.objects.new(f"Classroom_TaishoLamp_{idx}", pt)
        po.location = (lx, ly, config.floor_z(1) + 2.45)
        col.objects.link(po)

    # Enable Blender 5.3 EEVEE photorealistic raytracing & Fast GI
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = config.RENDER_RES_X
    scene.render.resolution_y = config.RENDER_RES_Y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 48
    if hasattr(scene.eevee, "use_raytracing"):
        scene.eevee.use_raytracing = True
    if hasattr(scene.eevee, "use_fast_gi"):
        scene.eevee.use_fast_gi = True
    if hasattr(scene.eevee, "use_shadows"):
        scene.eevee.use_shadows = True
    if hasattr(scene.eevee, "shadow_resolution_scale"):
        scene.eevee.shadow_resolution_scale = 1.0

    if hasattr(scene.view_settings, "view_transform"):
        try:
            scene.view_settings.view_transform = "AgX"
            scene.view_settings.look = "AgX - Medium High Contrast"
        except TypeError:
            scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = -0.15

    return col


def _create_lookat_camera(
    name: str,
    location: tuple[float, float, float],
    target: tuple[float, float, float],
    col: bpy.types.Collection,
    lens: float = 32.0,
    ortho_scale: float | None = None,
) -> bpy.types.Object:
    cam_data = bpy.data.cameras.new(name)
    cam_data.clip_start = 0.2
    cam_data.clip_end = 2500.0
    if ortho_scale is not None:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = ortho_scale
    else:
        cam_data.type = "PERSP"
        cam_data.lens = lens

    cam_obj = bpy.data.objects.new(name, cam_data)
    cam_obj.location = Vector(location)
    direction = Vector(target) - Vector(location)
    if direction.length > 1e-6:
        if ortho_scale is not None and abs(direction.x) < 1e-4 and abs(direction.y) < 1e-4:
            cam_obj.rotation_euler = (0.0, 0.0, 0.0)
        else:
            cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    col.objects.link(cam_obj)
    return cam_obj


def setup_cameras(col: bpy.types.Collection) -> dict[str, bpy.types.Object]:
    cams = {}
    cams["cam_ortho_top"] = _create_lookat_camera(
        "Cam_Ortho_Top",
        (157.5, 93.75, 220.0),
        (157.5, 93.75, 0.0),
        col,
        ortho_scale=330.0,
    )
    # Hero SW bird's-eye showing Taisho campus nestled against Tohoku hills & Onagawa Bay!
    cams["cam_aerial_sw"] = _create_lookat_camera(
        "Cam_Aerial_SW",
        (-52.0, -72.0, 102.0),
        (145.0, 82.0, 6.0),
        col,
        lens=30.0,
    )
    # NE bird's-eye overlooking Onagawa Bay coastline, Gym 2, Observatory copper dome & campus
    cams["cam_aerial_ne"] = _create_lookat_camera(
        "Cam_Aerial_NE",
        (368.0, 236.0, 108.0),
        (145.0, 78.0, 6.0),
        col,
        lens=30.0,
    )
    # Courtyard eye-level looking toward Taisho red-brick 1F, plaster 2F/3F, kawara skybridge & pines
    cams["cam_courtyard"] = _create_lookat_camera(
        "Cam_Courtyard",
        (72.0, 44.0, 2.0),
        (132.0, 62.0, 7.2),
        col,
        lens=26.0,
    )
    # 2F architectural cutaway showing Taisho wood floors, wainscoting, furniture & timber atrium rail
    cams["cam_cutaway_2f"] = _create_lookat_camera(
        "Cam_Cutaway_2F",
        (106.0, -48.0, 96.0),
        (100.0, 50.0, 4.5),
        col,
        lens=30.0,
    )
    # Interior eye-level inside 1F Classroom 一年B班 showing wainscoting, wood beams, globe lamps & desks
    cams["cam_interior_classroom"] = _create_lookat_camera(
        "Cam_Interior_Classroom",
        (114.9, 17.8, 1.75),
        (124.8, 22.8, 1.55),
        col,
        lens=24.0,
    )
    bpy.context.scene.camera = cams["cam_aerial_sw"]
    return cams


def render_verification_views(cams: dict[str, bpy.types.Object]) -> list[Path]:
    config.RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    outputs: list[Path] = []
    cutaway_hide_names = ("03_MainBuilding_3F", "04_MainBuilding_Roof", "Furniture_3F")

    for key, cam_obj in cams.items():
        scene.camera = cam_obj
        out_path = config.RENDERS_DIR / f"{key}.png"
        scene.render.filepath = str(out_path)

        hidden_cols = []
        if key == "cam_cutaway_2f":
            for cname in cutaway_hide_names:
                c = bpy.data.collections.get(cname)
                if c is not None:
                    c.hide_render = True
                    hidden_cols.append(c)

        bpy.ops.render.render(write_still=True)
        outputs.append(out_path)

        for c in hidden_cols:
            c.hide_render = False

    scene.camera = cams["cam_aerial_sw"]
    return outputs
