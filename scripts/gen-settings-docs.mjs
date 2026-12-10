// Generates the settings reference from the code, so it cannot drift:
//
//   settings-object-reference.md             every settings key, allowed values, default
//   peartree/js/settings-schema-generated.js per-key metadata for the URL-builder page
//
// Sources: the settings table (settings-table.js), the defaults (config.js),
// the base theme (themes.js) and the palette's control definitions
// (peartree-ui.js), which hold each control's options, range and tooltip.
//
//   node scripts/gen-settings-docs.mjs          write both files
//   node scripts/gen-settings-docs.mjs --check  exit 1 if either file is out of date

import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SETTINGS, LIST_SETTINGS, TYPEFACE_SETTINGS } from '../peartree/js/settings-table.js';
import { DEFAULT_SETTINGS } from '../peartree/js/config.js';
import { DEFAULT_THEME, THEMES } from '../peartree/js/themes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC_PATH    = path.join(ROOT, 'settings-object-reference.md');
const SCHEMA_PATH = path.join(ROOT, 'peartree/js/settings-schema-generated.js');

// ── Palette control definitions ──────────────────────────────────────────────
// peartree-ui.js is a classic script that hands its section definitions to
// window.buildPaletteSectionHTML(); run it with a stand-in that records them.
function paletteControls() {
  const src = fs.readFileSync(path.join(ROOT, 'peartree/js/peartree-ui.js'), 'utf8');
  const controls = new Map();
  let section = '';
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o.id && o.kind) controls.set(o.id, { ...o, section });
    Object.values(o).forEach(walk);
  };
  const win = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (...args) => {
      if (typeof args[0]?.title === 'string') section = args[0].title;
      walk(args);
      return '';
    }),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const ctx = vm.createContext({ window: win, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null }, console });
  vm.runInContext(`${src}\n;globalThis.__build = buildPalettePanel;`, ctx);
  ctx.__build('all');
  return controls;
}

const optionsOf = (def) => {
  if (Array.isArray(def?.options)) return def.options.map((o) => ({ value: String(o.value), label: o.label ?? String(o.value) }));
  if (typeof def?.optionsHTML === 'string') {
    return [...def.optionsHTML.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => ({ value: m[1], label: m[2] }));
  }
  return [];
};

// ── One entry per settings key ───────────────────────────────────────────────
// { key, label, group, type, options?, min?, max?, step?, placeholder?, desc, allowed, isList }
const COLOUR = { type: 'text', placeholder: 'e.g. #f2f1e6', allowed: 'CSS colour string' };

const ANNOT = '<annotation-key>';
// Values a select accepts beyond the options written in the palette: these
// selects are filled in once a tree is loaded.
const ALSO = {
  branchShape:                 ["'mutation-rectangle'", "'mutation-ellipse'"],
  branchShapesExtra:           ["'mutation-rectangle'", "'mutation-ellipse'"],
  branchShapeColourBy:         [ANNOT],
  branchShapesExtraColourBys:  [ANNOT],
  branchShapeCountBy:          [ANNOT],
  branchShapesExtraCountBys:   [ANNOT],
  tipLabelShapeExtraColourBys: [ANNOT],
  tipLabelsExtra:              [ANNOT],
  nodeBarsEnabled:             [ANNOT],
  nodeBarsExtraEnabled:        [ANNOT],
  nodeBarsClipTo:              ["an interval of the bar's annotation"],
  nodeBarsExtraClipTo:         ["an interval of the bar's annotation"],
  axisMinorInterval:           ['an interval finer than axisMajorInterval'],
  rttMinorInterval:            ['an interval finer than rttMajorInterval'],
};
// Settings with no palette control of their own.
const NO_CONTROL = {
  cladeHighlightColour:     { group: 'Clade Highlights', label: 'Default colour', desc: 'Colour of a clade highlight that has no colour of its own.' },
  selectedTipGrowthFactor:  { group: 'Selection & Hover', label: 'Selected tip growth', desc: 'Size of a selected tip relative to its normal size.' },
  selectedNodeGrowthFactor: { group: 'Selection & Hover', label: 'Selected node growth', desc: 'Size of a selected node relative to its normal size.' },
  tipHoverGrowthFactor:     { group: 'Selection & Hover', label: 'Hovered tip growth', desc: 'Size of a hovered tip relative to its normal size.' },
  nodeHoverGrowthFactor:    { group: 'Selection & Hover', label: 'Hovered node growth', desc: 'Size of a hovered node relative to its normal size.' },
};

