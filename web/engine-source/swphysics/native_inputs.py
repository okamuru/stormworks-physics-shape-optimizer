"""Shared packed input for the desktop and WebAssembly merge evaluators."""

from array import array
from dataclasses import dataclass
from typing import Sequence

from .model import WorldVoxel, apply_matrix
from .non_cube_data import NON_CUBE_COLLISION_THRESHOLDS, NON_CUBE_SAMPLE_POINTS_QUARTERS

MAX_SAMPLE_STRIDE = max(len(points) for points in NON_CUBE_SAMPLE_POINTS_QUARTERS.values())


class NativeMergeError(RuntimeError):
    pass


@dataclass(frozen=True)
class NativePreparedInput:
    positions: array
    plane_values: array
    plane_present: array
    physics_shapes: array
    voxel_sample_patterns: array
    sample_counts: array
    sample_offsets: array
    collision_thresholds: array
    component_offsets: array
    voxel_count: int
    expected_start: int


def prepare_native_input(
    voxels: Sequence[WorldVoxel],
    component_voxel_indices: Sequence[Sequence[int]],
    trailing_voxel_indices: Sequence[int],
    voxel_planes,
    voxel_runtime_flags: Sequence[int],
) -> NativePreparedInput:
    voxel_count = len(voxels)
    if len(voxel_planes) != voxel_count or len(voxel_runtime_flags) != voxel_count:
        raise NativeMergeError("native voxel metadata length mismatch")

    positions = array("i")
    plane_values = array("i")
    plane_present = array("B")
    physics_shapes = array("B")
    voxel_sample_patterns = array("I")
    pattern_by_key = {}
    patterns = []
    try:
        for index, voxel in enumerate(voxels):
            positions.extend(voxel.position)
            physics_shapes.append(voxel.physics_shape)
            plane = voxel_planes[index]
            if plane is None:
                plane_present.append(0)
                plane_values.extend((0, 0, 0, 0, 0, 0))
                samples = ()
                collision_threshold = 0
            else:
                plane_present.append(1)
                plane_values.extend(plane[0])
                plane_values.extend(plane[1])
                samples = NON_CUBE_SAMPLE_POINTS_QUARTERS[
                    voxel.physics_shape
                ]
                collision_threshold = NON_CUBE_COLLISION_THRESHOLDS[
                    voxel.physics_shape - 1
                ]
            transformed_samples = []
            runtime_flags = voxel_runtime_flags[index] & 7
            for sample in samples:
                rotated = list(apply_matrix(voxel.physics_rotation, sample))
                for axis in range(3):
                    if runtime_flags & (1 << axis):
                        rotated[axis] = -rotated[axis]
                transformed_samples.extend(rotated)
            pattern_key = (
                len(samples),
                tuple(transformed_samples),
                collision_threshold,
            )
            pattern_index = pattern_by_key.get(pattern_key)
            if pattern_index is None:
                pattern_index = len(patterns)
                pattern_by_key[pattern_key] = pattern_index
                patterns.append(pattern_key)
            voxel_sample_patterns.append(pattern_index)
    except (KeyError, OverflowError, TypeError, ValueError) as error:
        raise NativeMergeError(
            "could not marshal native voxel data: {}".format(error)
        ) from error

    sample_counts = array("B")
    sample_offsets = array("i")
    collision_thresholds = array("B")
    try:
        for sample_count, transformed_samples, collision_threshold in patterns:
            sample_counts.append(sample_count)
            sample_offsets.extend(transformed_samples)
            sample_offsets.extend(
                (0,) * (
                    MAX_SAMPLE_STRIDE * 3 - len(transformed_samples)
                )
            )
            collision_thresholds.append(collision_threshold)
    except (OverflowError, TypeError, ValueError) as error:
        raise NativeMergeError(
            "could not marshal native sample offsets: {}".format(error)
        ) from error

    component_offsets = array("I", (0,))
    expected_start = 0
    for indices in component_voxel_indices:
        indices = tuple(indices)
        if indices != tuple(range(expected_start, expected_start + len(indices))):
            raise NativeMergeError(
                "native prepared components must be contiguous"
            )
        expected_start += len(indices)
        component_offsets.append(expected_start)
    trailing = tuple(trailing_voxel_indices)
    if trailing != tuple(range(expected_start, voxel_count)):
        raise NativeMergeError("native trailing voxels must be contiguous")

    return NativePreparedInput(positions, plane_values, plane_present, physics_shapes, voxel_sample_patterns, sample_counts, sample_offsets, collision_thresholds, component_offsets, voxel_count, expected_start)

