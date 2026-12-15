"""Validate paint surfaces from local component packages. No scripts are run."""

import math
import re
import struct
import xml.etree.ElementTree as ET

from .definitions import _parse_stormworks_definition_text, _read_component_bin
from .paint_surfaces import ZERO, Part, face
from .vehicle import parse_vehicle_tree


def read_package(path):
    try:
        return _read_component_bin(path)
    except ValueError:
        # Some legacy packages have only a 4-byte size word and no XML declaration.
        raw = path.read_bytes()
        end = raw.find(b"</definition>", 4)
        if raw[4:16] != b"<definition " or end < 0:
            raise
        return path.stem, _parse_stormworks_definition_text(
            raw[4 : end + len(b"</definition>")].decode("utf-8")
        )


def layout(root):
    def point(element):
        pos = element.find("position")
        if pos is None:
            raise ValueError("missing position")
        return tuple(int(pos.get(k, "0")) for k in "xyz")

    cells = tuple(
        sorted(
            (point(v), int(v.get("flags", "0"))) for v in root.findall("voxels/voxel")
        )
    )
    # Preserve slot order. Comparing sets would lose repeated faces and reorder paint.
    slots = tuple(
        (
            point(s),
            *(
                int(s.get(k, "0"))
                for k in ("orientation", "rotation", "shape", "trans_type", "flags")
            ),
        )
        for s in root.findall("surfaces/surface")
    )
    return cells, slots


def mesh_info(data):
    """Inspect indexed v7 position/color/normal meshes. Unknown layouts fail closed."""
    if data[:8] != b"mesh\x07\x00\x01\x00" or data[10:14] != b"\x13\x00\x00\x00":
        raise ValueError("mesh_header")
    n = struct.unpack_from("<H", data, 8)[0]
    off = 14 + 28 * n
    count = struct.unpack_from("<I", data, off)[0]
    if (
        not n
        or not count
        or count % 3
        or count > 1_000_000
        or off + 4 + 2 * count > len(data)
    ):
        raise ValueError("mesh_counts")
    indices = struct.iter_unpack("<H", memoryview(data)[off + 4 : off + 4 + 2 * count])
    if any(i >= n for (i,) in indices):
        raise ValueError("mesh_index")
    low = [math.inf] * 3
    high = [-math.inf] * 3
    solid = True
    for i in range(n):
        x, y, z, _, _, _, a, nx, ny, nz = struct.unpack_from(
            "<3f4B3f", data, 14 + i * 28
        )
        if not all(map(math.isfinite, (x, y, z, nx, ny, nz))):
            raise ValueError("mesh_coordinates")
        solid &= a == 255
        for axis, value in enumerate((x, y, z)):
            low[axis] = min(low[axis], value)
            high[axis] = max(high[axis], value)
    off += 4 + count * 2
    groups = struct.unpack_from("<H", data, off)[0]
    off += 2
    cursor = 0
    types = set()
    for _ in range(groups):
        start, size, flags, kind = struct.unpack_from("<IIHH", data, off)
        if start != cursor or size % 3 or size == 0 or flags:
            raise ValueError("mesh_range")
        cursor += size
        types.add(kind)
        length = struct.unpack_from("<H", data, off + 38)[0]
        off += 40 + length
        if groups == 1 and len(data) - off == 15 and data[off] == 0:
            off += 1
        if struct.unpack_from("<3f", data, off) != (1.0, 1.0, 1.0):
            raise ValueError("mesh_properties")
        off += 12
    if cursor != count or off + 2 != len(data) or data[off:] != b"\0\0":
        raise ValueError("mesh_tail")
    return {
        "vertices": n,
        "triangles": count // 3,
        "materials": sorted(types),
        "alpha_255": solid,
        "min": low,
        "max": high,
    }


def mesh_key(name):
    if not re.fullmatch(r"[A-Za-z0-9_. /-]+\.mesh", name) or any(
        piece in ("", ".", "..") for piece in name.split("/")
    ):
        raise ValueError("mesh_path")
    return name


def embedded_meshes(raw):
    """Parse resource records by length instead of looking for magic bytes in audio."""
    if len(raw) < 8 or int.from_bytes(raw[:4], "little") != len(raw) - 4:
        raise ValueError("package_size")
    end = raw.index(b"</definition>") + len(b"</definition>")
    cursor = raw.index(0, end)
    if raw[end:cursor].strip():
        raise ValueError("definition_tail")
    count = struct.unpack_from("<H", raw, cursor + 1)[0]
    cursor += 3
    meshes = {}
    for _ in range(count):
        end = raw.index(0, cursor)
        name = raw[cursor:end].decode("utf-8")
        size = struct.unpack_from("<I", raw, end + 1)[0]
        cursor = end + 5
        if cursor + size > len(raw):
            raise ValueError("package_resource")
        if name.lower().endswith(".mesh"):
            name = mesh_key(name)
            if name in meshes:
                raise ValueError("duplicate_mesh")
            meshes[name] = raw[cursor : cursor + size]
        cursor += size
    if raw[cursor:] not in (b"", b"\0"):
        raise ValueError("package_tail")
    return meshes


