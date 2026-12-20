"""One-click entry script for rebuilding or previewing characters directly inside Blender's Scripting workspace."""

import importlib
import sys
from pathlib import Path

WORKSPACE_ROOT = Path(r"D:\ComputerScience\WorkSpace\261214_school_model")
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

import blender_characters.config as _cfg
import blender_characters.character_specs as _specs
import blender_characters.proportions as _prop
import blender_characters.materials as _mat
import blender_characters.mesh_body as _body
import blender_characters.mesh_face as _face
import blender_characters.mesh_hair as _hair
import blender_characters.mesh_accessories as _acc
import blender_characters.rig_and_weights as _rig
import blender_characters.actions_module as _act
import blender_characters.build_character as _bc
import blender_characters.render_showcase as _ren
import blender_characters.main as _main

for _m in (_cfg, _specs, _prop, _mat, _body, _face, _hair, _acc, _rig, _act, _bc, _ren, _main):
    importlib.reload(_m)

_main.run_pipeline(do_render=False, save_blend=True, include_showcases=True)
