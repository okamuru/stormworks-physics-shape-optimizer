"""Opt-in Stormworks v3 surface paint cleanup for staged vehicle copies."""

from __future__ import annotations

import os
import re
import tempfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from xml.parsers import expat

from swphysics.model import (
    DEFAULT_COMPONENT_ROTATION,
    add_points,
    multiply_matrices,
    transform_index_matrix,
)
from swphysics.rotations import PROPER_GRID_ROTATIONS

from .component_package import ComponentPackagePlan, install_component_package
from .definitions import BASIC_DEFINITION_IDS, component_bin_files
from .paint_affine import edited_matrix, extra_hidden
from .paint_mods import inspect
from .paint_surfaces import CUBES, ZERO, basic_part, hidden_indices, transform

# 01_block and 01_block_weight have the same ordered <surfaces> (4,5,2,3,1,0).
# Never infer opacity from a physics shape, bounding box, or buoyancy surface.
SOLID = set(CUBES)
ROTATIONS = {",".join(map(str, r)): r for r in PROPER_GRID_ROTATIONS}
ROTATIONS[None] = DEFAULT_COMPONENT_ROTATION
PAINT = re.compile(r"[0-9]+(?:,(?:x|[0-9A-Fa-f]{1,6}))+")
COLOR = re.compile(r"[0-9A-Fa-f]{1,6}")
INTEGER = re.compile(r"-?[0-9]{1,9}")
COMPONENT = ("vehicle", "bodies", "body", "components", "c")
OBJECT = COMPONENT + ("o",)
POSITION = OBJECT + ("vp",)
POSITION_KEYS = frozenset("xyz")
COMPONENT_KEYS = {"d", "t", "definition", "trans_index"}
OBJECT_KEYS = {"r", "sc", "bc", "ac", "bc2", "bc3"}
MOD_KEYS = OBJECT_KEYS | {"decimal_point_pos", "audio_data", "pitch", "custom_name"}
# Consume quoted strings atomically so an attribute-like substring is never edited.
ATTR = re.compile(rb"""\s+([^\s=/>]+)\s*=\s*(['"])(.*?)\2""", re.DOTALL)


@dataclass
class Stats:
    input_bytes: int
    saved_bytes: int = 0
    bodies: int = 0
    cubes: int = 0
    painted_cubes: int = 0
    changed_cubes: int = 0
    cleared_faces: int = 0
    collapsed_lists: int = 0
    duplicate_anchors: int = 0
    skipped_cubes: int = 0
    shaped_parts: int = 0
    changed_shaped_parts: int = 0
    skipped_shaped_parts: int = 0
    overlapping_parts: int = 0
    xml_parts: int = 0
    xml_contact_faces: int = 0
    mod_parts: int = 0
    changed_mod_parts: int = 0
    cleared_mod_faces: int = 0
    redundant_faces: int = 0
    rebased_cubes: int = 0
    compact_extra_bytes: int = 0


@lru_cache(maxsize=256)
def placement_matrix(rotation, flip):
    if rotation not in ROTATIONS or flip not in tuple("01234567"):
        return None
    return multiply_matrices(ROTATIONS[rotation], transform_index_matrix(int(flip)))


def attr_span(source, offset, key, value):
    i = offset + len(b"<o")
    while match := ATTR.match(source, i):
        if match[1] == key:
            if match[3] == value.encode("ascii"):
                return match.span(3)
            break
        i = match.end()
    return None


def compact_cube(source, at, sc, base, remaining):
    """Only change the base if all six ORIGINAL overrides agree, including hidden faces."""
    if base is not None and not COLOR.fullmatch(base):
        return None
    explicit = sc.split(",")[1:]
    # Paint 5: x inside an explicit list showed white, even with a cyan bc.
    # Never turn a pre-existing x into a base-colored face.
    if "x" in explicit:
        return None
    color = explicit[0]
    if color != base and explicit.count(color) == 6:
        if base is None:
            patch = (at + 2, at + 2, b' bc="' + color.encode("ascii") + b'"')
        else:
            span = attr_span(source, at, b"bc", base)
            if span is None:
                return None
            patch = (*span, color.encode("ascii"))
        return b"6", patch, 0
    # Only x introduced by the same-body coverage pass may be ignored here.
    # Keep every exposed override when even one non-base color is visible.
    if base in remaining and all(c == base or c == "x" for c in remaining):
        return b"6", None, remaining.count(base)
    return None


