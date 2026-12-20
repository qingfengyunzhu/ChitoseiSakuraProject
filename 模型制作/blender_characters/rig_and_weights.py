"""Unified humanoid game-ready Armature builder and deterministic analytical skin weight assignment."""

import math
import bpy
from mathutils import Vector

from .character_specs import CharacterSpec
from .proportions import BodyLandmarks


HUMANOID_BONES = [
    "root", "pelvis", "spine", "spine_upper", "chest", "neck", "head",
    "clavicle.L", "upper_arm.L", "forearm.L", "hand.L",
    "clavicle.R", "upper_arm.R", "forearm.R", "hand.R",
    "thigh.L", "shin.L", "foot.L", "toe.L",
    "thigh.R", "shin.R", "foot.R", "toe.R",
    "skirt_f", "skirt_b", "skirt_l", "skirt_r",
    "hair_back", "hair_l", "hair_r",
]


def _add_bone(
    ebones,
    name: str,
    head: Vector,
    tail: Vector,
    parent_name: str | None = None,
    use_connect: bool = False,
    roll_z_target: Vector | None = None,
):
    b = ebones.new(name)
    b.head = head.copy()
    b.tail = tail.copy()
    if parent_name is not None:
        b.parent = ebones[parent_name]
        b.use_connect = use_connect
    if roll_z_target is not None:
        b.align_roll(roll_z_target)
    return b


