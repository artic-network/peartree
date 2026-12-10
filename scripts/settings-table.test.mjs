// Consistency checks for the settings table.  Run with:  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { SETTINGS, LIST_SETTINGS, TABLE_THEME_KEYS, createSettings } from '../peartree/js/settings-table.js';
import { REQUIRED_THEME_KEYS, DEFAULT_SETTINGS } from '../peartree/js/config.js';
import { DEFAULT_THEME } from '../peartree/js/themes.js';

test('every row has a unique key and, unless it is a value, a unique control id', () => {
  const keys = SETTINGS.map((r) => r.key);
  assert.equal(new Set(keys).size, keys.length);
  const ids = SETTINGS.filter((r) => r.kind !== 'value').map((r) => r.id);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, ids.length);
});

test('rows are well formed', () => {
  for (const r of SETTINGS) {
    assert.ok(['color', 'range', 'select', 'value'].includes(r.kind), r.key);
    assert.ok([undefined, 'int', 'float', 'intOrNull'].includes(r.num), r.key);
    if (r.inherit) assert.ok(REQUIRED_THEME_KEYS.includes(r.inherit), `${r.key} inherits ${r.inherit}`);
  }
});

test('theme keys include every theme row, with no duplicates', () => {
  assert.equal(new Set(REQUIRED_THEME_KEYS).size, REQUIRED_THEME_KEYS.length);
  for (const k of TABLE_THEME_KEYS) assert.ok(REQUIRED_THEME_KEYS.includes(k), k);
});

test('the base theme defines every theme key', () => {
  const missing = REQUIRED_THEME_KEYS.filter((k) => DEFAULT_THEME[k] === undefined);
  assert.deepEqual(missing, []);
});

test('snapshot, restore and renderer settings round-trip through fake controls', () => {
  const els = new Map();
  const $ = (id) => {
    if (!els.has(id)) els.set(id, { value: '', textContent: '' });
    return els.get(id);
  };
  const settings = createSettings({ $ });
  settings.apply({ branchWidth: 2, branchColor: '#123456', tipLabelDecimalPlaces: 3, collapsedCladeSpanPct: 25,
                   tipHoverGrowthFactor: '1.5', legendTextColor: '' });
  const snap = settings.snapshot();
  assert.equal(snap.branchWidth, '2');
  assert.equal(snap.branchColor, '#123456');
  assert.equal(snap.tipLabelDecimalPlaces, 3);
  assert.equal(snap.tipHoverGrowthFactor, '1.5');
  assert.equal($('branch-width-value').textContent, '2');
  assert.equal($('collapsed-clade-span-value').textContent, '25%');
  const rs = settings.rendererSettings();
  assert.equal(rs.branchWidth, 2);
  assert.equal(rs.tipHoverGrowthFactor, 1.5);
  assert.equal(rs.tipLabelDecimalPlaces, 3);
  assert.ok(!('collapsedCladeSpanPct' in rs));
  assert.ok(!('legendTextColor' in rs));
  // A theme that leaves a colour empty inherits it from the named key.
  settings.apply({ tipLabelColor: '#abcdef' }, { themeOnly: true });
  assert.equal($('legend-text-color').value, '#abcdef');
});

test('list rows: unique keys and ids, defaults of the right length, round-trip', () => {
  const ids = [...SETTINGS.filter((r) => r.id).map((r) => r.id), ...LIST_SETTINGS.flatMap((r) => r.ids)];
  assert.equal(new Set(ids).size, ids.length);
  const keys = [...SETTINGS.map((r) => r.key), ...LIST_SETTINGS.map((r) => r.key)];
  assert.equal(new Set(keys).size, keys.length);
  for (const r of LIST_SETTINGS) {
    assert.ok(Array.isArray(DEFAULT_SETTINGS[r.key]), `${r.key} has no default`);
    assert.equal(DEFAULT_SETTINGS[r.key].length, r.ids.length, r.key);
    if (r.themeKeys) assert.equal(r.themeKeys.length, r.ids.length, r.key);
  }
  const els = new Map();
  const $ = (id) => { if (!els.has(id)) els.set(id, { value: '', textContent: '' }); return els.get(id); };
  const settings = createSettings({ $, rows: [], typefaces: [], writers: { branchShape: (el, v) => { el.value = v; } } });
  settings.applyDefaults(DEFAULT_SETTINGS);
  settings.apply({ nodeBarsExtraWidths: ['3', 0, null], nodeBarsExtraEnabled: ['height_95%_HPD', '', 'off'] });
  const snap = settings.snapshot();
  assert.deepEqual(snap.nodeBarsExtraWidths, ['3', '0', '6']);
  assert.deepEqual(snap.nodeBarsExtraEnabled, ['height_95%_HPD', 'off', 'off']);
  const rs = settings.rendererSettings();
  assert.deepEqual(rs.nodeBarsExtraWidths, [3, 0, 6]);
  assert.deepEqual(rs.nodeBarsExtraHpdKeys, ['height_95%_HPD', null, null]);
  assert.equal($('node-bars-2-width-value').textContent, '3');
});

test('the generated settings reference and schema are up to date', () => {
  // Fails with "Out of date (run npm run docs:settings)" when the table, the
  // defaults or the palette controls have changed since they were generated.
  execFileSync(process.execPath, [new URL('./gen-settings-docs.mjs', import.meta.url).pathname, '--check'], { stdio: 'pipe' });
});
