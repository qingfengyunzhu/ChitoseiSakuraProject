"""
extract_vroid_assets.py
-----------------------
One-time extractor run with system Python (where UnityPy + Pillow + numpy live).
Decodes the user's locally installed VRoid Studio data.unity3d into a clean,
self-contained cache at `blender_characters/vroid_cache/` that Blender 5.3
can load directly with zero external dependencies (just numpy + json + bpy).
"""
import io
import json
import os
import re
import struct
import sys
import UnityPy

VROID_UNITY3D = r"D:\VRoidStudio\VRoidStudio_Data\data.unity3d"
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(SCRIPT_DIR, "vroid_cache")


# ---------------------------------------------------------------------------
# Minimal Protobuf wire decoder
# ---------------------------------------------------------------------------
def parse_proto(data: bytes):
    pos = 0
    n = len(data)
    fields = []
    while pos < n:
        tag = 0
        shift = 0
        while pos < n:
            b = data[pos]
            pos += 1
            tag |= (b & 0x7F) << shift
            if not (b & 0x80):
                break
            shift += 7
        fnum = tag >> 3
        wtype = tag & 7
        if wtype == 0:
            val = 0
            shift = 0
            while pos < n:
                b = data[pos]
                pos += 1
                val |= (b & 0x7F) << shift
                if not (b & 0x80):
                    break
                shift += 7
            fields.append((fnum, wtype, val))
        elif wtype == 1:
            fields.append((fnum, wtype, data[pos : pos + 8]))
            pos += 8
        elif wtype == 2:
            ln = 0
            shift = 0
            while pos < n:
                b = data[pos]
                pos += 1
                ln |= (b & 0x7F) << shift
                if not (b & 0x80):
                    break
                shift += 7
            fields.append((fnum, wtype, data[pos : pos + ln]))
            pos += ln
        elif wtype == 5:
            fields.append((fnum, wtype, data[pos : pos + 4]))
            pos += 4
        else:
            break
    return fields


def decode_vec3(b: bytes, default=(0.0, 0.0, 0.0)):
    v = list(default)
    for fn, wt, val in parse_proto(b):
        if fn in (1, 2, 3) and wt == 5:
            v[fn - 1] = struct.unpack("<f", val)[0]
    return v


def decode_quat(b: bytes):
    q = [0.0, 0.0, 0.0, 1.0]
    for fn, wt, val in parse_proto(b):
        if fn in (1, 2, 3, 4) and wt == 5:
            q[fn - 1] = struct.unpack("<f", val)[0]
    return q


def extract_pngs_from_blob(blob: bytes):
    out = []
    idx = 0
    while True:
        p = blob.find(b"\x89PNG\r\n\x1a\n", idx)
        if p < 0:
            break
        end = blob.find(b"IEND\xaeB`\x82", p)
        if end < 0:
            break
        out.append(blob[p : end + 8])
        idx = end + 8
    return out


# ---------------------------------------------------------------------------
# 1. Skeleton decoder
# ---------------------------------------------------------------------------
def decode_bone_node(bdata: bytes):
    name = ""
    pos = [0.0, 0.0, 0.0]
    rot = [0.0, 0.0, 0.0, 1.0]
    scl = [1.0, 1.0, 1.0]
    children = []
    for fn, wt, val in parse_proto(bdata):
        if fn == 1 and wt == 2:
            name = val.decode("utf-8", "replace")
        elif fn == 2 and wt == 2:
            for tfn, twt, tval in parse_proto(val):
                if tfn == 1 and twt == 2:
                    pos = decode_vec3(tval, (0.0, 0.0, 0.0))
                elif tfn == 2 and twt == 2:
                    rot = decode_quat(tval)
                elif tfn == 3 and twt == 2:
                    scl = decode_vec3(tval, (1.0, 1.0, 1.0))
        elif fn == 3 and wt == 2:
            children.append(decode_bone_node(val))
    return {"name": name, "pos": pos, "rot": rot, "scale": scl, "children": children}