def optimize(
    source: bytes,
    parts=None,
    *,
    affine=False,
    mod_parts=None,
    compact=False,
    excluded_bodies=(),
) -> tuple[bytes, Stats]:
    if parts is None:
        parts = CUBES
    mod_parts = mod_parts or {}
    if parts.keys() & mod_parts.keys():
        raise ValueError("Ambiguous definitions")
    excluded = frozenset(excluded_bodies)
    stats = Stats(len(source))
    # Expat gives exact byte offsets. Keep Stormworks' non-XML matrix attributes
    # parseable by replacing the first digit with one ASCII letter in the parser
    # input only. Offsets still refer to the original, including BOM and CRLF.
    if b"\0" in source or b"<!DOCTYPE" in source:
        raise ValueError("Expected UTF-8 vehicle XML without a DTD")
    parse_bytes = re.sub(
        rb"(?<=\s)[0-9](?=[0-9]\s*=)", lambda m: bytes([m[0][0] + 49]), source
    )
    parser = expat.ParserCreate("UTF-8")
    stack = []
    occupied = {}
    blocked = set()
    entries = []
    edits = {}
    mod_anchors = set()
    cube_bases = {}
    keep_lists = set()
    patches = []
    component = obj = vp = None
    valid = False
    offset = 0

    # Share repeated paint lists within this vehicle only.
    @lru_cache(maxsize=2048)
    def checked_paint(sc, slots):
        count = str(slots)
        if sc == count or (
            sc.startswith(count + ",")
            and sc.count(",") == slots
            and PAINT.fullmatch(sc)
        ):
            return sc
        return None

    def start(tag, attrs):
        nonlocal component, obj, vp, valid, offset
        stack.append(tag)
        path = tuple(stack)
        if len(path) == 1 and (tag != "vehicle" or attrs.get("data_version") != "3"):
            raise ValueError("Only compact data_version=3 vehicle XML is supported")
        if path == COMPONENT[:-2]:
            stats.bodies += 1
        elif path == COMPONENT:
            component, obj, vp, valid = attrs, None, None, True
        elif path == OBJECT:
            valid &= obj is None
            obj, offset = attrs, parser.CurrentByteIndex
        elif path == POSITION:
            valid &= vp is None and POSITION_KEYS.issuperset(attrs)
            vp = attrs
        elif (
            path[: len(OBJECT)] == OBJECT
            and path[len(OBJECT)] in ("logic_slots", "min_value", "max_value")
            and component.get("d", component.get("definition")) in mod_parts
        ):
            # Preserve opaque property subtrees. Only the direct o/@sc is writable.
            return
        elif path[: len(COMPONENT)] == COMPONENT:
            valid = False

    def collect():
        pos = vp or {}
        x, y, z = pos.get("x", "0"), pos.get("y", "0"), pos.get("z", "0")
        name = component.get("d", component.get("definition", "01_block"))
        is_mod = name in mod_parts
        part = mod_parts[name] if is_mod else parts.get(name)

        def skip():
            if name in SOLID:
                stats.skipped_cubes += 1
            elif part:
                stats.skipped_shaped_parts += 1

        if not (INTEGER.fullmatch(x) and INTEGER.fullmatch(y) and INTEGER.fullmatch(z)):
            skip()
            return
        p = int(x), int(y), int(z)
        matrix = (
            placement_matrix(
                obj.get("r"), component.get("t", component.get("trans_index", "0"))
            )
            if obj is not None
            else None
        )
        if affine and not is_mod and part and not matrix and obj is not None:
            matrix = edited_matrix(
                obj.get("r"), component.get("t", component.get("trans_index", "0"))
            )
            if matrix:
                edits[p] = (part, matrix)
        placed = transform(part, matrix) if part and matrix else None
        for cell in placed.cells if placed else (ZERO,):
            at = p if cell == ZERO else add_points(p, cell)
            if at in occupied:
                prior = occupied[at]
                if prior is not None:
                    blocked.add(prior[0])
                blocked.add(p)
                stats.duplicate_anchors += int(
                    at == p and prior is not None and prior[0] == p
                )
            occupied[at] = (p, placed, cell)
        if not part:
            blocked.add(p)
            return
        if (
            not valid
            or not placed
            or not COMPONENT_KEYS.issuperset(component)
            or (
                "d" in component
                and "definition" in component
                or "t" in component
                and "trans_index" in component
            )
            or not (MOD_KEYS if is_mod else OBJECT_KEYS).issuperset(obj)
        ):
            blocked.add(p)
            skip()
            return
        sc = checked_paint(obj.get("sc", str(part.slots)), part.slots)
        if sc is None or (is_mod and "sc" not in obj):
            blocked.add(p)
            skip()
            return
        if ",x" in sc and any(key in obj for key in ("bc", "bc2", "bc3")):
            # A count-only list can recolor other, already unspecified faces.
            keep_lists.add(offset)
        if is_mod:
            mod_anchors.add(p)
        elif (
            compact
            and name in SOLID
            and part == CUBES[name]
            and p not in edits
            and "," in sc
            and "bc2" not in obj
            and "bc3" not in obj
        ):
            cube_bases[offset] = obj.get("bc")
        entries.append((p, placed, sc, offset, name in SOLID))

    def finish_body():
        if blocked or edits:
            for coord, entry in occupied.items():
                if entry[0] in blocked or entry[0] in edits:
                    occupied[coord] = None
        # MOD contacts have only been validated on the unscaled grid.
        affine_entries = (
            [entry for entry in entries if entry[0] not in mod_anchors]
            if edits and mod_anchors
            else entries
        )
        extended = extra_hidden(affine_entries, blocked, edits)
        for p, part, sc, at, cube in entries:
            if p in blocked:
                stats.overlapping_parts += 1
                continue
            stats.cubes += int(cube)
            stats.mod_parts += int(p in mod_anchors)
            stats.xml_parts += int(p in edits)
            stats.shaped_parts += int(not cube)
            if "," not in sc:
                continue
            stats.painted_cubes += int(cube)
            colors = sc.split(",")[1:]
            changed = more = 0
            if p not in edits:
                for i in hidden_indices(p, part, colors, occupied):
                    colors[i] = "x"
                    changed += 1
            for i in extended.get(p, ()):
                if colors[i] != "x":
                    colors[i] = "x"
                    changed += 1
                    more += 1
            candidate = (
                compact_cube(source, at, sc, cube_bases[at], colors)
                if at in cube_bases and any(c != "x" for c in colors)
                else None
            )
            if not changed and not candidate:
                continue
            span = attr_span(source, at, b"sc", sc)
            if span is None:
                continue
            new = sc.encode("ascii")
            if changed:
                empty = all(color == "x" for color in colors)
                if empty and at in keep_lists:
                    continue
                new = (
                    str(part.slots) + ("" if empty else "," + ",".join(colors))
                ).encode("ascii")
            saved = len(sc) - len(new)
            base_patch = None
            if candidate:
                shorter, patch, redundant = candidate
                extra = len(new) - len(shorter)
                if patch:
                    extra += patch[1] - patch[0] - len(patch[2])
                if extra > 0:
                    new, base_patch = shorter, patch
                    saved += extra
                    stats.redundant_faces += redundant
                    stats.rebased_cubes += int(patch is not None)
                    stats.compact_extra_bytes += extra
            if saved <= 0:
                continue
            sc_patch = (*span, new)
            if base_patch:
                patches.extend(sorted((base_patch, sc_patch)))
            else:
                patches.append(sc_patch)
            stats.changed_cubes += int(cube)
            stats.changed_shaped_parts += int(not cube)
            stats.cleared_faces += changed
            if p in mod_anchors:
                stats.changed_mod_parts += 1
                stats.cleared_mod_faces += changed
            stats.xml_contact_faces += more
            stats.collapsed_lists += int(b"," not in new)
            stats.saved_bytes += saved
        occupied.clear()
        entries.clear()
        blocked.clear()
        edits.clear()
        mod_anchors.clear()
        cube_bases.clear()
        keep_lists.clear()

    def end(tag):
        if (
            tag == "c"
            and stats.bodies - 1 not in excluded
            and tuple(stack) == COMPONENT
        ):
            collect()
        elif tag == "body" and tuple(stack) == COMPONENT[:-2]:
            finish_body()
        stack.pop()

    parser.StartElementHandler, parser.EndElementHandler = start, end
    try:
        parser.Parse(parse_bytes, True)
    finally:
        # The callbacks close over the parser and source buffer.
        parser.StartElementHandler = parser.EndElementHandler = None
    if not stats.bodies:
        raise ValueError("No vehicle bodies found")
    if not patches:
        return source, stats
    output = bytearray()
    cursor = 0
    for start_at, stop, replacement in patches:
        if start_at < cursor:
            raise ValueError("Unexpected edit ordering")
        output.extend(source[cursor:start_at])
        output.extend(replacement)
        cursor = stop
    output.extend(source[cursor:])
    if len(output) + stats.saved_bytes != len(source):
        raise ValueError("Size check failed")
    return bytes(output), stats


