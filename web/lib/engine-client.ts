import { assetUrl } from './asset-url';
export type FileData = { name: string; data: ArrayBuffer };
export type PhysicsMesh = {
  vertices: [number, number, number][];
  faces: number[][];
};
export type Body = {
  index: number;
  id: string;
  components: number;
  voxels: number;
  current: number;
  optimized: number | null;
  canOptimize: boolean;
  protectedBody: boolean;
  reason: string;
  fill: number;
  excludedComponents: number;
  flooderExcluded: boolean;
  evaluations: number;
  beforeMeshes: PhysicsMesh[];
  afterMeshes: PhysicsMesh[];
};
export type Analysis = {
  name: string;
  current: number;
  optimized: number | null;
  components: number;
  bodies: Body[];
  canOptimize: boolean;
  warnings: string[];
  seconds: number;
  engine: string;
  runtime: {
    scoreCalls: number;
    liveHandles: number;
    memoryBytes: number;
    pythonMemoryBytes: number;
  };
};

/** One independent worker: stopping also releases its Python and Rust memories. */
export class EngineClient {
  private worker: Worker | null = null;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  constructor(private progress: (percent: number, message: string) => void) {}
  request<T>(
    action: string,
    payload: Record<string, unknown> = {},
    transfer: Transferable[] = [],
  ): Promise<T> {
    if (!this.worker) {
      this.worker = new Worker(assetUrl('/engine-worker.mjs'), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        const task = this.pending.get(data.id);
        if (!task) return;
        if (data.event === 'progress') {
          this.progress(data.percent, data.message);
          return;
        }
        this.pending.delete(data.id);
        if (data.error) task.reject(new Error(data.error));
        else task.resolve(data.result);
      };
      this.worker.onerror = (event) => {
        this.stop(event.message || 'The analysis worker stopped unexpectedly.');
      };
      this.worker.onmessageerror = () =>
        this.stop('Could not receive analysis data.');
    }
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
      try {
        this.worker!.postMessage({ id, action, payload }, transfer);
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }
  stop(message = 'STOPPED') {
    this.worker?.terminate();
    this.worker = null;
    for (const task of this.pending.values()) task.reject(new Error(message));
    this.pending.clear();
  }
}

export async function fileData(files: File[]): Promise<FileData[]> {
  return Promise.all(
    files.map(async (file) => ({
      name: file.name,
      data: await file.arrayBuffer(),
    })),
  );
}

export async function definitionsCache(
  action: 'load' | 'save' | 'clear',
  files?: File[],
): Promise<File[] | null> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('spso-local-definitions', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(
        'files',
        action === 'load' ? 'readonly' : 'readwrite',
      );
      const store = tx.objectStore('files');
      const req =
        action === 'load'
          ? store.get('definitions')
          : action === 'save'
            ? store.put(files, 'definitions')
            : store.delete('definitions');
      tx.oncomplete = () => {
        db.close();
        resolve(action === 'load' ? req.result || null : null);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
