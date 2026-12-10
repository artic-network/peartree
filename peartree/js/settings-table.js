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
//             'intOrNull' — an integer, or null when the control is empty
//             (such a setting is also saved as a number or null);
//             omitted = passed on as a string
//   renderer  key in the TreeRenderer settings object (default: same as `key`;
//             false = not a renderer setting)
//   set       TreeRenderer setter called when the control changes
//   effect    name of a controller effect run when the control changes (the
//             controller passes these to bind(); see `effects` there)
//   rtt       true when the root-to-tip chart also restyles on change
//   sync      true when changing the control can show or hide other controls
//   marks     whether a change flags the theme as Custom (default: `theme`)
//   inherit   theme key whose value is used when a theme leaves this one empty
//   label     (value) => text for the control's value label (range rows)
//   labelId   id of the value label (default: id without '-slider', + '-value')
//   fallback  'value' rows: used when a theme or file has no value
//
// A row with none of set / effect / rtt keeps a hand-written change handler in
// peartree.js; the table still reads, writes and restores it.

const color = (key, id, extra)  => ({ key, id, kind: 'color', ...extra });
const range = (key, id, extra)  => ({ key, id, kind: 'range', num: 'float', ...extra });
const irange = (key, id, extra) => range(key, id, { num: 'int', ...extra });
const select = (key, id, extra) => ({ key, id, kind: 'select', ...extra });
/** Decimal-places select: '' = automatic. */
const places = (key, id, extra) => select(key, id, { num: 'intOrNull', ...extra });
const value = (key, extra)      => ({ key, kind: 'value', ...extra });

