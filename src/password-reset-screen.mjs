import React, { useState } from 'react';
import { getPasswordResetToken, requestPasswordReset, resetPassword } from './password-reset.mjs';

export default function PasswordResetScreen({ Logo, apiBase = 'https://195.208.119.207', locationHref }) {
  const [token] = useState(() => getPasswordResetToken(locationHref ?? window.location.href));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async event => {
    event.preventDefault();
    setMessage('');
    if (token && password !== confirmation) {
      setStatus('error');
      setMessage('Пароли не совпадают.');
      return;
    }
    setBusy(true);
    try {
      const result = token ? await resetPassword(token, password, { apiBase }) : await requestPasswordReset(email, { apiBase });
      setStatus('success');
      setMessage(result.message || (token ? 'Пароль изменён. Войдите с новым паролем.' : 'Если аккаунт с таким email существует, на него будет отправлено письмо с инструкциями.'));
      if (token) window.history.replaceState({}, '', '/reset-password');
    } catch (error) {
      setStatus('error');
      setMessage(error.message || 'Не удалось выполнить запрос. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return React.createElement('main', { className: 'account-gate' },
    React.createElement('section', { className: 'account-login-card password-reset-card' },
      React.createElement('div', { className: 'brand account-gate-brand' }, Logo ? React.createElement(Logo) : null,
        React.createElement('span', { className: 'brand-name' }, 'nimbus', React.createElement('span', null, ' / console'))),
      React.createElement('div', { className: 'eyebrow' }, 'АККАУНТ NIMBUS'),
      React.createElement('h1', null, token ? 'Создать новый пароль' : 'Восстановление пароля'),
      React.createElement('p', null, token ? 'Введите новый пароль для аккаунта. Ссылка действительна один час.' : 'Укажите email аккаунта. Если он зарегистрирован, мы отправим ссылку для смены пароля.'),
      React.createElement('form', { onSubmit: submit },
        token ? React.createElement(React.Fragment, null,
          React.createElement('label', { className: 'field' }, React.createElement('span', null, 'Новый пароль', React.createElement('i', null, 'минимум 12 символов')),
            React.createElement('input', { type: 'password', autoComplete: 'new-password', minLength: 12, required: true, value: password, onChange: event => setPassword(event.target.value) })),
          React.createElement('label', { className: 'field' }, React.createElement('span', null, 'Повторите пароль'),
            React.createElement('input', { type: 'password', autoComplete: 'new-password', minLength: 12, required: true, value: confirmation, onChange: event => setConfirmation(event.target.value) }))
        ) : React.createElement('label', { className: 'field' }, React.createElement('span', null, 'Email'),
          React.createElement('input', { type: 'email', autoComplete: 'email', required: true, value: email, onChange: event => setEmail(event.target.value), placeholder: 'your@email.com' })),
        message ? React.createElement('div', { className: status === 'error' ? 'form-error' : 'form-success', role: status === 'error' ? 'alert' : 'status' }, message) : null,
        React.createElement('button', { className: 'button button-primary account-submit', type: 'submit', disabled: busy }, busy ? 'Обрабатываем…' : token ? 'Изменить пароль' : 'Отправить ссылку')),
      React.createElement('a', { className: 'password-reset-back', href: '/' }, 'Вернуться ко входу')));
}
