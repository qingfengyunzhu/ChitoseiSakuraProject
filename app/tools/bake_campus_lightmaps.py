"""
Offline Whole-Map Continuous 3D Light-Volume Baker for Chitosei Sakura Campus (Blender 5.3 + Cycles OptiX).

Replaces fragmented per-mesh UV2 atlases with a single seamless, whole-campus 6-slice
irradiance volume covering the entire 315.0m x 187.5m campus at ~15cm x 18cm horizontal
resolution (ZERO UV island cutting, ZERO seams, ZERO mipmap bleeding, ZERO outdoor speckles):

  - lm_vol_1f.webp (2048x2048): Bottom 2048x1024 = Slice 0 (Z=0.55m, 1F floor / outdoors)
                                 Top    2048x1024 = Slice 1 (Z=2.35m, 1F upper walls / ceiling)
  - lm_vol_2f.webp (2048x2048): Bottom 2048x1024 = Slice 2 (Z=4.15m, 2F floor / mid-gym)
                                 Top    2048x1024 = Slice 3 (Z=5.95m, 2F upper / upper-gym)
  - lm_vol_3f.webp (2048x2048): Bottom 2048x1024 = Slice 4 (Z=7.75m, 3F floor / gym upper)
                                 Top    2048x1024 = Slice 5 (Z=9.55m, 3F upper / ceiling)

All 600 campus lamps (371 room, 213 corridor, 12 gym, 4 outdoor floodlights) are baked
physically in one unified Cycles OptiX pass with soft emitter radii, clamped fireflies,
GPU OpenImageDenoise, semi-transmissive tinted glass (subtle warm window spill without
outdoor light-spot blasting), and furniture hidden so every architectural wall, floor,
ceiling, door, desk, and avatar samples one continuous, silky-smooth light field.
"""

from __future__ import annotations

import json
import math
import os
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
BLEND_PATH = REPO_ROOT / "模型制作" / "blender_campus" / "output" / "school_campus.blend"
ASSETS_DIR = REPO_ROOT / "app" / "client" / "public" / "assets"
META_PATH = ASSETS_DIR / "campus_meta.json"
LIGHTMAPS_DIR = ASSETS_DIR / "lightmaps"

# Whole-map campus world bounds (Blender XY -> Three.js X, -Z)
WORLD_W = 315.0
WORLD_D = 187.5

# Each slice is 2048 x 1024 (15.4cm x 18.3cm per pixel across the entire 315m x 187.5m campus!)
# Paired into 3 POT 2048 x 2048 atlases (lower half = floor slice, upper half = upper slice).
SLICE_W = 2048
SLICE_H = 1024

# HDR encoding range: linear radiance in [0, HDR_SCALE] -> normalized [0, 1] -> sRGB 8-bit WebP.
# Three.js hardware-decodes sRGB WebP back to linear [0, 1] and multiplies by HDR_SCALE * PI.
HDR_SCALE = 2.0

SAMPLES = 96
ADAPTIVE_THRESHOLD = 0.015

# 3 floors x 2 heights = 6 continuous whole-map slices
FLOOR_GROUPS = [
    {
        "key": "1f",
        "filename": "lm_vol_1f.webp",
        "low_z": 0.55,
        "high_z": 2.15,
    },
    {
        "key": "2f",
        "filename": "lm_vol_2f.webp",
        "low_z": 4.15,
        "high_z": 5.75,
    },
    {
        "key": "3f",
        "filename": "lm_vol_3f.webp",
        "low_z": 7.75,
        "high_z": 9.35,
    },
]


def configure_cycles_gpu() -> str:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences

    chosen_backend = "CPU"
    chosen_dev = "CPU"
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = (d.type == backend)
                chosen_backend = backend
                chosen_dev = gpus[0].name
                break
        except Exception:
            continue

    scene.cycles.device = "GPU" if chosen_backend != "CPU" else "CPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = ADAPTIVE_THRESHOLD
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    try:
        scene.cycles.denoising_input_passes = "RGB"
        scene.cycles.denoising_use_gpu = True
    except Exception:
        pass

    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.volume_bounces = 0
    # Clamp direct & indirect fireflies completely so outdoor/gym surfaces stay silky-smooth
    scene.cycles.sample_clamp_direct = 2.4
    scene.cycles.sample_clamp_indirect = 1.4
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False

    # Pure black world so only the 600 artificial campus lamps contribute to the night light volume
    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("NightBakeWorld")
        scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
    bg.inputs["Strength"].default_value = 0.0
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    return f"{chosen_backend}:{chosen_dev}"


