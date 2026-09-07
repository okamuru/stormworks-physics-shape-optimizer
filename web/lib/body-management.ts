import type { Body } from './engine-client';

export type BodySelection = {
  selected: Set<number>;
  hidden: Set<number>;
  excluded: Set<number>;
  anchor: number | null;
};
export type BodyHistory = {
  selection: BodySelection;
  undo: BodySelection[];
  redo: BodySelection[];
};
export type BodyFilter =
  | 'all'
  | 'selected'
  | 'visible'
  | 'hidden'
  | 'included'
  | 'excluded'
  | 'zero'
  | 'warning';
export type BodySort =
  | 'id'
  | 'current'
  | 'optimized'
  | 'reduction'
  | 'components'
  | 'warning'
  | 'visible'
  | 'optimize';
export type BodyPick = {
  index: number | null;
  add?: boolean;
  range?: boolean;
  order?: number[];
  cycle?: boolean;
};
export type BodyAction =
  | { type: 'reset' | 'undo' | 'redo' | 'restore' }
  | ({ type: 'pick' } & BodyPick)
  | { type: 'select'; ids: number[]; invert?: boolean }
  | { type: 'visibility'; ids: number[]; visible: boolean }
  | { type: 'optimization'; ids: number[]; optimize: boolean }
  | {
      type: 'toggle';
      kind: 'hidden' | 'excluded';
      index: number;
      eligible: number[];
    };

export function initialBodyHistory(): BodyHistory {
  return {
    selection: {
      selected: new Set(),
      hidden: new Set(),
      excluded: new Set(),
      anchor: null,
    },
    undo: [],
    redo: [],
  };
}
export const canManageOptimization = (body: Body) =>
  body.canOptimize && !body.protectedBody;
export const optimizedCount = (body: Body, selection: BodySelection) =>
  selection.excluded.has(body.index)
    ? body.current
    : (body.optimized ?? body.current);
export const warningLevel = (body: Body, selection: BodySelection) =>
  !canManageOptimization(body)
    ? 4
    : body.flooderExcluded
      ? 3
      : body.excludedComponents
        ? 2
        : optimizedCount(body, selection) === body.current
          ? 1
          : 0;
export function actionTargets(
  selection: BodySelection,
  index: number,
): number[] {
  return selection.selected.has(index) ? [...selection.selected] : [index];
}
/** True means all enabled, false means all disabled, null means mixed. */
export function groupEnabled(
  disabled: Set<number>,
  ids: number[],
): boolean | null {
  const count = ids.filter((id) => !disabled.has(id)).length;
  return count === ids.length ? true : count === 0 ? false : null;
}
export function bodyRows(
  bodies: Body[],
  selection: BodySelection,
  filter: BodyFilter,
  sort: BodySort,
  descending: boolean,
): Body[] {
  const matches = (body: Body) => {
    const id = body.index;
    switch (filter) {
      case 'selected':
        return selection.selected.has(id);
      case 'visible':
        return !selection.hidden.has(id);
      case 'hidden':
        return selection.hidden.has(id);
      case 'included':
        return !selection.excluded.has(id);
      case 'excluded':
        return selection.excluded.has(id);
      case 'zero':
        return optimizedCount(body, selection) === body.current;
      case 'warning':
        return warningLevel(body, selection) > 0;
      default:
        return true;
    }
  };
  const value = (body: Body) => {
    switch (sort) {
      case 'current':
        return body.current;
      case 'optimized':
        return optimizedCount(body, selection);
      case 'reduction':
        return body.current - optimizedCount(body, selection);
      case 'components':
        return body.components;
      case 'warning':
        return warningLevel(body, selection);
      case 'visible':
        return Number(!selection.hidden.has(body.index));
      case 'optimize':
        return Number(!selection.excluded.has(body.index));
      default:
        return body.index;
    }
  };
  return bodies
    .filter(matches)
    .sort(
      (a, b) =>
        (descending ? -1 : 1) * (value(a) - value(b)) || a.index - b.index,
    );
}