def mesh_bytes(name, resources, roots):
    if name in resources:
        return resources[name], "embedded"
    if resources:
        raise ValueError("unresolved_mesh")
    # Only explicit mesh paths below supplied ROM or asset roots.
    if not name.startswith("meshes/"):
        raise ValueError("mesh_missing")
    for directory in roots:
        root = (directory / "meshes").resolve()
        path = (directory / name).resolve()
        if not root.is_relative_to(directory.resolve()) or not path.is_relative_to(
            root
        ):
            raise ValueError("mesh_path")
        if path.is_file():
            return path.read_bytes(), "external"
    raise ValueError("mesh_missing")


def candidate(root, resources, roots, report):
    if root.tag != "definition":
        return "invalid_definition", None
    names = {k: mesh_key(v) for k, v in root.attrib.items() if v and "mesh" in k}
    if (
        root.get("child_name")
        or root.get("extender_name")
        or root.get("constraint_type", "0") != "0"
    ):
        return "linked", None
    if names.keys() - {"mesh_data_name"}:
        return "multiple_meshes", None
    if any(
        v not in ("", "0", "false")
        for k, v in root.attrib.items()
        if any(token in k for token in ("transparent", "material", "opacity"))
    ):
        return "material", None
    if names:
        data, where = mesh_bytes(names["mesh_data_name"], resources, roots)
        report["source"] = where
        report["mesh"] = info = mesh_info(data)
        if info["materials"] != [0] or not info["alpha_255"]:
            return "material", None
    if root.get("type") not in ("0", "21", "66") or root.get("block_type", "0") != "0":
        return "other_type", None
    if root.get("flags", "0") not in ("0", "56", "8192"):
        return "flags", None
    if len(root.findall("surfaces")) != 1 or len(root.findall("voxels")) != 1:
        return "ambiguous_layout", None
    if any(
        len(x.findall("position")) != 1
        for x in [*root.findall("voxels/voxel"), *root.findall("surfaces/surface")]
    ):
        return "ambiguous_layout", None
    cells, slots = layout(root)
    positions = {p for p, _ in cells}
    if (
        not cells
        or len(cells) > 256
        or len(positions) != len(cells)
        or ZERO not in positions
        or any(flag != 1 or max(map(abs, p)) > 255 for p, flag in cells)
    ):
        return "unsupported_cells", None
    keys = {(p, d) for p, d, *_ in slots}
    if (
        not slots
        or len(keys) != len(slots)
        or any(
            p not in positions
            or d not in range(6)
            or turn not in range(4)
            or shape not in (1, 5)
            or trans
            or flags
            for p, d, turn, shape, trans, flags in slots
        )
    ):
        return "unsupported_faces", None
    if names:
        # Supported topology: a single cell with five ordinary square walls
        # and a separate mesh on +Y. Never count the sixth side as opaque.
        if len(cells) != 1 or keys != {(ZERO, d) for d in (0, 1, 3, 4, 5)}:
            return "mesh_layout", None
        if min(info["min"]) < -0.125 or max(info["max"]) > 0.125 or info["min"][1] < 0:
            return "mesh_bounds", None
        category = "five_walls"
    else:
        if resources or keys != {(p, d) for p in positions for d in range(6)}:
            return "incomplete_cells", None
        category = "six_walls"
    faces = tuple(
        face(i, p, d, turn, shape) for i, (p, d, turn, shape, _, _) in enumerate(slots)
    )
    return category, Part(len(slots), tuple(sorted(positions)), faces)


def inspect(path, rom, asset=None):
    record = {"id": path.stem}
    try:
        if asset is None:
            key, root = read_package(path)
            record["id"] = key
            meshes = embedded_meshes(path.read_bytes())
        else:
            root = parse_vehicle_tree(path).getroot()
            meshes = {}
        roots = (rom,) if asset is None else (asset, rom)
        status, part = candidate(root, meshes, roots, record)
    except (OSError, ValueError, ET.ParseError, struct.error, UnicodeError) as exc:
        status = str(exc) if re.fullmatch(r"[a-z_]{1,30}", str(exc)) else "unreadable"
        part = None
    record["status"] = status
    return record, part
