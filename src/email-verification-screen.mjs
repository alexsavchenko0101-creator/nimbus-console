import React, { useEffect, useState } from 'react';
import { getEmailVerificationToken, verifyEmailTokenOnce } from './email-verification.mjs';

export default function EmailVerificationScreen({ Logo, apiBase = 'https://195.208.119.207', locationHref }) {
  const [status, setStatus] = useState('pending');
  const [message, setMessage] = useState('Проверяем ссылку подтверждения…');
  const href = locationHref ?? window.location.href;
  const token = getEmailVerificationToken(href);

  useEffect(() => {
    let active = true;
    if (!token) {
      setStatus('error');
      setMessage('Ссылка не содержит токен подтверждения. Откройте ссылку из письма Nimbus целиком.');
      return () => { active = false; };
    }

    verifyEmailTokenOnce(token, { apiBase })
      .then(result => {
        if (!active) return;
        setStatus('success');
        setMessage(result.message || 'Email успешно подтверждён. Теперь можно войти в Nimbus.');
        window.history.replaceState({}, '', '/verify-email');
      })
      .catch(error => {
        if (!active) return;
        setStatus('error');
        setMessage(error.message || 'Не удалось подтвердить email. Запросите новую ссылку.');
      });

    return () => { active = false; };
  }, [token, apiBase]);

  return React.createElement('main', { className: 'account-gate' },
    React.createElement('section', { className: 'account-login-card email-verification-card', 'aria-live': 'polite' },
      React.createElement('div', { className: 'brand account-gate-brand' },
        Logo ? React.createElement(Logo) : null,
        React.createElement('span', { className: 'brand-name' }, 'nimbus', React.createElement('span', null, ' / console'))
      ),
      React.createElement('div', { className: 'eyebrow' }, 'ПОДТВЕРЖДЕНИЕ EMAIL'),
      React.createElement('h1', null, status === 'success' ? 'Email подтверждён' : status === 'error' ? 'Не удалось подтвердить email' : 'Подтверждаем адрес'),
      React.createElement('p', null, message),
      status === 'pending' ? React.createElement('span', { className: 'spinner', role: 'status', 'aria-label': 'Подтверждаем email' }) :
        React.createElement('a', { className: 'button button-primary account-submit email-verification-action', href: '/' }, 'Перейти ко входу')
    )
  );
}
