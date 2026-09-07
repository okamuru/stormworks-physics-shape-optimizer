"""Use the identical Rust merge evaluator through a WebAssembly bridge."""
from array import array
import spso_wasm
from swphysics.native_inputs import MAX_SAMPLE_STRIDE, NativeMergeError, prepare_native_input


class WasmPreparedEvaluator:
    def __init__(self, voxels, component_voxel_indices, trailing_voxel_indices,
                 voxel_planes, voxel_runtime_flags, allow_overlaps):
        self._handle = None
        data = prepare_native_input(voxels, component_voxel_indices,
                                    trailing_voxel_indices, voxel_planes, voxel_runtime_flags)
        self._handle = spso_wasm.create(
            data.positions, data.plane_values, data.plane_present,
            data.physics_shapes, data.voxel_sample_patterns, data.sample_counts,
            data.sample_offsets, MAX_SAMPLE_STRIDE, data.collision_thresholds,
            len(data.sample_counts), data.voxel_count, data.component_offsets,
            len(component_voxel_indices), data.expected_start, int(allow_overlaps))

    def score(self, order):
        if self._handle is None:
            raise NativeMergeError('WebAssembly evaluator is closed')
        return int(spso_wasm.score(self._handle, array('I', order)))

    def close(self):
        if self._handle is not None:
            spso_wasm.destroy(self._handle)
            self._handle = None

    def __del__(self):
        self.close()


def install():
    # Install before app_service/exact_optimizer import the public entrypoints.
    from swphysics import native_merge
    native_merge.create_native_prepared_evaluator = WasmPreparedEvaluator
    native_merge.native_backend_available = lambda: True
    native_merge.native_backend_status = lambda: 'rust_wasm_abi3'
