/** Path to the bundled example tree, relative to the peartree/ directory.
 *  @deprecated Use EXAMPLE_DATASETS[0].path instead. */
export const EXAMPLE_TREE_PATH = 'data/ebov.tree';

/** Key used for the embedded settings block in saved NEXUS files: [peartree={...}] */
export const APP_SETTINGS_KEY = 'peartree';

/** Base URL for the PearTree manual. */
export const HELP_MANUAL_URL = 'http://peartree.live/manual';

/** Mapping from help panel section titles to manual anchors. */
export const HELP_MANUAL_ANCHORS = {
  'Interface Overview': '#chapter-1-the-interface-at-a-glance',
  'Opening a Tree File': '#chapter-2-loading-trees',
  'Toolbar Buttons': '#toolbar',
  'Highlighting Clades': '#clade-highlights',
  'Mouse & Trackpad': '#chapter-4-navigating-the-tree',
  'Keyboard Shortcuts': '#appendix-a-keyboard-shortcuts',
  'Hyperbolic Lens': '#chapter-5-the-hyperbolic-lens',
  'Selection Modes': '#chapter-6-selecting-and-filtering',
  'Rerooting the Tree': '#chapter-11-rooting-and-rerooting',
  'Subtree Navigation': '#subtree-navigation',
  'Hide / Show Subtrees': '#hide-show-subtrees',
  'Collapse / Expand Clades': '#collapse-expand-clades',
  'Node Info (⌘I)': '#node-info',
  'Importing Annotations (⌘⇧A)': '#chapter-3-importing-annotations',
  'Annotation Manager': '#annotation-manager',
  'Exporting the Tree (⌘E)': '#exporting-the-tree-file',
  'Exporting a Graphic (⌘⇧E)': '#exporting-a-graphic',
  'Visual Options Palette': '#visual-options-palette',
  'Branches': '#tree-appearance',
  'Tip Labels (multi-label)': '#tip-labels',
  'Branch Shapes': '#branch-shapes',
  'Data Table Panel': '#chapter-13-the-data-table-panel',
  'Status Bar': '#status-bar',
  'Settings Persistence': '#chapter-15-settings-and-persistence',
  'Data Formats': '#data-formats',
};

/**
 * Fields shown in the Alt/Option-hover node tooltip, in order from top to bottom.
 *
 * Each entry is an object with:
 *   key     {string}   Annotation key (or built-in sentinel):
 *                        '__divergence__'         – distance from root
 *                        '__age__'                – height from root (time-trees)
 *                        '__branch_length__'      – length of the branch above
 *                        '__tips_below__'         – number of descendant tips
 *                        '__cal_date__'           – calibrated calendar date
 *                        Any annotation key from the tree (e.g. 'bootstrap', 'location')
 *   label   {string}   Display label shown to the left of the value.
 *   onTips  {boolean}  Show this row for tip nodes.          (default: true)
 *   onNodes {boolean}  Show this row for internal nodes.     (default: true)
 *
 * Additionally, the active "Colour by" annotation value is always appended
 * automatically (for tips: tip colour-by; for nodes: node colour-by).
 */
export const NODE_TOOLTIP_FIELDS = [
  { key: '__divergence__',    label: 'Divergence',   onTips: true,  onNodes: true  },
  { key: '__age__',           label: 'Age',          onTips: true,  onNodes: true  },
  { key: '__cal_date__',      label: 'Date',         onTips: true,  onNodes: true  },
  { key: '__branch_length__', label: 'Branch',       onTips: true,  onNodes: true  },
  { key: '__tips_below__',    label: 'Tips below',   onTips: false, onNodes: true  },
];

/**
 * Example datasets shown in the "Example" tab of the Open Tree dialog.
 * Each entry has:
 *   title   {string}  Short name shown on the load button.
 *   description {string}  One-line description shown above the button.
 *   path    {string}  Path to the tree file, relative to the peartree/ directory.
 */
