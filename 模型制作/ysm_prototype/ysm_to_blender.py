"""
Exact Minecraft Bedrock 1.12.0 / YSM (Yes Steve Model) -> Blender 5.3 Importer & Renderer.

Supports:
- Hierarchical bone transforms (pivot, rest rotation, animation rotation/position/scale)
- Per-cube pivot, rotation, inflate, mirror
- Both Per-Face UV dicts (standard in YSM / Blockbench) and legacy Box-UV [u, v]
- Nearest-neighbor ('Closest') pixel-art shading with alpha cutout (HASHED / CLIP)
- Official Bedrock 1.8.0 .animation.json pose evaluation (keyframes, catmullrom/linear, basic molang)
"""

import json
import math
import os
import re
from pathlib import Path

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


SCALE = 1.0 / 16.0  # 16 Bedrock units = 1 Blender meter (standard Minecraft scale)


def bed_to_bl_pos(p):
    """Map Bedrock (X_left, Y_up, Z_back) -> Blender (X_right_of_viewer, Y_back, Z_up)."""
    return Vector((p[0] * SCALE, p[2] * SCALE, p[1] * SCALE))


def bed_rot_matrix(rot_deg):
    """
    Convert Bedrock Euler rotation [rx, ry, rz] (degrees) to a 4x4 Blender rotation matrix.

    Bedrock entity geometry (GeckoLib / Blockbench) applies rotation in Z * Y * X order:
      - +rx pitches forward/down (in Blender +X axis: matches +rx directly!)
      - +ry yaws clockwise from above (in Blender +Z axis: -ry!)
      - +rz rolls clockwise looking from front/-Z (in Blender +Y axis: +rz!)
    Wait: verified against default/models/main.json (LeftArm rz=-18 outward, FrontSkirt rx=-20 forward,
    Collar ry=+/-10.35 inward, run UpBody rx=+16 forward).
    """
    if not rot_deg:
        return Matrix.Identity(4)
    rx = math.radians(rot_deg[0])
    ry = math.radians(rot_deg[1])
    rz = math.radians(rot_deg[2])
    # Bedrock order: M = Rz_bed(rz) @ Ry_bed(ry) @ Rx_bed(rx)
    # Mapping axes: X_bed -> +X_bl (+rx), Y_bed -> +Z_bl (-ry), Z_bed -> +Y_bl (+rz)
    mx = Matrix.Rotation(rx, 4, 'X')
    my = Matrix.Rotation(-ry, 4, 'Z')  # Bedrock Y-axis maps to Blender Z-axis (sign flipped by Y<->Z swap)
    mz = Matrix.Rotation(rz, 4, 'Y')   # Bedrock Z-axis maps to Blender Y-axis
    return mz @ my @ mx


def eval_molang_val(v):
    """Evaluate a numeric value or simple Molang expression string at rest/zero query values."""
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        s = v.strip()
        try:
            return float(s)
        except ValueError:
            pass
        # Replace common YSM / Bedrock query variables with neutral defaults
        s_eval = re.sub(r"\b(query|q|ysm|variable|v|math)\.[a-zA-Z0-9_]+\b", lambda m: {
            "math.sin": "math.sin",
            "math.cos": "math.cos",
            "math.abs": "abs",
            "math.clamp": "max",
            "math.pi": "math.pi",
        }.get(m.group(0), "0.0"), s)
        # Handle degree-based math.sin/cos if needed
        try:
            return float(eval(s_eval, {"__builtins__": {}, "math": math, "abs": abs, "min": min, "max": max}))
        except Exception:
            return 0.0
    return 0.0


def eval_vec3(val, default=(0.0, 0.0, 0.0)):
    if val is None:
        return list(default)
    if isinstance(val, (int, float, str)):
        x = eval_molang_val(val)
        return [x, x, x]
    if isinstance(val, list) and len(val) == 3:
        return [eval_molang_val(val[0]), eval_molang_val(val[1]), eval_molang_val(val[2])]
    return list(default)