def build_humanoid_armature(spec: CharacterSpec, lm: BodyLandmarks) -> bpy.types.Object:
    """Create the standardized 30-bone humanoid Armature scaled cleanly to the character's exact landmarks."""
    arm_data = bpy.data.armatures.new(f"ArmData_{spec.char_id}")
    arm_data.display_type = "OCTAHEDRAL"
    arm_obj = bpy.data.objects.new(f"Rig_{spec.char_id}", arm_data)
    bpy.context.collection.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    s = lm.height / 1.62

    # 1) Root & Torso Spine Chain (local +Y = world +Z, local +Z = world -Y -> local +X = world +X)
    #    => +X Euler pitches FORWARD, -X pitches BACKWARD!
    fwd = Vector((0.0, -1.0, 0.0))
    _add_bone(eb, "root", Vector((0, 0, 0)), Vector((0, 0, 0.18 * s)), roll_z_target=fwd)
    _add_bone(eb, "pelvis", Vector((0, 0, lm.pelvis_z)), Vector((0, 0, lm.waist_z)), "root", False, roll_z_target=fwd)
    _add_bone(eb, "spine", Vector((0, 0, lm.waist_z)), Vector((0, 0, (lm.waist_z + lm.chest_z) * 0.5)), "pelvis", True, roll_z_target=fwd)
    _add_bone(eb, "spine_upper", Vector((0, 0, (lm.waist_z + lm.chest_z) * 0.5)), Vector((0, 0, lm.chest_z)), "spine", True, roll_z_target=fwd)
    _add_bone(eb, "chest", Vector((0, 0, lm.chest_z)), Vector((0, 0, lm.neck_base_z)), "spine_upper", True, roll_z_target=fwd)
    _add_bone(eb, "neck", Vector((0, 0, lm.neck_base_z)), Vector((0, 0, lm.neck_top_z)), "chest", True, roll_z_target=fwd)
    _add_bone(eb, "head", Vector((0, 0, lm.neck_top_z)), Vector((0, 0, lm.crown_z)), "neck", True, roll_z_target=fwd)

    # 2) Arms (Left +X & Right -X)
    #    Align arm local +Z to world (-Y) forward so:
    #    - For Left arm (+X,-Z): local +X points up-outward, local +Z points forward (-Y)
    #    - We keep clean symmetric mirroring via side_sign in actions_module!
    for side, suf in ((1.0, ".L"), (-1.0, ".R")):
        clav_h = Vector((side * 0.025 * s, 0.0, lm.shoulder_z - 0.005 * s))
        sh = Vector((side * lm.shoulder_pt_l.x, lm.shoulder_pt_l.y, lm.shoulder_pt_l.z))
        el = Vector((side * lm.elbow_pt_l.x, lm.elbow_pt_l.y, lm.elbow_pt_l.z))
        wr = Vector((side * lm.wrist_pt_l.x, lm.wrist_pt_l.y, lm.wrist_pt_l.z))
        ht = Vector((side * lm.hand_tip_l.x, lm.hand_tip_l.y, lm.hand_tip_l.z))

        _add_bone(eb, f"clavicle{suf}", clav_h, sh, "chest", False, roll_z_target=fwd)
        _add_bone(eb, f"upper_arm{suf}", sh, el, f"clavicle{suf}", True, roll_z_target=fwd)
        _add_bone(eb, f"forearm{suf}", el, wr, f"upper_arm{suf}", True, roll_z_target=fwd)
        _add_bone(eb, f"hand{suf}", wr, ht, f"forearm{suf}", True, roll_z_target=fwd)

    # 3) Legs (SCSP exact anatomical joint alignment: hip_leg_x -> knee_x -> ankle_x!)
    #    local +Y = world -Z, local +Z = world +Y -> local +X = world +X (-X swings forward, +X bends knee back!)
    bwd = Vector((0.0, 1.0, 0.0))
    down = Vector((0.0, 0.0, -1.0))
    for side, suf in ((1.0, ".L"), (-1.0, ".R")):
        hip_pt = Vector((side * lm.hip_leg_x, 0.004 * lm.height, lm.hip_z))
        knee_pt = Vector((side * lm.knee_x, -0.002 * lm.height, lm.knee_z))
        ankle_pt = Vector((side * lm.ankle_x, 0.003 * lm.height, lm.ankle_z))
        toe_base = Vector((side * lm.ankle_x, -lm.foot_len * 0.55, 0.018 * s))
        toe_tip = Vector((side * lm.ankle_x, -lm.foot_len * 0.92, 0.015 * s))

        _add_bone(eb, f"thigh{suf}", hip_pt, knee_pt, "pelvis", False, roll_z_target=bwd)
        _add_bone(eb, f"shin{suf}", knee_pt, ankle_pt, f"thigh{suf}", True, roll_z_target=bwd)
        _add_bone(eb, f"foot{suf}", ankle_pt, toe_base, f"shin{suf}", True, roll_z_target=down)
        _add_bone(eb, f"toe{suf}", toe_base, toe_tip, f"foot{suf}", True, roll_z_target=down)

    # 4) Skirt Secondary Deformation Bones (parented to pelvis; prevents thigh clipping during Walk/Run/Sit/Jump!)
    skirt_top = lm.hip_z + 0.03 * s
    skirt_bot = lm.knee_z - 0.04 * s
    _add_bone(eb, "skirt_f", Vector((0, -lm.hip_ry * 1.05, skirt_top)), Vector((0, -lm.hip_ry * 1.45, skirt_bot)), "pelvis", False, roll_z_target=bwd)
    _add_bone(eb, "skirt_b", Vector((0, lm.hip_ry * 1.05, skirt_top)), Vector((0, lm.hip_ry * 1.45, skirt_bot)), "pelvis", False, roll_z_target=bwd)
    _add_bone(eb, "skirt_l", Vector((lm.hip_rx * 1.05, 0, skirt_top)), Vector((lm.hip_rx * 1.45, 0, skirt_bot)), "pelvis", False, roll_z_target=bwd)
    _add_bone(eb, "skirt_r", Vector((-lm.hip_rx * 1.05, 0, skirt_top)), Vector((-lm.hip_rx * 1.45, 0, skirt_bot)), "pelvis", False, roll_z_target=bwd)

    # 5) Hair Secondary Swing Bones (parented to head for subtle lively motion)
    _add_bone(eb, "hair_back", Vector((0, lm.head_d * 0.45, lm.ear_z)), Vector((0, lm.head_d * 0.65, lm.bust_z)), "head", False, roll_z_target=bwd)
    _add_bone(eb, "hair_l", Vector((lm.head_w * 0.50, 0.0, lm.ear_z)), Vector((lm.head_w * 0.60, 0.0, lm.shoulder_z)), "head", False, roll_z_target=bwd)
    _add_bone(eb, "hair_r", Vector((-lm.head_w * 0.50, 0.0, lm.ear_z)), Vector((-lm.head_w * 0.60, 0.0, lm.shoulder_z)), "head", False, roll_z_target=bwd)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Ensure every PoseBone uses clean XYZ Euler rotation mode for universal Action compatibility
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # Unlink from active scene collection so build_character can place it in the character's exact collection
    bpy.context.collection.objects.unlink(arm_obj)
    return arm_obj


