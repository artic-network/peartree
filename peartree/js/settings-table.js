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
//   theme     true when the key is part of a theme; changing a theme setting
//             flags the current theme as Custom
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
//   inherit   theme key whose value is used when a theme leaves this one empty
//   label     (value) => text for the control's value label (range rows)
//   labelId   id of the value label (default: id without '-slider', + '-value')
//   fallback  'value' rows: used when a theme or file has no value
//   fill      stored in place of an empty control
//   blank     an empty string is a real value (restored, not skipped)
//   migrate   (value) => value, applied to values read from a file
//   writer    named controller function used to put a value into the control
//   toRenderer  maps the stored value to the renderer's form
//   scale     { toControl, fromControl, format }: the control holds a position,
//             the setting the value it stands for
//   reset     value Reset Settings uses instead of the DEFAULT_SETTINGS entry
//   nullable  an empty control is stored as null
//   deferred  the control's options are filled in later (from a tree's
//             annotations, or the filter list), so the controller restores and
//             resets it once they exist; the table only reads it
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
const deferred = (key, id, extra) => select(key, id, { deferred: true, renderer: false, ...extra });

const T   = { theme: true };
const pct = (v) => v + '%';
const offNull = (v) => (v && v !== 'off' ? v : null);
const orNull  = (v) => v || null;

/**
 * Branch shape width: a multiple of the shape's height, on a slider whose
 * midpoint is 1 and whose halves are logarithmic (0.05–1 and 1–5).
 */
