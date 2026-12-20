"""
render_demo_video.py
--------------------
Renders a smooth 24fps demo video of Class 1-B 神谷 遠終 (`02_kamiya_endzu`)
performing: Walk (走路) -> Run (跑步) -> Jump (跳跃) -> Sit (坐下),
with synchronized facial expressions (Neutral / Blink / Smile / Surprised)
blended smoothly via Blender 5.3 NLA strips + tracking camera.
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, r"D:\ComputerScience\WorkSpace\261214_school_model")
from blender_characters.character_specs import SPEC_BY_ID
from blender_characters.build_character import build_character, ensure_collection
from blender_characters import actions_module, render_showcase, materials

OUT_MP4 = r"D:\ComputerScience\WorkSpace\261214_school_model\blender_characters\output\renders\kamiya_endzu_demo.mp4"


def add_checkered_floor(col):
    """Subtle clean studio floor with soft grid tiles so footsteps & forward motion read clearly."""
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
    me = bpy.data.meshes.new("Demo_Floor_Mesh")
    bm.to_mesh(me)
    bm.free()

    mat = bpy.data.materials.new("Mat_Demo_Floor")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.85
    bsdf.inputs["Specular IOR Level"].default_value = 0.12
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")
    chk = nt.nodes.new("ShaderNodeTexChecker")
    chk.inputs["Scale"].default_value = 32.0
    chk.inputs["Color1"].default_value = (0.76, 0.78, 0.82, 1.0)
    chk.inputs["Color2"].default_value = (0.68, 0.71, 0.76, 1.0)
    nt.links.new(tc.outputs["Object"], chk.inputs["Vector"])
    nt.links.new(chk.outputs["Color"], bsdf.inputs["Base Color"])

    me.materials.append(mat)
    obj = bpy.data.objects.new("Demo_Floor", me)
    obj.location = (0.0, 0.0, -0.001)
    col.objects.link(obj)
    return obj


def add_nla_strip(anim_data, track_name, action, start_f, repeat=1.0, blend_in=0.0, blend_out=0.0, scale=1.0):
    track = anim_data.nla_tracks.new()
    track.name = track_name
    strip = track.strips.new(action.name, int(start_f), action)
    if action.slots:
        strip.action_slot = action.slots[0]
    strip.repeat = repeat
    strip.scale = scale
    strip.blend_in = blend_in
    strip.blend_out = blend_out
    strip.extrapolation = "HOLD_FORWARD" if track_name.startswith("04_") else "NOTHING"
    return strip


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    studio_col = ensure_collection("Studio")
    render_showcase.setup_studio_lighting_and_render(studio_col)

    # Remove default solid floor and replace with subtle studio checker floor for clear movement perception
    old_floor = bpy.data.objects.get("Studio_Floor")
    if old_floor is not None:
        bpy.data.objects.remove(old_floor, do_unlink=True)
    add_checkered_floor(studio_col)

    # Build 神谷 遠終 (02_kamiya_endzu) facing +X (moving left -> right across screen in clean 3/4 view!)
    char_col = ensure_collection("Char_Stage")
    spec = SPEC_BY_ID["02_kamiya_endzu"]
    bc = build_character(spec, parent_collection=char_col, location=(-3.4, 0.0, 0.0))
    arm = bc.root_obj
    face = bc.face_obj

    # Build universal Action & Expression libraries on this exact rig/face
    act_lib = actions_module.build_universal_action_library(arm)
    expr_lib = actions_module.build_universal_expression_library(face)

    # Clear active actions so NLA drives smooth multi-action transitions cleanly
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = None

    # -------------------------------------------------------------------------
    # Timeline (24 fps, frames 1..184 = 7.67s):
    #   1..56   : Act_Walk (2 cycles, moving x: -3.4 -> -1.4)
    #   50..98  : Act_Run  (2.4 cycles, moving x: -1.4 -> +1.1)
    #   92..136 : Act_Jump (1 full crouch->leap->land, moving x: +1.1 -> +2.35)
    #   128..184: Act_Sit  (smooth sit onto school chair at x=+2.55, turning to 3/4 front!)
    # -------------------------------------------------------------------------
    add_nla_strip(arm.animation_data, "01_Walk", act_lib["Act_Walk"], start_f=1,   repeat=1.8, blend_in=0, blend_out=8)
    add_nla_strip(arm.animation_data, "02_Run",  act_lib["Act_Run"],  start_f=50,  repeat=2.4, blend_in=8, blend_out=8)
    add_nla_strip(arm.animation_data, "03_Jump", act_lib["Act_Jump"], start_f=92,  repeat=1.0, blend_in=6, blend_out=8, scale=1.1)
    add_nla_strip(arm.animation_data, "04_Sit",  act_lib["Act_Sit"],  start_f=128, repeat=1.5, blend_in=12, blend_out=0)

    # Animate character root world trajectory (location & yaw) smoothly synced to Walk -> Run -> Jump -> Sit!
    # Note: Character rest pose faces -Y; yaw = +65° faces right-front (3/4 view toward camera at -Y!)
    yaw_move = math.radians(65.0)    # 3/4 facing right & slightly toward camera so face + heterochromia stay visible!
    yaw_sit  = math.radians(-18.0)   # Turns gracefully toward camera when sitting on the chair!

    loc_keys = [
        (1,   (-3.20,  0.45, 0.0), yaw_move),
        (52,  (-1.35,  0.15, 0.0), yaw_move),  # Walk speed ~0.9 m/s
        (94,  ( 1.05, -0.15, 0.0), yaw_move),  # Run speed ~1.45 m/s
        (103, ( 1.30, -0.18, 0.0), yaw_move),  # Jump crouch
        (116, ( 1.92, -0.22, 0.0), yaw_move),  # Jump apex forward carry
        (128, ( 2.35, -0.22, 0.0), yaw_move),  # Jump land right beside chair
        (140, ( 2.45, -0.15, 0.0), yaw_sit),   # Turn & settle smoothly onto chair seat
        (184, ( 2.45, -0.15, 0.0), yaw_sit),   # Relaxed seated hold
    ]
    # Put object transform keyframes in their own NLA track or object fcurves?
    # Wait: if NLA is active on `arm`, object-level location/rotation are easiest on a clean parent Empty!
    mover = bpy.data.objects.new("Kamiya_RootMover", None)
    char_col.objects.link(mover)
    arm.location = (0.0, 0.0, 0.0)
    arm.rotation_euler = (0.0, 0.0, 0.0)
    arm.parent = mover

    for fr, loc, yaw in loc_keys:
        mover.location = Vector(loc)
        mover.rotation_euler = (0.0, 0.0, yaw)
        mover.keyframe_insert(data_path="location", frame=fr)
        mover.keyframe_insert(data_path="rotation_euler", frame=fr)

    # Place wooden school chair right at the sitting destination (x=2.45, y=-0.15, rotated to match yaw_sit!)
    mats = materials.get_common_materials()
    chair = render_showcase._add_chair_prop(char_col, (2.45, -0.15, 0.0), mats)
    chair.rotation_euler = (0.0, 0.0, yaw_sit)
    # Offset chair slightly behind seated hips in local +Y so back rests nicely against backrest!
    back_vec = Vector((0.0, 0.06, 0.0))
    back_vec.rotate(chair.rotation_euler)
    chair.location += back_vec

    # -------------------------------------------------------------------------
    # Facial Expression Choreography via NLA on Face Shape Keys!
    #   Walk (1..52)   : Neutral + natural Blink at f20
    #   Run  (52..94)  : Subtle determined / cheerful Smile
    #   Jump (94..132) : Surprised at takeoff/apex -> happy Smile on landing!
    #   Sit  (132..184): Gentle Smile + relaxed Blink at f158
    # -------------------------------------------------------------------------
    skey = face.data.shape_keys
    if skey.animation_data is None:
        skey.animation_data_create()
    skey.animation_data.action = None

    def add_expr_strip(tname, ename, start_f, blend_in=5, blend_out=5, scale=1.0, hold=False):
        act = expr_lib[f"Expr_{ename}"]
        tr = skey.animation_data.nla_tracks.new()
        tr.name = tname
        st = tr.strips.new(act.name, int(start_f), act)
        if act.slots:
            st.action_slot = act.slots[0]
        st.scale = scale
        st.blend_in = blend_in
        st.blend_out = blend_out
        st.extrapolation = "HOLD_FORWARD" if hold else "NOTHING"

    add_expr_strip("E1_BlinkWalk",  "Blink",     start_f=18,  blend_in=2, blend_out=2, scale=0.8)
    add_expr_strip("E2_RunSmile",   "Smile",     start_f=52,  blend_in=6, blend_out=6, scale=1.7)
    add_expr_strip("E3_JumpSurp",   "Surprised", start_f=96,  blend_in=4, blend_out=6, scale=1.35)
    # Gentle warm smile at 0.55 influence so her signature Red/Blue heterochromia eyes stay open & sparkling!
    st_sit = None
    act_sm = expr_lib["Expr_Smile"]
    tr_sm = skey.animation_data.nla_tracks.new()
    tr_sm.name = "E4_SitSmile"
    st_sit = tr_sm.strips.new(act_sm.name, 132, act_sm)
    if act_sm.slots:
        st_sit.action_slot = act_sm.slots[0]
    st_sit.scale = 2.2
    st_sit.blend_in = 8
    st_sit.use_animated_influence = True
    st_sit.influence = 0.58
    st_sit.keyframe_insert(data_path="influence", frame=140)
    st_sit.extrapolation = "HOLD_FORWARD"
    add_expr_strip("E5_BlinkSit",   "Blink",     start_f=156, blend_in=2, blend_out=2, scale=0.8)

    # -------------------------------------------------------------------------
    # Smooth Tracking Camera (follows 神谷远终 at close-medium full-body distance,
    # zooming in slightly as she sits down so her heterochromia & smile shine!)
    # -------------------------------------------------------------------------
    cam_target = bpy.data.objects.new("Cam_Target", None)
    studio_col.objects.link(cam_target)
    cam_d = bpy.data.cameras.new("DemoCam")
    cam_d.lens = 50.0
    cam_o = bpy.data.objects.new("DemoCam", cam_d)
    studio_col.objects.link(cam_o)
    trk = cam_o.constraints.new(type="TRACK_TO")
    trk.target = cam_target
    trk.track_axis = "TRACK_NEGATIVE_Z"
    trk.up_axis = "UP_Y"

    cam_keys = [
        (1,   (-2.45, -3.95, 1.22), (-3.05,  0.40, 0.94)),
        (52,  (-0.75, -3.95, 1.22), (-1.25,  0.15, 0.94)),
        (94,  ( 1.40, -4.15, 1.25), ( 1.15, -0.15, 0.96)),
        (116, ( 2.00, -4.35, 1.45), ( 1.92, -0.20, 1.15)),  # tracks full jump apex with clean headroom!
        (140, ( 2.15, -3.25, 1.08), ( 2.45, -0.15, 0.88)),  # seated hero shot with full headroom!
        (184, ( 2.00, -2.95, 1.05), ( 2.45, -0.15, 0.88)),
    ]
    for fr, cloc, tloc in cam_keys:
        cam_o.location = Vector(cloc)
        cam_o.keyframe_insert(data_path="location", frame=fr)
        cam_target.location = Vector(tloc)
        cam_target.keyframe_insert(data_path="location", frame=fr)

    scene.camera = cam_o
    scene.frame_start = 1
    scene.frame_end = 184
    scene.render.fps = 24
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.resolution_percentage = 100
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 12

    os.makedirs(os.path.dirname(OUT_MP4), exist_ok=True)
    # Blender 5.3 video output configuration
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = "VIDEO"
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.ffmpeg_preset = "GOOD"
    scene.render.filepath = OUT_MP4

    print(f"[DEMO] Rendering 184 frames -> {OUT_MP4} ...")
    bpy.ops.render.render(animation=True)
    print("[DEMO] VIDEO RENDER COMPLETE!")


if __name__ == "__main__":
    main()
