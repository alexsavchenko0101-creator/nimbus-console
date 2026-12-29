import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseTrackerData, serializeTrackerData, TrackerParseError } from '../../../../services/project-tracker-parser.mjs';

const trackerFixturePath = fileURLToPath(new URL('../../../../nimbus-tracker-data.js', import.meta.url));

test('parses the current tracker file, including comments, single quotes, escapes, and extra literal arrays', async () => {
  const source = await readFile(trackerFixturePath, 'utf8');
  const tracker = parseTrackerData(source);

  assert.equal(tracker.phases.length, 8);
  assert.ok(tracker.tasks.length > 40);
  assert.ok(Array.isArray(tracker.content));
  assert.deepEqual(tracker.exports, ['phases', 'tasks', 'content']);
  assert.equal(tracker.tasks.find(task => task.id === 'P025').title, "Настройка TLS с Let's Encrypt");
  assert.ok(tracker.declarations);
});

test('accepts literal values and rewrites them without dropping auxiliary data or exports', () => {
  const source = `// Literal fixture
const phases = [{ id: 'phase-1', title: 'Let\\'s ship', enabled: true, estimate: -1.25, empty: null, },];
const tasks = [{ id: 'task-1', title: "A task", metadata: { retries: 2, }, },];
const content = ['notes', false, 1e2,];
export { phases, tasks, content, };`;
  const parsed = parseTrackerData(source);
  parsed.tasks[0] = { ...parsed.tasks[0], status: 'done' };

  const roundTrip = parseTrackerData(serializeTrackerData(parsed));
  assert.equal(roundTrip.phases[0].title, "Let's ship");
  assert.equal(roundTrip.phases[0].enabled, true);
  assert.equal(roundTrip.phases[0].estimate, -1.25);
  assert.equal(roundTrip.phases[0].empty, null);
  assert.equal(roundTrip.tasks[0].status, 'done');
  assert.deepEqual(roundTrip.content, ['notes', false, 100]);
  assert.deepEqual(roundTrip.exports, ['phases', 'tasks', 'content']);
});

test('rejects function-call expressions without executing them', () => {
  delete globalThis.__nimbusTrackerParserExecuted;
  const source = `const phases = [(() => { globalThis.__nimbusTrackerParserExecuted = true; return { id: 'x' }; })()];
const tasks = [];`;

  assert.throws(() => parseTrackerData(source), TrackerParseError);
  assert.equal(globalThis.__nimbusTrackerParserExecuted, undefined);
});

test('rejects arithmetic, unknown identifiers, and statements after declarations', () => {
  assert.throws(() => parseTrackerData('const phases = [1 + 2]; const tasks = [];'), TrackerParseError);
  assert.throws(() => parseTrackerData('const phases = [process]; const tasks = [];'), TrackerParseError);
  assert.throws(() => parseTrackerData('const phases = []; const tasks = []; globalThis.pwned = true;'), TrackerParseError);
  assert.equal(globalThis.pwned, undefined);
});

test('rejects duplicate and prototype-sensitive object keys', () => {
  assert.throws(() => parseTrackerData("const phases = [{ id: 'a', id: 'b' }]; const tasks = [];"), /Duplicate object key/);
  assert.throws(() => parseTrackerData("const phases = [{ '__proto__': { polluted: true } }]; const tasks = [];"), /Unsupported object key/);
  assert.equal({}.polluted, undefined);
});

test('serializer refuses accessors and non-literal values', () => {
  const tracker = parseTrackerData("const phases = []; const tasks = [];");
  let getterExecuted = false;
  Object.defineProperty(tracker.tasks, '0', {
    configurable: true,
    get() { getterExecuted = true; return {}; }
  });
  tracker.tasks.length = 1;

  assert.throws(() => serializeTrackerData(tracker), /accessors|data values/);
  assert.equal(getterExecuted, false);
});