const WIDTH_MIN = 0.05, WIDTH_MID = 1, WIDTH_MAX = 5;
export const BRANCH_SHAPE_WIDTH_SCALE = {
  fromControl(position) {
    const p = Math.max(0, Math.min(100, parseFloat(position) || 0)) / 100;
    return p <= 0.5
      ? WIDTH_MIN * Math.pow(WIDTH_MID / WIDTH_MIN, p / 0.5)
      : WIDTH_MID * Math.pow(WIDTH_MAX / WIDTH_MID, (p - 0.5) / 0.5);
  },
  toControl(value) {
    const w = Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, parseFloat(value) || WIDTH_MID));
    return w <= WIDTH_MID
      ? Math.round(50 * Math.log(w / WIDTH_MIN) / Math.log(WIDTH_MID / WIDTH_MIN))
      : Math.round(50 + 50 * Math.log(w / WIDTH_MID) / Math.log(WIDTH_MAX / WIDTH_MID));
  },
  format(value) {
    return Number.isFinite(value) ? value.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1') : '1';
  },
};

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
  color('canvasBgColor', 'canvas-bg-color', { ...T, renderer: 'bgColor', set: 'setBgColor', effect: 'canvasBg', rtt: true }),
  range('rootStemPct',   'root-stem-pct-slider', { label: pct, effect: 'rootStem' }),
  // Tree style.  A change re-lays-out the tree; the support annotation is with
  // the other selects filled from the tree's annotations, below.
  select('treeStyle',    'tree-style', { writer: 'treeStyle', effect: 'treeStyle' }),
  range('treeStyleSupportThreshold', 'tree-style-threshold-slider', { label: (v) => (+v).toFixed(2), effect: 'treeStyle' }),
  color('branchColor',   'branch-color',    { ...T, set: 'setBranchColor' }),
  range('branchWidth',   'branch-width-slider', { ...T, set: 'setBranchWidth' }),
  range('elbowRadius',   'elbow-radius-slider', { ...T, effect: 'elbowRadius' }),

  // ── Tip labels ────────────────────────────────────────────────────────────
  irange('tipLabelFontSize', 'font-size-slider', { ...T, set: 'setFontSize' }),
  color('tipLabelColor',     'label-color',      { ...T, set: 'setLabelColor' }),
  select('tipLabelAlign',    'tip-label-align',  { set: 'setTipLabelAlign' }),
  irange('tipLabelSpacing',  'tip-label-spacing-slider', { set: 'setTipLabelSpacing' }),
  places('tipLabelDecimalPlaces', 'tip-label-decimal-places', { effect: 'rendererSettings' }),

  // ── Tip-label shapes ──────────────────────────────────────────────────────
  select('tipLabelShape',           'tip-label-shape', { effect: 'tipLabelShapes' }),
  color('tipLabelShapeColor',       'tip-label-shape-color', { ...T, inherit: 'tipShapeColor', set: 'setTipLabelShapeColor' }),
  irange('tipLabelShapeSize',       'tip-label-shape-size-slider',        { set: 'setTipLabelShapeSize' }),
  irange('tipLabelShapeMarginLeft', 'tip-label-shape-margin-left-slider', { set: 'setTipLabelShapeMarginLeft' }),
  irange('tipLabelShapeSpacing',    'tip-label-shape-spacing-slider',     { set: 'setTipLabelShapeSpacing' }),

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
  select('nodeLabelPosition', 'node-label-position',         { set: 'setNodeLabelPosition' }),
  irange('nodeLabelFontSize', 'node-label-font-size-slider', { ...T, set: 'setNodeLabelFontSize' }),
  color('nodeLabelColor',     'node-label-color',            { ...T, set: 'setNodeLabelColor' }),
  irange('nodeLabelSpacing',  'node-label-spacing-slider',   { ...T, set: 'setNodeLabelSpacing' }),
  places('nodeLabelDecimalPlaces', 'node-label-decimal-places', { effect: 'rendererSettings' }),

  // ── Branch labels ─────────────────────────────────────────────────────────
  select('branchLabelPosition', 'branch-label-position',         { set: 'setBranchLabelPosition' }),
  irange('branchLabelFontSize', 'branch-label-font-size-slider', { ...T, set: 'setBranchLabelFontSize' }),
  color('branchLabelColor',     'branch-label-color',            { ...T, set: 'setBranchLabelColor' }),
  irange('branchLabelSpacing',  'branch-label-spacing-slider',   { ...T, set: 'setBranchLabelSpacing' }),
  places('branchLabelDecimalPlaces', 'branch-label-decimal-places', { effect: 'rendererSettings' }),

  // ── Branch shapes ─────────────────────────────────────────────────────────
  // _applyBranchShapeSettings() pushes the whole group to the renderer.
  select('branchShape', 'branch-shape', { fill: 'off', writer: 'branchShape', effect: 'branchShapeMode' }),
  select('branchShapeColourBy', 'branch-shape-colour-by',
    { blank: true, reset: '', toRenderer: orNull, effect: 'branchShapeColourBy' }),
  select('branchShapeCountBy', 'branch-shape-count-by', { blank: true, toRenderer: orNull, effect: 'branchShape' }),
  ...[
    range('branchShapeWidth',      'branch-shape-width-slider', { scale: BRANCH_SHAPE_WIDTH_SCALE }),
    irange('branchShapeHeightPct', 'branch-shape-height-slider'),
    select('branchShapeAlign',     'branch-shape-align'),
    irange('branchShapeSpacing',   'branch-shape-spacing-slider'),
    color('branchShapeColor',      'branch-shape-color',      T),
    irange('branchShapeHalo',      'branch-shape-halo-slider'),
    color('branchShapeHaloColor',  'branch-shape-halo-color', T),
  ].map((row) => ({ ...row, effect: 'branchShape' })),

  // ── Node bars ─────────────────────────────────────────────────────────────
  // Which bars are drawn, and how they are clipped, reach the renderer in a
  // different form (see _buildRendererSettings in peartree.js).
  select('nodeBarsEnabled', 'node-bars-show',    { renderer: false, effect: 'nodeBars' }),
  select('nodeBarsClipTo',  'node-bars-clip-to', { renderer: false, effect: 'nodeBars' }),
  select('nodeBarsRange',   'node-bars-range',   { renderer: false, effect: 'nodeBars' }),
  color('nodeBarsColor',         'node-bars-color',          { ...T, effect: 'nodeBars' }),
  irange('nodeBarsWidth',        'node-bars-width-slider',   { ...T, effect: 'nodeBars' }),
  range('nodeBarsFillOpacity',   'node-bars-fill-opacity',   { ...T, effect: 'nodeBars' }),
  range('nodeBarsStrokeOpacity', 'node-bars-stroke-opacity', { ...T, effect: 'nodeBars' }),
  select('nodeBarsLine',         'node-bars-median',         { effect: 'nodeBars' }),

  // ── Collapsed clades ──────────────────────────────────────────────────────
  // 'collapsedSize' effects change the space a clade shape needs, so they may
  // re-lay-out the tree; 'rendererSettings' effects only repaint.
  select('collapsedCladeShape',         'collapsed-clade-shape', { effect: 'collapsedShape' }),
  select('collapsedCladeSizeBy',        'collapsed-clade-size-by',         { effect: 'collapsedSize' }),
  select('collapsedCladePosition',      'collapsed-clade-position',        { effect: 'rendererSettings' }),
  irange('collapsedCladeMaxSize',       'collapsed-clade-max-size-slider', { effect: 'collapsedSize' }),
  // Span and Spacing are stored as percentages; the renderer takes fractions
  // (see _buildRendererSettings in peartree.js).
  irange('collapsedCladeSpanPct',       'collapsed-clade-span-slider',     { renderer: false, label: pct, effect: 'collapsedRelayout' }),
  irange('collapsedCladeSpacingPct',    'collapsed-clade-spacing-slider',  { renderer: false, label: pct, effect: 'collapsedRelayout' }),
  range('collapsedCladeOpacity',        'collapsed-opacity-slider',        { effect: 'rendererSettings' }),
  range('collapsedCladeStrokeWidth',    'collapsed-stroke-width-slider',   { ...T, effect: 'collapsedSize' }),
  range('collapsedCladeStrokeOpacity',  'collapsed-stroke-opacity-slider', { ...T, effect: 'rendererSettings' }),
  irange('collapsedCladeHaloSize',      'collapsed-clade-halo-slider',     { ...T, effect: 'collapsedSize' }),
  color('collapsedCladeBgColor',        'collapsed-clade-bg-color',        { ...T, inherit: 'tipShapeBgColor', effect: 'rendererSettings' }),
  irange('collapsedCladeFontSize',      'collapsed-clade-font-size-slider', { ...T, effect: 'rendererSettings' }),

  // ── Clade highlights ──────────────────────────────────────────────────────
  select('cladeHighlightLeftEdge',     'clade-highlight-left-edge',      { effect: 'cladeHighlightStyle' }),
  select('cladeHighlightRightEdge',    'clade-highlight-right-edge',     { effect: 'cladeHighlightStyle' }),
  range('cladeHighlightPadding',       'clade-highlight-padding',        { effect: 'cladeHighlightStyle' }),
  range('cladeHighlightRadius',        'clade-highlight-radius',         { effect: 'cladeHighlightStyle' }),
  range('cladeHighlightStrokeWidth',   'clade-highlight-stroke-width',   { ...T, effect: 'cladeHighlightStyle' }),
  range('cladeHighlightFillOpacity',   'clade-highlight-fill-opacity',   { ...T, effect: 'cladeHighlightStyle' }),
  range('cladeHighlightStrokeOpacity', 'clade-highlight-stroke-opacity', { ...T, effect: 'cladeHighlightStyle' }),
  // Default highlight colour: set by the theme, there is no control for it.
  value('cladeHighlightColour', { ...T, fallback: '#ffaa00' }),

  // ── Legend ────────────────────────────────────────────────────────────────
  color('legendTextColor',   'legend-text-color',         { ...T, renderer: false, inherit: 'tipLabelColor', effect: 'legendTextColor' }),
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

  select('axisShow', 'axis-show',
    { renderer: false, migrate: (v) => (v === 'on' ? 'forward' : v), effect: 'axis' }),
  select('axisDateFormat',       'axis-date-format',    { renderer: 'calDateFormat', effect: 'axisTicks' }),
  // The minor intervals on offer depend on the major interval.
  select('axisMajorInterval',    'axis-major-interval', { renderer: false, effect: 'axisMajorInterval' }),
  select('axisMinorInterval',    'axis-minor-interval', { renderer: false, effect: 'axisTicks' }),
  select('axisMajorLabelFormat', 'axis-major-label',    { renderer: false, effect: 'axisTicks' }),
  select('axisMinorLabelFormat', 'axis-minor-label',    { renderer: false, effect: 'axisTicks' }),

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
    select('rttRegressionStyle',      'rtt-regression-style',               { ...T }),
    select('rttResidBandStyle',       'rtt-resid-band-style',               { ...T }),
    irange('rttStatsFontSize',        'rtt-stats-font-size-slider',         { ...T }),
    range('rttRegressionWidth',       'rtt-regression-width-slider',        { ...T }),
    range('rttResidBandWidth',        'rtt-resid-band-width-slider',        { ...T }),
    range('rttResidBandFillOpacity',  'rtt-resid-band-fill-opacity-slider', { ...T }),
    irange('rttAxisFontSize',         'rtt-axis-font-size-slider',          { ...T }),
    range('rttAxisLineWidth',         'rtt-axis-line-width-slider',         { ...T }),
  ].map((row) => ({ ...row, renderer: false, rtt: true })),
  select('rttDateFormat',       'rtt-date-format', { renderer: false, effect: 'rttCalibration' }),
  select('rttMajorInterval',    'rtt-major-interval', { renderer: false, effect: 'rttMajorInterval' }),
  select('rttMinorInterval',    'rtt-minor-interval', { renderer: false, effect: 'rttCalibration' }),
  select('rttMajorLabelFormat', 'rtt-major-label', { renderer: false, effect: 'rttCalibration' }),
  select('rttMinorLabelFormat', 'rtt-minor-label', { renderer: false, effect: 'rttCalibration' }),

  // ── Selects filled from the tree's annotations ───────────────────────────
  deferred('tipColourBy',           'tip-colour-by'),
  deferred('nodeColourBy',          'node-colour-by'),
  deferred('branchColourBy',        'branch-colour-by', { renderer: 'branchColourBy', toRenderer: orNull }),
  deferred('labelColourBy',         'label-colour-by'),
  deferred('tipLabelShow',          'tip-label-show'),
  deferred('tipLabelShapeColourBy', 'tip-label-shape-colour-by'),
  deferred('nodeLabelAnnotation',   'node-label-show',   { renderer: 'nodeLabelAnnotation', toRenderer: orNull }),
  deferred('nodeLabelColourBy',     'node-label-colour-by'),
  deferred('branchLabelAnnotation', 'branch-label-show', { renderer: 'branchLabelAnnotation', toRenderer: orNull }),
  deferred('branchLabelColourBy',   'branch-label-colour-by'),
  deferred('legendAnnotation',      'legend-annotation'),
  deferred('legendAnnotation2',     'legend-annotation-2'),
  deferred('legendAnnotation3',     'legend-annotation-3'),
  deferred('legendAnnotation4',     'legend-annotation-4'),
  deferred('axisDateAnnotation',    'axis-date-annotation'),
  deferred('treeStyleSupportAnnotation', 'tree-style-support', { renderer: 'treeStyleSupportAnnotation', effect: 'treeStyle' }),

  // ── Filter selects (filled from the filter list) ──────────────────────────
  ...[
    ['nodeBarsFilter', 'node-bars-filter'], ['nodeLabelsFilter', 'node-labels-filter'],
    ['branchLabelsFilter', 'branch-labels-filter'], ['branchShapesFilter', 'branch-shapes-filter'],
    ['tipLabelsFilter', 'tip-labels-filter'], ['nodeShapesFilter', 'node-shapes-filter'],
    ['tipShapesFilter', 'tip-shapes-filter'],
  ].map(([key, id]) => deferred(key, id, { nullable: true, renderer: key, toRenderer: orNull, effect: 'filterSelects' })),

  // ── Selection & Hover ─────────────────────────────────────────────────────
  select('selectedLabelStyle', 'selected-label-style', { theme: true, set: 'setSelectedLabelStyle' }),
  ...marker('selectedTip',  true),
  ...marker('selectedNode', false),
  ...marker('tipHover',     true),
  ...marker('nodeHover',    false),
];