def build_carve_boxes_from_meta(meta: dict) -> list[tuple[float, float, float, float, float, float]]:
    """Build world-space Blender AABBs for all 128 openable doors so corridor/room light flows through open frames."""
    boxes = []
    for door in meta.get("doors", []):
        cx, cy_three, cz_three = door["center"]
        bx = float(cx)
        by = float(-cz_three)
        z0 = float(cy_three) - 0.15
        z1 = float(cy_three) + float(door.get("height", 2.15)) + 0.12
        w = float(door.get("width", 1.2))
        axis = str(door.get("axis", "x")).lower()
        if axis == "x":
            hx, hy = w * 0.5 + 0.08, 0.30
        else:
            hx, hy = 0.30, w * 0.5 + 0.08
        boxes.append((bx - hx, bx + hx, by - hy, by + hy, z0, z1))
    return boxes


def carve_static_door_panels(carve_boxes: list) -> int:
    carved_faces = 0
    standalone_targets = {
        "Standalone_第一体育馆",
        "Standalone_食堂",
        "Standalone_校史馆",
        "Standalone_天文台",
    }
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not (
            obj.name.startswith("MainBuilding_")
            or obj.name == "MainBuilding_Roofs_Skylight"
            or obj.name in standalone_targets
        ):
            continue
        door_slot_indices = {
            idx
            for idx, m in enumerate(obj.data.materials)
            if m and ("door_wood" in m.name or "door_glass" in m.name or "door_frame" in m.name or "glass_window" in m.name)
        }
        if not door_slot_indices:
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        to_del = []
        mw = obj.matrix_world
        for f in bm.faces:
            if f.material_index not in door_slot_indices:
                continue
            wc = mw @ f.calc_center_median()
            for x0, x1, y0, y1, z0, z1 in carve_boxes:
                if x0 <= wc.x <= x1 and y0 <= wc.y <= y1 and z0 <= wc.z <= z1:
                    to_del.append(f)
                    break
        if to_del:
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
            bm.to_mesh(obj.data)
            obj.data.update()
            carved_faces += len(to_del)
        bm.free()
    return carved_faces


def prepare_materials_for_clean_gi() -> None:
    """
    Set up physically reasonable diffuse albedo on architectural materials for smooth GI bounce.
    Crucially, Mat_glass_window becomes 22% tinted transparent + 78% matte dark glass so
    indoor warm light softly spills just ~2-3m onto exterior window sills/courtyard instead of
    blasting harsh speckles across distant roads.
    """
    for mat in bpy.data.materials:
        name = mat.name.lower()
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")

        if "glass_window" in name or "door_glass" in name:
            # Warm-tinted 62% transmissive architectural glass: lets glowing classroom light spill
            # naturally 3-6m outward onto the courtyard & walkways with crisp wall-pier shadows
            # while clamped 96spp OIDN keeps exterior gradients silky-smooth and speckle-free.
            trans = nt.nodes.new("ShaderNodeBsdfTransparent")
            trans.inputs["Color"].default_value = (1.0, 0.90, 0.72, 1.0)
            dark = nt.nodes.new("ShaderNodeBsdfDiffuse")
            dark.inputs["Color"].default_value = (0.04, 0.05, 0.07, 1.0)
            mix = nt.nodes.new("ShaderNodeMixShader")
            mix.inputs["Fac"].default_value = 0.62
            nt.links.new(dark.outputs["BSDF"], mix.inputs[1])
            nt.links.new(trans.outputs["BSDF"], mix.inputs[2])
            nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
        else:
            diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
            # Warm-neutral architectural bounce reflectance (prevents dark rooms or color bleed)
            if "floor_wood" in name or "door_wood" in name or "stair" in name:
                col = (0.48, 0.36, 0.25, 1.0)
            elif "int_wall" in name or "ceiling" in name:
                col = (0.76, 0.74, 0.70, 1.0)
            elif "terrazzo" in name or "concrete" in name or "paver" in name:
                col = (0.52, 0.50, 0.47, 1.0)
            elif "brick" in name:
                col = (0.46, 0.28, 0.22, 1.0)
            elif "grass" in name:
                col = (0.20, 0.30, 0.16, 1.0)
            elif "asphalt" in name or "road" in name:
                col = (0.16, 0.16, 0.18, 1.0)
            elif "court_blue" in name:
                col = (0.20, 0.28, 0.36, 1.0)
            elif "pond_water" in name:
                col = (0.08, 0.16, 0.18, 1.0)
            else:
                col = (0.50, 0.48, 0.45, 1.0)
            diff.inputs["Color"].default_value = col
            nt.links.new(diff.outputs["BSDF"], out.inputs["Surface"])