def reduce_vehicle(source, definitions, data, excluded_bodies=()):
    """Reduce paint directly from the input order without a physics search."""
    if not (definitions / "01_block.xml").is_file():
        raise ValueError(
            f"Stormworks definitionsフォルダが正しくありません: {definitions}"
        )
    basic = {}
    for name in (*BASIC_DEFINITION_IDS, "01_block_weight"):
        try:
            basic[name] = basic_part(definitions, name)
        except (OSError, ValueError, ET.ParseError, IndexError):
            # Only a subset of definitions may be available, especially on Web.
            continue
    mods = {}
    seen = set()
    for package in component_bin_files(source.with_suffix("")):
        record, part = inspect(package, definitions.parent.parent)
        key = record["id"]
        if key in seen or (definitions / (key + ".xml")).exists():
            basic.pop(key, None)
            mods.pop(key, None)
        elif part is not None:
            mods[key] = part
        seen.add(key)
    result, stats = optimize(
        data,
        basic,
        affine=True,
        mod_parts=mods,
        compact=True,
        excluded_bodies=excluded_bodies,
    )
    if not set(excluded_bodies).issubset(range(stats.bodies)):
        raise ValueError("Unknown Body index")
    return result, stats


@dataclass(frozen=True)
class PaintOutput:
    path: Path
    stats: Stats
    package: ComponentPackagePlan


