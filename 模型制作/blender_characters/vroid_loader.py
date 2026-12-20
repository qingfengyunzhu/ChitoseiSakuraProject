"""
vroid_loader.py
---------------
Fast, pure-Blender + NumPy loader for decoded VRoid Studio N00 assets
cached under `blender_characters/vroid_cache/`.
"""
import json
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Quaternion, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(SCRIPT_DIR, "vroid_cache")

_MESH_CACHE = {}
_SKEL_CACHE = None
_HAIR_CACHE = {}


def unity_to_blender_vec(v):
    """Unity LH (+X char-right, +Y up, +Z fwd) -> Blender RH (+X char-left, -Y fwd, +Z up)."""
    return (-float(v[0]), -float(v[2]), float(v[1]))


def unity_to_blender_arr(arr: np.ndarray) -> np.ndarray:
    """Vectorized Unity LH -> Blender RH for (N, 3) float32 array."""
    out = np.empty_like(arr)
    out[:, 0] = -arr[:, 0]
    out[:, 1] = -arr[:, 2]
    out[:, 2] = arr[:, 1]
    return out


def unity_quat_to_blender(q):
    """
    Convert Unity LH quaternion (x, y, z, w) to Blender RH Quaternion(w, x, y, z)
    under coordinate transform T = diag(-1, 1, -1) * swap(y, z):
      v_b = (-v_x, -v_z, v_y)  (det(T) = -1, reflection!).
    For a rotation matrix R_u in Unity, R_b = T @ R_u @ T^{-1}.
    Since T is orthogonal with det=-1, T @ R_u @ T^T is a valid proper RH rotation!
    """
    x, y, z, w = q
    # Build 3x3 rotation matrix from Unity quaternion (standard Hamilton)
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    Ru = np.array([
        [1 - 2 * (yy + zz), 2 * (xy - wz),     2 * (xz + wy)],
        [2 * (xy + wz),     1 - 2 * (xx + zz), 2 * (yz - wx)],
        [2 * (xz - wy),     2 * (yz + wx),     1 - 2 * (xx + yy)],
    ], dtype=np.float64)
    T = np.array([
        [-1.0,  0.0,  0.0],
        [ 0.0,  0.0, -1.0],
        [ 0.0,  1.0,  0.0],
    ], dtype=np.float64)
    Rb = T @ Ru @ T.T
    mat = Matrix((
        (Rb[0, 0], Rb[0, 1], Rb[0, 2]),
        (Rb[1, 0], Rb[1, 1], Rb[1, 2]),
        (Rb[2, 0], Rb[2, 1], Rb[2, 2]),
    ))
    return mat.to_quaternion()


def load_skeleton_tree(cache_dir=CACHE_DIR):
    global _SKEL_CACHE
    if _SKEL_CACHE is None:
        with open(os.path.join(cache_dir, "skeleton.json"), "r", encoding="utf-8") as f:
            _SKEL_CACHE = json.load(f)
    return _SKEL_CACHE


def compute_skeleton_world_transforms(cache_dir=CACHE_DIR):
    """
    Returns dict: bone_name -> {
        'pos': Vector (Blender RH),
        'rot': Quaternion (Blender RH),
        'parent': parent_name or None,
        'bip_ancestor': nearest J_Bip_* or J_Sec_* ancestor (for clean weight remapping),
    }
    """
    root = load_skeleton_tree(cache_dir)
    info = {}

    def walk(node, parent_name, p_pos, p_rot, bip_anc):
        name = node["name"]
        l_pos = Vector(unity_to_blender_vec(node["pos"]))
        l_rot = unity_quat_to_blender(node["rot"])
        w_pos = p_pos + (p_rot @ l_pos)
        w_rot = p_rot @ l_rot

        cur_bip = bip_anc
        if name.startswith("J_Bip_") or name.startswith("J_Sec_L_Bust") or name.startswith("J_Sec_R_Bust") or name == "Root":
            cur_bip = name

        info[name] = {
            "pos": w_pos,
            "rot": w_rot,
            "parent": parent_name,
            "bip_ancestor": cur_bip,
            "children": [c["name"] for c in node.get("children", [])],
        }
        for ch in node.get("children", []):
            walk(ch, name, w_pos, w_rot, cur_bip)

    walk(root, None, Vector((0.0, 0.0, 0.0)), Quaternion((1.0, 0.0, 0.0, 0.0)), "Root")
    return info