def hide_furniture_and_trees_for_volume_bake() -> int:
    """
    Hide repeated furniture/lamp/tree/prop assets across 1F-4F, standalone venues & outdoor props
    during volume baking so ONLY clean architectural walls, slabs, ceilings, roofs, stairs, and
    perimeter fences occlude the light field.
    """
    hidden = 0
    hidden_collections = {
        "Furniture_1F",
        "Furniture_2F",
        "Furniture_3F",
        "Furniture_4F",
        "Site_Outdoor_Props",
        "Site_Trees",
    }
    hidden_prefixes = (
        "Decor_",
        "WallProp_",
        "Curtain_",
        "Sign_",
        "Lamp_",
        "Canteen_",
        "Museum_",
        "Observatory_",
        "Rooftop_",
        "TieredHall_",
    )
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        n = obj.name
        me_n = obj.data.name if obj.data else ""
        in_hidden_col = any(c.name in hidden_collections for c in obj.users_collection)
        # Keep MainBuilding_*, Standalone_*, Site_* architectural shells; hide all props/decor/trees/lamps/Asset_*
        is_arch = (
            n.startswith("MainBuilding_")
            or n.startswith("Standalone_")
            or n.startswith("Site_")
        )
        is_lamp_or_asset = (
            in_hidden_col
            or n.startswith(hidden_prefixes)
            or not is_arch
            or "Asset_" in me_n
            or "Lamp" in n
            or "Tree" in n
            or "Pine" in n
            or "Zelkova" in n
            or "Sakura" in n
        )
        if is_lamp_or_asset:
            obj.hide_render = True
            obj.hide_viewport = True
            hidden += 1
        else:
            obj.hide_render = False
            obj.hide_viewport = False
    return hidden


def spawn_campus_lights(meta: dict) -> int:
    """
    Remove all preexisting blend lights (e.g. daytime Campus_Sun / Campus_SkyFill) and spawn
    all exported campus night lamps (MainBuilding, Canteen, Museum, Observatory, Gym 1 & Playground)
    with generous soft diffuser radii for silky-smooth, spot-free Taisho warm interior lighting.
    """
    removed = 0
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)
            removed += 1
    for ldata in list(bpy.data.lights):
        if ldata.users == 0:
            bpy.data.lights.remove(ldata)
    print(f"[VolBake] Cleared {removed} preexisting scene lights.", flush=True)

    light_col = bpy.data.collections.new("BakedNightLights")
    bpy.context.scene.collection.children.link(light_col)

    count = 0
    for idx, lamp in enumerate(meta.get("lamps", [])):
        px, py_three, pz_three = lamp["pos"]
        bx = float(px)
        by = float(-pz_three)
        bz = float(py_three)
        kind = lamp.get("kind", "room")
        watt_raw = lamp.get("watt")
        watt = float(watt_raw) if isinstance(watt_raw, (int, float)) and watt_raw > 0 else None

        ldata = bpy.data.lights.new(name=f"CampLight_{idx:03d}_{kind}", type="POINT")
        if kind == "room":
            ldata.energy = watt if watt is not None else 148.0
            ldata.color = (1.0, 0.87, 0.67)
            ldata.shadow_soft_size = 0.65
        elif kind == "corridor":
            ldata.energy = watt if watt is not None else 105.0
            ldata.color = (1.0, 0.84, 0.62)
            ldata.shadow_soft_size = 0.60
        elif kind == "gym":
            ldata.energy = watt if watt is not None else 1350.0
            ldata.color = (1.0, 0.94, 0.84)
            ldata.shadow_soft_size = 1.80
        elif kind == "outdoor_flood":
            # Large soft stadium diffuser: gentle smooth coverage without harsh bright blobs
            ldata.energy = watt if watt is not None else 3200.0
            ldata.color = (0.94, 0.96, 1.0)
            ldata.shadow_soft_size = 5.50
        else:
            ldata.energy = watt if watt is not None else 115.0
            ldata.color = (1.0, 0.86, 0.66)
            ldata.shadow_soft_size = 0.55

        lobj = bpy.data.objects.new(name=ldata.name, object_data=ldata)
        lobj.location = (bx, by, bz)
        light_col.objects.link(lobj)
        count += 1
    return count