def _bind_mesh_to_armature(mesh_obj: bpy.types.Object, arm_obj: bpy.types.Object) -> None:
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True


def _add_weight(vgroups: dict[str, bpy.types.VertexGroup], bone_name: str, v_idx: int, weight: float) -> None:
    if weight > 1e-4:
        vgroups[bone_name].add([v_idx], weight, "REPLACE")


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 <= edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _point_seg_param(p: Vector, a: Vector, b: Vector) -> tuple[float, float]:
    """Return (t in [0,1], distance from p to segment a->b)."""
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-8:
        return 0.0, (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / len_sq))
    proj = a + ab * t
    return t, (p - proj).length


def assign_body_weights(body_obj: bpy.types.Object, arm_obj: bpy.types.Object, lm: BodyLandmarks) -> None:
    """Deterministic analytical skin weighting for torso, sleeves, hands, pleated skirt, legs, and shoes."""
    _bind_mesh_to_armature(body_obj, arm_obj)
    vgroups = {b: body_obj.vertex_groups.new(name=b) for b in HUMANOID_BONES}
    s = lm.height / 1.62

    sh_l, el_l, wr_l, ht_l = lm.shoulder_pt_l, lm.elbow_pt_l, lm.wrist_pt_l, lm.hand_tip_l
    sh_r = Vector((-sh_l.x, sh_l.y, sh_l.z))
    el_r = Vector((-el_l.x, el_l.y, el_l.z))
    wr_r = Vector((-wr_l.x, wr_l.y, wr_l.z))
    ht_r = Vector((-ht_l.x, ht_l.y, ht_l.z))

    # Material index check: detect skirt material so skirt vertices bind cleanly to pelvis + skirt helper bones!
    skirt_mat_names = {"Mat_Uniform_Skirt", "Mat_Teacher_Charcoal", "Mat_Teacher_Black"}
    mesh = body_obj.data
    vert_is_skirt = [False] * len(mesh.vertices)
    for poly in mesh.polygons:
        if poly.material_index < len(mesh.materials):
            m = mesh.materials[poly.material_index]
            if m and m.name in skirt_mat_names:
                # Only polygons below waist_z + 0.02 count as skirt (not teacher charcoal jacket!)
                avg_z = sum(mesh.vertices[vi].co.z for vi in poly.vertices) / len(poly.vertices)
                if avg_z < lm.waist_z + 0.015 * s:
                    for vi in poly.vertices:
                        vert_is_skirt[vi] = True

    for idx, v in enumerate(mesh.vertices):
        p = v.co
        z = p.z
        ax = abs(p.x)

        # 1) Check Arms & Hands first (capsule distance test outside narrow torso core)
        if ax > lm.shoulder_joint_x * 0.88 and z > lm.crotch_z - 0.06 * s and z < lm.neck_base_z + 0.02 * s:
            if p.x >= 0:
                sh, el, wr, ht, suf = sh_l, el_l, wr_l, ht_l, ".L"
            else:
                sh, el, wr, ht, suf = sh_r, el_r, wr_r, ht_r, ".R"

            tu, du = _point_seg_param(p, sh, el)
            tf, df = _point_seg_param(p, el, wr)
            th, dh = _point_seg_param(p, wr, ht)
            d_min = min(du, df, dh)
            if d_min < 0.068 * s:
                weights: dict[str, float] = {}
                if dh <= df and dh <= du:
                    w_f = 1.0 - _smoothstep(0.0, 0.15, th)
                    weights[f"hand{suf}"] = 1.0 - w_f * 0.5
                    weights[f"forearm{suf}"] = w_f * 0.5
                elif df <= du:
                    if tf < 0.18:
                        b = _smoothstep(0.0, 0.18, tf)
                        weights[f"upper_arm{suf}"] = 1.0 - b
                        weights[f"forearm{suf}"] = b
                    elif tf > 0.88:
                        b = _smoothstep(0.88, 1.0, tf)
                        weights[f"forearm{suf}"] = 1.0 - b * 0.5
                        weights[f"hand{suf}"] = b * 0.5
                    else:
                        weights[f"forearm{suf}"] = 1.0
                else:
                    if tu < 0.22:
                        b = _smoothstep(0.0, 0.22, tu)
                        weights["chest"] = (1.0 - b) * 0.55
                        weights[f"clavicle{suf}"] = (1.0 - b) * 0.45
                        weights[f"upper_arm{suf}"] = b
                    elif tu > 0.82:
                        b = _smoothstep(0.82, 1.0, tu)
                        weights[f"upper_arm{suf}"] = 1.0 - b * 0.5
                        weights[f"forearm{suf}"] = b * 0.5
                    else:
                        weights[f"upper_arm{suf}"] = 1.0

                tot = sum(weights.values())
                for bn, w in weights.items():
                    _add_weight(vgroups, bn, idx, w / tot)
                continue

        # 2) Pleated Skirt (smooth blend from pelvis waistband down to directional skirt helper + thigh follow!)
        if vert_is_skirt[idx] and z < lm.waist_z + 0.015 * s:
            t_hem = max(0.0, min(1.0, (lm.waist_z - z) / max(0.15, lm.waist_z - (lm.knee_z - 0.04 * s))))
            w_pelvis = max(0.10, 1.0 - t_hem * 0.90)
            w_move = 1.0 - w_pelvis
            ang = math.atan2(p.y, p.x)  # -pi/2 is front (-Y), +pi/2 is back (+Y), 0 is +X (left)
            wf = max(0.0, -math.sin(ang)) ** 1.4
            wb = max(0.0, math.sin(ang)) ** 1.4
            wl = max(0.0, math.cos(ang)) ** 1.4
            wr_ = max(0.0, -math.cos(ang)) ** 1.4
            d_sum = max(1e-5, wf + wb + wl + wr_)

            weights = {"pelvis": w_pelvis}
            # Blend 55% thigh follow on lower skirt + 45% skirt helper bones so legs NEVER poke through in Walk/Run/Jump/Sit!
            w_thigh_share = w_move * 0.55
            w_helper_share = w_move * 0.45
            # Smooth left/right thigh split across center seam
            l_fac = _smoothstep(-0.04 * s, 0.04 * s, p.x)
            if l_fac > 0.02:
                weights["thigh.L"] = w_thigh_share * l_fac
            if (1.0 - l_fac) > 0.02:
                weights["thigh.R"] = w_thigh_share * (1.0 - l_fac)

            if wf > 0.05:
                weights["skirt_f"] = w_helper_share * (wf / d_sum)
            if wb > 0.05:
                weights["skirt_b"] = w_helper_share * (wb / d_sum)
            if wl > 0.05:
                weights["skirt_l"] = w_helper_share * (wl / d_sum)
            if wr_ > 0.05:
                weights["skirt_r"] = w_helper_share * (wr_ / d_sum)
            tot = sum(weights.values())
            for bn, w in weights.items():
                _add_weight(vgroups, bn, idx, w / tot)
            continue

        # 3) Neck & Upper Torso / Blouse (z >= waist_z - 0.06)
        if z >= lm.waist_z - 0.06 * s:
            weights = {}
            if z >= lm.neck_top_z - 0.01 * s:
                weights["head"] = 0.75
                weights["neck"] = 0.25
            elif z >= lm.neck_base_z:
                b = _smoothstep(lm.neck_base_z, lm.neck_top_z, z)
                weights["neck"] = 1.0 - b * 0.45
                weights["head"] = b * 0.45
            elif z >= lm.chest_z:
                b = _smoothstep(lm.chest_z, lm.neck_base_z, z)
                weights["chest"] = 1.0 - b * 0.35
                weights["neck"] = b * 0.35
            elif z >= (lm.waist_z + lm.chest_z) * 0.5:
                b = _smoothstep((lm.waist_z + lm.chest_z) * 0.5, lm.chest_z, z)
                weights["spine_upper"] = 1.0 - b
                weights["chest"] = b
            elif z >= lm.waist_z:
                b = _smoothstep(lm.waist_z, (lm.waist_z + lm.chest_z) * 0.5, z)
                weights["spine"] = 1.0 - b
                weights["spine_upper"] = b
            else:
                b = _smoothstep(lm.waist_z - 0.06 * s, lm.waist_z, z)
                weights["pelvis"] = 1.0 - b
                weights["spine"] = b
            tot = sum(weights.values())
            for bn, w in weights.items():
                _add_weight(vgroups, bn, idx, w / tot)
            continue

        # 4) Legs, Socks, Shoes (z < waist_z - 0.06, non-skirt)
        suf = ".L" if p.x >= 0.0 else ".R"
        weights = {}
        if z > lm.knee_z + 0.035 * s:
            b = _smoothstep(lm.crotch_z + 0.04 * s, lm.crotch_z - 0.03 * s, z)
            weights["pelvis"] = 1.0 - b
            weights[f"thigh{suf}"] = b
        elif z > lm.knee_z - 0.035 * s:
            b = _smoothstep(lm.knee_z + 0.035 * s, lm.knee_z - 0.035 * s, z)
            weights[f"thigh{suf}"] = 1.0 - b
            weights[f"shin{suf}"] = b
        elif z > lm.ankle_z + 0.020 * s:
            weights[f"shin{suf}"] = 1.0
        elif z > lm.ankle_z - 0.020 * s:
            b = _smoothstep(lm.ankle_z + 0.020 * s, lm.ankle_z - 0.020 * s, z)
            weights[f"shin{suf}"] = 1.0 - b
            weights[f"foot{suf}"] = b
        else:
            if p.y < -lm.foot_len * 0.55:
                b = _smoothstep(-lm.foot_len * 0.52, -lm.foot_len * 0.68, p.y)
                weights[f"foot{suf}"] = 1.0 - b * 0.75
                weights[f"toe{suf}"] = b * 0.75
            else:
                weights[f"foot{suf}"] = 1.0

        tot = sum(weights.values())
        for bn, w in weights.items():
            _add_weight(vgroups, bn, idx, w / tot)