def decode_skeleton(raw: bytes):
    for fn, wt, val in parse_proto(raw):
        if fn == 2 and wt == 2:
            for fn2, wt2, val2 in parse_proto(val):
                if fn2 == 2 and wt2 == 2:
                    return decode_bone_node(val2)
    return None


# ---------------------------------------------------------------------------
# 2. Mesh decoder (pure stdlib -> writes fast raw .bin + .json)
# ---------------------------------------------------------------------------
def decode_mesh(raw: bytes, keep_blendshapes=True):
    bone_names = []
    bindposes = []
    pos_bytes = b""
    nrm_bytes = b""
    uv_bytes = b""
    bw_bytes = b""
    submeshes = []
    blendshapes = {}
    bs_order = []

    for fn, wt, val in parse_proto(raw):
        if fn == 6 and wt == 2:
            bname = ""
            mat = [0.0] * 16
            for bfn, bwt, bval in parse_proto(val):
                if bfn == 1 and bwt == 2:
                    bname = bval.decode("utf-8", "replace")
                elif bfn == 2 and bwt == 2:
                    for mfn, mwt, mval in parse_proto(bval):
                        if 1 <= mfn <= 16 and mwt == 5:
                            mat[mfn - 1] = struct.unpack("<f", mval)[0]
            bone_names.append(bname)
            bindposes.append(mat)
        elif fn == 8 and wt == 2:
            for vfn, vwt, vval in parse_proto(val):
                if vfn == 2 and vwt == 2:
                    pos_bytes = vval
                elif vfn == 3 and vwt == 2:
                    nrm_bytes = vval
                elif vfn == 6 and vwt == 2:
                    uv_bytes = vval
                elif vfn == 14 and vwt == 2:
                    bw_bytes = vval
        elif fn == 9 and wt == 2 and keep_blendshapes:
            bs_key = ""
            bs_name = ""
            delta_bytes = b""
            for sfn, swt, sval in parse_proto(val):
                if sfn == 1 and swt == 2:
                    bs_key = sval.decode("utf-8", "replace")
                elif sfn == 2 and swt == 2:
                    bs_name = sval.decode("utf-8", "replace")
                elif sfn == 3 and swt == 2:
                    for ffn, fwt, fval in parse_proto(sval):
                        if ffn == 2 and fwt == 2:
                            delta_bytes = fval
            label = bs_name or bs_key
            if label in blendshapes:
                label = bs_key
            if delta_bytes:
                blendshapes[label] = delta_bytes
                bs_order.append({"name": label, "key": bs_key, "display": bs_name})
        elif fn == 10 and wt == 2:
            sm_key = ""
            idx_bytes = b""
            for sfn, swt, sval in parse_proto(val):
                if sfn == 1 and swt == 2:
                    sm_key = sval.decode("utf-8", "replace")
                elif sfn == 3 and swt == 2:
                    idx_bytes = sval
            if idx_bytes:
                submeshes.append((sm_key, idx_bytes))

    return {
        "pos_bytes": pos_bytes,
        "nrm_bytes": nrm_bytes,
        "uv_bytes": uv_bytes,
        "bw_bytes": bw_bytes,
        "bone_names": bone_names,
        "bindposes": bindposes,
        "submeshes": submeshes,
        "blendshapes": blendshapes,
        "bs_meta": bs_order,
    }


