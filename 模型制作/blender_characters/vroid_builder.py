"""
vroid_builder.py
----------------
Modular character assembly pipeline combining decoded VRoid Studio N00 assets
(skeleton, body, head, face w/ 100 BlendShapes, hands, feet, uniforms, shoes,
glasses, cat ears, and AllHair presets) with custom 千岁樱女高 sailor uniform
details, signature accessories, and Arknights: Endfield stylized PBR shaders.
"""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

try:
    from . import vroid_loader as vl
    from . import vroid_textures as vt
    from . import vroid_hair_engine as vhe
    from .character_specs import CharacterSpec
except ImportError:
    import vroid_loader as vl
    import vroid_textures as vt
    import vroid_hair_engine as vhe
    from character_specs import CharacterSpec

TEX_BASE = vt.TEX_BASE
BASE_VROID_HEIGHT_CM = 165.2


# ---------------------------------------------------------------------------
# Arknights: Endfield Stylized PBR Material Factory (GLB-compatible!)
# ---------------------------------------------------------------------------
def make_endfield_mat(
    name: str,
    image=None,
    tint=(1.0, 1.0, 1.0),
    roughness=0.58,
    specular=0.22,
    metallic=0.0,
    use_alpha=False,
    alpha_val=1.0,
    emission_strength=0.0,
    emission_color=None,
    rim_strength=0.04,
):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Specular IOR Level"].default_value = specular
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha_val
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        if tint != (1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = (*tint, 1.0)
            nt.links.new(tex.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if use_alpha:
            nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    else:
        bsdf.inputs["Base Color"].default_value = (*tint, 1.0)

    if emission_strength > 0.0:
        ec = emission_color if emission_color is not None else tint
        bsdf.inputs["Emission Color"].default_value = (*ec, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif rim_strength > 0.0 and not use_alpha:
        # Subtle Fresnel anime rim light (Endfield soft backlit edge glow!)
        lw = nt.nodes.new("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.25
        pw = nt.nodes.new("ShaderNodeMath")
        pw.operation = "POWER"
        pw.inputs[1].default_value = 3.5
        nt.links.new(lw.outputs["Facing"], pw.inputs[0])
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = rim_strength
        nt.links.new(pw.outputs["Value"], mul.inputs[0])
        bsdf.inputs["Emission Color"].default_value = (0.92, 0.95, 1.0, 1.0)
        nt.links.new(mul.outputs["Value"], bsdf.inputs["Emission Strength"])

    return mat


def _load_base_img(fname: str):
    path = os.path.join(TEX_BASE, fname)
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = "sRGB"
    return img


def _skin_key(spec_skin: str) -> str:
    return {"pale": "porcelain", "fair": "fair", "tan": "tan"}.get(spec_skin, "fair")


def _legwear_key(spec_lw: str) -> str:
    return {
        "white_socks": "white_crew_socks",
        "black_tights": "black_tights",
        "white_tights": "white_tights",
        "dark_knee_socks": "navy_knee_socks",
        "mismatched_socks": "black_knee_socks",
    }.get(spec_lw, "white_crew_socks")


def _bind_object_to_bone(obj, arm_obj, bone_name: str):
    if obj is None or arm_obj is None:
        return
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj


# ---------------------------------------------------------------------------
# Sculpted 千岁樱女高 Sailor Collar (Square Back + V-Front + 3 White Stripes + Scarf)
# ---------------------------------------------------------------------------
def _srgb_to_lin(rgb):
    """Exact sRGB -> linear conversion so solid PBR materials match sRGB PNG textures 100%!"""
    return tuple(((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in rgb)


def _build_sailor_collar_and_scarf(
    prefix: str,
    col,
    arm_obj,
    sx: float,
    sy: float,
    sz: float,
    tie_style: str = "white_scarf",
    navy_rgb=(0.11, 0.15, 0.27),
):
    """
    Cleanly tailored Japanese sailor collar + triple white stripes + dickey + flat-ring silk scarf
    fitted directly onto VRoid N00's shoulders/upper chest (J_Bip_C_UpperChest).
    """
    navy_lin = _srgb_to_lin(navy_rgb)
    navy_mat = make_endfield_mat(f"{prefix}_SailorCollar", tint=navy_lin, roughness=0.68, rim_strength=0.03)
    white_mat = make_endfield_mat(f"{prefix}_CollarStripe", tint=(0.90, 0.92, 0.96), roughness=0.52, rim_strength=0.03)
    scarf_col = (0.92, 0.93, 0.96) if tie_style == "white_scarf" else navy_lin
    scarf_mat = make_endfield_mat(f"{prefix}_SailorScarf", tint=scarf_col, roughness=0.45, rim_strength=0.04)

    bm = bmesh.new()

    def pt(x, y, z):
        return (x * sx, y * sy, z * sz)

    # 1. Square Back Sailor Collar Flap (drapes cleanly outside upper back, z=1.185..1.385)
    back_rows = [
        # (z, y_center, y_edge, half_w)
        (1.385, 0.068, 0.022, 0.082),  # neck back wrap
        (1.360, 0.098, 0.054, 0.148),  # upper shoulder blade
        (1.305, 0.116, 0.095, 0.160),  # mid shoulder
        (1.245, 0.118, 0.104, 0.158),  # lower blade
        (1.188, 0.112, 0.102, 0.154),  # crisp square bottom edge
    ]
    nx = 7
    grid = []
    for z, yc, ye, hw in back_rows:
        row_v = []
        for i in range(nx):
            u = -1.0 + 2.0 * i / (nx - 1)
            x = u * hw
            y = yc * (1.0 - u * u) + ye * (u * u)
            row_v.append(bm.verts.new(pt(x, y, z)))
        grid.append(row_v)
    for r in range(len(grid) - 1):
        for c in range(nx - 1):
            f = bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
            f.smooth = True
            f.material_index = 0

    # 2. Front V-Shaped Sailor Collar Lapels (pushed cleanly forward outside VRoid blouse chest!)
    for side in (-1.0, 1.0):
        outer_pts = [
            (side * 0.148,  0.054, 1.360),
            (side * 0.154, -0.022, 1.348),
            (side * 0.130, -0.096, 1.312),
            (side * 0.078, -0.132, 1.264),
            (side * 0.016, -0.142, 1.220),
        ]
        inner_pts = [
            (side * 0.072,  0.022, 1.384),
            (side * 0.068, -0.036, 1.368),
            (side * 0.056, -0.092, 1.334),
            (side * 0.032, -0.128, 1.280),
            (side * 0.004, -0.140, 1.228),
        ]
        ov = [bm.verts.new(pt(*p)) for p in outer_pts]
        iv = [bm.verts.new(pt(*p)) for p in inner_pts]
        for k in range(len(ov) - 1):
            quad = (ov[k], ov[k + 1], iv[k + 1], iv[k]) if side > 0 else (iv[k], iv[k + 1], ov[k + 1], ov[k])
            f = bm.faces.new(quad)
            f.smooth = True
            f.material_index = 0

    # Solidify collar slightly for clean 3D cloth thickness
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.005 * sx)

    # 3. THREE Crisp White Parallel Sailor Stripes (Back bottom & Front V edges!)
    def add_stripe_ribbon(pts_3d, width=0.0042, normal_push=0.0050):
        n = len(pts_3d)
        top_v = []
        bot_v = []
        for i, (x, y, z) in enumerate(pts_3d):
            ny = 1.0 if y > 0.02 else -1.0
            nx_v = 0.25 * (1.0 if x > 0 else -1.0)
            ln = math.hypot(nx_v, ny)
            nx_v /= ln
            ny /= ln
            top_v.append(bm.verts.new(pt(x + nx_v * normal_push, y + ny * normal_push, z + width * 0.5)))
            bot_v.append(bm.verts.new(pt(x + nx_v * normal_push, y + ny * normal_push, z - width * 0.5)))
        for i in range(n - 1):
            f = bm.faces.new((top_v[i], top_v[i + 1], bot_v[i + 1], bot_v[i]))
            f.smooth = False
            f.material_index = 1

    # Back 3 horizontal white stripes near bottom of square flap + 3 vertical side stripes!
    for dz in (0.011, 0.020, 0.029):
        z_s = 1.188 + dz
        pts_b = []
        for i in range(7):
            u = -1.0 + 2.0 * i / 6.0
            x = u * (0.148 - (dz - 0.011) * 0.6)
            y = 0.114 * (1.0 - u * u) + 0.104 * (u * u)
            pts_b.append((x, y, z_s))
        add_stripe_ribbon(pts_b, width=0.0034, normal_push=0.0052)

    for side in (-1.0, 1.0):
        for off_x in (0.009, 0.017, 0.025):
            x_e = side * (0.150 - off_x)
            pts_vs = [
                (x_e, 0.098, 1.350),
                (x_e, 0.106, 1.298),
                (x_e, 0.108, 1.245),
                (x_e, 0.104, 1.196),
            ]
            # Vertical ribbon shifted outward in +Y
            vL, vR = [], []
            for vx, vy, vz in pts_vs:
                vL.append(bm.verts.new(pt(vx - 0.0017, vy + 0.0055, vz)))
                vR.append(bm.verts.new(pt(vx + 0.0017, vy + 0.0055, vz)))
            for k in range(len(vL) - 1):
                f = bm.faces.new((vL[k], vR[k], vR[k + 1], vL[k + 1]))
                f.material_index = 1

    # Front V 3 white stripes sitting cleanly outside front lapels
    for side in (-1.0, 1.0):
        for off_in in (0.008, 0.016, 0.024):
            pts_f = [
                (side * (0.146 - off_in * 0.7), -0.028, 1.348 + off_in * 0.14),
                (side * (0.124 - off_in * 0.7), -0.098, 1.312 + off_in * 0.24),
                (side * (0.074 - off_in * 0.55), -0.134, 1.266 + off_in * 0.34),
                (side * (0.016 - off_in * 0.25), -0.144, 1.224 + off_in * 0.34),
            ]
            add_stripe_ribbon(pts_f, width=0.0032, normal_push=0.0050)

    # 3B. Crisp Navy Dickey (胸当て) inside the V-neck with 2 subtle horizontal white top stripes
    dickey_rows = [
        (1.316, -0.108, 0.044),
        (1.275, -0.126, 0.030),
        (1.235, -0.138, 0.010),
    ]
    dk_v = [(bm.verts.new(pt(-hw, y, z)), bm.verts.new(pt(hw, y, z))) for z, y, hw in dickey_rows]
    for r in range(len(dk_v) - 1):
        f = bm.faces.new((dk_v[r][0], dk_v[r][1], dk_v[r + 1][1], dk_v[r + 1][0]))
        f.material_index = 0
    for dz_d in (1.312, 1.304):
        add_stripe_ribbon([(-0.040, -0.110, dz_d), (0.0, -0.114, dz_d), (0.040, -0.110, dz_d)], width=0.0026, normal_push=0.0040)

    # 4. Reference-Exact Sailor Scarf (matches ALL 35 3-views: white V-wrap under lapels + flat navy scarf-ring + sleek narrow pointed twin-folded hanging scarf!)
    # White V-neckerchief bands tucked neatly inside the navy collar edge
    for side in (-1.0, 1.0):
        sc_outer = [
            (side * 0.115, -0.104, 1.302),
            (side * 0.068, -0.136, 1.262),
            (side * 0.012, -0.148, 1.226),
        ]
        sc_inner = [
            (side * 0.088, -0.110, 1.298),
            (side * 0.046, -0.140, 1.258),
            (side * 0.004, -0.150, 1.224),
        ]
        ov = [bm.verts.new(pt(*p)) for p in sc_outer]
        iv = [bm.verts.new(pt(*p)) for p in sc_inner]
        s_faces = []
        for k in range(len(ov) - 1):
            q = (ov[k], ov[k + 1], iv[k + 1], iv[k]) if side > 0 else (iv[k], iv[k + 1], ov[k + 1], ov[k])
            f = bm.faces.new(q)
            f.smooth = True
            f.material_index = 2
            s_faces.append(f)
        bmesh.ops.solidify(bm, geom=s_faces, thickness=0.003 * sx)

    # Neat flat navy scarf-ring (スカーフ留め) at V-notch (NOT a bulbous sphere!)
    ring_mat = Matrix.Translation(pt(0.0, -0.150, 1.225)) @ Matrix.Diagonal((0.015 * sx, 0.008 * sy, 0.011 * sz, 1.0))
    ret_k = bmesh.ops.create_cube(bm, size=2.0, matrix=ring_mat)
    for v in ret_k["verts"]:
        for f in v.link_faces:
            f.smooth = False
            f.material_index = 0

    # Sleek, narrow, diamond-pointed twin-layered white scarf hanging cleanly straight down chest!
    for side, z_len, x_off, y_off in [(-1.0, 0.145, -0.007, -0.002), (1.0, 0.135, 0.008, 0.002)]:
        tail_rows = [
            (x_off * 0.4,  -0.151 + y_off, 1.222, 0.010),
            (x_off * 1.1,  -0.156 + y_off, 1.178, 0.018),
            (x_off * 1.4,  -0.154 + y_off, 1.125, 0.019),
            (x_off * 1.2,  -0.145 + y_off, 1.222 - z_len, 0.002),
        ]
        t_verts = []
        for cx, cy, cz, hw in tail_rows:
            vL = bm.verts.new(pt(cx - hw, cy, cz))
            vM = bm.verts.new(pt(cx, cy - 0.004, cz))
            vR = bm.verts.new(pt(cx + hw, cy, cz))
            t_verts.append((vL, vM, vR))
        tail_faces = []
        for r in range(len(t_verts) - 1):
            f1 = bm.faces.new((t_verts[r][0], t_verts[r][1], t_verts[r + 1][1], t_verts[r + 1][0]))
            f2 = bm.faces.new((t_verts[r][1], t_verts[r][2], t_verts[r + 1][2], t_verts[r + 1][1]))
            for f in (f1, f2):
                f.smooth = True
                f.material_index = 2
                tail_faces.append(f)
        bmesh.ops.solidify(bm, geom=tail_faces, thickness=0.0028 * sx)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"{prefix}_SailorCollar")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(navy_mat)
    me.materials.append(white_mat)
    me.materials.append(scarf_mat)

    obj = bpy.data.objects.new(f"{prefix}_SailorCollar", me)
    col.objects.link(obj)
    _bind_object_to_bone(obj, arm_obj, "J_Bip_C_UpperChest")
    return obj


# ---------------------------------------------------------------------------
# Signature Accessories (VRoid GlassesHi, VRoid CatEar, Kraft Paper Bag, Clips, Ribbons)
# ---------------------------------------------------------------------------
def _build_accessories(spec: CharacterSpec, prefix: str, col, arm_obj, skel_info, sx: float, sy: float, sz: float):
    objs = []
    scale_vec = (sx, sy, sz)

    def pt(x, y, z):
        return (x * sx, y * sy, z * sz)

    for tag in spec.accessories:
        # 1. Official VRoid GlassesHi with frame style BlendShapes!
        if tag.startswith("glasses_"):
            bs_map = {}
            frame_col = (0.14, 0.14, 0.16)
            metallic = 0.7
            if tag == "glasses_round_thin":
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame02": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThin": 0.85}
                frame_col = (0.76, 0.78, 0.82)
            elif tag == "glasses_round_black":
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame02": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThin": 0.4}
                frame_col = (0.08, 0.08, 0.10)
            elif tag == "glasses_red_deco":
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame03": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThick": 0.35}
                frame_col = (0.78, 0.12, 0.16)
                metallic = 0.25
            elif tag == "glasses_double_bridge":
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame04": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThin": 0.75}
                frame_col = (0.78, 0.80, 0.84)
            elif tag == "glasses_silver_rect":
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame01": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThin": 0.7}
                frame_col = (0.76, 0.78, 0.82)
            elif tag == "glasses_half_rim":
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame05": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThin": 0.6}
                frame_col = (0.20, 0.18, 0.22)
            else:  # glasses_black_thick
                bs_map = {"GlassesHi_01.M_Accessory_GlassesHiFrame01": 1.0, "GlassesHi_01.M_Accessory_GlassesHiFrameThick": 0.5}
                frame_col = (0.07, 0.07, 0.09)
                metallic = 0.15

            f_mat = make_endfield_mat(f"{prefix}_GlassesFrame", tint=frame_col, roughness=0.25, metallic=metallic, rim_strength=0.02)
            l_mat = make_endfield_mat(f"{prefix}_GlassesLens", tint=(0.92, 0.96, 1.0), roughness=0.05, alpha_val=0.14, rim_strength=0.0)
            g_obj = vl.create_vroid_mesh_object(
                "M_Accessory_GlassesHi",
                f"{prefix}_Glasses",
                col,
                materials_by_submesh={"GlassesFrame": f_mat, "GlassesLens": l_mat},
                scale_vec=scale_vec,
                offset_vec=(0.0, -0.006 * sy, 0.044 * sz),
                bake_blendshapes=bs_map,
                armature_obj=arm_obj,
                skel_info=skel_info,
                override_bone="J_Bip_C_Head",
            )
            if g_obj:
                objs.append(g_obj)

        # 2. Official VRoid Cat Ears!
        elif tag == "cat_ears_blue":
            ce_mat = make_endfield_mat(f"{prefix}_CatEar", tint=spec.hair_color, roughness=0.52)
            ce_obj = vl.create_vroid_mesh_object(
                "M_Accessory_CatEar",
                f"{prefix}_CatEars",
                col,
                materials_by_submesh={"_default": ce_mat},
                scale_vec=scale_vec,
                armature_obj=arm_obj,
                skel_info=skel_info,
                override_bone="J_Bip_C_Head",
            )
            if ce_obj:
                objs.append(ce_obj)

        # 3. Clean Unpunctured Folded Kraft Paper Bag Head (九部幸子 — matches 九部幸子_三视图 1-to-1!)
        elif tag in ("paper_bag_head", "cardboard_box_head"):
            bag_mat = make_endfield_mat(f"{prefix}_PaperBag", tint=(0.76, 0.61, 0.42), roughness=0.86, specular=0.06)
            bm = bmesh.new()
            # Multi-ring tapered kraft paper bag with crisp inward side-gusset fold creases (NO eyeholes per 3-view!)
            bag_levels = [
                # (z, half_x, half_y, gusset_inward)
                (1.692, 0.118, 0.122, 0.012),  # flat folded top
                (1.640, 0.122, 0.128, 0.020),  # upper gusset crease
                (1.540, 0.125, 0.132, 0.024),  # mid side-gusset crease
                (1.445, 0.130, 0.136, 0.016),  # lower flare
                (1.388, 0.138, 0.142, 0.006),  # open bottom hem resting at sailor collar
            ]
            rings = []
            for z_l, hx, hy, gi in bag_levels:
                # 8 points around rectangle with recessed mid-side gusset verts on left & right!
                pts_r = [
                    (-hx,      -hy, 0),
                    ( 0.0,     -hy - 0.004, 0),
                    ( hx,      -hy, 0),
                    ( hx - gi,  0.0, 0),  # crisp inward side gusset fold!
                    ( hx,       hy, 0),
                    ( 0.0,      hy + 0.004, 0),
                    (-hx,       hy, 0),
                    (-hx + gi,  0.0, 0),  # crisp inward side gusset fold!
                ]
                ring = [bm.verts.new(pt(px, py + 0.004, z_l)) for px, py, _ in pts_r]
                rings.append(ring)
            for r in range(len(rings) - 1):
                for j in range(8):
                    jn = (j + 1) % 8
                    f = bm.faces.new((rings[r][j], rings[r][jn], rings[r + 1][jn], rings[r + 1][j]))
                    f.smooth = False
            # Flat top cap
            f_top = bm.faces.new(list(reversed(rings[0])))
            f_top.smooth = False
            bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.004 * sx)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            me = bpy.data.meshes.new(f"{prefix}_PaperBag")
            bm.to_mesh(me)
            bm.free()
            me.materials.append(bag_mat)
            o = bpy.data.objects.new(f"{prefix}_PaperBag", me)
            col.objects.link(o)
            _bind_object_to_bone(o, arm_obj, "J_Bip_C_Head")
            objs.append(o)

        # 4. Long Trailing Translucent White Ribbons (鹭沢宵!)
        elif tag == "long_white_ribbons":
            rmat = make_endfield_mat(f"{prefix}_TrailingRibbons", tint=(0.95, 0.96, 1.0), roughness=0.35, alpha_val=0.86, rim_strength=0.10)
            bm = bmesh.new()
            for side in (-1.0, 1.0):
                n_seg = 12
                rows = []
                for k in range(n_seg):
                    t = k / (n_seg - 1)
                    x = side * (0.045 + 0.08 * t + 0.018 * math.sin(t * 5.0))
                    y = 0.115 + 0.095 * t + 0.015 * math.cos(t * 4.0)
                    z = 1.540 - 0.85 * t
                    w = 0.014 * (1.0 + 0.35 * t)
                    rows.append((bm.verts.new(pt(x - w, y, z)), bm.verts.new(pt(x + w, y, z))))
                rfaces = []
                for k in range(n_seg - 1):
                    f = bm.faces.new((rows[k][0], rows[k][1], rows[k + 1][1], rows[k + 1][0]))
                    f.smooth = True
                    rfaces.append(f)
                bmesh.ops.solidify(bm, geom=rfaces, thickness=0.002 * sx)
            me = bpy.data.meshes.new(f"{prefix}_Ribbons")
            bm.to_mesh(me)
            bm.free()
            me.materials.append(rmat)
            o = bpy.data.objects.new(f"{prefix}_Ribbons", me)
            col.objects.link(o)
            _bind_object_to_bone(o, arm_obj, "J_Bip_C_Head")
            objs.append(o)

        # 5. Signature Hairclips, Bows, Earrings, Rings!
        elif tag in (
            "clip_white_bird_r", "clip_bronze_bird_r", "clips_two_black_l", "clips_two_black_r",
            "clip_bandaid_l", "clip_stars_colorful", "bow_red_braid_l", "clip_snowflake_l",
            "clip_white_ornament_l", "earring_bullet_r", "earring_silver_rect_r", "ring_black_titanium_l",
        ):
            bm = bmesh.new()
            col_c = (0.94, 0.94, 0.96)
            bone_t = "J_Bip_C_Head"
            if tag in ("clip_white_bird_r", "clip_bronze_bird_r"):
                col_c = (0.96, 0.96, 0.98) if "white" in tag else (0.72, 0.50, 0.28)
                m = Matrix.Translation(pt(-0.088, -0.055, 1.568)) @ Matrix.Diagonal((0.014 * sx, 0.008 * sy, 0.010 * sz, 1.0))
                bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)
            elif tag in ("clips_two_black_l", "clips_two_black_r"):
                col_c = (0.07, 0.07, 0.09)
                sd = 1.0 if tag.endswith("_l") else -1.0
                for dz in (0.0, 0.012):
                    m = Matrix.Translation(pt(sd * 0.082, -0.068, 1.565 + dz)) @ Matrix.Rotation(math.radians(sd * 22), 4, "Z") @ Matrix.Diagonal((0.022 * sx, 0.004 * sy, 0.003 * sz, 1.0))
                    bmesh.ops.create_cube(bm, size=2.0, matrix=m)
            elif tag == "clip_bandaid_l":
                col_c = (0.96, 0.86, 0.82)
                for sd in (-1.0, 1.0):
                    m = Matrix.Translation(pt(sd * 0.086, -0.062, 1.568)) @ Matrix.Rotation(math.radians(sd * 35), 4, "Z") @ Matrix.Diagonal((0.022 * sx, 0.005 * sy, 0.007 * sz, 1.0))
                    bmesh.ops.create_cube(bm, size=2.0, matrix=m)
            elif tag == "clip_stars_colorful":
                col_c = (0.98, 0.78, 0.18)
                for dz, dy in ((0.0, 0.0), (0.018, -0.006)):
                    m = Matrix.Translation(pt(0.086, -0.062 + dy, 1.565 + dz)) @ Matrix.Diagonal((0.013 * sx, 0.006 * sy, 0.013 * sz, 1.0))
                    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=m)
            elif tag == "bow_red_braid_l":
                col_c = (0.86, 0.14, 0.18)
                for dx in (-0.012, 0.012):
                    m = Matrix.Translation(pt(0.088 + dx * 0.4, -0.056, 1.560)) @ Matrix.Diagonal((0.012 * sx, 0.007 * sy, 0.009 * sz, 1.0))
                    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)
            elif tag in ("clip_snowflake_l", "clip_white_ornament_l"):
                col_c = (0.72, 0.90, 0.98) if "snowflake" in tag else (0.96, 0.96, 0.98)
                m = Matrix.Translation(pt(0.086, -0.060, 1.568)) @ Matrix.Diagonal((0.014 * sx, 0.005 * sy, 0.014 * sz, 1.0))
                bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=m)
            elif tag == "earring_bullet_r":
                col_c = (0.88, 0.72, 0.28)
                m = Matrix.Translation(pt(-0.095, 0.004, 1.482)) @ Matrix.Diagonal((0.004 * sx, 0.004 * sy, 0.012 * sz, 1.0))
                bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=1.0, radius2=0.4, depth=2.0, matrix=m)
            elif tag == "earring_silver_rect_r":
                col_c = (0.82, 0.85, 0.90)
                m = Matrix.Translation(pt(-0.095, 0.004, 1.478)) @ Matrix.Diagonal((0.003 * sx, 0.005 * sy, 0.014 * sz, 1.0))
                bmesh.ops.create_cube(bm, size=2.0, matrix=m)
            elif tag == "ring_black_titanium_l":
                col_c = (0.10, 0.11, 0.14)
                bone_t = "J_Bip_L_Hand"
                # Place on left hand index finger area
                hpos = skel_info["J_Bip_L_Hand"]["pos"]
                m = Matrix.Translation((hpos.x * sx + 0.045 * sx, hpos.y * sy, hpos.z * sz - 0.015 * sz)) @ Matrix.Diagonal((0.007 * sx, 0.007 * sy, 0.007 * sz, 1.0))
                bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)

            if len(bm.verts) > 0:
                amat = make_endfield_mat(f"{prefix}_{tag}", tint=col_c, roughness=0.28, metallic=0.35)
                me = bpy.data.meshes.new(f"{prefix}_{tag}")
                bm.to_mesh(me)
                bm.free()
                me.materials.append(amat)
                o = bpy.data.objects.new(f"{prefix}_{tag}", me)
                col.objects.link(o)
                _bind_object_to_bone(o, arm_obj, bone_t)
                objs.append(o)

    return objs