export const EXAMPLE_DATASETS = [
  {
    title:       'Ebola virus (EBOV)',
    description: 'Phylogenetic tree from the 2014–2016 West Africa epidemic.',
    path:        'data/ebov.tree',
  },
  {
    title:       'SARS-CoV-2 (15K)',
    description: 'Large SARS-CoV-2 tree with ~15,000 sequences.',
    path:        'data/SARS-CoV-2_15K.tree',
  },
  {
    title:       'Variola virus (VARV)',
    description: 'Smallpox virus (variola) phylogeny.',
    path:        'data/VARV.tree',
  },
];

/** Root URL of the deployed site — used as a fallback when a relative path
 *  fails (e.g. when the HTML file is opened directly from disk). */
export const PEARTREE_BASE_URL = 'http://peartree.live/';

/**
 * All property keys that a fully-specified base theme must define.
 * The theme named by DEFAULT_SETTINGS.defaultTheme must contain every key here.
 * Other themes (user themes, non-base built-ins) may be sparse — missing keys
 * are filled in from the base theme at applyTheme() time.
 */
export const REQUIRED_THEME_KEYS = [
  // Tree
  'canvasBgColor',
  // Branches
  'branchColor', 'branchWidth', 'elbowRadius',
  // Tip Labels
  'tipLabelFontSize', 'tipLabelColor',
  // Label Shapes
  'tipLabelShapeColor',
  // Tip Shapes
  'tipShapeSize', 'tipShapeColor', 'tipShapeHaloSize', 'tipShapeBgColor',
  // Node Shapes
  'nodeShapeSize', 'nodeShapeColor', 'nodeShapeHaloSize', 'nodeShapeBgColor',
  // Branch Shapes
  'branchShapeColor', 'branchShapeHaloColor', 'branchShape2Color', 'branchShape3Color', 'branchShape4Color',
  // Node Labels
  'nodeLabelFontSize', 'nodeLabelTypefaceKey', 'nodeLabelTypefaceStyle',
  'nodeLabelColor', 'nodeLabelSpacing',
  // Branch Labels
  'branchLabelFontSize', 'branchLabelTypefaceKey', 'branchLabelTypefaceStyle',
  'branchLabelColor', 'branchLabelSpacing',
  // Node Bars
  'nodeBarsColor', 'nodeBarsWidth', 'nodeBarsFillOpacity', 'nodeBarsStrokeOpacity',
  // Paint brush / clade-highlight colour picker
  'paintColour',
  // Clade Highlights
  'cladeHighlightFillOpacity', 'cladeHighlightStrokeOpacity', 'cladeHighlightStrokeWidth',
  'cladeHighlightColour',
  // Collapsed Clades
  'collapsedCladeFontSize', 'collapsedCladeStrokeWidth', 'collapsedCladeStrokeOpacity',
  'collapsedCladeTypefaceKey', 'collapsedCladeTypefaceStyle',
  // Legend
  'legendTextColor', 'legendFontSize', 'legendTypefaceKey', 'legendTypefaceStyle',
  // Axis
  'axisColor', 'axisFontSize', 'axisTypefaceKey', 'axisTypefaceStyle', 'axisLineWidth',
  // Root-to-tip: regression line
  'rttRegressionStyle', 'rttRegressionColor', 'rttRegressionWidth',
  // Root-to-tip: residual band (±2σ)
  'rttResidBandColor', 'rttResidBandStyle', 'rttResidBandWidth', 'rttResidBandFillColor', 'rttResidBandFillOpacity',
  // Root-to-tip: statistics box
  'rttStatsBgColor', 'rttStatsTextColor', 'rttStatsFontSize',
  // Root-to-tip: axes
  'rttAxisColor', 'rttAxisFontSize', 'rttAxisLineWidth', 'rttAxisTypefaceKey', 'rttAxisTypefaceStyle',
  // Theme (global typeface)
  'typeface', 'typefaceStyle',
  // Selection & Hover: selected tips
  'selectedLabelStyle',
  'selectedTipGrowthFactor', 'selectedTipGrowth', 'selectedTipFillColor', 'selectedTipMinSize',
  'selectedTipFillOpacity', 'selectedTipStrokeColor', 'selectedTipStrokeWidth', 'selectedTipStrokeOpacity',
  // Selection & Hover: MRCA node
  'selectedNodeGrowthFactor', 'selectedNodeGrowth', 'selectedNodeFillColor', 'selectedNodeMinSize',
  'selectedNodeFillOpacity', 'selectedNodeStrokeColor', 'selectedNodeStrokeWidth', 'selectedNodeStrokeOpacity',
  // Selection & Hover: tip hover
  'tipHoverGrowthFactor', 'tipHoverGrowth', 'tipHoverFillColor', 'tipHoverMinSize',
  'tipHoverFillOpacity', 'tipHoverStrokeColor', 'tipHoverStrokeWidth', 'tipHoverStrokeOpacity',
  // Selection & Hover: node hover
  'nodeHoverGrowthFactor', 'nodeHoverGrowth', 'nodeHoverFillColor', 'nodeHoverMinSize',
  'nodeHoverFillOpacity', 'nodeHoverStrokeColor', 'nodeHoverStrokeWidth', 'nodeHoverStrokeOpacity',
];

