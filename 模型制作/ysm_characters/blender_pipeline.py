"""Blender 5.3 YSM importer, Armature + Action baker, renderer & GLB exporter.

Supports:
  1. Single-Mesh + Rigid-Weight Armature import per character (2 objects per character,
     100% razor-sharp YSM blocky geometry with zero organic deformation!).
  2. Exact Bedrock 1.12.0 -> Blender 5.3 math (positions, rotations, per-face UVs).
  3. Baking all 14 universal Actions + Facial Expressions onto Blender Armature Actions
     & NLA tracks so every character in `school_ysm_roster.blend` and `glb/*.glb`
     has ready-to-play animations (`Idle`, `Walk`, `Run`, `Jump`, `Sit`, `Lie`,
     `Wave`, `Think`, `Expr_Smile`, `Expr_Cry`, `Expr_Angry`, `Expr_Surprised`,
     `Expr_Thinking`, `Expr_Blink`).
  4. Modes via CLI (`D:\\Blender5.3\\blender.exe -b --python ... -- <mode>`):
     - `prototype`: Render 8-hero showcase (turnarounds, expressions, actions, campus scale)
     - `full`: Build `school_ysm_roster.blend`, export all 44 `.glb` files, render all
       class lineups (`1A`, `1B`, `2A`, `Teachers_Mascot`), expression sheet, action sheet,
       hero turnaround sheet, and campus scale-check inside `school_campus.blend`.
"""

from __future__ import annotations
import argparse
import json
import math
import os
import sys
import time
from typing import Any

import bpy
import bmesh
from mathutils import Matrix, Vector, Euler

PKG_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_ROOT = os.path.dirname(PKG_DIR)
WORKSPACE = os.path.dirname(MODEL_ROOT)
if MODEL_ROOT not in sys.path:
    sys.path.insert(0, MODEL_ROOT)

from ysm_characters.specs import CHARACTER_SPECS, SPEC_BY_ID, YSMCharSpec
from ysm_characters.animations import ACTION_CLIPS, EXPRESSION_POSES, STATIC_ACTION_POSES

NOMINAL_HEIGHT_UNITS = 40.5

PACKS_ROOT = os.path.join(PKG_DIR, "packs")
OUTPUT_ROOT = os.path.join(PKG_DIR, "output")
RENDERS_ROOT = os.path.join(OUTPUT_ROOT, "renders")
GLB_ROOT = os.path.join(OUTPUT_ROOT, "glb")
CAMPUS_BLEND = os.path.join(MODEL_ROOT, "blender_campus", "output", "school_campus.blend")

SCALE = 1.0 / 16.0  # 16 Bedrock units = 1 Blender unit before world_scale


# =============================================================================
# Bedrock 1.12.0 -> Blender Math (Verified 1-to-1 with ysm_prototype)
# =============================================================================
def bed_to_bl_pos(p: list[float] | tuple[float, float, float]) -> Vector:
    """Bedrock (X_left, Y_up, Z_back) -> Blender (X_left, Z_back, Y_up)."""
    return Vector((p[0] * SCALE, p[2] * SCALE, p[1] * SCALE))


def bed_rot_matrix(rot_deg: list[float] | tuple[float, float, float]) -> Matrix:
    """Bedrock Euler [rx, ry, rz] (Rz @ Ry @ Rx) -> Blender 4x4 rotation matrix."""
    rx, ry, rz = [math.radians(a) for a in rot_deg]
    return (
        Matrix.Rotation(rz, 4, "Y")
        @ Matrix.Rotation(-ry, 4, "Z")
        @ Matrix.Rotation(rx, 4, "X")
    )


def world_scale_for_spec(spec: YSMCharSpec) -> float:
    if spec.outfit == "robot_dustie":
        return 0.56
    return (spec.height_cm / 100.0) / (NOMINAL_HEIGHT_UNITS / 16.0)


# =============================================================================
# Material Creation (Razor-sharp Nearest-Neighbor Pixel Art)
# =============================================================================
def create_ysm_material(name: str, tex_path: str) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (420, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (120, 0)
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-220, 0)
    img = bpy.data.images.load(tex_path, check_existing=True)
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    tex.interpolation = "Closest"
    tex.extension = "CLIP"

    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Clean alpha rendering in Blender 5.3 EEVEE Next & glTF export
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"
    mat.use_backface_culling = False
    return mat


