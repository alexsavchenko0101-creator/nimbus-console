/**
 * Nimbus Email Service
 * Handles transactional emails via Resend API.
 */

const EMAIL_FROM = process.env.NIMBUS_EMAIL_FROM || 'Nimbus <noreply@nimbus.dev>';
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const APP_URL = process.env.NIMBUS_APP_URL || 'https://195.208.119.207';

function escapeHtml(text) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
  return String(text).replace(/[&<>"']/g, m => map[m]);
}

function baseEmailTemplate({ title, preheader, body }) {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(title)}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1a1a1a; background: #f5f5f5; }
    .container { max-width: 600px; margin: 40px auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 32px 24px; text-align: center; }
    .header h1 { color: #ffffff; font-size: 28px; font-weight: 600; margin: 0; }
    .content { padding: 32px 24px; }
    .content h2 { font-size: 20px; font-weight: 600; margin: 0 0 16px 0; color: #1a1a1a; }
    .content p { margin: 0 0 16px 0; color: #4a4a4a; }
    .button { display: inline-block; padding: 14px 28px; background: #667eea; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 500; margin: 8px 0; }
    .button:hover { background: #5568d3; }
    .code { display: inline-block; padding: 12px 20px; background: #f0f0f0; border: 1px solid #e0e0e0; border-radius: 6px; font-family: 'Courier New', monospace; font-size: 18px; letter-spacing: 2px; font-weight: 600; color: #1a1a1a; margin: 8px 0; }
    .footer { padding: 24px; text-align: center; color: #888; font-size: 13px; border-top: 1px solid #e0e0e0; }
    .footer a { color: #667eea; text-decoration: none; }
    @media (prefers-color-scheme: dark) {
      body { background: #1a1a1a; color: #e0e0e0; }
      .container { background: #2a2a2a; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
      .content h2 { color: #e0e0e0; }
      .content p { color: #b0b0b0; }
      .code { background: #3a3a3a; border-color: #4a4a4a; color: #e0e0e0; }
      .footer { border-top-color: #3a3a3a; color: #888; }
    }
  </style>
  <!--[if mso]>
  <style>
    .button { padding: 14px 28px !important; }
  </style>
  <![endif]-->
</head>
<body>
  <!--[if mso]><div style="font-family: Arial, sans-serif;"><![endif]-->
  <div style="display: none; max-height: 0; overflow: hidden;">${escapeHtml(preheader)}</div>
  <div class="container">
    <div class="header">
      <h1>Nimbus</h1>
    </div>
    <div class="content">
      ${body}
    </div>
    <div class="footer">
      <p>Это автоматическое письмо из Nimbus Console.<br>
      Если у вас есть вопросы, свяжитесь с нами: <a href="mailto:support@nimbus.dev">support@nimbus.dev</a></p>
    </div>
  </div>
  <!--[if mso]></div><![endif]-->
</body>
</html>`;
}

async function sendEmail({ to, subject, html }) {
  if (!RESEND_API_KEY) {
    console.warn(`Email service not configured. Would send to ${to}: ${subject}`);
    return { success: false, reason: 'not_configured' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [to],
        subject,
        html
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error(`Failed to send email via Resend: ${response.status} ${error}`);
      return { success: false, reason: 'api_error', status: response.status };
    }

    const result = await response.json();
    return { success: true, id: result.id };
  } catch (error) {
    console.error('Error sending email:', error);
    return { success: false, reason: 'network_error', error: error.message };
  }
}

export function createNimbusEmailService() {
  return Object.freeze({
    async sendVerificationEmail({ email, token, userName }) {
      const verificationUrl = `${APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
      
      const html = baseEmailTemplate({
        title: 'Подтвердите ваш email',
        preheader: 'Завершите регистрацию в Nimbus Console',
        body: `
          <h2>Добро пожаловать в Nimbus${userName ? `, ${escapeHtml(userName)}` : ''}!</h2>
          <p>Спасибо за регистрацию. Чтобы завершить создание аккаунта, подтвердите ваш email-адрес.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${escapeHtml(verificationUrl)}" class="button">Подтвердить email</a>
          </p>
          <p style="font-size: 14px; color: #888;">Если кнопка не работает, скопируйте эту ссылку в браузер:<br>
          <a href="${escapeHtml(verificationUrl)}" style="color: #667eea; word-break: break-all;">${escapeHtml(verificationUrl)}</a></p>
          <p style="font-size: 14px; color: #888; margin-top: 24px;">Ссылка действительна 24 часа. Если вы не регистрировались в Nimbus, проигнорируйте это письмо.</p>
        `
      });

      return sendEmail({
        to: email,
        subject: 'Подтвердите ваш email в Nimbus Console',
        html
      });
    },

    async sendPasswordResetEmail({ email, token, userName }) {
      const resetUrl = `${APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
      
      const html = baseEmailTemplate({
        title: 'Восстановление пароля',
        preheader: 'Запрос на сброс пароля в Nimbus Console',
        body: `
          <h2>Восстановление пароля</h2>
          <p>${userName ? `Привет, ${escapeHtml(userName)}!` : 'Здравствуйте!'} Мы получили запрос на сброс пароля для вашего аккаунта Nimbus.</p>
          <p style="text-align: center; margin: 24px 0;">
            <a href="${escapeHtml(resetUrl)}" class="button">Сбросить пароль</a>
          </p>
          <p style="font-size: 14px; color: #888;">Если кнопка не работает, скопируйте эту ссылку в браузер:<br>
          <a href="${escapeHtml(resetUrl)}" style="color: #667eea; word-break: break-all;">${escapeHtml(resetUrl)}</a></p>
          <p style="font-size: 14px; color: #888; margin-top: 24px;">Ссылка действительна 1 час. Если вы не запрашивали сброс пароля, проигнорируйте это письмо — ваш пароль останется без изменений.</p>
        `
      });

      return sendEmail({
        to: email,
        subject: 'Восстановление пароля в Nimbus Console',
        html
      });
    },

    async sendWelcomeEmail({ email, userName }) {
      const html = baseEmailTemplate({
        title: 'Добро пожаловать в Nimbus',
        preheader: 'Начните работу с AI-ассистентом для разработки',
        body: `
          <h2>Добро пожаловать в Nimbus Console${userName ? `, ${escapeHtml(userName)}` : ''}!</h2>
          <p>Ваш аккаунт успешно создан. Nimbus — это AI-ассистент для разработчиков, который помогает писать код, анализировать проекты и автоматизировать задачи.</p>
          
          <h2 style="margin-top: 32px; font-size: 18px;">Что дальше?</h2>
          <ul style="margin: 16px 0; padding-left: 20px; color: #4a4a4a;">
            <li style="margin-bottom: 8px;">Скачайте Nimbus Console для вашей платформы</li>
            <li style="margin-bottom: 8px;">Подключите ваш первый проект</li>
            <li style="margin-bottom: 8px;">Пополните баланс для использования AI-моделей</li>
            <li style="margin-bottom: 8px;">Начните работу с кодом</li>
          </ul>

          <p style="text-align: center; margin: 24px 0;">
            <a href="${APP_URL}/downloads" class="button">Скачать Nimbus Console</a>
          </p>

          <p style="font-size: 14px; color: #888; margin-top: 24px;">Нужна помощь? Загляните в <a href="${APP_URL}/docs" style="color: #667eea;">документацию</a> или напишите нам на <a href="mailto:support@nimbus.dev" style="color: #667eea;">support@nimbus.dev</a></p>
        `
      });

      return sendEmail({
        to: email,
        subject: 'Добро пожаловать в Nimbus Console',
        html
      });
    },

    // For testing: check if service is configured
    isConfigured() {
      return Boolean(RESEND_API_KEY);
    }
  });
}
