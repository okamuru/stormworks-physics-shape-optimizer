import { createWasmBridge } from './wasm-bridge.mjs';

export async function createEngine({
  loadPyodide,
  indexURL,
  archive,
  wasm,
  onProgress = () => {},
}) {
  // Node-only compute tests use file URLs; browsers use the HTTPS URL unchanged.
  if (indexURL.startsWith('file:') && globalThis.process?.versions?.node) {
    const { fileURLToPath } = await import('node:url');
    indexURL = fileURLToPath(indexURL);
  }
  onProgress(0, '解析エンジンを準備中…');
  const [python, native] = await Promise.all([
    loadPyodide({ indexURL }),
    createWasmBridge(wasm),
  ]);
  python.unpackArchive(new Uint8Array(archive), 'zip', {
    extractDir: '/engine',
  });
  python.registerJsModule('spso_wasm', native);
  python.runPython("import sys; sys.path.insert(0, '/engine'); import web_api");
  const api = python.pyimport('web_api');
  function write(path, bytes) {
    python.FS.writeFile(path, new Uint8Array(bytes));
  }
  function safeName(name) {
    if (!name || /[/\\\0]/.test(name) || name === '.' || name === '..')
      throw new Error('Invalid file name');
    return name;
  }
  return {
    python,
    native,
    reset() {
      api.reset_work();
    },
    async definitions(files, archiveFile) {
      api.clear_definitions();
      let count;
      try {
        if (archiveFile) {
          write('/spso-data/definitions.zip', archiveFile);
          try {
            count = api.import_definitions_zip('/spso-data/definitions.zip');
          } finally {
            python.FS.unlink('/spso-data/definitions.zip');
          }
        } else {
          const names = new Set();
          for (const file of files) {
            const name = safeName(file.name);
            if (names.has(name))
              throw new Error('Duplicate definition filename: ' + name);
            names.add(name);
            write('/spso-data/definitions/' + name, file.data);
          }
          count = names.size;
        }
        if (
          !python.FS.analyzePath('/spso-data/definitions/01_block.xml').exists
        )
          throw new Error(
            '01_block.xmlがありません。rom/data/definitionsを選択してください。',
          );
        return Number(count);
      } catch (error) {
        api.clear_definitions();
        throw error;
      }
    },
    vehicle(name, bytes, packages = []) {
      safeName(name);
      api.reset_work();
      write('/spso-data/work/' + name, bytes);
      if (packages.length) {
        const dir = '/spso-data/work/' + name.replace(/\.xml$/i, '');
        python.FS.mkdirTree(dir);
        for (const file of packages)
          write(dir + '/' + safeName(file.name), file.data);
      }
    },
    demo() {
      api.make_demo();
    },
    analyze(name, mode = 'standard', demo = false, maxEvaluations = null) {
      if (!['standard', 'deep', 'thorough'].includes(mode))
        throw new Error('Invalid search mode');
      const args = [safeName(name), mode, onProgress, demo];
      if (maxEvaluations !== null) args.push(maxEvaluations);
      const result = JSON.parse(api.run_analysis(...args));
      result.engine = 'Rust / WebAssembly';
      result.runtime = {
        ...native.stats(),
        pythonMemoryBytes: python._module.HEAPU8.buffer.byteLength,
      };
      return result;
    },
    paint(name, excluded = []) {
      if (!Array.isArray(excluded) || !excluded.every(Number.isInteger))
        throw new Error('Invalid Body selection');
      const { path, saved, input } = JSON.parse(
        api.export_paint(safeName(name), JSON.stringify(excluded)),
      );
      return {
        name: path.split('/').at(-1),
        data: python.FS.readFile(path).slice(),
        saved,
        input,
      };
    },
    export(excluded = []) {
      if (!Array.isArray(excluded) || !excluded.every(Number.isInteger))
        throw new Error('Invalid Body selection');
      const path = api.export_copy(JSON.stringify(excluded));
      return {
        name: path.split('/').at(-1),
        data: python.FS.readFile(path).slice(),
      };
    },
  };
}