def assign_head_rigid_weights(mesh_obj: bpy.types.Object, arm_obj: bpy.types.Object) -> None:
    """Bind Face mesh 100% cleanly to the 'head' bone so expressions & eyes stay distortion-free."""
    _bind_mesh_to_armature(mesh_obj, arm_obj)
    vg = mesh_obj.vertex_groups.new(name="head")
    vg.add(list(range(len(mesh_obj.data.vertices))), 1.0, "REPLACE")


def assign_hair_weights(hair_obj: bpy.types.Object, arm_obj: bpy.types.Object, lm: BodyLandmarks) -> None:
    """Bind Hair mesh to 'head', with long lower strands smoothly blending into hair_back / hair_l / hair_r swing bones."""
    _bind_mesh_to_armature(hair_obj, arm_obj)
    vg_head = hair_obj.vertex_groups.new(name="head")
    vg_back = hair_obj.vertex_groups.new(name="hair_back")
    vg_l = hair_obj.vertex_groups.new(name="hair_l")
    vg_r = hair_obj.vertex_groups.new(name="hair_r")

    for idx, v in enumerate(hair_obj.data.vertices):
        p = v.co
        if p.z >= lm.chin_z:
            vg_head.add([idx], 1.0, "REPLACE")
        else:
            # Gradually blend lower long hair tips into secondary swing bones
            swing = min(0.75, (lm.chin_z - p.z) / max(0.18, lm.chin_z - lm.waist_z))
            vg_head.add([idx], 1.0 - swing, "REPLACE")
            if p.y > 0.01:
                vg_back.add([idx], swing, "REPLACE")
            elif p.x >= 0:
                vg_l.add([idx], swing, "REPLACE")
            else:
                vg_r.add([idx], swing, "REPLACE")


def assign_accessory_weights(
    acc_obj: bpy.types.Object,
    arm_obj: bpy.types.Object,
    idx_bone_map: dict[int, str],
) -> None:
    """Bind each accessory vertex rigidly to its exact parent anatomical bone."""
    _bind_mesh_to_armature(acc_obj, arm_obj)
    groups: dict[str, bpy.types.VertexGroup] = {}
    for idx, bname in idx_bone_map.items():
        if bname not in groups:
            groups[bname] = acc_obj.vertex_groups.new(name=bname)
        groups[bname].add([idx], 1.0, "REPLACE")
