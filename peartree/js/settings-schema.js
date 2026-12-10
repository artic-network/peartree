/**
 * settings-schema.js
 *
 * Metadata for the URL-builder tool at /settings.
 *
 * The entries for settings that have a palette control, and the list of
 * built-in themes, are generated from the code (settings-schema-generated.js,
 * written by `npm run docs:settings`).  The entries below are the settings
 * that are not palette controls.  DEFAULT_SETTINGS comes straight from
 * config.js so defaults are always in sync.
 *
 * Exports:
 *   URL_PARAMS       – UI-visibility flags that become plain ?key=0 params
 *   SETTINGS_SCHEMA  – per-key metadata for the settings= JSON object
 *   BUILT_IN_THEMES  – ordered list of built-in theme names
 *   DEFAULT_SETTINGS – re-exported from config.js for convenience
 */

import { BUILT_IN_THEMES, GENERATED_SETTINGS_SCHEMA } from './settings-schema-generated.js';

export { DEFAULT_SETTINGS } from './config.js';
export { BUILT_IN_THEMES };

// ── URL boolean flags (value '0' hides, absent / '1' shows) ──────────────
export const URL_PARAMS = [
  { param: 'palette',     label: 'Settings panel button',  desc: 'Show/hide the ⚙ Settings sidebar toggle' },
  { param: 'toolbar',     label: 'Toolbar',                desc: 'Show/hide the top toolbar' },
  { param: 'import',      label: 'Open / Import buttons',  desc: 'Show/hide Open Tree and Import Annotations buttons' },
  { param: 'export',      label: 'Export buttons',         desc: 'Show/hide Export Tree and Export Graphic buttons' },
  { param: 'rtt',         label: 'Root-to-tip button',     desc: 'Show/hide the RTT scatter-plot panel button (extended=fixed also supported)' },
  { param: 'rttheader',   label: 'RTT panel header',       desc: 'Show/hide the Root-to-tip panel header bar' },
  { param: 'dt',          label: 'Data table button',      desc: 'Show/hide the Data Table panel button' },
  { param: 'dtheader',    label: 'Data table header',      desc: 'Show/hide the Data Table panel header rows' },
  { param: 'statusbar',   label: 'Status bar',             desc: 'Show/hide the bottom status bar' },
  { param: 'sbstats',     label: 'Status: tree stats',     desc: 'Show/hide the status bar tree statistics section' },
  { param: 'sbselect',    label: 'Status: selection count',desc: 'Show/hide the status bar selection count section' },
  { param: 'sbmessage',   label: 'Status: transient message', desc: 'Show/hide the status bar transient message section' },
  { param: 'sbshare',     label: 'Status: share-link button', desc: 'Show/hide the status bar share-link button' },
  { param: 'help',        label: 'Help button',            desc: 'Show/hide the ? Help button' },
  { param: 'about',       label: 'About button',           desc: 'Show/hide the About button' },
  { param: 'themetoggle', label: 'Theme toggle button',    desc: 'Show/hide the light/dark theme toggle button' },
  { param: 'brand',       label: 'PearTree brand logo',    desc: 'Show/hide the PearTree brand name/logo in the toolbar' },
  { param: 'tbfileops',   label: 'Toolbar: File ops',      desc: 'Show/hide Open, Import, Export Tree and Export Graphic buttons' },
  { param: 'tbann',       label: 'Toolbar: Annotations',   desc: 'Show/hide annotation utility buttons (curate/filters/palettes)' },
  { param: 'tbnode',      label: 'Toolbar: Node info',     desc: 'Show/hide Node Info button' },
  { param: 'tbnav',       label: 'Toolbar: Navigation',    desc: 'Show/hide back/forward/drill/climb/home groups' },
  { param: 'tbzoom',      label: 'Toolbar: Zoom',          desc: 'Show/hide zoom and fit groups' },
  { param: 'tborder',     label: 'Toolbar: Order',         desc: 'Show/hide branch ordering group' },
  { param: 'tbrotate',    label: 'Toolbar: Rotate',        desc: 'Show/hide rotate node/subtree group' },
  { param: 'tbreroot',    label: 'Toolbar: Reroot',        desc: 'Show/hide invert-selection and reroot controls' },
  { param: 'tbhide',      label: 'Toolbar: Hide/Show',     desc: 'Show/hide collapse/expand subtree and clade groups' },
  { param: 'tbcolour',    label: 'Toolbar: Colour',        desc: 'Show/hide colour picker and clade highlight controls' },
  { param: 'tbfilter',    label: 'Toolbar: Filter',        desc: 'Show/hide tip filter box' },
  { param: 'tbpanels',    label: 'Toolbar: Panels',        desc: 'Show/hide Data Table and RTT panel buttons' },
  { param: 'keyboard',    label: 'Keyboard shortcuts',     desc: 'Enable/disable keyboard shortcuts' },
];

