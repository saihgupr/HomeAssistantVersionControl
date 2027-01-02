// Line diff used by the comparison pane. Large dashboards used to freeze the
// page while the diff was calculated.
//
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Both files are classic browser scripts, so load them into a shared context
const context = vm.createContext({});
for (const file of ['diff.js', 'line-diff.js']) {
  vm.runInContext(await readFile(new URL(`../public/js/${file}`, import.meta.url), 'utf8'), context);
}

const diffLines = (oldText, newText) => Array.from(context.patienceDiffLines(oldText, newText))
  .map(({ value, added, removed }) => [added ? '+' : removed ? '-' : ' ', value]);

function assertRebuildsBothTexts(parts, oldText, newText) {
  assert.equal(parts.filter(([type]) => type !== '+').map(([, value]) => value).join(''), oldText);
  assert.equal(parts.filter(([type]) => type !== '-').map(([, value]) => value).join(''), newText);
}

test('reports changed, added and removed lines', () => {
  assert.deepEqual(diffLines('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n'), [
    [' ', 'a\n'], ['-', 'b\n'], ['+', 'B\n'], [' ', 'c\nd\n'], ['+', 'e\n'],
  ]);
  assert.deepEqual(diffLines('a\nb\n', 'a\nb\n'), [[' ', 'a\nb\n']]);
  assert.deepEqual(diffLines('', 'a\n'), [['+', 'a\n']]);
  assert.deepEqual(diffLines('a\n', ''), [['-', 'a\n']]);
});

test('handles repeated and moved lines', () => {
  const oldText = '{\n  a\n}\n{\n  b\n}\n{\n  c\n}\n';
  const newText = '{\n  c\n}\n{\n  a\n}\n{\n  x\n}\n';
  assertRebuildsBothTexts(diffLines(oldText, newText), oldText, newText);
});

test('compares a large dashboard quickly', { timeout: 30000 }, () => {
  const card = (id, name) => ({
    type: 'tile',
    entity: `sensor.room_${id}`,
    name,
    tap_action: { action: 'more-info' },
    features: [{ type: 'trend-graph', hours: 24 }],
  });
  const dashboard = cards => JSON.stringify({ views: [{ cards }] }, null, 2);
  const ids = Array.from({ length: 5000 }, (_, id) => id);
  const oldText = dashboard(ids.map(id => card(id, `Room ${id}`)));
  const newText = dashboard(ids.filter(id => id % 20).map(id => card(id, id % 4 ? `Room ${id}` : `New ${id}`)));

  const started = performance.now();
  const parts = diffLines(oldText, newText);
  const elapsed = performance.now() - started;

  assertRebuildsBothTexts(parts, oldText, newText);
  assert.ok(elapsed < 5000, `took ${Math.round(elapsed)} ms`);
});
