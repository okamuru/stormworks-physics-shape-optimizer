/** The C ABI and packed data are shared with the desktop build. */
export async function createWasmBridge(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports;
  if (x.swp_native_abi_version() !== 3)
    throw new Error('Incompatible SPSO WebAssembly ABI');
  const handles = new Map();
  let scores = 0;
  function copy(buffer, allocations) {
    const view = buffer.getBuffer ? buffer.getBuffer() : null;
    try {
      const data = view ? view.data : buffer;
      const bytes = new Uint8Array(
        data.buffer,
        data.byteOffset,
        data.byteLength,
      );
      const pointer = x.swp_wasm_alloc(bytes.length);
      if (!pointer) throw new Error('WebAssembly memory allocation failed');
      allocations.push([pointer, bytes.length]);
      new Uint8Array(x.memory.buffer, pointer, bytes.length).set(bytes);
      return pointer;
    } finally {
      view?.release();
    }
  }
  function freeAll(allocations) {
    for (const [pointer, size] of allocations) x.swp_wasm_free(pointer, size);
  }
  function read(pointer) {
    return new DataView(x.memory.buffer).getUint32(pointer, true);
  }
  return {
    create(
      positions,
      planes,
      present,
      shapes,
      patterns,
      counts,
      samples,
      stride,
      thresholds,
      patternCount,
      voxelCount,
      offsets,
      componentCount,
      trailing,
      overlap,
    ) {
      const allocations = [];
      try {
        const inputs = [
          positions,
          planes,
          present,
          shapes,
          patterns,
          counts,
          samples,
        ].map((a) => copy(a, allocations));
        const thresholdPointer = copy(thresholds, allocations);
        const offsetPointer = copy(offsets, allocations);
        const errorPointer = copy(new Uint32Array(1), allocations);
        const handle = x.swp_prepared_create(
          ...inputs,
          stride,
          thresholdPointer,
          patternCount,
          voxelCount,
          offsetPointer,
          componentCount,
          trailing,
          overlap,
          errorPointer,
        );
        if (!handle)
          throw new Error(
            `WebAssembly preparation error ${read(errorPointer)}`,
          );
        const order = x.swp_wasm_alloc(componentCount * 4);
        const result = x.swp_wasm_alloc(4);
        if (!order || !result) {
          if (order) x.swp_wasm_free(order, componentCount * 4);
          if (result) x.swp_wasm_free(result, 4);
          x.swp_prepared_destroy(handle);
          throw new Error('WebAssembly memory allocation failed');
        }
        handles.set(handle, { order, result, componentCount });
        return handle;
      } finally {
        freeAll(allocations);
      }
    },
    score(handle, input) {
      const state = handles.get(handle);
      if (!state) throw new Error('WebAssembly evaluator is closed');
      const view = input.getBuffer ? input.getBuffer() : null;
      try {
        const data = view ? view.data : input;
        if (data.byteLength !== state.componentCount * 4)
          throw new Error('Invalid component order length');
        new Uint8Array(x.memory.buffer, state.order, data.byteLength).set(
          new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        );
        const error = x.swp_prepared_score(
          handle,
          state.order,
          state.componentCount,
          state.result,
        );
        if (error) throw new Error(`WebAssembly evaluation error ${error}`);
        scores++;
        return read(state.result);
      } finally {
        view?.release();
      }
    },
    destroy(handle) {
      const state = handles.get(handle);
      if (!state) return;
      handles.delete(handle);
      x.swp_prepared_destroy(handle);
      x.swp_wasm_free(state.order, state.componentCount * 4);
      x.swp_wasm_free(state.result, 4);
    },
    stats() {
      return {
        scoreCalls: scores,
        liveHandles: handles.size,
        memoryBytes: x.memory.buffer.byteLength,
      };
    },
  };
}