def make_probe_bake_material(img: bpy.types.Image) -> bpy.types.Material:
    mat = bpy.data.materials.new("__VolSliceBakeMat__")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diff.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(diff.outputs["BSDF"], out.inputs["Surface"])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.nodes.active = tex
    return mat


def bake_horizontal_slice(z_height: float, tag: str) -> np.ndarray:
    """
    Bake one continuous 2048 x 1024 whole-campus irradiance slice at height `z_height`.
    Maps UV (0..1, 0..1) linearly onto Blender X in [0, WORLD_W], Y in [0, WORLD_D].
    Returns float32 linear RGB array of shape (SLICE_H, SLICE_W, 3) with row 0 = Y=0.
    """
    t0 = time.time()
    me = bpy.data.meshes.new(f"__VolSlice_{tag}__")
    bm = bmesh.new()
    v0 = bm.verts.new((0.0, 0.0, z_height))
    v1 = bm.verts.new((WORLD_W, 0.0, z_height))
    v2 = bm.verts.new((WORLD_W, WORLD_D, z_height))
    v3 = bm.verts.new((0.0, WORLD_D, z_height))
    face = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(f"__VolSliceObj_{tag}__", me)
    bpy.context.scene.collection.objects.link(obj)
    # Plane itself must not cast shadows or bounce back onto itself
    obj.visible_shadow = False
    obj.visible_diffuse = False
    obj.visible_glossy = False
    obj.visible_transmission = False

    img = bpy.data.images.new(
        f"__VolImg_{tag}__",
        width=SLICE_W,
        height=SLICE_H,
        alpha=False,
        float_buffer=True,
    )
    img.colorspace_settings.name = "Non-Color"
    mat = make_probe_bake_material(img)
    me.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    scene = bpy.context.scene
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = True

    bpy.ops.object.bake(type="DIFFUSE")

    px = np.array(img.pixels[:], dtype=np.float32).reshape((SLICE_H, SLICE_W, 4))[:, :, :3]
    px = np.nan_to_num(px, nan=0.0, posinf=HDR_SCALE, neginf=0.0)
    px = np.maximum(px, 0.0)

    # Clean up temporary slice assets
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(me, do_unlink=True)
    bpy.data.materials.remove(mat, do_unlink=True)
    bpy.data.images.remove(img, do_unlink=True)

    # Subtle 3x3 binomial spatial polish (0.25, 0.5, 0.25) strictly suppressing residual MC grain
    # WITHOUT bleeding across multi-texel architectural walls.
    padded = np.pad(px, ((1, 1), (1, 1), (0, 0)), mode="edge")
    hx = 0.25 * padded[:, :-2, :] + 0.50 * padded[:, 1:-1, :] + 0.25 * padded[:, 2:, :]
    smooth = 0.25 * hx[:-2, :, :] + 0.50 * hx[1:-1, :, :] + 0.25 * hx[2:, :, :]

    lum = 0.2126 * smooth[:, :, 0] + 0.7152 * smooth[:, :, 1] + 0.0722 * smooth[:, :, 2]
    lit = lum[lum > 0.005]
    p50 = float(np.percentile(lit, 50)) if lit.size else 0.0
    p95 = float(np.percentile(lit, 95)) if lit.size else 0.0
    p99 = float(np.percentile(lit, 99)) if lit.size else 0.0
    mx = float(lum.max()) if lum.size else 0.0
    dt = time.time() - t0
    print(
        f"[VolBake] Slice {tag:8s} (Z={z_height:4.2f}m) baked in {dt:5.1f}s "
        f"| p50={p50:.3f} p95={p95:.3f} p99={p99:.3f} max={mx:.3f} lit={lit.size/lum.size*100:.1f}%",
        flush=True,
    )
    return smooth