# ---------------------------------------------------------------------------
# 3. Hair Preset (.transferable) decoder
# ---------------------------------------------------------------------------
def decode_hair_preset(raw: bytes):
    """Extract all BrushHairGroups and their 3D hair strands from a VRoid Hair .transferable."""
    f3_list = [val for fn, wt, val in parse_proto(raw) if fn == 3 and wt == 2]
    if not f3_list:
        return None
    f3 = f3_list[0]
    l1_f4_list = [val for fn, wt, val in parse_proto(f3) if fn == 4 and wt == 2]
    if not l1_f4_list:
        return None
    l1_f4 = l1_f4_list[0]
    l2_f2_list = [val for fn, wt, val in parse_proto(l1_f4) if fn == 2 and wt == 2]
    if not l2_f2_list:
        return None
    l2_f2 = l2_f2_list[0]

    # Collect all brush hair groups under L3 f4
    groups = []
    for l3_fn, l3_wt, l3_val in parse_proto(l2_f2):
        if l3_fn != 4 or l3_wt != 2:
            continue
        for g_fn, g_wt, g_val in parse_proto(l3_val):
            if g_fn != 1 or g_wt != 2:
                continue
            g_name = ""
            origin_tag = ""
            g_thick = 0.01
            g_width = 0.08
            strands = []
            for fn, wt, val in parse_proto(g_val):
                if fn == 3 and wt == 2:
                    origin_tag = val.decode("utf-8", "replace")
                elif fn == 4 and wt == 2:
                    for pfn, pwt, pval in parse_proto(val):
                        if pfn == 4 and pwt == 2:
                            for qfn, qwt, qval in parse_proto(pval):
                                if qfn == 1 and qwt == 5:
                                    g_width = struct.unpack("<f", qval)[0]
                                elif qfn == 2 and qwt == 5:
                                    g_thick = struct.unpack("<f", qval)[0]
                elif fn == 10 and wt == 2:
                    for nfn, nwt, nval in parse_proto(val):
                        if nfn == 4 and nwt == 2:
                            g_name = nval.decode("utf-8", "replace")
                elif fn == 5 and wt == 2:
                    # Strand wrapper -> f3 -> f1
                    s_f3 = [sv for sfn, swt, sv in parse_proto(val) if sfn == 3 and swt == 2]
                    if not s_f3:
                        continue
                    s_f1 = [sv for sfn, swt, sv in parse_proto(s_f3[0]) if sfn == 1 and swt == 2]
                    if not s_f1:
                        continue
                    sdata = s_f1[0]
                    pts = []
                    norms = []
                    widths = []
                    ts = []
                    s_thick = 0.008
                    s_width = 0.14
                    s_ratio = 2.5
                    s_cross_type = 0
                    for sfn, swt, sval in parse_proto(sdata):
                        if sfn == 3 and swt == 2:
                            for pfn, pwt, pval in parse_proto(sval):
                                if pfn == 2 and pwt == 2:
                                    for qfn, qwt, qval in parse_proto(pval):
                                        if qwt == 2:
                                            sub = parse_proto(qval)
                                            if sub and sub[0][1] == 5:
                                                v = struct.unpack("<f", sub[0][2])[0]
                                                if qfn == 1:
                                                    s_ratio = v
                                                elif qfn == 2:
                                                    s_thick = v
                                                elif qfn == 3:
                                                    s_width = v
                                elif pfn == 3 and pwt == 2:
                                    for qfn, qwt, qval in parse_proto(pval):
                                        if qfn == 8 and qwt == 2:
                                            sub = parse_proto(qval)
                                            if sub and sub[0][1] == 0:
                                                s_cross_type = sub[0][2]
                        elif sfn == 4 and swt == 2:
                            p = [0.0, 0.0, 0.0]
                            nrm = [0.0, 1.0, 0.0]
                            w_val = 1.0
                            t_val = 0.0
                            for cfn, cwt, cval in parse_proto(sval):
                                if cfn == 1 and cwt == 2:
                                    p = decode_vec3(cval)
                                elif cfn == 2 and cwt == 2:
                                    nrm = decode_vec3(cval, (0.0, 1.0, 0.0))
                                elif cfn == 3 and cwt == 2:
                                    for wfn, wwt, wv in parse_proto(cval):
                                        if wfn == 1 and wwt == 5:
                                            w_val = struct.unpack("<f", wv)[0]
                                        elif wfn == 2 and wwt == 5:
                                            t_val = struct.unpack("<f", wv)[0]
                            pts.append([round(x, 5) for x in p])
                            norms.append([round(x, 5) for x in nrm])
                            widths.append(round(w_val, 4))
                            ts.append(round(t_val, 4))
                    if len(pts) >= 2:
                        strands.append({
                            "pts": pts,
                            "norms": norms,
                            "widths": widths,
                            "ts": ts,
                            "thick": round(s_thick, 5),
                            "width": round(s_width, 5),
                            "ratio": round(s_ratio, 4),
                            "cross": s_cross_type,
                        })
            if strands:
                groups.append({
                    "name": g_name,
                    "origin": origin_tag,
                    "g_width": round(g_width, 5),
                    "g_thick": round(g_thick, 5),
                    "strands": strands,
                })
    return groups