def save_paint_copy(
    source,
    destination,
    definitions,
    *,
    excluded_bodies=(),
    source_sha256="",
    force=False,
    progress_callback=None,
):
    """Save only paint changes. Never reorder or interpret physics components."""

    def report(percent, message):
        if progress_callback:
            progress_callback(percent, message)

    source, destination, definitions = map(Path, (source, destination, definitions))
    if not source.is_file():
        raise FileNotFoundError(f"車両XMLが見つかりません: {source}")
    if destination.resolve() == source.resolve() or (
        destination.exists() and destination.samefile(source)
    ):
        raise ValueError("元の車両XMLとは別の保存先を選んでください")
    if destination.exists() and not force:
        raise FileExistsError(f"出力先は既に存在します: {destination}")
    if destination.suffix.lower() != ".xml":
        raise ValueError("Choose an XML file")
    report(5, "車両XMLを確認中…")
    data = source.read_bytes()
    if source_sha256 and sha256(data).hexdigest() != source_sha256:
        raise ValueError(
            "解析後に元の車両XMLが変更されました。もう一度解析してください"
        )
    report(20, "塗装データを削減中…")
    result, stats = reduce_vehicle(source, definitions, data, excluded_bodies)
    del data
    report(85, "塗装データのコピーを保存中…")
    # Keep even unrecognized packages beside the copy, without loading their scripts.
    root = destination.with_suffix("")
    copies = []
    for file in component_bin_files(source.with_suffix("")):
        target = root / file.name
        if file.is_symlink() or root.is_symlink() or target.is_symlink():
            raise ValueError("Linked component package")
        if target.exists() and file.read_bytes() != target.read_bytes():
            raise FileExistsError(f"Component BIN conflict: {target}")
        if not target.exists():
            copies.append((file, target))
    package = ComponentPackagePlan(root, tuple(copies))
    destination.parent.mkdir(parents=True, exist_ok=True)
    staged = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=str(destination.parent), delete=False
        ) as f:
            staged = Path(f.name)
            f.write(result)
        if staged.stat().st_size != stats.input_bytes - stats.saved_bytes:
            raise RuntimeError("Paint output size mismatch")
        install_component_package(package)
        os.replace(staged, destination)
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)
    report(100, "塗装データのコピーを保存しました")
    return PaintOutput(destination, stats, package)
