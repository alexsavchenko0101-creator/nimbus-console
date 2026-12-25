import { startAccountTransactionNotificationPolling } from './wallet-transactions.mjs';

// Called by App's account-keyed effect; returning the poller's disposer lets React
// stop the old account before starting a poll for the next one.
export function mountAccountTransactionNotifications(account, options) {
  return startAccountTransactionNotificationPolling({ ...options, account });
}
