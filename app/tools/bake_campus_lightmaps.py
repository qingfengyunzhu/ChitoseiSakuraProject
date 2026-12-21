"""
Offline Bidirectional Whole-Map 3D Light-Volume Baker for Chitosei Sakura Campus
(Blender 5.3 + Cycles OptiX/CUDA + GPU OpenImageDenoise).

Bakes all 600 campus night lamps (room, corridor, gymnasium, outdoor floodlights)
into 3 seamless 2048x2048 WebP irradiance volumes (6 vertical slices across 1F–3F,
~15.4cm x 18.3cm horizontal resolution over the 315.0m x 187.5m campus):

  - lm_vol_1f.webp (2048x2048): low slice (1F desk/floor height) + high slice (1F upper/ceiling bounce)
  - lm_vol_2f.webp (2048x2048): low slice (2F desk/floor height) + high slice (2F upper/ceiling bounce)
  - lm_vol_3f.webp (2048x2048): low slice (3F desk/floor height) + high slice (3F upper/ceiling bounce)

Key improvements over naive single-side baking:
1. Bidirectional (+Z upward + -Z downward) hemispherical probe baking per slice:
   - Low slices capture crisp downward lamp light + indirect bounce at floor/desk/avatar height.
   - High slices blend upward light with downward-facing floor-bounce light just below the slab,
     eliminating harsh 1/r^2 bulb hotspots while accurately lighting ceilings and stair undersides.
2. Physically neutral clear architectural glass (85% clear transmittance, NO yellow dye) so indoor
   warm light spills naturally through window openings without tinting glass yellow.
3. Exact world bounds & floor elevations read directly from campus_meta.json.
"""

from __future__ import annotations

import json
import math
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

# Each slice is 2048 x 1024; paired vertically into 2048 x 2048 POT WebP atlases
SLICE_W = 2048
SLICE_H = 1024

# Linear irradiance range [0, HDR_SCALE] normalized to [0, 1] and encoded as sRGB WebP.
# At runtime WebGL2 hardware-decodes sRGB -> linear and multiplies by HDR_SCALE * PI.
HDR_SCALE = 2.0