function describe(row, def) {
  if (row.kind === 'value' && row.num) return { type: 'number', min: 0, step: 0.1, allowed: 'number' };
  if (row.kind === 'value' || row.kind === 'color') return COLOUR;
  if (row.kind === 'range') {
    if (row.scale) return { type: 'number', min: 0.05, max: 5, step: 0.05, allowed: 'number (0.05..5)' };
    const { min, max, step } = def ?? {};
    return { type: 'number', min, max, step, allowed: min == null ? 'number' : `number (${min}..${max}, step ${step})` };
  }
  const options = optionsOf(def);
  const quoted = options.map((o) => `'${o.value}'`);
  if (row.deferred) {
    if (row.nullable) return { type: 'text', placeholder: 'filter id', allowed: 'filter id, or null for none', nullable: true };
    return { type: 'text', placeholder: 'e.g. country', allowed: [...quoted, ANNOT].join(' | ') };
  }
  const also = ALSO[row.key];
  if (also) {
    const allowed = [...quoted, ...also].join(' | ');
    // Fixed extra values stay a select; open-ended ones need free text.
    if (also.every((v) => v.startsWith("'"))) {
      return { type: 'select', options: [...options, ...also.map((v) => ({ value: v.slice(1, -1), label: v.slice(1, -1) }))], allowed };
    }
    return { type: 'text', allowed };
  }
  if (options.length === 0) return { type: 'text', allowed: 'string' };
  return { type: 'select', options, allowed: quoted.join(' | ') };
}

function buildEntries() {
  const controls = paletteControls();
  const entries = [];
  const base = (key, def) => ({
    key,
    label: def?.label ?? key,
    group: def?.section || 'Other',
    desc: def?.title ?? '',
  });
  const missing = [];
  const defOf = (id) => { const d = controls.get(id); if (!d) missing.push(id); return d; };

  for (const row of SETTINGS) {
    const def = row.id ? defOf(row.id) : null;
    entries.push({ ...base(row.key, def), ...NO_CONTROL[row.key], ...describe(row, def) });
  }
  for (const pair of TYPEFACE_SETTINGS) {
    const def = defOf(pair.id), styleDef = defOf(pair.styleId);
    const options = optionsOf(def);
    entries.push({ ...base(pair.key, def), type: 'select', options,
      allowed: options.map((o) => `'${o.value}'`).join(' | ') });
    entries.push({ ...base(pair.styleKey, styleDef), type: 'text',
      allowed: pair.main ? "a style of the typeface (e.g. 'Regular')" : "a style of the typeface, or '' for the typeface's default" });
  }
  for (const row of LIST_SETTINGS) {
    const def = defOf(row.ids[0]);
    const el = describe(row, def);
    entries.push({ ...base(row.key, def), type: 'text', isList: true,
      allowed: `array of ${row.ids.length}: ${el.allowed}`,
      desc: def?.title ? `${def.title} (one value per extra set)` : '' });
    row.themeKeys?.forEach((k, i) => {
      const d = defOf(row.ids[i]);
      entries.push({ ...base(k, d), ...COLOUR });
    });
  }
  if (missing.length) throw new Error(`no palette control for: ${missing.join(', ')}`);
  const seen = new Set();
  for (const e of entries) {
    if (seen.has(e.key)) throw new Error(`duplicate key ${e.key}`);
    seen.add(e.key);
  }
  return entries;
}

// Settings that are not palette controls (state, panels, animation policy).
const OTHER_KEYS = [
  ['animationTipThreshold', 'integer >= 0 (0 = no limit)', 'Intro and reorder animations are skipped above this many visible tips.'],
  ['baseTheme', 'Built-in theme name', 'Theme that supplies any setting a sparse theme leaves out.'],
  ['dataTableOpen', 'true | false', 'Open the Data Table panel on load.'],
  ['dataTablePinned', 'true | false', 'Dock the Data Table panel.'],
  ['defaultTheme', 'Built-in or user theme name', 'Theme applied by Reset Settings.'],
  ['disableAnimations', 'true | false', 'Switch off all animated transitions.'],
  ['introAnimation', "'x-then-y' | 'y-then-x' | 'simultaneous' | 'from-bottom' | 'from-top' | 'none'", 'Animation played when a tree is first drawn.'],
  ['paintColour', 'CSS colour string', 'Colour of the toolbar colour picker.', DEFAULT_THEME.paintColour],
  ['paletteOpen', 'true | false', 'Open the Settings panel on load.'],
  ['palettePinned', 'true | false', 'Dock the Settings panel.'],
  ['rootStubLength', 'number or numeric string', 'Length in pixels of the stub drawn at the root.'],
  ['rttOpen', 'true | false', 'Open the Root-to-tip panel on load.'],
  ['rttPinned', 'true | false', 'Dock the Root-to-tip panel.'],
  ['selectedTheme', 'Built-in or user theme name', 'Theme applied on load.'],
];

