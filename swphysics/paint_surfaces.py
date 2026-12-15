"""Grid-aligned paint decisions, based on render surfaces, not collision."""

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from swphysics.definitions import BASIC_DEFINITION_IDS
from swphysics.model import (
    add_points,
    apply_matrix,
    multiply_matrices,
    point_from_attributes,
)
from swphysics.vehicle import parse_vehicle_tree

# Vertex units: 1/8 voxel. A truncated square has specified left/right heights.
FULL = (1, 5)
HEIGHTS = {
    1: (4, 4),
    5: (4, 4),
    2: (4, -4),
    9: (4, 0),
    10: (0, -4),
    11: (0, 4),
    12: (-4, 0),
    13: (4, 2),
    14: (2, 0),
    15: (0, -2),
    16: (-2, -4),
    17: (2, 4),
    18: (0, 2),
    19: (-2, 0),
    20: (-4, -2),
}
BASES = (
    (0, -1, 0, 1, 0, 0, 0, 0, 1),
    (0, 1, 0, -1, 0, 0, 0, 0, 1),
    (1, 0, 0, 0, 1, 0, 0, 0, 1),
    (-1, 0, 0, 0, -1, 0, 0, 0, 1),
    (1, 0, 0, 0, 0, 1, 0, -1, 0),
    (1, 0, 0, 0, 0, -1, 0, 1, 0),
)
TURN = (0, 0, -1, 0, 1, 0, 1, 0, 0)
ZERO = (0, 0, 0)


@dataclass(frozen=True)
class Face:
    index: int
    offset: tuple
    normal: tuple
    # Sorted vertex offsets relative to the face centre. Empty means full square.
    corners: tuple


@dataclass(frozen=True)
class Part:
    slots: int
    cells: tuple
    faces: tuple


def face(index, offset, orientation, rotation, shape):
    frame = BASES[orientation]
    for _ in range(rotation):
        frame = multiply_matrices(frame, TURN)
    normal = apply_matrix(frame, (0, 1, 0))
    corners = ()
    if shape not in FULL:
        left, right = HEIGHTS[shape]
        points = {(-4, 0, -4), (4, 0, -4), (-4, 0, left), (4, 0, right)}
        corners = tuple(sorted(apply_matrix(frame, p) for p in points))
    return Face(index, offset, normal, corners)


CUBE = Part(
    6, (ZERO,), tuple(face(i, ZERO, d, 0, 1) for i, d in enumerate((4, 5, 2, 3, 1, 0)))
)
CUBES = {"01_block": CUBE, "01_block_weight": CUBE}


def basic_parts(directory: Path):
    """Opt in only to known building parts with unmodified surface conventions."""
    result = {}
    for name in (*BASIC_DEFINITION_IDS, "01_block_weight"):
        result[name] = basic_part(directory, name)
    return result


def basic_part(directory, name):
    root = parse_vehicle_tree(directory / (name + ".xml")).getroot()
    if (
        root.tag != "definition"
        or len(root.findall("surfaces")) != 1
        or len(root.findall("voxels")) != 1
        or root.get("type") != "0"
        or root.get("child_name")
        or root.get("extender_name")
        or root.get("constraint_type", "0") != "0"
        or any(
            v not in ("", "0", "false")
            for k, v in root.attrib.items()
            if any(token in k for token in ("transparent", "material", "opacity"))
        )
        or any(v for k, v in root.attrib.items() if "mesh" in k)
    ):
        raise ValueError(f"Unexpected basic part: {name}")
    if any(
        len(e.findall("position")) != 1
        for group in ("voxels/voxel", "surfaces/surface")
        for e in root.findall(group)
    ):
        raise ValueError(f"Unexpected position in {name}")
    cells = tuple(
        point_from_attributes(v.find("position").attrib)
        for v in root.findall("voxels/voxel")
    )
    surfaces = root.findall("surfaces/surface")
    faces = []
    for i, s in enumerate(surfaces):
        pos = point_from_attributes(s.find("position").attrib)
        orientation, rotation, shape = (
            int(s.get(k, "0")) for k in ("orientation", "rotation", "shape")
        )
        if (
            pos not in cells
            or orientation not in range(6)
            or rotation not in range(4)
            or s.get("flags", "0") != "0"
            or s.get("trans_type", "0") != "0"
            or shape not in range(1, 67)
            or shape in (3, 4)
        ):
            raise ValueError(f"Unsupported surface in {name}")
        if shape in HEIGHTS:
            faces.append(face(i, pos, orientation, rotation, shape))
    keys = {(f.offset, f.normal) for f in faces}
    if (
        not cells
        or ZERO not in cells
        or len(keys) != len(faces)
        or len(set(cells)) != len(cells)
    ):
        raise ValueError(f"Invalid geometry in {name}")
    part = Part(len(surfaces), cells, tuple(faces))
    if name in CUBES and part != CUBE:
        raise ValueError(f"Unsupported cube layout: {name}")
    return part


@lru_cache(maxsize=1024)
def transform(part, matrix):
    def rotate(v):
        return apply_matrix(matrix, v)

    return Part(
        part.slots,
        tuple(map(rotate, part.cells)),
        tuple(
            Face(
                f.index,
                rotate(f.offset),
                rotate(f.normal),
                tuple(sorted(map(rotate, f.corners))),
            )
            for f in part.faces
        ),
    )


@lru_cache(maxsize=2048)
def covers(part, offset, normal, corners):
    opposite = tuple(-x for x in normal)
    for f in part.faces:
        if f.offset == offset and f.normal == opposite:
            # Both polygons are convex and coplanar. Native matching tests
            # each source vertex for a matching destination vertex.
            return not f.corners or (
                bool(corners) and all(p in f.corners for p in corners)
            )
    return False


def hidden_indices(p, part, colors, lookup):
    for f in part.faces:
        if colors[f.index] == "x":
            continue
        center = p if f.offset == ZERO else add_points(p, f.offset)
        target = add_points(center, f.normal)
        other = lookup.get(target)
        if other is None or other[0] == p:
            continue
        if covers(other[1], other[2], f.normal, f.corners):
            yield f.index
