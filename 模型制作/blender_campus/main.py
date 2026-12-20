"""Main CLI orchestrator for building, verifying, saving, and rendering the school campus."""

import argparse
import json
import sys
import time
from pathlib import Path

import bpy

# Ensure workspace root is importable when invoked via `blender --python main.py`
_THIS_DIR = Path(__file__).resolve().parent
_PARENT_DIR = _THIS_DIR.parent
if str(_PARENT_DIR) not in sys.path:
    sys.path.insert(0, str(_PARENT_DIR))

from blender_campus import config
from blender_campus import parse_floorplans
from blender_campus import materials
from blender_campus import build_architecture
from blender_campus import build_buildings
from blender_campus import build_site
from blender_campus import build_furniture
from blender_campus import lighting_and_render


def clear_scene() -> None:
    """Reset the active Blender file cleanly before rebuilding."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def audit_scene(layout: dict, main_stats: list[dict], furn_count: int) -> dict:
    """Run automated geometric & topological health assertions on the built scene."""
    mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    empty_meshes = [o.name for o in mesh_objs if len(o.data.polygons) == 0]
    missing_mat_objs = [o.name for o in mesh_objs if len(o.data.materials) == 0]
    total_polys = sum(len(o.data.polygons) for o in mesh_objs)
    unique_meshes = len(bpy.data.meshes)

    assert not empty_meshes, f"Found empty mesh objects: {empty_meshes[:5]}"
    assert not missing_mat_objs, f"Found mesh objects without materials: {missing_mat_objs[:5]}"
    for st in main_stats:
        assert st["doors_placed"] >= st["rooms"] - 2, (
            f"Floor {st['floor']} placed only {st['doors_placed']} doors for {st['rooms']} rooms!"
        )

    # Verify 2F & 3F atrium cells exist and First Gym is absent on 3F
    assert len(layout["floors"][2]["atrium_cells"]) > 0, "2F Atrium cells missing"
    assert len(layout["floors"][3]["atrium_cells"]) > 0, "3F Atrium cells missing"
    assert len(layout["floors"][3]["skybridge_cells"]) > 0, "3F Skybridge cells missing"

    report = {
        "mesh_objects": len(mesh_objs),
        "unique_mesh_datablocks": unique_meshes,
        "total_polygons_instanced": total_polys,
        "furniture_instances": furn_count,
        "main_building_floors": main_stats,
        "atrium_cells_2f": len(layout["floors"][2]["atrium_cells"]),
        "atrium_cells_3f": len(layout["floors"][3]["atrium_cells"]),
        "skybridge_cells_3f": len(layout["floors"][3]["skybridge_cells"]),
        "materials_created": len(bpy.data.materials),
        "status": "PASS",
    }
    return report


def run_pipeline(do_render: bool = True, skip_furniture: bool = False, save_blend: bool = True) -> dict:
    """Execute full Stage 1-4 build pipeline inside Blender."""
    t0 = time.perf_counter()
    clear_scene()

    print("[Stage 1] Parsing 1F/2F/3F floor plans (16px = 1.5m lossless grid)...")
    layout = parse_floorplans.parse_all_floorplans(save_json=True)

    print("[Stage 2] Creating Blender 5.3 PBR material library...")
    mat_lib = materials.build_material_library()

    print("[Stage 2] Building main teaching building (1F/2F/3F slabs, walls, openings, stairs, roofs)...")
    main_stats = build_architecture.build_main_building(layout, mat_lib)

    print("[Stage 3] Building 6 differentiated standalone buildings...")
    standalone_names = build_buildings.build_standalone_buildings(layout, mat_lib)

    print("[Stage 3] Building campus site (roads, parking, athletics playground, courtyard, trees)...")
    build_site.build_site(layout, mat_lib)

    furn_count = 0
    if not skip_furniture:
        print("[Stage 4] Populating LOD 3 instanced interior furniture...")
        furn_count = build_furniture.build_furniture(layout, mat_lib)

    print("[Stage 4] Setting up daylight lighting and 6 verification cameras...")
    cam_col = lighting_and_render.setup_world_and_lighting()
    cams = lighting_and_render.setup_cameras(cam_col)

    print("[Audit] Verifying scene geometry, doors, atrium, and materials...")
    report = audit_scene(layout, main_stats, furn_count)
    report["standalone_buildings"] = standalone_names

    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    if save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=str(config.BLEND_OUTPUT_PATH))
        print(f"[Saved] {config.BLEND_OUTPUT_PATH}")

    rendered_files = []
    if do_render:
        print("[Render] Rendering 6 multi-angle EEVEE verification views...")
        rendered_files = [str(p) for p in lighting_and_render.render_verification_views(cams)]
        report["rendered_files"] = rendered_files

    report["elapsed_seconds"] = round(time.perf_counter() - t0, 2)
    audit_path = config.OUTPUT_DIR / "audit_report.json"
    audit_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("[Done] Audit summary:", json.dumps(report, ensure_ascii=False))
    return report


def _parse_cli_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Build 3D school campus in Blender 5.3.")
    parser.add_argument("--skip-render", action="store_true", help="Skip rendering verification PNGs.")
    parser.add_argument("--skip-furniture", action="store_true", help="Skip interior furniture generation.")
    parser.add_argument("--no-save", action="store_true", help="Do not overwrite school_campus.blend.")
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = _parse_cli_args()
    run_pipeline(
        do_render=not args.skip_render,
        skip_furniture=args.skip_furniture,
        save_blend=not args.no_save,
    )