// ── Typefaces ────────────────────────────────────────────────────────────────
// Each typeface is a pair of selects: the typeface, and a style whose options
// depend on the typeface chosen.  The first pair is the main typeface; in the
// others an empty value means "follow the main typeface / style".
//
//   key, id            typeface setting and its select
//   styleKey, styleId  style setting and its select
//   theme              both settings are part of a theme
//   main               the main typeface (no empty "Theme" option)
//   renderer           TreeRenderer settings keys [typeface, style], if it takes them
//   effect             controller effect run when either select changes
//   alias              [typeface, style] keys accepted from older saved settings
export const TYPEFACE_SETTINGS = [
  { key: 'typeface', id: 'font-family-select', styleKey: 'typefaceStyle', styleId: 'font-typeface-style-select',
    theme: true, main: true, renderer: ['typefaceKey', 'typefaceStyle'], effect: 'mainTypeface' },
  { key: 'tipLabelTypefaceKey', id: 'typeface-select', styleKey: 'tipLabelTypefaceStyle', styleId: 'typeface-style-select',
    renderer: ['tipLabelTypefaceKey', 'tipLabelTypefaceStyle'], effect: 'rendererSettings' },
  { key: 'nodeLabelTypefaceKey', id: 'node-label-typeface-select', styleKey: 'nodeLabelTypefaceStyle', styleId: 'node-label-typeface-style-select',
    theme: true, renderer: ['nodeLabelTypefaceKey', 'nodeLabelTypefaceStyle'], effect: 'nodeLabelTypeface' },
  { key: 'branchLabelTypefaceKey', id: 'branch-label-typeface-select', styleKey: 'branchLabelTypefaceStyle', styleId: 'branch-label-typeface-style-select',
    theme: true, renderer: ['branchLabelTypefaceKey', 'branchLabelTypefaceStyle'], effect: 'branchLabelTypeface' },
  { key: 'collapsedCladeTypefaceKey', id: 'collapsed-clade-typeface-select', styleKey: 'collapsedCladeTypefaceStyle', styleId: 'collapsed-clade-typeface-style-select',
    theme: true, renderer: ['collapsedCladeTypefaceKey', 'collapsedCladeTypefaceStyle'], effect: 'rendererSettings' },
  { key: 'legendTypefaceKey', id: 'legend-font-family-select', styleKey: 'legendTypefaceStyle', styleId: 'legend-typeface-style-select',
    theme: true, effect: 'legendTypeface', alias: ['legendFontFamily', 'legendFontStyle'] },
  { key: 'axisTypefaceKey', id: 'axis-font-family-select', styleKey: 'axisTypefaceStyle', styleId: 'axis-typeface-style-select',
    theme: true, effect: 'axisStyle' },
  { key: 'rttAxisTypefaceKey', id: 'rtt-axis-font-family-select', styleKey: 'rttAxisTypefaceStyle', styleId: 'rtt-axis-typeface-style-select',
    theme: true, effect: 'restyleRtt' },
];