SAMPLES_UP = 80
SAMPLES_DOWN = 48
ADAPTIVE_THRESHOLD = 0.018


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
                    d.use = d.type == backend
                chosen_backend = backend
                chosen_dev = gpus[0].name
                break
        except Exception:
            continue

    scene.cycles.device = "GPU" if chosen_backend != "CPU" else "CPU"
    scene.cycles.samples = SAMPLES_UP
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
    scene.cycles.transparent_max_bounces = 6
    scene.cycles.volume_bounces = 0
    scene.cycles.sample_clamp_direct = 2.4
    scene.cycles.sample_clamp_indirect = 1.5
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False

    # Pure black world so only artificial campus lamps contribute to the night light volume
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
    """World-space Blender AABBs for all openable doors so room/corridor light passes through frames."""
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
        "Site_Playground_SportsField",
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
            if m
            and (
                "door_wood" in m.name
                or "door_glass" in m.name
                or "door_frame" in m.name
                or "glass_window" in m.name
            )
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
    Configure physically calibrated diffuse bounce albedos for smooth Cycles GI.
    Crucially, architectural glass is set to optically neutral 85% clear transmittance
    (no artificial yellow dye) so warm indoor lighting transmits naturally onto window sills
    and exterior walkways without tinting or clouding glass.
    """
    for mat in bpy.data.materials:
        name = mat.name.lower()
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")

        if "glass_window" in name or "door_glass" in name:
            trans = nt.nodes.new("ShaderNodeBsdfTransparent")
            trans.inputs["Color"].default_value = (0.96, 0.98, 1.0, 1.0)
            dark = nt.nodes.new("ShaderNodeBsdfDiffuse")
            dark.inputs["Color"].default_value = (0.03, 0.04, 0.05, 1.0)
            mix = nt.nodes.new("ShaderNodeMixShader")
            mix.inputs["Fac"].default_value = 0.85
            nt.links.new(dark.outputs["BSDF"], mix.inputs[1])
            nt.links.new(trans.outputs["BSDF"], mix.inputs[2])
            nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
        else:
            diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
            if "floor_wood" in name or "door_wood" in name or "stair" in name:
                col = (0.46, 0.34, 0.24, 1.0)
            elif "int_wall" in name or "ceiling" in name:
                col = (0.76, 0.74, 0.70, 1.0)
            elif "terrazzo" in name or "concrete" in name or "paver" in name:
                col = (0.50, 0.48, 0.46, 1.0)
            elif "brick" in name:
                col = (0.44, 0.26, 0.20, 1.0)
            elif "grass" in name or "turf" in name:
                col = (0.18, 0.28, 0.14, 1.0)
            elif "asphalt" in name or "road" in name:
                col = (0.15, 0.16, 0.18, 1.0)
            else:
                col = (0.48, 0.46, 0.44, 1.0)
            diff.inputs["Color"].default_value = col
            nt.links.new(diff.outputs["BSDF"], out.inputs["Surface"])


def hide_furniture_and_trees_for_volume_bake() -> int:
    """Keep clean architectural shells (walls, slabs, ceilings, roofs, stairs); hide repeated props/lamps/trees."""
    hidden = 0
    hidden_collections = {
        "Furniture_1F",
        "Furniture_2F",
        "Furniture_3F",
        "Site_Outdoor_Props",
        "Site_Trees",
    }
    hidden_prefixes = ("Decor_", "WallProp_", "Curtain_", "Sign_", "Lamp_")
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        n = obj.name
        me_n = obj.data.name if obj.data else ""
        in_hidden_col = any(c.name in hidden_collections for c in obj.users_collection)
        is_arch = (
            n.startswith("MainBuilding_")
            or n.startswith("Standalone_")
            or n.startswith("Site_")
        )
        is_prop = (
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
        obj.hide_render = is_prop
        obj.hide_viewport = is_prop
        if is_prop:
            hidden += 1
    return hidden


def spawn_campus_lights(meta: dict) -> int:
    """Replace any daytime blend lights with the 600 calibrated night campus lamps from campus_meta.json."""
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)
    for ldata in list(bpy.data.lights):
        if ldata.users == 0:
            bpy.data.lights.remove(ldata)

    light_col = bpy.data.collections.new("BakedNightLights")
    bpy.context.scene.collection.children.link(light_col)

    count = 0
    for idx, lamp in enumerate(meta.get("lamps", [])):
        px, py_three, pz_three = lamp["pos"]
        bx = float(px)
        by = float(-pz_three)
        bz = float(py_three)
        kind = lamp.get("kind", "room")

        ldata = bpy.data.lights.new(name=f"CampLight_{idx:03d}_{kind}", type="POINT")
        if kind == "room":
            ldata.energy = 145.0
            ldata.color = (1.0, 0.88, 0.69)
            ldata.shadow_soft_size = 0.65
        elif kind == "corridor":
            ldata.energy = 102.0
            ldata.color = (1.0, 0.85, 0.64)
            ldata.shadow_soft_size = 0.60
        elif kind == "gym":
            ldata.energy = 1280.0
            ldata.color = (1.0, 0.94, 0.85)
            ldata.shadow_soft_size = 1.80
        elif kind == "outdoor_flood":
            ldata.energy = 3000.0
            ldata.color = (0.94, 0.96, 1.0)
            ldata.shadow_soft_size = 5.50
        else:
            ldata.energy = 115.0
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


def bake_oriented_plane(
    world_w: float,
    world_d: float,
    z_height: float,
    face_up: bool,
    samples: int,
    tag: str,
) -> np.ndarray:
    """
    Bake one 2048 x 1024 whole-campus irradiance plane at `z_height` facing +Z (face_up=True)
    or -Z (face_up=False). Returns float32 linear RGB array (SLICE_H, SLICE_W, 3) with row 0 = Y=0.
    """
    t0 = time.time()
    me = bpy.data.meshes.new(f"__VolSlice_{tag}__")
    bm = bmesh.new()
    v0 = bm.verts.new((0.0, 0.0, z_height))
    v1 = bm.verts.new((world_w, 0.0, z_height))
    v2 = bm.verts.new((world_w, world_d, z_height))
    v3 = bm.verts.new((0.0, world_d, z_height))
    if face_up:
        face = bm.faces.new((v0, v1, v2, v3))
        uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    else:
        # Reverse winding so geometric normal points strictly -Z (captures upward floor/wall bounce)
        face = bm.faces.new((v0, v3, v2, v1))
        uvs = [(0.0, 0.0), (0.0, 1.0), (1.0, 1.0), (1.0, 0.0)]
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(f"__VolSliceObj_{tag}__", me)
    bpy.context.scene.collection.objects.link(obj)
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
    img.colorspace_settings.name = "Linear Rec.709"
    mat = make_probe_bake_material(img)
    obj.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = True
    bpy.ops.object.bake(type="DIFFUSE")

    buf = np.empty(SLICE_W * SLICE_H * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    rgb = buf.reshape((SLICE_H, SLICE_W, 4))[:, :, :3].copy()
    np.nan_to_num(rgb, copy=False, nan=0.0, posinf=HDR_SCALE, neginf=0.0)
    np.clip(rgb, 0.0, HDR_SCALE * 1.5, out=rgb)

    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(me, do_unlink=True)
    bpy.data.materials.remove(mat, do_unlink=True)
    bpy.data.images.remove(img, do_unlink=True)

    lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
    lit = lum[lum > 0.005]
    p50 = float(np.percentile(lit, 50)) if lit.size else 0.0
    p95 = float(np.percentile(lit, 95)) if lit.size else 0.0
    mx = float(lum.max()) if lum.size else 0.0
    print(
        f"[VolBake] {tag:14s} Z={z_height:4.2f}m ({'+Z' if face_up else '-Z'}) "
        f"in {time.time() - t0:5.1f}s | p50={p50:.3f} p95={p95:.3f} max={mx:.3f} "
        f"lit={lit.size / lum.size * 100:.1f}%",
        flush=True,
    )
    return rgb


def light_box_blur(rgb: np.ndarray) -> np.ndarray:
    """Gentle 3x3 binomial filter (1-2-1) to eliminate residual Cycles sub-pixel noise without blurring walls."""
    p = np.pad(rgb, ((1, 1), (1, 1), (0, 0)), mode="edge")
    h = 0.25 * p[:, :-2, :] + 0.50 * p[:, 1:-1, :] + 0.25 * p[:, 2:, :]
    return 0.25 * h[:-2, :, :] + 0.50 * h[1:-1, :, :] + 0.25 * h[2:, :, :]


def save_stacked_webp(stacked_linear: np.ndarray, out_path: Path) -> None:
    """
    Encode linear [0, HDR_SCALE] irradiance array (2048, 2048, 3) with row 0 = bottom (low slice Y=0)
    to sRGB WebP via Blender's built-in WebP encoder.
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

    world_w = float(meta.get("grid_w", 210)) * float(meta.get("cell_m", 1.5))
    world_d = float(meta.get("grid_h", 125)) * float(meta.get("cell_m", 1.5))
    floor_h = float(meta.get("floor_height", 3.6))
    f1_y = float(meta.get("floors", {}).get("1", {}).get("floor_y", meta.get("floor1_y", 0.3)))
    f2_y = float(meta.get("floors", {}).get("2", {}).get("floor_y", f1_y + floor_h))
    f3_y = float(meta.get("floors", {}).get("3", {}).get("floor_y", f1_y + floor_h * 2.0))

    floor_groups = [
        {"key": "1f", "filename": "lm_vol_1f.webp", "base_y": f1_y},
        {"key": "2f", "filename": "lm_vol_2f.webp", "base_y": f2_y},
        {"key": "3f", "filename": "lm_vol_3f.webp", "base_y": f3_y},
    ]

    bpy.ops.wm.open_mainfile(filepath=str(BLEND_PATH))
    device_desc = configure_cycles_gpu()

    carve_boxes = build_carve_boxes_from_meta(meta)
    carved_faces = carve_static_door_panels(carve_boxes)
    prepare_materials_for_clean_gi()
    hidden_assets = hide_furniture_and_trees_for_volume_bake()
    num_lights = spawn_campus_lights(meta)

    print(
        f"[VolBake] Ready: device={device_desc}, bounds={world_w:.1f}x{world_d:.1f}m, "
        f"carved={carved_faces} door faces, hidden={hidden_assets} props, lights={num_lights}",
        flush=True,
    )

    volume_entries = {}
    slice_heights: list[float] = []

    for fg in floor_groups:
        base_y = fg["base_y"]
        key = fg["key"]

        # Low slice: floor/desk/avatar height (0.55m above slab)
        # Primarily downward ceiling-lamp light (+Z) blended with gentle upward floor bounce (-Z)
        low_z = round(base_y + 0.55, 2)
        low_up = bake_oriented_plane(world_w, world_d, low_z, True, SAMPLES_UP, f"{key}_low_up")
        low_dn = bake_oriented_plane(world_w, world_d, low_z, False, SAMPLES_DOWN, f"{key}_low_dn")
        low_arr = light_box_blur(0.86 * low_up + 0.14 * low_dn)

        # High slice: upper-wall & ceiling bounce
        # Combines upward light at +1.95m (clean of bulb singularities, catches gym/flood lamps)
        # with downward-facing floor/wall bounce at +2.45m (accurate ceiling & stair-underside bounce)
        high_z_up = round(base_y + 1.95, 2)
        high_z_dn = round(base_y + 2.45, 2)
        high_z_mid = round(base_y + 2.20, 2)
        high_up = bake_oriented_plane(world_w, world_d, high_z_up, True, SAMPLES_UP, f"{key}_hi_up")
        high_dn = bake_oriented_plane(world_w, world_d, high_z_dn, False, SAMPLES_DOWN, f"{key}_hi_dn")
        # Boost downward-facing bounce slightly (1.25x) so ceilings & stair undersides read warmly and naturally
        high_arr = light_box_blur(0.48 * high_up + 0.52 * np.minimum(high_dn * 1.25, HDR_SCALE))

        stacked = np.concatenate([low_arr, high_arr], axis=0)  # (2048, 2048, 3)
        out_path = LIGHTMAPS_DIR / fg["filename"]
        save_stacked_webp(stacked, out_path)
        kb = out_path.stat().st_size / 1024.0
        print(f"[VolBake] Saved {fg['filename']} ({kb:.0f} KB, 2048x2048)", flush=True)

        slice_heights.extend([low_z, high_z_mid])
        volume_entries[key] = {
            "url": f"/assets/lightmaps/{fg['filename']}",
            "width": SLICE_W,
            "height": SLICE_H * 2,
            "sliceHeight": SLICE_H,
            "lowZ": low_z,
            "highZ": high_z_mid,
        }

    manifest = {
        "version": f"vol-hemi-v1-{int(time.time())}",
        "mode": "whole-map-hemispherical-volume-v1",
        "hdrScale": HDR_SCALE,
        "threeIntensityMultiplier": round(HDR_SCALE * math.pi, 5),
        "worldWidth": world_w,
        "worldDepth": world_d,
        "sliceWidth": SLICE_W,
        "sliceHeight": SLICE_H,
        "floorBaseY": [f1_y, f2_y, f3_y],
        "floorHeight": floor_h,
        "sliceHeightsY": slice_heights,
        "volumes": volume_entries,
    }
    manifest_path = LIGHTMAPS_DIR / "manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    print(f"[VolBake] ALL DONE in {time.time() - t_total:.1f}s -> {manifest_path}", flush=True)


if __name__ == "__main__":
    main()