function pickBody(selection: BodySelection, action: BodyPick): BodySelection {
  const { index, add, range, order = [], cycle } = action;
  if (index === null)
    return add || cycle
      ? selection
      : { ...selection, selected: new Set(), anchor: null };
  if (range && order.includes(index)) {
    const start = order.indexOf(selection.anchor ?? index),
      end = order.indexOf(index);
    const from = start < 0 ? end : start;
    const selected = new Set(add ? selection.selected : []);
    order
      .slice(Math.min(from, end), Math.max(from, end) + 1)
      .forEach((id) => selected.add(id));
    return {
      ...selection,
      selected,
      anchor: start < 0 ? index : (selection.anchor ?? index),
    };
  }
  const selected = new Set(add ? selection.selected : []);
  if (add) {
    if (selected.has(index)) selected.delete(index);
    else selected.add(index);
  } else if (
    cycle ||
    selection.selected.size !== 1 ||
    !selection.selected.has(index)
  )
    selected.add(index);
  const anchor = selected.has(index)
    ? index
    : selection.anchor === index || !add
      ? selected.size
        ? Math.min(...selected)
        : null
      : selection.anchor;
  return { ...selection, selected, anchor };
}
function setMembership(source: Set<number>, ids: number[], include: boolean) {
  const result = new Set(source);
  ids.forEach((id) => {
    if (include) result.add(id);
    else result.delete(id);
  });
  return result;
}
function changeSelection(
  selection: BodySelection,
  action: BodyAction,
): BodySelection {
  switch (action.type) {
    case 'pick':
      return pickBody(selection, action);
    case 'select': {
      const selected = new Set(action.invert ? selection.selected : []);
      action.ids.forEach((id) => {
        if (action.invert && selected.has(id)) selected.delete(id);
        else selected.add(id);
      });
      return {
        ...selection,
        selected,
        anchor: selected.size ? Math.min(...selected) : null,
      };
    }
    case 'visibility':
      return {
        ...selection,
        hidden: setMembership(selection.hidden, action.ids, !action.visible),
      };
    case 'optimization':
      return {
        ...selection,
        excluded: setMembership(
          selection.excluded,
          action.ids,
          !action.optimize,
        ),
      };
    case 'toggle': {
      const targets = actionTargets(selection, action.index).filter(
        (id) => action.kind === 'hidden' || action.eligible.includes(id),
      );
      // Mixed groups become visible / included, matching the desktop app.
      const disable = !targets.some((id) => selection[action.kind].has(id));
      return {
        ...selection,
        [action.kind]: setMembership(selection[action.kind], targets, disable),
      };
    }
    case 'restore':
      return { ...selection, hidden: new Set(), excluded: new Set() };
    default:
      return selection;
  }
}
const sameSet = (a: Set<number>, b: Set<number>) =>
  a.size === b.size && [...a].every((id) => b.has(id));
export function bodyManagerReducer(
  history: BodyHistory,
  action: BodyAction,
): BodyHistory {
  if (action.type === 'reset') return initialBodyHistory();
  if (action.type === 'undo') {
    const previous = history.undo.at(-1);
    return previous
      ? {
          selection: previous,
          undo: history.undo.slice(0, -1),
          redo: [...history.redo, history.selection],
        }
      : history;
  }
  if (action.type === 'redo') {
    const next = history.redo.at(-1);
    return next
      ? {
          selection: next,
          undo: [...history.undo, history.selection],
          redo: history.redo.slice(0, -1),
        }
      : history;
  }
  const selection = changeSelection(history.selection, action);
  if (
    selection.anchor === history.selection.anchor &&
    (['selected', 'hidden', 'excluded'] as const).every((key) =>
      sameSet(selection[key], history.selection[key]),
    )
  )
    return history;
  return {
    selection,
    undo: [...history.undo.slice(-49), history.selection],
    redo: [],
  };
}

// Same per-Body palette and HSV cycle as the desktop Body Layers panel.
const colors = [
  '#22a98d',
  '#e4782f',
  '#8158d0',
  '#368dd2',
  '#d24786',
  '#c19b16',
  '#d14e45',
  '#4d9b58',
  '#506bc7',
  '#a95da8',
];
export function bodyColor(index: number): string {
  const base = colors[index % colors.length],
    cycle = Math.floor(index / colors.length);
  if (!cycle) return base;
  const [r, g, b] = [1, 3, 5].map(
    (start) => parseInt(base.slice(start, start + 2), 16) / 255,
  );
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min;
  const hue =
    ((max === r
      ? (g - b) / delta
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4) *
      60 +
      360) %
    360;
  const h = ((Math.round(hue) + cycle * 19) % 360) / 60;
  const s =
    Math.max(
      130,
      Math.min(245, Math.round((delta / max) * 255) + ((cycle % 3) - 1) * 22),
    ) / 255;
  const v =
    Math.max(
      170,
      Math.min(245, Math.round(max * 255) + ((cycle % 4) - 1) * 12),
    ) / 255;
  const c = v * s,
    x = c * (1 - Math.abs((h % 2) - 1)),
    m = v - c;
  const rgb =
    h < 1
      ? [c, x, 0]
      : h < 2
        ? [x, c, 0]
        : h < 3
          ? [0, c, x]
          : h < 4
            ? [0, x, c]
            : h < 5
              ? [x, 0, c]
              : [c, 0, x];
  return (
    '#' +
    rgb
      .map((channel) =>
        Math.round((channel + m) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