# =============================================================================
# Bedrock Cube Builder into BMesh (with Exact Per-Face UVs + Rigid Vertex Group)
# =============================================================================
def _add_bedrock_cube_to_bm(
    bm: bmesh.types.BMesh,
    uv_layer,
    deform_layer,
    vgroup_idx: int,
    cube: dict[str, Any],
    bone_pivot: list[float],
    bone_bind_mat: Matrix,
    tex_w: float,
    tex_h: float,
):
    ox, oy, oz = cube["origin"]
    sx, sy, sz = cube["size"]
    inf = float(cube.get("inflate", 0.0))

    x0, x1 = ox - inf, ox + sx + inf
    y0, y1 = oy - inf, oy + sy + inf
    z0, z1 = oz - inf, oz + sz + inf

    # Local cube transform (cube pivot & rotation before bone bind_mat)
    c_mat = Matrix.Identity(4)
    if "rotation" in cube and any(abs(a) > 1e-6 for a in cube["rotation"]):
        cp = bed_to_bl_pos(cube.get("pivot", bone_pivot))
        c_mat = Matrix.Translation(cp) @ bed_rot_matrix(cube["rotation"]) @ Matrix.Translation(-cp)

    full_mat = bone_bind_mat @ c_mat

    corners_bed = [
        (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),  # 0..3: north (-Z)
        (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),  # 4..7: south (+Z)
    ]
    verts = []
    for cb in corners_bed:
        v = bm.verts.new(full_mat @ bed_to_bl_pos(cb))
        v[deform_layer][vgroup_idx] = 1.0
        verts.append(v)

    uv_spec = cube.get("uv", {})
    if not isinstance(uv_spec, dict):
        return

    # Verified Bedrock 1.12.0 face vertex orders (matching ysm_prototype 100%)
    # Each tuple: (face_key, (v0_tl, v1_tr, v2_br, v3_bl)) in outward CCW order
    face_defs = [
        ("north", (3, 2, 1, 0)),  # -Z front (facing viewer)
        ("south", (6, 7, 4, 5)),  # +Z back
        ("west",  (7, 3, 0, 4)),  # -X character right (viewer left)
        ("east",  (2, 6, 5, 1)),  # +X character left (viewer right)
        ("up",    (7, 6, 2, 3)),  # +Y top
        ("down",  (0, 1, 5, 4)),  # -Y bottom
    ]

    eps_u = 0.05 / tex_w
    eps_v = 0.05 / tex_h

    for fkey, v_idxs in face_defs:
        f_uv = uv_spec.get(fkey)
        if not f_uv:
            continue
        u0, v0 = f_uv["uv"]
        uw, vh = f_uv["uv_size"]
        if abs(uw) < 1e-6 or abs(vh) < 1e-6:
            continue

        try:
            face = bm.faces.new([verts[i] for i in v_idxs])
        except ValueError:
            continue
        face.smooth = False

        # Map pixel rect (u0..u0+uw, v0..v0+vh) with top-left origin -> Blender bottom-left V
        u_a = u0 / tex_w + (eps_u if uw > 0 else -eps_u)
        u_b = (u0 + uw) / tex_w - (eps_u if uw > 0 else -eps_u)
        v_top = 1.0 - v0 / tex_h - (eps_v if vh > 0 else -eps_v)
        v_bot = 1.0 - (v0 + vh) / tex_h + (eps_v if vh > 0 else -eps_v)

        uv_corners = [(u_a, v_top), (u_b, v_top), (u_b, v_bot), (u_a, v_bot)]
        for loop, uvc in zip(face.loops, uv_corners):
            loop[uv_layer].uv = uvc


