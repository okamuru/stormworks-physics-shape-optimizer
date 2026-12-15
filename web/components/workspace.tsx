'use client';
/* Static export serves the original desktop logo without an image optimization server. */
/* eslint-disable @next/next/no-img-element */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { bugReportUrl } from '@/lib/bug-report';
import { assetUrl } from '@/lib/asset-url';
import { selectVehicleFiles, removeVehicleFile } from '@/lib/vehicle-files';
import { PhysicsPreview } from '@/components/physics-preview';
import {
  BodyManagementPanel,
  BodyManagementHelp,
} from '@/components/body-management-panel';
import { BodyPreviewLayout } from '@/components/body-preview-layout';
import {
  bodyManagerReducer,
  initialBodyHistory,
  bodyRows,
  canManageOptimization,
  optimizedCount,
  type BodyFilter,
  type BodySort,
} from '@/lib/body-management';
import {
  EngineClient,
  definitionsCache,
  fileData,
  type Analysis,
} from '@/lib/engine-client';
import {
  Paintbrush,
  Boxes,
  ArrowRight,
  FileCheck2,
  FolderOpen,
  Archive,
  Box,
  Bug,
  Maximize,
  Minimize,
  FileUp,
  Play,
  Square,
  Download,
  RotateCcw,
  ShieldCheck,
  ChevronDown,
  Layers,
  Check,
  X,
} from 'lucide-react';

import {
  analysisErrorMessage,
  missingDefinitionId,
} from '@/lib/analysis-error';

const fileLimit = 128 * 1024 * 1024,
  totalLimit = 256 * 1024 * 1024;