def main():
    os.makedirs(os.path.join(CACHE_DIR, "meshes"), exist_ok=True)
    os.makedirs(os.path.join(CACHE_DIR, "textures", "base"), exist_ok=True)
    os.makedirs(os.path.join(CACHE_DIR, "textures", "clothing"), exist_ok=True)
    os.makedirs(os.path.join(CACHE_DIR, "hair_presets"), exist_ok=True)

    print(f"[VRoid] Loading {VROID_UNITY3D}...")
    env = UnityPy.load(VROID_UNITY3D)
    raw_assets = {}
    tex2d_objs = {}
    for obj in env.objects:
        t = obj.type.name
        if t == "TextAsset":
            d = obj.read()
            raw_assets[d.m_Name] = (
                d.m_Script.encode("utf-8", "surrogateescape")
                if isinstance(d.m_Script, str)
                else bytes(d.m_Script)
            )
        elif t == "Texture2D":
            d = obj.read()
            tex2d_objs[d.m_Name] = obj

    cat = json.loads(raw_assets["vroid_asset_catalog"].decode("utf-8"))
    assets_list = cat.get("assets", [])
    tf_list = cat.get("transferables", [])
    print(f"[VRoid] Catalog: {len(assets_list)} assets, {len(tf_list)} transferables")

    # 1. Extract N00.skeleton
    skel_entry = [a for a in assets_list if a["resourceName"] == "N00.skeleton"][0]
    skel_tree = decode_skeleton(raw_assets[skel_entry["id"]])
    with open(os.path.join(CACHE_DIR, "skeleton.json"), "w", encoding="utf-8") as f:
        json.dump(skel_tree, f, indent=1)
    print("[VRoid] Saved skeleton.json")

    # 2. Extract ALL N00 .mesh files (raw .bin + .json layout -> instant np.frombuffer in Blender)
    mesh_index = {}
    for a in assets_list:
        rn = a["resourceName"]
        if not rn.endswith(".mesh"):
            continue
        mname = os.path.basename(rn).replace(".mesh", "")
        raw = raw_assets.get(a["id"])
        if not raw:
            continue
        mdata = decode_mesh(raw, keep_blendshapes=True)
        if not mdata["pos_bytes"]:
            continue
        n_verts = len(mdata["pos_bytes"]) // 12
        chunks = {}
        buf = bytearray()

        def add_chunk(key, b):
            off = len(buf)
            buf.extend(b)
            chunks[key] = [off, len(b)]

        add_chunk("positions", mdata["pos_bytes"])
        add_chunk("normals", mdata["nrm_bytes"])
        add_chunk("uvs", mdata["uv_bytes"])
        add_chunk("bone_weights", mdata["bw_bytes"])

        sm_meta = []
        for si, (sm_key, idx_b) in enumerate(mdata["submeshes"]):
            add_chunk(f"submesh_{si}", idx_b)
            sm_meta.append({"index": si, "key": sm_key, "tris": len(idx_b) // 12})

        bs_names = []
        for bi, bsm in enumerate(mdata["bs_meta"]):
            lbl = bsm["name"]
            add_chunk(f"bs_{bi}", mdata["blendshapes"][lbl])
            bs_names.append(bsm)

        with open(os.path.join(CACHE_DIR, "meshes", f"{mname}.bin"), "wb") as f:
            f.write(buf)
        meta = {
            "name": mname,
            "resourceName": rn,
            "verts": n_verts,
            "bone_names": mdata["bone_names"],
            "bindposes": mdata["bindposes"],
            "submeshes": sm_meta,
            "blendshapes": bs_names,
            "chunks": chunks,
        }
        with open(os.path.join(CACHE_DIR, "meshes", f"{mname}.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=1)
        mesh_index[mname] = {
            "verts": n_verts,
            "bones": len(meta["bone_names"]),
            "blendshapes": len(bs_names),
            "submeshes": [s["key"] for s in sm_meta],
        }
    with open(os.path.join(CACHE_DIR, "meshes", "_index.json"), "w", encoding="utf-8") as f:
        json.dump(mesh_index, f, indent=1)
    print(f"[VRoid] Extracted {len(mesh_index)} meshes")

    # 3. Extract Official Base Textures (FaceSkin, BodySkin, EyeWhite, EyeIris, EyeHighlight, Eyelash, Eyeline, Eyebrow, Mouth, Hair)
    base_tex_targets = {
        "BodySkin_F00": "Skin/Body/N00/001/TransferableType.N00.BodySkin.transferable",
        "FaceSkin_001": "Skin/Face/N00/001/TransferableType.N00.FaceSkin.transferable",
        "FaceSkin_002": "Skin/Face/N00/002/TransferableType.N00.FaceSkin.transferable",
        "EyeWhite_102": "Face/EyeWhite/N00/102/TransferableType.N00.EyeWhiteTexture.transferable",
        "EyeIris_100": "Face/Iris/N00/100/TransferableType.N00.IrisPosition.transferable",
        "EyeIris_101": "Face/Iris/N00/101/TransferableType.N00.IrisPosition.transferable",
        "EyeIris_105": "Face/Iris/N00/105/TransferableType.N00.IrisPosition.transferable",
        "EyeIris_110": "Face/Iris/N00/110/TransferableType.N00.IrisPosition.transferable",
        "EyeHighlight_101": "Face/EyeHighlight/N00/101/TransferableType.N00.EyeHighlightTexture.transferable",
        "EyeHighlight_105": "Face/EyeHighlight/N00/105/TransferableType.N00.EyeHighlightTexture.transferable",
        "Eyelash_101": "Face/Eyelash/N00/101/TransferableType.N00.Eyelash.transferable",
        "Eyelash_102": "Face/Eyelash/N00/102/TransferableType.N00.Eyelash.transferable",
        "Eyelash_104": "Face/Eyelash/N00/104/TransferableType.N00.Eyelash.transferable",
        "Eyeline_101": "Face/Eyeline/N00/101/TransferableType.N00.Eyeline.transferable",
        "Eyeline_103": "Face/Eyeline/N00/103/TransferableType.N00.Eyeline.transferable",
        "Eyebrow_101": "Face/Eyebrow/N00/101/TransferableType.N00.EyebrowTexture.transferable",
        "Eyebrow_102": "Face/Eyebrow/N00/102/TransferableType.N00.EyebrowTexture.transferable",
        "Mouth_103": "Face/Mouth/N00/103/TransferableType.N00.MouthTexture.transferable",
        "HairTex_001": "Hair/N00/Front/001/TransferableType.N00.HairFront.transferable",
        "Cheek_101": "Overlay/Cheek/N00/101/TransferableType.N00.Cheek.transferable",
        "Lip_101": "Overlay/Lip/N00/101/TransferableType.N00.Lip.transferable",
    }
    tf_by_suffix = {e["resourceName"]: e["id"] for e in tf_list}
    saved_tex = 0
    for label, suffix in base_tex_targets.items():
        matches = [aid for rn, aid in tf_by_suffix.items() if rn.endswith(suffix)]
        if not matches:
            # fallback: pick first matching category
            cat_part = "/".join(suffix.split("/")[:3])
            matches = [aid for rn, aid in tf_by_suffix.items() if cat_part in rn and rn.endswith(os.path.basename(suffix))]
        if matches:
            pngs = extract_pngs_from_blob(raw_assets.get(matches[0], b""))
            for pi, pb in enumerate(pngs):
                fname = f"{label}.png" if len(pngs) == 1 else f"{label}_{pi}.png"
                with open(os.path.join(CACHE_DIR, "textures", "base", fname), "wb") as f:
                    f.write(pb)
                saved_tex += 1

    # Also extract key Texture2D assets (Hair_00/01/02)
    for tname in ("F00_000_Hair_00", "N00_000_Hair_01", "N00_000_Hair_02"):
        if tname in tex2d_objs:
            im = tex2d_objs[tname].read().image
            im.save(os.path.join(CACHE_DIR, "textures", "base", f"{tname}.png"))
            saved_tex += 1

    # Extract sample clothing textures (one per major Tops/Bottoms/Shoes/Tie/Outerwear mesh!)
    clothing_seen = set()
    for e in tf_list:
        rn = e["resourceName"]
        if not any(k in rn for k in ("TransferableType.N00.Tops", "TransferableType.N00.Bottoms", "TransferableType.N00.Shoes", "TransferableType.N00.NeckAccessory", "TransferableType.N00.Outerwear")):
            continue
        blob = raw_assets.get(e["id"], b"")
        refs = sorted(set(m.decode() for m in re.findall(rb"N00_\d{3}_\d{2}_(?:Tops|Bottoms|Shoes|Accessory_Tie|Outerwear)(?![A-Za-z0-9_])", blob)))
        if not refs:
            continue
        key = refs[0]
        if key in clothing_seen:
            continue
        pngs = extract_pngs_from_blob(blob)
        if pngs:
            clothing_seen.add(key)
            # Save the largest PNG (main cloth texture)
            best_png = max(pngs, key=len)
            with open(os.path.join(CACHE_DIR, "textures", "clothing", f"{key}.png"), "wb") as f:
                f.write(best_png)
            saved_tex += 1
    print(f"[VRoid] Saved {saved_tex} official base & clothing PNG textures")

    # 4. Extract ALL VRoid Hair Presets (Front, Back, Sideburns, Tied, Ahoge, Hanege, AllHair)
    hair_index = {}
    hair_types = ("HairFront", "HairBack", "HairSideburns", "HairTied", "HairAhoge", "HairHanege", "AllHair")
    for e in tf_list:
        rn = e["resourceName"]
        ht = None
        for cand in hair_types:
            if f"TransferableType.N00.{cand}.transferable" in rn:
                ht = cand
                break
        if not ht:
            continue
        pid = rn.split("/")[-2]
        groups = decode_hair_preset(raw_assets.get(e["id"], b""))
        if not groups:
            continue
        # Compute bounding box & strand stats for smart automatic matching!
        all_pts = [pt for g in groups for s in g["strands"] for pt in s["pts"]]
        if not all_pts:
            continue
        xs = [p[0] for p in all_pts]
        ys = [p[1] for p in all_pts]
        zs = [p[2] for p in all_pts]
        bmin = [round(min(xs), 4), round(min(ys), 4), round(min(zs), 4)]
        bmax = [round(max(xs), 4), round(max(ys), 4), round(max(zs), 4)]
        key = f"{ht}_{pid}"
        preset_obj = {
            "id": key,
            "type": ht,
            "preset_num": pid,
            "resourceName": rn,
            "num_groups": len(groups),
            "num_strands": sum(len(g["strands"]) for g in groups),
            "bbox_min": bmin,
            "bbox_max": bmax,
            "groups": groups,
        }
        with open(os.path.join(CACHE_DIR, "hair_presets", f"{key}.json"), "w", encoding="utf-8") as f:
            json.dump(preset_obj, f)
        hair_index[key] = {
            "type": ht,
            "preset_num": pid,
            "strands": preset_obj["num_strands"],
            "y_min": preset_obj["bbox_min"][1],
            "y_max": preset_obj["bbox_max"][1],
            "x_min": preset_obj["bbox_min"][0],
            "x_max": preset_obj["bbox_max"][0],
            "z_min": preset_obj["bbox_min"][2],
            "z_max": preset_obj["bbox_max"][2],
        }
    with open(os.path.join(CACHE_DIR, "hair_presets", "_index.json"), "w", encoding="utf-8") as f:
        json.dump(hair_index, f, indent=1)
    print(f"[VRoid] Extracted {len(hair_index)} hair presets!")
    print("[VRoid] ALL DONE!")


if __name__ == "__main__":
    main()