// ── Output ───────────────────────────────────────────────────────────────────
const cell = (s) => String(s).replace(/\|/g, '\\|');
const fmtDefault = (v) => {
  if (v === undefined) return 'n/a';
  if (v === null) return 'null';
  if (Array.isArray(v)) return JSON.stringify(v);
  return v === '' ? '""' : String(v);
};
// A setting with no entry in either defaults object starts as its control does: empty.
const defaultOf = (key, nullable) => {
  if (key in DEFAULT_SETTINGS) return DEFAULT_SETTINGS[key];
  if (key in DEFAULT_THEME) return DEFAULT_THEME[key];
  return nullable ? null : '';
};

function renderDoc(entries) {
  const rows = [
    ...entries.map((e) => [e.key, e.allowed, defaultOf(e.key, e.nullable), e.desc]),
    ...OTHER_KEYS.map(([k, allowed, desc, dflt]) => [k, allowed, dflt ?? defaultOf(k), desc]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  return `# PearTree Settings Object Reference

Reference for the settings keys accepted in the \`settings\` object (URL \`settings=\`, \`configUrl.settings\`, \`PearTreeEmbed.embed({ settings })\` and \`applySettings()\`).

This file is generated from the code by \`npm run docs:settings\`. Do not edit it by hand.

| Key | Allowed values | Default | Description |
|---|---|---|---|
${rows.map(([k, allowed, dflt, desc]) => `| \`${k}\` | ${cell(allowed)} | \`${cell(fmtDefault(dflt))}\` | ${cell(desc)} |`).join('\n')}

## Notes

- Defaults come from \`DEFAULT_SETTINGS\` (config.js) and, for theme settings, the base theme (themes.js).
- \`<annotation-key>\` is the name of an annotation in the loaded tree.
- Typeface settings other than \`typeface\` accept \`''\` to follow the main typeface.
- Array settings hold one value per extra set (tip labels 2–4, tip-label shapes 2–10, branch shapes 2–4, node bars 2–4).
`;
}

function renderSchema(entries) {
  const schema = entries.filter((e) => !e.isList).map((e) => {
    const out = { key: e.key, label: e.label, group: e.group, type: e.type };
    for (const k of ['options', 'min', 'max', 'step', 'placeholder']) if (e[k] !== undefined) out[k] = e[k];
    if (e.desc) out.desc = e.desc;
    out.default = defaultOf(e.key, e.nullable);
    return out;
  });
  return `// Generated by scripts/gen-settings-docs.mjs (npm run docs:settings) from the
// settings table and the palette's control definitions.  Do not edit by hand.

/** Names of the built-in themes. */
export const BUILT_IN_THEMES = ${JSON.stringify(Object.keys(THEMES))};

/** Metadata for every scalar setting that has a palette control. */
export const GENERATED_SETTINGS_SCHEMA = ${JSON.stringify(schema, null, 2)};
`;
}

const entries = buildEntries();
const outputs = [[DOC_PATH, renderDoc(entries)], [SCHEMA_PATH, renderSchema(entries)]];
if (process.argv.includes('--check')) {
  const stale = outputs.filter(([p, text]) => !fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text).map(([p]) => path.relative(ROOT, p));
  if (stale.length) {
    console.error(`Out of date (run "npm run docs:settings"): ${stale.join(', ')}`);
    process.exit(1);
  }
} else {
  for (const [p, text] of outputs) fs.writeFileSync(p, text);
  console.log(`Wrote ${outputs.map(([p]) => path.relative(ROOT, p)).join(' and ')} (${entries.length} table settings).`);
}