export const DEFAULT_SETTINGS = {
  // ── Tree ────────────────────────────────────────────────────────────────────────────
  rootStemPct:    '1',    // whole-tree root-stem length as % of tree age (0–20)
  treeStyle:                  'rectangular', // 'rectangular' | 'mccrone-swooshy'
  treeStyleSupportAnnotation: '',     // node annotation holding posterior support ('' = auto)
  treeStyleSupportThreshold:  '0.5',  // nodes below this support are merged into their ancestor
  // Axis canvas vertical spacing (px) — gap above the baseline line
  axisSpacingTop: '2',
  rootStubLength: '10',
  // Intro animation played when a tree is first loaded.
  // Options: 'y-then-x' | 'x-then-y' | 'simultaneous' | 'from-bottom' | 'from-top' | 'none'
  introAnimation:  'x-then-y',
  // Global tree/canvas motion switch.
  // true  = disable all animated transitions (intro, pan/zoom easing, reorder, crossfade, etc.)
  // false = normal animated behavior
  disableAnimations: true,
  // Auto-disable heavy intro/reorder animations when the number of visible tips exceeds this value.
  // 0 disables threshold-based auto-disable.
  animationTipThreshold: '1000',

  // ── Branches ────────────────────────────────────────────────────────────────────────
  branchColourBy:  'user_colour',

  // ── Tip Labels ───────────────────────────────────────────────────────────────────
  tipLabelShow:    'name',    // 'off' | 'name' | annotation key
  tipLabelAlign:   'off',    // 'off' | 'aligned' | 'dots' | 'dashed' | 'solid'
  tipLabelSpacing: '3',
  // Extra tip labels 2–4 (shown immediately to the right of label 1; share label 1's styling)
  tipLabelsExtra:  ['off', 'off', 'off'],  // array of annotation keys or 'off'/'name'
  // Layout mode for extra labels 2–4: append | align | join-space | join-pipe | join-slash | join-underscore | join-dash
  tipLabelsExtraLayouts: ['append', 'append', 'append'],

  // ── Node Labels ───────────────────────────────────────────────────────────────────
  nodeLabelAnnotation: '',          // '' = off | annotation key
  nodeLabelPosition:   'right',     // 'right' | 'above-left' | 'below-left'

  // ── Branch Labels ─────────────────────────────────────────────────────────────────
  branchLabelAnnotation: '',        // '' = off | annotation key
  branchLabelPosition:   'above',   // 'above' | 'below'

  // ── Label Shapes ────────────────────────────────────────────────────────────────────
  tipLabelShape:             'off',     // 'off' | 'square' | 'circle' | 'block'
  tipLabelShapeSize:         '50',      // 1–100: % of scaleY for square/circle; ×0.1 width factor for block
  tipLabelShapeMarginLeft:   '2',
  tipLabelShapeSpacing:      '3',
  // Extra tip label shapes 2–10 (shown immediately to the right of shape 1; share shape 1's size/colour)
  tipLabelShapesExtra:         ['off', 'off', 'off', 'off', 'off', 'off', 'off', 'off', 'off'],
  tipLabelShapeExtraColourBys: ['user_colour', 'user_colour', 'user_colour', 'user_colour', 'user_colour', 'user_colour', 'user_colour', 'user_colour', 'user_colour'],

  // ── Branch Shapes ────────────────────────────────────────────────────────────────
  branchShape:             'off',      // 'off' | 'rectangle' | 'ellipse'
  branchShapeHeightPct:    '50',       // % of tip spacing
  branchShapeWidth:        '1',        // width as a multiple of shape height
  branchShapeAlign:        'center',   // 'center' | 'left' | 'right'
  branchShapeSpacing:      '3',        // px between shapes and at ends
  branchShapeColor:        '#aaaaaa',
  branchShapeColourBy:     'user_colour',
  branchShapeCountBy:      '',         // '' = fixed one shape per branch
  branchShapeHalo:         '0',        // px
  branchShapeHaloColor:    '#02292e',
  branchShapesFilter:      null,
  // Extra branch shape sets 2–4 (share shape 1 geometry/halo/filter)
  branchShapesExtra:         ['off', 'off', 'off'],
  branchShapesExtraColors:   ['#aaaaaa', '#aaaaaa', '#aaaaaa'],
  branchShapesExtraColourBys:['user_colour', 'user_colour', 'user_colour'],
  branchShapesExtraCountBys: ['', '', ''],

  // ── Node Bars ───────────────────────────────────────────────────────────────────────
  // (only shown when tree has 'height' group from BEAST)
  nodeBarsEnabled:    'off',   // 'off' | HPD annotation key (e.g. 'height_95%_HPD')
  nodeBarsClipTo:     'off',   // 'off' | HPD interval key (used to crop curve bars)
  nodeBarsLine:       'off',   // 'off' | 'mean' | 'median'
  nodeBarsRange:      'off',   // 'off' | 'on'
  // Extra node bar sets 2-4 (inherit line/range/filter from bar 1)
  nodeBarsExtraEnabled:         ['off', 'off', 'off'],
  nodeBarsExtraClipTo:          ['off', 'off', 'off'],
  nodeBarsExtraWidths:          ['6', '6', '6'],
  nodeBarsExtraColors:          ['#2aa198', '#2aa198', '#2aa198'],
  nodeBarsExtraFillOpacities:   ['0.22', '0.22', '0.22'],
  nodeBarsExtraStrokeOpacities: ['0.55', '0.55', '0.55'],

  // ── Clade Highlights ────────────────────────────────────────────────────────────────
  cladeHighlightLeftEdge:  'outlineNodes', // 'atRoot' | 'outlineNodes'
  cladeHighlightRightEdge: 'outlineTips',  // 'atTips' | 'atLabels' | 'atLabelsRight' | 'outlineTips'
  cladeHighlightPadding:   '4',
  cladeHighlightRadius:    '4',

  // ── Legend ───────────────────────────────────────────────────────────────────────────
  // Legend canvas height as % of the canvas area (1–100, pinned to top)
  legendHeightPct: '100',
  // Shared spacing (px) applied between stacked legend rows and legend columns.
  legendSpacing: '0',
  legendDecimalPlaces: null,
  // Second legend
  legendAnnotation2: '',
  legend2Position:   'right',   // 'right' (beside L1) | 'below' (stacked under L1)
  legendHeightPct2:  '50',
  legendDecimalPlaces2: null,
  // Third legend
  legendAnnotation3: '',
  legend3Position:   'right',  // 'right' (beside L2) | 'below' (stacked under L2)
  legendHeightPct3:  '50',
  legendDecimalPlaces3: null,
  // Fourth legend
  legendAnnotation4: '',
  legend4Position:   'right',  // 'right' (beside L3) | 'below' (stacked under L3)
  legendHeightPct4:  '50',
  legendDecimalPlaces4: null,

  // ── Axis ─────────────────────────────────────────────────────────────────────────────
  axisShow:             'forward',  // 'off' | 'forward' | 'reverse' | 'time'
  axisDateAnnotation:   '',         // '' = none | annotation key (used when axisShow = 'time')
  axisDateFormat:       'yyyy-MM-dd',
  axisMajorInterval:    'auto',     // 'auto' | 'millennia' | 'centuries' | 'decades' | 'years' | 'quarters' | 'months' | 'weeks' | 'days'
  axisMinorInterval:    'off',      // 'off' | same values as axisMajorInterval (populated dynamically)
  axisMajorLabelFormat: 'partial',  // 'component' | 'partial' | 'full' | 'off'
  axisMinorLabelFormat: 'off',      // 'component' | 'partial' | 'full' | 'off'

  // ── Axis range (not persistent — see NON_PERSISTENT_SETTINGS below) ───────────────
  // '' / null = auto.  Forward left defaults to '0'; reverse right defaults to '0'.
  axisRangeTimeLeft:     '',
  axisRangeTimeRight:    '',
  axisRangeForwardLeft:  '0',
  axisRangeForwardRight: '',
  axisRangeReverseLeft:  '',
  axisRangeReverseRight: '0',

  // ── Root-to-tip ──────────────────────────────────────────────────────────────────────
  rttResidBandShow:     'residual',      // 'off' | 'residual' | 'ci'
  rttXOrigin:           'root',     // 'data' | 'root' | 'interval'
  rttGridLines:         'off',     // 'both' | 'horizontal' | 'vertical' | 'off'
  rttAspectRatio:       'fit',      // 'fit' | '1:1' | '4:3' | '3:2' | '16:9'
  rttDateFormat:        'yyyy-MM-dd',
  rttMajorInterval:     'auto',     // 'auto' | 'millennia' | 'centuries' | 'decades' | 'years' | 'quarters' | 'months' | 'weeks' | 'days'
  rttMinorInterval:     'off',      // 'off' | same values as rttMajorInterval (populated dynamically)
  rttMajorLabelFormat:  'partial',  // 'component' | 'partial' | 'full' | 'off'
  rttMinorLabelFormat:  'off',      // 'component' | 'partial' | 'full' | 'off'

  // ── Panels ──────────────────────────────────────────────────────────────────────────
  // Whether each panel is visible (open) and/or pinned (docked) at startup.
  dataTableOpen:   false,   // true = Data Table panel starts open
  dataTablePinned: false,   // true = Data Table panel is pinned (docked; implies open)
  rttOpen:         false,   // true = Root-to-Tip panel starts open
  rttPinned:       false,   // true = Root-to-Tip panel is pinned (docked; implies open)
  rttPanelWidth:   null,    // null = CSS default; string like '40%' or '350px'
  paletteOpen:     false,   // true = Settings panel starts open
  palettePinned:   false,   // true = Settings panel is pinned (docked; implies open)

  // ── Theme ───────────────────────────────────────────────────────────────────────────
  // Name of the built-in theme that serves as the fully-specified visual base.
  // All other themes are merged on top of this at applyTheme() time, so only
  // this theme needs to define every key in REQUIRED_THEME_KEYS.
  baseTheme:     'Monochrome',
  // Applied on a fresh session (no saved settings) or after Reset Settings.
  defaultTheme:  'ARTIC',
  // Last-active theme name; restored on reload. Falls back to defaultTheme.
  selectedTheme: 'ARTIC',
};

/**
 * Setting keys that belong in the tree file but must NOT be written to
 * localStorage.  These values are per-tree (they depend on the specific tree
 * data) rather than per-user, so persisting them across different trees would
 * produce confusing results.
 *
 * Usage:
 *   • _buildSnapshot()          — must OMIT all keys listed here.
 *   • getSettingsSnapshot()     — must ADD these keys on top of _buildSnapshot().
 *   • _applyVisualSettingsFromFile() — must read and apply these keys.
 *
 * When adding a new tree-only setting, add its key here AND supply a
 * fallback value in DEFAULT_SETTINGS above so that _applyVisualSettingsFromFile
 * can apply a safe default when opening a tree file that predates the setting.
 */
export const NON_PERSISTENT_SETTINGS = [
  // Axis range: explicit left/right bound per axis mode ('' = auto).
  'axisRangeTimeLeft',
  'axisRangeTimeRight',
  'axisRangeForwardLeft',
  'axisRangeForwardRight',
  'axisRangeReverseLeft',
  'axisRangeReverseRight',
  'rootStemPct',
  'axisSpacingTop',
  'rootStubLength',
  'introAnimation',
];