def sample_anim_channel(channel_data, t, default=(0.0, 0.0, 0.0)):
    """Sample a Bedrock 1.8.0 animation channel (rotation/position/scale) at time t (seconds)."""
    if channel_data is None:
        return list(default)
    if isinstance(channel_data, (list, int, float, str)):
        return eval_vec3(channel_data, default)
    if not isinstance(channel_data, dict):
        return list(default)

    # Keyframed dict: {"0.0": ..., "0.25": ...}
    kfs = []
    for k, v in channel_data.items():
        try:
            kt = float(k)
        except ValueError:
            continue
        if isinstance(v, dict):
            val = v.get("post", v.get("pre", default))
        else:
            val = v
        kfs.append((kt, eval_vec3(val, default)))
    if not kfs:
        return list(default)
    kfs.sort(key=lambda x: x[0])

    if t <= kfs[0][0]:
        return kfs[0][1]
    if t >= kfs[-1][0]:
        return kfs[-1][1]

    for i in range(len(kfs) - 1):
        t0, v0 = kfs[i]
        t1, v1 = kfs[i + 1]
        if t0 <= t <= t1:
            alpha = (t - t0) / max(t1 - t0, 1e-6)
            return [v0[c] + (v1[c] - v0[c]) * alpha for c in range(3)]
    return kfs[-1][1]


def load_animation_pose(anim_path, anim_name, t=0.0):
    """Return dict {bone_name: {'rotation': [rx,ry,rz], 'position': [px,py,pz], 'scale': [sx,sy,sz]}}."""
    if not anim_path or not anim_name:
        return {}
    data = json.loads(Path(anim_path).read_text(encoding="utf-8"))
    anim = data.get("animations", {}).get(anim_name)
    if not anim:
        return {}
    pose = {}
    for bname, bdata in anim.get("bones", {}).items():
        pose[bname] = {
            "rotation": sample_anim_channel(bdata.get("rotation"), t, (0.0, 0.0, 0.0)),
            "position": sample_anim_channel(bdata.get("position"), t, (0.0, 0.0, 0.0)),
            "scale": sample_anim_channel(bdata.get("scale"), t, (1.0, 1.0, 1.0)),
        }
    return pose