def load_vroid_mesh_data(mesh_name: str, cache_dir=CACHE_DIR):
    """Loads raw decoded VRoid mesh from vroid_cache/meshes/<mesh_name>.{json,bin}."""
    if mesh_name in _MESH_CACHE:
        return _MESH_CACHE[mesh_name]
    jpath = os.path.join(cache_dir, "meshes", f"{mesh_name}.json")
    bpath = os.path.join(cache_dir, "meshes", f"{mesh_name}.bin")
    with open(jpath, "r", encoding="utf-8") as f:
        meta = json.load(f)
    with open(bpath, "rb") as f:
        buf = f.read()

    chunks = meta["chunks"]

    def get_arr(key, dtype, cols=None):
        off, ln = chunks[key]
        if ln == 0:
            return None
        a = np.frombuffer(buf, dtype=dtype, count=ln // np.dtype(dtype).itemsize, offset=off).copy()
        if cols is not None:
            a = a.reshape(-1, cols)
        return a

    pos_u = get_arr("positions", "<f4", 3)
    nrm_u = get_arr("normals", "<f4", 3)
    uv = get_arr("uvs", "<f4", 2)

    pos_b = unity_to_blender_arr(pos_u)
    nrm_b = unity_to_blender_arr(nrm_u) if nrm_u is not None else None

    # Bone weights & indices
    off, ln = chunks["bone_weights"]
    if ln > 0:
        dt = np.dtype([("w", "<f4", 4), ("i", "<i4", 4)])
        bw_arr = np.frombuffer(buf, dtype=dt, count=ln // 32, offset=off)
        weights = bw_arr["w"].copy()
        bindices = bw_arr["i"].copy()
    else:
        weights = None
        bindices = None

    # Submeshes + auto winding check against normals
    submeshes = []
    for sm in meta["submeshes"]:
        idx = get_arr(f"submesh_{sm['index']}", "<u4", 3)
        if idx is not None and len(idx) > 0:
            if nrm_b is not None:
                # Check average dot product of geometric normal vs vertex normal
                sample = idx[: min(200, len(idx))]
                v0 = pos_b[sample[:, 0]]
                v1 = pos_b[sample[:, 1]]
                v2 = pos_b[sample[:, 2]]
                fn = np.cross(v1 - v0, v2 - v0)
                vn = nrm_b[sample[:, 0]] + nrm_b[sample[:, 1]] + nrm_b[sample[:, 2]]
                dots = np.sum(fn * vn, axis=1)
                if np.mean(dots) < 0:
                    idx = idx[:, [0, 2, 1]].copy()
            submeshes.append((sm["key"], idx))

    # Blendshapes
    blendshapes = {}
    for bi, bsm in enumerate(meta["blendshapes"]):
        d_u = get_arr(f"bs_{bi}", "<f4", 3)
        if d_u is not None:
            blendshapes[bsm["name"]] = unity_to_blender_arr(d_u)

    data = {
        "name": mesh_name,
        "positions": pos_b,
        "normals": nrm_b,
        "uvs": uv,
        "bone_names": meta["bone_names"],
        "weights": weights,
        "bone_indices": bindices,
        "submeshes": submeshes,
        "blendshapes": blendshapes,
        "bs_meta": meta["blendshapes"],
    }
    _MESH_CACHE[mesh_name] = data
    return data


def create_vroid_mesh_object(
    mesh_name: str,
    obj_name: str,
    collection,
    materials_by_submesh=None,
    scale_vec=(1.0, 1.0, 1.0),
    offset_vec=(0.0, 0.0, 0.0),
    keep_blendshapes=False,
    bake_blendshapes=None,
    armature_obj=None,
    skel_info=None,
    override_bone=None,
    cache_dir=CACHE_DIR,
):
    """
    Instantiates a VRoid N00 mesh as a Blender Mesh Object with:
      - Exact UVs & smooth shading
      - Per-submesh materials
      - Optional baked static blendshapes (e.g. Glasses Frame01, Male, etc.)
      - Optional live Blender Shape Keys (for M_N00_000_00_Face expressions!)
      - Clean vertex group weights mapped onto our unified VRM Armature!
    """
    data = load_vroid_mesh_data(mesh_name, cache_dir=cache_dir)
    pos = data["positions"].copy()

    # Apply static baked blendshapes (e.g. glasses frame style, body shape, fangs)
    if bake_blendshapes:
        for bs_name, weight in bake_blendshapes.items():
            if weight != 0.0 and bs_name in data["blendshapes"]:
                pos += data["blendshapes"][bs_name] * float(weight)

    sx, sy, sz = scale_vec
    ox, oy, oz = offset_vec
    pos[:, 0] = pos[:, 0] * sx + ox
    pos[:, 1] = pos[:, 1] * sy + oy
    pos[:, 2] = pos[:, 2] * sz + oz

    # Concatenate submesh triangles and track material indices
    all_tris = []
    mat_ids = []
    submesh_keys = []
    for si, (sm_key, idx) in enumerate(data["submeshes"]):
        submesh_keys.append(sm_key)
        all_tris.append(idx)
        mat_ids.append(np.full(len(idx), si, dtype=np.int32))
    if not all_tris:
        return None
    tris = np.vstack(all_tris)
    tri_mats = np.concatenate(mat_ids)

    me = bpy.data.meshes.new(obj_name)
    me.from_pydata(pos.tolist(), [], tris.tolist())

    # Assign materials
    for sm_key in submesh_keys:
        mat = None
        if materials_by_submesh:
            if sm_key in materials_by_submesh:
                mat = materials_by_submesh[sm_key]
            else:
                # substring match fallback
                for mk, mv in materials_by_submesh.items():
                    if mk in sm_key or sm_key in mk:
                        mat = mv
                        break
                if mat is None and "_default" in materials_by_submesh:
                    mat = materials_by_submesh["_default"]
        if mat is not None:
            me.materials.append(mat)
        else:
            m = bpy.data.materials.get("VRoid_Default_Mat")
            if m is None:
                m = bpy.data.materials.new("VRoid_Default_Mat")
                m.use_nodes = True
            me.materials.append(m)

    if len(me.polygons) == len(tri_mats):
        me.polygons.foreach_set("material_index", tri_mats.tolist())
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))

    # Set UVs
    uv = data["uvs"]
    if uv is not None and len(uv) == len(pos):
        uv_layer = me.uv_layers.new(name="UVMap")
        loop_vidx = np.empty(len(me.loops), dtype=np.int32)
        me.loops.foreach_get("vertex_index", loop_vidx)
        loop_uvs = uv[loop_vidx].reshape(-1)
        uv_layer.data.foreach_set("uv", loop_uvs.tolist())

    me.update()

    obj = bpy.data.objects.new(obj_name, me)
    collection.objects.link(obj)

    # Create live Shape Keys if requested (e.g. Face expressions!)
    if keep_blendshapes and data["blendshapes"]:
        basis = obj.shape_key_add(name="Basis", from_mix=False)
        basis.value = 0.0
        for bs_name, delta in data["blendshapes"].items():
            # Keep compact clean key name (strip 'Face.M_F00_000_00_' or 'Face.M_N00_000_00_'? No, keep readable short name!)
            short_name = bs_name
            if short_name.startswith("Face.M_F00_000_00_"):
                short_name = short_name[len("Face.M_F00_000_00_"):]
            elif short_name.startswith("Face.M_N00_000_00_"):
                short_name = short_name[len("Face.M_N00_000_00_"):]
            elif short_name.startswith("Face.M_M00_000_00_"):
                continue  # Skip duplicate M00 male expressions on female school characters!
            sk = obj.shape_key_add(name=short_name, from_mix=False)
            sk.value = 0.0  # CRITICAL Blender 5.3 fix: shape_key_add defaults value to 1.0!
            d_scaled = delta.copy()
            d_scaled[:, 0] *= sx
            d_scaled[:, 1] *= sy
            d_scaled[:, 2] *= sz
            target_pos = pos + d_scaled
            sk.data.foreach_set("co", target_pos.reshape(-1).tolist())

    # Bind vertex weights to unified Armature
    if armature_obj is not None:
        if override_bone is not None:
            vg = obj.vertex_groups.new(name=override_bone)
            vg.add(list(range(len(pos))), 1.0, "REPLACE")
        elif data["weights"] is not None and data["bone_names"]:
            valid_bones = set(armature_obj.data.bones.keys())
            bnames = data["bone_names"]
            # Map each mesh bone index -> valid armature bone name
            bone_remap = []
            for bn in bnames:
                clean = bn.replace("$Additional:", "")
                if clean in valid_bones:
                    bone_remap.append(clean)
                elif skel_info and clean in skel_info:
                    anc = skel_info[clean]["bip_ancestor"]
                    bone_remap.append(anc if anc in valid_bones else "J_Bip_C_Hips")
                else:
                    # Fallback heuristics for clothing/accessory secondary bones
                    if "Head" in clean or "Glasses" in clean or "Ear" in clean or "Hair" in clean:
                        bone_remap.append("J_Bip_C_Head")
                    elif "Neck" in clean or "Tie" in clean:
                        bone_remap.append("J_Bip_C_UpperChest")
                    elif "Skirt" in clean or "Bottoms" in clean:
                        if "_L_" in clean or "Left" in clean:
                            bone_remap.append("J_Bip_L_UpperLeg")
                        elif "_R_" in clean or "Right" in clean:
                            bone_remap.append("J_Bip_R_UpperLeg")
                        else:
                            bone_remap.append("J_Bip_C_Hips")
                    else:
                        bone_remap.append("J_Bip_C_Hips")

            # Accumulate weights per target bone
            vg_cache = {}
            w_arr = data["weights"]
            i_arr = data["bone_indices"]
            for vi in range(len(pos)):
                accum = {}
                for k in range(4):
                    w = float(w_arr[vi, k])
                    if w < 1e-5:
                        continue
                    bi = int(i_arr[vi, k])
                    if 0 <= bi < len(bone_remap):
                        tb = bone_remap[bi]
                        accum[tb] = accum.get(tb, 0.0) + w
                for tb, w in accum.items():
                    vg = vg_cache.get(tb)
                    if vg is None:
                        vg = obj.vertex_groups.new(name=tb)
                        vg_cache[tb] = vg
                    vg.add([vi], min(1.0, w), "REPLACE")

        obj.parent = armature_obj
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = armature_obj

    return obj