// ── List settings ───────────────────────────────────────────────────────────
// Settings stored as an array, one element per repeated control ("2–4" sets).
//
//   key         settings key (an array)
//   ids         the control ids, in array order
//   kind        'color' | 'range' | 'select'
//   fill        stored in place of an empty or missing control
//   num         'int' | 'float' — element type the renderer wants
//   renderer    TreeRenderer settings key (default: same as key; false = none)
//   toRenderer  maps a stored element to the renderer's form
//   blank       an empty string is a real value (restored, not skipped)
//   writer      named controller function used to put a value into the control
//   reset       value Reset Settings uses instead of the DEFAULT_SETTINGS entry
//   themeKeys   per-element theme keys (the elements are theme settings)
//   effect      controller effect, called with (row, value, index)
//   sync        re-run control visibility after a change
const set234 = (f) => [2, 3, 4].map(f);
const list = (key, ids, kind, extra) => ({ key, ids, kind, ...extra });

/** Number of extra tip-label shapes (shapes 2–10). */
export const EXTRA_TIP_LABEL_SHAPES = 9;
const shapes2to10 = (f) => Array.from({ length: EXTRA_TIP_LABEL_SHAPES }, (_, i) => f(i + 2));

export const LIST_SETTINGS = [
  // Tip labels 2–4
  list('tipLabelsExtra',        set234((n) => `tip-label${n}-show`),   'select', { effect: 'rendererSettings', sync: true }),
  list('tipLabelsExtraLayouts', set234((n) => `tip-label${n}-layout`), 'select', { effect: 'rendererSettings' }),
  // Tip-label shapes 2–10
  list('tipLabelShapesExtra', shapes2to10((n) => `tip-label-shape-${n}`), 'select', { effect: 'tipLabelShapes' }),
  list('tipLabelShapeExtraColourBys', shapes2to10((n) => `tip-label-shape-${n}-colour-by`), 'select',
    { renderer: false, blank: true, reset: '', effect: 'tipLabelShapeExtraColourBy' }),
  // Branch shapes 2–4
  list('branchShapesExtra', set234((n) => `branch-shape-${n}`), 'select',
    { fill: 'off', writer: 'branchShape', effect: 'branchShapeMode' }),
  list('branchShapesExtraColors', set234((n) => `branch-shape-${n}-color`), 'color',
    { fill: '#aaaaaa', themeKeys: set234((n) => `branchShape${n}Color`), effect: 'branchShape' }),
  list('branchShapesExtraColourBys', set234((n) => `branch-shape-${n}-colour-by`), 'select',
    { blank: true, reset: '', toRenderer: orNull, effect: 'branchShapeExtraColourBy' }),
  list('branchShapesExtraCountBys', set234((n) => `branch-shape-${n}-count-by`), 'select',
    { blank: true, toRenderer: orNull, effect: 'branchShape' }),
  // Node bars 2–4
  list('nodeBarsExtraEnabled', set234((n) => `node-bars-show-${n}`), 'select',
    { fill: 'off', renderer: 'nodeBarsExtraHpdKeys', toRenderer: offNull, effect: 'nodeBars' }),
  list('nodeBarsExtraClipTo', set234((n) => `node-bars-${n}-clip-to`), 'select',
    { fill: 'off', toRenderer: offNull, effect: 'nodeBars' }),
  list('nodeBarsExtraWidths', set234((n) => `node-bars-${n}-width-slider`), 'range',
    { fill: '6', num: 'int', effect: 'nodeBars' }),
  list('nodeBarsExtraColors', set234((n) => `node-bars-${n}-color`), 'color',
    { fill: '#2aa198', effect: 'nodeBars' }),
  list('nodeBarsExtraFillOpacities', set234((n) => `node-bars-${n}-fill-opacity`), 'range',
    { fill: '0.22', num: 'float', effect: 'nodeBars' }),
  list('nodeBarsExtraStrokeOpacities', set234((n) => `node-bars-${n}-stroke-opacity`), 'range',
    { fill: '0.55', num: 'float', effect: 'nodeBars' }),
];