# ---------------------------------------------------------------------------
# Ahoge Strand Helper
# ---------------------------------------------------------------------------
def _build_ahoge(spec: CharacterSpec, prefix: str, col, arm_obj, hair_mat, sx: float, sy: float, sz: float):
    bm = bmesh.new()
    side_x = 0.032 if spec.ahoge_side == "left" else 0.004
    pts = [
        (side_x, 0.005, 1.648),
        (side_x + 0.010, -0.006, 1.688),
        (side_x + 0.028, -0.016, 1.716),
        (side_x + 0.046, -0.020, 1.706),
        (side_x + 0.056, -0.018, 1.682),
    ]
    rings = []
    for i, (x, y, z) in enumerate(pts):
        t = i / (len(pts) - 1)
        r = 0.0085 * (1.0 - 0.85 * t) * sx
        ring = []
        for a in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
            ring.append(bm.verts.new((x * sx + math.cos(a) * r, y * sy + math.sin(a) * r * 0.6, z * sz)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for j in range(4):
            jn = (j + 1) % 4
            f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][jn], rings[i][jn]))
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"{prefix}_Ahoge")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(hair_mat)
    o = bpy.data.objects.new(f"{prefix}_Ahoge", me)
    col.objects.link(o)
    _bind_object_to_bone(o, arm_obj, "J_Bip_C_Head")
    return o