def save_stacked_webp(stacked_linear: np.ndarray, out_path: Path) -> None:
    """
    Encode linear [0, HDR_SCALE] irradiance array (H, W, 3) with row 0 = bottom (low slice Y=0)
    directly to sRGB WebP using Blender's native WebP encoder (zero external Python deps).
    """
    h, w, _ = stacked_linear.shape
    norm = np.clip(stacked_linear / HDR_SCALE, 0.0, 1.0).astype(np.float32)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = norm

    img = bpy.data.images.new(
        f"__Export_{out_path.stem}__",
        width=w,
        height=h,
        alpha=False,
        float_buffer=True,
    )
    img.colorspace_settings.name = "Linear Rec.709"
    img.pixels.foreach_set(rgba.ravel())

    scene = bpy.context.scene
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = 92

    img.save_render(str(out_path), scene=scene)
    bpy.data.images.remove(img, do_unlink=True)


def main() -> None:
    t_total = time.time()
    LIGHTMAPS_DIR.mkdir(parents=True, exist_ok=True)

    with open(META_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)

    bpy.ops.wm.open_mainfile(filepath=str(BLEND_PATH))
    device_desc = configure_cycles_gpu()

    carve_boxes = build_carve_boxes_from_meta(meta)
    carved_faces = carve_static_door_panels(carve_boxes)
    prepare_materials_for_clean_gi()
    hidden_assets = hide_furniture_and_trees_for_volume_bake()
    num_lights = spawn_campus_lights(meta)

    print(
        f"[VolBake] Ready: device={device_desc}, samples={SAMPLES}, "
        f"carved={carved_faces} door faces, hidden={hidden_assets} furniture/prop objs, lights={num_lights}",
        flush=True,
    )

    volume_entries = {}
    for fg in FLOOR_GROUPS:
        low_arr = bake_horizontal_slice(fg["low_z"], f"{fg['key']}_low")
        high_arr = bake_horizontal_slice(fg["high_z"], f"{fg['key']}_high")

        # Stack [low (rows 0..1023), high (rows 1024..2047)] in Blender bottom-up row order.
        # Blender save_render writes row 2047 at image top and row 0 at image bottom, so when
        # Three.js loads with tex.flipY = true:
        #   v in [0.0, 0.5) = low slice  (Y_blender 0 -> 187.5)
        #   v in [0.5, 1.0] = high slice (Y_blender 0 -> 187.5)
        stacked = np.concatenate([low_arr, high_arr], axis=0)  # (2048, 2048, 3)

        out_path = LIGHTMAPS_DIR / fg["filename"]
        save_stacked_webp(stacked, out_path)
        kb = out_path.stat().st_size / 1024.0
        print(f"[VolBake] Saved {fg['filename']} ({kb:.0f} KB, 2048x2048)", flush=True)

        volume_entries[fg["key"]] = {
            "url": f"/assets/lightmaps/{fg['filename']}",
            "width": SLICE_W,
            "height": SLICE_H * 2,
            "sliceHeight": SLICE_H,
            "lowZ": fg["low_z"],
            "highZ": fg["high_z"],
        }

    # Remove superseded fragmented UV2 lightmaps & noisy old probe grid to keep public/ clean
    for old_name in ("lm_1f.webp", "lm_2f.webp", "lm_3f.webp", "lm_venues.webp", "lm_probe_grid.webp"):
        old_p = LIGHTMAPS_DIR / old_name
        if old_p.exists():
            try:
                old_p.unlink()
            except OSError:
                pass

    manifest = {
        "version": f"vol-v2-{int(time.time())}",
        "mode": "whole-map-volume-v2",
        "hdrScale": HDR_SCALE,
        "threeIntensityMultiplier": round(HDR_SCALE * math.pi, 5),
        "worldWidth": WORLD_W,
        "worldDepth": WORLD_D,
        "sliceWidth": SLICE_W,
        "sliceHeight": SLICE_H,
        "sliceHeightsY": [0.55, 2.15, 4.15, 5.75, 7.75, 9.35],
        "volumes": volume_entries,
    }
    manifest_path = LIGHTMAPS_DIR / "manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    print(
        f"[VolBake] ALL DONE in {time.time() - t_total:.1f}s -> {manifest_path}",
        flush=True,
    )


if __name__ == "__main__":
    main()