/** Keys of every table setting that belongs to a theme. */
export const TABLE_THEME_KEYS = [
  ...SETTINGS.filter((r) => r.theme).map((r) => r.key),
  ...TYPEFACE_SETTINGS.filter((p) => p.theme).flatMap((p) => [p.key, p.styleKey]),
  ...LIST_SETTINGS.flatMap((r) => r.themeKeys ?? []),
];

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
 * @param {object[]} [opts.typefaces]
 * @param {object[]} [opts.lists]
 * @param {Object<string, (el: HTMLElement, value: string) => void>} [opts.writers]
 *        named functions for list rows that need more than `el.value = v`
 * @param {(typefaceKey: string, styleEl: HTMLElement, current: string|undefined, withFollowOption: boolean) => void} [opts.populateStyles]
 *        fills a style select with the styles of a typeface and selects `current`
 * @param {(typefaceKey: string) => string|undefined} [opts.defaultStyle]
 */
export function createSettings({ $, rows = SETTINGS, typefaces = TYPEFACE_SETTINGS, lists = LIST_SETTINGS,
                                 populateStyles = () => {}, defaultStyle = () => undefined, writers = {} }) {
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
    if (!lbl || !e) return;
    if (row.scale) lbl.textContent = row.scale.format(row.scale.fromControl(e.value));
    else lbl.textContent = row.label ? row.label(e.value) : e.value;
  };

  /** The setting as stored (a string, like a control's value). */
  const raw = (row) => {
    if (row.kind === 'value') return String(values.get(row.key));
    const v = el(row)?.value;
    if (row.scale) return String(+row.scale.fromControl(v).toFixed(4));
    if (row.fill != null) return v || row.fill;
    if (row.nullable) return v || null;
    return row.num === 'intOrNull' ? _toNum(row, v) : v;
  };
  /** The setting as the renderer wants it. */
  const typed = (row) => {
    if (row.kind === 'value') return values.get(row.key);
    if (row.scale) return row.scale.fromControl(el(row)?.value);
    return row.toRenderer ? row.toRenderer(raw(row)) : _toNum(row, el(row)?.value);
  };
  /** Put a value into a row's control, whatever it is. */
  const put = (row, e, v) => {
    if (row.writer) writers[row.writer](e, v);
    else e.value = String(row.scale ? row.scale.toControl(v) : v);
    syncLabel(row);
  };

  /** Put one value into its control (and label).  Missing values are left alone. */
  const write = (row, v) => {
    if (row.kind === 'value') {
      if (v != null) values.set(row.key, _toNum(row, v));
      return;
    }
    const e = el(row);
    if (!e) return;
    // Sliders accept 0, and '' is a real value for `blank` rows; other
    // colours and selects ignore empty strings.
    if (row.kind === 'range' || row.num === 'intOrNull' || row.blank ? v == null : !v) return;
    put(row, e, row.migrate ? row.migrate(v) : v);
  };

  // ── List rows ───────────────────────────────────────────────────────────────
  const listByKey = new Map(lists.map((r) => [r.key, r]));
  const listEls = (row) => {
    if (!els.has(row.key)) els.set(row.key, row.ids.map((id) => $(id)));
    return els.get(row.key);
  };
  /** Element `i` of a list setting as stored. */
  const listValue = (row, e) => (row.fill != null ? (e?.value || row.fill) : (e?.value ?? ''));
  const listRaw = (row) => listEls(row).map((e) => listValue(row, e));
  const listTyped = (row) => listRaw(row).map((v) => (row.toRenderer ? row.toRenderer(v) : _toNum(row, v)));
  const listLabel = (row, i) => {
    if (row.kind !== 'range') return;
    const lbl = $(`${row.ids[i].replace(/-slider$/, '')}-value`), e = listEls(row)[i];
    if (lbl && e) lbl.textContent = e.value;
  };
  const listSet = (row, i, v) => {
    const e = listEls(row)[i];
    if (!e) return;
    if (row.writer) writers[row.writer](e, v); else e.value = String(v);
    listLabel(row, i);
  };
  const listWrite = (row, arr) => {
    if (!Array.isArray(arr)) return;
    arr.slice(0, row.ids.length).forEach((v, i) => {
      // Sliders accept 0, and '' is a real value for `blank` rows.
      if (row.kind === 'range' || row.blank ? v == null : !v) return;
      listSet(row, i, v);
    });
  };

  // ── Typeface pairs ──────────────────────────────────────────────────────────
  const mainPair = typefaces.find((p) => p.main);
  const mainKey  = () => (mainPair ? $(mainPair.id)?.value : '') || '';
  /** Refill a pair's style select for its current typeface, selecting `style`. */
  const fillStyles = (pair, style) => {
    const styleEl = $(pair.styleId);
    if (styleEl) populateStyles($(pair.id)?.value || mainKey(), styleEl, style, !pair.main);
  };
  const applyTypefaces = (src, themeOnly, partial) => {
    for (const pair of typefaces) {
      const keyEl = $(pair.id);
      const [aliasKey, aliasStyle] = pair.alias ?? [];
      const tf    = src[pair.key] ?? (aliasKey ? src[aliasKey] : undefined);
      const style = src[pair.styleKey] ?? (aliasStyle ? src[aliasStyle] : undefined);
      if (themeOnly) {
        // A theme sets every typeface: pairs it does not define (and pairs
        // that are not theme settings) go back to following the main typeface.
        if (keyEl) keyEl.value = (pair.theme ? tf : '') || '';
        fillStyles(pair, pair.theme ? style : '');
      } else if (partial) {
        // Only pairs that `src` mentions; a style it leaves out is kept.
        if (tf === undefined && style === undefined) continue;
        if (keyEl && tf) keyEl.value = tf;
        fillStyles(pair, style ?? $(pair.styleId)?.value);
      } else {
        if (keyEl && tf) keyEl.value = tf;
        fillStyles(pair, style);
      }
    }
  };

  return {
    rows,
    has: (key) => byKey.has(key) || listByKey.has(key),
    /** The controls of a list setting, in array order. */
    controls: (key) => listEls(listByKey.get(key)),
    /** { key: stored value } for every row with a control or value. */
    snapshot() {
      const out = {};
      for (const row of rows) out[row.key] = raw(row);
      for (const pair of typefaces) {
        out[pair.key]      = $(pair.id)?.value || '';
        out[pair.styleKey] = $(pair.styleId)?.value || '';
      }
      for (const row of lists) {
        out[row.key] = listRaw(row);
        row.themeKeys?.forEach((k, i) => { out[k] = out[row.key][i]; });
      }
      return out;
    },
    /** Typed settings for TreeRenderer.setSettings(), keyed by renderer key. */
    rendererSettings() {
      const out = {};
      for (const row of rows) {
        if (row.renderer === false) continue;
        out[row.renderer ?? row.key] = typed(row);
      }
      for (const pair of typefaces) {
        if (!pair.renderer) continue;
        const tf = $(pair.id)?.value, style = $(pair.styleId)?.value;
        // The renderer needs a concrete main typeface and style; for the
        // others null means "follow the main one".
        out[pair.renderer[0]] = pair.main ? tf : (tf || null);
        out[pair.renderer[1]] = pair.main ? (style || defaultStyle(tf) || 'Regular') : (style || null);
      }
      for (const row of lists) {
        if (row.renderer !== false) out[row.renderer ?? row.key] = listTyped(row);
      }
      return out;
    },
    /**
     * Write values (a theme, saved settings or tree-file settings) to the controls.
     * @param {object}  src
     * @param {object}  [opts]
     * @param {boolean} [opts.themeOnly]  only rows that belong to a theme
     * @param {boolean} [opts.partial]    `src` is a few settings to change, not a
     *                                    whole set: what it leaves out is untouched
     */
    apply(src, { themeOnly = false, partial = false } = {}) {
      if (!src) return;
      for (const row of rows) {
        if (row.deferred || (themeOnly && !row.theme)) continue;
        let v = src[row.key];
        if (themeOnly && !v && row.inherit) v = src[row.inherit];
        write(row, v);
      }
      applyTypefaces(src, themeOnly, partial);
      for (const row of lists) {
        if (themeOnly) row.themeKeys?.forEach((k, i) => listSet(row, i, src[k] || row.fill));
        else listWrite(row, src[row.key]);
      }
    },
    /**
     * Reset every setting that is not part of a theme to its default.
     * Rows with no entry in `defaults` are left as they are.
     */
    applyDefaults(defaults) {
      for (const row of rows) {
        if (row.theme || row.deferred || row.kind === 'value') continue;
        if (row.reset === undefined && !(row.key in defaults)) continue;
        const e = el(row);
        if (e) put(row, e, row.reset ?? defaults[row.key] ?? '');
      }
      for (const row of lists) {
        if (row.themeKeys) continue;
        row.ids.forEach((_, i) => listSet(row, i, row.reset ?? defaults[row.key]?.[i] ?? row.fill ?? ''));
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
          if (row.theme) hooks.markTheme();
          if (row.set) hooks.renderer()?.[row.set](typed(row));
          if (row.effect) hooks.effects[row.effect](row, typed(row));
          hooks.save();
          if (row.sync) hooks.syncVisibility();
          if (row.rtt) hooks.restyleRtt();
        });
      }
      for (const row of lists) {
        if (!row.effect) continue;
        row.ids.forEach((id, i) => on(id, ({ type } = {}) => {
          if (row.kind !== 'select' && type !== 'input') return;
          listLabel(row, i);
          if (row.themeKeys) hooks.markTheme();
          hooks.effects[row.effect](row, listTyped(row)[i], i);
          hooks.save();
          if (row.sync) hooks.syncVisibility();
        }));
      }
      for (const pair of typefaces) {
        const changed = () => {
          if (pair.theme) hooks.markTheme();
          hooks.effects[pair.effect](pair);
          hooks.save();
        };
        on(pair.id, () => {
          fillStyles(pair, '');
          // Pairs following the main typeface take their style list from it.
          if (pair.main) for (const p of typefaces) if (!p.main && !$(p.id)?.value) fillStyles(p, '');
          changed();
        });
        on(pair.styleId, changed);
      }
    },
  };
}