# =============================================================================
# Full Character Rigged Importer (Single Mesh + Rigid-Weight Armature)
# =============================================================================
def import_ysm_character(
    spec: YSMCharSpec,
    collection: bpy.types.Collection | None = None,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rotation_z_deg: float = 0.0,
    apply_world_scale: bool = True,
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Import a character YSM pack as a clean (Armature, Mesh) pair with rigid bone weights."""
    pack_dir = os.path.join(PACKS_ROOT, spec.char_id)
    main_json_path = os.path.join(pack_dir, "models", "main.json")
    tex_path = os.path.join(pack_dir, "textures", "default.png")

    with open(main_json_path, "r", encoding="utf-8") as f:
        geo_data = json.load(f)
    geo = geo_data["minecraft:geometry"][0]
    desc = geo["description"]
    tex_w = float(desc.get("texture_width", 256))
    tex_h = float(desc.get("texture_height", 256))
    bones_list = geo["bones"]
    bone_by_name = {b["name"]: b for b in bones_list}

    col = collection if collection is not None else bpy.context.scene.collection

    # 1) Compute cumulative rest/bind matrices for every bone (for cube placement in rest pose)
    bind_mats: dict[str, Matrix] = {}

    def get_bind_mat(bname: str) -> Matrix:
        if bname in bind_mats:
            return bind_mats[bname]
        b = bone_by_name[bname]
        p_mat = get_bind_mat(b["parent"]) if b.get("parent") in bone_by_name else Matrix.Identity(4)
        rot = b.get("rotation")
        if rot and any(abs(a) > 1e-6 for a in rot):
            piv = bed_to_bl_pos(b.get("pivot", [0, 0, 0]))
            local_m = Matrix.Translation(piv) @ bed_rot_matrix(rot) @ Matrix.Translation(-piv)
        else:
            local_m = Matrix.Identity(4)
        m = p_mat @ local_m
        bind_mats[bname] = m
        return m

    for b in bones_list:
        get_bind_mat(b["name"])

    # 2) Build Armature with EditBones at exact Bedrock pivots (all upright +Z, roll=0)
    arm_data = bpy.data.armatures.new(f"{spec.char_id}_Armature")
    arm_obj = bpy.data.objects.new(f"{spec.char_id}_Rig", arm_data)
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    ebones: dict[str, bpy.types.EditBone] = {}
    for b in bones_list:
        bname = b["name"]
        eb = arm_data.edit_bones.new(bname)
        p_parent = get_bind_mat(b["parent"]) if b.get("parent") in bone_by_name else Matrix.Identity(4)
        head = p_parent @ bed_to_bl_pos(b.get("pivot", [0, 0, 0]))
        eb.head = head
        eb.tail = head + Vector((0.0, 0.0, 0.08))
        eb.roll = 0.0
        eb.use_deform = True
        ebones[bname] = eb

    for b in bones_list:
        pname = b.get("parent")
        if pname and pname in ebones:
            ebones[b["name"]].parent = ebones[pname]
            ebones[b["name"]].use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")

    # 3) Build single merged Mesh with rigid 1.0 vertex group weights per bone!
    mesh_data = bpy.data.meshes.new(f"{spec.char_id}_MeshData")
    mesh_obj = bpy.data.objects.new(f"{spec.char_id}_Mesh", mesh_data)
    col.objects.link(mesh_obj)

    mat = create_ysm_material(f"{spec.char_id}_Mat", tex_path)
    mesh_data.materials.append(mat)

    vg_map: dict[str, int] = {}
    for b in bones_list:
        vg = mesh_obj.vertex_groups.new(name=b["name"])
        vg_map[b["name"]] = vg.index

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    deform_layer = bm.verts.layers.deform.new()

    for b in bones_list:
        bname = b["name"]
        cubes = b.get("cubes")
        if not cubes:
            continue
        bmat = bind_mats[bname]
        bpiv = b.get("pivot", [0, 0, 0])
        vg_idx = vg_map[bname]
        for c in cubes:
            _add_bedrock_cube_to_bm(bm, uv_layer, deform_layer, vg_idx, c, bpiv, bmat, tex_w, tex_h)

    bm.to_mesh(mesh_data)
    bm.free()
    mesh_data.update()

    # Parent mesh to Armature + add Armature modifier
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Apply world location, rotation, and campus-calibrated height scale!
    arm_obj.location = Vector(location)
    arm_obj.rotation_euler = Euler((0.0, 0.0, math.radians(rotation_z_deg)), "XYZ")
    if apply_world_scale:
        ws = world_scale_for_spec(spec)
        arm_obj.scale = Vector((ws, ws, ws))

    return arm_obj, mesh_obj


# =============================================================================
# Pose & Animation Application (Exact Armature Bone-Space Transform)
# =============================================================================
def _bone_basis_for_bedrock(pb: bpy.types.PoseBone, pos_bed: list[float] | None, rot_deg: list[float] | None) -> tuple[Vector, Euler]:
    """Convert Bedrock local [pos, rot_deg] to Blender PoseBone (location, rotation_euler)."""
    m_rest_3 = pb.bone.matrix_local.to_3x3()
    m_rest_inv = m_rest_3.inverted()

    if pos_bed is not None:
        t_world = bed_to_bl_pos(pos_bed)
        loc = m_rest_inv @ t_world
    else:
        loc = Vector((0.0, 0.0, 0.0))

    if rot_deg is not None and any(abs(a) > 1e-6 for a in rot_deg):
        r_world = bed_rot_matrix(rot_deg).to_3x3()
        r_local = m_rest_inv @ r_world @ m_rest_3
        eul = r_local.to_euler("XYZ")
    else:
        eul = Euler((0.0, 0.0, 0.0), "XYZ")
    return loc, eul


def reset_rig_pose(arm_obj: bpy.types.Object):
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.location = Vector((0.0, 0.0, 0.0))
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.scale = Vector((1.0, 1.0, 1.0))


def apply_pose_dicts(arm_obj: bpy.types.Object, *poses: dict[str, dict[str, list[float]]], reset: bool = True):
    """Apply one or more pose dictionaries (e.g. Action + Expression) to `arm_obj`."""
    if reset:
        reset_rig_pose(arm_obj)
    for pose in poses:
        for bname, tr in pose.items():
            pb = arm_obj.pose.bones.get(bname)
            if pb is None:
                continue
            pb.rotation_mode = "XYZ"
            loc, eul = _bone_basis_for_bedrock(pb, tr.get("pos"), tr.get("rot"))
            if "pos" in tr:
                pb.location = pb.location + loc
            if "rot" in tr:
                pb.rotation_euler = Euler((
                    pb.rotation_euler.x + eul.x,
                    pb.rotation_euler.y + eul.y,
                    pb.rotation_euler.z + eul.z,
                ), "XYZ")


def bake_all_actions_to_armature(arm_obj: bpy.types.Object, fps: int = 30) -> list[bpy.types.Action]:
    """Attach the 14 shared universal Actions + Facial Expressions as NLA tracks (zero duplicate Action bloat!)."""
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    baked: list[bpy.types.Action] = []
    is_humanoid = "LeftLeg" in arm_obj.pose.bones

    if not is_humanoid:
        act = bpy.data.actions.get("Dustie_Idle")
        if act is None:
            act = bpy.data.actions.new(name="Dustie_Idle")
            arm_obj.animation_data.action = act
            pb = arm_obj.pose.bones.get("AllBody")
            if pb:
                pb.rotation_mode = "XYZ"
                for f, deg in [(1, 0), (31, 180), (61, 360)]:
                    _, eul = _bone_basis_for_bedrock(pb, None, [0, deg, 0])
                    pb.rotation_euler = eul
                    pb.keyframe_insert(data_path="rotation_euler", frame=f)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = "Dustie_Idle"
        track.strips.new("Dustie_Idle", 1, act)
        track.mute = True
        arm_obj.animation_data.action = None
        reset_rig_pose(arm_obj)
        return [act]

    # 1) Universal Action clips (Idle, Walk, Run, Jump, Sit, Lie, Wave, Think) — built ONCE & shared!
    for clip_name, (length_s, _loop, frames_dict) in ACTION_CLIPS.items():
        act = bpy.data.actions.get(clip_name)
        if act is None:
            act = bpy.data.actions.new(name=clip_name)
            arm_obj.animation_data.action = act
            # Only keyframe core universal YSM bones present on EVERY humanoid rig (no TailLeft/PonyTail warnings!)
            core_bones = {
                "Root", "MAllBody", "AllBody", "UpBody", "UpperBody", "Head",
                "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
                "LeftLeg", "LeftLowerLeg", "LeftFoot", "RightLeg", "RightLowerLeg", "RightFoot",
                "FrontSkirt", "BackSkirt", "LeftSkirt", "RightSkirt",
                "FLongHair", "MLongHair", "LongHair",
            }
            involved_bones = set()
            for p in frames_dict.values():
                involved_bones.update(b for b in p.keys() if b in core_bones)

            for t_sec in sorted(frames_dict.keys()):
                frame = int(round(t_sec * fps)) + 1
                pose = frames_dict[t_sec]
                for bname in involved_bones:
                    pb = arm_obj.pose.bones.get(bname)
                    if pb is None:
                        continue
                    pb.rotation_mode = "XYZ"
                    tr = pose.get(bname, {})
                    loc, eul = _bone_basis_for_bedrock(pb, tr.get("pos"), tr.get("rot"))
                    pb.location = loc
                    pb.rotation_euler = eul
                    pb.keyframe_insert(data_path="location", frame=frame)
                    pb.keyframe_insert(data_path="rotation_euler", frame=frame)

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, act)
        strip.action_frame_end = int(round(length_s * fps)) + 1
        track.mute = True
        baked.append(act)

    # 2) Universal Facial Expression clips — built ONCE & shared!
    for ename, pose in EXPRESSION_POSES.items():
        if ename == "Neutral" or not pose:
            continue
        aname = f"Expr_{ename}"
        act = bpy.data.actions.get(aname)
        if act is None:
            act = bpy.data.actions.new(name=aname)
            arm_obj.animation_data.action = act
            for frame in (1, 16):
                for bname, tr in pose.items():
                    pb = arm_obj.pose.bones.get(bname)
                    if pb is None:
                        continue
                    pb.rotation_mode = "XYZ"
                    loc, eul = _bone_basis_for_bedrock(pb, tr.get("pos"), tr.get("rot"))
                    pb.location = loc
                    pb.rotation_euler = eul
                    pb.keyframe_insert(data_path="location", frame=frame)
                    pb.keyframe_insert(data_path="rotation_euler", frame=frame)

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = aname
        strip = track.strips.new(aname, 1, act)
        strip.action_frame_end = 16
        track.mute = True
        baked.append(act)

    arm_obj.animation_data.action = None
    reset_rig_pose(arm_obj)
    return baked


# =============================================================================
# Studio Lighting & Rendering Utilities (EEVEE Next + Crisp Standard Color)
# =============================================================================
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_studio(res_x: int = 1600, res_y: int = 900, bg_color=(0.95, 0.96, 0.98, 1.0), floor: bool = True):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.eevee.taa_render_samples = 24

    # Crisp anime pixel-art colors without Filmic desaturation!
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    world = bpy.data.worlds.new("YSM_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = bg_color
        bg.inputs["Strength"].default_value = 0.85

    # Clean 3-point anime studio lights
    def add_sun(name, energy, rot_deg, col=(1.0, 0.99, 0.96)):
        ld = bpy.data.lights.new(name, "SUN")
        ld.energy = energy
        ld.color = col
        ld.angle = math.radians(6.0)
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        return lo

    add_sun("KeySun", 2.1, (48, 0, -28), (1.0, 0.98, 0.95))
    add_sun("FillSun", 0.85, (55, 0, 145), (0.92, 0.96, 1.0))
    add_sun("RimSun", 0.65, (35, 0, 180), (1.0, 0.98, 0.96))

    if floor:
        bpy.ops.mesh.primitive_plane_add(size=80.0, location=(0, 0, -0.002))
        fl = bpy.context.active_object
        fl.name = "StudioFloor"
        fmat = bpy.data.materials.new("StudioFloorMat")
        fmat.use_nodes = True
        bsdf = fmat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (0.90, 0.92, 0.95, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.95
        fl.data.materials.append(fmat)


def add_camera(loc: tuple[float, float, float], target: tuple[float, float, float], lens: float = 50.0, ortho_scale: float | None = None) -> bpy.types.Object:
    cam_d = bpy.data.cameras.new("RenderCam")
    cam_o = bpy.data.objects.new("RenderCam", cam_d)
    bpy.context.scene.collection.objects.link(cam_o)
    cam_o.location = Vector(loc)
    direction = Vector(target) - cam_o.location
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    if ortho_scale is not None:
        cam_d.type = "ORTHO"
        cam_d.ortho_scale = ortho_scale
    else:
        cam_d.type = "PERSP"
        cam_d.lens = lens
    cam_d.clip_start = 0.05
    cam_d.clip_end = 200.0
    bpy.context.scene.camera = cam_o
    return cam_o


def render_to(filepath: str):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.context.scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)


# =============================================================================
# Render Modes: Prototype / Showcase / Lineups / Campus Scale-Check / GLB
# =============================================================================
HERO_IDS = [
    "28_shiraishi_ayane",    # Classic mid-back + cowlicks
    "02_kamiya_endzu",       # Waist-long + heterochromia
    "29_sora_kuchinashi",    # White inward bob + crimson true inner-dye
    "23_mori_kureimo",       # Pink bob + teal true inner-dye + band-aid clips
    "26_wakashima_haruna",   # Half-pink ombre / half-white floral split hair
    "21_tachibana_kurage",   # True jellyfish cut
    "14_kube_sachiko",       # Kraft paper bag with torn eye holes
    "42_kasumisawa_sumire",  # Constructivist blazer + trousers teacher
    "43_amamiya_genko",      # Camel blazer + pencil skirt teacher
    "44_tsurumi_fuyumi",     # Athletic heterochromia rolled-sleeve overshirt teacher
]


def render_hero_turnarounds(char_ids: list[str], out_png: str):
    """Render front + 3/4 + back turnarounds for a curated hero lineup."""
    clear_scene()
    setup_studio(2400, 1250)

    n = len(char_ids)
    # 2 rows of 5 characters, each showing Front + Back side by side!
    cols = 5
    for idx, cid in enumerate(char_ids):
        spec = SPEC_BY_ID[cid]
        r = idx // cols
        c = idx % cols
        cx = (c - (cols - 1) / 2.0) * 1.95
        cz = (1 - r) * 2.15
        # Front (slight 3/4 turn -14 deg) + Back (166 deg)
        rig_f, _ = import_ysm_character(spec, location=(cx - 0.36, 0.0, cz), rotation_z_deg=-14.0)
        apply_pose_dicts(rig_f, STATIC_ACTION_POSES["Idle"], EXPRESSION_POSES.get(spec.default_expr, {}))
        rig_b, _ = import_ysm_character(spec, location=(cx + 0.36, 0.0, cz), rotation_z_deg=166.0)
        apply_pose_dicts(rig_b, STATIC_ACTION_POSES["Idle"])

    add_camera((0.0, -10.5, 2.02), (0.0, 0.0, 1.98), ortho_scale=10.6)
    # Remove studio floor for crisp 2-row floating turnaround sheet
    fl = bpy.data.objects.get("StudioFloor")
    if fl:
        bpy.data.objects.remove(fl, do_unlink=True)
    render_to(out_png)


def render_expressions_showcase(out_png: str):
    """Render clean 2-row close-up showcase of all 7 expressions on 神谷远终 & 森暮薯 (zero row overlap!)."""
    clear_scene()
    setup_studio(2100, 920, floor=False)

    exprs = ["Neutral", "Smile", "Cry", "Angry", "Surprised", "Thinking", "Blink"]
    pair = ["02_kamiya_endzu", "23_mori_kureimo"]
    for row_i, cid in enumerate(pair):
        spec = SPEC_BY_ID[cid]
        y_off = 0.0 if row_i == 0 else -1.25
        z_off = 0.88 if row_i == 0 else 0.0
        for col_i, ename in enumerate(exprs):
            x = (col_i - (len(exprs) - 1) / 2.0) * 0.72
            rig, _ = import_ysm_character(spec, location=(x, y_off, z_off), rotation_z_deg=-6.0)
            apply_pose_dicts(rig, STATIC_ACTION_POSES["Idle"], EXPRESSION_POSES[ename])

    # Clean matte studio divider card between row 0 (back) & row 1 (front) so row 0's lower torso never peeks behind row 1!
    bpy.ops.mesh.primitive_plane_add(size=10.0, location=(0.0, -0.60, 0.90), rotation=(math.radians(90), 0, 0))
    card = bpy.context.active_object
    card.scale = Vector((1.2, 0.16, 1.0))
    cmat = bpy.data.materials.new("DividerMat")
    cmat.use_nodes = True
    nt = cmat.node_tree
    nt.nodes.clear()
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (0.91, 0.92, 0.94, 1.0)
    em.inputs["Strength"].default_value = 1.0
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    card.data.materials.append(cmat)

    add_camera((0.0, -5.5, 1.88), (0.0, 0.0, 1.88), ortho_scale=5.4)
    render_to(out_png)


def render_actions_showcase(out_png: str):
    """Render all 8 universal actions side by side on 神谷远终 & 鹤见不由美."""
    clear_scene()
    setup_studio(2200, 960)
    actions = ["Idle", "Walk", "Run", "Jump", "Sit", "Lie", "Wave", "Think"]
    spec = SPEC_BY_ID["02_kamiya_endzu"]
    for i, aname in enumerate(actions):
        x = (i - (len(actions) - 1) / 2.0) * 1.15
        rot = -22.0 if aname in ("Walk", "Run", "Jump", "Sit", "Lie") else -10.0
        rig, _ = import_ysm_character(spec, location=(x, 0.0, 0.0), rotation_z_deg=rot)
        expr = "Smile" if aname in ("Wave", "Jump") else ("Thinking" if aname == "Think" else "Neutral")
        apply_pose_dicts(rig, STATIC_ACTION_POSES[aname], EXPRESSION_POSES[expr])

    add_camera((0.0, -9.5, 1.10), (0.0, 0.0, 0.90), ortho_scale=9.8)
    render_to(out_png)


def render_campus_scale_check(out_png: str):
    """Open `school_campus.blend` (READ-ONLY!) and place 5 students + teachers inside
    the REAL 2F Classroom (`二年A班`, Z=3.90m) standing in the aisle & seated at Desk_36!"""
    if not os.path.exists(CAMPUS_BLEND):
        print("Campus blend not found, skipping campus scale check.")
        return

    bpy.ops.wm.open_mainfile(filepath=CAMPUS_BLEND)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.eevee.taa_render_samples = 24
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = -0.15

    # Verified real 2F Classroom (`二年A班`) coordinates from ysm_prototype/render_campus_walkthrough.py!
    # Floor Z = 3.90m; Desk_36 chair is at (158.68, 23.90, 3.90) facing East (+X, yaw=90 deg)!
    floor_z = 3.90

    # Seated student (`空栀子` 160cm) cleanly on real wooden chair at Desk_36!
    rig_seat, _ = import_ysm_character(
        SPEC_BY_ID["29_sora_kuchinashi"],
        location=(158.68, 23.90, floor_z + 0.02),
        rotation_z_deg=90.0,
    )
    apply_pose_dicts(rig_seat, STATIC_ACTION_POSES["Sit"], EXPRESSION_POSES["Smile"])

    # Standing classmates & teachers cleanly inside the classroom aisle (away from North wall Y=25.4!)
    placements = [
        ("37_awa_haruchi",       (157.80, 24.85, floor_z),  18.0, "Wave",  "Smile"),     # 147cm petite
        ("28_shiraishi_ayane",   (158.48, 24.92, floor_z),   8.0, "Idle",  "Neutral"),   # 160cm
        ("02_kamiya_endzu",      (159.22, 24.88, floor_z), -10.0, "Walk",  "Smile"),     # 167cm
        ("44_tsurumi_fuyumi",    (159.98, 24.92, floor_z), -20.0, "Idle",  "Neutral"),   # 179cm tall teacher by door
        ("42_kasumisawa_sumire", (160.15, 23.85, floor_z), -48.0, "Think", "Thinking"),  # 167cm teacher facing room
    ]
    for cid, loc, rdeg, act, expr in placements:
        rig, _ = import_ysm_character(SPEC_BY_ID[cid], location=loc, rotation_z_deg=rdeg)
        apply_pose_dicts(rig, STATIC_ACTION_POSES[act], EXPRESSION_POSES[expr])

    # Gentle warm interior ceiling fill so faces read crisply inside the wooden classroom
    ld = bpy.data.lights.new("ClassInteriorFill", "AREA")
    ld.energy = 65.0
    ld.color = (1.0, 0.97, 0.92)
    ld.size = 3.5
    lo = bpy.data.objects.new("ClassInteriorFill", ld)
    scene.collection.objects.link(lo)
    lo.location = Vector((158.8, 23.4, floor_z + 2.75))
    lo.rotation_euler = Euler((math.radians(28), 0, 0), "XYZ")

    add_camera(
        (157.45, 21.85, floor_z + 1.48),
        (159.15, 24.85, floor_z + 1.05),
        lens=30.0,
    )
    render_to(out_png)


def render_class_lineup(group_name: str, specs: list[YSMCharSpec], out_png: str):
    """Render a crisp full-class lineup showing real relative heights & unique designs."""
    clear_scene()
    n = len(specs)
    two_rows = n > 10
    setup_studio(2400, 1280 if two_rows else 960, floor=not two_rows)

    if two_rows:
        half = (n + 1) // 2
        rows = [specs[:half], specs[half:]]
        for ri, row_specs in enumerate(rows):
            m = len(row_specs)
            z_off = (1 - ri) * 2.05
            for ci, spec in enumerate(row_specs):
                x = (ci - (m - 1) / 2.0) * 1.05
                rig, _ = import_ysm_character(spec, location=(x, 0.0, z_off), rotation_z_deg=-12.0)
                apply_pose_dicts(rig, STATIC_ACTION_POSES["Idle"], EXPRESSION_POSES.get(spec.default_expr, {}))
        add_camera((0.0, -11.0, 1.95), (0.0, 0.0, 1.90), ortho_scale=max(9.2, half * 1.14))
    else:
        for ci, spec in enumerate(specs):
            x = (ci - (n - 1) / 2.0) * 1.10
            rig, _ = import_ysm_character(spec, location=(x, 0.0, 0.0), rotation_z_deg=-12.0)
            if spec.outfit != "robot_dustie":
                apply_pose_dicts(rig, STATIC_ACTION_POSES["Idle"], EXPRESSION_POSES.get(spec.default_expr, {}))
        add_camera((0.0, -10.0, 1.05), (0.0, 0.0, 0.95), ortho_scale=max(6.2, n * 1.22))

    render_to(out_png)


def build_master_blend_and_glbs(export_glbs: bool = True) -> dict[str, Any]:
    """Assemble all 44 rigged & animated characters into `school_ysm_roster.blend` + export 44 `.glb` files."""
    clear_scene()
    setup_studio(1600, 900)
    os.makedirs(OUTPUT_ROOT, exist_ok=True)
    os.makedirs(GLB_ROOT, exist_ok=True)

    groups = ["1A", "1B", "2A", "Teacher", "Mascot"]
    col_map: dict[str, bpy.types.Collection] = {}
    for g in groups:
        c = bpy.data.collections.new(f"Class_{g}")
        bpy.context.scene.collection.children.link(c)
        col_map[g] = c

    audit: dict[str, Any] = {"total": len(CHARACTER_SPECS), "characters": []}
    row_y = {"1A": 0.0, "1B": 2.4, "2A": 4.8, "Teacher": 7.2, "Mascot": 7.2}
    group_counts: dict[str, int] = {g: 0 for g in groups}

    for spec in CHARACTER_SPECS:
        idx = group_counts[spec.group]
        group_counts[spec.group] += 1
        x = idx * 1.15 if spec.group != "Mascot" else 4.2
        y = row_y[spec.group]

        rig, mesh = import_ysm_character(spec, collection=col_map[spec.group], location=(x, y, 0.0), rotation_z_deg=0.0)
        actions = bake_all_actions_to_armature(rig)

        # Export individual game-ready GLB (at origin 0,0,0 with all NLA animations!)
        glb_path = os.path.join(GLB_ROOT, f"{spec.char_id}.glb")
        if export_glbs:
            saved_loc = rig.location.copy()
            rig.location = Vector((0.0, 0.0, 0.0))
            bpy.ops.object.select_all(action="DESELECT")
            rig.select_set(True)
            mesh.select_set(True)
            bpy.context.view_layer.objects.active = rig
            bpy.ops.export_scene.gltf(
                filepath=glb_path,
                export_format="GLB",
                use_selection=True,
                export_animations=True,
                export_animation_mode="NLA_TRACKS",
                export_nla_strips=True,
                export_skins=True,
                export_materials="EXPORT",
                export_texcoords=True,
                export_normals=True,
            )
            rig.location = saved_loc

        # Set default showcase pose/expression in master .blend
        if spec.outfit != "robot_dustie":
            apply_pose_dicts(rig, STATIC_ACTION_POSES["Idle"], EXPRESSION_POSES.get(spec.default_expr, {}))

        audit["characters"].append({
            "char_id": spec.char_id,
            "name_cn": spec.name_cn,
            "group": spec.group,
            "height_cm": spec.height_cm,
            "world_scale": round(world_scale_for_spec(spec), 4),
            "verts": len(mesh.data.vertices),
            "faces": len(mesh.data.polygons),
            "bones": len(rig.data.bones),
            "actions_baked": len(actions),
            "glb_bytes": os.path.getsize(glb_path) if os.path.exists(glb_path) else 0,
        })

    # Pack all 44 pixel-art PNG textures directly inside `school_ysm_roster.blend`!
    bpy.ops.file.pack_all()
    add_camera((8.5, -14.0, 4.2), (8.5, 3.0, 1.0), lens=38.0)

    blend_path = os.path.join(OUTPUT_ROOT, "school_ysm_roster.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    audit["blend_path"] = blend_path
    audit["blend_bytes"] = os.path.getsize(blend_path)

    audit_path = os.path.join(OUTPUT_ROOT, "ysm_audit.json")
    with open(audit_path, "w", encoding="utf-8") as f:
        json.dump(audit, f, ensure_ascii=False, indent=2)
    return audit


def export_selected_glbs(char_ids: list[str], render_out: str = "") -> list[dict[str, Any]]:
    """Fast incremental build: export specific character GLBs (with full NLA animations) & optional turnaround render."""
    os.makedirs(GLB_ROOT, exist_ok=True)
    results = []
    for cid in char_ids:
        spec = SPEC_BY_ID[cid]
        clear_scene()
        rig, mesh = import_ysm_character(spec, location=(0.0, 0.0, 0.0), rotation_z_deg=0.0)
        actions = bake_all_actions_to_armature(rig)
        glb_path = os.path.join(GLB_ROOT, f"{spec.char_id}.glb")
        bpy.ops.object.select_all(action="DESELECT")
        rig.select_set(True)
        mesh.select_set(True)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.export_scene.gltf(
            filepath=glb_path,
            export_format="GLB",
            use_selection=True,
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_nla_strips=True,
            export_skins=True,
            export_materials="EXPORT",
            export_texcoords=True,
            export_normals=True,
        )
        results.append({
            "char_id": spec.char_id,
            "name_cn": spec.name_cn,
            "verts": len(mesh.data.vertices),
            "faces": len(mesh.data.polygons),
            "actions_baked": len(actions),
            "glb_path": glb_path,
            "glb_bytes": os.path.getsize(glb_path),
        })

    if render_out:
        os.makedirs(os.path.dirname(render_out), exist_ok=True)
        render_hero_turnarounds(char_ids, render_out)
    return results


def main():
    argv = sys.argv
    extra = argv[argv.index("--") + 1:] if "--" in argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["prototype", "full", "only"], default="prototype")
    parser.add_argument("--only", type=str, default="", help="Comma-separated char_ids for --mode only")
    parser.add_argument("--render-out", type=str, default="", help="Optional turnaround PNG path for --mode only")
    parser.add_argument("--no-glb", action="store_true")
    args = parser.parse_args(extra)

    t0 = time.time()
    os.makedirs(RENDERS_ROOT, exist_ok=True)

    if args.mode == "only":
        ids = [x.strip() for x in args.only.split(",") if x.strip()]
        res = export_selected_glbs(ids, render_out=args.render_out)
        print(f"Exported {len(res)} GLBs in {time.time() - t0:.1f}s: {json.dumps(res, ensure_ascii=False)}")
        return

    if args.mode == "prototype":
        print("[1/4] Rendering 10-hero turnaround sheet (front + back)...")
        render_hero_turnarounds(HERO_IDS, os.path.join(RENDERS_ROOT, "showcase_heroes.png"))
        print("[2/4] Rendering 7-expression close-up sheet...")
        render_expressions_showcase(os.path.join(RENDERS_ROOT, "showcase_expressions.png"))
        print("[3/4] Rendering 8-action universal motion sheet...")
        render_actions_showcase(os.path.join(RENDERS_ROOT, "showcase_actions.png"))
        print("[4/4] Rendering campus scale check inside school_campus.blend...")
        render_campus_scale_check(os.path.join(RENDERS_ROOT, "showcase_campus_scale.png"))
        print(f"Prototype renders done in {time.time() - t0:.1f}s!")

    elif args.mode == "full":
        print("[1/6] Building master school_ysm_roster.blend + 44 GLBs...")
        audit = build_master_blend_and_glbs(export_glbs=not args.no_glb)
        print(f"  Master .blend: {audit['blend_bytes'] // 1024} KB, {audit['total']} characters built.")

        print("[2/6] Rendering Class 1A, 1B, 2A, Teachers+Mascot lineups...")
        for g in ("1A", "1B", "2A"):
            g_specs = [s for s in CHARACTER_SPECS if s.group == g]
            render_class_lineup(g, g_specs, os.path.join(RENDERS_ROOT, f"roster_{g}.png"))
        tm_specs = [s for s in CHARACTER_SPECS if s.group in ("Teacher", "Mascot")]
        render_class_lineup("Teachers_Mascot", tm_specs, os.path.join(RENDERS_ROOT, "roster_Teachers_Mascot.png"))

        print("[3/6] Rendering 10-hero turnaround sheet...")
        render_hero_turnarounds(HERO_IDS, os.path.join(RENDERS_ROOT, "showcase_heroes.png"))
        print("[4/6] Rendering 7-expression close-up sheet...")
        render_expressions_showcase(os.path.join(RENDERS_ROOT, "showcase_expressions.png"))
        print("[5/6] Rendering 8-action universal motion sheet...")
        render_actions_showcase(os.path.join(RENDERS_ROOT, "showcase_actions.png"))
        print("[6/6] Rendering campus scale check inside school_campus.blend...")
        render_campus_scale_check(os.path.join(RENDERS_ROOT, "showcase_campus_scale.png"))
        print(f"FULL YSM production completed in {time.time() - t0:.1f}s!")


if __name__ == "__main__":
    main()