def build_vroid_armature(arm_name: str, collection, height_scale=1.0, width_scale=1.0, cache_dir=CACHE_DIR):
    """
    Creates a clean unified VRM Humanoid Armature from VRoid N00.skeleton.
    Keeps all J_Bip_* humanoid bones + J_Sec_L/R_Bust1 (clean ~57 bones,
    perfectly compatible with VRM/Unity/Unreal/Godot and our Action library!).
    """
    skel_info = compute_skeleton_world_transforms(cache_dir=cache_dir)

    # Select all core humanoid bones (Root + J_Bip_* + J_Sec_L/R_Bust1)
    keep_bones = []
    for bn in skel_info:
        if bn == "Root" or bn.startswith("J_Bip_") or bn in ("J_Sec_L_Bust1", "J_Sec_R_Bust1"):
            if bn.endswith("_end"):
                continue
            keep_bones.append(bn)

    arm_data = bpy.data.armatures.new(arm_name)
    arm_data.display_type = "STICK"
    arm_obj = bpy.data.objects.new(arm_name, arm_data)
    collection.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = arm_data.edit_bones

    def scale_pos(p: Vector) -> Vector:
        return Vector((p.x * width_scale, p.y * width_scale, p.z * height_scale))

    # Preferred child for bone tail direction
    tail_child_pref = {
        "Root": "J_Bip_C_Hips",
        "J_Bip_C_Hips": "J_Bip_C_Spine",
        "J_Bip_C_Spine": "J_Bip_C_Chest",
        "J_Bip_C_Chest": "J_Bip_C_UpperChest",
        "J_Bip_C_UpperChest": "J_Bip_C_Neck",
        "J_Bip_C_Neck": "J_Bip_C_Head",
        "J_Bip_L_Shoulder": "J_Bip_L_UpperArm",
        "J_Bip_L_UpperArm": "J_Bip_L_LowerArm",
        "J_Bip_L_LowerArm": "J_Bip_L_Hand",
        "J_Bip_R_Shoulder": "J_Bip_R_UpperArm",
        "J_Bip_R_UpperArm": "J_Bip_R_LowerArm",
        "J_Bip_R_LowerArm": "J_Bip_R_Hand",
        "J_Bip_L_UpperLeg": "J_Bip_L_LowerLeg",
        "J_Bip_L_LowerLeg": "J_Bip_L_Foot",
        "J_Bip_L_Foot": "J_Bip_L_ToeBase",
        "J_Bip_R_UpperLeg": "J_Bip_R_LowerLeg",
        "J_Bip_R_LowerLeg": "J_Bip_R_Foot",
        "J_Bip_R_Foot": "J_Bip_R_ToeBase",
    }

    created = {}
    for bn in keep_bones:
        eb = ebones.new(bn)
        head = scale_pos(skel_info[bn]["pos"])
        eb.head = head

        # Determine nice readable tail
        tail = None
        if bn in tail_child_pref and tail_child_pref[bn] in skel_info:
            tail = scale_pos(skel_info[tail_child_pref[bn]]["pos"])
        elif bn == "J_Bip_C_Head":
            tail = head + Vector((0.0, 0.0, 0.19 * height_scale))
        elif bn.endswith("_Hand"):
            side = 1.0 if "_L_" in bn else -1.0
            tail = head + Vector((side * 0.07 * width_scale, 0.0, -0.02 * height_scale))
        elif bn.endswith("_ToeBase"):
            tail = head + Vector((0.0, -0.055 * width_scale, 0.0))
        elif "Bust" in bn:
            tail = head + Vector((0.0, -0.05 * width_scale, 0.0))
        else:
            # Find direct kept child or _end child
            ch_list = skel_info[bn]["children"]
            if ch_list:
                tail = scale_pos(skel_info[ch_list[0]]["pos"])
            else:
                tail = head + Vector((0.0, 0.0, 0.03 * height_scale))

        if (tail - head).length < 0.005:
            tail = head + Vector((0.0, 0.0, 0.03 * height_scale))
        eb.tail = tail

        # Consistent clean roll so local X/Y/Z axes are predictable for procedural Actions!
        if any(k in bn for k in ("Shoulder", "UpperArm", "LowerArm", "Hand")):
            # Align local +Z to World Forward (-Y): then +rx ALWAYS bends forward on BOTH L & R!
            eb.align_roll(Vector((0.0, -1.0, 0.0)))
        else:
            eb.roll = 0.0

        created[bn] = eb

    # Wire parent hierarchy
    for bn in keep_bones:
        if bn == "Root":
            continue
        p = skel_info[bn]["parent"]
        while p is not None and p not in created:
            p = skel_info[p]["parent"]
        if p is not None and p in created:
            created[bn].parent = created[p]
            created[bn].use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")

    # Set XYZ Euler rotation mode on all pose bones for clean animation curves
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    return arm_obj, skel_info


