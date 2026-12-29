import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTransactionsCsv, buildTransactionsPdfHtml, fetchAllTransactions, pollTransactionNotifications, pollAccountTransactionNotifications } from '../src/wallet-transactions.mjs';
import { mountAccountTransactionNotifications } from '../src/account-transaction-notifications.mjs';

describe('wallet transaction client helpers', () => {
  it('exports the original snapshot once when a new row is inserted between pages', async () => {
    let records = Array.from({ length: 237 }, (_, index) => ({ id: String(237 - index) }));
    const requests = [];
    const all = await fetchAllTransactions(async path => {
      requests.push(path);
      const url = new URL(path, 'http://nimbus.test');
      const snapshotId = url.searchParams.get('snapshotId') || '237';
      const beforeId = url.searchParams.get('beforeId');
      const page = records.filter(record => Number(record.id) <= Number(snapshotId) && (beforeId === null || Number(record.id) < Number(beforeId))).slice(0, Number(url.searchParams.get('limit')));
      if (requests.length === 1) records = [{ id: '238' }, ...records];
      return { transactions: page, snapshotId, nextCursor: page.length === Number(url.searchParams.get('limit')) ? page.at(-1).id : null };
    });

    assert.equal(all.length, 237);
    assert.equal(all[0].id, '237');
    assert.equal(all.at(-1).id, '1');
    assert.equal(new Set(all.map(item => item.id)).size, 237);
    assert.deepEqual(requests.map(path => new URL(path, 'http://nimbus.test').searchParams.get('beforeId')), [null, '138', '38']);
    assert.ok(requests.slice(1).every(path => new URL(path, 'http://nimbus.test').searchParams.get('snapshotId') === '237'));
  });

  it('exports complete CSV and printable PDF contents', () => {
    const records = [{ id: 'tx-1', type: 'payment_topup', model: null, amountKopecks: 12345, createdAt: '2026-12-23T10:00:00.000Z', reservationId: null, metadata: { provider: 'test' } }, { id: 'tx-2', type: 'model_reserve', model: '<script>', amountKopecks: -1234, createdAt: '2026-12-23T11:00:00.000Z', reservationId: 'res-2', metadata: { source: 'test' } }];
    const csv = buildTransactionsCsv(records, { payment_topup: 'Пополнение', model_reserve: 'Резерв' });
    assert.match(csv, /^\uFEFF"Дата";"Операция";"Модель";"Сумма, ₽";"ID операции";"ID резерва";"Детали"/);
    assert.match(csv, /"Пополнение";"";"123\.45";"tx-1";"";"\{""provider"":""test""\}"/);
    assert.match(csv, /"Резерв";"<script>";"-12\.34";"tx-2";"res-2";"\{""source"":""test""\}"/);
    const pdf = buildTransactionsPdfHtml(records, { payment_topup: 'Пополнение', model_reserve: 'Резерв' }, value => `${(value / 100).toFixed(2)} ₽`);
    assert.match(pdf, /<td>Пополнение<small>ID: tx-1<\/small><small>\{&quot;provider&quot;:&quot;test&quot;\}<\/small><\/td><td>123\.45 ₽<\/td>/);
    assert.match(pdf, /&lt;script&gt;/);
    assert.match(pdf, /резерв: res-2/);
    assert.match(pdf, /\{&quot;source&quot;:&quot;test&quot;\}/);
    assert.match(pdf, /2 операций/);
  });

  it('notifies once when polling discovers a new operation and permission is granted', async () => {
    const shown = [];
    class MockNotification {
      static permission = 'granted';
      constructor(title, options) { shown.push({ title, options }); }
    }
    const previous = new Set(['tx-41']);
    const next = await pollTransactionNotifications(async () => ({ transactions: [{ id: 'tx-42', type: 'payment_topup', amountKopecks: 100000 }, { id: 'tx-41', type: 'model_reserve', amountKopecks: -100 }] }), previous, {
      enabled: true, NotificationApi: MockNotification, labelFor: () => 'Пополнение баланса', amountFor: () => '+1 000,00 ₽'
    });
    assert.deepEqual(shown, [{
      title: 'Новая операция Nimbus',
      options: { body: 'Пополнение баланса: +1 000,00 ₽', tag: 'nimbus-transaction-tx-42' }
    }]);
    assert.deepEqual([...next], ['tx-42', 'tx-41']);
  });

  it('does not show a system notification without permission', async () => {
    class MockNotification { static permission = 'denied'; }
    let notifications = 0;
    await pollTransactionNotifications(async () => ({ transactions: [{ id: 'tx-43', type: 'model_reserve', amountKopecks: -100 }] }), new Set(), { enabled: true, NotificationApi: MockNotification, notify: () => { notifications++; } });
    assert.equal(notifications, 0);
  });

  it('uses the App account preference and granted system permission to notify on a new operation', async () => {
    const shown = [];
    class NotificationMock {
      static permission = 'granted';
      constructor(title, options) { shown.push({ title, options }); }
    }
    const account = { id: 'account-7', role: 'member' };
    const preferences = new Map([['nimbus-payment-notifications:account-7', 'enabled']]);
    const storage = { getItem: key => preferences.get(key) ?? null };
    const api = async path => {
      assert.equal(path, '/api/account/transactions?limit=100');
      return { transactions: [{ id: 'tx-new', type: 'payment_topup', amountKopecks: 2500 }] };
    };

    const ids = await pollAccountTransactionNotifications(api, account, new Set(['tx-old']), {
      storage,
      NotificationApi: NotificationMock,
      labelFor: item => item.type === 'payment_topup' ? 'Пополнение баланса' : item.type,
      amountFor: item => `+${(item.amountKopecks / 100).toFixed(2)} ₽`
    });

    assert.deepEqual(shown, [{
      title: 'Новая операция Nimbus',
      options: { body: 'Пополнение баланса: +25.00 ₽', tag: 'nimbus-transaction-tx-new' }
    }]);
    assert.deepEqual([...ids], ['tx-new']);
  });

  it('does not notify when account cleanup happens during the pending request', async () => {
    const shown = [];
    class NotificationMock {
      static permission = 'granted';
      constructor(title, options) { shown.push({ title, options }); }
    }
    let finishRequest;
    const api = () => new Promise(resolve => { finishRequest = resolve; });
    const storage = { getItem: () => 'enabled' };
    const stop = mountAccountTransactionNotifications({ id: 'old-account', role: 'member' }, {
      api, storage, NotificationApi: NotificationMock,
      setIntervalFn: () => 1,
      clearIntervalFn: () => {}
    });
    stop();
    finishRequest({ transactions: [{ id: 'late-row', type: 'payment_topup', amountKopecks: 500 }] });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(shown, []);
  });
});

