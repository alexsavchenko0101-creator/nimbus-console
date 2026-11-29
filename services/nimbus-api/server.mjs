import pg from 'pg';
import { createNimbusIdentity } from './src/nimbus-identity.mjs';
import { createNimbusApi } from './src/nimbus-api.mjs';
import { createNimbusModelRateStore } from './src/nimbus-model-rate-store.mjs';
import { createNimbusEmailService } from './src/nimbus-email.mjs';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 30_000 });
const identity = createNimbusIdentity(pool);
const modelRateStore = createNimbusModelRateStore(pool);
const emailService = createNimbusEmailService();
const modelRates = process.env.NIMBUS_MODEL_RATES ? JSON.parse(process.env.NIMBUS_MODEL_RATES) : {};

if (emailService.isConfigured()) {
  console.info('Email service configured and ready');
} else {
  console.warn('Email service not configured - verification and password reset emails will be disabled. Set RESEND_API_KEY to enable.');
}

if (!process.env.NIMBUS_OWNER_EMAIL || !process.env.NIMBUS_OWNER_PASSWORD) {
  throw new Error('NIMBUS_OWNER_EMAIL and NIMBUS_OWNER_PASSWORD are required.');
}
await identity.bootstrapOwner({ email: process.env.NIMBUS_OWNER_EMAIL, password: process.env.NIMBUS_OWNER_PASSWORD });

const casheraConfig = {
  merchantId: process.env.CASHERA_MERCHANT_ID,
  apiKey: process.env.CASHERA_API_KEY,
  secretKey: process.env.CASHERA_SECRET_KEY,
  webhookUrl: process.env.CASHERA_WEBHOOK_URL || `${process.env.PUBLIC_API_URL || 'http://localhost:8080'}/v1/webhooks/cashera`
};

const app = createNimbusApi({
  identity,
  pool,
  modelRateStore,
  emailService,
  apinetKey: process.env.APINET_API_KEY,
  apinetRubPerUsd: Number(process.env.APINET_RUB_PER_USD || 30),
  ownerApinetBalanceCheck: process.env.NIMBUS_OWNER_BALANCE_CHECK === 'true',
  allowedModels: process.env.NIMBUS_ALLOWED_MODELS?.split(',').map(value => value.trim()).filter(Boolean),
  modelRates,
  casheraConfig
});
await app.locals.startBackgroundWorker();
const port = Number(process.env.PORT || 8080);
app.listen(port, '0.0.0.0', () => console.info(`Nimbus hosted API listening on ${port}`));

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (shuttingDown) return;
  shuttingDown = true;
  void app.locals.stopBackgroundWorker().catch(() => {}).finally(() => pool.end()).finally(() => process.exit(0));
});