export default function Workspace() {
  const [language, setLanguage] = useState<'ja' | 'en'>('ja');
  const t = (ja: string, en: string) => (language === 'ja' ? ja : en);
  const [vehicle, setVehicle] = useState<File | null>(null),
    [packages, setPackages] = useState<File[]>([]);
  const [definitions, setDefinitions] = useState<File[]>([]),
    [remember, setRemember] = useState(false);
  const [paintTab, setPaintTab] = useState(false);
  const [mode, setMode] = useState('standard');
  const [paintResult, setPaintResult] = useState<
    | {
        saved: number;
        input: number;
        excluded: number[];
      }
    | undefined
  >(undefined);
  const [phase, setPhase] = useState<
    'idle' | 'loading' | 'running' | 'saving' | 'painting'
  >('idle');
  const [progress, setProgress] = useState({ percent: 0, message: '' });
  const [analysis, setAnalysis] = useState<Analysis | null>(null),
    [error, setError] = useState('');
  const [physicsError, setPhysicsError] = useState('');
  const [paintError, setPaintError] = useState('');
  const visibleError = error || (paintTab ? paintError : physicsError);
  const [logs, setLogs] = useState<string[]>([]);
  const [optimized, setOptimized] = useState(false),
    [management, setManagement] = useState(false);
  const [history, dispatch] = useReducer(
    bodyManagerReducer,
    undefined,
    initialBodyHistory,
  );
  const { selection } = history;
  const [hovered, setHovered] = useState<number | null>(null);
  const [ghost, setGhost] = useState(true),
    [ghostOpacity, setGhostOpacity] = useState(0.25),
    [idleOpacity, setIdleOpacity] = useState(1);
  const [filter, setFilter] = useState<BodyFilter>('all');
  const [sort, setSort] = useState<BodySort>('id'),
    [descending, setDescending] = useState(false);
  const [resetKey, setResetKey] = useState(0),
    [focusKey, setFocusKey] = useState(0);
  const xmlInput = useRef<HTMLInputElement>(null),
    defsInput = useRef<HTMLInputElement>(null),
    zipInput = useRef<HTMLInputElement>(null),
    binInput = useRef<HTMLInputElement>(null);
  const client = useRef<EngineClient | null>(null),
    generation = useRef({ value: 0 }),
    busy = useRef(false),
    alive = useRef(true),
    defsTouched = useRef(false);
  const pending = phase !== 'idle';
  const previewPanel = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  useEffect(() => {
    const sync = () =>
      setFullscreen(document.fullscreenElement === previewPanel.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const [theme, setTheme] = useState<'auto' | 'light' | 'dark'>('auto');
  const [preferencesReady, setPreferencesReady] = useState(false);
  useEffect(() => {
    let savedTheme: 'auto' | 'light' | 'dark' = 'auto';
    try {
      const saved = localStorage.getItem('spso-theme');
      if (saved === 'light' || saved === 'dark') savedTheme = saved;
    } catch {}
    queueMicrotask(() => {
      setTheme(savedTheme);
      setCanExpand(Boolean(document.fullscreenEnabled));
      setPreferencesReady(true);
    });
  }, []);
  useEffect(() => {
    if (!preferencesReady) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const dark = theme === 'dark' || (theme === 'auto' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    };
    applyTheme();
    media.addEventListener('change', applyTheme);
    try {
      localStorage.setItem('spso-theme', theme);
    } catch {}
    return () => media.removeEventListener('change', applyTheme);
  }, [theme, preferencesReady]);
  function pick(index: number | null, add: boolean, cycle = false) {
    if (!pending) dispatch({ type: 'pick', index, add, cycle });
  }
  function getClient() {
    if (!client.current)
      client.current = new EngineClient((percent, message) => {
        setProgress({ percent: Math.max(0, Math.min(100, percent)), message });
        setLogs((old) =>
          old.at(-1) === message ? old : [...old.slice(-199), message],
        );
      });
    return client.current;
  }
  useEffect(() => {
    alive.current = true;
    try {
      if (localStorage.getItem('spso-language') === 'en')
        queueMicrotask(() => {
          if (alive.current) setLanguage('en');
        });
    } catch {
      /* Storage is optional. */
    }
    definitionsCache('load')
      .then((files) => {
        if (alive.current && !defsTouched.current && files?.length) {
          setDefinitions(files);
          setRemember(true);
        }
      })
      .catch(() => {});
    // This is an imperative worker holder, not a rendered DOM ref. Stop the
    // newest worker, which can have been replaced since mounting.
    const workerHolder = client;
    const requestGeneration = generation.current;
    return () => {
      alive.current = false;
      requestGeneration.value++;
      workerHolder.current?.stop();
      workerHolder.current = null;
    };
  }, []);
  useEffect(() => {
    if (!preferencesReady) return;
    document.documentElement.lang = language;
    try {
      localStorage.setItem('spso-language', language);
    } catch {}
  }, [language, preferencesReady]);
  useEffect(() => {
    if (paintTab || !management || !analysis || pending) return;
    const listener = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey,
        key = event.key.toLowerCase();
      if (
        event.defaultPrevented ||
        event.repeat ||
        (event.target as HTMLElement).closest(
          'input,select,textarea,[contenteditable="true"]',
        ) ||
        (!mod &&
          (event.target as HTMLElement).closest(
            '[role="slider"],[role="checkbox"]',
          ))
      )
        return;
      const selected = [...selection.selected];
      const ids = analysis.bodies.map((body) => body.index);
      const eligible = analysis.bodies
        .filter(
          (body) =>
            canManageOptimization(body) && selection.selected.has(body.index),
        )
        .map((body) => body.index);
      if (mod && !event.altKey && key === 'a')
        dispatch({ type: 'select', ids });
      else if (mod && !event.altKey && key === 'z')
        dispatch({ type: event.shiftKey ? 'redo' : 'undo' });
      else if (mod && !event.altKey && key === 'y') dispatch({ type: 'redo' });
      else if (key === 'escape') dispatch({ type: 'select', ids: [] });
      else if (!mod && !event.altKey && key === 'f' && selected.length)
        setFocusKey((n) => n + 1);
      else if (!mod && key === 'h') {
        if (event.altKey) dispatch({ type: 'visibility', ids, visible: true });
        else if (selected.length)
          dispatch({
            type: 'visibility',
            ids: event.shiftKey
              ? ids.filter((id) => !selection.selected.has(id))
              : selected,
            visible: false,
          });
        else return;
      } else if (
        !mod &&
        !event.altKey &&
        key === ' ' &&
        eligible.length &&
        !(event.target as HTMLElement).closest('button,summary')
      ) {
        dispatch({
          type: 'optimization',
          ids: eligible,
          optimize: eligible.some((id) => selection.excluded.has(id)),
        });
      } else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [paintTab, management, analysis, pending, selection]);
  function clearResults() {
    setPaintResult(undefined);
    setPaintError('');
    setPhysicsError('');
    setAnalysis(null);
    setError('');
    setProgress({ percent: 0, message: '' });
    setLogs([]);
    setOptimized(false);
  }
  function chooseVehicle(file?: File) {
    if (busy.current || !file) return;
    if (!file.name.toLowerCase().endsWith('.xml')) {
      setError(t('車両XMLを選択してください。', 'Select a vehicle XML file.'));
      return;
    }
    if (file.size > fileLimit) {
      setError(
        t(
          'Web試作版のXML上限は128 MiBです。大型ファイルはデスクトップ版をご利用ください。',
          'This Web preview accepts XML files up to 128 MiB. Use the desktop app for larger files.',
        ),
      );
      return;
    }
    setVehicle(file);
    setPackages([]);
    clearResults();
  }
  function chooseVehicleDrop(files: File[], binsOnly = false) {
    if (busy.current || !files.length) return;
    try {
      const next = selectVehicleFiles(files, vehicle, packages, binsOnly);
      setVehicle(next.vehicle);
      setPackages(next.packages);
      clearResults();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      const messages: Record<string, string> = {
        NO_FILES: t(
          'XMLまたはBINファイルを選択してください。',
          'Choose XML or BIN files.',
        ),
        FILE_TYPE: t(
          binsOnly
            ? 'BINファイルを選択してください。'
            : '車両XMLとBINファイルをドロップしてください。',
          binsOnly
            ? 'Choose BIN files.'
            : 'Drop a vehicle XML and/or BIN files.',
        ),
        MULTIPLE_XML: t(
          '車両XMLは一度に1つ選択してください。',
          'Select only one vehicle XML at a time.',
        ),
        VEHICLE_REQUIRED: t(
          '先に車両XMLを選ぶか、XMLとBINを一緒にドロップしてください。',
          'Select a vehicle XML first, or drop the XML and BINs together.',
        ),
        XML_SIZE: t(
          '車両XMLの上限は128 MiBです。',
          'Vehicle XML: maximum 128 MiB.',
        ),
        BIN_SIZE: t(
          'BINの合計上限は256 MiBです。',
          'BIN files: maximum 256 MiB in total.',
        ),
        DUPLICATE_BIN: t(
          '同名のBINが複数あります。車両に対応するBINだけを選択してください。',
          'Duplicate BIN names. Select only the BINs belonging to this vehicle.',
        ),
      };
      setError(
        messages[code] ??
          t('ファイルを読み込めませんでした。', 'Could not load the files.'),
      );
    }
  }
  function removeAttachment(binName?: string) {
    if (busy.current) return;
    const next = removeVehicleFile(vehicle, packages, binName);
    setVehicle(next.vehicle);
    setPackages(next.packages);
    clearResults();
    if (xmlInput.current) xmlInput.current.value = '';
    if (binInput.current) binInput.current.value = '';
  }
  async function chooseDefinitions(files: File[]) {
    if (busy.current || !files.length) return;
    defsTouched.current = true;
    const list = files.filter(
      (file) => !file.name.startsWith('._') && /\.(xml|zip)$/i.test(file.name),
    );
    if (
      !list.length ||
      (list.length !== 1 && list.some((file) => /\.zip$/i.test(file.name)))
    ) {
      setError(
        t(
          'Definitionsフォルダ、またはそのZIPを選択してください。',
          'Choose the Definitions folder or a ZIP containing it.',
        ),
      );
      return;
    }
    if (list.reduce((sum, file) => sum + file.size, 0) > totalLimit) {
      setError('Definitions: maximum 256 MiB.');
      return;
    }
    setDefinitions(list);
    clearResults();
    if (remember)
      try {
        await definitionsCache('save', list);
      } catch {
        setError(
          t(
            'ブラウザへの記憶に失敗しました。今回の読み込みには利用できます。',
            'Could not cache Definitions. You can still use them for this session.',
          ),
        );
      }
  }
  async function prepareVehicle(
    engine: EngineClient,
    ticket: number,
    demo = false,
  ) {
    if (!demo) {
      setProgress({
        percent: 0,
        message: t(
          'Definitionsを端末内へ読み込み中…',
          'Reading local Definitions…',
        ),
      });
      const files = await fileData(definitions);
      if (ticket !== generation.current.value) return null;
      const payload =
        files.length === 1 && /\.zip$/i.test(files[0].name)
          ? { archive: files[0].data }
          : { files };
      await engine.request(
        'definitions',
        payload,
        files.map((file) => file.data),
      );
    }
    const source = demo ? null : await vehicle!.arrayBuffer(),
      bin = demo ? [] : await fileData(packages);
    if (ticket !== generation.current.value) return null;
    return {
      source,
      bin,
      transfer: source ? [source, ...bin.map((file) => file.data)] : [],
    };
  }
  async function analyze(demo = false) {
    if (busy.current) throw new Error('BUSY');
    if (!demo && (!vehicle || !definitions.length)) {
      setError(
        t(
          '車両XMLとDefinitionsを選択してください。',
          'Select a vehicle XML and Definitions first.',
        ),
      );
      return;
    }
    busy.current = true;
    const ticket = ++generation.current.value;
    setPaintTab(false);
    setPhase('loading');
    if (demo) setPaintResult(undefined);
    setPhysicsError('');
    setError('');
    setAnalysis(null);
    setLogs([]);
    setProgress({
      percent: 0,
      message: t(
        '初回は約12 MBのエンジンを読み込みます…',
        'Loading the engine (about 12 MB on first use)…',
      ),
    });
    const engine = getClient();
    try {
      await engine.request('init');
      if (ticket !== generation.current.value) return;
      const input = await prepareVehicle(engine, ticket, demo);
      if (!input) return;
      const { source, bin, transfer } = input;
      setPhase('running');
      const result = await engine.request<Analysis>(
        'analyze',
        { demo, name: vehicle?.name, data: source, packages: bin, mode },
        transfer,
      );
      if (ticket !== generation.current.value) return;
      setAnalysis(result);
      dispatch({ type: 'reset' });
      setHovered(null);
      setFilter('all');
      setOptimized(false);
      setProgress({
        percent: 100,
        message: t(
          `解析完了 · ${result.seconds.toFixed(1)}秒`,
          `Complete · ${result.seconds.toFixed(1)} seconds`,
        ),
      });
      return {
        name: result.name,
        current: result.current,
        optimized: result.optimized,
        bodies: result.bodies.length,
      };
    } catch (err) {
      if (ticket !== generation.current.value) return;
      setPhysicsError(String((err as Error).message));
      engine.stop();
      client.current = null;
    } finally {
      if (ticket === generation.current.value) {
        busy.current = false;
        setPhase('idle');
      }
    }
  }
  function stop() {
    generation.current.value++;
    client.current?.stop();
    client.current = null;
    busy.current = false;
    setPhase('idle');
    setPhysicsError('');
    setAnalysis(null);
    setError('');
    setProgress({
      percent: 0,
      message: t(
        '停止しました。解析用メモリを解放しました。',
        'Stopped. The analysis worker and its memory have been released.',
      ),
    });
  }
  async function save(paintOnly = false) {
    if (busy.current) return;
    if (
      paintOnly
        ? !analysis && (!vehicle || !definitions.length)
        : !analysis?.canOptimize
    )
      return;
    busy.current = true;
    setPhase(paintOnly ? 'painting' : 'saving');
    const setSaveError = paintOnly ? setPaintError : setPhysicsError;
    setSaveError('');
    if (paintOnly) setPaintResult(undefined);
    setError('');
    const ticket = generation.current.value;
    const engine = getClient();
    type Copy = { name: string; data: Uint8Array };
    try {
      const excluded = analysis ? [...selection.excluded] : [];
      let output: Copy;
      if (paintOnly) {
        let payload: Record<string, unknown> = {
          name: analysis?.name,
          excluded,
        };
        let transfer: Transferable[] = [];
        if (!analysis) {
          setProgress({ percent: 0, message: '' });
          const input = await prepareVehicle(engine, ticket);
          if (!input) return;
          payload = {
            name: vehicle!.name,
            data: input.source,
            packages: input.bin,
            excluded,
          };
          transfer = input.transfer;
        }
        const result = await engine.request<
          Copy & { saved: number; input: number }
        >('paint', payload, transfer);
        if (ticket !== generation.current.value) return;
        setPaintResult({ saved: result.saved, input: result.input, excluded });
        output = result;
      } else {
        output = await engine.request<Copy>('export', { excluded });
      }
      if (ticket !== generation.current.value) return;
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(output.data)], {
          type: output.name.endsWith('.zip')
            ? 'application/zip'
            : 'application/xml',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = output.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      if (ticket === generation.current.value) {
        setSaveError(String((err as Error).message));
      }
    } finally {
      if (ticket === generation.current.value) {
        if (paintOnly && !analysis) setProgress({ percent: 0, message: '' });
        busy.current = false;
        setPhase('idle');
      }
    }
  }
  const actions = useRef({ analyze, stop, analysis, phase, selection });
  useLayoutEffect(() => {
    actions.current = { analyze, stop, analysis, phase, selection };
  });
  useEffect(() => {
    type Tool = {
      name: string;
      description: string;
      inputSchema: object;
      annotations: object;
      execute: (input: unknown) => unknown;
    };
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: Tool,
            options: { signal: AbortSignal },
          ) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const controller = new AbortController(),
      schema = { type: 'object', properties: {}, additionalProperties: false };
    const validate = (input: unknown) => {
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).length
      )
        throw new Error('Expected an empty object');
    };
    const tools: Tool[] = [
      {
        name: 'spso_read_status',
        description:
          'Read analysis status and shape totals. Does not read or send file contents.',
        inputSchema: schema,
        annotations: { readOnlyHint: true, untrustedContentHint: true },
        execute(input) {
          validate(input);
          const a = actions.current;
          return {
            phase: a.phase,
            name: a.analysis?.name,
            current: a.analysis?.current,
            optimized: a.analysis?.canOptimize
              ? a.analysis.bodies.reduce(
                  (sum, body) =>
                    sum +
                    (a.selection.excluded.has(body.index)
                      ? body.current
                      : (body.optimized ?? body.current)),
                  0,
                )
              : null,
            excludedBodies: [...a.selection.excluded],
          };
        },
      },
      {
        name: 'spso_analyze_selected_vehicle',
        description:
          'Analyze the vehicle and Definitions already selected by the user, locally. Does not save or upload files.',
        inputSchema: schema,
        annotations: { readOnlyHint: false, untrustedContentHint: true },
        async execute(input) {
          validate(input);
          const result = await actions.current.analyze();
          if (!result)
            throw new Error(
              'Analysis was not completed. Check file selection or the visible error.',
            );
          return result;
        },
      },
      {
        name: 'spso_stop_analysis',
        description:
          'Stop the current local analysis and discard its incomplete result.',
        inputSchema: schema,
        annotations: { readOnlyHint: false, untrustedContentHint: false },
        execute(input) {
          validate(input);
          actions.current.stop();
          return { stopped: true };
        },
      },
    ];
    for (const tool of tools)
      try {
        Promise.resolve(
          context.registerTool(tool, { signal: controller.signal }),
        ).catch(() => {});
      } catch {}
    return () => controller.abort();
  }, []);
  const rows = useMemo(
    () => bodyRows(analysis?.bodies || [], selection, filter, sort, descending),
    [analysis, selection, filter, sort, descending],
  );
  const selectedBodies =
    analysis?.bodies.filter((body) => selection.selected.has(body.index)) || [];
  const selectedCurrent = selectedBodies.reduce(
    (sum, body) => sum + body.current,
    0,
  );
  const selectedAfter = selectedBodies.reduce(
    (sum, body) => sum + optimizedCount(body, selection),
    0,
  );
  const after = analysis?.canOptimize
    ? analysis.bodies.reduce(
        (sum, body) =>
          sum +
          (selection.excluded.has(body.index)
            ? body.current
            : (body.optimized ?? body.current)),
        0,
      )
    : null;
  const partial = analysis?.bodies.some(
    (body) => body.excludedComponents || body.flooderExcluded,
  );
  const reduction =
    analysis && after !== null ? analysis.current - after : null;

  const titlePhysics = t('フィジックス削減', 'Physics optimization');
  const titlePaint = t('塗装データ削減', 'Paint cleanup');
  const paintReady = !!(analysis || (vehicle && definitions.length));
  const paintName = analysis?.name || vehicle?.name || 'Vehicle.xml';
  const paintResultMatches =
    paintResult &&
    (analysis
      ? paintResult.excluded.length === selection.excluded.size &&
        paintResult.excluded.every((id) => selection.excluded.has(id))
      : paintResult.excluded.length === 0);
  const toolTabs = (
    <div
      className="tool-tabs"
      role="tablist"
      tabIndex={-1}
      aria-label={t('処理を選択', 'Choose an operation')}
      onKeyDown={(event) => {
        if (
          pending ||
          !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)
        )
          return;
        event.preventDefault();
        const next = event.key === 'End' || (event.key !== 'Home' && !paintTab);
        setPaintTab(next);
        document.getElementById(next ? 'paint-tab' : 'physics-tab')?.focus();
      }}
    >
      <button
        type="button"
        role="tab"
        id="physics-tab"
        aria-controls="physics-panel"
        aria-selected={!paintTab}
        tabIndex={paintTab ? -1 : 0}
        disabled={pending}
        onClick={() => setPaintTab(false)}
      >
        <Boxes size={20} />
        {titlePhysics}
      </button>
      <button
        type="button"
        role="tab"
        id="paint-tab"
        aria-controls="paint-panel"
        aria-selected={paintTab}
        tabIndex={paintTab ? 0 : -1}
        disabled={pending}
        onClick={() => setPaintTab(true)}
      >
        <Paintbrush size={20} />
        {titlePaint}
        <span className="new-label" lang="en">
          New
        </span>
      </button>
    </div>
  );
  const physicsControls = (
    <div className="tool physics">
      <div className="tool-title">
        <span>
          <Boxes />
        </span>
        <div>
          <h3>{titlePhysics}</h3>
          <p>
            {t(
              'ブロック順を変えてShape数を削減',
              'Reorder blocks to reduce Physics Shapes.',
            )}
          </p>
        </div>
      </div>
      <div className="tool-actions">
        <label className="field-label">
          <select
            aria-label={t('探索モード', 'Search mode')}
            value={mode}
            disabled={pending}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="standard">
              {t('標準 · 64評価', 'Standard · 64 evaluations')}
            </option>
            <option value="deep">
              {t('深掘り · 最大3段階', 'Deep · up to 3 stages')}
            </option>
            <option value="thorough">
              {t('徹底 · 最大6段階', 'Thorough · up to 6 stages')}
            </option>
          </select>
        </label>
        {pending && phase !== 'saving' && phase !== 'painting' ? (
          <Button variant="destructive" onClick={stop}>
            <Square />
            {t('停止', 'Stop')}
          </Button>
        ) : (
          <Button
            className="act"
            disabled={pending || !vehicle || !definitions.length}
            onClick={() => void analyze()}
          >
            <Play />
            {t('解析を開始', 'Analyze')}
          </Button>
        )}
      </div>
    </div>
  );
  const paintControls = (
    <div
      role="tabpanel"
      id="paint-panel"
      aria-labelledby="paint-tab"
      hidden={!paintTab}
    >
      <div className="tool paint">
        <div className="paint-explain">
          <h3>
            {t('塗装だけを整理したコピーを作成', 'Create a paint-only copy')}
          </h3>
          <p>
            {t(
              '同じBody内で隠れた面の塗装を省き、単色の立方体の色指定をまとめます。',
              'Remove hidden paint within each Body and combine uniform cube colors.',
            )}
          </p>
          {analysis && selection.excluded.size > 0 && (
            <p>
              {t(
                `手動で除外した${selection.excluded.size} Bodyの塗装は保持します。`,
                `Paint is preserved on ${selection.excluded.size} excluded Bodies.`,
              )}
            </p>
          )}
          <div className="file-flow">
            <span>{paintName}</span>
            <ArrowRight />
            <span>
              {paintName.replace(/\.xml$/i, '')}_paint.
              {packages.length ? 'zip' : 'xml'}
            </span>
          </div>
          {!paintReady && (
            <p>
              {t(
                '車両XMLとブロック定義を選んでください。',
                'Select your XML and definitions.',
              )}
            </p>
          )}
        </div>
        <div className="tool-actions">
          <small>{t('物理解析は不要', 'No physics analysis')}</small>
          <Button
            className="act"
            disabled={pending || !paintReady}
            onClick={() => void save(true)}
          >
            <Download />
            {phase === 'painting'
              ? t('削減中…', 'Reducing…')
              : t('塗装だけ削減して保存', 'Save paint-only copy')}
          </Button>
        </div>
      </div>
      <div className="paint-foot">
        {t(
          '塗装削減後に部品を外すと、隠れていた面の色が変わる場合があります。',
          'Removing parts later may reveal a different color underneath.',
        )}
      </div>
    </div>
  );
  return (
    <main className="spso-app">
      <header className="topbar">
        <div className="brand">
          <img
            className="brand-logo"
            src={assetUrl('/spso-logo.png')}
            width={36}
            height={36}
            alt=""
          />
          <h1>Stormworks Physics Shape Optimizer</h1>
          <span>WEB · V1.2.0 ALPHA</span>
        </div>
        <div className="header-actions">
          <a
            className={buttonVariants({ variant: 'outline' })}
            href={bugReportUrl(language)}
            aria-label={t('バグ報告', 'Report a bug')}
            target="_blank"
            rel="noopener noreferrer"
            title={t(
              'GitHubでバグを報告（新しいタブ）',
              'Report a bug on GitHub (new tab)',
            )}
          >
            <Bug size={15} /> <span>{t('バグ報告', 'Report a bug')}</span>
          </a>
          <span className="local-badge">
            <ShieldCheck size={16} />
            {t('端末内で処理', 'Local processing')}
          </span>
          <label className="language-setting">
            <span>Language</span>
            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'ja' | 'en')}
            >
              <option value="ja">日本語</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="language-setting">
            <span>{t('配色', 'Theme')}</span>
            <select
              value={theme}
              disabled={!preferencesReady}
              onChange={(event) =>
                setTheme(event.target.value as 'auto' | 'light' | 'dark')
              }
            >
              <option value="auto">{t('自動', 'Auto')}</option>
              <option value="light">{t('ライト', 'Light')}</option>
              <option value="dark">{t('ダーク', 'Dark')}</option>
            </select>
          </label>
        </div>
      </header>
      <div className="workspace">
        <aside className="sidebar">
          <section>
            <h2>
              <span className="step-number">
                {vehicle ? <Check size={15} /> : 1}
              </span>
              {t('車両ファイル', 'Vehicle file')}
            </h2>
            <div
              className={vehicle ? 'dropzone attached' : 'dropzone'}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                chooseVehicleDrop(Array.from(e.dataTransfer.files));
              }}
            >
              <FileUp size={23} />
              <p>
                {vehicle?.name ||
                  t(
                    '車両XML・BINをドロップ',
                    'Drop vehicle XML / BIN files here',
                  )}
              </p>
              {vehicle && (
                <span className="muted">
                  {(vehicle.size / 1024 / 1024).toFixed(2)} MB
                </span>
              )}
              {packages.length > 0 && (
                <span className="file-status">{packages.length} BIN</span>
              )}
              <div className="button-row">
                <Button
                  variant="outline"
                  onClick={() => xmlInput.current?.click()}
                  disabled={pending}
                >
                  {t('XMLを選択', 'Choose XML')}
                </Button>
                {vehicle && (
                  <Button
                    variant="ghost"
                    disabled={pending}
                    onClick={() => removeAttachment()}
                  >
                    <X size={14} />
                    {packages.length
                      ? t('XML・BINを解除', 'Clear XML & BINs')
                      : t('解除', 'Clear')}
                  </Button>
                )}
              </div>
            </div>
            <input
              hidden
              ref={xmlInput}
              type="file"
              accept=".xml"
              onChange={(e) => {
                chooseVehicle(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {packages.length > 0 && (
              <ul
                className="attachment-list"
                aria-label={t('選択中のBIN', 'Selected BIN files')}
              >
                {packages.map((file) => (
                  <li key={file.name}>
                    <span>
                      <span className="attachment-name">{file.name}</span>
                      <small className="muted">
                        {(file.size / 1024).toFixed(1)} KiB
                      </small>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={pending}
                      aria-label={t(
                        `${file.name}を解除`,
                        `Remove ${file.name}`,
                      )}
                      title={t(
                        '読み込みを解除（元ファイルは残ります）',
                        'Remove attachment (original file is kept)',
                      )}
                      onClick={() => removeAttachment(file.name)}
                    >
                      <X size={16} />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <details>
              <summary>
                {t(
                  'Component MODのBINがある場合',
                  'Using custom component BINs?',
                )}
                <ChevronDown size={14} />
              </summary>
              <p className="muted">
                {t(
                  '車両XMLと同名のフォルダにあるBINを追加してください。上の欄か下の欄へドロップできます。同名BINは置き換えます。',
                  'Add BIN files from the folder matching the vehicle XML name. Drop them above or below. Matching BIN names are replaced.',
                )}
              </p>
              <div
                className="dropzone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  chooseVehicleDrop(Array.from(e.dataTransfer.files), true);
                }}
              >
                <p>{t('BINファイルをドロップ', 'Drop BIN files here')}</p>
                <Button
                  variant="outline"
                  disabled={pending || !vehicle}
                  onClick={() => binInput.current?.click()}
                >
                  {packages.length
                    ? `${packages.length} BIN`
                    : t('BINを追加', 'Add BIN files')}
                </Button>
              </div>
              <input
                hidden
                ref={binInput}
                type="file"
                multiple
                accept=".bin"
                onChange={(e) => {
                  chooseVehicleDrop(Array.from(e.target.files || []), true);
                  e.target.value = '';
                }}
              />
            </details>
          </section>
          <section>
            <h2>
              <span className="step-number">
                {definitions.length ? <Check size={15} /> : 2}
              </span>
              {t('ブロック定義', 'Block Definitions')}
            </h2>
            {!definitions.length && <code>rom/data/definitions</code>}
            <div className="button-row">
              <Button
                variant="outline"
                onClick={() => defsInput.current?.click()}
                disabled={pending}
              >
                <FolderOpen />
                {t('フォルダ', 'Folder')}
              </Button>
              <Button
                variant="outline"
                onClick={() => zipInput.current?.click()}
                disabled={pending}
              >
                <Archive /> ZIP
              </Button>
            </div>
            <input
              hidden
              ref={defsInput}
              type="file"
              multiple
              {...{ webkitdirectory: '' }}
              onChange={(e) => {
                void chooseDefinitions(Array.from(e.target.files || []));
                e.target.value = '';
              }}
            />
            <input
              hidden
              ref={zipInput}
              type="file"
              accept=".zip"
              onChange={(e) => {
                void chooseDefinitions(Array.from(e.target.files || []));
                e.target.value = '';
              }}
            />
            {definitions.length > 0 && (
              <p className="file-status">
                <Check size={15} />
                {definitions.length === 1
                  ? definitions[0].name
                  : `${definitions.length} XML`}
              </p>
            )}
            <label className="check-label">
              <input
                type="checkbox"
                checked={remember}
                disabled={pending}
                onChange={async (e) => {
                  const checked = e.target.checked;
                  defsTouched.current = true;
                  setRemember(checked);
                  try {
                    await definitionsCache(
                      checked ? 'save' : 'clear',
                      definitions,
                    );
                  } catch {
                    setError(
                      t(
                        'Definitionsをブラウザに記憶できませんでした。',
                        'Could not update the browser cache.',
                      ),
                    );
                  }
                }}
              />
              {t(
                'Definitionsをこのブラウザに記憶',
                'Remember Definitions in this browser',
              )}
            </label>
            <details>
              <summary>
                {t(
                  'フォルダの場所・読み込みについて',
                  'Folder location & file access',
                )}
                <ChevronDown size={14} />
              </summary>
              <p className="muted">
                Windows: Steam →
                steamapps/common/Stormworks/rom/data/definitions
              </p>
              <p className="muted">
                macOS: stormworks.app → Contents/Resources/rom/data/definitions
              </p>
              <p className="muted">
                {t(
                  'macOSで.app内を選べない場合は、Definitionsを別の場所へコピーするかZIPにして選択してください。フォルダ選択時の「アップロード」という表示はブラウザの文言です。このツールはサーバーに送信しません。ゲーム更新後は選び直してください。',
                  'If macOS cannot select inside the .app, copy Definitions elsewhere or ZIP the folder. A browser may label folder selection “Upload”; this tool does not send these files to a server. Reselect after game updates.',
                )}
              </p>
            </details>
          </section>
        </aside>
        <footer className="workspace-footer">
          IrisNuiYaMa_164 ·{' '}
          <a href={assetUrl('/LICENSE.txt')} target="_blank" rel="noreferrer">
            GPL-3.0
          </a>
          <a href={assetUrl('/source.zip')} download="spso-web-source.zip">
            {t('Web版ソース', 'Web source')}
          </a>
          <nav
            className="community-links"
            aria-label={t('コミュニティ', 'Community')}
          >
            <a
              href="https://github.com/okamuru/stormworks-physics-shape-optimizer"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub
            </a>
            <a
              href="https://discord.gg/XbacMcvGut"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('コミュニティDiscord', 'Community Discord')}
            </a>
          </nav>
          <p className="muted">
            {t(
              'アクセス数・表示性能の統計をCloudflare Web Analyticsに送信します。ビークル、Definitions、解析結果は送信しません。',
              'Usage and page performance metrics are sent to Cloudflare Web Analytics. Vehicles, Definitions, and analysis results are not sent.',
            )}{' '}
            <a
              href="https://developers.cloudflare.com/web-analytics/data-metrics/data-origin-and-collection/"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('詳細', 'Details')}
            </a>
          </p>
          {t('非公式ツール', 'Unofficial tool')}
        </footer>
        <section className="main-panel">
          <div className="workspace-heading">
            <div>
              <h2>
                {analysis?.name ||
                  vehicle?.name ||
                  t('ビークルの最適化', 'Vehicle optimization')}
              </h2>
            </div>
            {analysis && !paintTab && (
              <Button
                size="lg"
                disabled={pending || !analysis?.canOptimize}
                onClick={() => void save()}
              >
                <Download />
                {t(
                  phase === 'saving' ? '保存中…' : '最適化コピーを保存',
                  phase === 'saving' ? 'Saving…' : 'Save optimized copy',
                )}
              </Button>
            )}
          </div>
          {toolTabs}
          {visibleError && (
            <div className="error-panel" role="alert">
              <strong>
                {t('処理できませんでした', 'Could not complete this operation')}
              </strong>
              <pre>{analysisErrorMessage(visibleError, language)}</pre>
              {missingDefinitionId(visibleError) && (
                <details>
                  <summary>{t('技術的な詳細', 'Technical details')}</summary>
                  <pre>{visibleError}</pre>
                </details>
              )}
              <p>
                {t(
                  'ファイルの内容は変更されていません。',
                  'Your original files have not been changed.',
                )}
              </p>
            </div>
          )}

          {paintControls}
          {paintTab && paintResult && paintResultMatches && (
            <output className="paint-success">
              <FileCheck2 size={20} />
              <span>
                <b>{t('塗装データ削減後のXML', 'Paint-only XML')}</b>{' '}
                {paintResult.input.toLocaleString()} B →{' '}
                {(paintResult.input - paintResult.saved).toLocaleString()} B
              </span>
              <strong>
                {paintResult.saved === 0
                  ? t('変更なし（0 B）', 'Unchanged (0 B)')
                  : `−${paintResult.saved.toLocaleString()} B (${((100 * paintResult.saved) / paintResult.input).toFixed(2)}%)`}
              </strong>
            </output>
          )}
          <div
            role="tabpanel"
            id="physics-panel"
            aria-labelledby="physics-tab"
            hidden={paintTab}
          >
            {physicsControls}
            {analysis && (
              <div className="metrics">
                {[
                  [t('現在の予測Shape', 'Shapes before'), analysis?.current],
                  [t('最適化後の予測Shape', 'Shapes after'), after],
                  [t('予測削減数', 'Predicted reduction'), reduction],
                  [t('Component数', 'Components'), analysis?.components],
                ].map(([label, value], index) => (
                  <div className="metric" key={index}>
                    <span>{label}</span>
                    <strong>
                      {value == null ? '—' : Number(value).toLocaleString()}
                      {partial && index < 2 && value != null && (
                        <small> + ?</small>
                      )}
                      {index === 2 &&
                        reduction !== null &&
                        !partial &&
                        !!analysis?.current && (
                          <small>
                            {((100 * reduction) / analysis.current).toFixed(1)}%
                          </small>
                        )}
                    </strong>
                  </div>
                ))}
              </div>
            )}
            {!analysis &&
              !visibleError &&
              phase !== 'painting' &&
              (pending || progress.message) && (
                <output className="progress-box" aria-live="polite">
                  <div>
                    <span>
                      {language === 'en' && /[ぁ-龠]/.test(progress.message)
                        ? phase === 'idle'
                          ? 'Stopped'
                          : phase === 'loading'
                            ? 'Preparing local engine'
                            : 'Analyzing vehicle'
                        : progress.message}
                    </span>
                    <strong>{progress.percent}%</strong>
                  </div>
                  <progress max={100} value={progress.percent} />
                </output>
              )}
            {analysis && (
              <p className="result-summary">
                <output>
                  {t(
                    `解析完了 · ${analysis.seconds.toFixed(1)}秒`,
                    `Complete · ${analysis.seconds.toFixed(1)} s`,
                  )}
                  {(partial || after === null) &&
                    t(' · 一部予測対象外', ' · Partial prediction')}
                </output>
                <span>
                  {analysis.bodies.length}{' '}
                  {analysis.bodies.length === 1 ? 'Body' : 'Bodies'}
                  {selection.excluded.size > 0
                    ? ` · ${selection.excluded.size} ${t('Bodyを除外', 'Bodies excluded')}`
                    : ''}
                </span>
              </p>
            )}
            <div className="preview-panel" ref={previewPanel}>
              <div className="preview-toolbar">
                <div className="view-tabs">
                  <button
                    disabled={!analysis}
                    aria-pressed={!management}
                    onClick={() => {
                      setManagement(false);
                      setHovered(null);
                    }}
                  >
                    <Box size={15} />
                    {t('3Dプレビュー', '3D preview')}
                  </button>
                  <button
                    disabled={!analysis}
                    aria-pressed={management}
                    onClick={() => {
                      setManagement(true);
                      setHovered(null);
                    }}
                  >
                    <Layers size={15} />
                    {t('ボディ管理', 'Body management')}
                  </button>
                </div>
                <div className="view-actions">
                  <fieldset
                    className="compare-toggle"
                    aria-label={t('表示する状態', 'Preview state')}
                  >
                    <button
                      disabled={!analysis}
                      aria-pressed={!optimized}
                      onClick={() => setOptimized(false)}
                    >
                      {t('現在', 'Current')}
                    </button>
                    <button
                      disabled={!analysis || after === null}
                      aria-pressed={optimized}
                      onClick={() => setOptimized(true)}
                    >
                      {t('最適化後', 'Optimized')}
                    </button>
                  </fieldset>
                  <button
                    disabled={!analysis}
                    title={t('視点リセット', 'Reset view')}
                    aria-label={t('視点リセット', 'Reset view')}
                    onClick={() => setResetKey((n) => n + 1)}
                  >
                    <RotateCcw size={18} />
                  </button>
                  {canExpand && (
                    <button
                      disabled={!analysis}
                      aria-label={
                        fullscreen
                          ? t('全画面を終了', 'Exit fullscreen')
                          : t('全画面表示', 'Fullscreen')
                      }
                      title={
                        fullscreen
                          ? t('全画面を終了', 'Exit fullscreen')
                          : t('全画面表示', 'Fullscreen')
                      }
                      onClick={async () => {
                        try {
                          if (fullscreen) await document.exitFullscreen();
                          else await previewPanel.current?.requestFullscreen();
                        } catch {
                          setCanExpand(false);
                        }
                      }}
                    >
                      {fullscreen ? (
                        <Minimize size={18} />
                      ) : (
                        <Maximize size={18} />
                      )}
                    </button>
                  )}
                </div>
              </div>
              {analysis ? (
                <BodyPreviewLayout
                  management={management}
                  layers={
                    <BodyManagementPanel
                      bodies={analysis.bodies}
                      rows={rows}
                      history={history}
                      dispatch={dispatch}
                      filter={filter}
                      setFilter={setFilter}
                      sort={sort}
                      setSort={setSort}
                      descending={descending}
                      setDescending={setDescending}
                      ghost={ghost}
                      setGhost={setGhost}
                      ghostOpacity={ghostOpacity}
                      setGhostOpacity={setGhostOpacity}
                      idleOpacity={idleOpacity}
                      setIdleOpacity={setIdleOpacity}
                      hovered={hovered}
                      onHover={setHovered}
                      pending={pending}
                      t={t}
                    />
                  }
                >
                  <div className="preview-stage">
                    {management && (
                      <div
                        className="body-selection-summary"
                        aria-live="polite"
                      >
                        {selectedBodies.length
                          ? t(
                              `${selectedBodies.length === 1 ? 'Body ' + selectedBodies[0].index : selectedBodies.length + ' Body'} 選択 · ${selectedCurrent} → ${selectedAfter} Shapes`,
                              `${selectedBodies.length === 1 ? 'Body ' + selectedBodies[0].index : selectedBodies.length + ' Bodies'} selected · ${selectedCurrent} → ${selectedAfter} Shapes`,
                            )
                          : t(
                              '未選択 · Bodyをクリックして選択',
                              'No selection · Click a Body to select',
                            )}
                      </div>
                    )}
                    <PhysicsPreview
                      analysis={analysis}
                      optimized={optimized}
                      management={management}
                      {...selection}
                      ghost={ghost}
                      ghostOpacity={ghostOpacity}
                      idleOpacity={idleOpacity}
                      resetKey={resetKey}
                      focusKey={focusKey}
                      onPick={pick}
                      hovered={hovered}
                      onHover={setHovered}
                      errorLabel={t(
                        '3D描画を利用できません。解析・XML保存はそのまま利用できます。ページを再読み込みするかWebGL対応ブラウザをご利用ください。',
                        '3D rendering is unavailable. Analysis and saving still work. Reload or use a WebGL-capable browser.',
                      )}
                    />
                  </div>
                </BodyPreviewLayout>
              ) : (
                <div className="empty-preview">
                  <div className="preview-mark" aria-hidden="true">
                    <Box size={44} strokeWidth={1.4} />
                  </div>
                  <p>
                    {pending
                      ? t('解析中…', 'Analyzing…')
                      : !vehicle
                        ? t('車両XMLを選んでください', 'Choose a vehicle XML')
                        : !definitions.length
                          ? t(
                              'ブロック定義を選んでください',
                              'Choose your block definitions',
                            )
                          : t(
                              '「解析を開始」で3Dプレビューを表示',
                              'Start analysis to view the 3D preview',
                            )}
                  </p>
                  {!vehicle && !pending && (
                    <Button
                      variant="outline"
                      onClick={() => void analyze(true)}
                    >
                      <Play />
                      {t('サンプルで試す', 'Try the sample')}
                    </Button>
                  )}
                </div>
              )}
              {analysis && (
                <div className="preview-hints">
                  {t(
                    '左ドラッグ：回転  ·  右ドラッグ：移動  ·  ホイール：ズーム',
                    'Left drag: rotate  ·  Right drag: pan  ·  Wheel: zoom',
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="below-preview">
            <details>
              <summary>
                {t('使い方', 'How to use')}
                <ChevronDown size={16} />
              </summary>
              <p className="muted">
                {t(
                  'XMLとDefinitionsを選択します。フィジックスは解析後に最適化コピーを保存します。塗装だけなら解析せずに保存できます。',
                  'Load an XML and Definitions. Analyze to save a physics-optimized copy, or save a paint-only copy directly.',
                )}
              </p>
            </details>
            {!paintTab && (
              <>
                <BodyManagementHelp t={t} />
                <details>
                  <summary>
                    {t('詳細ログ・注意事項', 'Detailed log & limitations')}
                    <ChevronDown size={16} />
                  </summary>
                  <p className="muted">
                    {t(
                      '大切な車両はバックアップし、結果をゲーム内F2表示で確認してください。処理できるサイズは、ブラウザと端末の空きメモリによって異なります。',
                      'Keep backups and check results with the in-game F2 view. Supported vehicle size depends on your browser and available device memory.',
                    )}
                  </p>
                  {partial && (
                    <p className="warning">
                      {t(
                        '「+ ?」は予測できない部分を含む参考値です。これらのComponentは保持します。',
                        '“+ ?” means some parts are excluded from prediction. Those components are preserved.',
                      )}
                    </p>
                  )}
                  {analysis?.warnings.map((warning, i) => (
                    <p className="warning" key={i}>
                      {warning}
                    </p>
                  ))}
                  <pre>
                    {logs.join('\n') ||
                      t('まだ解析していません。', 'No analysis yet.')}
                  </pre>
                </details>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
