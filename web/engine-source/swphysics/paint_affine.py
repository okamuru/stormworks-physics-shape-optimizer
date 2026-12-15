"""Experimental v3 paint coverage for integer affine transforms in one Body.

Coordinates are eighths of a voxel. Use transformed points for planes, including
reflections and shears. Only explicitly supported opaque planar faces participate.
"""

import re
from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction
from itertools import product
from math import gcd

from swphysics.model import apply_matrix, multiply_matrices, transform_index_matrix

# In uncertain or expensive cases retain the original paint.
MAX_FRAGMENTS = 128
MAX_CANDIDATES = 96
MAX_TILES = 512


def cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def delta(a, b):
    return tuple(x - y for x, y in zip(a, b))


def edited_matrix(value, flip):
    if (
        not value
        or flip not in tuple("01234567")
        or not re.fullmatch(r"-?[0-9]{1,3}(?:,-?[0-9]{1,3}){8}", value)
    ):
        return None
    m = tuple(map(int, value.split(",")))
    # Direct reflections in r may invert winding. Neither discard paint from
    # those parts nor use them as occluders. A definition flip (t) is distinct.
    if max(map(abs, m)) > 127 or dot(m[:3], cross(m[3:6], m[6:])) <= 0:
        return None
    return multiply_matrices(m, transform_index_matrix(int(flip)))


def side(a, b, p):
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])


def hull(points):
    pts = sorted(set(points))

    def chain(seq):
        out = []
        for p in seq:
            while len(out) > 1 and side(out[-2], out[-1], p) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    return tuple(chain(pts) + chain(reversed(pts)))


def edges(poly):
    return zip(poly, poly[1:] + poly[:1])


def split(poly, a, b):
    """Split a convex CCW polygon along an oriented line without rounding."""
    inside, outside = [], []
    for p, q in edges(poly):
        s, t = side(a, b, p), side(a, b, q)
        if s >= 0:
            inside.append(p)
        if s <= 0:
            outside.append(p)
        if s * t < 0:
            u = Fraction(s, s - t)
            x = (p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1]))
            inside.append(x)
            outside.append(x)
    return inside, outside


def has_area(poly):
    return len(poly) >= 3 and any(side(poly[0], p, q) for p, q in edges(poly))


def covered(target, neighbors):
    # Subtract each cover from what remains. Duplicate covers cannot fill a gap.
    remaining = [target]
    for i, mask in enumerate(neighbors):
        if i >= MAX_CANDIDATES:
            return False
        if mask == target:
            return True
        fragments = []
        for piece in remaining:
            for a, b in edges(mask):
                piece, discard = split(piece, a, b)
                if has_area(discard):
                    fragments.append(discard)
                    if len(fragments) > MAX_FRAGMENTS:
                        return False
                if not has_area(piece):
                    break
        if not fragments:
            return True
        remaining = fragments
    return False


@dataclass(frozen=True)
class Surface:
    owner: tuple
    index: int
    plane: tuple
    sign: int
    polygon: tuple
    edited: bool
    painted: bool

    def tiles(self):
        # Broad phase in projected space. No iteration over the scaled volume.
        intervals = [range(min(v) // 16, max(v) // 16 + 1) for v in zip(*self.polygon)]
        if len(intervals[0]) * len(intervals[1]) > MAX_TILES:
            return ()
        return product(*intervals)


def surfaces(p, part, matrix, sc, edited):
    if not edited:
        matrix = (1, 0, 0, 0, 1, 0, 0, 0, 1)  # normal placements already rotated
    colors = sc.split(",")[1:]
    for f in part.faces:
        axis = next(i for i, v in enumerate(f.normal) if v)
        cols = (matrix[:3], matrix[3:6], matrix[6:])
        n = cross(cols[(axis + 1) % 3], cols[(axis + 2) % 3])
        g = gcd(*n)
        if not g:
            continue
        drop = max(range(3), key=lambda i: abs(n[i]))
        normal = tuple(x // g * (1 if n[drop] > 0 else -1) for x in n)
        direction = dot(normal, apply_matrix(matrix, f.normal))
        if not direction:
            continue
        center = apply_matrix(
            matrix, tuple(8 * x + 4 * y for x, y in zip(f.offset, f.normal))
        )
        center = tuple(8 * x + y for x, y in zip(p, center))
        corners = f.corners or [
            tuple(0 if i == axis else signs[i] * 4 for i in range(3))
            for signs in product((-1, 1), repeat=3)
            if signs[axis] == 1
        ]
        points = [
            tuple(
                v + c
                for i, (v, c) in enumerate(zip(apply_matrix(matrix, q), center))
                if i != drop
            )
            for q in corners
        ]
        poly = hull(points)
        if not has_area(poly):
            continue
        yield Surface(
            p,
            f.index,
            (normal, dot(center, normal)),
            1 if direction > 0 else -1,
            poly,
            edited,
            bool(colors and colors[f.index] != "x"),
        )


def extra_hidden(entries, blocked, edits):
    """Index edited faces first. Only project nearby grid faces on relevant planes."""
    result = defaultdict(set)
    if not edits:
        return result
    bins = defaultdict(list)
    candidates = []
    axes = set()
    for p, part, sc, _, _ in entries:
        if p in blocked or p not in edits:
            continue
        for f in surfaces(p, *edits[p], sc, True):
            tiles = list(f.tiles())
            if not tiles:
                continue
            n, d = f.plane
            if sum(map(abs, n)) == 1:
                axes.add((n.index(1), d))
            for tile in tiles:
                bins[f.plane, tile].append(f)
            if f.painted:
                candidates.append(f)
    if axes:
        relevant = defaultdict(set)
        for axis, d in axes:
            for offset in (-4, 4):
                if (d + offset) % 8 == 0:
                    relevant[axis].add((d + offset) // 8)
        for p, part, sc, _, _ in entries:
            if p in blocked or p in edits:
                continue
            if not any(
                p[axis] + c[axis] in vals
                for axis, vals in relevant.items()
                for c in part.cells
            ):
                continue
            for f in surfaces(p, part, None, sc, False):
                keep = False
                for tile in f.tiles():
                    group = bins.get((f.plane, tile))
                    if group is not None:
                        group.append(f)
                        keep = True
                if keep and f.painted:
                    candidates.append(f)
    for f in candidates:
        others = {}
        for tile in f.tiles():
            for other in bins.get((f.plane, tile), ()):
                if (
                    other.owner == f.owner
                    or f.sign == other.sign
                    or not (f.edited or other.edited)
                ):
                    continue
                others[other.owner, other.index] = other.polygon
                if len(others) > MAX_CANDIDATES:
                    break
            if len(others) > MAX_CANDIDATES:
                break
        if 0 < len(others) <= MAX_CANDIDATES and covered(f.polygon, others.values()):
            result[f.owner].add(f.index)
    return result