# ---------------------------------------------------------------------------
# Main VRoid Character Assembly Function
# ---------------------------------------------------------------------------
def build_vroid_character(
    spec: CharacterSpec,
    root_collection=None,
    location=(0.0, 0.0, 0.0),
    name_suffix: str = "",
    existing_collection=None,
):
    """
    Assembles a complete, rigged, expression-ready VRoid Studio character
    for any humanoid CharacterSpec in our 44-character school roster!
    """
    if existing_collection is not None:
        col = existing_collection
    else:
        if root_collection is None:
            root_collection = bpy.context.scene.collection
        col = bpy.data.collections.new(f"Char_{spec.char_id}{name_suffix}")
        root_collection.children.link(col)
    prefix = f"{spec.char_id}{name_suffix}"

    # Height & build scaling relative to VRoid N00's 165.2cm baseline
    sz = spec.height_cm / BASE_VROID_HEIGHT_CM
    build_w = {"petite": 0.96, "slender": 0.965, "normal": 1.0, "athletic": 1.03}.get(spec.build, 1.0)
    sx = sz * build_w
    sy = sx
    scale_vec = (sx, sy, sz)

    # 1. Unified VRoid Humanoid VRM Armature (J_Bip_*)
    arm_obj, skel_info = vl.build_vroid_armature(f"{prefix}_Armature", col, height_scale=sz, width_scale=sx)
    arm_obj.location = Vector(location)
    arm_obj["char_id"] = spec.char_id
    arm_obj["name_cn"] = spec.name_cn
    arm_obj["alias"] = spec.alias
    arm_obj["group"] = spec.group
    arm_obj["height_cm"] = spec.height_cm
    arm_obj["pipeline"] = "VRoid_N00"

    # 2. Synthesize Character-Specific Textures & Materials
    skin_k = _skin_key(spec.skin)
    lw_k = _legwear_key(spec.legwear)
    mole_k = None if spec.mole == "none" else ("chin" if spec.mole == "mouth_corner" else spec.mole)

    face_skin_img = vt.get_face_skin_image(skin_tone=skin_k, mole=mole_k, dark_circles=spec.dark_circles)
    body_skin_img = vt.get_body_skin_image(skin_tone=skin_k, legwear=lw_k)
    iris_img = vt.get_eye_iris_image(
        iris_left_rgb=spec.eye_left,
        iris_right_rgb=spec.eye_right,
        outer_ring_rgb=spec.eye_outer_ring,
        white_pupil=(spec.eye_style == "white_pupil"),
        glow_boost=(1.35 if spec.eye_style == "glow_red" else 1.0),
    )

    body_mat = make_endfield_mat(f"{prefix}_BodySkin", image=body_skin_img, roughness=0.58, specular=0.16, rim_strength=0.03)
    face_skin_mat = make_endfield_mat(f"{prefix}_FaceSkin", image=face_skin_img, roughness=0.55, specular=0.14, rim_strength=0.03)

    # Hair / Brow tint
    brow_col = tuple(max(0.06, c * 0.55) for c in spec.hair_color)
    face_mats = {
        "Face_00_SKIN":        face_skin_mat,
        "EyeWhite_00_EYE":     make_endfield_mat(f"{prefix}_EyeWhite", _load_base_img("EyeWhite_102.png"), use_alpha=True, roughness=0.18, rim_strength=0.0),
        "EyeIris_00_EYE":      make_endfield_mat(
            f"{prefix}_EyeIris", iris_img, use_alpha=True, roughness=0.14,
            emission_strength=(0.35 if spec.eye_style == "glow_red" else 0.08),
            emission_color=spec.eye_left, rim_strength=0.0,
        ),
        "EyeHighlight_00_EYE": make_endfield_mat(
            f"{prefix}_EyeHL", _load_base_img("EyeHighlight_105.png"), use_alpha=True, roughness=0.05,
            emission_strength=(0.0 if spec.eye_style == "deadfish" else 0.55),
            emission_color=(1.0, 1.0, 1.0), rim_strength=0.0,
        ),
        "FaceBrow_00_FACE":    make_endfield_mat(f"{prefix}_Brow", _load_base_img("Eyebrow_101.png"), tint=brow_col, use_alpha=True, roughness=0.6, rim_strength=0.0),
        "FaceEyelash_00_FACE": make_endfield_mat(f"{prefix}_Lash", _load_base_img("Eyelash_104.png"), tint=(0.04, 0.03, 0.06), use_alpha=True, roughness=0.5, rim_strength=0.0),
        "FaceEyeline_00_FACE": make_endfield_mat(f"{prefix}_Eyeline", _load_base_img("Eyeline_103_0.png"), tint=(0.04, 0.03, 0.06), use_alpha=True, roughness=0.5, rim_strength=0.0),
        "FaceMouth_00_FACE":   make_endfield_mat(f"{prefix}_Mouth", _load_base_img("Mouth_103.png"), tint=(1.0, 0.85, 0.85), use_alpha=False, roughness=0.45, rim_strength=0.0),
    }

    # Hair material (with ombre gradient if hair_tip_color is set!)
    hair_img = vt.get_hair_image(spec.hair_color, spec.hair_tip_color)
    hair_mat = make_endfield_mat(f"{prefix}_Hair", image=hair_img, roughness=0.38, specular=0.32, rim_strength=0.06)

    hair_base_solid_mat = None
    if spec.hair_tip_color is not None:
        solid_img = vt.get_hair_image(spec.hair_color, spec.hair_color)
        hair_base_solid_mat = make_endfield_mat(f"{prefix}_HairBaseSolid", image=solid_img, roughness=0.38, specular=0.32, rim_strength=0.06)

    inner_hair_mat = hair_mat
    if spec.hair_inner_color is not None:
        inner_img = vt.get_hair_image(spec.hair_inner_color, spec.hair_inner_color)
        inner_hair_mat = make_endfield_mat(f"{prefix}_HairInner", image=inner_img, roughness=0.40, specular=0.28, rim_strength=0.05)

    meshes = []

    # 3. Assemble Core VRoid Anatomy (Body, Head, Ear, Face w/ BlendShapes, Hand, Foot, Scalp Cap)
    face_bake = {}
    if spec.fang:
        face_bake["Face.M_N00_000_00_Fcl_HA_Fung1"] = 1.0
    if spec.eye_style == "droopy":
        face_bake["Face.M_N00_000_00_Fcl_EYE_Close"] = 0.22
    elif spec.eye_style == "deadfish":
        face_bake["Face.M_N00_000_00_Fcl_EYE_Close"] = 0.26
    elif spec.eye_style == "tsurime":
        face_bake["Face.M_F00_000_00_Fcl_EYE_Angry"] = 0.28

    body_obj = vl.create_vroid_mesh_object("M_N00_000_00_Body", f"{prefix}_Body", col, {"_default": body_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
    head_obj = vl.create_vroid_mesh_object("M_N00_000_00_Head", f"{prefix}_Head", col, {"_default": body_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
    ear_obj  = vl.create_vroid_mesh_object("M_N00_000_00_Ear",  f"{prefix}_Ear",  col, face_mats, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
    face_obj = vl.create_vroid_mesh_object(
        "M_N00_000_00_Face", f"{prefix}_Face", col, face_mats, scale_vec,
        keep_blendshapes=True, bake_blendshapes=face_bake, armature_obj=arm_obj, skel_info=skel_info,
    )
    hand_obj = vl.create_vroid_mesh_object("M_N00_000_00_Hand", f"{prefix}_Hand", col, {"_default": body_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
    # Skip bare foot mesh inside closed tall boots to prevent toe poke-through
    foot_obj = (
        None
        if spec.footwear in ("boots", "heels")
        else vl.create_vroid_mesh_object("M_N00_000_00_Foot", f"{prefix}_Foot", col, {"_default": body_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
    )
    scalp_obj = vl.create_vroid_mesh_object(
        "M_N00_000_00_HairBack", f"{prefix}_HairScalp", col,
        {"_default": hair_base_solid_mat if hair_base_solid_mat else hair_mat},
        scale_vec, armature_obj=arm_obj, skel_info=skel_info,
    )
    meshes.extend([o for o in (body_obj, head_obj, ear_obj, face_obj, hand_obj, foot_obj, scalp_obj) if o])

    # 4. Assemble Outfit (Student 千岁樱 Sailor Uniform OR Teacher Outfits)
    if spec.outfit == "sailor_winter":
        top_img = vt.get_sailor_top_image()
        skirt_img = vt.get_sailor_skirt_image()
        top_mat = make_endfield_mat(f"{prefix}_UniformTop", image=top_img, roughness=0.68, rim_strength=0.03)
        skirt_mat = make_endfield_mat(f"{prefix}_UniformSkirt", image=skirt_img, roughness=0.68, rim_strength=0.03)

        top_obj = vl.create_vroid_mesh_object(
            "M_N00_001_02_Tops", f"{prefix}_Top", col, {"_default": top_mat},
            scale_vec, armature_obj=arm_obj, skel_info=skel_info,
        )
        # Pleated Skirt (tailor length to midi/knee/short & tuck waistband cleanly under blouse hem -> ZERO z-fighting!)
        skirt_obj = vl.create_vroid_mesh_object(
            "M_N00_001_03_Bottoms", f"{prefix}_Skirt", col, {"_default": skirt_mat},
            scale_vec, armature_obj=arm_obj, skel_info=skel_info,
        )
        if skirt_obj is not None:
            # Stretch lower skirt hem cleanly to match 千岁樱女高 midi pleated skirt (below knee!)
            target_hem_z = {"short": 0.59, "knee": 0.51, "midi": 0.45, "long": 0.34}.get(spec.skirt_length, 0.45) * sz
            waist_z = 0.94 * sz
            orig_hem_z = min(v.co.z for v in skirt_obj.data.vertices)
            orig_span = max(0.05, waist_z - orig_hem_z)
            new_span = max(0.10, waist_z - target_hem_z)
            stretch = new_span / orig_span
            for v in skirt_obj.data.vertices:
                if v.co.z < waist_z:
                    dz = waist_z - v.co.z
                    t = dz / orig_span
                    v.co.z = waist_z - dz * stretch
                    # Gentle natural A-line flare as skirt extends downward
                    flare = 1.0 + 0.08 * t * max(0.0, stretch - 1.0)
                    v.co.x *= flare
                    v.co.y *= flare
                else:
                    # Tuck upper waistband 4% inward so navy blouse hem sits cleanly outside with zero clipping!
                    v.co.x *= 0.955
                    v.co.y *= 0.955
            skirt_obj.data.update()

        collar_obj = _build_sailor_collar_and_scarf(prefix, col, arm_obj, sx, sy, sz, tie_style=spec.tie_style)
        meshes.extend([o for o in (top_obj, skirt_obj, collar_obj) if o])
    else:
        # Teacher tailored outfits (Sumire / Genko / Fuyumi) using VRoid Open-Neck Coat + Skirt/Slacks + Tie!
        if spec.outfit == "teacher_sumire":
            coat_col, bot_col, tie_col = (0.18, 0.16, 0.24), (0.12, 0.12, 0.16), (0.86, 0.84, 0.88)
            top_mesh, bot_mesh = "M_N00_001_02_Tops", "M_N00_001_03_Bottoms"
        elif spec.outfit == "teacher_genko":
            coat_col, bot_col, tie_col = (0.58, 0.50, 0.42), (0.16, 0.15, 0.17), (0.20, 0.18, 0.20)
            top_mesh, bot_mesh = "M_N00_007_01_Tops", "M_N00_001_01_Bottoms"
        else:  # teacher_fuyumi
            coat_col, bot_col, tie_col = (0.12, 0.12, 0.15), (0.09, 0.09, 0.11), (0.52, 0.12, 0.16)
            top_mesh, bot_mesh = "M_N00_007_01_Tops", "M_N00_001_01_Bottoms"

        t_mat = make_endfield_mat(f"{prefix}_TeacherTop", tint=coat_col, roughness=0.66)
        b_mat = make_endfield_mat(f"{prefix}_TeacherBot", tint=bot_col, roughness=0.70)
        tie_mat = make_endfield_mat(f"{prefix}_TeacherTie", tint=tie_col, roughness=0.52)
        o_t = vl.create_vroid_mesh_object(top_mesh, f"{prefix}_Top", col, {"_default": t_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
        o_b = vl.create_vroid_mesh_object(bot_mesh, f"{prefix}_Bottom", col, {"_default": b_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
        if o_b is not None and bot_mesh == "M_N00_001_03_Bottoms":
            waist_z = 0.94 * sz
            for v in o_b.data.vertices:
                if v.co.z >= waist_z:
                    v.co.x *= 0.955
                    v.co.y *= 0.955
            o_b.data.update()
        o_tie = vl.create_vroid_mesh_object("M_N00_007_01_Accessory_Tie", f"{prefix}_Tie", col, {"_default": tie_mat}, scale_vec, armature_obj=arm_obj, skel_info=skel_info)
        meshes.extend([o for o in (o_t, o_b, o_tie) if o])

    # 5. Footwear (VRoid Official Loafers / Sneakers / Boots)
    if spec.footwear == "white_sneakers":
        shoe_mesh = "M_N00_004_01_Shoes"
        shoe_mat = make_endfield_mat(f"{prefix}_Shoes", tint=(0.94, 0.95, 0.97), roughness=0.55)
    elif spec.footwear in ("boots", "heels"):
        shoe_mesh = "M_N00_008_01_Shoes"
        shoe_mat = make_endfield_mat(f"{prefix}_Shoes", tint=(0.11, 0.10, 0.12), roughness=0.32)
    else:
        shoe_mesh = "M_N00_001_01_Shoes"
        shoe_mat = make_endfield_mat(f"{prefix}_Shoes", image=vt.get_loafer_image("black"), roughness=0.34, specular=0.38)

    shoe_obj = vl.create_vroid_mesh_object(
        shoe_mesh, f"{prefix}_Shoes", col, {"_default": shoe_mat},
        scale_vec, armature_obj=arm_obj, skel_info=skel_info,
    )
    if shoe_obj:
        meshes.append(shoe_obj)

    # 6. Lush Multi-Layer Volumetric Hair with True Two-Sided Inner-Dye & Reference-Exact Silhouettes!
    has_paper_bag = any(t in ("paper_bag_head", "cardboard_box_head") for t in spec.accessories)
    if not has_paper_bag:
        split_mat = None
        if spec.hair_split_color is not None:
            split_img = vt.get_hair_image(spec.hair_split_color, spec.hair_split_color)
            split_mat = make_endfield_mat(f"{prefix}_HairSplit", image=split_img, roughness=0.38, specular=0.32, rim_strength=0.06)

        hair_obj = vhe.build_volumetric_hair(
            spec,
            prefix,
            col,
            arm_obj,
            hair_outer_mat=hair_mat,
            hair_inner_mat=(inner_hair_mat if spec.hair_inner_color is not None else None),
            hair_split_mat=split_mat,
            hair_base_solid_mat=hair_base_solid_mat,
            sx=sx,
            sy=sy,
            sz=sz,
        )
        if hair_obj is not None:
            meshes.append(hair_obj)

    # 7. Accessories (VRoid GlassesHi, CatEar, Kraft Paper Bag, Clips, Ribbons, Earrings)
    acc_objs = _build_accessories(spec, prefix, col, arm_obj, skel_info, sx, sy, sz)
    meshes.extend(acc_objs)

    return {
        "collection": col,
        "armature": arm_obj,
        "face": face_obj,
        "meshes": meshes,
        "spec": spec,
    }