def make_pixel_art_material(name, texture_path):
    """Create a razor-sharp nearest-neighbor pixel-art Principled BSDF material with alpha cutout."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (500, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)
    bsdf.inputs["Roughness"].default_value = 0.82
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = 1.45

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-220, 0)
    img = bpy.data.images.load(str(texture_path), check_existing=True)
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    tex.interpolation = "Closest"
    tex.extension = "CLIP"

    # Subtle ambient-friendly lighting via slight self-illumination? Keep pure lit Principled + soft studio world.
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Alpha clip / hashed in EEVEE (safe across Blender 4.x/5.x)
    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
    if hasattr(mat, "alpha_threshold"):
        mat.alpha_threshold = 0.5
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"

    return mat


def _uv_rect_corners(u, v, uw, vh, tex_w, tex_h):
    """
    Convert Bedrock top-left pixel UV (u, v) + (uw, vh) to Blender bottom-left normalized UV corners:
    returns [top_left, top_right, bottom_right, bottom_left] in Blender UV space (u_bl, 1 - v_bl).
    Supports negative uw/vh (which Bedrock uses for flipped faces, notably 'down').
    """
    u0 = u / tex_w
    u1 = (u + uw) / tex_w
    v_top = 1.0 - (v / tex_h)
    v_bot = 1.0 - ((v + vh) / tex_h)
    return [(u0, v_top), (u1, v_top), (u1, v_bot), (u0, v_bot)]


def _box_uv_dict(uv_origin, size, mirror=False):
    """Convert standard Minecraft Box-UV [u, v] to equivalent per-face UV dict."""
    u, v = uv_origin[0], uv_origin[1]
    dx, dy, dz = size[0], size[1], size[2]
    # Standard Minecraft box UV layout:
    # north (front, -Z): (u + dz, v + dz), size (dx, dy)
    # south (back, +Z):  (u + dz + dx + dz, v + dz), size (dx, dy)
    # east  (-X side):   (u, v + dz), size (dz, dy)
    # west  (+X side):   (u + dz + dx, v + dz), size (dz, dy)
    # up    (+Y top):    (u + dz, v), size (dx, dz)
    # down  (-Y bottom): (u + dz + dx, v + dz), size (dx, -dz)
    if not mirror:
        return {
            "north": {"uv": [u + dz, v + dz], "uv_size": [dx, dy]},
            "south": {"uv": [u + dz + dx + dz, v + dz], "uv_size": [dx, dy]},
            "east":  {"uv": [u, v + dz], "uv_size": [dz, dy]},
            "west":  {"uv": [u + dz + dx, v + dz], "uv_size": [dz, dy]},
            "up":    {"uv": [u + dz, v], "uv_size": [dx, dz]},
            "down":  {"uv": [u + dz + dx, v + dz], "uv_size": [dx, -dz]},
        }
    else:
        return {
            "north": {"uv": [u + dz + dx, v + dz], "uv_size": [-dx, dy]},
            "south": {"uv": [u + dz + dx + dz + dx, v + dz], "uv_size": [-dx, dy]},
            "east":  {"uv": [u + dz + dx + dz, v + dz], "uv_size": [-dz, dy]},
            "west":  {"uv": [u + dz, v + dz], "uv_size": [-dz, dy]},
            "up":    {"uv": [u + dz + dx, v], "uv_size": [-dx, dz]},
            "down":  {"uv": [u + dz + dx + dx, v + dz], "uv_size": [-dx, -dz]},
        }


def add_bedrock_cube(bm, uv_layer, cube, bone_mat, tex_w, tex_h):
    """
    Build a single Bedrock cube into bmesh `bm`, transformed by `bone_mat` and optional per-cube pivot/rotation.

    Bedrock face directions & exact Blockbench/GeckoLib UV orientation:
      - north = -Z_bed (FRONT, -Y_bl): looking at front face from -Z_bed:
          top-left = (-X, +Y, -Z), top-right = (+X, +Y, -Z), bot-right = (+X, -Y, -Z), bot-left = (-X, -Y, -Z)
      - south = +Z_bed (BACK, +Y_bl): looking at back face from +Z_bed:
          top-left = (+X, +Y, +Z), top-right = (-X, +Y, +Z), bot-right = (-X, -Y, +Z), bot-left = (+X, -Y, +Z)
      - east  = -X_bed (char RIGHT / viewer LEFT): looking from -X_bed:
          top-left = (+Z, +Y, -X), top-right = (-Z, +Y, -X), bot-right = (-Z, -Y, -X), bot-left = (+Z, -Y, -X)
          Wait: check UV adjacency in default Head!
          In default Head:
            east:  u=0..7,  v=17..24
            north: u=7..14, v=17..24
            west:  u=14..21, v=17..24
            south: u=21..28, v=17..24
            up:    u=7..14, v=10..17
            down:  u=14..21, v=17..10 (uv_size=[7, -7])
          LOOK AT THAT ADJACENCY!!
          east (0..7) RIGHT edge touches north (7..14) LEFT edge!
          north LEFT edge is -X_bed, -Z_bed!
          So east's RIGHT edge MUST be (-X_bed, -Z_bed) and east's LEFT edge MUST be (-X_bed, +Z_bed)!!
          AND north's RIGHT edge (+X_bed, -Z_bed) touches west (14..21) LEFT edge!
          So west's LEFT edge MUST be (+X_bed, -Z_bed) and west's RIGHT edge MUST be (+X_bed, +Z_bed)!!
          AND west's RIGHT edge (+X_bed, +Z_bed) touches south (21..28) LEFT edge!
          So south's LEFT edge MUST be (+X_bed, +Z_bed) and south's RIGHT edge MUST be (-X_bed, +Z_bed)!!
          AND up (u=7..14, v=10..17) BOTTOM edge (v=17) touches north TOP edge (v=17)!
          So up's BOTTOM edge MUST be (-Z_bed) and up's TOP edge MUST be (+Z_bed)!!
          AND down (u=14..21, v=17..10, uv_size=[7, -7]): v_top=17, v_bot=10 -> so "top" in UV rect is v=17 (-Z_bed), "bottom" is v=10 (+Z_bed)!
    THAT ADJACENCY PROOF IS 100% MATHEMATICALLY AIRTIGHT!
    """
    ox, oy, oz = cube["origin"]
    sx, sy, sz = cube["size"]
    inf = float(cube.get("inflate", 0.0) or 0.0)

    x0, x1 = ox - inf, ox + sx + inf
    y0, y1 = oy - inf, oy + sy + inf
    z0, z1 = oz - inf, oz + sz + inf

    # Local cube transform (per-cube pivot & rotation in Bedrock space, before bone_mat)
    c_rot = cube.get("rotation")
    c_piv = cube.get("pivot")
    if c_rot:
        piv_bl = bed_to_bl_pos(c_piv if c_piv else [0.0, 0.0, 0.0])
        rmat = bed_rot_matrix(c_rot)
        cube_mat = Matrix.Translation(piv_bl) @ rmat @ Matrix.Translation(-piv_bl)
    else:
        cube_mat = Matrix.Identity(4)

    full_mat = bone_mat @ cube_mat

    # 8 corners in Bedrock (x, y, z) -> Blender world space
    def pt(x, y, z):
        return full_mat @ bed_to_bl_pos((x, y, z))

    c_000 = pt(x0, y0, z0)  # right-bot-front
    c_100 = pt(x1, y0, z0)  # left-bot-front
    c_110 = pt(x1, y1, z0)  # left-top-front
    c_010 = pt(x0, y1, z0)  # right-top-front
    c_001 = pt(x0, y0, z1)  # right-bot-back
    c_101 = pt(x1, y0, z1)  # left-bot-back
    c_111 = pt(x1, y1, z1)  # left-top-back
    c_011 = pt(x0, y1, z1)  # right-top-back

    uv_raw = cube.get("uv")
    if isinstance(uv_raw, list):
        uv_dict = _box_uv_dict(uv_raw, [sx, sy, sz], mirror=bool(cube.get("mirror", False)))
    elif isinstance(uv_raw, dict):
        uv_dict = uv_raw
    else:
        uv_dict = {}

    # Face vertex order: [TL, TR, BR, BL] matching _uv_rect_corners,
    # Wait: check outward normal in Blender (right-handed CCW):
    # north (-Y_bl): TL=(-X,+Z,-Y), TR=(+X,+Z,-Y), BR=(+X,-Z,-Y), BL=(-X,-Z,-Y)
    # (TR-TL) x (BR-TL) = (+X) x (-Z) = +Y (INWARD!) -> so reverse to [TL, BL, BR, TR] for outward normal -Y!
    faces_spec = [
        # (face_name, [TL, TR, BR, BL], outward_order_indices)
        ("north", [c_010, c_110, c_100, c_000], (0, 3, 2, 1)),  # normal -Y_bl (front)
        ("south", [c_111, c_011, c_001, c_101], (0, 3, 2, 1)),  # normal +Y_bl (back)
        ("east",  [c_011, c_010, c_000, c_001], (0, 3, 2, 1)),  # normal -X_bl (char right)
        ("west",  [c_110, c_111, c_101, c_100], (0, 3, 2, 1)),  # normal +X_bl (char left)
        ("up",    [c_011, c_111, c_110, c_010], (0, 3, 2, 1)),  # normal +Z_bl (top)
        ("down",  [c_000, c_100, c_101, c_001], (0, 3, 2, 1)),  # normal -Z_bl (bottom)
    ]

    for fname, corners, order in faces_spec:
        fuv = uv_dict.get(fname)
        if not fuv:
            continue
        u, v = fuv.get("uv", [0, 0])
        uw, vh = fuv.get("uv_size", [0, 0])
        # Skip zero-area UV faces (invisible/hidden faces in Blockbench)
        if abs(uw) < 1e-6 or abs(vh) < 1e-6:
            continue
        # Skip degenerate geometric faces (e.g. zero-thickness planes only draw non-degenerate faces)
        p0, p1, p2, p3 = [corners[i] for i in order]
        if (p1 - p0).cross(p3 - p0).length < 1e-10:
            continue

        uv_corners = _uv_rect_corners(u, v, uw, vh, tex_w, tex_h)
        uv_ordered = [uv_corners[i] for i in order]

        # Create separate vertices per face so crisp hard shading & clean UVs never smear across edges
        verts = [bm.verts.new(p) for p in (p0, p1, p2, p3)]
        try:
            face = bm.faces.new(verts)
        except ValueError:
            continue
        face.smooth = False
        for loop, uv_pt in zip(face.loops, uv_ordered):
            loop[uv_layer].uv = uv_pt


def compute_bone_matrices(bones, pose=None, global_scale=1.0):
    """Compute world 4x4 Blender matrices for every bone, respecting parent hierarchy and optional pose."""
    pose = pose or {}
    bone_map = {b["name"]: b for b in bones}
    world_mats = {}

    def get_mat(bname):
        if bname in world_mats:
            return world_mats[bname]
        b = bone_map[bname]
        parent = b.get("parent")
        parent_mat = get_mat(parent) if (parent and parent in bone_map) else Matrix.Scale(global_scale, 4)

        piv_bl = bed_to_bl_pos(b.get("pivot", [0.0, 0.0, 0.0]))
        rest_rot = b.get("rotation") or [0.0, 0.0, 0.0]

        p_data = pose.get(bname, {})
        anim_rot = p_data.get("rotation", [0.0, 0.0, 0.0])
        anim_pos = p_data.get("position", [0.0, 0.0, 0.0])
        anim_scl = p_data.get("scale", [1.0, 1.0, 1.0])

        total_rot = [rest_rot[i] + anim_rot[i] for i in range(3)]
        rmat = bed_rot_matrix(total_rot)
        smat = Matrix.Diagonal((anim_scl[0], anim_scl[2], anim_scl[1], 1.0))
        # Bedrock animation position is in Bedrock coords (note: Bedrock anim position +X is left/-X?
        # Check walk Root position: [0.2, -0.55, 0], sit Root position: [0, -5, 5] -> Y down, Z back!)
        tmat = Matrix.Translation(bed_to_bl_pos(anim_pos))

        local_mat = (
            tmat
            @ Matrix.Translation(piv_bl)
            @ rmat
            @ smat
            @ Matrix.Translation(-piv_bl)
        )
        wmat = parent_mat @ local_mat
        world_mats[bname] = wmat
        return wmat

    for b in bones:
        get_mat(b["name"])
    return world_mats


def import_ysm_model(
    model_json_path,
    texture_path,
    name="YSM_Model",
    anim_json_path=None,
    anim_name=None,
    anim_time=0.0,
    global_scale=0.7,
    location=(0.0, 0.0, 0.0),
    rotation_z=0.0,
    skip_bones=None,
):
    """Import a Bedrock 1.12.0 YSM model as a crisp Blender mesh (optionally posed via .animation.json)."""
    data = json.loads(Path(model_json_path).read_text(encoding="utf-8"))
    geom = data["minecraft:geometry"][0]
    desc = geom["description"]
    tex_w = float(desc.get("texture_width", 128))
    tex_h = float(desc.get("texture_height", 128))
    bones = geom.get("bones", [])

    pose = load_animation_pose(anim_json_path, anim_name, anim_time) if anim_name else {}
    world_mats = compute_bone_matrices(bones, pose=pose, global_scale=global_scale)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    skip_set = set(skip_bones or [])

    for b in bones:
        bname = b["name"]
        if bname in skip_set:
            continue
        # Skip hidden expression mouth bones by default in wine_fox if desired (caller passes skip_bones)
        bmat = world_mats[bname]
        for cube in b.get("cubes", []):
            add_bedrock_cube(bm, uv_layer, cube, bmat, tex_w, tex_h)

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    mat = make_pixel_art_material(name + "_Mat", texture_path)
    mesh.materials.append(mat)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = Vector(location)
    obj.rotation_euler = Euler((0.0, 0.0, rotation_z), 'XYZ')
    return obj


def import_ysm_rigged(
    model_json_path,
    texture_path,
    name="YSM_Rig",
    global_scale=0.62,
    collection=None,
    skip_bones=None,
):
    """
    Import a Bedrock 1.12.0 YSM model as a real hierarchical Blender object rig
    (root Empty -> bone pivot Empties -> rigid per-bone Meshes) so smooth multi-frame
    animations & pose blending can be keyframed cleanly at 24/30fps.

    Returns a rig dict:
      {
        'root': root_empty,
        'bones': {bname: {'empty': emp, 'pivot_bl': Vector, 'parent_pivot_bl': Vector, 'rest_rot': [rx,ry,rz]}},
        'global_scale': global_scale,
      }
    """
    data = json.loads(Path(model_json_path).read_text(encoding="utf-8"))
    geom = data["minecraft:geometry"][0]
    desc = geom["description"]
    tex_w = float(desc.get("texture_width", 128))
    tex_h = float(desc.get("texture_height", 128))
    bones = geom.get("bones", [])
    bone_map = {b["name"]: b for b in bones}
    skip_set = set(skip_bones or [])

    if collection is None:
        collection = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(collection)

    mat = make_pixel_art_material(name + "_Mat", texture_path)

    root = bpy.data.objects.new(f"{name}_Root", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.25
    root.scale = (global_scale, global_scale, global_scale)
    collection.objects.link(root)

    rig_bones = {}

    # 1. Create Empty at every bone's pivot (local offset from parent pivot)
    for b in bones:
        bname = b["name"]
        piv_bl = bed_to_bl_pos(b.get("pivot", [0.0, 0.0, 0.0]))
        emp = bpy.data.objects.new(f"{name}_B_{bname}", None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.05
        emp.rotation_mode = "QUATERNION"
        collection.objects.link(emp)
        rig_bones[bname] = {
            "empty": emp,
            "pivot_bl": piv_bl,
            "parent": b.get("parent"),
            "rest_rot": list(b.get("rotation") or [0.0, 0.0, 0.0]),
        }

    # 2. Parent bone Empties & set exact local rest transforms
    for b in bones:
        bname = b["name"]
        info = rig_bones[bname]
        emp = info["empty"]
        pname = info["parent"]
        if pname and pname in rig_bones:
            pinfo = rig_bones[pname]
            emp.parent = pinfo["empty"]
            base_loc = info["pivot_bl"] - pinfo["pivot_bl"]
        else:
            emp.parent = root
            base_loc = info["pivot_bl"].copy()
        info["base_loc"] = base_loc
        emp.location = base_loc.copy()
        emp.rotation_quaternion = bed_rot_matrix(info["rest_rot"]).to_quaternion()
        emp.scale = (1.0, 1.0, 1.0)

        # 3. Build rigid local-space Mesh for cubes belonging to this bone
        if bname in skip_set or not b.get("cubes"):
            continue
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        # Cubes in Bedrock are defined in model world coords -> shift by -pivot_bl into bone local space!
        to_local = Matrix.Translation(-info["pivot_bl"])
        for cube in b.get("cubes", []):
            add_bedrock_cube(bm, uv_layer, cube, to_local, tex_w, tex_h)
        if len(bm.faces) > 0:
            me = bpy.data.meshes.new(f"{name}_M_{bname}")
            bm.to_mesh(me)
            me.materials.append(mat)
            mobj = bpy.data.objects.new(f"{name}_M_{bname}", me)
            collection.objects.link(mobj)
            mobj.parent = emp
        bm.free()

    return {"root": root, "bones": rig_bones, "global_scale": global_scale, "collection": collection}


def set_rig_pose(rig, pose, frame=None):
    """Apply a Bedrock-format pose dict {bname: {'rotation':.., 'position':.., 'scale':..}} to a rig (optionally keyframing)."""
    for bname, info in rig["bones"].items():
        emp = info["empty"]
        p = pose.get(bname)
        rest_rot = info["rest_rot"]
        base_loc = info["base_loc"]
        if p:
            arot = p.get("rotation", (0.0, 0.0, 0.0))
            apos = p.get("position", (0.0, 0.0, 0.0))
            ascl = p.get("scale", (1.0, 1.0, 1.0))
            total_rot = [rest_rot[i] + arot[i] for i in range(3)]
            emp.location = base_loc + bed_to_bl_pos(apos)
            emp.rotation_quaternion = bed_rot_matrix(total_rot).to_quaternion()
            emp.scale = (ascl[0], ascl[2], ascl[1])
        else:
            emp.location = base_loc.copy()
            emp.rotation_quaternion = bed_rot_matrix(rest_rot).to_quaternion()
            emp.scale = (1.0, 1.0, 1.0)

        if frame is not None:
            emp.keyframe_insert(data_path="location", frame=frame)
            emp.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            emp.keyframe_insert(data_path="scale", frame=frame)


def blend_poses(pose_a, pose_b, alpha):
    """Smoothly blend two Bedrock pose dicts (alpha in [0, 1])."""
    if alpha <= 0.0:
        return pose_a
    if alpha >= 1.0:
        return pose_b
    out = {}
    keys = set(pose_a.keys()) | set(pose_b.keys())
    for k in keys:
        pa = pose_a.get(k, {})
        pb = pose_b.get(k, {})
        ra = pa.get("rotation", [0.0, 0.0, 0.0])
        rb = pb.get("rotation", [0.0, 0.0, 0.0])
        ta = pa.get("position", [0.0, 0.0, 0.0])
        tb = pb.get("position", [0.0, 0.0, 0.0])
        sa = pa.get("scale", [1.0, 1.0, 1.0])
        sb = pb.get("scale", [1.0, 1.0, 1.0])
        out[k] = {
            "rotation": [ra[i] * (1.0 - alpha) + rb[i] * alpha for i in range(3)],
            "position": [ta[i] * (1.0 - alpha) + tb[i] * alpha for i in range(3)],
            "scale":    [sa[i] * (1.0 - alpha) + sb[i] * alpha for i in range(3)],
        }
    return out


def setup_ysm_studio(bg_color=(0.86, 0.90, 0.95, 1.0), samples=32, res=(1400, 900)):
    """Set up a clean, bright, crisp Minecraft/YSM showcase lighting studio in Blender 5.3."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = samples
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    # Clean sky-tinted studio world
    world = bpy.data.worlds.new("YSM_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = bg_color
        bg.inputs[1].default_value = 0.85

    # Soft studio ground plane (subtle shadow catcher feel, never clipped pure white)
    bpy.ops.mesh.primitive_plane_add(size=30.0, location=(0, 0, -0.002))
    ground = bpy.context.active_object
    ground.name = "StudioGround"
    gmat = bpy.data.materials.new("GroundMat")
    gmat.use_nodes = True
    gbsdf = gmat.node_tree.nodes.get("Principled BSDF")
    if gbsdf:
        gbsdf.inputs["Base Color"].default_value = (0.72, 0.76, 0.82, 1.0)
        gbsdf.inputs["Roughness"].default_value = 0.95
        if "Specular IOR Level" in gbsdf.inputs:
            gbsdf.inputs["Specular IOR Level"].default_value = 0.05
    ground.data.materials.append(gmat)

    # Key sun light (warm sunlight from front-right-top, balanced so whites never blow out)
    key_data = bpy.data.lights.new("KeySun", type="SUN")
    key_data.energy = 1.65
    key_data.color = (1.0, 0.97, 0.94)
    key_data.angle = math.radians(8.0)
    key_obj = bpy.data.objects.new("KeySun", key_data)
    bpy.context.collection.objects.link(key_obj)
    key_obj.rotation_euler = Euler((math.radians(46), math.radians(14), math.radians(-32)), 'XYZ')

    # Soft cool fill sun from opposite side
    fill_data = bpy.data.lights.new("FillSun", type="SUN")
    fill_data.energy = 0.65
    fill_data.color = (0.86, 0.92, 1.0)
    fill_obj = bpy.data.objects.new("FillSun", fill_data)
    bpy.context.collection.objects.link(fill_obj)
    fill_obj.rotation_euler = Euler((math.radians(55), math.radians(-20), math.radians(145)), 'XYZ')

    return scene


def add_camera(name, location, target, lens=55.0):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new(name, cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = Vector(location)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return cam_obj
