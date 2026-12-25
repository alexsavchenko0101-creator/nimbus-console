import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fetchMemory, writeMemoryFact, searchMemoryFacts, selectImportantFacts } from '../../../../services/memory-service.mjs';

async function fixture(t, facts = []) {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-memory-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, '.nimbus'));
  const path = join(dir, '.nimbus', 'project-memory.json');
  await writeFile(path, JSON.stringify({ version: '1.0', facts, changeLog: [] }));
  const save = (text, hint) => writeMemoryFact('project', dir, dir, {
    category: 'stack', importance: 'high', text, updates_fact_about: hint
  }, 'chat:test', '', '', 'project1');
  return { dir, save, read: async () => JSON.parse(await readFile(path, 'utf8')) };
}

test('all scope still loads preferences without an active project', async t => {
  const { dir } = await fixture(t);
  const facts = [{ text: 'Short answers' }];
  await writeFile(join(dir, 'nimbus-memory.json'), JSON.stringify({ version: '1.0', facts }));
  const result = await fetchMemory(undefined, undefined, dir, 'all');
  assert.deepEqual(result.projectFacts, []);
  assert.deepEqual(result.nimbusFacts, facts);
});

test('manual facts reject automatic replacement without creating duplicates', async t => {
  const facts = [{ id: '1', category: 'stack', text: 'React 19', manuallyEdited: true }];
  const { save, read } = await fixture(t, facts);
  assert.equal((await save('React 20', 'React')).success, false);
  assert.deepEqual((await read()).facts, facts);
});

test('updates use the hint and preserve previous values in history', async t => {
  const { save, read } = await fixture(t);
  await save('Use Vite');
  await save('Use React 19');
  await save('Use React 20', 'React');
  const memory = await read();
  assert.deepEqual(memory.facts.map(f => f.text), ['Use Vite', 'Use React 20']);
  assert.equal(memory.changeLog.at(-1).oldValue.text, 'Use React 19');
});

test('concurrent writes retain both facts', async t => {
  const { save, read } = await fixture(t);
  await Promise.all([save('React'), save('Vite')]);
  assert.deepEqual((await read()).facts.map(f => f.text), ['React', 'Vite']);
});

test('whitespace around a query does not match unrelated facts', () => {
  const projectFacts = [{ text: 'React' }, { text: 'Vite' }];
  assert.deepEqual(searchMemoryFacts({ projectFacts }, ' React '), [projectFacts[0]]);
  assert.deepEqual(searchMemoryFacts({ projectFacts }, '   '), []);
});

test('prompt budget includes pinned and critical facts and skips oversized entries', () => {
  const facts = [{ text: 'abcdefg', pinned: true }, { text: 'abc', importance: 'critical' },
    { text: 'def', importance: 'high', category: 'stack' }];
  assert.deepEqual(selectImportantFacts(facts, [], 2), facts.slice(1));
});
