import express from 'express';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { createCasheraPayments } from './cashera-payments.mjs';
import { createNimbusBackgroundJobs } from './nimbus-background-jobs.mjs';
import { createApinetOwnerBalanceReader } from './apinet-owner-balance.mjs';

const chatIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const cursorTimestamp = /^(\d{4}-\d{2}-\d{2})[ T](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-5])(?::[0-5]\d)?)$/;

function parseChatCursor(value) {
  if (typeof value !== 'string' || !/^[\w-]{1,512}$/.test(value)) return null;
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) return null;
    const { updatedAt, id } = JSON.parse(bytes.toString('utf8'));
    if (typeof id !== 'string' || !chatIdPattern.test(id)) return null;
    const day = typeof updatedAt === 'string' && cursorTimestamp.exec(updatedAt)?.[1];
    if (!day || day.startsWith('0000') || new Date(day).toISOString().slice(0, 10) !== day) return null;
    return { updatedAt, id };
  } catch { return null; }
}

function chatSummary(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    profileId: row.profile_id,
    title: row.title,
    model: row.model,
    permissionMode: row.permission_mode,
    remoteSessionId: row.remote_session_id,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime()
  };
}

function chatDetail(row) {
  return { ...chatSummary(row), apiMessages: row.api_messages, messages: row.messages };
}

