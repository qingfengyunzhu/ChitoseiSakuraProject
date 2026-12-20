"""Main Blender 5.3 pipeline for generating all 44 千岁樱女高 characters + Universal Action & Expression Library."""

import argparse
import json
import sys
from pathlib import Path
import bpy

# Ensure workspace parent directory is importable when run directly by Blender
WORKSPACE_ROOT = Path(__file__).resolve().parent.parent
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from blender_characters import config
from blender_characters import materials
from blender_characters.character_specs import CHARACTER_SPECS, SPEC_BY_ID
from blender_characters.build_character import BuiltCharacter, build_character, ensure_collection
from blender_characters import actions_module
from blender_characters import render_showcase


def _clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def run_pipeline(
    char_ids: list[str] | None = None,
    do_render: bool = True,
    save_blend: bool = True,
    export_glb: bool = False,
    include_showcases: bool = True,
) -> dict:
    """Build the character roster, universal action & expression library, showcases, and outputs."""
    _clear_scene()
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    config.RENDERS_DIR.mkdir(parents=True, exist_ok=True)

    mats = materials.get_common_materials()
    studio_col = ensure_collection("09_Studio_Lights_Cameras")
    render_showcase.setup_studio_lighting_and_render(studio_col)

    selected_specs = [SPEC_BY_ID[cid] for cid in char_ids] if char_ids else list(CHARACTER_SPECS)

    # Group layout rows (Class 1-A, Class 1-B, Class 2-A, Teachers + Dustie)
    group_rows = {
        "1A": ("01_Students_1A", 0.0),
        "1B": ("02_Students_1B", 3.2),
        "2A": ("03_Students_2A", 6.4),
        "Teacher": ("04_Teachers_And_Mascot", 9.6),
        "Mascot": ("04_Teachers_And_Mascot", 9.6),
    }

    by_row: dict[str, list] = {}
    for sp in selected_specs:
        row_key = "Teachers_Mascot" if sp.group in ("Teacher", "Mascot") else sp.group
        by_row.setdefault(row_key, []).append(sp)

    built_all: list[BuiltCharacter] = []
    built_by_group: dict[str, list[BuiltCharacter]] = {}
    first_humanoid: BuiltCharacter | None = None

    spacing_x = 0.92
    for row_key, specs_in_row in by_row.items():
        sample_g = specs_in_row[0].group
        col_name, row_y = group_rows[sample_g]
        group_col = ensure_collection(col_name)
        x0 = -spacing_x * (len(specs_in_row) - 1) * 0.5
        built_by_group[row_key] = []

        for idx, spec in enumerate(specs_in_row):
            loc = (x0 + idx * spacing_x, row_y, 0.0)
            bc = build_character(spec, mats=mats, parent_collection=group_col, location=loc)
            built_all.append(bc)
            built_by_group[row_key].append(bc)
            if first_humanoid is None and bc.face_obj is not None:
                first_humanoid = bc

    # Build the Universal Action Library (8 actions) & Expression Library (7 expression actions)
    act_lib: dict = {}
    expr_lib: dict = {}
    if first_humanoid is not None:
        act_lib = actions_module.build_universal_action_library(first_humanoid.root_obj)
        expr_lib = actions_module.build_universal_expression_library(first_humanoid.face_obj)

        # Assign Idle pose + character's signature default expression across the roster!
        for bc in built_all:
            if bc.face_obj is None:
                continue
            actions_module.apply_action(bc.root_obj, "Act_Idle", frame=1)
            actions_module.apply_expression(bc.face_obj, bc.spec.default_expr, use_action=False)

    # Build dedicated Action & Expression showcase stages & render verification sheets
    if include_showcases and first_humanoid is not None:
        render_showcase.build_and_render_action_expression_stages(mats, studio_col, do_render=do_render)
        if do_render:
            render_showcase.render_roster_sheets(built_by_group, studio_col)
    elif do_render:
        render_showcase.render_roster_sheets(built_by_group, studio_col)

    # Save master roster .blend (packed with all characters, textures + universal action/expression asset library)
    if save_blend:
        try:
            bpy.ops.file.pack_all()
        except Exception:
            pass
        bpy.ops.wm.save_as_mainfile(filepath=str(config.ROSTER_BLEND_PATH))

    # Optional game-ready glTF/GLB export for each built character
    exported_glbs: list[str] = []
    if export_glb:
        config.GLB_DIR.mkdir(parents=True, exist_ok=True)
        for bc in built_all:
            bpy.ops.object.select_all(action="DESELECT")
            objs = [bc.root_obj] + [o for o in bc.all_meshes if o is not None and o != bc.root_obj]
            orig_loc = bc.root_obj.location.copy()
            bc.root_obj.location = (0.0, 0.0, 0.0)
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = bc.root_obj
            out_glb = config.GLB_DIR / f"{bc.spec.char_id}.glb"
            bpy.ops.export_scene.gltf(
                filepath=str(out_glb),
                export_format="GLB",
                use_selection=True,
                export_animations=True,
                export_morph=True,
                export_skins=True,
            )
            bc.root_obj.location = orig_loc
            exported_glbs.append(str(out_glb))

    # Write structured audit report
    audit = {
        "total_characters_built": len(built_all),
        "universal_actions": sorted(act_lib.keys()),
        "universal_expressions": sorted(expr_lib.keys()),
        "blend_file": str(config.ROSTER_BLEND_PATH) if save_blend else None,
        "action_library_blend": str(config.LIBRARY_BLEND_PATH) if (save_blend and char_ids is None) else None,
        "exported_glbs": len(exported_glbs),
        "characters": [
            {
                "char_id": bc.spec.char_id,
                "name_cn": bc.spec.name_cn,
                "alias": bc.spec.alias,
                "group": bc.spec.group,
                "height_cm": bc.spec.height_cm,
                "has_illustration": bc.spec.has_illustration,
                "accessories": bc.spec.accessories,
                "tris_total": sum(
                    len(o.data.polygons)
                    for o in bc.all_meshes
                    if o is not None and o.type == "MESH"
                ),
            }
            for bc in built_all
        ],
    }
    config.AUDIT_JSON_PATH.write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")

    # Save a lightweight standalone Action & Expression Library .blend for clean Link/Append into campus scenes!
    if save_blend and char_ids is None:
        _clear_scene()
        lib_mats = materials.get_common_materials()
        lib_col = ensure_collection("Universal_Rig_Reference")
        ref_bc = build_character(SPEC_BY_ID["01_kobayashi_misono"], mats=lib_mats, parent_collection=lib_col, location=(0, 0, 0))
        actions_module.build_universal_action_library(ref_bc.root_obj)
        actions_module.build_universal_expression_library(ref_bc.face_obj)
        actions_module.apply_action(ref_bc.root_obj, "Act_Idle", frame=1)
        actions_module.apply_expression(ref_bc.face_obj, "Neutral", use_action=False)
        try:
            bpy.ops.file.pack_all()
        except Exception:
            pass
        bpy.ops.wm.save_as_mainfile(filepath=str(config.LIBRARY_BLEND_PATH))

    print(f"[DONE] Built {len(built_all)} characters, {len(act_lib)} universal actions, {len(expr_lib)} universal expressions.")
    return audit


def _parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Build 千岁樱女高 Blender 5.3 character roster and animation library.")
    p.add_argument("--characters", nargs="*", default=None, help="Optional subset of char_ids to build.")
    p.add_argument("--skip-render", action="store_true", help="Skip EEVEE showcase renders.")
    p.add_argument("--skip-showcases", action="store_true", help="Skip extra action/expression showcase clones.")
    p.add_argument("--export-glb", action="store_true", help="Also export game-ready .glb files per character.")
    return p.parse_args(argv)


if __name__ == "__main__":
    args = _parse_args()
    run_pipeline(
        char_ids=args.characters,
        do_render=not args.skip_render,
        save_blend=True,
        export_glb=args.export_glb,
        include_showcases=not args.skip_showcases,
    )
