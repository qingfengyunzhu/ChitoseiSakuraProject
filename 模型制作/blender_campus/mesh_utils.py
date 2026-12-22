"""Watertight BMesh geometry primitives and Taisho-era architectural assembly helpers."""

import math
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


def ensure_collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    """Get or create a Blender Collection linked under parent (or scene root)."""
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        target = parent if parent is not None else bpy.context.scene.collection
        target.children.link(col)
    return col


def apply_box_uvs(bm: bmesh.types.BMesh, uv_scale: float = 0.25) -> None:
    """Assign clean world-space triplanar box UVs to every face in bm."""
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_scale, co.y * uv_scale
            elif ax >= ay:
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            loop[uv_layer].uv = (u, v)


def finalize_bmesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    collection: bpy.types.Collection,
    materials: list[bpy.types.Material],
    uv_scale: float = 0.25,
) -> bpy.types.Object | None:
    """Convert BMesh into a Blender mesh object with UVs, normals, and material slots."""
    if len(bm.verts) == 0 or len(bm.faces) == 0:
        bm.free()
        return None
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    apply_box_uvs(bm, uv_scale=uv_scale)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for mat in materials:
        mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def add_box(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    z0: float,
    x1: float,
    y1: float,
    z1: float,
    mat_idx: int = 0,
) -> None:
    """Add an axis-aligned solid box with outward-facing quads and given material index."""
    if x1 - x0 <= 1e-5 or y1 - y0 <= 1e-5 or z1 - z0 <= 1e-5:
        return
    v000 = bm.verts.new((x0, y0, z0))
    v100 = bm.verts.new((x1, y0, z0))
    v110 = bm.verts.new((x1, y1, z0))
    v010 = bm.verts.new((x0, y1, z0))
    v001 = bm.verts.new((x0, y0, z1))
    v101 = bm.verts.new((x1, y0, z1))
    v111 = bm.verts.new((x1, y1, z1))
    v011 = bm.verts.new((x0, y1, z1))

    quads = (
        (v000, v010, v110, v100),  # bottom (-Z)
        (v001, v101, v111, v011),  # top (+Z)
        (v000, v100, v101, v001),  # south (-Y)
        (v110, v010, v011, v111),  # north (+Y)
        (v010, v000, v001, v011),  # west (-X)
        (v100, v110, v111, v101),  # east (+X)
    )
    for q in quads:
        f = bm.faces.new(q)
        f.material_index = mat_idx


def add_cylinder_z(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    z0: float,
    z1: float,
    radius: float,
    segments: int = 12,
    mat_idx: int = 0,
) -> None:
    """Add a vertical Z-aligned cylinder."""
    if z1 - z0 <= 1e-5 or radius <= 1e-5:
        return
    bot = []
    top = []
    for i in range(segments):
        ang = 2.0 * math.pi * i / segments
        x = cx + radius * math.cos(ang)
        y = cy + radius * math.sin(ang)
        bot.append(bm.verts.new((x, y, z0)))
        top.append(bm.verts.new((x, y, z1)))
    for i in range(segments):
        ni = (i + 1) % segments
        f = bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
        f.material_index = mat_idx
    fb = bm.faces.new(list(reversed(bot)))
    fb.material_index = mat_idx
    ft = bm.faces.new(top)
    ft.material_index = mat_idx


