"""One-click entry script for running/rebuilding directly inside Blender's Scripting workspace."""

import importlib
import sys
from pathlib import Path

WORKSPACE_ROOT = Path(r"D:\ComputerScience\WorkSpace\261214_school_model")
MODELS_DIR = WORKSPACE_ROOT / "模型制作"
for _p in (str(MODELS_DIR), str(WORKSPACE_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

# Reload all submodules so tweaks in config.py take effect immediately inside Blender GUI
import blender_campus.config as _cfg
import blender_campus.room_registry as _reg
import blender_campus.parse_floorplans as _parse
import blender_campus.materials as _mat
import blender_campus.mesh_utils as _mu
import blender_campus.build_architecture as _arch
import blender_campus.build_buildings as _bldg
import blender_campus.build_site as _site
import blender_campus.build_furniture as _furn
import blender_campus.lighting_and_render as _lr
import blender_campus.main as _main

for _mod in (_cfg, _reg, _parse, _mat, _mu, _arch, _bldg, _site, _furn, _lr, _main):
    importlib.reload(_mod)

# Run inside GUI without headless rendering (set do_render=True to also refresh PNGs)
_main.run_pipeline(do_render=False, skip_furniture=False, save_blend=True)