// ── Settings schema ───────────────────────────────────────────────────────
// Each entry describes one key that can appear in the settings= JSON blob.
// type: 'select' | 'boolean' | 'number' | 'text'
// options: [{value, label}] for select type
// min/max/step: for number type

/** Settings the generated schema leaves out: array settings, animation policy, theme choice, panels. */
const OTHER_SETTINGS = [
  {
    key: "introAnimation",
    label: "Intro animation",
    group: "Tree",
    type: "select",
    options: [
      { value: "x-then-y", label: "X then Y (default)" },
      { value: "y-then-x", label: "Y then X" },
      { value: "simultaneous", label: "Simultaneous" },
      { value: "from-bottom", label: "From bottom" },
      { value: "from-top", label: "From top" },
      { value: "none", label: "None" },
    ],
    desc: "Opening animation style when a tree loads.",
  },
  {
    key: "disableAnimations",
    label: "Disable animations",
    group: "Tree",
    type: "boolean",
    desc: "Disable all tree/canvas animated transitions.",
  },
  {
    key: "animationTipThreshold",
    label: "Animation tip threshold",
    group: "Tree",
    type: "number",
    min: 0,
    max: 500000,
    step: 100,
    desc: "Auto-disable intro/reorder animations when visible tips exceed this value (0 = never).",
  },
  {
    key: "tipLabelsExtra",
    label: "Extra tip labels (2–4)",
    group: "Tip Labels",
    type: "text",
    placeholder: "[\"off\",\"off\",\"off\"]",
    desc: "Array of three values for labels 2–4: off, name, or annotation key.",
  },
  {
    key: "tipLabelsExtraLayouts",
    label: "Extra label layout modes (2–4)",
    group: "Tip Labels",
    type: "text",
    placeholder: "[\"append\",\"append\",\"append\"]",
    desc: "Array of three layout modes: append, align, join-space, join-pipe, join-slash, join-underscore, join-dash.",
  },
  {
    key: "branchShapesExtra",
    label: "Extra branch shapes",
    group: "Branch Shapes",
    type: "text",
    desc: "Internal array for extra shape rows 2–4 (typically edited via UI).",
  },
  {
    key: "selectedTheme",
    label: "Theme",
    group: "Theme",
    type: "select",
    options: BUILT_IN_THEMES.map((name) => ({ value: name, label: name })),
    desc: "Visual colour theme.",
  },
  {
    key: "dataTableOpen",
    label: "Data table open at startup",
    group: "Panels",
    type: "boolean",
    desc: "Open the Data Table panel automatically on load.",
  },
  {
    key: "dataTablePinned",
    label: "Data table pinned (docked)",
    group: "Panels",
    type: "boolean",
    desc: "Pin (dock) the Data Table panel so it takes up permanent screen space.",
  },
  {
    key: "rttOpen",
    label: "Root-to-tip open at startup",
    group: "Panels",
    type: "boolean",
    desc: "Open the Root-to-Tip panel automatically on load.",
  },
  {
    key: "rttPinned",
    label: "Root-to-tip pinned (docked)",
    group: "Panels",
    type: "boolean",
    desc: "Pin (dock) the RTT panel so it takes up permanent screen space.",
  },
  {
    key: "paletteOpen",
    label: "Settings panel open at startup",
    group: "Panels",
    type: "boolean",
    desc: "Open the Settings sidebar automatically on load.",
  },
];

export const SETTINGS_SCHEMA = [...GENERATED_SETTINGS_SCHEMA, ...OTHER_SETTINGS];
