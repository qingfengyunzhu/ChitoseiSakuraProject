"""Character assembly orchestrator: builds a complete VRoid-based rigged & expression-ready character."""

from dataclasses import dataclass, field
import bpy
from mathutils import Vector

from .character_specs import CharacterSpec
from .proportions import BodyLandmarks, compute_landmarks
from . import materials
from . import mesh_body
from . import vroid_builder


@dataclass
class BuiltCharacter:
    spec: CharacterSpec
    collection: bpy.types.Collection
    root_obj: bpy.types.Object              # VRoid VRM Armature for humanoids; mesh object for Dustie
    body_obj: bpy.types.Object
    face_obj: bpy.types.Object | None
    hair_obj: bpy.types.Object | None
    acc_obj: bpy.types.Object | None
    landmarks: BodyLandmarks | None
    all_meshes: list[bpy.types.Object] = field(default_factory=list)


def ensure_collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        if parent is None:
            bpy.context.scene.collection.children.link(col)
        else:
            parent.children.link(col)
    return col


def build_character(
    spec: CharacterSpec,
    mats: dict[str, bpy.types.Material] | None = None,
    parent_collection: bpy.types.Collection | None = None,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    name_suffix: str = "",
) -> BuiltCharacter:
    """Build one complete character using decoded VRoid Studio assets (or Dustie robot)."""
    col_name = f"Char_{spec.char_id}{name_suffix}"
    col = ensure_collection(col_name, parent=parent_collection)

    # Special case: Dustie·Kelovasah campus cleaning robot
    if spec.outfit == "robot_dustie":
        if mats is None:
            mats = materials.get_common_materials()
        robot_obj = mesh_body.build_dustie_robot(spec, mats)
        if name_suffix:
            robot_obj.name = f"{robot_obj.name}{name_suffix}"
        robot_obj.location = Vector(location)
        robot_obj["name_cn"] = spec.name_cn
        robot_obj["alias"] = spec.alias
        robot_obj["group"] = spec.group
        col.objects.link(robot_obj)
        return BuiltCharacter(
            spec=spec,
            collection=col,
            root_obj=robot_obj,
            body_obj=robot_obj,
            face_obj=None,
            hair_obj=None,
            acc_obj=None,
            landmarks=None,
            all_meshes=[robot_obj],
        )

    lm = compute_landmarks(spec)
    res = vroid_builder.build_vroid_character(
        spec,
        root_collection=parent_collection,
        location=location,
        name_suffix=name_suffix,
        existing_collection=col,
    )
    meshes = res["meshes"]
    body_obj = next((o for o in meshes if o.name.endswith("_Body")), meshes[0])
    hair_obj = next((o for o in meshes if o.name.endswith("_Hair")), None)
    acc_obj = next((o for o in meshes if "_Glasses" in o.name or "_PaperBag" in o.name or "_CatEars" in o.name), None)

    return BuiltCharacter(
        spec=spec,
        collection=col,
        root_obj=res["armature"],
        body_obj=body_obj,
        face_obj=res["face"],
        hair_obj=hair_obj,
        acc_obj=acc_obj,
        landmarks=lm,
        all_meshes=meshes,
    )