def add_cylinder_oriented(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segments: int = 16,
    mat_idx: int = 0,
    cap_ends: bool = True,
) -> None:
    """Add a smooth arbitrary 3D oriented cylinder or tapered frustum from p0 to p1."""
    r_end = r0 if r1 is None else r1
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    if length <= 1e-5 or (r0 <= 1e-5 and r_end <= 1e-5):
        return
    axis.normalize()
    ref = Vector((0.0, 0.0, 1.0)) if abs(axis.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u = axis.cross(ref).normalized()
    v = axis.cross(u).normalized()

    ring0, ring1 = [], []
    for i in range(segments):
        ang = 2.0 * math.pi * i / segments
        ca, sa = math.cos(ang), math.sin(ang)
        radial = u * ca + v * sa
        ring0.append(bm.verts.new(v0 + radial * r0))
        ring1.append(bm.verts.new(v1 + radial * r_end))
    for i in range(segments):
        ni = (i + 1) % segments
        f = bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
        f.material_index = mat_idx
    if cap_ends:
        if r0 > 1e-5:
            f0 = bm.faces.new(list(reversed(ring0)))
            f0.material_index = mat_idx
        if r_end > 1e-5:
            f1 = bm.faces.new(ring1)
            f1.material_index = mat_idx


def add_pitched_hip_roof(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    mat_roof: int,
    mat_ridge: int,
    mat_eave: int,
    overhang: float = 0.85,
    overhang_w: float | None = None,
) -> None:
    """Add an authentic Japanese hipped kawara roof with overhanging timber soffit & ridge cap."""
    ow = overhang if overhang_w is None else overhang_w
    rx0, rx1 = x0 - ow, x1 + overhang
    ry0, ry1 = y0 - overhang, y1 + overhang
    dx, dy = rx1 - rx0, ry1 - ry0
    cx, cy = 0.5 * (rx0 + rx1), 0.5 * (ry0 + ry1)

    # Timber fascia & soffit eave box
    add_box(bm, rx0, ry0, z_eave - 0.16, rx1, ry1, z_eave, mat_eave)

    sw = bm.verts.new((rx0, ry0, z_eave))
    se = bm.verts.new((rx1, ry0, z_eave))
    ne = bm.verts.new((rx1, ry1, z_eave))
    nw = bm.verts.new((rx0, ry1, z_eave))

    if dx >= dy:
        inset = min(dy * 0.48, dx * 0.36)
        r0 = bm.verts.new((rx0 + inset, cy, z_ridge))
        r1 = bm.verts.new((rx1 - inset, cy, z_ridge))
        faces = [(sw, se, r1, r0), (ne, nw, r0, r1), (nw, sw, r0), (se, ne, r1)]
        # Decorative main ridge beam (棟瓦)
        add_box(bm, rx0 + inset - 0.15, cy - 0.20, z_ridge - 0.05, rx1 - inset + 0.15, cy + 0.20, z_ridge + 0.24, mat_ridge)
    else:
        inset = min(dx * 0.48, dy * 0.36)
        r0 = bm.verts.new((cx, ry0 + inset, z_ridge))
        r1 = bm.verts.new((cx, ry1 - inset, z_ridge))
        faces = [(se, ne, r1, r0), (nw, sw, r0, r1), (sw, se, r0), (ne, nw, r1)]
        add_box(bm, cx - 0.20, ry0 + inset - 0.15, z_ridge - 0.05, cx + 0.20, ry1 - inset + 0.15, z_ridge + 0.24, mat_ridge)

    for fv in faces:
        f = bm.faces.new(fv)
        f.material_index = mat_roof
    # Close the hip roof underside at z_eave so the sloped shell is a 100% watertight solid (0 open edges)
    f_bot = bm.faces.new((sw, nw, ne, se))
    f_bot.material_index = mat_eave


def add_gable_roof_along(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    z_eave: float,
    z_ridge: float,
    ridge_axis: str,
    mat_roof: int,
    mat_gable: int,
    mat_ridge: int,
    overhang: float = 0.55,
    overhang_w: float | None = None,
    overhang_e: float | None = None,
    overhang_s: float | None = None,
    overhang_n: float | None = None,
) -> None:
    """Add a closed watertight pitched gable roof running along 'X' (EW) or 'Y' (NS)."""
    oh_w = overhang if overhang_w is None else overhang_w
    oh_e = overhang if overhang_e is None else overhang_e
    oh_s = overhang if overhang_s is None else overhang_s
    oh_n = overhang if overhang_n is None else overhang_n
    rx0, rx1 = x0 - oh_w, x1 + oh_e
    ry0, ry1 = y0 - oh_s, y1 + oh_n
    t = 0.18
    gt = 0.18
    if ridge_axis == "X":
        ym = 0.5 * (y0 + y1)
        sw, se = bm.verts.new((rx0, ry0, z_eave)), bm.verts.new((rx1, ry0, z_eave))
        nw, ne = bm.verts.new((rx0, ry1, z_eave)), bm.verts.new((rx1, ry1, z_eave))
        rw, re = bm.verts.new((rx0, ym, z_ridge)), bm.verts.new((rx1, ym, z_ridge))
        swt, set_ = bm.verts.new((rx0, ry0, z_eave + t)), bm.verts.new((rx1, ry0, z_eave + t))
        nwt, net = bm.verts.new((rx0, ry1, z_eave + t)), bm.verts.new((rx1, ry1, z_eave + t))
        rwt, ret = bm.verts.new((rx0, ym, z_ridge + t)), bm.verts.new((rx1, ym, z_ridge + t))
        for q in (
            (swt, set_, ret, rwt), (rwt, ret, net, nwt),
            (se, sw, rw, re), (nw, ne, re, rw),
            (sw, se, set_, swt), (ne, nw, nwt, net),
            (sw, swt, rwt, rw), (rw, rwt, nwt, nw),
            (set_, se, re, ret), (ret, re, ne, net),
        ):
            f = bm.faces.new(q)
            f.material_index = mat_roof
        add_box(bm, rx0, ym - 0.14, z_ridge + t - 0.04, rx1, ym + 0.14, z_ridge + t + 0.16, mat_ridge)
        _add_triangular_prism_x(bm, x0, min(x0 + gt, x1), y0, y1, ym, z_eave, z_ridge, mat_gable)
        _add_triangular_prism_x(bm, max(x1 - gt, x0), x1, y0, y1, ym, z_eave, z_ridge, mat_gable)
    else:
        xm = 0.5 * (x0 + x1)
        sw, se = bm.verts.new((rx0, ry0, z_eave)), bm.verts.new((rx1, ry0, z_eave))
        nw, ne = bm.verts.new((rx0, ry1, z_eave)), bm.verts.new((rx1, ry1, z_eave))
        rs, rn = bm.verts.new((xm, ry0, z_ridge)), bm.verts.new((xm, ry1, z_ridge))
        swt, set_ = bm.verts.new((rx0, ry0, z_eave + t)), bm.verts.new((rx1, ry0, z_eave + t))
        nwt, net = bm.verts.new((rx0, ry1, z_eave + t)), bm.verts.new((rx1, ry1, z_eave + t))
        rst, rnt = bm.verts.new((xm, ry0, z_ridge + t)), bm.verts.new((xm, ry1, z_ridge + t))
        for q in (
            (nwt, swt, rst, rnt), (rst, set_, net, rnt),
            (sw, nw, rn, rs), (ne, se, rs, rn),
            (nw, sw, swt, nwt), (se, ne, net, set_),
            (sw, rs, rst, swt), (rs, se, set_, rst),
            (rn, nw, nwt, rnt), (ne, rn, rnt, net),
        ):
            f = bm.faces.new(q)
            f.material_index = mat_roof
        add_box(bm, xm - 0.14, ry0, z_ridge + t - 0.04, xm + 0.14, ry1, z_ridge + t + 0.16, mat_ridge)
        _add_triangular_prism_y(bm, y0, min(y0 + gt, y1), x0, x1, xm, z_eave, z_ridge, mat_gable)
        _add_triangular_prism_y(bm, max(y1 - gt, y0), y1, x0, x1, xm, z_eave, z_ridge, mat_gable)


def _wall_box(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    thick: float,
    mat_idx: int,
) -> None:
    ht = thick * 0.5
    if axis == "X":
        add_box(bm, u0, coord - ht, z0, u1, coord + ht, z1, mat_idx)
    else:
        add_box(bm, coord - ht, u0, z0, coord + ht, u1, z1, mat_idx)


def add_window_assembly(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    mat_frame: int,
    mat_glass: int,
    mullion_step: float = 0.85,
    add_transom: bool = True,
    mat_sill_stone: int | None = None,
) -> None:
    """Taisho-era wooden multipane sash window (木製上げ下げ窓) with protruding stone sill."""
    fw = 0.065
    fd = 0.11
    w = u1 - u0
    h = z1 - z0
    if w <= 2 * fw + 0.05 or h <= 2 * fw + 0.05:
        return

    # Optional carved stone exterior sill & lintel
    if mat_sill_stone is not None:
        _wall_box(bm, axis, coord, u0 - 0.08, u1 + 0.08, z0 - 0.09, z0 + 0.02, 0.32, mat_sill_stone)
        _wall_box(bm, axis, coord, u0 - 0.08, u1 + 0.08, z1 - 0.01, z1 + 0.12, 0.29, mat_sill_stone)

    # Outer dark timber frame
    _wall_box(bm, axis, coord, u0, u1, z0, z0 + fw, fd + 0.03, mat_frame)
    _wall_box(bm, axis, coord, u0, u1, z1 - fw, z1, fd, mat_frame)
    _wall_box(bm, axis, coord, u0, u0 + fw, z0 + fw, z1 - fw, fd, mat_frame)
    _wall_box(bm, axis, coord, u1 - fw, u1, z0 + fw, z1 - fw, fd, mat_frame)

    # Vertical wooden mullions (classic Taisho rhythmic narrow panes)
    n_panes = max(2, int(round(w / mullion_step)))
    for i in range(1, n_panes):
        mu = u0 + w * i / n_panes
        _wall_box(bm, axis, coord, mu - 0.022, mu + 0.022, z0 + fw, z1 - fw, fd * 0.72, mat_frame)

    # Horizontal meeting rail & upper transom bar (classic wooden sash grid)
    if add_transom and h >= 1.35:
        for frac in (0.48, 0.78):
            tz = z0 + h * frac
            _wall_box(bm, axis, coord, u0 + fw, u1 - fw, tz - 0.022, tz + 0.022, fd * 0.72, mat_frame)
    elif h >= 0.65:
        tz = z0 + h * 0.5
        _wall_box(bm, axis, coord, u0 + fw, u1 - fw, tz - 0.018, tz + 0.018, fd * 0.65, mat_frame)

    # Glass pane
    _wall_box(bm, axis, coord, u0 + fw, u1 - fw, z0 + fw, z1 - fw, 0.02, mat_glass)


def add_door_assembly(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    mat_frame: int,
    mat_door: int,
    mat_glass: int,
    mat_metal: int,
    is_double: bool = False,
    is_glass_entrance: bool = False,
) -> None:
    """Taisho-era wooden paneled classroom door with upper glass window panes & brass handle."""
    fw = 0.07
    fd = 0.18
    _wall_box(bm, axis, coord, u0, u0 + fw, z0, z1, fd, mat_frame)
    _wall_box(bm, axis, coord, u1 - fw, u1, z0, z1, fd, mat_frame)
    _wall_box(bm, axis, coord, u0, u1, z1 - fw, z1, fd, mat_frame)

    in_u0 = u0 + fw
    in_u1 = u1 - fw
    in_z1 = z1 - fw
    leaf_h = in_z1 - z0
    if in_u1 - in_u0 <= 0.2 or leaf_h <= 0.5:
        return

    if is_glass_entrance:
        add_window_assembly(
            bm,
            axis,
            coord,
            in_u0,
            in_u1,
            z0 + 0.02,
            in_z1,
            mat_frame,
            mat_glass,
            mullion_step=0.70,
            add_transom=True,
        )
        _wall_box(bm, axis, coord, in_u0 + 0.08, in_u1 - 0.08, z0 + 0.96, z0 + 1.03, 0.14, mat_metal)
        return

    if is_double:
        mid = 0.5 * (in_u0 + in_u1)
        leaves = [(in_u0 + 0.005, mid - 0.005), (mid + 0.005, in_u1 - 0.005)]
    else:
        leaves = [(in_u0 + 0.005, in_u1 - 0.005)]

    # Authentic Japanese wooden school door: solid lower panel + glazed upper half with muntins
    split_z = z0 + leaf_h * 0.48
    for lu0, lu1 in leaves:
        lw = lu1 - lu0
        # Solid lower wood panel & outer stiles
        _wall_box(bm, axis, coord, lu0, lu1, z0 + 0.01, split_z, 0.05, mat_door)
        _wall_box(bm, axis, coord, lu0, lu0 + 0.09, split_z, in_z1 - 0.01, 0.05, mat_door)
        _wall_box(bm, axis, coord, lu1 - 0.09, lu1, split_z, in_z1 - 0.01, 0.05, mat_door)
        _wall_box(bm, axis, coord, lu0, lu1, in_z1 - 0.10, in_z1 - 0.01, 0.05, mat_door)
        # Upper divided glass vision panel (4 panes)
        if lw > 0.24:
            gu0, gu1 = lu0 + 0.09, lu1 - 0.09
            gz0, gz1 = split_z, in_z1 - 0.10
            _wall_box(bm, axis, coord, gu0, gu1, gz0, gz1, 0.018, mat_glass)
            _wall_box(bm, axis, coord, 0.5 * (gu0 + gu1) - 0.015, 0.5 * (gu0 + gu1) + 0.015, gz0, gz1, 0.04, mat_door)
            _wall_box(bm, axis, coord, gu0, gu1, 0.5 * (gz0 + gz1) - 0.015, 0.5 * (gz0 + gz1) + 0.015, 0.04, mat_door)
        # Antique dark brass pull handle
        hu = lu1 - 0.09 if not is_double or lu0 < 0.5 * (in_u0 + in_u1) else lu0 + 0.09
        _wall_box(bm, axis, coord, hu - 0.025, hu + 0.025, z0 + 0.90, z0 + 1.06, 0.11, mat_metal)


def add_wall_with_openings(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    thick: float,
    openings: list[dict],
    mat_wall: int,
    mat_frame: int,
    mat_glass: int,
    mat_door: int,
    mat_metal: int,
    mat_wainscot: int | None = None,
    wainscot_h: float = 1.15,
    mat_sill_stone: int | None = None,
    z_embed_bot: float = 0.02,
    z_embed_top: float = 0.02,
) -> None:
    """Build a watertight Taisho wall with optional wooden wainscoting, chair rail, slab overlap & openings."""
    if u1 - u0 <= 1e-4 or z1 - z0 <= 1e-4:
        return

    def emit_solid_wall_piece(su0: float, su1: float, sz0: float, sz1: float):
        if su1 - su0 <= 1e-4 or sz1 - sz0 <= 1e-4:
            return
        # Overlap slightly into adjacent structural floor/ceiling slabs to eliminate hairline shadow/light leaks
        ez0 = (sz0 - z_embed_bot) if sz0 <= z0 + 1e-4 else sz0
        ez1 = (sz1 + z_embed_top) if sz1 >= z1 - 1e-4 else sz1
        if mat_wainscot is not None:
            wz = z0 + wainscot_h
            # Lower dark cedar wainscoting + projecting chair rail
            if ez0 < wz:
                w_top = min(ez1, wz)
                _wall_box(bm, axis, coord, su0, su1, ez0, w_top, thick + 0.02, mat_wainscot)
                if w_top >= wz - 0.01:
                    _wall_box(bm, axis, coord, su0, su1, wz - 0.05, wz + 0.02, thick + 0.055, mat_frame)
            # Upper lime plaster wall
            if ez1 > wz:
                _wall_box(bm, axis, coord, su0, su1, max(ez0, wz), ez1, thick, mat_wall)
        else:
            _wall_box(bm, axis, coord, su0, su1, ez0, ez1, thick, mat_wall)

    valid = []
    for op in sorted(openings, key=lambda o: o["u0"]):
        ou0 = max(u0 + 0.08, op["u0"])
        ou1 = min(u1 - 0.08, op["u1"])
        oz0 = max(z0, op["z0"])
        oz1 = min(z1 - 0.08, op["z1"])
        if ou1 - ou0 < 0.25 or oz1 - oz0 < 0.25:
            continue
        if valid and ou0 < valid[-1]["u1"] + 0.06:
            continue
        valid.append({**op, "u0": ou0, "u1": ou1, "z0": oz0, "z1": oz1})

    cursor = u0
    for op in valid:
        ou0, ou1, oz0, oz1 = op["u0"], op["u1"], op["z0"], op["z1"]
        if ou0 - cursor > 1e-4:
            emit_solid_wall_piece(cursor, ou0, z0, z1)
        if oz0 - z0 > 1e-4:
            emit_solid_wall_piece(ou0, ou1, z0, oz0)
        if z1 - oz1 > 1e-4:
            emit_solid_wall_piece(ou0, ou1, oz1, z1)

        kind = op["kind"]
        if kind in ("window", "curtain_window", "high_window"):
            add_window_assembly(
                bm,
                axis,
                coord,
                ou0,
                ou1,
                oz0,
                oz1,
                mat_frame,
                mat_glass,
                mullion_step=0.75 if kind != "high_window" else 1.15,
                add_transom=(kind != "high_window"),
                mat_sill_stone=mat_sill_stone if kind != "high_window" else None,
            )
        elif kind in ("door_single", "door_double", "door_glass"):
            add_door_assembly(
                bm,
                axis,
                coord,
                ou0,
                ou1,
                oz0,
                oz1,
                mat_frame,
                mat_door,
                mat_glass,
                mat_metal,
                is_double=(kind in ("door_double", "door_glass")),
                is_glass_entrance=(kind == "door_glass"),
            )
        cursor = ou1

    if u1 - cursor > 1e-4:
        emit_solid_wall_piece(cursor, u1, z0, z1)


def add_balustrade(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    height: float,
    mat_wood: int,
    mat_accent: int,
) -> None:
    """Build an authentic Taisho dark-wood baluster railing (木製格子欄干) for atrium & decks."""
    span = u1 - u0
    if span <= 0.1:
        return
    # Molded wooden base rail, mid rail & wide top handrail
    _wall_box(bm, axis, coord, u0, u1, z0, z0 + 0.10, 0.12, mat_wood)
    _wall_box(bm, axis, coord, u0, u1, z0 + height - 0.08, z0 + height, 0.13, mat_wood)
    _wall_box(bm, axis, coord, u0, u1, z0 + height - 0.22, z0 + height - 0.17, 0.07, mat_wood)

    # Dense vertical wooden balusters (classic Taisho craftsmanship)
    n_bal = max(3, int(round(span / 0.22)))
    for i in range(n_bal + 1):
        pu = u0 + span * i / n_bal
        is_newel = (i == 0 or i == n_bal or i % 8 == 0)
        bw = 0.055 if is_newel else 0.022
        top_z = z0 + height + (0.06 if is_newel else -0.08)
        _wall_box(bm, axis, coord, pu - bw, pu + bw, z0 + 0.10, top_z, bw * 2.0, mat_wood)


def add_iron_railing(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    height: float,
    mat_iron: int,
    mat_curb: int | None = None,
) -> None:
    """Build a Meiji/Taisho dark wrought-iron observatory railing with slender pickets & decorative top frieze."""
    span = u1 - u0
    if span <= 0.1:
        return
    # Low stone/iron curb plinth + bottom iron rail + frieze rail + top handrail
    if mat_curb is not None:
        _wall_box(bm, axis, coord, u0, u1, z0, z0 + 0.08, 0.14, mat_curb)
    _wall_box(bm, axis, coord, u0, u1, z0 + 0.10, z0 + 0.145, 0.05, mat_iron)
    _wall_box(bm, axis, coord, u0, u1, z0 + height - 0.18, z0 + height - 0.145, 0.045, mat_iron)
    _wall_box(bm, axis, coord, u0, u1, z0 + height - 0.055, z0 + height, 0.075, mat_iron)

    # Slender wrought-iron pickets every 0.16m with slightly heavier structural iron posts at ends/intervals
    n_bal = max(4, int(round(span / 0.16)))
    for i in range(n_bal + 1):
        pu = u0 + span * i / n_bal
        is_post = (i == 0 or i == n_bal or i % 10 == 0)
        bw = 0.036 if is_post else 0.013
        bot_z = z0 if is_post else z0 + 0.12
        top_z = z0 + height + (0.045 if is_post else -0.04)
        _wall_box(bm, axis, coord, pu - bw, pu + bw, bot_z, top_z, bw * 2.0, mat_iron)


def add_stair_flight(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    z0: float,
    z1: float,
    direction: str,
    mat_concrete: int,
    mat_tread: int,
    mat_wood: int,
    is_exterior: bool = False,
) -> None:
    """Build realistic stone exterior steps or dark-timber Taisho interior staircases."""
    dx = x1 - x0
    dy = y1 - y0
    dz = z1 - z0
    if dx <= 0.2 or dy <= 0.2 or dz <= 0.05:
        return

    if is_exterior:
        n_steps = max(2, min(6, int(round(dz / 0.15))))
        step_h = dz / n_steps
        for i in range(n_steps):
            sz_top = z0 + (i + 1) * step_h
            frac0 = i / n_steps
            if direction == "N":
                add_box(bm, x0, y0 + dy * frac0, z0, x1, y1, sz_top, mat_concrete)
            elif direction == "S":
                add_box(bm, x0, y0, z0, x1, y1 - dy * frac0, sz_top, mat_concrete)
            elif direction == "E":
                add_box(bm, x0 + dx * frac0, y0, z0, x1, y1, sz_top, mat_concrete)
            else:
                add_box(bm, x0, y0, z0, x1 - dx * frac0, y1, sz_top, mat_concrete)
        if direction in ("N", "S"):
            add_box(bm, x0, y0, z0, x0 + 0.20, y1, z1 + 0.16, mat_concrete)
            add_box(bm, x1 - 0.20, y0, z0, x1, y1, z1 + 0.16, mat_concrete)
        else:
            add_box(bm, x0, y0, z0, x1, y0 + 0.20, z1 + 0.16, mat_concrete)
            add_box(bm, x0, y1 - 0.20, z0, x1, y1, z1 + 0.16, mat_concrete)
        return

    # Interior Taisho wooden staircase
    n_steps = max(12, int(round(dz / 0.18)))
    step_h = dz / n_steps
    margin = 0.08

    if direction in ("N", "S"):
        landing = min(1.2, dy * 0.16)
        run_len = max(1.0, dy - 2.0 * landing)
        step_d = run_len / n_steps
        rx0, rx1 = x0 + margin, x1 - margin
        for i in range(n_steps):
            sz_top = z0 + (i + 1) * step_h
            sz_bot = max(z0, sz_top - 0.36)
            if direction == "N":
                sy0 = y0 + landing + i * step_d
                sy1 = sy0 + step_d + 0.04
            else:
                sy1 = y1 - landing - i * step_d
                sy0 = sy1 - step_d - 0.04
            add_box(bm, rx0, sy0, sz_bot, rx1, sy1, sz_top, mat_tread)
        if direction == "N":
            add_box(bm, x0, y1 - landing, z1 - 0.25, x1, y1, z1, mat_tread)
        else:
            add_box(bm, x0, y0, z1 - 0.25, x1, y0 + landing, z1, mat_tread)
        for hx in (rx0 + 0.06, rx1 - 0.06):
            for k in range(0, n_steps + 1, 3):
                fz = z0 + k * step_h
                fy = (y0 + landing + k * step_d) if direction == "N" else (y1 - landing - k * step_d)
                add_box(bm, hx - 0.035, fy - 0.035, fz, hx + 0.035, fy + 0.035, fz + 0.96, mat_wood)
    else:
        landing = min(1.2, dx * 0.16)
        run_len = max(1.0, dx - 2.0 * landing)
        step_d = run_len / n_steps
        ry0, ry1 = y0 + margin, y1 - margin
        for i in range(n_steps):
            sz_top = z0 + (i + 1) * step_h
            sz_bot = max(z0, sz_top - 0.36)
            if direction == "E":
                sx0 = x0 + landing + i * step_d
                sx1 = sx0 + step_d + 0.04
            else:
                sx1 = x1 - landing - i * step_d
                sx0 = sx1 - step_d - 0.04
            add_box(bm, sx0, ry0, sz_bot, sx1, ry1, sz_top, mat_tread)
        if direction == "E":
            add_box(bm, x1 - landing, y0, z1 - 0.25, x1, y1, z1, mat_tread)
        else:
            add_box(bm, x0, y0, z1 - 0.25, x0 + landing, y1, z1, mat_tread)
        for hy in (ry0 + 0.06, ry1 - 0.06):
            for k in range(0, n_steps + 1, 3):
                fz = z0 + k * step_h
                fx = (x0 + landing + k * step_d) if direction == "E" else (x1 - landing - k * step_d)
                add_box(bm, fx - 0.035, hy - 0.035, fz, fx + 0.035, hy + 0.035, fz + 0.96, mat_wood)


def merge_grid_to_rectangles(mask: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Greedily partition a 2D boolean grid into minimal non-overlapping (c0, r0, c1, r1) rects."""
    rem = mask.copy()
    gh, gw = rem.shape
    rects: list[tuple[int, int, int, int]] = []
    for r in range(gh):
        for c in range(gw):
            if not rem[r, c]:
                continue
            c1 = c + 1
            while c1 < gw and rem[r, c1]:
                c1 += 1
            r1 = r + 1
            while r1 < gh and np.all(rem[r1, c:c1]):
                r1 += 1
            rem[r:r1, c:c1] = False
            rects.append((c, r, c1, r1))
    return rects
