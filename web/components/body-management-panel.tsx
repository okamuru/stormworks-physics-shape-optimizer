'use client';
import type { Dispatch } from 'react';
import {
  Eye,
  EyeOff,
  Minus,
  Undo2,
  Redo2,
  TriangleAlert,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Slider } from '@/components/ui/slider';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table';
import type { Body } from '@/lib/engine-client';
import {
  actionTargets,
  bodyColor,
  canManageOptimization,
  groupEnabled,
  optimizedCount,
  warningLevel,
  type BodyAction,
  type BodyFilter,
  type BodySort,
  type BodyHistory,
} from '@/lib/body-management';

type Translate = (ja: string, en: string) => string;
type Props = {
  bodies: Body[];
  rows: Body[];
  history: BodyHistory;
  dispatch: Dispatch<BodyAction>;
  filter: BodyFilter;
  setFilter: (value: BodyFilter) => void;
  sort: BodySort;
  setSort: (value: BodySort) => void;
  descending: boolean;
  setDescending: (value: boolean) => void;
  ghost: boolean;
  setGhost: (value: boolean) => void;
  ghostOpacity: number;
  setGhostOpacity: (value: number) => void;
  idleOpacity: number;
  setIdleOpacity: (value: number) => void;
  hovered: number | null;
  onHover: (index: number | null) => void;
  pending: boolean;
  t: Translate;
};
export function BodyManagementPanel(p: Props) {
  const { t, history, dispatch, rows, bodies, pending } = p;
  const { selection } = history;
  const eligible = bodies
    .filter(canManageOptimization)
    .map((body) => body.index);
  const selectedIds = [...selection.selected];
  const selectedEligible = selectedIds.filter((id) => eligible.includes(id));
  const selectedVisible = selectedIds.filter(
    (id) => !selection.hidden.has(id),
  ).length;
  const selectedOptimized = selectedEligible.filter(
    (id) => !selection.excluded.has(id),
  ).length;
  const sortBy = (sort: BodySort) => {
    if (p.sort === sort) p.setDescending(!p.descending);
    else {
      p.setSort(sort);
      p.setDescending(false);
    }
  };
  const warning = (body: Body) =>
    [
      !canManageOptimization(body)
        ? t('最適化対象外（固定）', 'Not optimizable (fixed)')
        : '',
      body.flooderExcluded
        ? t(
            'Physics Flooderの予測対象外あり',
            'Some Physics Flooder predictions excluded',
          )
        : '',
      body.excludedComponents
        ? t(
            `予測対象外のComponent: ${body.excludedComponents}`,
            `Components excluded from prediction: ${body.excludedComponents}`,
          )
        : '',
      warningLevel(body, selection) === 1
        ? t('Shape削減なし', 'No shape reduction')
        : '',
      body.reason,
    ]
      .filter(Boolean)
      .join(' / ');
  const pick = (
    body: Body,
    event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => {
    if (!pending)
      dispatch({
        type: 'pick',
        index: body.index,
        add: event.ctrlKey || event.metaKey,
        range: event.shiftKey,
        order: rows.map((row) => row.index),
      });
  };
  return (
    <aside
      className="body-layers"
      aria-label={t('Bodyレイヤー', 'Body Layers')}
    >
      <div className="body-layers-heading">
        <strong>{t('Bodyレイヤー', 'Body Layers')}</strong>
        <span>
          {rows.length}/{bodies.length}
          {t('件', '')} · {selection.selected.size}
          {t('選択', ' selected')}
        </span>
      </div>
      <fieldset className="body-layer-tools" disabled={pending}>
        <div className="layer-button-pair">
          <Button
            variant="outline"
            disabled={!rows.length}
            onClick={() =>
              dispatch({ type: 'select', ids: rows.map((body) => body.index) })
            }
          >
            {t('絞り込み結果を選択', 'Select filtered')}
          </Button>
          <Button
            variant="outline"
            disabled={!rows.length}
            onClick={() =>
              dispatch({
                type: 'select',
                ids: rows.map((body) => body.index),
                invert: true,
              })
            }
          >
            {t('絞り込み結果を反転', 'Invert filtered')}
          </Button>
        </div>
        <Button
          variant={p.ghost ? 'default' : 'outline'}
          className="ghost-toggle"
          aria-pressed={p.ghost}
          onClick={() => p.setGhost(!p.ghost)}
        >
          {t('選択以外をゴースト', 'Ghost unselected Bodies')}
        </Button>
        <div className="layer-button-pair">
          <Button
            variant="outline"
            disabled={!history.undo.length}
            onClick={() => dispatch({ type: 'undo' })}
          >
            <Undo2 size={15} />
            {t('元に戻す', 'Undo')}
          </Button>
          <Button
            variant="outline"
            disabled={!history.redo.length}
            onClick={() => dispatch({ type: 'redo' })}
          >
            <Redo2 size={15} />
            {t('やり直す', 'Redo')}
          </Button>
        </div>
        <Button
          variant="outline"
          disabled={!selection.hidden.size && !selection.excluded.size}
          onClick={() => dispatch({ type: 'restore' })}
        >
          {t('表示/除外を初期化', 'Reset visibility / exclusions')}
        </Button>
        <div className="layer-sorting">
          <NativeSelect
            value={p.filter}
            onChange={(event) => p.setFilter(event.target.value as BodyFilter)}
            aria-label={t('Bodyの絞り込み', 'Filter Bodies')}
          >
            {(
              [
                ['all', 'すべて', 'All'],
                ['selected', '選択中', 'Selected'],
                ['visible', '表示中', 'Visible'],
                ['hidden', '非表示', 'Hidden'],
                ['included', '最適化対象', 'Included'],
                ['excluded', '最適化除外', 'Excluded'],
                ['zero', '削減ゼロ', 'No reduction'],
                ['warning', '注意あり', 'Warnings'],
              ] as const
            ).map(([key, ja, en]) => (
              <option value={key} key={key}>
                {t(ja, en)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            value={p.sort}
            onChange={(event) => p.setSort(event.target.value as BodySort)}
            aria-label={t('Bodyの並び順', 'Sort Bodies')}
          >
            {(
              [
                ['id', 'Body番号', 'Body number'],
                ['current', '現在Shape数', 'Current Shapes'],
                ['optimized', '最適化後Shape数', 'Optimized Shapes'],
                ['reduction', '削減数', 'Reduction'],
                ['components', 'Component数', 'Components'],
                ['warning', '注意の多い順', 'Warning level'],
                ['visible', '表示状態', 'Visibility'],
                ['optimize', '最適化状態', 'Optimization'],
              ] as const
            ).map(([key, ja, en]) => (
              <option value={key} key={key}>
                {t(ja, en)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            value={p.descending ? 'desc' : 'asc'}
            onChange={(event) => p.setDescending(event.target.value === 'desc')}
            aria-label={t('昇順・降順', 'Sort direction')}
          >
            <option value="asc">{t('昇順 ↑', 'Asc ↑')}</option>
            <option value="desc">{t('降順 ↓', 'Desc ↓')}</option>
          </NativeSelect>
        </div>
        <Opacity
          label={t('ゴースト不透明度', 'Ghost opacity')}
          value={p.ghostOpacity}
          setValue={p.setGhostOpacity}
          max={80}
        />
        <Opacity
          label={t('未選択時の全体不透明度', 'Opacity with no selection')}
          value={p.idleOpacity}
          setValue={p.setIdleOpacity}
          max={100}
        />
      </fieldset>
      <div className="body-layer-table" onMouseLeave={() => p.onHover(null)}>
        <Table aria-label={t('Body一覧', 'Body list')}>
          <TableHeader>
            <TableRow>
              {(
                [
                  ['visible', t('表示', 'Show')],
                  ['id', 'Body'],
                  ['current', 'Shape / C'],
                  ['optimize', t('最適化', 'Optimize')],
                ] as const
              ).map(([key, label]) => (
                <TableHead
                  key={key}
                  aria-sort={
                    p.sort === key
                      ? p.descending
                        ? 'descending'
                        : 'ascending'
                      : 'none'
                  }
                >
                  <button
                    disabled={pending}
                    onClick={() => sortBy(key)}
                    title={t(`${label}で並び替え`, `Sort by ${label}`)}
                  >
                    {label}
                    {p.sort === key ? (p.descending ? ' ↓' : ' ↑') : ''}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((body) => {
              const targets = actionTargets(selection, body.index);
              const optimizationTargets = targets.filter((id) =>
                eligible.includes(id),
              );
              const visible = groupEnabled(selection.hidden, targets),
                optimize = groupEnabled(
                  selection.excluded,
                  optimizationTargets,
                );
              const VisibilityIcon =
                visible === null ? Minus : visible ? Eye : EyeOff;
              const isSelected = selection.selected.has(body.index);
              return (
                <TableRow
                  key={body.index}
                  tabIndex={pending ? -1 : 0}
                  aria-selected={isSelected}
                  data-selected={isSelected}
                  data-hovered={p.hovered === body.index}
                  data-hidden={selection.hidden.has(body.index)}
                  onMouseEnter={() => p.onHover(body.index)}
                  onClick={(event) => pick(body, event)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || pending) return;
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      dispatch({ type: 'pick', index: body.index, add: true });
                    }
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      const row =
                        event.key === 'ArrowDown'
                          ? event.currentTarget.nextElementSibling
                          : event.currentTarget.previousElementSibling;
                      (row as HTMLElement | null)?.focus();
                    }
                  }}
                >
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={pending}
                      aria-pressed={visible === null ? 'mixed' : visible}
                      title={t(
                        '選択グループの表示を切替',
                        'Toggle visibility for the selection group',
                      )}
                      aria-label={t(
                        `Body ${body.index}の表示を切替`,
                        `Toggle Body ${body.index} visibility`,
                      )}
                      onClick={() =>
                        dispatch({
                          type: 'toggle',
                          kind: 'hidden',
                          index: body.index,
                          eligible,
                        })
                      }
                    >
                      <VisibilityIcon size={16} />
                    </Button>
                  </TableCell>
                  <TableCell className="layer-identity" title={warning(body)}>
                    <span className="layer-body-name">
                      <i style={{ background: bodyColor(body.index) }} />
                      Body {body.index}
                      {warningLevel(body, selection) > 0 && (
                        <TriangleAlert
                          size={13}
                          aria-label={t('注意あり', 'Warning')}
                        />
                      )}
                    </span>
                    {selection.excluded.has(body.index) && (
                      <small>{t('最適化除外', 'Excluded')}</small>
                    )}
                  </TableCell>
                  <TableCell
                    className="layer-shape-count"
                    title={t(
                      '現在 → 最適化後 / Component数',
                      'Current → Optimized / Components',
                    )}
                  >
                    <span>
                      {body.current} → {optimizedCount(body, selection)}
                    </span>
                    <small>C {body.components.toLocaleString()}</small>
                  </TableCell>
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    {canManageOptimization(body) ? (
                      <Checkbox
                        disabled={pending}
                        checked={optimize === true}
                        indeterminate={optimize === null}
                        aria-label={t(
                          `Body ${body.index}を最適化`,
                          `Optimize Body ${body.index}`,
                        )}
                        onCheckedChange={() =>
                          dispatch({
                            type: 'toggle',
                            kind: 'excluded',
                            index: body.index,
                            eligible,
                          })
                        }
                      />
                    ) : (
                      <span className="fixed-body" title={warning(body)}>
                        {t('固定', 'Fixed')}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {!rows.length && (
          <p className="body-no-results">
            {t('該当するBodyはありません', 'No matching Bodies')}
          </p>
        )}
      </div>
      {selectedIds.length > 1 && (
        <fieldset className="body-bulk" disabled={pending}>
          <p>
            {selectedIds.length}
            {t('選択', ' selected')} · {t('表示', 'Visible')} {selectedVisible}/
            {selectedIds.length} · {t('最適化', 'Optimize')} {selectedOptimized}
            /{selectedEligible.length}
          </p>
          <div>
            <Button
              variant="outline"
              onClick={() =>
                dispatch({
                  type: 'visibility',
                  ids: selectedIds,
                  visible: true,
                })
              }
            >
              {t('表示', 'Show')}
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                dispatch({
                  type: 'visibility',
                  ids: selectedIds,
                  visible: false,
                })
              }
            >
              {t('非表示', 'Hide')}
            </Button>
            <Button
              variant="outline"
              disabled={!selectedEligible.length}
              onClick={() =>
                dispatch({
                  type: 'optimization',
                  ids: selectedEligible,
                  optimize: true,
                })
              }
            >
              {t('最適化', 'Optimize')}
            </Button>
            <Button
              variant="outline"
              disabled={!selectedEligible.length}
              onClick={() =>
                dispatch({
                  type: 'optimization',
                  ids: selectedEligible,
                  optimize: false,
                })
              }
            >
              {t('除外', 'Exclude')}
            </Button>
          </div>
        </fieldset>
      )}
      <p className="body-layers-note">
        {t(
          '表示・不透明度は保存するXMLに影響しません。',
          'Visibility and opacity do not affect the saved XML.',
        )}
      </p>
    </aside>
  );
}
function Opacity({
  label,
  value,
  setValue,
  max,
}: {
  label: string;
  value: number;
  setValue: (value: number) => void;
  max: number;
}) {
  return (
    <div className="layer-opacity">
      <span>{label}</span>
      <Slider
        aria-label={label}
        min={5}
        max={max}
        step={1}
        value={[Math.round(value * 100)]}
        onValueChange={(value) =>
          setValue((Array.isArray(value) ? value[0] : value) / 100)
        }
      />
      <output>{Math.round(value * 100)}%</output>
    </div>
  );
}

export function BodyManagementHelp({ t }: { t: Translate }) {
  const groups = [
    [
      t('選択', 'Selection'),
      [
        [
          t('クリック', 'Click'),
          t('単独選択・再クリックで解除', 'Select one; click again to clear'),
        ],
        ['Ctrl / ⌘ + Click', t('選択を追加・解除', 'Add / remove selection')],
        [
          'Shift + Click',
          t('一覧：範囲選択 / 3D：追加', 'List: range / 3D: add'),
        ],
        [
          'Enter',
          t('一覧のフォーカス行を追加・解除', 'Toggle the focused list row'),
        ],
        ['Ctrl / ⌘ + A', t('全Bodyを選択', 'Select all Bodies')],
        ['Esc', t('選択解除', 'Clear selection')],
        [
          'Alt + Click',
          t(
            '3D：重なったBodyを順に選択',
            '3D: cycle through overlapping Bodies',
          ),
        ],
      ],
    ],
    [
      t('表示・視点', 'Visibility & camera'),
      [
        [
          t('左ドラッグ', 'Left drag'),
          t('アプリ版と同じ軸で回転', 'Rotate on desktop-style axes'),
        ],
        [t('右ドラッグ', 'Right drag'), t('視点を移動', 'Pan')],
        [t('ホイール', 'Wheel'), t('ズーム', 'Zoom')],
        [
          'F',
          t(
            '選択へフォーカス（向きは維持）',
            'Focus selection (keep orientation)',
          ),
        ],
        [
          t('背景クリック', 'Click background'),
          t('選択解除', 'Clear selection'),
        ],
        [
          'H / Shift + H',
          t('選択を隠す / 選択以外を隠す', 'Hide selected / hide unselected'),
        ],
        ['Alt + H', t('全Bodyを表示', 'Show all Bodies')],
      ],
    ],
    [
      t('最適化・履歴', 'Optimization & history'),
      [
        [
          'Space',
          t('選択の最適化を切り替え', 'Toggle optimization for selection'),
        ],
        [
          'Ctrl / ⌘ + Z',
          t(
            '選択・表示・除外を元に戻す',
            'Undo selection, visibility, exclusion',
          ),
        ],
        ['Ctrl / ⌘ + Shift + Z', t('やり直し', 'Redo')],
        ['Ctrl + Y', t('やり直し', 'Redo')],
        [
          t('表示・最適化の列', 'Show / Optimize columns'),
          t(
            '選択中の行なら複数へ一括適用',
            'A selected row applies to its whole group',
          ),
        ],
        [
          t('ホバー', 'Hover'),
          t(
            '一覧と3Dで同じBodyを強調',
            'Highlight the same Body in the list and 3D',
          ),
        ],
      ],
    ],
  ] as const;
  return (
    <details>
      <summary>
        {t('操作のヒント', 'Controls & shortcuts')}
        <ChevronDown size={16} />
      </summary>
      <div className="body-shortcut-groups">
        {groups.map(([title, hints]) => (
          <section key={title}>
            <h3>{title}</h3>
            <dl>
              {hints.map(([key, text]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="muted">
        {t(
          '選択・表示・最適化のショートカットはボディ管理モードで使えます。一覧のドラッグ選択と、管理モードでのダブルクリック視点リセットは行いません。',
          'Selection, visibility and optimization shortcuts apply in Body Management mode. List dragging does not select Bodies, and double-click does not reset the view in this mode.',
        )}
      </p>
    </details>
  );
}
