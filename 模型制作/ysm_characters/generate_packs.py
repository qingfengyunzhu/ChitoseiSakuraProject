"""Generate YSM Spec 2 packs (models, 256x256 textures, animations) for all 44 characters.

Run with system Python (has Pillow):
  python -m ysm_characters.generate_packs [--only char_id1,char_id2]
"""

from __future__ import annotations
import argparse
import os
import sys
import time

from .specs import CHARACTER_SPECS, SPEC_BY_ID
from .ysm_builder import write_ysm_pack
from .animations import build_ysm_animations_json

PACKS_ROOT = r"D:\ComputerScience\WorkSpace\261214_school_model\ysm_characters\packs"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", type=str, default="", help="Comma-separated char_ids to build")
    args = parser.parse_args()

    if args.only.strip():
        ids = [x.strip() for x in args.only.split(",") if x.strip()]
        specs = [SPEC_BY_ID[i] for i in ids]
    else:
        specs = list(CHARACTER_SPECS)

    t0 = time.time()
    os.makedirs(PACKS_ROOT, exist_ok=True)
    anims_json = build_ysm_animations_json()

    built = 0
    for spec in specs:
        out_dir = os.path.join(PACKS_ROOT, spec.char_id)
        write_ysm_pack(spec, out_dir, anims_json)
        built += 1

    dt = time.time() - t0
    print(f"Built {built} YSM Spec 2 packs in {dt:.2f}s -> {PACKS_ROOT}")
    print(f"Total animations per pack: {len(anims_json['animations'])}")


if __name__ == "__main__":
    main()