# ---------------------------------------------------------------------------
# VRoid Hair Preset Geometry Generator
# ---------------------------------------------------------------------------
def load_hair_preset(preset_id: str, cache_dir=CACHE_DIR):
    if preset_id in _HAIR_CACHE:
        return _HAIR_CACHE[preset_id]
    path = os.path.join(cache_dir, "hair_presets", f"{preset_id}.json")
    if not os.path.exists(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        d = json.load(f)
    _HAIR_CACHE[preset_id] = d
    return d


def _catmull_rom(pts, subdiv=2):
    """Smooth Catmull-Rom subdivision for (N, D) array."""
    n = len(pts)
    if n < 3 or subdiv <= 1:
        return pts
    out = []
    for i in range(n - 1):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(n - 1, i + 2)]
        steps = subdiv if i < n - 2 else subdiv + 1
        for s in range(steps):
            t = s / float(subdiv)
            t2 = t * t
            t3 = t2 * t
            val = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(val)
    return np.array(out, dtype=np.float32)


def build_vroid_hair_presets_object(
    preset_ids,
    obj_name: str,
    collection,
    material,
    scale_vec=(1.0, 1.0, 1.0),
    offset_vec=(0.0, 0.0, 0.0),
    head_origin_unity=(0.0, 1.655, -0.020),
    width_mult=1.0,
    thick_mult=1.0,
    length_scale=1.0,
    mirror_x=False,
    armature_obj=None,
    cache_dir=CACHE_DIR,
):
    """
    Converts one or more decoded VRoid Hair presets (`HairFront_001`, `HairBack_103`,
    `HairTied_635`, `HairAhoge_506`, etc.) into a clean, volumetric anime hair mesh
    using VRoid's exact 3D control-point splines + surface normals + diamond cross-sections!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    sx, sy, sz = scale_vec
    ox, oy, oz = offset_vec
    hx, hy, hz = head_origin_unity

    # Diamond / arched ribbon cross-section (5 verts around, closed or 4-sided diamond for clean anime volume)
    # Local (u_side, v_out):
    profile = [
        (-1.0,  0.0),
        ( 0.0,  1.0),
        ( 1.0,  0.0),
        ( 0.0, -0.45),
    ]
    n_prof = len(profile)
    u_coords = [0.05, 0.50, 0.95, 0.50]

    def add_strand_to_bm(strand, flip_x=False):
        pts_u = np.array(strand["pts"], dtype=np.float32)
        nrm_u = np.array(strand["norms"], dtype=np.float32)
        w_prof = np.array(strand["widths"], dtype=np.float32)
        if len(pts_u) < 2:
            return

        if flip_x:
            pts_u[:, 0] = -pts_u[:, 0]
            nrm_u[:, 0] = -nrm_u[:, 0]

        # Optional vertical length stretch below root
        if abs(length_scale - 1.0) > 1e-3:
            root_y = pts_u[0, 1]
            pts_u[:, 1] = root_y + (pts_u[:, 1] - root_y) * length_scale

        # Shift from PartOrigin local Unity space to World Unity space -> Blender RH
        pts_u[:, 0] += hx
        pts_u[:, 1] += hy
        pts_u[:, 2] += hz

        pts_b = unity_to_blender_arr(pts_u)
        nrm_b = unity_to_blender_arr(nrm_u)

        # Subdivide smoothly
        subdiv = 2 if len(pts_b) <= 12 else 1
        pts_s = _catmull_rom(pts_b, subdiv=subdiv)
        nrm_s = _catmull_rom(nrm_b, subdiv=subdiv)
        w_s = _catmull_rom(w_prof.reshape(-1, 1), subdiv=subdiv).reshape(-1)

        # Apply character height/width scale
        pts_s[:, 0] = pts_s[:, 0] * sx + ox
        pts_s[:, 1] = pts_s[:, 1] * sy + oy
        pts_s[:, 2] = pts_s[:, 2] * sz + oz

        # Determine strand width & thickness in meters
        # Keep front bangs sleeker so eyes stay crystal-clear; keep back/long strands lush & gap-free!
        is_front_strand = float(pts_u[:, 2].mean()) > 0.035
        local_w_mult = (width_mult * 0.68) if is_front_strand else width_mult
        base_half_w = max(0.005, min(0.022, float(strand.get("width", 0.12)) * 0.105)) * local_w_mult * sx
        base_thick = max(0.003, min(0.014, float(strand.get("thick", 0.008)) * 0.78)) * thick_mult * sx

        m = len(pts_s)
        rings = []
        for i in range(m):
            t = i / float(max(1, m - 1))
            # Tangent
            if i == 0:
                tang = pts_s[1] - pts_s[0]
            elif i == m - 1:
                tang = pts_s[-1] - pts_s[-2]
            else:
                tang = pts_s[i + 1] - pts_s[i - 1]
            tlen = float(np.linalg.norm(tang))
            if tlen < 1e-6:
                tang = np.array([0.0, 0.0, -1.0], dtype=np.float32)
            else:
                tang = tang / tlen

            # Normal orthogonalized to tangent
            nrm = nrm_s[i]
            nrm = nrm - np.dot(nrm, tang) * tang
            nlen = float(np.linalg.norm(nrm))
            if nlen < 1e-5:
                # fallback radial outward from head center
                hc = np.array([ox, oy, 1.54 * sz + oz], dtype=np.float32)
                nrm = pts_s[i] - hc
                nrm = nrm - np.dot(nrm, tang) * tang
                nlen = float(np.linalg.norm(nrm))
                nrm = nrm / max(1e-5, nlen)
            else:
                nrm = nrm / nlen

            side = np.cross(tang, nrm)
            slen = float(np.linalg.norm(side))
            side = side / max(1e-5, slen)

            # Anime taper: soft root fade-in, crisp sharp tip!
            root_fade = min(1.0, t * 4.5 + 0.35)
            tip_taper = max(0.04, (1.0 - t) ** 0.72)
            wp = max(0.25, min(1.8, float(w_s[i])))
            hw = base_half_w * wp * root_fade * tip_taper
            ht = base_thick * root_fade * tip_taper

            ring = []
            for pu, pv in profile:
                co = pts_s[i] + side * (pu * hw) + nrm * (pv * ht)
                ring.append(bm.verts.new((float(co[0]), float(co[1]), float(co[2]))))
            rings.append((ring, t))

        # Connect rings
        for i in range(m - 1):
            r0, t0 = rings[i]
            r1, t1 = rings[i + 1]
            v0_uv = 1.0 - t0  # root at v=1, tip at v=0 (matches VRoid hair texture gradient!)
            v1_uv = 1.0 - t1
            for j in range(n_prof):
                jn = (j + 1) % n_prof
                try:
                    f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
                    f.smooth = True
                    uvs_f = [
                        (u_coords[j], v0_uv),
                        (u_coords[j], v1_uv),
                        (u_coords[jn], v1_uv),
                        (u_coords[jn], v0_uv),
                    ]
                    for loop, uv_xy in zip(f.loops, uvs_f):
                        loop[uv_layer].uv = uv_xy
                except ValueError:
                    pass
        # Cap tip cleanly
        try:
            f_tip = bm.faces.new(rings[-1][0])
            f_tip.smooth = True
        except ValueError:
            pass

    for pid in preset_ids:
        preset = load_hair_preset(pid, cache_dir=cache_dir)
        if not preset:
            continue
        for grp in preset["groups"]:
            for strand in grp["strands"]:
                add_strand_to_bm(strand, flip_x=False)
                if mirror_x:
                    add_strand_to_bm(strand, flip_x=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(obj_name)
    bm.to_mesh(me)
    bm.free()

    if material is not None:
        me.materials.append(material)

    obj = bpy.data.objects.new(obj_name, me)
    collection.objects.link(obj)

    if armature_obj is not None:
        vg = obj.vertex_groups.new(name="J_Bip_C_Head")
        vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
        obj.parent = armature_obj
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = armature_obj

    return obj
