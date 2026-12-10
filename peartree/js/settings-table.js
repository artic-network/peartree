// settings-table.js — one row per control-backed setting.
//
// Each row says where a setting lives in the palette and how it reaches the
// renderer.  createSettings() turns the rows into the generic operations the
// controller needs: read a snapshot, write values back to the controls (from a
// theme, a saved session or a tree file), build typed renderer settings, and
// bind change handlers.
//
// Row fields
//   key       settings key, as saved and as used in themes
//   id        control element id ('value' rows have no control)
//   kind      'color' | 'range' | 'select' | 'value'
//               value — held in memory only (set by themes and saved settings)
//   theme     true when the key is part of a theme
//   num       'int' | 'float' — how the control's string becomes a number;
//             omitted = passed on as a string
//   renderer  key in the TreeRenderer settings object (default: same as `key`;
//             false = not a renderer setting)
//   set       TreeRenderer setter called when the control changes
//   rtt       true when the root-to-tip chart also restyles on change
//   label     (value) => text for the control's value label (range rows)
//   labelId   id of the value label (default: id without '-slider', + '-value')
//   fallback  'value' rows: used when a theme or file has no value

const color = (key, id, extra)  => ({ key, id, kind: 'color', ...extra });
const range = (key, id, extra)  => ({ key, id, kind: 'range', num: 'float', ...extra });
const select = (key, id, extra) => ({ key, id, kind: 'select', ...extra });
const value = (key, extra)      => ({ key, kind: 'value', ...extra });

const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const cap   = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * The eight settings of one hover / selection marker.
 * @param {string}  p    key prefix, e.g. 'tipHover' (ids are its kebab-case form)
 * @param {boolean} rtt  the marker is also drawn on the root-to-tip chart
 */
const marker = (p, rtt) => {
  const id = kebab(p), Set = 'set' + cap(p), x = { theme: true, rtt };
  return [
    color(`${p}FillColor`,     `${id}-fill`,           { ...x, set: `${Set}FillColor` }),
    color(`${p}StrokeColor`,   `${id}-stroke`,         { ...x, set: `${Set}StrokeColor` }),
    value(`${p}GrowthFactor`,                          { theme: true, num: 'float', fallback: 1 }),
    range(`${p}Growth`,        `${id}-growth`,         { ...x, set: `${Set}Growth` }),
    range(`${p}MinSize`,       `${id}-min-size`,       { ...x, set: `${Set}MinSize` }),
    range(`${p}FillOpacity`,   `${id}-fill-opacity`,   { ...x, set: `${Set}FillOpacity` }),
    range(`${p}StrokeWidth`,   `${id}-stroke-width`,   { ...x, set: `${Set}StrokeWidth` }),
    range(`${p}StrokeOpacity`, `${id}-stroke-opacity`, { ...x, set: `${Set}StrokeOpacity` }),
  ];
};

export const SETTINGS = [
  // ── Selection & Hover ─────────────────────────────────────────────────────
  select('selectedLabelStyle', 'selected-label-style', { theme: true, set: 'setSelectedLabelStyle' }),
  ...marker('selectedTip',  true),
  ...marker('selectedNode', false),
  ...marker('tipHover',     true),
  ...marker('nodeHover',    false),
];

/** Keys of every table setting that belongs to a theme. */
export const TABLE_THEME_KEYS = SETTINGS.filter((r) => r.theme).map((r) => r.key);

const _toNum = (row, v) => (row.num === 'int' ? parseInt(v) : row.num === 'float' ? parseFloat(v) : v);

/**
 * @param {object} opts
 * @param {(id: string) => HTMLElement|null} opts.$   element lookup
 * @param {object[]} [opts.rows]
 */
export function createSettings({ $, rows = SETTINGS }) {
  const byKey  = new Map(rows.map((r) => [r.key, r]));
  const values = new Map();          // 'value' rows
  const els    = new Map();          // key → control element (looked up once)
  for (const r of rows) if (r.kind === 'value') values.set(r.key, r.fallback);

  const el = (row) => {
    if (!els.has(row.key)) els.set(row.key, $(row.id));
    return els.get(row.key);
  };
  const labelEl = (row) => $(row.labelId ?? `${row.id.replace(/-slider$/, '')}-value`);
  const syncLabel = (row) => {
    if (row.kind !== 'range') return;
    const lbl = labelEl(row), e = el(row);
    if (lbl && e) lbl.textContent = row.label ? row.label(e.value) : e.value;
  };

  /** The setting as stored (a string, like a control's value). */
  const raw = (row) => (row.kind === 'value' ? String(values.get(row.key)) : el(row)?.value);
  /** The setting as the renderer wants it. */
  const typed = (row) => (row.kind === 'value' ? values.get(row.key) : _toNum(row, el(row)?.value));

  /** Put one value into its control (and label).  Missing values are left alone. */
  const write = (row, v) => {
    if (row.kind === 'value') {
      if (v != null) values.set(row.key, _toNum(row, v));
      return;
    }
    const e = el(row);
    if (!e) return;
    // Sliders accept 0; colours and selects ignore empty strings.
    if (row.kind === 'range' ? v == null : !v) return;
    e.value = v;
    syncLabel(row);
  };

  return {
    rows,
    has: (key) => byKey.has(key),
    /** { key: stored value } for every row with a control or value. */
    snapshot() {
      const out = {};
      for (const row of rows) out[row.key] = raw(row);
      return out;
    },
    /** Typed settings for TreeRenderer.setSettings(), keyed by renderer key. */
    rendererSettings() {
      const out = {};
      for (const row of rows) {
        if (row.renderer === false) continue;
        out[row.renderer ?? row.key] = typed(row);
      }
      return out;
    },
    /**
     * Write values (a theme, saved settings or tree-file settings) to the controls.
     * @param {object}  src
     * @param {object}  [opts]
     * @param {boolean} [opts.themeOnly]  only rows that belong to a theme
     */
    apply(src, { themeOnly = false } = {}) {
      if (!src) return;
      for (const row of rows) {
        if (themeOnly && !row.theme) continue;
        write(row, src[row.key]);
      }
    },
    /**
     * Bind a change handler for every row that names a renderer setter.
     * @param {(id: string, fn: Function) => void} on
     * @param {object} hooks
     * @param {() => object} hooks.renderer
     * @param {(row: object) => void} hooks.changed  called after the renderer was updated
     */
    bind(on, { renderer, changed }) {
      for (const row of rows) {
        if (!row.set || row.kind === 'value') continue;
        on(row.id, ({ type } = {}) => {
          // Colour pickers and sliders report continuously through 'input';
          // their trailing 'change' would repeat the same work.
          if (row.kind !== 'select' && type !== 'input') return;
          syncLabel(row);
          renderer()[row.set](typed(row));
          changed(row);
        });
      }
    },
  };
}
