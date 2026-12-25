const transactionDate = value => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export async function fetchAllTransactions(api, pageSize = 100) {
  const transactions = [];
  const seen = new Set();
  let snapshotId = null;
  let beforeId = null;

  while (true) {
    const query = new URLSearchParams({ limit: String(pageSize) });
    if (snapshotId !== null) query.set('snapshotId', snapshotId);
    if (beforeId !== null) query.set('beforeId', beforeId);
    const payload = await api(`/api/account/transactions?${query}`);
    const page = Array.isArray(payload?.transactions) ? payload.transactions : [];
    snapshotId = payload?.snapshotId ?? snapshotId;
    for (const transaction of page) {
      if (!seen.has(transaction.id)) {
        seen.add(transaction.id);
        transactions.push(transaction);
      }
    }
    if (page.length < pageSize || !payload?.nextCursor) break;
    beforeId = payload.nextCursor;
  }

  return transactions;
}

export function buildTransactionsCsv(transactions, labels = {}) {
  const cell = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const rows = [['Дата', 'Операция', 'Модель', 'Сумма, ₽', 'ID операции', 'ID резерва', 'Детали'], ...transactions.map(item => [transactionDate(item.createdAt), labels[item.type] || item.type, item.model || '', (item.amountKopecks / 100).toFixed(2), item.id, item.reservationId || '', JSON.stringify(item.metadata ?? {})])];
  return '\uFEFF' + rows.map(row => row.map(cell).join(';')).join('\r\n');
}

export function buildTransactionsPdfHtml(transactions, labels = [], amount = value => `${(value / 100).toFixed(2)} ₽`, exportedAt = new Date().toISOString()) {
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const rows = transactions.map(item => `<tr><td>${escapeHtml(transactionDate(item.createdAt))}</td><td>${escapeHtml(labels[item.type] || item.type)}${item.model ? `<small>${escapeHtml(item.model)}</small>` : ''}<small>ID: ${escapeHtml(item.id)}${item.reservationId ? ` · резерв: ${escapeHtml(item.reservationId)}` : ''}</small>${item.metadata && Object.keys(item.metadata).length ? `<small>${escapeHtml(JSON.stringify(item.metadata))}</small>` : ''}</td><td>${escapeHtml(amount(item.amountKopecks))}</td></tr>`).join('');
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><title>История операций Nimbus</title><style>body{font:14px -apple-system,BlinkMacSystemFont,sans-serif;color:#17191c;padding:32px}h1{font-size:22px}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{text-align:left;padding:10px;border-bottom:1px solid #ddd}small{display:block;color:#666;margin-top:4px;overflow-wrap:anywhere}@media print{body{padding:0}}</style><h1>История операций Nimbus</h1><p>${transactions.length} операций · выгружено ${escapeHtml(transactionDate(exportedAt))}</p><table><thead><tr><th>Дата</th><th>Операция и детали</th><th>Сумма</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=()=>window.print()<\/script></html>`;
}

export function notifyPaymentTransaction(transaction, { NotificationApi = globalThis.Notification, label, amount }) {
  if (!NotificationApi || NotificationApi.permission !== 'granted') return false;
  new NotificationApi('Новая операция Nimbus', {
    body: `${label}: ${amount}`,
    tag: `nimbus-transaction-${transaction.id}`
  });
  return true;
}

export async function pollTransactionNotifications(api, previousIds, { enabled, NotificationApi = globalThis.Notification, labelFor = item => item.type, amountFor = item => `${(item.amountKopecks / 100).toFixed(2)} ₽`, notify = notifyPaymentTransaction, isActive = () => true } = {}) {
  const payload = await api('/api/account/transactions?limit=100');
  const transactions = Array.isArray(payload?.transactions) ? payload.transactions : [];
  const ids = new Set(transactions.map(item => item.id));
  if (previousIds && enabled && NotificationApi?.permission === 'granted') {
    const added = transactions.filter(item => !previousIds.has(item.id));
    if (added.length && isActive()) notify(added[0], { NotificationApi, label: labelFor(added[0]), amount: amountFor(added[0]) });
  }
  return ids;
}

export function pollAccountTransactionNotifications(api, account, previousIds, { storage = globalThis.localStorage, NotificationApi = globalThis.Notification, labelFor, amountFor, notify, isActive } = {}) {
  return pollTransactionNotifications(api, previousIds, {
    enabled: storage?.getItem(`nimbus-payment-notifications:${account.id}`) === 'enabled',
    NotificationApi,
    labelFor,
    amountFor,
    notify,
    isActive
  });
}

export function startAccountTransactionNotificationPolling({ api, account, storage = globalThis.localStorage, NotificationApi = globalThis.Notification, labelFor, amountFor, intervalMs = 30_000, setIntervalFn = setInterval, clearIntervalFn = clearInterval } = {}) {
  if (!account || account.role === 'owner') return () => {};
  let active = true;
  let inFlight = false;
  let previousIds = null;
  const refresh = async () => {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      const nextIds = await pollAccountTransactionNotifications(api, account, previousIds, {
        storage,
        NotificationApi,
        labelFor,
        amountFor,
        isActive: () => active
      });
      if (active) previousIds = nextIds;
    } catch { /* The account history view reports loading errors. */ }
    finally { inFlight = false; }
  };
  void refresh();
  const timer = setIntervalFn(refresh, intervalMs);
  return () => {
    active = false;
    clearIntervalFn(timer);
  };
}
