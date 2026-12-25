import test from 'node:test';
import assert from 'node:assert/strict';
import { activityLabel, mergeActivity } from '../services/chat-activity.mjs';

test('updates a running event in place without duplicating it', () => {
  const first = { id: 'a', status: 'running', label: 'Читает файл' };
  const events = mergeActivity(mergeActivity([], first), { ...first, status: 'completed' });
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'completed');
  assert.equal(first.status, 'running');
});
test('keeps parallel agent events distinct and bounds history', () => {
  let events = [];
  for (let i = 0; i < 220; i++) events = mergeActivity(events, { id: String(i), status: 'running' });
  assert.equal(events.length, 200);
  assert.equal(events[0].id, '20');
});
test('unknown tool names are not displayed verbatim', () => {
  assert.equal(activityLabel('secret-token'), 'Работает с инструментом');
  assert.equal(activityLabel('spawn_subagents'), 'Запускает субагентов');
});

import { activityDetail, activityParts } from '../services/chat-activity.mjs';

test('places actions between streamed text fragments', () => {
  const events = [{ id: 'a', offset: 6 }, { id: 'b', offset: 6 }, { id: 'c', offset: 12 }];
  assert.deepEqual(activityParts('Hello world! Done', events), [
    { type: 'text', text: 'Hello ' },
    { type: 'activity', offset: 6, items: events.slice(0, 2) },
    { type: 'text', text: 'world!' },
    { type: 'activity', offset: 12, items: [events[2]] },
    { type: 'text', text: ' Done' }
  ]);
});
test('keeps command details useful without displaying likely credentials', () => {
  assert.equal(activityDetail('run_command', { command: 'npm test' }, () => false), 'npm test');
  assert.equal(activityDetail('run_command', { command: 'export API_KEY=abc' }, () => false), '');
  assert.equal(activityDetail('read_file', { path: '.env' }, () => false), '');
  assert.equal(activityDetail('run_command', { command: 'sensitive' }, () => true), '');
});