function bearer(req) {
  const value = req.get('Authorization') || '';
  return value.startsWith('Bearer ') ? value.slice(7).trim() : '';
}
function validRubRate(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 1_000_000_000;
}
function nullableRubRate(value) {
  if (value === null) return null;
  return validRubRate(value) ? value : undefined;
}
function safeModelRates(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('NIMBUS_MODEL_RATES must be a JSON object.');
  const result = {};
  for (const [model, rate] of Object.entries(input)) {
    if (!/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(model) || model.length > 120) throw new Error(`Invalid Nimbus model rate for ${model}.`);
    const tokenRate = validRubRate(rate?.inputKopecksPerMillion) && validRubRate(rate?.outputKopecksPerMillion);
    const imageRate = validRubRate(rate?.imageKopecksPerImage);
    if (!tokenRate && !imageRate) throw new Error(`Invalid Nimbus model rate for ${model}. Configure token rates or an image rate.`);
    result[model] = {
      ...(tokenRate ? {
        inputKopecksPerMillion: rate.inputKopecksPerMillion,
        outputKopecksPerMillion: rate.outputKopecksPerMillion,
        cacheWrite5mKopecksPerMillion: validRubRate(rate?.cacheWrite5mKopecksPerMillion) ? rate.cacheWrite5mKopecksPerMillion : validRubRate(rate?.cacheWriteKopecksPerMillion) ? rate.cacheWriteKopecksPerMillion : 0,
        cacheWrite1hKopecksPerMillion: validRubRate(rate?.cacheWrite1hKopecksPerMillion) ? rate.cacheWrite1hKopecksPerMillion : validRubRate(rate?.cacheWriteKopecksPerMillion) ? rate.cacheWriteKopecksPerMillion : 0,
        cacheWriteKopecksPerMillion: validRubRate(rate?.cacheWriteKopecksPerMillion) ? rate.cacheWriteKopecksPerMillion : 0,
        cacheReadKopecksPerMillion: validRubRate(rate?.cacheReadKopecksPerMillion) ? rate.cacheReadKopecksPerMillion : 0
      } : {}),
      ...(imageRate ? { imageKopecksPerImage: rate.imageKopecksPerImage } : {})
    };
  }
  return result;
}
function formatRubles(kopecks) { return (Number(kopecks) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

function modelCatalogMetadata(item) {
  const result = {};
  for (const key of ['provider', 'owned_by', 'description']) {
    if (typeof item?.[key] === 'string' && item[key].length <= 240) result[key] = item[key];
  }
  for (const key of ['context_length', 'context_window', 'max_input_tokens', 'max_output_tokens']) {
    if (Number.isSafeInteger(item?.[key]) && item[key] > 0) result[key] = item[key];
  }
  for (const key of ['input_modalities', 'output_modalities', 'capabilities', 'supported_endpoint_types']) {
    if (Array.isArray(item?.[key])) result[key] = item[key].filter(value => typeof value === 'string').slice(0, 12);
  }
  return result;
}

function appVersionInfo() {
  const configuredVersion = String(process.env.NIMBUS_APP_VERSION || '').trim();
  const version = /^\d+\.\d+\.\d+$/.test(configuredVersion) ? configuredVersion : '0.8.6';
  const configuredSha256 = String(process.env.NIMBUS_APP_SHA256 || '').trim().toLowerCase();
  const sha256 = /^[a-f0-9]{64}$/.test(configuredSha256) ? configuredSha256 : null;
  const githubRelease = `https://github.com/alexsavchenko0101-creator/nimbus-console/releases/download/v${version}`;
  const publicHost = String(process.env.NIMBUS_PUBLIC_HOST || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const serverRelease = publicHost ? `https://${publicHost}/releases` : githubRelease;
  const arm64Download = `${serverRelease}/Nimbus-Console-${version}-arm64.dmg`;
  return {
    version,
    releaseDate: '2026-12-01',
    downloadFilename: `Nimbus-Console-${version}-arm64.dmg`,
    sha256,
    changelog: [
      'Понятные ошибки шлюза, безопасный повтор только после подтверждённого возврата резерва',
      'Выжимка длинного чата видна и редактируется без потери полной истории',
      'Восстановление связи с Nimbus и продление сессии до истечения',
      'Загрузка обновления с прогрессом и проверкой SHA-256, установка остаётся ручной',
      'Деплой сверяет Compose и Caddy с проектом и восстанавливает прошлую конфигурацию при сбое'
    ],
    downloads: {
      mac: {
        arm64: arm64Download,
        x64: 'https://github.com/alexsavchenko0101-creator/nimbus-console/releases/download/v0.8.2/Nimbus-Console-0.8.2-x64.dmg'
      },
      linux: {
        x64: 'https://github.com/alexsavchenko0101-creator/nimbus-console/releases/download/v0.8.2/Nimbus-Console-0.8.2-x64.AppImage',
        arm64: 'https://github.com/alexsavchenko0101-creator/nimbus-console/releases/download/v0.8.2/Nimbus-Console-0.8.2-arm64.AppImage'
      }
    },
    downloadUrl: arm64Download
  };
}

/** Compose the hosted Nimbus identity and prepaid model relay. APINET secrets stay here. */
export function createNimbusApi({ identity, pool = null, modelRateStore = null, emailService = null, apinetKey, apinetOrigin = 'https://apinet.cloud', apinetRubPerUsd = 30, ownerApinetBalanceCheck = false, allowedModels = null, modelRates = {}, casheraConfig = null }) {
  if (!identity || typeof identity.authenticate !== 'function') throw new TypeError('Nimbus identity service is required.');
  if (typeof apinetKey !== 'string' || !apinetKey.trim()) throw new Error('APINET_API_KEY must be configured on the hosted Nimbus API.');
  const rates = safeModelRates(modelRates);
  const getApinetOwnerBalance = createApinetOwnerBalanceReader({ apiKey: apinetKey, apinetOrigin, rubPerUsd: apinetRubPerUsd });
  const payments = createCasheraPayments(casheraConfig || {});
  const app = express();
  const loginAttempts = new Map();
  let modelCache = { until: 0, models: [] };
  app.disable('x-powered-by');
  app.set('trust proxy', Math.max(0, Math.min(3, Number(process.env.NIMBUS_TRUST_PROXY_HOPS) || 0)));
  app.use(express.json({ limit: '4mb', strict: true }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use([
    '/v1/auth/verify-email',
    '/v1/auth/forgot-password',
    '/v1/auth/reset-password'
  ], (req, res, next) => {
    let appOrigin;
    try { appOrigin = new URL(process.env.NIMBUS_APP_URL || 'https://195.208.119.207').origin; }
    catch { appOrigin = 'https://195.208.119.207'; }
    const requestOrigin = req.get('Origin');
    if (requestOrigin === appOrigin) {
      res.setHeader('Access-Control-Allow-Origin', appOrigin);
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return res.sendStatus(204);
      }
    } else if (req.method === 'OPTIONS') {
      // Express otherwise answers OPTIONS automatically for the POST route,
      // which makes an untrusted preflight look successful despite no CORS grant.
      return res.sendStatus(404);
    }
    next();
  });
  const fail = (res, status, message, details = {}) => res.status(status).json({ error: message, ...details });

  // Security event logging
  const logSecurityEvent = (event, details = {}) => {
    const timestamp = new Date().toISOString();
    console.log(`[SECURITY] ${timestamp} - ${event}:`, JSON.stringify(details));
  };

  const auth = async (req, res, next) => {
    try {
      req.accessToken = bearer(req);
      req.user = await identity.authenticate(req.accessToken);
      if (!req.user) return fail(res, 401, 'Войдите в Nimbus заново.');
      next();
    } catch (error) {
      console.error('Auth middleware error:', error);
      fail(res, 401, 'Войдите в Nimbus заново.');
    }
  };
  
  const requireEmailVerified = (req, res, next) => {
    // Owner bypasses email verification requirement
    if (req.user?.role === 'owner') return next();
    
    // Check if member has verified email
    if (!req.user?.emailVerified) {
      logSecurityEvent('email_verification_required', { userId: req.user?.id, email: req.user?.email });
      return fail(res, 403, 'Подтвердите email для использования этой функции. Проверьте почту или запросите новое письмо.');
    }
    
    next();
  };
  
  const ownerOnly = (req, res, next) => req.user?.role === 'owner' ? next() : fail(res, 403, 'Эта функция доступна владельцу Nimbus.');
  const takeAuthAttempt = req => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const current = loginAttempts.get(ip) || { count: 0, until: Date.now() + 60_000 };
    if (Date.now() > current.until) { current.count = 0; current.until = Date.now() + 60_000; }
    if (current.count >= 8) return false;
    current.count += 1;
    loginAttempts.set(ip, current);
    if (loginAttempts.size > 10_000) for (const [key, value] of loginAttempts) if (value.until < Date.now()) loginAttempts.delete(key);
    return true;
  };

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get('/v1/app/version', (_req, res) => res.json(appVersionInfo()));
  // Alias for gateway path
  app.get('/api/gateway/app-version', (_req, res) => res.json(appVersionInfo()));
  app.get('/downloads/Nimbus-Console-latest.zip', async (_req, res) => {
    const archivePath = process.env.NIMBUS_UPDATE_ZIP_PATH || '/opt/nimbus-api/downloads/Nimbus-Console-latest.zip';
    try {
      await access(archivePath);
      res.download(archivePath, 'Nimbus-Console-latest.zip', error => {
        if (error && !res.headersSent) fail(res, 500, 'Не удалось передать архив обновления.');
      });
    } catch {
      fail(res, 404, 'Архив обновления пока не опубликован.');
    }
  });
  app.post('/v1/auth/login', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!takeAuthAttempt(req)) {
      logSecurityEvent('login_rate_limited', { ip, email: req.body?.email });
      return fail(res, 429, 'Слишком много попыток. Подождите минуту.');
    }
    try {
      const userAgent = req.get('user-agent') || null;
      const result = await identity.login(req.body?.email, req.body?.password, { ipAddress: ip, userAgent });
      loginAttempts.delete(ip);
      logSecurityEvent('login_success', { ip, email: req.body?.email, userId: result.user?.id });
      res.json({ ...result, user: await presentUser(result.user) });
    }
    catch (error) {
      logSecurityEvent('login_failed', { ip, email: req.body?.email, reason: error.message });
      if (error.status === 401) return fail(res, 401, 'Неверный email или пароль.');
      if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
        return fail(res, error.status, error.message);
      }
      fail(res, 500, 'Внутренняя ошибка сервера. Повторите попытку позже.');
    }
  });
  app.post('/v1/auth/register', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!takeAuthAttempt(req)) {
      logSecurityEvent('register_rate_limited', { ip, email: req.body?.email });
      return fail(res, 429, 'Слишком много попыток. Подождите минуту.');
    }
    try {
      const userAgent = req.get('user-agent') || null;
      const result = await identity.register(req.body || {}, { ipAddress: ip, userAgent });
      loginAttempts.delete(ip);
      logSecurityEvent('register_success', { ip, email: req.body?.email, userId: result.user?.id });
      
      // Send verification email if email service is configured
      if (emailService?.isConfigured()) {
        try {
          const { token } = await identity.createEmailVerificationToken(result.user.id);
          await emailService.sendVerificationEmail({
            email: result.user.email,
            token,
            userName: null
          });
          logSecurityEvent('verification_email_sent', { userId: result.user.id, email: result.user.email });
        } catch (emailError) {
          console.error('Failed to send verification email:', emailError);
          // Don't fail registration if email fails
        }
      }
      
      res.status(201).json(result);
    }
    catch (error) {
      logSecurityEvent('register_failed', { ip, email: req.body?.email, reason: error.message });
      fail(res, error.status || 400, error.message || 'Не удалось создать аккаунт.');
    }
  });

  app.post('/v1/auth/verify-email', async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== 'string') {
      return fail(res, 400, 'Укажите токен верификации.');
    }

    try {
      const result = await identity.verifyEmail(token);
      logSecurityEvent('email_verified', { email: result.email });
      
      // Send welcome email if email service is configured
      if (emailService?.isConfigured()) {
        try {
          await emailService.sendWelcomeEmail({
            email: result.email,
            userName: null
          });
        } catch (emailError) {
          console.error('Failed to send welcome email:', emailError);
        }
      }
      
      res.json({ success: true, message: 'Email успешно подтверждён.' });
    } catch (error) {
      logSecurityEvent('email_verification_failed', { error: error.message });
      fail(res, error.status || 400, error.message || 'Не удалось подтвердить email.');
    }
  });

  app.post('/v1/auth/resend-verification', auth, async (req, res) => {
    try {
      const { token, expiresAt } = await identity.resendVerificationEmail(req.user.id);
      
      if (emailService?.isConfigured()) {
        const emailResult = await emailService.sendVerificationEmail({
          email: req.user.email,
          token,
          userName: null
        });
        
        if (!emailResult.success) {
          return fail(res, 503, 'Не удалось отправить письмо. Попробуйте позже.');
        }
        
        logSecurityEvent('verification_email_resent', { userId: req.user.id, email: req.user.email });
        res.json({ success: true, message: 'Письмо с подтверждением отправлено.', expiresAt });
      } else {
        res.json({ success: false, message: 'Email-сервис не настроен.' });
      }
    } catch (error) {
      logSecurityEvent('verification_resend_failed', { userId: req.user.id, error: error.message });
      fail(res, error.status || 400, error.message || 'Не удалось отправить письмо.');
    }
  });

  app.post('/v1/auth/forgot-password', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!takeAuthAttempt(req)) {
      logSecurityEvent('forgot_password_rate_limited', { ip, email: req.body?.email });
      return fail(res, 429, 'Слишком много попыток. Подождите минуту.');
    }

    const email = req.body?.email;
    if (typeof email !== 'string') {
      return fail(res, 400, 'Укажите email.');
    }

    try {
      const result = await identity.createPasswordResetToken(email);
      
      // Always return success to prevent email enumeration
      if (result.emailSent && emailService?.isConfigured()) {
        try {
          await emailService.sendPasswordResetEmail({
            email,
            token: result.token,
            userName: null
          });
          logSecurityEvent('password_reset_email_sent', { email });
        } catch (emailError) {
          console.error('Failed to send password reset email:', emailError);
        }
      }
      
      res.json({ 
        success: true, 
        message: 'Если аккаунт с таким email существует, на него будет отправлено письмо с инструкциями.' 
      });
    } catch (error) {
      logSecurityEvent('forgot_password_failed', { ip, email, error: error.message });
      // Still return success to prevent enumeration
      res.json({ 
        success: true, 
        message: 'Если аккаунт с таким email существует, на него будет отправлено письмо с инструкциями.' 
      });
    }
  });

  app.post('/v1/auth/reset-password', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!takeAuthAttempt(req)) {
      logSecurityEvent('reset_password_rate_limited', { ip });
      return fail(res, 429, 'Слишком много попыток. Подождите минуту.');
    }

    const { token, newPassword } = req.body || {};
    if (typeof token !== 'string' || typeof newPassword !== 'string') {
      return fail(res, 400, 'Укажите токен и новый пароль.');
    }

    try {
      await identity.resetPassword({ token, newPassword });
      logSecurityEvent('password_reset_success', { ip });
      res.json({ success: true, message: 'Пароль успешно изменён.' });
    } catch (error) {
      logSecurityEvent('password_reset_failed', { ip, error: error.message });
      fail(res, error.status || 400, error.message || 'Не удалось сбросить пароль.');
    }
  });
  async function presentUser(user) {
    if (user?.role !== 'owner') return user;
    if (!ownerApinetBalanceCheck) {
      return { ...user, balance: { ...user.balance, amountKopecks: null, source: 'apinet-disabled' } };
    }
    try {
      const balance = await getApinetOwnerBalance();
      const reserved = await identity.getApinetReservedKopecks(user.id);
      return { ...user, balance: { ...balance, amountKopecks: Math.max(0, balance.amountKopecks - reserved) } };
    }
    catch (error) {
      return { ...user, balance: { ...user.balance, amountKopecks: 0, source: 'apinet-unavailable', error: error.message || 'Не удалось прочитать баланс APINET.' } };
    }
  }

  async function reserveForUser(req, options) {
    if (req.user.role !== 'owner') return identity.reserveModelRequest(options);
    if (!ownerApinetBalanceCheck) return identity.reserveModelRequest({ ...options, billingSource: 'apinet' });
    let balance;
    try { balance = await getApinetOwnerBalance(); }
    catch (error) { throw new Error(`Не удалось проверить баланс APINET. ${error.message || ''}`.trim()); }
    return identity.reserveModelRequest({ ...options, billingSource: 'apinet', availableBalanceKopecks: balance.amountKopecks });
  }

  async function reserveFixedForUser(req, options) {
    if (req.user.role !== 'owner') return identity.reserveFixedModelRequest(options);
    if (!ownerApinetBalanceCheck) return identity.reserveFixedModelRequest({ ...options, billingSource: 'apinet' });
    let balance;
    try { balance = await getApinetOwnerBalance(); }
    catch (error) { throw new Error(`Не удалось проверить баланс APINET. ${error.message || ''}`.trim()); }
    return identity.reserveFixedModelRequest({ ...options, billingSource: 'apinet', availableBalanceKopecks: balance.amountKopecks });
  }

  app.get('/v1/me', auth, async (req, res) => res.json({ user: await presentUser(req.user) }));
  app.post('/v1/auth/refresh', auth, async (req, res) => {
    try {
      const session = await identity.rotateSession(req.accessToken, req.ip, req.get('user-agent') || null);
      if (!session) return fail(res, 401, 'Сессия Nimbus истекла. Войдите в аккаунт заново.', { code: 'SESSION_EXPIRED' });
      const user = await identity.authenticate(session.accessToken);
      if (!user) return fail(res, 401, 'Не удалось обновить сессию. Войдите в аккаунт заново.', { code: 'SESSION_EXPIRED' });
      logSecurityEvent('session_rotated', { userId: user.id, sessionId: user.sessionId });
      res.json({ ...session, user: await presentUser(user) });
    } catch (error) {
      console.error('Session refresh failed:', error.message);
      fail(res, 503, 'Не удалось обновить сессию Nimbus. Повторите попытку позже.', { code: 'SESSION_REFRESH_UNAVAILABLE' });
    }
  });
  app.post('/v1/auth/logout', auth, async (req, res) => { await identity.revoke(req.accessToken); res.status(204).end(); });
  
  // Session management endpoints
  app.get('/v1/auth/sessions', auth, async (req, res) => {
    try {
      const sessions = await identity.listSessions(req.user.id);
      res.json({ sessions });
    } catch (error) {
      console.error('Failed to list sessions:', error);
      fail(res, 500, 'Не удалось загрузить список сессий.');
    }
  });

  app.delete('/v1/auth/sessions/:sessionId', auth, async (req, res) => {
    if (!/^\d+$/.test(req.params.sessionId)) return fail(res, 400, 'Некорректный ID сессии.');
    
    try {
      const success = await identity.revokeSession(req.user.id, parseInt(req.params.sessionId, 10));
      if (!success) return fail(res, 404, 'Сессия не найдена.');
      
      logSecurityEvent('session_revoked', { 
        userId: req.user.id, 
        sessionId: req.params.sessionId 
      });
      res.status(204).end();
    } catch (error) {
      console.error('Failed to revoke session:', error);
      fail(res, 500, 'Не удалось удалить сессию.');
    }
  });

  app.delete('/v1/auth/sessions', auth, async (req, res) => {
    try {
      // Get current session ID to preserve it
      const currentSession = await identity.authenticate(req.accessToken);
      if (!currentSession?.sessionId) {
        return fail(res, 401, 'Не удалось определить текущую сессию.');
      }
      
      const count = await identity.revokeAllSessions(req.user.id, currentSession.sessionId);
      logSecurityEvent('all_sessions_revoked', { 
        userId: req.user.id, 
        revokedCount: count 
      });
      res.json({ success: true, revokedCount: count });
    } catch (error) {
      console.error('Failed to revoke all sessions:', error);
      fail(res, 500, 'Не удалось удалить сессии.');
    }
  });

  app.post('/v1/admin/invitations', auth, ownerOnly, async (req, res) => {
    try { res.status(201).json(await identity.createInvite({ createdBy: req.user.id, initialBalanceKopecks: req.body?.initialBalanceKopecks })); }
    catch (error) { fail(res, 400, error.message || 'Не удалось создать приглашение.'); }
  });
  app.get('/v1/admin/invitations', auth, ownerOnly, async (_req, res) => {
    try { res.json({ invitations: await identity.listInvites() }); }
    catch { fail(res, 503, 'Не удалось получить приглашения.'); }
  });
  app.delete('/v1/admin/invitations/:inviteId', auth, ownerOnly, async (req, res) => {
    if (!/^[a-f0-9-]{36}$/i.test(req.params.inviteId)) return fail(res, 400, 'Некорректный ID приглашения.');
    try {
      const success = await identity.revokeInvite(req.params.inviteId);
      if (!success) return fail(res, 404, 'Приглашение не найдено или уже использовано.');
      logSecurityEvent('invite_revoked', { inviteId: req.params.inviteId, actorUserId: req.user.id });
      res.status(204).end();
    } catch (error) {
      console.error('Failed to revoke invite:', error);
      fail(res, 500, 'Не удалось отозвать приглашение.');
    }
  });
  app.get('/v1/admin/users', auth, ownerOnly, async (_req, res) => {
    try {
      const users = await identity.listUsers();
      const owner = users.find(user => user.role === 'owner');
      if (owner) {
        if (!ownerApinetBalanceCheck) {
          owner.balance = { ...owner.balance, amountKopecks: null, source: 'apinet-disabled' };
        } else {
        const balance = await getApinetOwnerBalance().catch(() => null);
        if (balance) {
          const reserved = await identity.getApinetReservedKopecks(owner.id);
          owner.balance = { ...balance, amountKopecks: Math.max(0, balance.amountKopecks - reserved) };
        } else owner.balance = { ...owner.balance, amountKopecks: 0, source: 'apinet-unavailable' };
        }
      }
      res.json({ users });
    }
    catch { fail(res, 503, 'Не удалось загрузить список аккаунтов.'); }
  });
  app.post('/v1/admin/users/:userId/credits', auth, ownerOnly, async (req, res) => {
    if (!/^[a-f0-9-]{36}$/i.test(req.params.userId)) return fail(res, 400, 'Некорректный аккаунт.');
    if (req.params.userId === req.user.id) return fail(res, 400, 'Баланс владельца напрямую берётся из APINET.');
    try {
      const user = await identity.addBalance({ userId: req.params.userId, actorUserId: req.user.id, amountKopecks: req.body?.amountKopecks });
      if (!user) return fail(res, 404, 'Аккаунт не найден.');
      logSecurityEvent('balance_added', {
        targetUserId: req.params.userId,
        actorUserId: req.user.id,
        amountKopecks: req.body?.amountKopecks
      });
      res.json({ user });
    } catch (error) { fail(res, 400, error.message || 'Не удалось пополнить баланс.'); }
  });

  // Chat storage endpoints
  app.get('/v1/chats', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище чатов не подключено.');
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : null;
      const requestedLimit = Number(req.query.limit);
      const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 50;
      const cursor = parseChatCursor(req.query.cursor);
      if (req.query.cursor != null && !cursor) return fail(res, 400, 'Некорректный курсор списка чатов.');
      let query = 'SELECT id, project_id, profile_id, title, model, permission_mode, remote_session_id, created_at, updated_at, updated_at::text AS cursor_updated_at FROM nimbus_chats WHERE user_id = $1';
      const params = [req.user.id];
      if (projectId) {
        query += ' AND project_id = $2';
        params.push(projectId);
      }
      if (cursor) {
        params.push(cursor.updatedAt, cursor.id);
        query += ` AND (updated_at, id) < ($${params.length - 1}, $${params.length})`;
      }
      params.push(limit + 1);
      query += ` ORDER BY updated_at DESC, id DESC LIMIT $${params.length}`;
      const result = await pool.query(query, params);
      const hasMore = result.rows.length > limit;
      const rows = result.rows.slice(0, limit);
      const chats = rows.map(chatSummary);
      const last = rows.at(-1);
      const nextCursor = hasMore && last ? Buffer.from(JSON.stringify({ updatedAt: last.cursor_updated_at, id: last.id })).toString('base64url') : null;
      res.json({ chats, nextCursor, hasMore });
    } catch (error) {
      console.error('Failed to fetch chats:', error);
      fail(res, 500, 'Не удалось загрузить чаты.');
    }
  });

  app.get('/v1/chats/:id', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище чатов не подключено.');
    if (!chatIdPattern.test(req.params.id)) return fail(res, 400, 'Некорректный ID чата.');
    try {
      const result = await pool.query(
        'SELECT id, project_id, profile_id, title, model, permission_mode, remote_session_id, api_messages, messages, created_at, updated_at FROM nimbus_chats WHERE user_id = $1 AND id = $2',
        [req.user.id, req.params.id]
      );
      const row = result.rows[0];
      if (!row) return fail(res, 404, 'Чат не найден.');
      res.json(chatDetail(row));
    } catch (error) {
      console.error('Failed to fetch chat:', error);
      fail(res, 500, 'Не удалось загрузить чат.');
    }
  });

  app.post('/v1/chats', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище чатов не подключено.');
    try {
      const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : null;
      const profileId = typeof req.body?.profileId === 'string' ? req.body.profileId : null;
      const model = typeof req.body?.model === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(req.body.model) ? req.body.model : 'claude-sonnet-5-5';

      const result = await pool.query(
        `INSERT INTO nimbus_chats (user_id, project_id, profile_id, title, model, permission_mode, api_messages, messages)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, project_id, profile_id, title, model, permission_mode, remote_session_id, api_messages, messages, created_at, updated_at`,
        [req.user.id, projectId, profileId, 'Новый чат', model, 'auto', '[]', '[]']
      );

      const row = result.rows[0];
      res.status(201).json({
        id: row.id,
        projectId: row.project_id,
        profileId: row.profile_id,
        title: row.title,
        model: row.model,
        permissionMode: row.permission_mode,
        remoteSessionId: row.remote_session_id,
        apiMessages: row.api_messages,
        messages: row.messages,
        createdAt: new Date(row.created_at).getTime(),
        updatedAt: new Date(row.updated_at).getTime()
      });
    } catch (error) {
      if (error.message?.includes('maximum of 200 chats')) {
        return fail(res, 400, 'Достигнут лимит в 200 чатов. Удалите старые чаты.');
      }
      console.error('Failed to create chat:', error);
      fail(res, 500, 'Не удалось создать чат.');
    }
  });

  app.put('/v1/chats/:id', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище чатов не подключено.');
    if (!/^[a-f0-9-]{36}$/i.test(req.params.id)) return fail(res, 400, 'Некорректный ID чата.');

    try {
      const updates = [];
      const params = [req.user.id, req.params.id];
      let paramIndex = 3;

      if (typeof req.body?.title === 'string') {
        updates.push(`title = $${paramIndex++}`);
        params.push(req.body.title.trim().slice(0, 80) || 'Новый чат');
      }
      if (typeof req.body?.model === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(req.body.model)) {
        updates.push(`model = $${paramIndex++}`);
        params.push(req.body.model);
      }
      if (['auto', 'plan', 'acceptEdits'].includes(req.body?.permissionMode)) {
        updates.push(`permission_mode = $${paramIndex++}`);
        params.push(req.body.permissionMode);
      }
      if (Array.isArray(req.body?.apiMessages)) {
        updates.push(`api_messages = $${paramIndex++}`);
        params.push(JSON.stringify(req.body.apiMessages));
      }
      if (Array.isArray(req.body?.messages)) {
        updates.push(`messages = $${paramIndex++}`);
        params.push(JSON.stringify(req.body.messages));
      }
      if (typeof req.body?.remoteSessionId === 'string' || req.body?.remoteSessionId === null) {
        updates.push(`remote_session_id = $${paramIndex++}`);
        params.push(req.body.remoteSessionId);
      }

      if (updates.length === 0) return fail(res, 400, 'Нет данных для обновления.');

      const result = await pool.query(
        `UPDATE nimbus_chats SET ${updates.join(', ')}
         WHERE user_id = $1 AND id = $2
         RETURNING id, project_id, profile_id, title, model, permission_mode, remote_session_id, api_messages, messages, created_at, updated_at`,
        params
      );

      if (result.rows.length === 0) return fail(res, 404, 'Чат не найден.');

      const row = result.rows[0];
      res.json({
        id: row.id,
        projectId: row.project_id,
        profileId: row.profile_id,
        title: row.title,
        model: row.model,
        permissionMode: row.permission_mode,
        remoteSessionId: row.remote_session_id,
        apiMessages: row.api_messages,
        messages: row.messages,
        createdAt: new Date(row.created_at).getTime(),
        updatedAt: new Date(row.updated_at).getTime()
      });
    } catch (error) {
      console.error('Failed to update chat:', error);
      fail(res, 500, 'Не удалось обновить чат.');
    }
  });

  app.delete('/v1/chats/:id', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище чатов не подключено.');
    if (!/^[a-f0-9-]{36}$/i.test(req.params.id)) return fail(res, 400, 'Некорректный ID чата.');

    try {
      const result = await pool.query(
        'DELETE FROM nimbus_chats WHERE user_id = $1 AND id = $2 RETURNING id',
        [req.user.id, req.params.id]
      );

      if (result.rows.length === 0) return fail(res, 404, 'Чат не найден.');

      res.status(204).end();
    } catch (error) {
      console.error('Failed to delete chat:', error);
      fail(res, 500, 'Не удалось удалить чат.');
    }
  });

  // Project tracker endpoints
  app.get('/v1/trackers/:projectId', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище трекеров не подключено.');
    
    const projectId = req.params.projectId;
    if (typeof projectId !== 'string' || projectId.length === 0 || projectId.length > 256) {
      return fail(res, 400, 'Некорректный ID проекта.');
    }

    try {
      const result = await pool.query(
        'SELECT id, project_id, data, created_at, updated_at FROM project_trackers WHERE user_id = $1 AND project_id = $2',
        [req.user.id, projectId]
      );

      if (result.rows.length === 0) {
        return res.json({
          projectId,
          milestones: [],
          createdAt: null,
          updatedAt: null
        });
      }

      const row = result.rows[0];
      const data = typeof row.data === 'object' ? row.data : { milestones: [] };
      
      res.json({
        projectId: row.project_id,
        milestones: Array.isArray(data.milestones) ? data.milestones : [],
        createdAt: new Date(row.created_at).getTime(),
        updatedAt: new Date(row.updated_at).getTime()
      });
    } catch (error) {
      console.error('Failed to get project tracker:', error);
      fail(res, 500, 'Не удалось загрузить трекер проекта.');
    }
  });

  app.put('/v1/trackers/:projectId', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище трекеров не подключено.');
    
    const projectId = req.params.projectId;
    if (typeof projectId !== 'string' || projectId.length === 0 || projectId.length > 256) {
      return fail(res, 400, 'Некорректный ID проекта.');
    }

    // Validate milestones array
    const milestones = req.body?.milestones;
    if (!Array.isArray(milestones)) {
      return fail(res, 400, 'Укажите массив milestones.');
    }

    // Validate structure
    for (const milestone of milestones) {
      if (typeof milestone !== 'object' || !milestone) {
        return fail(res, 400, 'Некорректная структура milestone.');
      }
      if (typeof milestone.id !== 'string' || milestone.id.length === 0) {
        return fail(res, 400, 'Каждый milestone должен иметь id.');
      }
      if (typeof milestone.title !== 'string' || milestone.title.length === 0) {
        return fail(res, 400, 'Каждый milestone должен иметь title.');
      }
      if (!['pending', 'in_progress', 'completed'].includes(milestone.status)) {
        return fail(res, 400, 'Некорректный статус milestone.');
      }
      if (!Array.isArray(milestone.tasks)) {
        return fail(res, 400, 'Каждый milestone должен иметь массив tasks.');
      }
    }

    const data = { milestones };

    try {
      const result = await pool.query(
        `INSERT INTO project_trackers (user_id, project_id, data)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, project_id)
         DO UPDATE SET data = $3, updated_at = NOW()
         RETURNING id, project_id, data, created_at, updated_at`,
        [req.user.id, projectId, JSON.stringify(data)]
      );

      const row = result.rows[0];
      const savedData = typeof row.data === 'object' ? row.data : { milestones: [] };

      res.json({
        projectId: row.project_id,
        milestones: Array.isArray(savedData.milestones) ? savedData.milestones : [],
        createdAt: new Date(row.created_at).getTime(),
        updatedAt: new Date(row.updated_at).getTime()
      });
    } catch (error) {
      console.error('Failed to save project tracker:', error);
      
      // Check for tracker limit error
      if (error.message?.includes('maximum of 100 project trackers')) {
        return fail(res, 400, 'Достигнут лимит в 100 трекеров проектов.');
      }
      
      fail(res, 500, 'Не удалось сохранить трекер проекта.');
    }
  });

  app.post('/v1/trackers/:projectId/auto-update', auth, requireEmailVerified, async (req, res) => {
    if (!pool) return fail(res, 503, 'Хранилище трекеров не подключено.');
    
    const projectId = req.params.projectId;
    if (typeof projectId !== 'string' || projectId.length === 0 || projectId.length > 256) {
      return fail(res, 400, 'Некорректный ID проекта.');
    }

    // Extract context from request (plan, messages, completed steps, etc.)
    const context = req.body?.context;
    if (typeof context !== 'object' || !context) {
      return fail(res, 400, 'Укажите контекст для AI-обновления.');
    }

    try {
      // Get current tracker
      const currentResult = await pool.query(
        'SELECT id, project_id, data, created_at, updated_at FROM project_trackers WHERE user_id = $1 AND project_id = $2',
        [req.user.id, projectId]
      );

      let currentData = { milestones: [] };
      if (currentResult.rows.length > 0) {
        const row = currentResult.rows[0];
        currentData = typeof row.data === 'object' ? row.data : { milestones: [] };
      }

      // Simple AI logic: detect completed steps from context
      // This is a placeholder - real AI integration would analyze messages/plan
      const updatedMilestones = Array.isArray(currentData.milestones) ? currentData.milestones : [];
      
      // If context contains completedSteps array, mark those tasks as completed
      if (Array.isArray(context.completedSteps)) {
        for (const stepText of context.completedSteps) {
          for (const milestone of updatedMilestones) {
            if (Array.isArray(milestone.tasks)) {
              for (const task of milestone.tasks) {
                // Simple matching by title similarity
                if (task.title?.toLowerCase().includes(stepText.toLowerCase()) || 
                    stepText.toLowerCase().includes(task.title?.toLowerCase())) {
                  if (task.status === 'pending') {
                    task.status = 'in_progress';
                  } else if (task.status === 'in_progress') {
                    task.status = 'completed';
                    task.completedAt = Date.now();
                  }
                }
              }
            }
          }
        }
      }

      // Update milestone statuses based on task completion
      for (const milestone of updatedMilestones) {
        if (Array.isArray(milestone.tasks) && milestone.tasks.length > 0) {
          const allCompleted = milestone.tasks.every(t => t.status === 'completed');
          const anyInProgress = milestone.tasks.some(t => t.status === 'in_progress');
          
          if (allCompleted) {
            milestone.status = 'completed';
          } else if (anyInProgress) {
            milestone.status = 'in_progress';
          }
        }
      }

      const data = { milestones: updatedMilestones };

      // Save updated tracker
      const result = await pool.query(
        `INSERT INTO project_trackers (user_id, project_id, data)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, project_id)
         DO UPDATE SET data = $3, updated_at = NOW()
         RETURNING id, project_id, data, created_at, updated_at`,
        [req.user.id, projectId, JSON.stringify(data)]
      );

      const row = result.rows[0];
      const savedData = typeof row.data === 'object' ? row.data : { milestones: [] };

      res.json({
        projectId: row.project_id,
        milestones: Array.isArray(savedData.milestones) ? savedData.milestones : [],
        createdAt: new Date(row.created_at).getTime(),
        updatedAt: new Date(row.updated_at).getTime(),
        autoUpdated: true
      });
    } catch (error) {
      console.error('Failed to auto-update project tracker:', error);
      fail(res, 500, 'Не удалось автоматически обновить трекер проекта.');
    }
  });

  app.put('/v1/admin/models/:modelId', auth, ownerOnly, async (req, res) => {
    if (!modelRateStore) return fail(res, 503, 'Настройка тарифов моделей не подключена. Примените миграцию 008_model_rates.sql и перезапустите API.');
    const modelId = req.params.modelId;
    if (!/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(modelId) || modelId.length > 120) {
      return fail(res, 400, 'Некорректный ID модели.');
    }
    if (typeof req.body?.enabled !== 'boolean') return fail(res, 400, 'Укажите, включена ли модель.');

    const inputRate = nullableRubRate(req.body?.inputKopecksPerMillion);
    const outputRate = nullableRubRate(req.body?.outputKopecksPerMillion);
    const cacheWrite5mRate = nullableRubRate(req.body?.cacheWrite5mKopecksPerMillion);
    const cacheWrite1hRate = nullableRubRate(req.body?.cacheWrite1hKopecksPerMillion);
    const cacheReadRate = nullableRubRate(req.body?.cacheReadKopecksPerMillion);
    if ([inputRate, outputRate, cacheWrite5mRate, cacheWrite1hRate, cacheReadRate].includes(undefined)
      || (inputRate === null) !== (outputRate === null)
      || (cacheWrite5mRate === null) !== (cacheWrite1hRate === null)
      || (cacheWrite5mRate === null) !== (cacheReadRate === null)) {
      return fail(res, 400, 'Укажите положительные цены ввода, вывода, записи кэша и чтения кэша в копейках за миллион токенов.');
    }
    if (req.body.enabled && [inputRate, outputRate, cacheWrite5mRate, cacheWrite1hRate, cacheReadRate].includes(null)) {
      return fail(res, 400, 'Для включения модели задайте цены ввода, вывода и всех видов кэш-токенов.');
    }

    try {
      const models = await fetchModels();
      if (!models.some(model => model.id === modelId)) return fail(res, 404, 'Модель отсутствует в доступном каталоге APINET.');
      const pricing = await modelRateStore.upsert({
        modelId,
        inputKopecksPerMillion: inputRate,
        outputKopecksPerMillion: outputRate,
        cacheWrite5mKopecksPerMillion: cacheWrite5mRate,
        cacheWrite1hKopecksPerMillion: cacheWrite1hRate,
        cacheReadKopecksPerMillion: cacheReadRate,
        enabled: req.body.enabled,
        updatedBy: req.user.id
      });
      modelCache = { until: 0, models: [] };
      res.json({ model: pricing });
    } catch {
      console.error(`Could not save Nimbus model pricing for ${modelId}.`);
      fail(res, 503, 'Не удалось сохранить тариф модели. Проверьте подключение к базе данных и миграцию 008_model_rates.sql.');
    }
  });

  // Owner-only: Create СБП payment for top-up
  app.post('/v1/owner/payments/sbp', auth, ownerOnly, async (req, res) => {
    if (!payments?.enabled) return fail(res, 503, 'Пополнение временно недоступно. Свяжитесь с администратором.');
    try {
      const amountKopecks = Number(req.body?.amountKopecks);
      if (!Number.isSafeInteger(amountKopecks) || amountKopecks < 100) {
        return fail(res, 400, 'Минимальная сумма пополнения — 1 ₽');
      }
      const payment = await payments.createSbpPayment({
        userId: req.user.id,
        amountKopecks,
        description: `Пополнение Nimbus (${req.user.email})`
      });
      await identity.createPayment({
        userId: req.user.id,
        paymentId: payment.paymentId,
        orderId: payment.orderId,
        amountKopecks,
        qrUrl: payment.qrUrl,
        qrData: payment.qrData
      });
      res.json({ payment });
    } catch (error) { fail(res, 400, error.message || 'Не удалось создать платёж.'); }
  });

  // Owner-only: Get payment status
  app.get('/v1/owner/payments/:paymentId', auth, ownerOnly, async (req, res) => {
    if (!payments?.enabled) return fail(res, 503, 'Платёжная система недоступна.');
    try {
      const dbPayment = await identity.getPayment(req.params.paymentId);
      if (!dbPayment) return fail(res, 404, 'Платёж не найден.');
      if (dbPayment.userId !== req.user.id) return fail(res, 403, 'Доступ запрещён.');
      res.json({ payment: dbPayment });
    } catch (error) { fail(res, 400, error.message || 'Не удалось получить статус платежа.'); }
  });

  // Webhook from Cashera for payment notifications
  app.post('/v1/webhooks/cashera', express.raw({ type: 'application/json' }), async (req, res) => {
    if (!payments?.enabled) return res.status(503).end();
    
    const retryCount = req.get('X-Retry-Count') || req.get('X-Cashera-Retry-Count') || '0';
    const webhookId = req.get('X-Webhook-Id') || req.get('X-Cashera-Webhook-Id') || 'unknown';
    
    try {
      const body = JSON.parse(req.body.toString());
      const signature = req.get('X-Cashera-Signature');
      
      console.log(`[Cashera Webhook] Received: event=${body.event}, status=${body.status}, order=${body.order_id}, retry=${retryCount}, id=${webhookId}`);
      
      if (!payments.verifyWebhook(body, signature)) {
        console.error(`[Cashera Webhook] Invalid signature: order=${body.order_id}, id=${webhookId}`);
        return res.status(403).json({ error: 'Invalid signature' });
      }
      
      const orderId = body.order_id;
      if (!orderId) {
        console.error('[Cashera Webhook] Missing order_id in payload');
        return res.status(400).json({ error: 'Missing order_id' });
      }
      
      const dbPayment = await identity.getPaymentByOrderId(orderId);
      if (!dbPayment) {
        console.error(`[Cashera Webhook] Payment not found: order=${orderId}, id=${webhookId}`);
        return res.status(404).json({ error: 'Payment not found' });
      }
      
      // Handle payment.completed event
      if (body.event === 'payment.completed' && body.status === 'completed') {
        if (dbPayment.status === 'completed') {
          console.log(`[Cashera Webhook] Already processed: order=${orderId}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        const result = await identity.completePayment({
          orderId,
          userId: dbPayment.userId,
          amountKopecks: dbPayment.amountKopecks,
          webhookReceived: true
        });
        
        if (result.alreadyProcessed) {
          console.log(`[Cashera Webhook] Race condition detected, already completed: order=${orderId}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        console.log(`[Cashera Webhook] ✓ Payment completed: order=${orderId}, user=${dbPayment.userId}, amount=${dbPayment.amountKopecks} kop, payment=${result.paymentId}, retry=${retryCount}`);
        return res.json({ received: true, processed: true });
      }
      
      // Handle payment.failed event
      if (body.event === 'payment.failed' || (body.event === 'payment.completed' && body.status === 'failed')) {
        if (['failed', 'cancelled', 'expired'].includes(dbPayment.status)) {
          console.log(`[Cashera Webhook] Already in terminal state: order=${orderId}, status=${dbPayment.status}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        const errorMessage = body.error_message || body.reason || 'Payment failed';
        const result = await identity.failPayment({
          orderId,
          errorMessage,
          webhookReceived: true
        });
        
        if (result.alreadyProcessed) {
          console.log(`[Cashera Webhook] Race condition detected, already failed: order=${orderId}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        console.log(`[Cashera Webhook] ✗ Payment failed: order=${orderId}, user=${result.userId}, reason="${errorMessage}", retry=${retryCount}`);
        return res.json({ received: true, processed: true });
      }
      
      // Handle payment.cancelled event
      if (body.event === 'payment.cancelled' || (body.event === 'payment.completed' && body.status === 'cancelled')) {
        if (['failed', 'cancelled', 'expired'].includes(dbPayment.status)) {
          console.log(`[Cashera Webhook] Already in terminal state: order=${orderId}, status=${dbPayment.status}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        const errorMessage = body.error_message || body.reason || 'Payment cancelled';
        const result = await identity.cancelPayment({
          orderId,
          errorMessage
        });
        
        if (result.alreadyProcessed) {
          console.log(`[Cashera Webhook] Race condition detected, already cancelled: order=${orderId}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        console.log(`[Cashera Webhook] ⊗ Payment cancelled: order=${orderId}, user=${result.userId}, reason="${errorMessage}", retry=${retryCount}`);
        return res.json({ received: true, processed: true });
      }
      
      // Handle payment.expired event
      if (body.event === 'payment.expired' || (body.event === 'payment.completed' && body.status === 'expired')) {
        if (['failed', 'cancelled', 'expired'].includes(dbPayment.status)) {
          console.log(`[Cashera Webhook] Already in terminal state: order=${orderId}, status=${dbPayment.status}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        const result = await identity.expirePayment({ orderId });
        
        if (result.alreadyProcessed) {
          console.log(`[Cashera Webhook] Race condition detected, already expired: order=${orderId}, id=${webhookId}`);
          return res.json({ received: true, already_processed: true });
        }
        
        console.log(`[Cashera Webhook] ⧗ Payment expired: order=${orderId}, user=${result.userId}, retry=${retryCount}`);
        return res.json({ received: true, processed: true });
      }
      
      // Unknown event type
      console.log(`[Cashera Webhook] Unknown or unhandled event: event=${body.event}, status=${body.status}, order=${orderId}, id=${webhookId}`);
      res.json({ received: true, processed: false, reason: 'Unknown event type' });
      
    } catch (error) {
      console.error(`[Cashera Webhook] Error processing webhook: retry=${retryCount}, id=${webhookId}`, error);
      // Return 500 to trigger retry by Cashera
      res.status(500).json({ error: 'Internal error', retry_requested: true });
    }
  });

  // Owner-only: Get payment history
  app.get('/v1/owner/payments', auth, ownerOnly, async (req, res) => {
    try {
      const payments = await identity.listPayments(req.user.id);
      res.json({ payments });
    } catch (error) { fail(res, 500, 'Не удалось загрузить историю платежей.'); }
  });

  // Each account can read only its own wallet ledger. The user ID always comes
  // from the authenticated session, never from request parameters.
  app.get('/v1/account/transactions', auth, async (req, res) => {
    const rawLimit = req.query.limit;
    const limit = rawLimit === undefined ? 100 : Number(rawLimit);
    const snapshotId = req.query.snapshotId === undefined ? null : String(req.query.snapshotId);
    const beforeId = req.query.beforeId === undefined ? null : String(req.query.beforeId);
    const validId = value => value === null || (/^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n);
    if (!Number.isInteger(limit) || limit < 1 || limit > 250 || !validId(snapshotId) || !validId(beforeId)) return fail(res, 400, 'Некорректный диапазон истории операций.');
    try {
      const history = await identity.listWalletTransactions(req.user.id, { limit, snapshotId, beforeId });
      res.setHeader('Cache-Control', 'no-store');
      res.json(history);
    } catch (error) {
      fail(res, 500, 'Не удалось загрузить историю операций.');
    }
  });

  function applyUserMarkup(model, user) {
    // Owner uses base rates, other users pay 20% markup
    if (user?.role === 'owner') return model;
    const markup = 1.2;
    return {
      ...model,
      inputKopecksPerMillion: model.inputKopecksPerMillion ? Math.ceil(model.inputKopecksPerMillion * markup) : null,
      outputKopecksPerMillion: model.outputKopecksPerMillion ? Math.ceil(model.outputKopecksPerMillion * markup) : null,
      cacheWrite5mKopecksPerMillion: model.cacheWrite5mKopecksPerMillion ? Math.ceil(model.cacheWrite5mKopecksPerMillion * markup) : null,
      cacheWrite1hKopecksPerMillion: model.cacheWrite1hKopecksPerMillion ? Math.ceil(model.cacheWrite1hKopecksPerMillion * markup) : null,
      cacheReadKopecksPerMillion: model.cacheReadKopecksPerMillion ? Math.ceil(model.cacheReadKopecksPerMillion * markup) : null,
      cacheWriteKopecksPerMillion: model.cacheWriteKopecksPerMillion ? Math.ceil(model.cacheWriteKopecksPerMillion * markup) : null,
      imageKopecksPerImage: model.imageKopecksPerImage ? Math.ceil(model.imageKopecksPerImage * markup) : undefined
    };
  }

  async function fetchModels() {
    if (Date.now() < modelCache.until) return modelCache.models;
    const response = await fetch(`${apinetOrigin}/v1/models`, { headers: { Authorization: `Bearer ${apinetKey}` }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Model catalog returned ${response.status}.`);
    const payload = await response.json();
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    const allow = Array.isArray(allowedModels) && allowedModels.length ? new Set(allowedModels) : null;
    const overrides = modelRateStore ? await modelRateStore.list() : [];
    const configuredRates = new Map(overrides.map(rate => [rate.modelId, rate]));
    modelCache = { until: Date.now() + 5 * 60_000, models: rows.filter(item => typeof item?.id === 'string' && (!allow || allow.has(item.id))).map(item => {
      const baseRate = rates[item.id] || {};
      const override = configuredRates.get(item.id);
      const inputKopecksPerMillion = override?.inputKopecksPerMillion ?? baseRate.inputKopecksPerMillion ?? null;
      const outputKopecksPerMillion = override?.outputKopecksPerMillion ?? baseRate.outputKopecksPerMillion ?? null;
      const cacheWrite5mKopecksPerMillion = override?.cacheWrite5mKopecksPerMillion ?? baseRate.cacheWrite5mKopecksPerMillion ?? baseRate.cacheWriteKopecksPerMillion ?? null;
      const cacheWrite1hKopecksPerMillion = override?.cacheWrite1hKopecksPerMillion ?? baseRate.cacheWrite1hKopecksPerMillion ?? baseRate.cacheWriteKopecksPerMillion ?? null;
      const cacheReadKopecksPerMillion = override?.cacheReadKopecksPerMillion ?? baseRate.cacheReadKopecksPerMillion ?? null;
      return {
        id: item.id,
        name: typeof item.display_name === 'string' ? item.display_name : item.id,
        ...modelCatalogMetadata(item),
        enabled: override ? override.enabled : Boolean(inputKopecksPerMillion && outputKopecksPerMillion),
        imageEnabled: Boolean(baseRate.imageKopecksPerImage),
        inputKopecksPerMillion,
        outputKopecksPerMillion,
        cacheWrite5mKopecksPerMillion: validRubRate(cacheWrite5mKopecksPerMillion) ? cacheWrite5mKopecksPerMillion : null,
        cacheWrite1hKopecksPerMillion: validRubRate(cacheWrite1hKopecksPerMillion) ? cacheWrite1hKopecksPerMillion : null,
        cacheReadKopecksPerMillion: validRubRate(cacheReadKopecksPerMillion) ? cacheReadKopecksPerMillion : null,
        cacheWriteKopecksPerMillion: validRubRate(baseRate.cacheWriteKopecksPerMillion) ? baseRate.cacheWriteKopecksPerMillion : null,
        ...(baseRate.imageKopecksPerImage ? { imageKopecksPerImage: baseRate.imageKopecksPerImage } : {})
      };
    }) };
    return modelCache.models;
  }

  app.get('/v1/models', auth, requireEmailVerified, async (req, res) => {
    try {
      const models = await fetchModels();
      const userModels = models.map(model => applyUserMarkup(model, req.user));
      res.json({ data: userModels });
    }
    catch { fail(res, 502, 'Не удалось загрузить каталог моделей.'); }
  });

  app.get('/v1/images/models', auth, requireEmailVerified, async (req, res) => {
    try {
      const models = await fetchModels();
      const imageModels = models.filter(item => item.imageEnabled);
      const userModels = imageModels.map(model => applyUserMarkup(model, req.user));
      res.json({ data: userModels });
    }
    catch { fail(res, 502, 'Не удалось загрузить модели изображений.'); }
  });

  const backgroundJobs = pool ? createNimbusBackgroundJobs({ pool, identity, payments, apinetKey, apinetOrigin, listModels: fetchModels, getApinetOwnerBalance, ownerApinetBalanceCheck }) : null;
  app.locals.startBackgroundWorker = () => backgroundJobs?.start();
  app.locals.stopBackgroundWorker = () => backgroundJobs?.stop();

  app.post('/v1/background-jobs', auth, requireEmailVerified, async (req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    try {
      const job = await backgroundJobs.create({ ...req.body, userId: req.user.id });
      res.status(201).json({ job });
    } catch (error) { fail(res, error.status || 400, error.message || 'Не удалось поставить фоновую задачу в очередь.'); }
  });

  app.get('/v1/background-jobs', auth, requireEmailVerified, async (req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    try { res.json({ jobs: await backgroundJobs.list({ userId: req.user.id, limit: req.query.limit }) }); }
    catch { fail(res, 503, 'Не удалось загрузить фоновые задачи.'); }
  });

  app.get('/v1/background-jobs/:jobId', auth, requireEmailVerified, async (req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    if (!/^[a-f0-9-]{36}$/i.test(req.params.jobId)) return fail(res, 400, 'Некорректный идентификатор задачи.');
    try {
      const job = await backgroundJobs.get({ userId: req.user.id, jobId: req.params.jobId, includeResult: true });
      if (!job) return fail(res, 404, 'Фоновая задача не найдена.');
      res.json({ job });
    } catch { fail(res, 503, 'Не удалось загрузить результат фоновой задачи.'); }
  });

  app.post('/v1/background-jobs/:jobId/cancel', auth, requireEmailVerified, async (req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    if (!/^[a-f0-9-]{36}$/i.test(req.params.jobId)) return fail(res, 400, 'Некорректный идентификатор задачи.');
    try {
      const job = await backgroundJobs.cancel({ userId: req.user.id, jobId: req.params.jobId });
      if (!job) return fail(res, 409, 'Эту задачу уже нельзя остановить.');
      res.json({ job });
    } catch { fail(res, 503, 'Не удалось остановить фоновую задачу.'); }
  });

  app.get('/v1/background-jobs/worker/stats', auth, requireEmailVerified, async (_req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    try {
      const stats = await backgroundJobs.getWorkerStats();
      res.json({ stats });
    } catch (error) {
      console.error('Failed to get worker stats:', error);
      fail(res, 503, 'Не удалось получить статистику воркера.');
    }
  });

  app.get('/v1/background-jobs/stats', auth, requireEmailVerified, async (_req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    try {
      const stats = await backgroundJobs.getJobStats();
      res.json(stats);
    } catch (error) {
      console.error('Failed to get job stats:', error);
      fail(res, 503, 'Не удалось получить статистику задач.');
    }
  });

  app.get('/v1/background-jobs/:jobId/events', auth, requireEmailVerified, async (req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    if (!/^[a-f0-9-]{36}$/i.test(req.params.jobId)) return fail(res, 400, 'Некорректный идентификатор задачи.');
    try {
      const limit = Number(req.query.limit) || 50;
      const events = await backgroundJobs.getJobEvents({ userId: req.user.id, jobId: req.params.jobId, limit });
      res.json({ events });
    } catch (error) {
      console.error('Failed to get job events:', error);
      fail(res, 503, 'Не удалось получить события задачи.');
    }
  });

  app.post('/v1/background-jobs/cleanup', auth, requireEmailVerified, async (req, res) => {
    if (!backgroundJobs) return fail(res, 503, 'Фоновые задачи на этом сервере не настроены.');
    if (req.user.role !== 'owner') return fail(res, 403, 'Только владелец может очищать старые задачи.');
    try {
      const deleted = await backgroundJobs.cleanupOldJobs();
      res.json({ deleted, message: `Удалено ${deleted} устаревших задач.` });
    } catch (error) {
      console.error('Failed to cleanup old jobs:', error);
      fail(res, 503, 'Не удалось очистить старые задачи.');
    }
  });

  app.post('/v1/images/generations', auth, requireEmailVerified, async (req, res) => {
    const modelId = typeof req.body?.model === 'string' ? req.body.model : '';
    if (!/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(modelId) || modelId.length > 120) {
      return fail(res, 400, 'Некорректный ID модели.');
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!modelId || !prompt || prompt.length > 8000) return fail(res, 400, 'Укажите модель и описание изображения (до 8 000 символов).');
    let models;
    try { models = await fetchModels(); } catch { return fail(res, 502, 'Не удалось проверить каталог моделей.'); }
    const baseModel = models.find(item => item.id === modelId && item.imageEnabled);
    if (!baseModel) return fail(res, 400, 'Для этой модели ещё не настроен тариф за изображение Nimbus.');
    const model = applyUserMarkup(baseModel, req.user);
    const count = Math.max(1, Math.min(1, Number(req.body?.n) || 1));
    const requestedFormat = ['png', 'jpeg', 'webp'].includes(req.body?.format) ? req.body.format : 'png';
    const size = ['1024x1024', '1536x1024', '1024x1536'].includes(req.body?.size) ? req.body.size : '1024x1024';
    const reservationId = randomUUID();
    let reservation;
    try {
      reservation = await reserveFixedForUser(req, { reservationId, userId: req.user.id, model: model.id, amountKopecks: model.imageKopecksPerImage * count });
    } catch (error) { return fail(res, 503, error.message || 'Не удалось проверить баланс Nimbus.'); }
    if (!reservation.allowed) return fail(res, 402, `Недостаточно средств. Нужно ${formatRubles(reservation.requiredKopecks)} ₽; доступно ${formatRubles(reservation.balanceKopecks)} ₽.`);
    let upstream;
    try {
      upstream = await fetch(`${apinetOrigin}/v1/images/generations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apinetKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model.id,
          prompt,
          n: count,
          size,
          // GPT Image models always return base64 and reject the legacy response_format field.
          ...(/(?:^|\/)gpt-image-\d/i.test(model.id) ? { output_format: requestedFormat } : { response_format: 'b64_json' })
        }),
        signal: AbortSignal.timeout(5 * 60_000)
      });
    } catch {
      await identity.releaseModelRequest(reservationId).catch(() => {});
      return fail(res, 502, 'Не удалось подключиться к модели изображений.');
    }
    if (!upstream.ok) {
      let releaseResult = null;
      try { releaseResult = await identity.releaseModelRequest(reservationId); } catch { /* Keep the upstream error visible if billing reconciliation is temporarily unavailable. */ }
      let detail = '';
      try {
        const errorPayload = await upstream.json();
        detail = typeof errorPayload?.error?.message === 'string' ? errorPayload.error.message : typeof errorPayload?.message === 'string' ? errorPayload.message : '';
      } catch { await upstream.body?.cancel().catch(() => {}); }
      detail = detail.replace(/(?:sk-[a-z0-9_-]{12,}|bearer\s+\S+|https?:\/\/[^\s]+\?[\w=&%-]+)/ig, '[скрыто]').slice(0, 300);
      console.warn(`APINET image request failed (${upstream.status}) for model ${model.id}.`);
      if (/requires? creating dedicated endpoint|dedicated endpoint/i.test(detail) && /unavailable|requires/i.test(detail)) {
        const refundNote = releaseResult?.chargedKopecks === 0
          ? 'Nimbus вернул резерв за изображение.'
          : 'Не удалось подтвердить возврат резерва Nimbus; проверьте баланс в приложении.';
        return fail(res, 502, `Для модели ${model.id} настроен тариф Nimbus ${formatRubles(model.imageKopecksPerImage)} ₽ за изображение, но APINET требует создать Dedicated Endpoint. ${refundNote} Создайте endpoint модели в APINET и повторите запрос.`);
      }
      return fail(res, 502, detail ? `APINET отклонил генерацию (${upstream.status}): ${detail}` : `APINET отклонил генерацию изображения (код ${upstream.status}). Проверьте тариф и доступность модели.`);
    }
    let payload;
    try { payload = await upstream.json(); }
    catch {
      await identity.retainReservation(reservationId).catch(() => {});
      return fail(res, 502, 'Шлюз вернул некорректный ответ на генерацию изображения.');
    }
    const images = Array.isArray(payload?.data) ? payload.data.filter(item => typeof item?.b64_json === 'string' && item.b64_json.length <= 24 * 1024 * 1024).slice(0, count) : [];
    if (!images.length) {
      await identity.retainReservation(reservationId).catch(() => {});
      return fail(res, 502, 'Шлюз не вернул изображение. Списание оставлено до проверки статуса запроса.');
    }
    await identity.settleFixedModelRequest(reservationId).catch(() => {});
    res.json({ data: images, model: model.id, chargedKopecks: model.imageKopecksPerImage * images.length });
  });

  app.post('/v1/messages', auth, requireEmailVerified, async (req, res) => {
    const body = req.body;
    if (!body || typeof body.model !== 'string' || !Array.isArray(body.messages)) return fail(res, 400, 'Некорректный запрос модели.');
    if (!/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(body.model) || body.model.length > 120) {
      return fail(res, 400, 'Некорректный ID модели.');
    }
    let models;
    try { models = await fetchModels(); } catch { return fail(res, 502, 'Не удалось проверить доступные модели.'); }
    const baseModel = models.find(item => item.id === body.model);
    if (!baseModel?.enabled) return fail(res, 400, 'Для этой модели ещё не настроен тариф Nimbus.');
    const model = applyUserMarkup(baseModel, req.user);
    const maxTokens = Math.max(1, Math.min(8192, Number(body.max_tokens) || 8192));
    let inputReservedTokens;
    try {
      const serializedContext = JSON.stringify({ system: body.system, tools: body.tools, messages: body.messages });
      // JSON byte size is not token count. A conservative two-bytes-per-token
      // estimate avoids rejecting normal long Claude Code histories as >2M tokens.
      inputReservedTokens = Math.ceil(Buffer.byteLength(serializedContext, 'utf8') / 2);
    }
    catch { return fail(res, 400, 'Некорректный контекст запроса.'); }
    if (inputReservedTokens > 2_000_000) return fail(res, 413, 'Контекст запроса слишком большой для Nimbus. Сократите историю или вложения и повторите запрос.');
    const reservationId = randomUUID();
    let reservation;
    try {
      reservation = await reserveForUser(req, { reservationId, userId: req.user.id, model: model.id, inputReservedTokens, outputReservedTokens: maxTokens, rate: model });
    } catch (error) { return fail(res, 503, error.message || 'Не удалось проверить баланс Nimbus.'); }
    if (!reservation.allowed) return fail(res, 402, `Недостаточно средств. Нужно зарезервировать до ${formatRubles(reservation.requiredKopecks)} ₽; доступно ${formatRubles(reservation.balanceKopecks)} ₽.`);

    const payload = { ...body, max_tokens: maxTokens };
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10 * 60_000)]);
    res.once('close', () => { if (!res.writableEnded) controller.abort(); });
    let upstream;
    try {
      upstream = await fetch(`${apinetOrigin}/v1/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apinetKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal
      });
    } catch {
      // A connection can drop after APINET accepted the request. Keep the reservation
      // in the unknown state so a retry cannot silently duplicate a provider charge.
      await identity.retainReservation(reservationId).catch(() => {});
      return fail(res, 502, 'Связь с модельным шлюзом прервалась. Статус списания пока неизвестен; проверьте баланс перед повтором.', {
        code: 'MODEL_GATEWAY_OUTCOME_UNKNOWN', retryable: false, billingStatus: 'unknown'
      });
    }
    if (!upstream.ok) {
      const upstreamStatus = upstream.status;
      const upstreamRequestId = upstream.headers.get('x-request-id') || upstream.headers.get('request-id') || '';
      console.warn('APINET rejected model request', {
        model: model.id,
        status: upstreamStatus,
        requestId: upstreamRequestId.replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 120) || null
      });
      let billingStatus = 'unknown';
      try { await identity.releaseModelRequest(reservationId); billingStatus = 'released'; } catch { /* Keep retries disabled if the reservation state could not be confirmed. */ }
      await upstream.body?.cancel().catch(() => {});
      // Retry only an explicit rate-limit rejection. A provider 5xx may happen
      // after the provider accepted the request, so it is ambiguous even when
      // Nimbus can return its own wallet reservation.
      const safeToRetry = billingStatus === 'released' && upstreamStatus === 429;
      return fail(res, 502, billingStatus === 'released'
        ? `Модельный провайдер ответил кодом ${upstreamStatus}. Резерв баланса Nimbus возвращён.${safeToRetry ? ' Запрос можно безопасно повторить.' : ' Автоматический безопасный повтор недоступен.'}`
        : `Модельный провайдер ответил кодом ${upstreamStatus}, но статус резерва не подтверждён. Проверьте баланс перед повтором.`, {
        code: 'MODEL_GATEWAY_REJECTED', retryable: safeToRetry, billingStatus,
        upstreamStatus, requestId: upstreamRequestId.replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 120) || null
      });
    }
    if (!upstream.body) {
      await identity.retainReservation(reservationId).catch(() => {});
      return fail(res, 502, 'Модельный шлюз не вернул поток ответа. Статус списания неизвестен; проверьте баланс.', {
        code: 'MODEL_GATEWAY_OUTCOME_UNKNOWN', retryable: false, billingStatus: 'unknown'
      });
    }
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    let inputTokens = null;
    let outputTokens = null;
    let cacheCreationTokens = null;
    let cacheReadTokens = null;
    let cacheCreation5mTokens = null;
    let cacheCreation1hTokens = null;
    let sseBuffer = '';
    const decoder = new TextDecoder();
    const readSseLine = line => {
      if (!line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') return;
      try {
        const event = JSON.parse(data);
        const usage = event.usage || event.message?.usage || event.delta?.usage;
        if (Number.isSafeInteger(usage?.input_tokens)) inputTokens = usage.input_tokens;
        if (Number.isSafeInteger(usage?.output_tokens)) outputTokens = usage.output_tokens;
        if (Number.isSafeInteger(usage?.cache_creation_input_tokens)) cacheCreationTokens = usage.cache_creation_input_tokens;
        if (Number.isSafeInteger(usage?.cache_read_input_tokens)) cacheReadTokens = usage.cache_read_input_tokens;
        if (Number.isSafeInteger(usage?.cache_creation?.ephemeral_5m_input_tokens)) cacheCreation5mTokens = usage.cache_creation.ephemeral_5m_input_tokens;
        if (Number.isSafeInteger(usage?.cache_creation?.ephemeral_1h_input_tokens)) cacheCreation1hTokens = usage.cache_creation.ephemeral_1h_input_tokens;
      } catch { /* Ignore non-JSON SSE data while forwarding the original response. */ }
    };
    try {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (res.destroyed) { controller.abort(); break; }
        const text = decoder.decode(value, { stream: true });
        sseBuffer += text;
        let newline;
        while ((newline = sseBuffer.indexOf('\n')) >= 0) {
          readSseLine(sseBuffer.slice(0, newline).replace(/\r$/, ''));
          sseBuffer = sseBuffer.slice(newline + 1);
        }
        if (!res.write(value)) await new Promise(resolve => res.once('drain', resolve));
      }
      sseBuffer += decoder.decode();
      if (sseBuffer) readSseLine(sseBuffer.replace(/\r$/, ''));
      reader.releaseLock();
      if (!res.destroyed) res.end();
      if (inputTokens !== null && outputTokens !== null) await identity.settleModelRequest({ reservationId, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, cacheCreation5mTokens, cacheCreation1hTokens, rate: model }).catch(() => {});
      else await identity.retainReservation(reservationId).catch(() => {});
    } catch (error) {
      await identity.retainReservation(reservationId).catch(() => {});
      if (res.headersSent) res.destroy(error);
      else fail(res, 502, 'Не удалось получить ответ модели. Резерв баланса сохранён до сверки.');
    }
  });

  app.use((error, _req, res, _next) => {
    const status = error?.type === 'entity.too.large' ? 413 : 400;
    fail(res, status, status === 413 ? 'Запрос слишком большой.' : 'Некорректный запрос.');
  });
  return app;
}