test('App notification effect lifecycle switches accounts, cleans up and emits once', async () => {
  const shown = [];
  class NotificationMock {
    static permission = 'granted';
    constructor(title, options) { shown.push({ title, options }); }
  }
  const preferences = new Map([
    ['nimbus-payment-notifications:account-a', 'enabled'],
    ['nimbus-payment-notifications:account-b', 'enabled']
  ]);
  const storage = { getItem: key => preferences.get(key) ?? null };
  let rows = [{ id: 'a-initial', type: 'payment_topup', amountKopecks: 100 }];
  let requests = 0;
  const api = async path => {
    assert.equal(path, '/api/account/transactions?limit=100');
    requests++;
    return { transactions: rows };
  };
  const timers = [];
  const cleared = [];
  const options = {
    api, storage, NotificationApi: NotificationMock,
    labelFor: () => 'Пополнение баланса',
    amountFor: item => `+${(item.amountKopecks / 100).toFixed(2)} ₽`,
    setIntervalFn: callback => { timers.push(callback); return `timer-${timers.length}`; },
    clearIntervalFn: timer => cleared.push(timer)
  };

  const stopA = mountAccountTransactionNotifications({ id: 'account-a', role: 'member' }, options);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 1);
  assert.equal(shown.length, 0, 'initial history is a baseline, not a notification');

  stopA();
  rows = [{ id: 'b-initial', type: 'payment_topup', amountKopecks: 200 }];
  const stopB = mountAccountTransactionNotifications({ id: 'account-b', role: 'member' }, options);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(cleared, ['timer-1']);
  assert.equal(requests, 2);
  rows = [{ id: 'b-new', type: 'payment_topup', amountKopecks: 300 }, ...rows];
  await timers[1]();
  await timers[1]();
  assert.equal(requests, 4);
  assert.deepEqual(shown, [{
    title: 'Новая операция Nimbus',
    options: { body: 'Пополнение баланса: +3.00 ₽', tag: 'nimbus-transaction-b-new' }
  }]);

  stopB();
  assert.deepEqual(cleared, ['timer-1', 'timer-2']);
  await timers[0]();
  assert.equal(requests, 4, 'a stale account timer cannot poll after cleanup');
});