const T   = { theme: true };
const pct = (v) => v + '%';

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
  // ── Tree and branches ─────────────────────────────────────────────────────
  color('canvasBgColor', 'canvas-bg-color', { ...T, renderer: 'bgColor' }),
  range('rootStemPct',   'root-stem-pct-slider', { label: pct }),
  color('branchColor',   'branch-color',    { ...T, set: 'setBranchColor' }),
  range('branchWidth',   'branch-width-slider', { ...T, set: 'setBranchWidth' }),
  range('elbowRadius',   'elbow-radius-slider', T),

  // ── Tip labels ────────────────────────────────────────────────────────────
  irange('tipLabelFontSize', 'font-size-slider', { ...T, set: 'setFontSize' }),
  color('tipLabelColor',     'label-color',      { ...T, set: 'setLabelColor' }),
  select('tipLabelAlign',    'tip-label-align',  { set: 'setTipLabelAlign' }),
  irange('tipLabelSpacing',  'tip-label-spacing-slider', { set: 'setTipLabelSpacing', marks: true }),
  places('tipLabelDecimalPlaces', 'tip-label-decimal-places', { effect: 'rendererSettings' }),

  // ── Tip-label shapes ──────────────────────────────────────────────────────
  select('tipLabelShape',           'tip-label-shape'),
  color('tipLabelShapeColor',       'tip-label-shape-color', { ...T, inherit: 'tipShapeColor', set: 'setTipLabelShapeColor' }),
  irange('tipLabelShapeSize',       'tip-label-shape-size-slider',        { set: 'setTipLabelShapeSize', marks: true }),
  irange('tipLabelShapeMarginLeft', 'tip-label-shape-margin-left-slider', { set: 'setTipLabelShapeMarginLeft', marks: true }),
  irange('tipLabelShapeSpacing',    'tip-label-shape-spacing-slider',     { set: 'setTipLabelShapeSpacing', marks: true }),

  // ── Tip and node shapes ───────────────────────────────────────────────────
  irange('tipShapeSize',      'tip-size-slider',     { ...T, renderer: 'tipRadius', set: 'setTipRadius', sync: true, rtt: true }),
  irange('tipShapeHaloSize',  'tip-halo-slider',     { ...T, set: 'setTipHaloSize', rtt: true }),
  color('tipShapeColor',      'tip-shape-color',     { ...T, set: 'setTipShapeColor', rtt: true }),
  color('tipShapeBgColor',    'tip-shape-bg-color',  { ...T, set: 'setTipShapeBgColor', rtt: true }),
  irange('nodeShapeSize',     'node-size-slider',    { ...T, renderer: 'nodeRadius', set: 'setNodeRadius', sync: true }),
  irange('nodeShapeHaloSize', 'node-halo-slider',    { ...T, set: 'setNodeHaloSize' }),
  color('nodeShapeColor',     'node-shape-color',    { ...T, set: 'setNodeShapeColor' }),
  color('nodeShapeBgColor',   'node-shape-bg-color', { ...T, set: 'setNodeShapeBgColor' }),

  // ── Node labels ───────────────────────────────────────────────────────────
  select('nodeLabelPosition', 'node-label-position',         { set: 'setNodeLabelPosition', marks: true }),
  irange('nodeLabelFontSize', 'node-label-font-size-slider', { ...T, set: 'setNodeLabelFontSize' }),
  color('nodeLabelColor',     'node-label-color',            { ...T, set: 'setNodeLabelColor' }),
  irange('nodeLabelSpacing',  'node-label-spacing-slider',   { ...T, set: 'setNodeLabelSpacing' }),
  places('nodeLabelDecimalPlaces', 'node-label-decimal-places', { effect: 'rendererSettings', marks: true }),

  // ── Branch labels ─────────────────────────────────────────────────────────
  select('branchLabelPosition', 'branch-label-position',         { set: 'setBranchLabelPosition', marks: true }),
  irange('branchLabelFontSize', 'branch-label-font-size-slider', { ...T, set: 'setBranchLabelFontSize' }),
  color('branchLabelColor',     'branch-label-color',            { ...T, set: 'setBranchLabelColor' }),
  irange('branchLabelSpacing',  'branch-label-spacing-slider',   { ...T, set: 'setBranchLabelSpacing' }),
  places('branchLabelDecimalPlaces', 'branch-label-decimal-places', { effect: 'rendererSettings', marks: true }),

  // ── Branch shapes ─────────────────────────────────────────────────────────
  // _applyBranchShapeSettings() pushes the whole group and flags the theme itself.
  ...[
    irange('branchShapeHeightPct', 'branch-shape-height-slider'),
    select('branchShapeAlign',     'branch-shape-align'),
    irange('branchShapeSpacing',   'branch-shape-spacing-slider'),
    color('branchShapeColor',      'branch-shape-color',      T),
    irange('branchShapeHalo',      'branch-shape-halo-slider'),
    color('branchShapeHaloColor',  'branch-shape-halo-color', T),
  ].map((row) => ({ ...row, effect: 'branchShape', marks: false })),

  // ── Node bars ─────────────────────────────────────────────────────────────
  // Which bars are drawn, and how they are clipped, reach the renderer in a
  // different form (see _buildRendererSettings in peartree.js).
  select('nodeBarsEnabled', 'node-bars-show',    { renderer: false, effect: 'nodeBars' }),
  select('nodeBarsClipTo',  'node-bars-clip-to', { renderer: false, effect: 'nodeBars' }),
  select('nodeBarsRange',   'node-bars-range',   { renderer: false, effect: 'nodeBars' }),
  color('nodeBarsColor',         'node-bars-color',          { ...T, effect: 'nodeBars' }),
  irange('nodeBarsWidth',        'node-bars-width-slider',   { ...T, effect: 'nodeBars', marks: false }),
  range('nodeBarsFillOpacity',   'node-bars-fill-opacity',   { ...T, effect: 'nodeBars', marks: false }),
  range('nodeBarsStrokeOpacity', 'node-bars-stroke-opacity', { ...T, effect: 'nodeBars', marks: false }),
  select('nodeBarsLine',         'node-bars-median',         { effect: 'nodeBars' }),

  // ── Collapsed clades ──────────────────────────────────────────────────────
  // 'collapsedSize' effects change the space a clade shape needs, so they may
  // re-lay-out the tree; 'rendererSettings' effects only repaint.
  select('collapsedCladeShape',         'collapsed-clade-shape'),
  select('collapsedCladeSizeBy',        'collapsed-clade-size-by',         { effect: 'collapsedSize' }),
  select('collapsedCladePosition',      'collapsed-clade-position',        { effect: 'rendererSettings' }),
  irange('collapsedCladeMaxSize',       'collapsed-clade-max-size-slider', { effect: 'collapsedSize' }),
  // Span and Spacing are stored as percentages; the renderer takes fractions
  // (see _buildRendererSettings in peartree.js).
  irange('collapsedCladeSpanPct',       'collapsed-clade-span-slider',     { renderer: false, label: pct, effect: 'collapsedRelayout' }),
  irange('collapsedCladeSpacingPct',    'collapsed-clade-spacing-slider',  { renderer: false, label: pct, effect: 'collapsedRelayout' }),
  range('collapsedCladeOpacity',        'collapsed-opacity-slider',        { effect: 'rendererSettings' }),
  range('collapsedCladeStrokeWidth',    'collapsed-stroke-width-slider',   { ...T, effect: 'collapsedSize', marks: false }),
  range('collapsedCladeStrokeOpacity',  'collapsed-stroke-opacity-slider', { ...T, effect: 'rendererSettings', marks: false }),
  irange('collapsedCladeHaloSize',      'collapsed-clade-halo-slider',     { ...T, effect: 'collapsedSize' }),
  color('collapsedCladeBgColor',        'collapsed-clade-bg-color',        { ...T, inherit: 'tipShapeBgColor', effect: 'rendererSettings' }),
  irange('collapsedCladeFontSize',      'collapsed-clade-font-size-slider', { ...T, effect: 'rendererSettings', marks: false }),

  // ── Clade highlights ──────────────────────────────────────────────────────
  select('cladeHighlightLeftEdge',     'clade-highlight-left-edge',      { effect: 'cladeHighlightStyle' }),
  select('cladeHighlightRightEdge',    'clade-highlight-right-edge',     { effect: 'cladeHighlightStyle' }),
  range('cladeHighlightPadding',       'clade-highlight-padding',        { effect: 'cladeHighlightStyle' }),
  range('cladeHighlightRadius',        'clade-highlight-radius',         { effect: 'cladeHighlightStyle' }),
  range('cladeHighlightStrokeWidth',   'clade-highlight-stroke-width',   { ...T, effect: 'cladeHighlightStyle', marks: false }),
  range('cladeHighlightFillOpacity',   'clade-highlight-fill-opacity',   { ...T, effect: 'cladeHighlightStyle', marks: false }),
  range('cladeHighlightStrokeOpacity', 'clade-highlight-stroke-opacity', { ...T, effect: 'cladeHighlightStyle', marks: false }),
  // Default highlight colour: set by the theme, there is no control for it.
  value('cladeHighlightColour', { ...T, fallback: '#ffaa00' }),

  // ── Legend ────────────────────────────────────────────────────────────────
  color('legendTextColor',   'legend-text-color',         { ...T, renderer: false, inherit: 'tipLabelColor' }),
  irange('legendFontSize',   'legend-font-size-slider',   { ...T, renderer: false, effect: 'legend' }),
  irange('legendSpacing',    'legend-spacing-slider',     { renderer: false, effect: 'legend' }),
  irange('legendHeightPct',  'legend-height-pct-slider',  { renderer: false, label: pct, effect: 'legend' }),
  places('legendDecimalPlaces',  'legend-decimal-places',  { renderer: false, effect: 'legend' }),
  places('legendDecimalPlaces2', 'legend2-decimal-places', { renderer: false, effect: 'legend' }),
  places('legendDecimalPlaces3', 'legend3-decimal-places', { renderer: false, effect: 'legend' }),
  places('legendDecimalPlaces4', 'legend4-decimal-places', { renderer: false, effect: 'legend' }),
  select('legend2Position',  'legend2-show',              { renderer: false, effect: 'legend' }),
  irange('legendHeightPct2', 'legend2-height-pct-slider', { renderer: false, label: pct, effect: 'legend' }),
  select('legend3Position',  'legend3-show',              { renderer: false, effect: 'legend' }),
  irange('legendHeightPct3', 'legend3-height-pct-slider', { renderer: false, label: pct, effect: 'legend' }),
  select('legend4Position',  'legend4-show',              { renderer: false, effect: 'legend' }),
  irange('legendHeightPct4', 'legend4-height-pct-slider', { renderer: false, label: pct, effect: 'legend' }),

  // ── Axis ──────────────────────────────────────────────────────────────────
  color('axisColor',      'axis-color',             { ...T, renderer: false, effect: 'axisStyle' }),
  irange('axisFontSize',  'axis-font-size-slider',  { ...T, renderer: false, effect: 'axisStyle' }),
  range('axisLineWidth',  'axis-line-width-slider', { ...T, renderer: false, effect: 'axisStyle' }),

  // ── Root-to-tip chart ─────────────────────────────────────────────────────
  // The chart reads its controls itself; a change only has to tell it to restyle.
  ...[
    select('rttXOrigin',              'rtt-x-origin'),
    select('rttGridLines',            'rtt-grid-lines'),
    select('rttAspectRatio',          'rtt-aspect-ratio'),
    select('rttResidBandShow',        'rtt-resid-band-show'),
    color('rttAxisColor',             'rtt-axis-color',                     T),
    color('rttStatsBgColor',          'rtt-stats-bg-color',                 T),
    color('rttStatsTextColor',        'rtt-stats-text-color',               T),
    color('rttRegressionColor',       'rtt-regression-color',               T),
    color('rttResidBandColor',        'rtt-resid-band-color',               T),
    color('rttResidBandFillColor',    'rtt-resid-band-fill-color',          T),
    select('rttRegressionStyle',      'rtt-regression-style',               { ...T, marks: false }),
    select('rttResidBandStyle',       'rtt-resid-band-style',               { ...T, marks: false }),
    irange('rttStatsFontSize',        'rtt-stats-font-size-slider',         { ...T, marks: false }),
    range('rttRegressionWidth',       'rtt-regression-width-slider',        { ...T, marks: false }),
    range('rttResidBandWidth',        'rtt-resid-band-width-slider',        { ...T, marks: false }),
    range('rttResidBandFillOpacity',  'rtt-resid-band-fill-opacity-slider', { ...T, marks: false }),
    irange('rttAxisFontSize',         'rtt-axis-font-size-slider',          { ...T, marks: false }),
    range('rttAxisLineWidth',         'rtt-axis-line-width-slider',         { ...T, marks: false }),
  ].map((row) => ({ ...row, renderer: false, rtt: true })),
  select('rttDateFormat',       'rtt-date-format', { renderer: false, effect: 'rttCalibration' }),
  select('rttMajorLabelFormat', 'rtt-major-label', { renderer: false, effect: 'rttCalibration' }),
  select('rttMinorLabelFormat', 'rtt-minor-label', { renderer: false, effect: 'rttCalibration' }),

  // ── Selection & Hover ─────────────────────────────────────────────────────
  select('selectedLabelStyle', 'selected-label-style', { theme: true, set: 'setSelectedLabelStyle' }),
  ...marker('selectedTip',  true),
  ...marker('selectedNode', false),
  ...marker('tipHover',     true),
  ...marker('nodeHover',    false),
];

