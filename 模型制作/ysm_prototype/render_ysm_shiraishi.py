"""
Render showcase views (Turnaround, Close-up, Actions) and export .blend + .glb
for the Shiraishi Ayane YSM prototype in Blender 5.3.
"""

import math
import sys
from pathlib import Path
import bpy

ROOT = Path(r"D:\ComputerScience\WorkSpace\261214_school_model\ysm_prototype")
PACK = ROOT / "shiraishi_ayane"
RENDERS = ROOT / "renders"
RENDERS.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT))
import ysm_to_blender as ytb

MODEL_JSON = PACK / "models/main.json"
TEX_PNG = PACK / "textures/default.png"
ANIM_JSON = PACK / "animations/main.animation.json"


def export_clean_assets():
    """Build a single clean rest-pose character and save .blend + .glb."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ytb.setup_ysm_studio(res=(1024, 1024), samples=24)
    obj = ytb.import_ysm_model(MODEL_JSON, TEX_PNG, name="Shiraishi_Ayane_YSM", global_scale=0.7)
    # Remove StudioGround before glb export? Export selected only!
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    blend_path = ROOT / "shiraishi_ayane_ysm.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    glb_path = ROOT / "shiraishi_ayane_ysm.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_materials="EXPORT",
    )
    print("EXPORTED:", blend_path, glb_path)


def render_turnaround():
    """Render Front / 3/4 Front / Right Side / Back turnaround sheet."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = ytb.setup_ysm_studio(res=(1800, 860), samples=32)

    views = [
        ("Front",     -1.72, 0.0),
        ("ThreeQ",    -0.58, math.radians(32)),
        ("Side",       0.58, math.radians(90)),
        ("Back",       1.72, math.radians(180)),
    ]
    for label, x_pos, rz in views:
        ytb.import_ysm_model(
            MODEL_JSON, TEX_PNG,
            name=f"Ayane_{label}",
            global_scale=0.7,
            location=(x_pos, 0.0, 0.0),
            rotation_z=rz,
        )

    cam = ytb.add_camera("CamTurnaround", location=(0.0, -6.2, 1.08), target=(0.0, 0.0, 0.90), lens=52.0)
    scene.camera = cam
    out = RENDERS / "shiraishi_turnaround.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    print("RENDERED:", out)


def render_closeup():
    """Render hero bust close-up showing face, emerald eyes, cowlick wisps, sailor collar & scarf."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = ytb.setup_ysm_studio(res=(1280, 860), samples=36)

    # Front bust on left, 3/4 bust on right
    ytb.import_ysm_model(MODEL_JSON, TEX_PNG, name="Ayane_Bust_Front", global_scale=0.7,
                         location=(-0.55, 0.0, 0.0), rotation_z=math.radians(8))
    ytb.import_ysm_model(MODEL_JSON, TEX_PNG, name="Ayane_Bust_3Q", global_scale=0.7,
                         location=(0.55, 0.0, 0.0), rotation_z=math.radians(-30))

    cam = ytb.add_camera("CamCloseup", location=(0.0, -3.1, 1.48), target=(0.0, 0.0, 1.34), lens=65.0)
    scene.camera = cam
    out = RENDERS / "shiraishi_closeup.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    print("RENDERED:", out)


def render_actions():
    """Render Idle / Walk / Run / Jump / Sit driven by official YSM main.animation.json."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = ytb.setup_ysm_studio(res=(1920, 820), samples=32)

    actions = [
        ("Idle", "idle", 0.6,  -2.25, math.radians(15), 0.0),
        ("Walk", "walk", 0.0,  -1.12, math.radians(28), 0.0),
        ("Run",  "run",  0.15,  0.00, math.radians(32), 0.0),
        ("Jump", "jump", 0.25,  1.12, math.radians(26), 0.22),
        ("Sit",  "sit",  0.0,   2.25, math.radians(30), 0.0),
    ]
    for label, aname, t, x_pos, rz, z_off in actions:
        ytb.import_ysm_model(
            MODEL_JSON, TEX_PNG,
            name=f"Ayane_{label}",
            anim_json_path=ANIM_JSON,
            anim_name=aname,
            anim_time=t,
            global_scale=0.7,
            location=(x_pos, 0.0, z_off),
            rotation_z=rz,
        )

    # Clean school-stool block beneath the Sit pose so it reads clearly
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(2.25, 0.06, 0.24))
    stool = bpy.context.active_object
    stool.name = "SitBench"
    stool.scale = (0.52, 0.42, 0.48)
    smat = bpy.data.materials.new("BenchMat")
    smat.use_nodes = True
    sbsdf = smat.node_tree.nodes.get("Principled BSDF")
    if sbsdf:
        sbsdf.inputs["Base Color"].default_value = (0.58, 0.46, 0.34, 1.0)
        sbsdf.inputs["Roughness"].default_value = 0.85
    stool.data.materials.append(smat)

    cam = ytb.add_camera("CamActions", location=(0.0, -7.4, 1.18), target=(0.0, 0.0, 0.90), lens=50.0)
    scene.camera = cam
    out = RENDERS / "shiraishi_actions.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    print("RENDERED:", out)


if __name__ == "__main__":
    export_clean_assets()
    render_turnaround()
    render_closeup()
    render_actions()