/** Keys of every table setting that belongs to a theme. */
export const TABLE_THEME_KEYS = SETTINGS.filter((r) => r.theme).map((r) => r.key);

const _toNum = (row, v) => {
  switch (row.num) {
    case 'int':       return parseInt(v);
    case 'float':     return parseFloat(v);
    case 'intOrNull': return v !== '' && v != null ? parseInt(v) : null;
    default:          return v;
  }
};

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
  const raw = (row) => {
    if (row.kind === 'value') return String(values.get(row.key));
    return row.num === 'intOrNull' ? _toNum(row, el(row)?.value) : el(row)?.value;
  };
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
    if (row.kind === 'range' || row.num === 'intOrNull' ? v == null : !v) return;
    e.value = String(v);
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
        let v = src[row.key];
        if (themeOnly && !v && row.inherit) v = src[row.inherit];
        write(row, v);
      }
    },
    /**
     * Reset every setting that is not part of a theme to its default.
     * Rows with no entry in `defaults` are left as they are.
     */
    applyDefaults(defaults) {
      for (const row of rows) {
        if (row.theme || row.kind === 'value' || !(row.key in defaults)) continue;
        const e = el(row);
        if (!e) continue;
        e.value = defaults[row.key] ?? '';
        syncLabel(row);
      }
    },
    /**
     * Bind a change handler for every row that names a setter, an effect or rtt.
     * On a change: update the value label, flag the theme as Custom (theme
     * rows), update the renderer, save, then the row's follow-ups.
     * @param {(id: string, fn: Function) => void} on
     * @param {object} hooks
     * @param {() => object} hooks.renderer
     * @param {Object<string, (row: object, value: any) => void>} hooks.effects
     * @param {() => void} hooks.markTheme
     * @param {() => void} hooks.save
     * @param {() => void} hooks.syncVisibility
     * @param {() => void} hooks.restyleRtt
     */
    bind(on, hooks) {
      for (const row of rows) {
        if (row.kind === 'value' || !(row.set || row.effect || row.rtt)) continue;
        on(row.id, ({ type } = {}) => {
          // Colour pickers and sliders report continuously through 'input';
          // their trailing 'change' would repeat the same work.
          if (row.kind !== 'select' && type !== 'input') return;
          syncLabel(row);
          if (row.marks ?? row.theme) hooks.markTheme();
          if (row.set) hooks.renderer()?.[row.set](typed(row));
          if (row.effect) hooks.effects[row.effect](row, typed(row));
          hooks.save();
          if (row.sync) hooks.syncVisibility();
          if (row.rtt) hooks.restyleRtt();
        });
      }
    },
  };
}
