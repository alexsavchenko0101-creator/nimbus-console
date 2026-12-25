import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import ProjectTracker from './ProjectTracker.jsx';
import FileTree from './FileTree.jsx';
import ProgressTrackerModal from './ProgressTrackerModal.jsx';
import ProjectMemoryModal from './ProjectMemoryModal.jsx';
import ImageEditor from './ImageEditor.jsx';
import AgentRunsPanel from './AgentRunsPanel.jsx';
import Settings, { loadSettings, applyThemeSettings } from './Settings.jsx';
import { mergeActivity } from '../services/chat-activity.mjs';
import EmailVerificationScreen from './email-verification-screen.mjs';
import { isEmailVerificationPath } from './email-verification.mjs';
import PasswordResetScreen from './password-reset-screen.mjs';
import { isPasswordResetPath } from './password-reset.mjs';
import { buildTransactionsCsv, buildTransactionsPdfHtml, fetchAllTransactions } from './wallet-transactions.mjs';
import { mountAccountTransactionNotifications } from './account-transaction-notifications.mjs';
import OnboardingTour from './onboarding-tour.jsx';
import { getRecoverySuggestion, sendAnonymizedErrorReport } from './error-guidance.mjs';
import ChatActivity from './ChatActivity.jsx';
import packageMetadata from '../package.json';
import './design-system.css';
import './nimbus-pro.css';
import './chat-pro.css';
import './project-files.css';
import './auth.css';
import './model-pricing.css';
import './project-tracker.css';
import './progress-tracker-modal.css';
import './project-memory.css';
import './image-editor.css';

const CURRENT_VERSION = packageMetadata.version;

function compareVersions(left, right) {
  const parse = value => String(value || '').replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10));
  const a = parse(left);
  const b = parse(right);
  if (!a.length || !b.length || [...a, ...b].some(part => !Number.isFinite(part))) return 0;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

const api = async (path, options = {}) => {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let suggestion = getRecoverySuggestion({ status: response.status, message });
    try {
      const data = await response.json();
      message = data.error || message;
      suggestion = data.suggestion || getRecoverySuggestion({ code: data.code, status: response.status, message });
    } catch { /* Keep generic message. */ }
    try {
      await sendAnonymizedErrorReport({
        code: 'API_ERROR',
        status: response.status,
        method: options.method || 'GET',
        version: CURRENT_VERSION
      }, CURRENT_VERSION, (url, body) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }));
    } catch { /* Error reporting must not hide the original failure. */ }
    throw new Error(suggestion ? `${message} ${suggestion}` : message);
  }
  if (response.status === 204) return null;
  return response.json();
};

const transactionLabels = {
  invite_credit: 'Стартовое начисление',
  admin_credit: 'Начисление от владельца',
  payment_topup: 'Пополнение баланса',
  model_reserve: 'Резерв на запрос модели',
  model_refund: 'Возврат остатка резерва',
  model_adjustment: 'Корректировка стоимости'
};
const transactionDate = value => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const transactionAmount = value => `${value > 0 ? '+' : '−'}${formatRoubles(Math.abs(value))}`;
function exportTransactionsCsv(transactions) {
  const blob = new Blob([buildTransactionsCsv(transactions, transactionLabels)], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'nimbus-transactions.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}
function exportTransactionsPdf(transactions, printWindow = window.open('', '_blank')) {
  if (!printWindow) throw new Error('Разрешите всплывающее окно для сохранения PDF.');
  printWindow.document.write(buildTransactionsPdfHtml(transactions, transactionLabels, transactionAmount));
  printWindow.document.close();
}

async function encodeChatImage(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error(`${file.name}: поддерживаются PNG, JPEG и WebP.`);
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: исходный файл больше 20 МБ.`);
  const sourceUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsDataURL(file); });
  {
    const image = new Image(); image.src = sourceUrl;
    try { await image.decode(); } catch { if (file.size <= 1_300_000) return {name:file.name,dataUrl:sourceUrl}; throw new Error(`${file.name}: файл PNG/JPEG/WebP не удалось декодировать. Попробуйте открыть и пересохранить его в «Просмотре».`); }
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!blob) throw new Error('Не удалось подготовить изображение.');
    const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsDataURL(blob); });
    return { name: file.name, dataUrl };
  }
}

const Icon = ({ name, size = 18, ...props }) => {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round', ...props };
  const paths = {
    plus: <><path d="M12 5v14M5 12h14" /></>,
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></>,
    server: <><rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/></>,
    terminal: <><path d="m4 17 5-5-5-5M12 19h8"/></>,
    message: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/></>,
    send: <><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></>,
    stop: <><rect x="5" y="5" width="14" height="14" rx="3"/></>,
    chevrondown: <path d="m6 9 6 6 6-6"/>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    close: <><path d="m18 6-12 12M6 6l12 12"/></>,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15z"/></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-.8 14H5L4 6m5 4v6m6-6v6"/></>,
    route: <><circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h3a4 4 0 0 0 4-4v-4a4 4 0 0 1 4-4"/></>,
    folder: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/></>,
    folderOpen: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 10h18l-2 9H5l-2-9Z"/><path d="M3 10V7"/></>,
    target: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z"/><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></>,
    check: <><path d="M20 6 9 17l-5-5"/></>,
    alert: <><circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/></>,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></>,
    refresh: <><path d="M20 7v5h-5"/><path d="M4.9 9A8 8 0 0 1 18.2 6L20 7M4 17v-5h5"/><path d="M19.1 15A8 8 0 0 1 5.8 18L4 17"/></>,
    eye: <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>,
    eyeoff: <><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24m-5.66 2.42A10.07 10.07 0 0 1 2 12s3-7 10-7a9.76 9.76 0 0 1 5.54 1.72M15 9a3 3 0 0 1 2.46 4.68M2 2l20 20"/></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></>,
    sliders: <><path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3"/><path d="M2 14h4m4-6h4m4 8h4"/></>
  };
  return <svg {...shared} aria-hidden="true">{paths[name]}</svg>;
};

function NimbusLogo({ className = 'brand-mark' }) {
  return <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <path d="M13 48V23.5c0-6 7.5-8.6 11.2-4.7l21.3 22.4c4.1 4.3 11.5 1.4 11.5-4.5V15" stroke="currentColor" strokeWidth="7.2" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M17.2 24.1c0-2.1 2.6-3 4-1.5l21.9 23c2.1 2.2 5.6 2.6 8.2 1" stroke="white" strokeOpacity=".5" strokeWidth="1.15" strokeLinecap="round"/>
    <path d="M49 9.5c.6 3.1 2 4.5 5.1 5.1-3.1.6-4.5 2-5.1 5.1-.6-3.1-2-4.5-5.1-5.1 3.1-.6 4.5-2 5.1-5.1Z" fill="currentColor"/>
  </svg>;
}

function WindowControls() {
  if (!window.nimbusDesktop) return null;

  return <div className="window-controls">
    <button className="window-control-button window-control-close" onClick={() => window.nimbusDesktop.windowClose()} aria-label="Закрыть" title="Закрыть">
      <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 0L10 10M10 0L0 10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
    </button>
    <button className="window-control-button window-control-minimize" onClick={() => window.nimbusDesktop.windowMinimize()} aria-label="Свернуть" title="Свернуть">
      <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5H10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
    </button>
    <button className="window-control-button window-control-maximize" onClick={() => window.nimbusDesktop.windowMaximize()} aria-label="Развернуть" title="Развернуть">
      <svg width="10" height="10" viewBox="0 0 10 10"><rect x="0.5" y="0.5" width="9" height="9" stroke="currentColor" strokeWidth="1.2" fill="none"/></svg>
    </button>
  </div>;
}

function initials(name) { return name.split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join(''); }
function modelBrand(model) {
  const source = String(model.id || '').toLowerCase();
  const brands = [
    [/anthropic|claude/, 'Anthropic'], [/openai|(^|\W)(gpt|o[134])[-\s_.]/, 'OpenAI'], [/google|gemini|palm/, 'Google'],
    [/deepseek/, 'DeepSeek'], [/qwen|alibaba|tongyi/, 'Alibaba · Qwen'], [/meta|llama/, 'Meta · Llama'],
    [/mistral|mixtral|codestral|devstral/, 'Mistral'], [/xai|grok/, 'xAI · Grok'], [/moonshot|kimi/, 'Moonshot · Kimi'],
    [/bytedance|doubao/, 'ByteDance · Doubao'], [/cohere|command-r/, 'Cohere']
  ];
  const inferred = brands.find(([pattern]) => pattern.test(source))?.[1];
  if (inferred) return inferred;
  const provider = String(model.provider || model.owned_by || '').toLowerCase();
  if (provider && !['openai', 'unknown'].includes(provider)) return model.provider || model.owned_by;
  return 'Другие модели';
}
function modelSpecifications(model) {
  const specs = [];
  const context = model.context_window || model.context_length;
  if (Number.isSafeInteger(context) && context > 0) specs.push(`Контекст ${context >= 1000 ? `${Math.round(context / 1000)}K` : context}`);
  if (Number.isSafeInteger(model.max_input_tokens) && model.max_input_tokens > 0) specs.push(`Ввод до ${model.max_input_tokens.toLocaleString('ru-RU')}`);
  if (Number.isSafeInteger(model.max_output_tokens) && model.max_output_tokens > 0) specs.push(`Ответ до ${model.max_output_tokens.toLocaleString('ru-RU')}`);
  const input = Array.isArray(model.input_modalities) ? model.input_modalities : [];
  const output = Array.isArray(model.output_modalities) ? model.output_modalities : [];
  const endpoints = Array.isArray(model.supported_endpoint_types) ? model.supported_endpoint_types : [];
  if (input.length) specs.push(`Ввод: ${input.join(', ')}`);
  if (output.length) specs.push(`Вывод: ${output.join(', ')}`);
  if (endpoints.length) specs.push(`API: ${endpoints.join(', ')}`);
  if (Array.isArray(model.capabilities)) specs.push(...model.capabilities.slice(0, 3));
  return specs;
}
const needsProxyPassword = profile => Boolean(profile && profile.route !== 'direct' && profile.proxyUsername);
function encodeTextBase64(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function ServerModal({ profile, onClose, onSave, onDelete }) {
  const [form, setForm] = useState(profile || { name: '', host: '', username: '', port: 22, identityFile: '', remoteDirectory: '~', route: 'direct', proxyHost: '', proxyPort: 1080, proxyUsername: '', claudeProxy: '', claudeProxyUsername: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const submit = async event => {
    event.preventDefault(); setSaving(true); setError('');
    try { await onSave(form); onClose(); } catch (err) { setError(err.message); } finally { setSaving(false); }
  };
  return <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <header className="modal-head"><div><span className="eyebrow">ПРОФИЛЬ СЕРВЕРА</span><h2 id="modal-title">{profile ? 'Изменить сервер' : 'Добавить сервер'}</h2></div><button className="icon-button" onClick={onClose} aria-label="Закрыть"><Icon name="close" /></button></header>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="field field-full"><span>Название</span><input autoFocus required maxLength="48" placeholder="Например, Франкфурт · GPU" value={form.name} onChange={e => update('name', e.target.value)} /></label>
          <label className="field"><span>Адрес или IP</span><input required placeholder="203.0.113.42" value={form.host} onChange={e => update('host', e.target.value)} /></label>
          <label className="field"><span>Порт SSH</span><input required type="number" min="1" max="65535" value={form.port} onChange={e => update('port', e.target.value)} /></label>
          <label className="field"><span>Пользователь SSH</span><input required placeholder="ubuntu" autoCapitalize="none" value={form.username} onChange={e => update('username', e.target.value)} /></label>
          <label className="field"><span>Файл ключа <i>необязательно</i></span><input placeholder="~/.ssh/id_ed25519" autoCapitalize="none" value={form.identityFile} onChange={e => update('identityFile', e.target.value)} /></label>
          <label className="field field-full"><span>Стартовая папка <i>путь на сервере</i></span><input autoCapitalize="none" placeholder="~/projects/my-app" value={form.remoteDirectory || '~'} onChange={e => update('remoteDirectory', e.target.value)} /></label>
        </div>
        <div className="form-section"><div className="section-title"><span>Маршрут до сервера</span><span className="section-hint">Прокси нужен, если прямой SSH недоступен</span></div>
          <label className="field route-select-field"><span>Способ подключения</span><select value={form.route || 'direct'} onChange={event => update('route', event.target.value)}><option value="direct">Прямое SSH</option><option value="http">HTTP CONNECT прокси</option><option value="https">HTTPS CONNECT · шифрованный</option><option value="socks5">SOCKS5 прокси</option></select></label>
          {form.route && form.route !== 'direct' && <div className="form-grid proxy-route-fields">
            <label className="field"><span>Адрес прокси</span><input required autoCapitalize="none" placeholder="proxy.example.com" value={form.proxyHost || ''} onChange={event => update('proxyHost', event.target.value)}/></label>
            <label className="field"><span>Порт прокси</span><input required type="number" min="1" max="65535" value={form.proxyPort || 1080} onChange={event => update('proxyPort', event.target.value)}/></label>
            <label className="field field-full"><span>Логин прокси <i>если требуется авторизация</i></span><input autoCapitalize="none" autoComplete="off" placeholder="Необязательно" value={form.proxyUsername || ''} onChange={event => update('proxyUsername', event.target.value)}/></label>
            {form.proxyUsername && form.route !== 'https' && <p className="field-note field-full proxy-auth-warning">HTTP CONNECT и SOCKS5 не шифруют авторизацию до прокси. Если провайдер поддерживает HTTPS CONNECT, выберите его для защиты логина и пароля.</p>}
          </div>}
          <p className="field-note">Этот маршрут соединяет Mac с SSH-сервером. Исходящий маршрут Claude задаётся отдельно ниже.</p>
        </div>
        <div className="form-section">
          <div className="section-title"><span>Исходящий прокси Claude</span><span className="section-hint">Для Claude Code и окна входа</span></div>
          <label className="field field-full"><span>Адрес прокси</span><input autoCapitalize="none" autoComplete="off" placeholder="http://proxy.example.com:7425" value={form.claudeProxy || ''} onChange={event => update('claudeProxy', event.target.value)}/></label>
          <label className="field field-full"><span>Логин прокси <i>если требуется авторизация</i></span><input autoCapitalize="none" autoComplete="off" placeholder="Необязательно" value={form.claudeProxyUsername || ''} onChange={event => update('claudeProxyUsername', event.target.value)}/></label>
          <p className="field-note">Пароль запрашивается при подключении и не сохраняется. Nimbus направит Claude Code и окно входа через один прокси. Адрес без логина и пароля, например <code>http://host:port</code>.</p>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <footer className="modal-foot"><span><Icon name="lock" size={15}/> Сохраняется на этом компьютере</span><div>{profile && <button type="button" className="button button-danger server-delete-button" onClick={() => onDelete(profile)}><Icon name="trash" size={13}/>Удалить</button>}<button type="button" className="button button-quiet" onClick={onClose}>Отмена</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Сохраняем…' : 'Сохранить'}</button></div></footer>
      </form>
    </section>
  </div>;
}

function ProjectModal({ project, profiles, defaultServerId, onClose, onSave }) {
  const [form, setForm] = useState(project || { mode: 'local', name: '', serverId: defaultServerId || profiles[0]?.id || '', path: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const chooseFolder = async () => {
    try {
      const path = await window.nimbusDesktop?.selectProjectDirectory?.();
      if (path) {
        setForm(current => ({ ...current, path, name: current.name.trim() ? current.name : path.split(/[\\/]/).filter(Boolean).at(-1) || current.name }));
        setError('');
      }
    } catch (err) { setError(err.message); }
  };
  const createFolder = async () => {
    if (!form.name.trim()) { setError('Сначала укажите название проекта.'); return; }
    try {
      const path = await window.nimbusDesktop?.createProjectDirectory?.(form.name.trim());
      if (path) { update('path', path); setError(''); }
    } catch (err) { setError(err.message); }
  };
  const submit = async event => {
    event.preventDefault(); setSaving(true); setError('');
    try { await onSave(form); onClose(); } catch (err) { setError(err.message); } finally { setSaving(false); }
  };
  return <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-modal-title">
      <header className="modal-head"><div><span className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</span><h2 id="project-modal-title">{project ? 'Изменить проект' : 'Новый проект'}</h2></div><button className="icon-button" onClick={onClose} aria-label="Закрыть"><Icon name="close"/></button></header>
      <form onSubmit={submit}>
        <label className="field"><span>Название проекта</span><input autoFocus required maxLength="80" placeholder="Например, Nimbus Console" value={form.name} onChange={event => update('name', event.target.value)}/></label>
        <label className="field project-field"><span>Где находится проект</span><select value={form.mode || 'remote'} onChange={event => update('mode', event.target.value)}><option value="local">На этом Mac</option><option value="remote" disabled={!profiles.length}>На сервере</option></select></label>
        {form.mode === 'local' ? <label className="field project-field"><span>Папка проекта на Mac</span><div className="project-folder-picker"><input autoCapitalize="none" required placeholder="Откройте папку или создайте новую" value={form.path} onChange={event => update('path', event.target.value)}/><button className="button button-quiet" type="button" onClick={chooseFolder}><Icon name="folderOpen" size={13}/>Открыть…</button><button className="button button-quiet" type="button" onClick={createFolder} disabled={!form.name.trim()}><Icon name="plus" size={13}/>Создать…</button></div></label> : <>
          <label className="field project-field"><span>Сервер</span><select required value={form.serverId} onChange={event => update('serverId', event.target.value)}>{profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name} · {profile.host}</option>)}</select></label>
          <label className="field project-field"><span>Папка проекта на сервере</span><input autoCapitalize="none" required placeholder="~/projects/my-app" value={form.path || '~'} onChange={event => update('path', event.target.value)}/></label>
        </>}
        <p className="field-note">{form.mode === 'local' ? 'Откройте существующую папку или создайте новую внутри выбранной области.' : <>Путь должен быть абсолютным или начинаться с <code>~/</code>.</>}</p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <footer className="modal-foot"><span><Icon name="lock" size={15}/> Хранится локально</span><div><button type="button" className="button button-quiet" onClick={onClose}>Отмена</button><button type="submit" className="button button-primary" disabled={saving || !form.path.trim() || (form.mode !== 'local' && profiles.length === 0)}>{saving ? 'Сохраняем…' : project ? 'Сохранить проект' : 'Добавить проект'}</button></div></footer>
      </form>
    </section>
  </div>;
}

function NimbusLogin({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const apiBase = 'https://195.208.119.207';
  const [email, setEmail] = useState(() => localStorage.getItem('nimbus-remember-email') || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem('nimbus-remember-email')));
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState(null);

  const validateEmail = value => {
    if (!value) return null;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(value);
  };

  const calculatePasswordStrength = pwd => {
    if (!pwd || pwd.length < 12) return null;
    let strength = 0;
    if (pwd.length >= 16) strength++;
    if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) strength++;
    if (/\d/.test(pwd)) strength++;
    if (/[^a-zA-Z0-9]/.test(pwd)) strength++;
    return strength <= 1 ? 'weak' : strength <= 3 ? 'medium' : 'strong';
  };

  const handleEmailChange = event => {
    const value = event.target.value;
    setEmail(value);
    setFieldErrors(prev => ({ ...prev, email: value && !validateEmail(value) }));
  };

  const handlePasswordChange = event => {
    const value = event.target.value;
    setPassword(value);
    if (mode === 'register') {
      setPasswordStrength(calculatePasswordStrength(value));
      setFieldErrors(prev => ({ ...prev, password: value.length > 0 && value.length < 12 }));
    }
  };

  const submit = async event => {
    event.preventDefault();
    setError('');
    setFieldErrors({});

    // Validation
    if (!validateEmail(email)) {
      setFieldErrors({ email: true });
      setError('Введите корректный email.');
      return;
    }

    if (password.length < 12) {
      setFieldErrors({ password: true });
      setError('Пароль должен содержать минимум 12 символов.');
      return;
    }

    setBusy(true);
    try {
      const action = mode === 'register' ? window.nimbusDesktop?.register : window.nimbusDesktop?.login;
      if (!action) throw new Error('Вход доступен в приложении Nimbus для macOS.');

      const user = await action({ apiBase, email, password, mode });

      // Always use hardcoded API base
      localStorage.setItem('nimbus-api-origin', apiBase);
      if (rememberMe) {
        localStorage.setItem('nimbus-remember-email', email);
      } else {
        localStorage.removeItem('nimbus-remember-email');
      }

      setPassword('');
      onAuthenticated(user);
    } catch (err) {
      const message = typeof err?.message === 'string'
        ? err.message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '').trim()
        : '';
      setError(message || 'Не удалось войти.');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'register' : 'login');
    setError('');
    setFieldErrors({});
    setPasswordStrength(null);
  };

  return <main className="account-gate"><div className="account-login-card">
    <div className="brand account-gate-brand">
      <NimbusLogo />
      <span className="brand-name">nimbus<span> / console</span></span>
    </div>
    <div className="eyebrow">АККАУНТ NIMBUS · ПИЛОТ</div>
    <h1>{mode === 'login' ? 'Войти в Nimbus' : 'Создать аккаунт'}</h1>
    <p>Войдите в свой аккаунт, чтобы работать с проектами через общий модельный шлюз Nimbus. API-ключи здесь не вводятся.</p>
    <form onSubmit={submit}>
      <label className="field">
        <span>Email</span>
        <div style={{ position: 'relative' }}>
          <input
            autoCapitalize="none"
            autoComplete="email"
            required
            type="email"
            placeholder="your@email.com"
            value={email}
            onChange={handleEmailChange}
            className={fieldErrors.email ? 'input-error' : email && validateEmail(email) ? 'input-valid' : ''}
          />
          {email && (
            <div className={`field-validation-icon ${email ? 'show' : ''} ${validateEmail(email) ? 'valid' : 'invalid'}`}>
              <Icon name={validateEmail(email) ? 'check' : 'alert'} size={14} />
            </div>
          )}
        </div>
      </label>

      <label className="field">
        <span>Пароль <i>минимум 12 символов</i></span>
        <div style={{ position: 'relative' }}>
          <input
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength="12"
            type={showPassword ? 'text' : 'password'}
            placeholder="••••••••••••"
            value={password}
            onChange={handlePasswordChange}
            className={fieldErrors.password ? 'input-error' : password.length >= 12 ? 'input-valid' : ''}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            style={{
              position: 'absolute',
              right: '10px',
              top: '50%',
              transform: 'translateY(-50%)',
              border: 0,
              background: 'transparent',
              color: '#8b9083',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center'
            }}
            aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
          >
            <Icon name={showPassword ? 'eyeoff' : 'eye'} size={16} />
          </button>
        </div>
        {mode === 'register' && password && (
          <div className="password-strength">
            <div className="password-strength-bar">
              <div className={`password-strength-fill ${passwordStrength || ''}`}></div>
            </div>
            {passwordStrength && (
              <span className={`password-strength-label ${passwordStrength}`}>
                {passwordStrength === 'weak' ? 'Слабый' : passwordStrength === 'medium' ? 'Средний' : 'Надёжный'}
              </span>
            )}
          </div>
        )}
      </label>

      {mode === 'login' && (
        <div className="remember-checkbox">
          <input
            type="checkbox"
            id="remember-me"
            checked={rememberMe}
            onChange={e => setRememberMe(e.target.checked)}
          />
          <label htmlFor="remember-me">Запомнить email</label>
        </div>
      )}

      {error && <div className="form-error" role="alert">{error}</div>}

      <button className="button button-primary account-submit" type="submit" disabled={busy}>
        {busy ? 'Подключаемся…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
      </button>
    </form>

    <button className="account-mode-toggle" onClick={switchMode}>
      {mode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
    </button>
    {mode === 'login' && <a className="password-reset-link" href="/reset-password">Забыли пароль?</a>}

    <div className="account-login-note">
      <Icon name="lock" size={15}/>
      <span>Сессия шифруется macOS. Ключ APINET хранится только на сервере Nimbus.</span>
    </div>
  </div></main>;
}

function rublesToKopecks(value) {
  const match = String(value || '').trim().replace(',', '.').match(/^(\d{1,7})(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error('Введите сумму в рублях, например 250 или 250,50.');
  const amount = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) throw new Error('Сумма должна быть от 0,01 до 1 000 000 ₽.');
  return amount;
}
function formatRoubles(amountKopecks) {
  return new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((Number(amountKopecks) || 0) / 100);
}
function accountBalanceLabel(account) {
  return account?.role === 'owner' && ['apinet-unavailable', 'apinet-disabled'].includes(account.balance?.source) ? '—' : formatRoubles(account?.balance?.amountKopecks);
}

function NimbusAccountModal({ account, onClose, onLogout, onAccountUpdate }) {
  const [initialBalance, setInitialBalance] = useState('500');
  const [invitation, setInvitation] = useState(null);
  const [invites, setInvites] = useState([]);
  const [users, setUsers] = useState([]);
  const [creditDrafts, setCreditDrafts] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [creditingUser, setCreditingUser] = useState(null);
  const [topUpModal, setTopUpModal] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState('1000');
  const [topUpPayment, setTopUpPayment] = useState(null);
  const [topUpStatus, setTopUpStatus] = useState('idle');
  const [models, setModels] = useState([]);
  const [editingModel, setEditingModel] = useState(null);
  const [modelDraft, setModelDraft] = useState({});
  const [savingModel, setSavingModel] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [transactionsHasMore, setTransactionsHasMore] = useState(false);
  const [transactionsSnapshotId, setTransactionsSnapshotId] = useState(null);
  const [transactionsNextCursor, setTransactionsNextCursor] = useState(null);
  const [transactionExporting, setTransactionExporting] = useState(false);
  const [transactionNotice, setTransactionNotice] = useState('');
  const [paymentNotifications, setPaymentNotifications] = useState(() => localStorage.getItem(`nimbus-payment-notifications:${account.id}`) === 'enabled');
  const transactionIdsRef = useRef(null);

  useEffect(() => {
    if (account.role === 'owner') return;
    let mounted = true;
    const refreshTransactions = async () => {
      try {
        const previousIds = transactionIdsRef.current;
        const payload = await api('/api/account/transactions?limit=100');
        if (!mounted) return;
        const next = payload.transactions || [];
        setTransactionsSnapshotId(payload.snapshotId ?? null);
        setTransactionsNextCursor(payload.nextCursor ?? null);
        if (previousIds) {
          const added = next.filter(item => !previousIds.has(item.id));
          if (added.length) {
            const latest = added[0];
            const message = `${transactionLabels[latest.type] || latest.type}: ${transactionAmount(latest.amountKopecks)}`;
            setTransactionNotice(message);
          }
        }
        transactionIdsRef.current = new Set(next.map(item => item.id));
        setTransactions(current => [...next, ...current.filter(item => !next.some(row => row.id === item.id))]);
        setTransactionsHasMore(Boolean(payload.nextCursor));
      } catch (err) {
        if (mounted) setTransactionNotice(err.message || 'Не удалось обновить историю операций.');
      } finally { if (mounted) setTransactionsLoading(false); }
    };
    setTransactionsLoading(true);
    void refreshTransactions();
    const timer = setInterval(refreshTransactions, 30_000);
    return () => { mounted = false; clearInterval(timer); };
  }, [account.role, paymentNotifications]);

  const enablePaymentNotifications = async () => {
    if (paymentNotifications) {
      setPaymentNotifications(false);
      localStorage.removeItem(`nimbus-payment-notifications:${account.id}`);
      setTransactionNotice('Уведомления о новых операциях выключены.');
      return;
    }
    if (!('Notification' in window)) {
      setTransactionNotice('Системные уведомления недоступны в этом приложении.');
      return;
    }
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission === 'granted') {
      setPaymentNotifications(true);
      localStorage.setItem(`nimbus-payment-notifications:${account.id}`, 'enabled');
      setTransactionNotice('Уведомления о новых операциях включены.');
    } else setTransactionNotice('Разрешите уведомления в настройках системы, чтобы получать сообщения о новых операциях.');
  };

  const loadMoreTransactions = async () => {
    setTransactionsLoading(true);
    try {
      const query = new URLSearchParams({ limit: '100' });
      if (transactionsSnapshotId !== null) query.set('snapshotId', transactionsSnapshotId);
      if (transactionsNextCursor) query.set('beforeId', transactionsNextCursor);
      const payload = await api(`/api/account/transactions?${query}`);
      const next = payload.transactions || [];
      setTransactions(current => [...current, ...next.filter(item => !current.some(row => row.id === item.id))]);
      setTransactionsSnapshotId(payload.snapshotId ?? transactionsSnapshotId);
      setTransactionsNextCursor(payload.nextCursor ?? null);
      setTransactionsHasMore(Boolean(payload.nextCursor));
    } catch (err) { setTransactionNotice(err.message || 'Не удалось загрузить следующие операции.'); }
    finally { setTransactionsLoading(false); }
  };

  const exportFullTransactionHistory = async format => {
    const printWindow = format === 'pdf' ? window.open('', '_blank') : null;
    if (format === 'pdf' && !printWindow) {
      setTransactionNotice('Разрешите всплывающее окно для сохранения PDF.');
      return;
    }
    setTransactionExporting(true);
    try {
      const allTransactions = await fetchAllTransactions(api);
      if (!allTransactions.length) {
        setTransactionNotice('Операций для экспорта пока нет.');
      } else if (format === 'csv') {
        exportTransactionsCsv(allTransactions);
      } else {
        exportTransactionsPdf(allTransactions, printWindow);
      }
    } catch (err) {
      printWindow?.close();
      setTransactionNotice(err.message || 'Не удалось экспортировать историю операций.');
    } finally {
      setTransactionExporting(false);
    }
  };

  useEffect(() => {
    if (account.role !== 'owner') return;
    let mounted = true;
    const refresh = async () => {
      try {
        const [invitationPayload, userPayload, modelsPayload] = await Promise.all([
          api('/api/account/invitations'),
          api('/api/account/users'),
          api('/api/gateway/models')
        ]);
        if (mounted) {
          setInvites(invitationPayload.invitations || []);
          setUsers(userPayload.users || []);
          setModels(modelsPayload || []);
        }
      } catch (err) { if (mounted) setError(err.message); }
    };
    const refreshBalance = () => api('/api/account/status').then(payload => { if (mounted && payload.user) onAccountUpdate(payload.user); }).catch(() => {});
    void refresh();
    void refreshBalance();
    const balanceTimer = setInterval(refreshBalance, 10_000);
    const timer = setInterval(() => { api('/api/account/users').then(payload => { if (mounted) setUsers(payload.users || []); }).catch(() => {}); }, 20_000);
    return () => { mounted = false; clearInterval(timer); clearInterval(balanceTimer); };
  }, [account.role]);
  const createInvite = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const initialBalanceKopecks = rublesToKopecks(initialBalance);
      const created = await api('/api/account/invitations', { method: 'POST', body: JSON.stringify({ initialBalanceKopecks }) });
      setInvitation(created); setInvites(current => [{ ...created, id: crypto.randomUUID(), createdAt: new Date().toISOString(), claimedAt: null }, ...current]);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const grantCredits = async user => {
    setError(''); setCreditingUser(user.id);
    try {
      const amountKopecks = rublesToKopecks(creditDrafts[user.id]);
      const result = await api(`/api/account/users/${user.id}/credits`, { method: 'POST', body: JSON.stringify({ amountKopecks }) });
      setUsers(current => current.map(item => item.id === result.user.id ? result.user : item));
      setCreditDrafts(current => ({ ...current, [user.id]: '' }));
      if (result.user.id === account.id) onAccountUpdate(result.user);
    } catch (err) { setError(err.message); }
    finally { setCreditingUser(null); }
  };

  const startEditModel = model => {
    setEditingModel(model.id);
    setModelDraft({
      inputKopecksPerMillion: model.inputKopecksPerMillion !== null ? String((model.inputKopecksPerMillion / 100).toFixed(2)) : '',
      outputKopecksPerMillion: model.outputKopecksPerMillion !== null ? String((model.outputKopecksPerMillion / 100).toFixed(2)) : '',
      cacheWrite5mKopecksPerMillion: model.cacheWrite5mKopecksPerMillion !== null ? String((model.cacheWrite5mKopecksPerMillion / 100).toFixed(2)) : '',
      cacheWrite1hKopecksPerMillion: model.cacheWrite1hKopecksPerMillion !== null ? String((model.cacheWrite1hKopecksPerMillion / 100).toFixed(2)) : '',
      cacheReadKopecksPerMillion: model.cacheReadKopecksPerMillion !== null ? String((model.cacheReadKopecksPerMillion / 100).toFixed(2)) : '',
      enabled: model.enabled
    });
  };

  const saveModelPricing = async modelId => {
    setError(''); setSavingModel(modelId);
    try {
      const inputRubles = modelDraft.inputKopecksPerMillion.trim();
      const outputRubles = modelDraft.outputKopecksPerMillion.trim();
      const cacheWrite5mRubles = modelDraft.cacheWrite5mKopecksPerMillion.trim();
      const cacheWrite1hRubles = modelDraft.cacheWrite1hKopecksPerMillion.trim();
      const cacheReadRubles = modelDraft.cacheReadKopecksPerMillion.trim();

      const payload = {
        enabled: modelDraft.enabled,
        inputKopecksPerMillion: inputRubles ? Math.round(parseFloat(inputRubles) * 100) : null,
        outputKopecksPerMillion: outputRubles ? Math.round(parseFloat(outputRubles) * 100) : null,
        cacheWrite5mKopecksPerMillion: cacheWrite5mRubles ? Math.round(parseFloat(cacheWrite5mRubles) * 100) : null,
        cacheWrite1hKopecksPerMillion: cacheWrite1hRubles ? Math.round(parseFloat(cacheWrite1hRubles) * 100) : null,
        cacheReadKopecksPerMillion: cacheReadRubles ? Math.round(parseFloat(cacheReadRubles) * 100) : null
      };

      await api(`/api/admin/models/${modelId}`, { method: 'PUT', body: JSON.stringify(payload) });

      const updatedModels = await api('/api/gateway/models');
      setModels(updatedModels || []);
      setEditingModel(null);
      setModelDraft({});
    } catch (err) { setError(err.message); }
    finally { setSavingModel(null); }
  };

  const copyCode = async () => { try { await navigator.clipboard.writeText(invitation.code); } catch { setError('Не удалось скопировать. Выделите код вручную.'); } };

  const createTopUp = async event => {
    event.preventDefault();
    setError(''); setTopUpStatus('creating');
    try {
      const amountKopecks = rublesToKopecks(topUpAmount);

      // Для owner - показываем инструкцию по пополнению APINET
      if (account.role === 'owner') {
        setTopUpPayment({
          type: 'apinet',
          amountKopecks,
          instructions: 'Пополните баланс APINET в личном кабинете'
        });
        setTopUpStatus('apinet_instructions');
        return;
      }

      // Для клиентов - показываем СБП реквизиты owner
      setTopUpPayment({
        type: 'sbp_manual',
        amountKopecks,
        phone: '+79963958557',
        recipient: 'Никита Александрович М.',
        bank: 'Сбербанк'
      });
      setTopUpStatus('sbp_manual');
    } catch (err) {
      setError(err.message);
      setTopUpStatus('error');
    }
  };

  const pollPaymentStatus = async paymentId => {
    const checkStatus = async () => {
      try {
        const result = await api(`/api/account/payments/${paymentId}`);
        if (result.payment.status === 'completed') {
          setTopUpStatus('completed');
          const updated = await api('/api/gateway/status');
          if (updated.account) onAccountUpdate(updated.account);
          setTimeout(() => {
            setTopUpModal(false);
            setTopUpPayment(null);
            setTopUpStatus('idle');
            setTopUpAmount('1000');
          }, 3000);
          return;
        }
        if (result.payment.status === 'failed' || result.payment.status === 'cancelled') {
          setTopUpStatus('error');
          setError('Платёж отклонён или отменён.');
          return;
        }
        setTimeout(checkStatus, 3000);
      } catch (err) {
        setError(err.message);
        setTopUpStatus('error');
      }
    };
    checkStatus();
  };

  return <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="modal account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
    <header className="modal-head"><div><span className="eyebrow">ЛИЧНЫЙ КАБИНЕТ</span><h2 id="account-title">Аккаунт Nimbus</h2></div><button className="icon-button" onClick={onClose} aria-label="Закрыть"><Icon name="close"/></button></header>
    <div className="account-summary"><div className="account-avatar">{account.email?.slice(0, 1).toUpperCase() || 'N'}</div><div><strong>{account.email}</strong><small>{account.role === 'owner' ? 'Владелец Nimbus' : 'Личный баланс'}</small></div></div>
    <div className="plan-card wallet-card"><div><span className="eyebrow">{account.role === 'owner' ? account.balance?.source === 'apinet-disabled' ? 'APINET · БЕЗ ПРОВЕРКИ' : 'БАЛАНС APINET' : 'ВАШ БАЛАНС'}</span><strong>{accountBalanceLabel(account)}</strong></div><span className="plan-state">{account.role === 'owner' ? account.balance?.source === 'apinet-disabled' ? 'Проверка временно отключена' : 'Текущий доступный остаток' : 'Списывается по фактическим токенам'}</span></div>
    <p className="field-note wallet-note">{account.role === 'owner'
      ? account.balance?.source === 'apinet-disabled'
        ? 'Проверка остатка временно отключена: запросы не блокируются по балансу Nimbus. APINET может отклонить запрос, если средств на аккаунте не хватит.'
        : account.balance?.source === 'apinet-unavailable'
          ? account.balance.error || 'Не удалось прочитать баланс APINET. Проверьте разрешение «Allow querying user quota» для ключа Nimbus.'
          : 'Nimbus показывает полный доступный остаток APINET и резервирует его перед запросами. Баланс обновляется автоматически.'
      : 'Перед запросом Nimbus резервирует сумму по лимиту модели. После ответа списываются использованные токены, остаток резерва возвращается.'}</p>
    <div className="topup-actions"><button className="button button-primary" onClick={() => setTopUpModal(true)}><Icon name="plus" size={16}/>{account.role === 'owner' ? 'Пополнить APINET баланс' : 'Пополнить баланс'}</button></div>
    {account.role === 'owner' && <section className="invite-section"><div className="section-title"><span>Пригласить пользователя</span><span className="section-hint">Одноразовый код действует 7 дней. Оплаты пока нет.</span></div>
      <form className="invite-form" onSubmit={createInvite}><label className="field"><span>Стартовый баланс, ₽</span><input type="number" inputMode="decimal" min="0.01" max="1000000" step="0.01" required value={initialBalance} onChange={event => setInitialBalance(event.target.value)}/></label><button className="button button-primary" disabled={busy}>{busy ? 'Создаём…' : 'Создать приглашение'}</button></form>
      {invitation && <div className="invite-code-card"><small>Передайте этот код один раз · стартовый баланс {formatRoubles(invitation.initialBalanceKopecks)}</small><code>{invitation.code}</code><button className="button button-connect" onClick={copyCode}><Icon name="copy" size={14}/>Скопировать</button></div>}
      {!!invites.length && <div className="invite-history"><span>ПОСЛЕДНИЕ ПРИГЛАШЕНИЯ</span>{invites.slice(0, 5).map(item => <div key={item.id}><strong>{formatRoubles(item.initialBalanceKopecks)}</strong><small>{item.claimedAt ? 'Использовано' : new Date(item.expiresAt).getTime() < Date.now() ? 'Истекло' : 'Ожидает регистрации'}</small></div>)}</div>}
      <div className="wallet-users"><div className="section-title"><span>Аккаунты и балансы</span><span className="section-hint">Расход участников учитывается раздельно.</span></div>{users.map(user => <div className="wallet-user-row" key={user.id}><div><strong>{user.email}{user.id === account.id ? ' · вы' : ''}</strong><small>{user.balance?.source === 'apinet-disabled' ? 'Проверка баланса APINET отключена' : user.balance?.source === 'apinet-unavailable' ? 'Баланс APINET недоступен' : user.role === 'owner' ? `APINET · ${formatRoubles(user.balance?.amountKopecks)}` : formatRoubles(user.balance?.amountKopecks)}</small></div>{user.role !== 'owner' && <div className="wallet-credit"><label className="sr-only" htmlFor={`credit-${user.id}`}>Сумма пополнения для {user.email}</label><input id={`credit-${user.id}`} type="number" min="0.01" max="1000000" step="0.01" placeholder="₽" value={creditDrafts[user.id] || ''} onChange={event => setCreditDrafts(current => ({ ...current, [user.id]: event.target.value }))}/><button className="button button-connect" disabled={creditingUser === user.id || !creditDrafts[user.id]} onClick={() => grantCredits(user)}>{creditingUser === user.id ? '…' : 'Начислить'}</button></div>}</div>)}</div>
      <div className="model-pricing-section"><div className="section-title"><span>Тарифы моделей</span><span className="section-hint">Цены за 1 млн токенов (₽), включая кэш</span></div>
        <div className="model-pricing-list">
          {models.filter(m => m.id.includes('claude')).map(model => <div key={model.id} className={`model-pricing-row ${editingModel === model.id ? 'model-pricing-editing' : ''}`}>
            {editingModel === model.id ? <>
              <div className="model-pricing-info">
                <strong>{model.name}</strong>
                <small>{model.id}</small>
              </div>
              <div className="model-pricing-inputs">
                <label className="model-pricing-field">
                  <span>Ввод, ₽</span>
                  <input type="number" step="0.01" min="0.01" placeholder="0.00" value={modelDraft.inputKopecksPerMillion} onChange={e => setModelDraft(d => ({ ...d, inputKopecksPerMillion: e.target.value }))} />
                </label>
                <label className="model-pricing-field">
                  <span>Вывод, ₽</span>
                  <input type="number" step="0.01" min="0.01" placeholder="0.00" value={modelDraft.outputKopecksPerMillion} onChange={e => setModelDraft(d => ({ ...d, outputKopecksPerMillion: e.target.value }))} />
                </label>
                <label className="model-pricing-field">
                  <span>Запись кэша 5 мин, ₽</span>
                  <input type="number" step="0.01" min="0.01" placeholder="0.00" value={modelDraft.cacheWrite5mKopecksPerMillion} onChange={e => setModelDraft(d => ({ ...d, cacheWrite5mKopecksPerMillion: e.target.value }))} />
                </label>
                <label className="model-pricing-field">
                  <span>Запись кэша 1 ч, ₽</span>
                  <input type="number" step="0.01" min="0.01" placeholder="0.00" value={modelDraft.cacheWrite1hKopecksPerMillion} onChange={e => setModelDraft(d => ({ ...d, cacheWrite1hKopecksPerMillion: e.target.value }))} />
                </label>
                <label className="model-pricing-field">
                  <span>Чтение кэша, ₽</span>
                  <input type="number" step="0.01" min="0.01" placeholder="0.00" value={modelDraft.cacheReadKopecksPerMillion} onChange={e => setModelDraft(d => ({ ...d, cacheReadKopecksPerMillion: e.target.value }))} />
                </label>
                <label className="model-pricing-toggle">
                  <input type="checkbox" checked={modelDraft.enabled} onChange={e => setModelDraft(d => ({ ...d, enabled: e.target.checked }))} />
                  <span>Включено</span>
                </label>
              </div>
              <div className="model-pricing-actions">
                <button className="button button-primary" disabled={savingModel === model.id} onClick={() => saveModelPricing(model.id)}>{savingModel === model.id ? 'Сохраняем…' : 'Сохранить'}</button>
                <button className="button button-quiet" onClick={() => { setEditingModel(null); setModelDraft({}); }}>Отмена</button>
              </div>
            </> : <>
              <div className="model-pricing-info">
                <strong>{model.name}</strong>
                <small>{model.id}</small>
              </div>
              <div className="model-pricing-rates">
                <span className="model-pricing-rate">Ввод: {model.inputKopecksPerMillion !== null ? `${(model.inputKopecksPerMillion / 100).toFixed(2)} ₽` : '—'}</span>
                <span className="model-pricing-rate">Вывод: {model.outputKopecksPerMillion !== null ? `${(model.outputKopecksPerMillion / 100).toFixed(2)} ₽` : '—'}</span>
                <span className="model-pricing-rate">Кэш 5 мин: {model.cacheWrite5mKopecksPerMillion !== null ? `${(model.cacheWrite5mKopecksPerMillion / 100).toFixed(2)} ₽` : '—'}</span>
                <span className="model-pricing-rate">Кэш 1 ч: {model.cacheWrite1hKopecksPerMillion !== null ? `${(model.cacheWrite1hKopecksPerMillion / 100).toFixed(2)} ₽` : '—'}</span>
                <span className="model-pricing-rate">Чтение кэша: {model.cacheReadKopecksPerMillion !== null ? `${(model.cacheReadKopecksPerMillion / 100).toFixed(2)} ₽` : '—'}</span>
                <span className={`model-pricing-status ${model.enabled ? 'model-enabled' : 'model-disabled'}`}>{model.enabled ? 'Включено' : 'Выключено'}</span>
              </div>
              <button className="button button-quiet" onClick={() => startEditModel(model)}>Настроить</button>
            </>}
          </div>)}
        </div>
      </div>
    </section>}
    {account.role !== 'owner' && <>
      <section className="user-transactions-section">
        <div className="section-title"><span>История операций</span><span className="section-hint">Пополнения, резервы, списания и возвраты</span></div>
        <div className="transaction-toolbar">
          <button className="button button-connect" onClick={() => { void exportFullTransactionHistory('csv'); }} disabled={!transactions.length || transactionExporting}><Icon name="download" size={14}/>{transactionExporting ? 'Готовим экспорт…' : 'Экспорт CSV'}</button>
          <button className="button button-connect" onClick={() => { void exportFullTransactionHistory('pdf'); }} disabled={!transactions.length || transactionExporting}><Icon name="download" size={14}/>{transactionExporting ? 'Готовим экспорт…' : 'Сохранить PDF'}</button>
          <button className="button button-quiet" onClick={() => { void enablePaymentNotifications(); }} aria-pressed={paymentNotifications}>{paymentNotifications ? 'Уведомления включены' : 'Уведомлять об операциях'}</button>
        </div>
        {transactionNotice && <p className="field-note transaction-notice" role="status">{transactionNotice}</p>}
        {transactionsLoading && !transactions.length ? <p className="field-note" role="status">Загружаем историю операций…</p> : transactions.length ? <div className="transactions-list">
          {transactions.map(item => <div className={`transaction-row ${item.amountKopecks >= 0 ? 'transaction-credit' : 'transaction-usage'}`} key={item.id}>
            <div className="transaction-icon"><Icon name={item.amountKopecks >= 0 ? 'plus' : 'message'} size={14}/></div>
            <div className="transaction-info"><strong>{transactionLabels[item.type] || item.type}</strong><small>{transactionDate(item.createdAt)}{item.model ? ` · ${item.model}` : ''}</small>{(item.reservationId || (item.metadata && Object.keys(item.metadata).length > 0)) && <small className="transaction-details">{item.reservationId ? `Резерв: ${item.reservationId}` : ''}{item.reservationId && item.metadata && Object.keys(item.metadata).length ? ' · ' : ''}{item.metadata && Object.keys(item.metadata).length ? `Детали: ${JSON.stringify(item.metadata)}` : ''}</small>}</div>
            <span className={`transaction-amount ${item.amountKopecks >= 0 ? 'transaction-positive' : 'transaction-negative'}`}>{transactionAmount(item.amountKopecks)}</span>
          </div>)}
        </div> : <p className="field-note">Операций пока нет.</p>}
        {transactionsHasMore && <button className="button button-quiet" onClick={() => { void loadMoreTransactions(); }} disabled={transactionsLoading}>{transactionsLoading ? 'Загружаем…' : 'Загрузить ещё операции'}</button>}
      </section>

      <section className="user-stats-section">
        <div className="section-title"><span>Статистика использования</span><span className="section-hint">За текущий месяц</span></div>
        <div className="stats-grid">
          <div className="stat-card">
            <span className="stat-value">{accountBalanceLabel(account)}</span>
            <span className="stat-label">Текущий баланс</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">—</span>
            <span className="stat-label">Израсходовано</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">—</span>
            <span className="stat-label">Запросов</span>
          </div>
        </div>
        <p className="field-note">Детальная статистика появится в следующих версиях. Следите за обновлениями.</p>
      </section>

      <section className="user-contact-section">
        <div className="section-title"><span>Пополнение баланса</span></div>
        <p className="field-note contact-note">Для пополнения баланса обратитесь к владельцу вашего аккаунта Nimbus. Автоматическая оплата будет подключена в будущих версиях.</p>
      </section>
    </>}
    {error && <div className="form-error" role="alert">{error}</div>}
    <footer className="modal-foot"><span><Icon name="lock" size={15}/> APINET-ключ хранится на сервере</span><div><button className="button button-quiet" onClick={onClose}>Закрыть</button><button className="button button-quiet" onClick={onLogout}>Выйти из аккаунта</button></div></footer>
  </section>
  {topUpModal && <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) setTopUpModal(false); }}><section className="modal topup-modal" role="dialog" aria-modal="true">
    <header className="modal-head"><div><span className="eyebrow">ПОПОЛНЕНИЕ БАЛАНСА</span><h2>{account.role === 'owner' ? 'Пополнить APINET' : 'Пополнить баланс'}</h2></div><button className="icon-button" onClick={() => setTopUpModal(false)} aria-label="Закрыть"><Icon name="close"/></button></header>
    {topUpStatus === 'idle' && <form onSubmit={createTopUp}>
      <label className="field"><span>Сумма пополнения, ₽</span><input type="number" inputMode="decimal" min="1" max="500000" step="1" required value={topUpAmount} onChange={event => setTopUpAmount(event.target.value)} autoFocus/></label>
      {account.role === 'owner' ? (
        <p className="field-note">После нажатия кнопки откроется личный кабинет APINET для пополнения баланса.</p>
      ) : (
        <p className="field-note">Пополнение происходит через СБП (Система быстрых платежей). После оплаты свяжитесь с администратором для зачисления средств.</p>
      )}
      {error && <div className="error-banner"><Icon name="alert" size={16}/>{error}</div>}
      <footer className="modal-foot"><span></span><div><button type="button" className="button button-quiet" onClick={() => setTopUpModal(false)}>Отмена</button><button type="submit" className="button button-primary">{account.role === 'owner' ? 'Открыть APINET' : 'Показать реквизиты'}</button></div></footer>
    </form>}
    {topUpStatus === 'apinet_instructions' && topUpPayment && <div className="topup-apinet">
      <div className="apinet-logo" style={{fontSize: '48px', textAlign: 'center', margin: '20px 0'}}>🌐</div>
      <h3 style={{textAlign: 'center', marginBottom: '10px'}}>Пополнение APINET баланса</h3>
      <p className="topup-amount" style={{textAlign: 'center'}}>Сумма: <strong>{formatRoubles(topUpPayment.amountKopecks)}</strong></p>
      <div className="apinet-steps" style={{margin: '20px 0'}}>
        <p style={{marginBottom: '10px'}}>1. Откройте личный кабинет APINET</p>
        <p style={{marginBottom: '10px'}}>2. Перейдите в раздел "Пополнение"</p>
        <p style={{marginBottom: '10px'}}>3. Выберите "СБП" и оплатите через банковское приложение</p>
        <p style={{marginBottom: '10px'}}>4. После зачисления средства станут доступны в Nimbus</p>
      </div>
      <footer className="modal-foot"><span></span><div>
        <button className="button button-quiet" onClick={() => { setTopUpStatus('idle'); setTopUpPayment(null); }}>Назад</button>
        <button className="button button-primary" onClick={() => { window.open('https://apinet.cloud/billing', '_blank'); }}>Открыть APINET</button>
      </div></footer>
    </div>}
    {topUpStatus === 'sbp_manual' && topUpPayment && <div className="topup-sbp-manual">
      <div className="sbp-logo" style={{fontSize: '48px', textAlign: 'center', margin: '20px 0'}}>💳</div>
      <h3 style={{textAlign: 'center', marginBottom: '10px'}}>Оплата через СБП</h3>
      <p className="topup-amount" style={{textAlign: 'center', marginBottom: '20px'}}>К оплате: <strong>{formatRoubles(topUpPayment.amountKopecks)}</strong></p>
      <div className="sbp-details" style={{background: '#f5f5f5', padding: '20px', borderRadius: '8px', marginBottom: '20px'}}>
        <div style={{marginBottom: '12px'}}><strong>Получатель:</strong> {topUpPayment.recipient}</div>
        <div style={{marginBottom: '12px'}}><strong>Банк:</strong> {topUpPayment.bank}</div>
        <div style={{marginBottom: '12px'}}><strong>Телефон:</strong> <code style={{background: '#fff', padding: '4px 8px', borderRadius: '4px', fontSize: '14px'}}>{topUpPayment.phone}</code></div>
      </div>
      <div className="qr-placeholder" style={{textAlign: 'center', padding: '20px', background: '#fff', border: '2px dashed #ccc', borderRadius: '8px', marginBottom: '20px'}}>
        <p style={{fontSize: '64px', margin: '20px 0'}}>📱</p>
        <p style={{color: '#666', fontSize: '14px'}}>Откройте приложение вашего банка<br/>и переведите по номеру телефона</p>
      </div>
      <div className="field-note" style={{background: '#fff3cd', padding: '12px', borderRadius: '6px', marginBottom: '20px', border: '1px solid #ffeaa7'}}>
        <strong>⚠️ Важно:</strong> После оплаты свяжитесь с администратором и сообщите сумму перевода. Средства будут зачислены вручную.
      </div>
      <footer className="modal-foot"><span></span><div>
        <button className="button button-quiet" onClick={() => { setTopUpStatus('idle'); setTopUpPayment(null); }}>Назад</button>
        <button className="button button-primary" onClick={() => { setTopUpModal(false); setTopUpStatus('idle'); setTopUpPayment(null); }}>Готово</button>
      </div></footer>
    </div>}
    {topUpStatus === 'creating' && <div className="topup-status"><span className="spinner"></span><p>Подготовка...</p></div>}
    {topUpStatus === 'error' && <div className="topup-error">
      <Icon name="alert" size={48} className="error-icon"/><h3>Ошибка</h3><p>{error || 'Не удалось подготовить форму пополнения.'}</p>
      <footer className="modal-foot"><span></span><div><button className="button button-primary" onClick={() => { setTopUpStatus('idle'); setError(''); }}>Попробовать снова</button></div></footer>
    </div>}
  </section></div>}
  </div>;
}

function LocalWorkspaceWelcome({ gatewayConfigured, balanceKopecks, balanceCheckDisabled = false, hasProject = false, noProjectMode = false, onSettings, onCreateProject, onCreateChat }) {
  const hasBalance = balanceCheckDisabled || Number(balanceKopecks) > 0;
  const canStart = gatewayConfigured && hasBalance;
  return <div className="welcome-state setup-welcome local-welcome">
    <div className="welcome-mark"><NimbusLogo /></div>
    <div className="eyebrow">NIMBUS · ЛОКАЛЬНАЯ РАБОТА</div>
    <h1>{!gatewayConfigured ? 'Проверьте подключение Nimbus' : !hasBalance ? 'Пополните баланс Nimbus' : noProjectMode ? 'Чат без проекта' : 'Создайте локальный проект'}</h1>
    <p>{!gatewayConfigured ? 'Сессия модели недоступна. Проверьте подключение и аккаунт Nimbus.' : !hasBalance ? 'Для запросов к моделям нужен положительный баланс. Откройте личный кабинет или обратитесь к владельцу Nimbus.' : noProjectMode ? 'Общайтесь с моделью через Nimbus. В этом чате нет доступа к файлам проекта и инструментам.' : 'Выберите папку на Mac. Nimbus будет работать с файлами здесь, а запросы к моделям направит через защищённый Nimbus API.'}</p>
    <div className="setup-steps">
      <div className={`setup-step ${hasBalance ? 'setup-step-done' : 'setup-step-current'}`}><span>{hasBalance ? '✓' : '1'}</span><div><strong>{balanceCheckDisabled ? 'Баланс APINET' : 'Баланс Nimbus'}</strong><small>{balanceCheckDisabled ? 'Проверка выключена · расходы учитывает APINET' : hasBalance ? formatRoubles(balanceKopecks) : 'Проверьте и пополните баланс'}</small></div></div>
      <div className={`setup-step ${canStart ? 'setup-step-current' : ''}`}><span>2</span><div><strong>{noProjectMode ? 'Начать чат' : 'Открыть папку проекта'}</strong><small>{noProjectMode ? 'Запросы идут через Nimbus API' : 'Проект остаётся на вашем Mac'}</small></div></div>
    </div>
    <div className="welcome-actions">{canStart && noProjectMode ? <><button className="button button-primary" onClick={onCreateChat}><Icon name="plus" size={16}/>Начать чат</button><button className="button button-quiet" onClick={onCreateProject}><Icon name="folderOpen" size={15}/>Открыть проект</button></> : canStart && !hasProject ? <button className="button button-primary" onClick={onCreateProject}><Icon name="plus" size={16}/>Выбрать папку проекта</button> : <button className="button button-primary" onClick={onSettings}><Icon name="edit" size={15}/>Личный кабинет</button>}</div>
  </div>;
}

function ProxyPasswordModal({ profile, value, onChange, onCancel, onSubmit }) {
  return <div className="modal-scrim"><section className="modal proxy-password-modal" role="dialog" aria-modal="true" aria-labelledby="proxy-password-title">
    <header className="modal-head"><div><span className="eyebrow">АВТОРИЗАЦИЯ ПРОКСИ</span><h2 id="proxy-password-title">Пароль прокси</h2></div><button className="icon-button" onClick={onCancel} aria-label="Закрыть"><Icon name="close"/></button></header>
    <form onSubmit={onSubmit}><label className="field"><span>Пароль для {profile.proxyUsername}</span><input autoFocus type="password" autoComplete="off" required value={value} onChange={event => onChange(event.target.value)} /></label>
      <p className="field-note">Пароль нужен только для этого подключения. Он не сохраняется в профиле и будет отправлен прокси {profile.proxyHost}:{profile.proxyPort}.</p>
      <footer className="modal-foot"><span><Icon name="lock" size={15}/> Не сохраняется</span><div><button type="button" className="button button-quiet" onClick={onCancel}>Отмена</button><button type="submit" className="button button-primary">Подключиться</button></div></footer>
    </form>
  </section></div>;
}

function ClaudeProxyPasswordModal({ profile, value, onChange, onCancel, onSubmit }) {
  return <div className="modal-scrim"><section className="modal proxy-password-modal" role="dialog" aria-modal="true" aria-labelledby="claude-proxy-password-title">
    <header className="modal-head"><div><span className="eyebrow">CLAUDE CODE · HTTP ПРОКСИ</span><h2 id="claude-proxy-password-title">Пароль прокси</h2></div><button className="icon-button" onClick={onCancel} aria-label="Закрыть"><Icon name="close"/></button></header>
    <form onSubmit={onSubmit}><label className="field"><span>Пароль для {profile.claudeProxyUsername}</span><input autoFocus type="password" autoComplete="off" required value={value} onChange={event => onChange(event.target.value)} /></label>
      <p className="field-note">Пароль останется в памяти только на время запуска. Он передаётся через SSH без отображения и не записывается в историю команд или профиль.</p>
      <footer className="modal-foot"><span><Icon name="lock" size={15}/> Не сохраняется</span><div><button type="button" className="button button-quiet" onClick={onCancel}>Отмена</button><button type="submit" className="button button-primary">Запустить Claude</button></div></footer>
    </form>
  </section></div>;
}

function FilePasswordModal({ prompt, value, onChange, onCancel, onSubmit }) {
  const isProxy = prompt.kind === 'proxy';
  return <div className="modal-scrim"><section className="modal proxy-password-modal" role="dialog" aria-modal="true" aria-labelledby="file-auth-title">
    <header className="modal-head"><div><span className="eyebrow">ФАЙЛЫ ПРОЕКТА · SSH</span><h2 id="file-auth-title">{isProxy ? 'Пароль прокси' : 'Пароль SSH'}</h2></div><button className="icon-button" onClick={onCancel} aria-label="Закрыть"><Icon name="close"/></button></header>
    <form onSubmit={onSubmit}><label className="field"><span>{isProxy ? `Для ${prompt.profile.proxyUsername}` : prompt.prompt || `Для ${prompt.profile.username}@${prompt.profile.host}`}</span><input autoFocus type="password" autoComplete="off" required value={value} onChange={event => onChange(event.target.value)}/></label>
      <p className="field-note">Пароль используется только для этого подключения и не сохраняется в профиле.</p>
      <footer className="modal-foot"><span><Icon name="lock" size={15}/> Не сохраняется</span><div><button type="button" className="button button-quiet" onClick={onCancel}>Отмена</button><button type="submit" className="button button-primary">Продолжить</button></div></footer>
    </form>
  </section></div>;
}

function ServerSetupWelcome({ profile, projectName, onAddServer, onSetup, onLogin, onCreateProject }) {
  const ready = Boolean(profile?.claudeInstalled && profile?.claudeAuthenticated);
  const action = !profile
    ? <button className="button button-primary" onClick={onAddServer}><Icon name="plus" size={16}/>Добавить сервер</button>
    : ready
      ? <button className="button button-primary" onClick={onCreateProject}><Icon name="plus" size={16}/>Создать проект</button>
      : <button className="button button-primary" onClick={() => profile.claudeInstalled ? onLogin(profile) : onSetup(profile)}><Icon name="spark" size={16}/>{profile.claudeInstalled ? 'Войти в Claude Code' : 'Подключить и подготовить сервер'}</button>;
  return <div className="welcome-state setup-welcome">
    <div className="welcome-mark"><NimbusLogo /></div>
    <div className="eyebrow">NIMBUS · CLAUDE CODE</div>
    <h1>{projectName ? 'Подготовим сервер проекта' : ready ? 'Создайте проект' : 'Подготовим Claude Code'}</h1>
    <p>{projectName ? `Чтобы работать с «${projectName}», сначала установите Claude Code на выбранный сервер и войдите в аккаунт.` : ready ? 'Выберите папку на сервере. Claude Code будет читать и изменять файлы прямо в этом проекте.' : 'Nimbus подключится к выбранному серверу, установит Claude Code и откроет официальный вход Anthropic.'}</p>
    <div className="setup-steps">
      <div className={`setup-step ${profile ? 'setup-step-done' : 'setup-step-current'}`}><span>{profile ? '✓' : '1'}</span><div><strong>Подключить сервер</strong><small>{profile ? `${profile.username}@${profile.host}` : 'Добавьте SSH-адрес и способ подключения'}</small></div></div>
      <div className={`setup-step ${profile?.claudeInstalled ? 'setup-step-done' : profile ? 'setup-step-current' : ''}`}><span>{profile?.claudeInstalled ? '✓' : '2'}</span><div><strong>Установить Claude Code</strong><small>{profile?.claudeVersion || 'Nimbus подготовит необходимые компоненты'}</small></div></div>
      <div className={`setup-step ${profile?.claudeAuthenticated ? 'setup-step-done' : profile?.claudeInstalled ? 'setup-step-current' : ''}`}><span>{profile?.claudeAuthenticated ? '✓' : '3'}</span><div><strong>Войти через Anthropic</strong><small>{profile?.claudeAuthenticated ? 'Аккаунт подключён' : 'Официальный вход выполнится через Claude Code'}</small></div></div>
    </div>
    <div className="welcome-actions">{action}</div>
  </div>;
}

function BackgroundJobsModal({ project, models, initialModel, initialPrompt, onClose, onStarted, onBalanceRefresh }) {
  const enabledModels = models.filter(model => model.enabled);
  const [prompt, setPrompt] = useState(initialPrompt || 'Изучи проект и внеси полезные улучшения интерфейса и функций. Сохраняй изменения в файлах проекта и в конце кратко перечисли результат.');
  const [model, setModel] = useState(enabledModels.some(item => item.id === initialModel) ? initialModel : enabledModels[0]?.id || '');
  const [minutes, setMinutes] = useState('120');
  const [steps, setSteps] = useState('24');
  const [budget, setBudget] = useState('100');
  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [jobDetails, setJobDetails] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [savedPath, setSavedPath] = useState('');

  useEffect(() => {
    setSelectedJobId(null); setJobDetails(null); setSavedPath('');
  }, [project.id]);

  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      try {
        const result = await api('/api/background-jobs?limit=20');
        if (!disposed) setJobs(result.jobs || []);
        onBalanceRefresh?.();
        const current = selectedJobId;
        if (current) {
          const detail = await api(`/api/background-jobs/${current}`);
          if (!disposed) setJobDetails(detail.job);
        }
      } catch (loadError) { if (!disposed) setError(loadError.message); }
    };
    void refresh();
    const timer = setInterval(refresh, 4000);
    return () => { disposed = true; clearInterval(timer); };
  }, [selectedJobId]);

  const createJob = async event => {
    event.preventDefault();
    if (busy || !prompt.trim() || !model) return;
    setBusy(true); setError(''); setSnapshot(null); setSavedPath('');
    try {
      const result = await api('/api/background-jobs', {
        method: 'POST',
        body: JSON.stringify({
          projectId: project.id, model, prompt: prompt.trim(),
          maxRuntimeSeconds: Number(minutes) * 60,
          maxSteps: Number(steps),
          maxSpendKopecks: Math.round(Number(budget) * 100)
        })
      });
      setSnapshot(result.snapshot || null);
      setJobs(current => [result.job, ...current.filter(job => job.id !== result.job?.id)]);
      setSelectedJobId(result.job?.id || null);
      setJobDetails(null);
      setPrompt('');
      onStarted?.();
      onBalanceRefresh?.();
    } catch (createError) { setError(createError.message); }
    finally { setBusy(false); }
  };

  const cancelJob = async jobId => {
    setError('');
    try {
      const result = await api(`/api/background-jobs/${jobId}/cancel`, { method: 'POST' });
      setJobs(current => current.map(job => job.id === jobId ? result.job : job));
      if (selectedJobId === jobId) setJobDetails(current => current ? { ...current, ...result.job } : current);
    } catch (cancelError) { setError(cancelError.message); }
  };

  const saveResult = async () => {
    if (!jobDetails?.changedFiles?.length || !selectedJobId) return;
    if (jobDetails.projectId !== project.id) { setError('Этот результат относится к другому проекту.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api(`/api/projects/${project.id}/background-results`, {
        method: 'POST', body: JSON.stringify({ jobId: selectedJobId, files: jobDetails.changedFiles })
      });
      setSavedPath(result.path);
    } catch (saveError) { setError(saveError.message); }
    finally { setBusy(false); }
  };

  const statusLabels = { pending: 'В очереди', running: 'Выполняется на VPS', completed: 'Готово', limit_reached: 'Завершено по лимиту', budget_exhausted: 'Лимит расходов достигнут', insufficient_balance: 'Не хватило баланса', failed: 'Ошибка', cancelled: 'Остановлено' };
  const projectJobs = jobs.filter(job => job.projectId === project.id);
  const activeJob = projectJobs.some(job => ['pending', 'running'].includes(job.status));
  const selectedJob = projectJobs.find(job => job.id === selectedJobId) || jobDetails;
  const displayedJob = jobDetails || selectedJob;
  const refundableStatus = ['completed', 'limit_reached', 'budget_exhausted', 'insufficient_balance', 'failed', 'cancelled'].includes(displayedJob?.status);

  return <div className="modal-scrim background-job-scrim" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="modal background-job-modal" role="dialog" aria-modal="true" aria-labelledby="background-job-title">
      <header className="modal-head"><div><span className="eyebrow">NIMBUS · РАБОТА НА VPS</span><h2 id="background-job-title">Фоновая задача</h2></div><button className="icon-button" onClick={onClose} aria-label="Закрыть"><Icon name="close"/></button></header>
      <div className="background-job-project"><Icon name="folder" size={16}/><div><strong>{project.name}</strong><small>Снимок текстовых файлов · {project.path}</small></div></div>
      <div className="background-job-privacy"><Icon name="lock" size={16}/><p>Перед запуском Nimbus загрузит на VPS текстовый снимок проекта (до 1,5 МБ) и отправит задачу с кодом выбранному провайдеру модели через APINET. Исключаются скрытые папки, .env, файлы с именами ключей или секретов и бинарные файлы; дополнительно отсекаются некоторые известные форматы токенов. Автоматическая проверка не найдёт любой секрет — проверьте обычные исходники перед загрузкой. Агент работает с копией на VPS, файлы на Mac не меняются. Снимок и результат удалятся через 7 дней.</p></div>
      <form onSubmit={createJob}>
        <label className="field background-job-prompt"><span>Что сделать, пока Mac офлайн?</span><textarea required maxLength={8000} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="Опишите задачу для фонового агента…"/></label>
        <div className="background-job-options">
          <label className="field"><span>Модель Nimbus</span><select required value={model} onChange={event => setModel(event.target.value)}>{enabledModels.map(item => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}</select></label>
          <label className="field"><span>Время работы</span><select value={minutes} onChange={event => setMinutes(event.target.value)}><option value="30">30 минут</option><option value="60">1 час</option><option value="120">2 часа</option></select></label>
          <label className="field"><span>Максимум расходов</span><select value={budget} onChange={event => setBudget(event.target.value)}><option value="10">10 ₽</option><option value="25">25 ₽</option><option value="50">50 ₽</option><option value="100">100 ₽</option><option value="150">150 ₽</option><option value="250">250 ₽</option></select></label>
          <label className="field"><span>Лимит шагов</span><select value={steps} onChange={event => setSteps(event.target.value)}><option value="8">8 шагов</option><option value="16">16 шагов</option><option value="24">24 шага</option><option value="40">40 шагов</option></select></label>
        </div>
        <p className="background-job-cost-note">Оплата списывается по фактическому расходу токенов. Указанная сумма — жёсткий предел; неизрасходованная часть не списывается. Нужен доступный баланс Nimbus.</p>
        {error && <div className="background-job-error" role="alert">{error}</div>}
        {snapshot && <div className="background-job-success" role="status">На VPS передано файлов: {snapshot.fileCount} · {Math.max(1, Math.round(snapshot.bytes / 1024))} КБ; исключено: {snapshot.skippedFiles}. Задача продолжится, даже если закрыть Nimbus.</div>}
        <footer className="modal-foot background-job-submit"><span><Icon name="lock" size={15}/> На VPS не запускаются команды</span><div><button type="button" className="button button-quiet" onClick={onClose}>Закрыть</button><button type="submit" className="button button-primary" disabled={busy || !enabledModels.length || !prompt.trim()}>{busy ? 'Подготавливаем…' : 'Загрузить снимок и запустить'}</button></div></footer>
      </form>

      <section className="background-job-list-section">
        <div className="background-job-list-head"><strong>Задачи на VPS</strong><small>{activeJob ? 'Исполняются независимо от этого Mac' : 'Снимки и результаты хранятся до 7 дней'}</small></div>
        {!jobs.length && <div className="background-job-empty">Фоновых задач пока нет.</div>}
        <div className="background-job-list">{projectJobs.map(job => <button type="button" key={job.id} className={`background-job-row ${selectedJobId === job.id ? 'background-job-row-selected' : ''}`} onClick={() => { setSelectedJobId(job.id); setJobDetails(null); setSavedPath(''); }}>
          <span className={`background-job-state-dot background-job-${job.status}`}/><span className="background-job-row-copy"><strong>{job.projectName} · {statusLabels[job.status] || job.status}</strong><small>{job.progress} · {job.stepsCompleted}/{job.maxSteps} шагов</small></span><span className="background-job-row-cost">{(job.spentKopecks / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽</span>{['pending','running'].includes(job.status) && <span className="background-job-row-cancel" onClick={event => { event.stopPropagation(); void cancelJob(job.id); }}>Остановить</span>}
        </button>)}</div>
        {displayedJob && <div className="background-job-detail"><div className="background-job-detail-head"><strong>{statusLabels[displayedJob.status] || displayedJob.status}</strong><span>{(displayedJob.spentKopecks / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽ из {(displayedJob.maxSpendKopecks / 100).toLocaleString('ru-RU')} ₽</span></div>
          <p>{displayedJob.summary || displayedJob.progress}</p>{displayedJob.error && <p className="background-job-error-text">{displayedJob.error}</p>}
          {refundableStatus && displayedJob.changedFiles?.length > 0 && <><div className="background-job-changed-files"><strong>Изменены в снимке</strong>{displayedJob.changedFiles.map(file => <code key={file.path}>{file.path}</code>)}</div><div className="background-job-save-row"><button type="button" className="button button-primary" disabled={busy || Boolean(savedPath)} onClick={() => void saveResult()}>{busy ? 'Сохраняем…' : savedPath ? 'Сохранено на Mac' : 'Сохранить результат отдельно на Mac'}</button>{savedPath && <small>{savedPath}</small>}</div></>}
        </div>}
      </section>
    </section>
  </div>;
}

function McpExtensionsModal({ onClose }) {
  const [servers, setServers] = useState([]);
  const [transport, setTransport] = useState('stdio');
  const [form, setForm] = useState({ name: '', command: '', args: '[]', env: '{}', url: '', headers: '{}' });
  const [busyId, setBusyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    try { setServers(await window.nimbusDesktop.listMcpServers()); }
    catch (loadError) { setError(loadError.message); }
  };
  useEffect(() => { void load(); }, []);
  const addServer = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const config = { id: crypto.randomUUID(), name: form.name.trim(), enabled: true, transport,
        ...(transport === 'stdio' ? { command: form.command.trim(), args: JSON.parse(form.args || '[]'), env: JSON.parse(form.env || '{}') } : { url: form.url.trim(), headers: JSON.parse(form.headers || '{}') }) };
      const status = await window.nimbusDesktop.addMcpServer(config);
      setServers(status);
      const next = status.find(server => server.id === config.id);
      if (next) {
        setBusyId(config.id);
        try { const connected = await window.nimbusDesktop.connectMcpServer(config.id); setServers(connected); }
        catch (connectError) { setError(connectError.message); await load(); }
        finally { setBusyId(''); }
      }
      setForm({ name: '', command: '', args: '[]', env: '{}', url: '', headers: '{}' });
    } catch (saveError) { setError(saveError.message || 'Проверьте JSON аргументов и переменных окружения.'); }
    finally { setBusy(false); }
  };
  const toggleServer = async server => {
    setBusyId(server.id); setError('');
    try {
      if (server.connected) setServers(await window.nimbusDesktop.disconnectMcpServer(server.id));
      else setServers(await window.nimbusDesktop.connectMcpServer(server.id));
    } catch (toggleError) { setError(toggleError.message); await load(); }
    finally { setBusyId(''); }
  };
  const removeServer = async server => {
    setBusyId(server.id); setError('');
    try { setServers(await window.nimbusDesktop.removeMcpServer(server.id)); }
    catch (removeError) { setError(removeError.message); }
    finally { setBusyId(''); }
  };
  return <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="modal mcp-extensions-modal" role="dialog" aria-modal="true" aria-labelledby="mcp-modal-title">
    <header className="modal-head"><div><span className="eyebrow">ПОДКЛЮЧАЕМЫЕ ИНСТРУМЕНТЫ · MCP</span><h2 id="mcp-modal-title">Расширения Nimbus</h2></div><button className="icon-button" onClick={onClose} aria-label="Закрыть"><Icon name="close"/></button></header>
    <p className="mcp-intro">Подключайте локальные MCP‑серверы через stdio или удалённые Streamable HTTP. Секреты сохраняются зашифрованными средствами macOS. Каждый вызов инструмента отдельно подтверждается в чате.</p>
    <section className="mcp-server-list" aria-label="Подключённые расширения">
      {!servers.length && <div className="mcp-empty">Пока ничего не подключено. Добавьте MCP‑сервер ниже.</div>}
      {servers.map(server => <article className="mcp-server-card" key={server.id}>
        <div className="mcp-server-status"><i className={server.connected ? 'mcp-dot mcp-dot-live' : 'mcp-dot'}/><div><strong>{server.name}</strong><small>{server.transport === 'stdio' ? `Локальный процесс · ${server.command}` : 'Удалённый Streamable HTTP'}{server.connected ? ` · ${server.toolCount} инструментов` : ''}</small></div></div>
        {server.error && <p className="mcp-server-error">{server.error}</p>}
        <div className="mcp-server-actions"><button className="button button-connect" disabled={busy || busyId === server.id} onClick={() => void toggleServer(server)}>{busyId === server.id ? 'Подключаем…' : server.connected ? 'Отключить' : 'Подключить'}</button><button className="button button-quiet" disabled={busy || busyId === server.id} onClick={() => void removeServer(server)}>Удалить</button></div>
      </article>)}
    </section>
    <form className="mcp-add-form" onSubmit={addServer}>
      <div className="mcp-form-heading"><strong>Добавить сервер</strong><select aria-label="Транспорт MCP" value={transport} onChange={event => setTransport(event.target.value)}><option value="stdio">Локальный · stdio</option><option value="http">Удалённый · HTTPS</option></select></div>
      <label className="field"><span>Название</span><input required maxLength={80} value={form.name} onChange={event => setForm(value => ({ ...value, name: event.target.value }))} placeholder="Например, Filesystem"/></label>
      {transport === 'stdio' ? <>
        <label className="field"><span>Команда</span><input required value={form.command} onChange={event => setForm(value => ({ ...value, command: event.target.value }))} placeholder="npx, node, python3…"/></label>
        <label className="field"><span>Аргументы · JSON‑массив</span><textarea rows={2} value={form.args} onChange={event => setForm(value => ({ ...value, args: event.target.value }))}/></label>
        <label className="field"><span>Переменные окружения · JSON‑объект</span><textarea rows={2} value={form.env} onChange={event => setForm(value => ({ ...value, env: event.target.value }))} placeholder={'{"TOKEN":"…"}'}/></label>
      </> : <>
        <label className="field"><span>Адрес HTTPS</span><input required type="url" value={form.url} onChange={event => setForm(value => ({ ...value, url: event.target.value }))} placeholder="https://mcp.example.com/mcp"/></label>
        <label className="field"><span>Заголовки · JSON‑объект</span><textarea rows={2} value={form.headers} onChange={event => setForm(value => ({ ...value, headers: event.target.value }))} placeholder={'{"Authorization":"Bearer …"}'}/></label>
      </>}
      {error && <div className="background-job-error" role="alert">{error}</div>}
      <footer className="modal-foot"><span><Icon name="lock" size={15}/> Значения секретов не показываются повторно</span><div><button type="button" className="button button-quiet" onClick={onClose}>Закрыть</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить и подключить'}</button></div></footer>
    </form>
  </section></div>;
}

const CHAT_CACHE_SIZE = 5;

function App() {
  const [account, setAccount] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    applyThemeSettings(loadSettings().theme);
  }, []);
  useEffect(() => {
    return mountAccountTransactionNotifications(account, {
      api,
      storage: localStorage,
      NotificationApi: 'Notification' in window ? Notification : null,
      labelFor: item => transactionLabels[item.type] || item.type,
      amountFor: transactionAmount
    });
  }, [account?.id, account?.role]);
  const [accountChecked, setAccountChecked] = useState(false);
  const [accountConnectionStatus, setAccountConnectionStatus] = useState('checking');
  const [accountModal, setAccountModal] = useState(false);
  const [profiles, setProfiles] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState(() => localStorage.getItem('nimbus-selected-project') || null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [gatewayConfigured, setGatewayConfigured] = useState(false);
  const [gatewayModels, setGatewayModels] = useState([]);
  const [toolApproval, setToolApproval] = useState(null);
  const [projectModal, setProjectModal] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [terminalError, setTerminalError] = useState('');
  const [serverToDelete, setServerToDelete] = useState(null);
  const [deletingServer, setDeletingServer] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState(null);
  const [proxyPrompt, setProxyPrompt] = useState(null);
  const [proxyPassword, setProxyPassword] = useState('');
  const [claudeProxyPrompt, setClaudeProxyPrompt] = useState(null);
  const [claudeProxyPassword, setClaudeProxyPassword] = useState('');
  const [files, setFiles] = useState({ status: 'idle', projectId: null, project: null, root: '', currentPath: '', entries: [], selectedPath: null, content: '', savedContent: '', binary: false, error: '', truncated: false, isNewFile: false, loadingFile: false, savingFile: false });
  const [filePrompt, setFilePrompt] = useState(null);
  const [filePassword, setFilePassword] = useState('');
  const [fileSearch, setFileSearch] = useState('');
  const [newEntryName, setNewEntryName] = useState('');
  const [chats, setChats] = useState([]);
  const [chatListCursor, setChatListCursor] = useState(null);
  const chatListRequest = useRef(null);
  const recentChatIds = useRef([]);
  const [chatListLoading, setChatListLoading] = useState(false);
  const [chatDetailError, setChatDetailError] = useState('');
  const [chatRetry, setChatRetry] = useState(0);
  const [activeChatId, setActiveChatId] = useState(null);
  const [chatInput, setChatInput] = useState('');
  const [chatImages, setChatImages] = useState([]);
  const [imageEditorOpen, setImageEditorOpen] = useState(false);
  const [imageEditorImage, setImageEditorImage] = useState(null);
  const [chatDragActive, setChatDragActive] = useState(false);
  const [composerToolsOpen, setComposerToolsOpen] = useState(false);
  const [backgroundJobsOpen, setBackgroundJobsOpen] = useState(false);
  const [agentRunsOpen, setAgentRunsOpen] = useState(false);
  const [mcpExtensionsOpen, setMcpExtensionsOpen] = useState(false);
  const [permissionMenuOpen, setPermissionMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [chatStatus, setChatStatus] = useState('idle');
  const [chatError, setChatError] = useState('');
  const [retryableTurn, setRetryableTurn] = useState(null);
  const [contextSummaryOpen, setContextSummaryOpen] = useState(false);
  const [contextSummaryDraft, setContextSummaryDraft] = useState('');
  const [contextSummarySaving, setContextSummarySaving] = useState(false);
  const [contextSummaryError, setContextSummaryError] = useState('');
  const [chatActivity, setChatActivity] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const [activeRailSection, setActiveRailSection] = useState('workspace');
  const [progressTrackerProject, setProgressTrackerProject] = useState(null);
  const [memoryModal, setMemoryModal] = useState(null);
  const [collapsedChatGroups, setCollapsedChatGroups] = useState(new Set());
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [latestVersion, setLatestVersion] = useState(null);
  const [updateMenuOpen, setUpdateMenuOpen] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState('');
  const [updateDownload, setUpdateDownload] = useState({ status: 'idle', transferred: 0, total: 0, percent: null, path: '', error: '' });
  const [inAppUpdaterSupported, setInAppUpdaterSupported] = useState(false);
  const [chatCredentialsPrompt, setChatCredentialsPrompt] = useState(null);
  const [chatCredentials, setChatCredentials] = useState({ proxyPassword: '', claudeProxyPassword: '' });
  const [chatAuthPrompt, setChatAuthPrompt] = useState(null);
  const [chatAuthPassword, setChatAuthPassword] = useState('');
  const [chatToDelete, setChatToDelete] = useState(null);
  const [setupState, setSetupState] = useState(null);
  const [setupCredentialsPrompt, setSetupCredentialsPrompt] = useState(null);
  const [setupAuthPrompt, setSetupAuthPrompt] = useState(null);
  const [setupAuthPassword, setSetupAuthPassword] = useState('');
  const [setupInput, setSetupInput] = useState('');
  const [setupAuthUrl, setSetupAuthUrl] = useState('');
  const [setupAuthProxyPort, setSetupAuthProxyPort] = useState(null);
  const [setupClaudeProxyPort, setSetupClaudeProxyPort] = useState(null);
  const [setupAuthProxyStatus, setSetupAuthProxyStatus] = useState('idle');
  const sessionsRef = useRef([]);
  const socketsRef = useRef(new Map());
  const terminalsRef = useRef(new Map());
  const outputBuffersRef = useRef(new Map());
  const fileSocketRef = useRef(null);
  const fileRequestRef = useRef(0);
  const filePendingRef = useRef(new Map());
  const chatSocketRef = useRef(null);
  const chatSocketIdRef = useRef(null);
  const pendingChatPromptRef = useRef(null);
  const chatScrollRef = useRef(null);
  const setupSocketRef = useRef(null);
  const setupAuthProxySocketRef = useRef(null);
  const setupProfileRef = useRef(null);
  const setupProxyPasswordRef = useRef('');
  const setupClaudeProxyPasswordRef = useRef('');
  const updateMenuRef = useRef(null);
  const permissionMenuRef = useRef(null);
  const modelMenuRef = useRef(null);
  const selected = profiles.find(profile => profile.id === selectedId) || profiles[0] || null;
  const selectedProject = projects.find(project => project.id === selectedProjectId) || null;
  const activeSession = sessions.find(session => session.id === activeSessionId) || null;
  sessionsRef.current = sessions;
  const status = activeSession?.status || 'idle';
  const terminalHasOutput = activeSession?.hasOutput || false;
  const terminalProfile = activeSession?.profile || selected;
  const terminalProject = activeSession ? activeSession.project : (selectedProject?.serverId === terminalProfile?.id ? selectedProject : null);
  const activeChat = chats.find(chat => chat.id === activeChatId) || null;
  const chatNeedsDetail = Boolean(activeChat && !Array.isArray(activeChat.messages));
  const agentRunsActiveChatId = selectedProject?.mode === 'remote'
    && activeChat?.projectId != null
    && String(activeChat.projectId) === String(selectedProject.id)
    && chatSocketIdRef.current === activeChat.id
    && chatStatus === 'connected'
    ? activeChat.id
    : null;
  const chatsForProject = projectId => chats
    .filter(chat => chat.projectId === projectId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const unassignedChats = chats
    .filter(chat => !chat.projectId || !projects.some(project => project.id === chat.projectId))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const toggleChatGroup = projectId => {
    setCollapsedChatGroups(current => {
      const next = new Set(current);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };

  const chatProfile = activeChat ? profiles.find(profile => profile.id === activeChat.profileId) || selected : selectedProject ? profiles.find(profile => profile.id === selectedProject.serverId) : selected;
  const localProject = selectedProject?.mode === 'local';
  const activeChatProjectExists = Boolean(activeChat?.projectId && projects.some(project => project.id === activeChat.projectId));
  const unassignedChatActive = Boolean(activeChat && !activeChatProjectExists);
  const gatewayChat = Boolean(!selectedProject && unassignedChatActive);
  const ownerBalanceCheckDisabled = account?.role === 'owner' && account.balance?.source === 'apinet-disabled';
  const gatewayChatReady = gatewayConfigured && (ownerBalanceCheckDisabled || Number(account?.balance?.amountKopecks) > 0);
  const workspaceReady = selectedProject || gatewayChat ? gatewayChatReady : false;
  const gatewayModelCatalog = Boolean(selectedProject) || gatewayChat;
  const defaultModel = gatewayModels.find(model => model.id === 'claude-sonnet-5-5' && model.enabled)?.id || gatewayModels.find(model => model.enabled)?.id || 'claude-sonnet-5-5';
  const visibleModels = (gatewayModelCatalog ? gatewayModels : [
    { id: 'sonnet', name: 'Sonnet', provider: 'Claude Code' },
    { id: 'opus', name: 'Opus', provider: 'Claude Code' },
    { id: 'haiku', name: 'Haiku', provider: 'Claude Code' }
  ]).filter(model => `${model.name || ''} ${model.id || ''} ${modelBrand(model)}`.toLowerCase().includes(modelSearch.trim().toLowerCase()));
  const modelGroups = [...visibleModels.reduce((groups, model) => {
    const brand = gatewayModelCatalog ? modelBrand(model) : 'Claude Code';
    if (!groups.has(brand)) groups.set(brand, []);
    groups.get(brand).push(model);
    return groups;
  }, new Map())].sort(([left], [right]) => left.localeCompare(right, 'ru'));
  const selectedModel = visibleModels.find(model => model.id === (activeChat?.model || defaultModel)) ||
    gatewayModels.find(model => model.id === (activeChat?.model || defaultModel)) ||
    { id: gatewayModelCatalog ? defaultModel : activeChat?.model || defaultModel, name: gatewayModelCatalog ? defaultModel : activeChat?.model || defaultModel };

  useEffect(() => {
    let mounted = true;
    api('/api/account/status').then(payload => {
      if (!mounted) return;
      setAccount(payload.user || null);
      setAccountConnectionStatus(payload.status || (payload.user ? 'online' : 'signed_out'));
      if (!payload.user && payload.status !== 'offline') void window.nimbusDesktop?.logout?.().catch(() => {});
    })
      .catch(err => { if (mounted) { setChatError(err.message); setAccountConnectionStatus('offline'); } })
      .finally(() => { if (mounted) setAccountChecked(true); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (accountConnectionStatus !== 'offline') return undefined;
    const timer = setInterval(() => {
      api('/api/account/status').then(payload => {
        setAccount(payload.user || null);
        setAccountConnectionStatus(payload.status || (payload.user ? 'online' : 'signed_out'));
        if (!payload.user && payload.status !== 'offline') void window.nimbusDesktop?.logout?.().catch(() => {});
      }).catch(() => {});
    }, 20_000);
    return () => clearInterval(timer);
  }, [accountConnectionStatus]);

  useEffect(() => {
    if (!account?.id) { setLoading(false); return; }
    setLoading(true);
    setChats([]);
    setActiveChatId(null);
    setChatListCursor(null);
    setChatListLoading(false);
    recentChatIds.current = [];
    const controller = new AbortController();
    const { signal } = controller;
    chatListRequest.current = controller;
    Promise.all([api('/api/profiles', { signal }), api('/api/projects', { signal }), api('/api/chats', { signal }), api('/api/gateway/status', { signal })]).then(([serverList, projectList, chatList, gateway]) => {
      if (signal.aborted) return;
      setProfiles(serverList); setProjects(projectList);
      setGatewayConfigured(gateway.configured);
      if (gateway.configured) api('/api/gateway/models', { signal }).then(setGatewayModels).catch(() => {});
      const page = Array.isArray(chatList) ? chatList : (chatList.chats || []);
      setChats(page);
      setChatListCursor(!Array.isArray(chatList) && chatList.hasMore ? chatList.nextCursor : null);
      const savedProject = projectList.find(project => project.id === localStorage.getItem('nimbus-selected-project'));
      const initialChat = savedProject ? page.find(chat => chat.projectId === savedProject.id) : page[0] || null;
      const initialProject = savedProject || projectList.find(project => project.id === initialChat?.projectId) || null;
      if (initialProject) setSelectedProjectId(initialProject.id);
      if (initialChat) setActiveChatId(initialChat.id);
      setLoading(false);
    }).catch(error => { if (!signal.aborted) { setChatError(error.message); setLoading(false); } });
    return () => controller.abort();

  }, [account?.id]);

  useEffect(() => {
    if (!activeChatId) return;
    const recent = [activeChatId, ...recentChatIds.current.filter(id => id !== activeChatId)];
    recentChatIds.current = recent.slice(0, CHAT_CACHE_SIZE);
    if (recent.length > CHAT_CACHE_SIZE) {
      const evicted = recent.at(-1);
      setChats(current => current.map(chat => chat.id === evicted ? { ...chat, messages: undefined } : chat));
    }
  }, [activeChatId]);

  useEffect(() => {
    setChatDetailError('');
    if (!chatNeedsDetail || !account?.id) return;
    const controller = new AbortController();
    const { signal } = controller;
    api(`/api/chats/${encodeURIComponent(activeChatId)}`, { signal }).then(detail => {
      if (signal.aborted) return;
      if (detail.id !== activeChatId || !Array.isArray(detail.messages)) throw new Error('Не удалось загрузить переписку.');
      updateChat(activeChatId, current => ({
        ...detail, projectId: current.projectId, profileId: current.profileId
      }));
    }).catch(error => { if (!signal.aborted) setChatDetailError(error.message); });
    return () => controller.abort();
  }, [account?.id, activeChatId, chatNeedsDetail, chatRetry]);

  const loadMoreChats = async () => {
    const signal = chatListRequest.current?.signal;
    if (!chatListCursor || chatListLoading || !signal || signal.aborted) return;
    setChatListLoading(true);
    try {
      const page = await api(`/api/chats?limit=50&cursor=${encodeURIComponent(chatListCursor)}`, { signal });
      if (signal.aborted) return;
      setChats(current => {
        const byId = new Map(current.map(chat => [chat.id, chat]));
        for (const chat of page.chats || []) if (!byId.has(chat.id)) byId.set(chat.id, chat);
        return [...byId.values()];
      });
      setChatListCursor(page.hasMore ? page.nextCursor : null);
    } catch (error) { if (!signal.aborted) setChatError(error.message); }
    finally { if (!signal.aborted) setChatListLoading(false); }
  };

  const checkForUpdates = async () => {
    setUpdateChecking(true);
    setUpdateCheckError('');
    try {
      let githubCandidate = null;
      let githubError = null;
      try {
        const githubResponse = await fetch('https://api.github.com/repos/alexsavchenko0101-creator/nimbus-console/releases/latest', {
          headers: { 'Accept': 'application/vnd.github.v3+json' },
          signal: AbortSignal.timeout(8_000)
        });
        if (!githubResponse.ok) throw new Error(`GitHub ответил с кодом ${githubResponse.status}.`);
        const release = await githubResponse.json();
        if (typeof release?.tag_name !== 'string') throw new Error('GitHub вернул некорректную версию.');
        const version = release.tag_name.replace(/^v/i, '');
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('GitHub вернул некорректную версию.');

        // Find the correct asset for current platform
        const platform = window.nimbusDesktop?.platform || 'mac';
        const arch = window.nimbusDesktop?.arch || 'arm64';

        let downloadUrl = release.html_url; // fallback to release page
        const assetPattern = platform === 'mac'
          ? (arch === 'arm64' ? /arm64\.dmg$/ : /x64\.dmg$/)
          : (arch === 'arm64' ? /arm64\.AppImage$/ : /x64\.AppImage$/);

        const expectedAssetName = platform === 'mac' && arch === 'arm64'
          ? `Nimbus-Console-${version}-arm64.dmg`
          : null;
        const asset = (Array.isArray(release.assets) ? release.assets : []).find(a => expectedAssetName ? a.name === expectedAssetName : assetPattern.test(a.name));
        if (asset) downloadUrl = asset.browser_download_url;

        // Parse release notes (markdown) into changelog array
        const changelog = release.body
          ? release.body
              .split('\n')
              .filter(line => line.trim().startsWith('-') || line.trim().startsWith('*'))
              .map(line => line.trim().replace(/^[-*]\s*/, ''))
              .filter(line => line.length > 0)
          : ['Исправления и улучшения'];

        // Convert ISO date to YYYY-MM-DD
        const releaseDate = release.published_at ? release.published_at.split('T')[0] : null;

        githubCandidate = {
          version,
          downloadUrl,
          changelog: changelog.length > 0 ? changelog : ['Исправления и улучшения'],
          releaseDate,
          downloadFilename: asset?.name || '',
          expectedSha256: typeof asset?.digest === 'string' && /^sha256:[a-f0-9]{64}$/i.test(asset.digest) ? asset.digest.slice(7) : null,
          source: 'github'
        };
      } catch (error) {
        githubError = error;
        console.warn('GitHub update check failed; trying Nimbus API:', error);
      }

      let nimbusCandidate = null;
      let nimbusError = null;
      try {
        const versionInfo = await api('/api/gateway/app-version');
        if (typeof versionInfo?.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(versionInfo.version)) throw new Error('Nimbus API вернул некорректную версию.');
        let downloadUrl = versionInfo.downloadUrl;

        if (versionInfo.downloads) {
          const platform = window.nimbusDesktop?.platform || 'mac';
          const arch = window.nimbusDesktop?.arch || 'arm64';
          if (versionInfo.downloads[platform]?.[arch]) {
            downloadUrl = versionInfo.downloads[platform][arch];
          }
        }

        const expectedSha256 = typeof versionInfo.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(versionInfo.sha256) ? versionInfo.sha256 : null;
        const downloadFilename = versionInfo.downloadFilename || (downloadUrl ? decodeURIComponent(new URL(downloadUrl).pathname.split('/').pop() || '') : '');
        nimbusCandidate = { ...versionInfo, downloadUrl, downloadFilename, expectedSha256, source: 'nimbus' };
      } catch (error) {
        nimbusError = error;
      }

      let latest = githubCandidate && nimbusCandidate
        ? (compareVersions(nimbusCandidate.version, githubCandidate.version) > 0 ? nimbusCandidate : githubCandidate)
        : githubCandidate || nimbusCandidate;
      let nativeUpdate = null;
      let nativeUpdateError = null;
      if (window.nimbusDesktop?.checkAppUpdate) {
        try {
          nativeUpdate = await window.nimbusDesktop.checkAppUpdate();
          setInAppUpdaterSupported(nativeUpdate?.supported === true);
        } catch (error) {
          nativeUpdateError = error;
          setInAppUpdaterSupported(false);
        }
      }
      if (nativeUpdate?.supported && nativeUpdate.version && (!latest || compareVersions(nativeUpdate.version, latest.version) > 0)) {
        latest = { ...(latest || {}), version: nativeUpdate.version, source: 'github' };
      }
      if (latest) {
        setLatestVersion(latest);
        setUpdateDownload(current => current.status === 'downloading' || current.status === 'downloaded' ? current : { status: 'idle', transferred: 0, total: 0, percent: null, path: '', error: '' });
        setUpdateAvailable(nativeUpdate?.supported ? nativeUpdate.available === true : compareVersions(latest.version, CURRENT_VERSION) > 0);
        if (nativeUpdateError) setUpdateCheckError(nativeUpdateError.message || 'Не удалось проверить встроенное обновление.');
      } else {
        console.error('Both update sources failed:', { githubError, nimbusError });
        setUpdateCheckError(nativeUpdateError?.message || 'Не удалось проверить обновления. Нажмите «Проверить обновления» ещё раз.');
      }
    } finally {
      setUpdateChecking(false);
    }
  };

  useEffect(() => window.nimbusDesktop?.onUpdateDownloadProgress?.(progress => {
    setUpdateDownload(current => ({ ...current, ...progress, status: progress.status || 'downloading' }));
  }), []);

  useEffect(() => window.nimbusDesktop?.onAppUpdateEvent?.(update => {
    if (update.status === 'available') {
      setUpdateAvailable(true);
      return;
    }
    if (update.status === 'not-available') {
      setUpdateAvailable(false);
      return;
    }
    if (update.status === 'downloading') {
      setUpdateDownload(current => ({ ...current, ...update, status: 'downloading', error: '' }));
      return;
    }
    if (update.status === 'downloaded') {
      setUpdateDownload(current => ({ ...current, status: 'downloaded', percent: 100, error: '' }));
      return;
    }
    if (update.status === 'error') {
      setUpdateDownload(current => ({ ...current, status: 'error', error: update.error || 'Не удалось подготовить обновление.' }));
    }
  }), []);

  const downloadLatestUpdate = async () => {
    if (!latestVersion) return;
    const desktop = window.nimbusDesktop;
    if (desktop?.platform === 'mac' && desktop.checkAppUpdate && desktop.downloadAppUpdate) {
      setUpdateDownload({ status: 'downloading', transferred: 0, total: 0, percent: 0, path: '', error: '' });
      try {
        const update = await desktop.checkAppUpdate();
        setInAppUpdaterSupported(update?.supported === true);
        if (!update?.supported) throw new Error(update?.reason || 'Встроенное обновление доступно в установленной подписанной версии Nimbus.');
        if (!update.available) {
          setUpdateAvailable(false);
          setUpdateDownload({ status: 'idle', transferred: 0, total: 0, percent: null, path: '', error: '' });
          return;
        }
        await desktop.downloadAppUpdate();
      } catch (error) {
        setUpdateDownload(current => ({ ...current, status: 'error', error: error.message || 'Не удалось загрузить обновление внутри Nimbus.' }));
      }
      return;
    }
    if (!latestVersion.downloadUrl) return;
    if (!desktop?.downloadUpdate || !latestVersion.expectedSha256 || !latestVersion.downloadFilename) {
      if (desktop?.openExternal) await desktop.openExternal(latestVersion.downloadUrl).catch(error => setUpdateCheckError(error.message));
      else window.open(latestVersion.downloadUrl, '_blank');
      return;
    }
    setUpdateDownload({ status: 'downloading', transferred: 0, total: 0, percent: 0, path: '', error: '' });
    try {
      const result = await desktop.downloadUpdate({ url: latestVersion.downloadUrl, filename: latestVersion.downloadFilename, sha256: latestVersion.expectedSha256 });
      setUpdateDownload(current => ({ ...current, status: 'complete', path: result.path, percent: 100 }));
    } catch (error) {
      setUpdateDownload(current => ({ ...current, status: 'error', error: error.message || 'Не удалось скачать обновление.' }));
    }
  };

  const installLatestUpdate = async () => {
    try {
      await window.nimbusDesktop?.installAppUpdate?.();
    } catch (error) {
      setUpdateDownload(current => ({ ...current, status: 'error', error: error.message || 'Не удалось установить обновление.' }));
    }
  };

  // Auto-check for updates on mount and every 6 hours
  useEffect(() => {
    void checkForUpdates();
    const timer = setInterval(() => { void checkForUpdates(); }, 6 * 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!updateMenuOpen) return undefined;

    let cleanupFn = null;
    const timeoutId = setTimeout(() => {
      const onPointerDown = event => {
        if (updateMenuRef.current && !updateMenuRef.current.contains(event.target)) {
          setUpdateMenuOpen(false);
        }
      };
      const onKeyDown = event => {
        if (event.key === 'Escape') setUpdateMenuOpen(false);
      };

      document.addEventListener('pointerdown', onPointerDown);
      document.addEventListener('keydown', onKeyDown);

      cleanupFn = () => {
        document.removeEventListener('pointerdown', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, 50);

    return () => {
      clearTimeout(timeoutId);
      if (cleanupFn) cleanupFn();
    };
  }, [updateMenuOpen]);

  useEffect(() => {
    if (!permissionMenuOpen) return undefined;
    const onPointerDown = event => { if (!permissionMenuRef.current?.contains(event.target)) setPermissionMenuOpen(false); };
    const onKeyDown = event => { if (event.key === 'Escape') setPermissionMenuOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [permissionMenuOpen]);

  useEffect(() => {
    if (!modelMenuOpen) return undefined;
    const onPointerDown = event => { if (!modelMenuRef.current?.contains(event.target)) setModelMenuOpen(false); };
    const onKeyDown = event => { if (event.key === 'Escape') setModelMenuOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modelMenuOpen]);

  useEffect(() => {
    if (selectedProjectId) localStorage.setItem('nimbus-selected-project', selectedProjectId);
    else localStorage.removeItem('nimbus-selected-project');
  }, [selectedProjectId]);

  useEffect(() => () => {
    for (const socket of socketsRef.current.values()) {
      try { socket.close(); } catch { /* Session transport is closing. */ }
    }
    try { fileSocketRef.current?.close(); } catch { /* File transport is closing. */ }
    try { chatSocketRef.current?.close(); } catch { /* Chat transport is closing. */ }
    try { setupSocketRef.current?.close(); } catch { /* Setup transport is closing. */ }
    try { setupAuthProxySocketRef.current?.close(); } catch { /* Auth tunnel is closing. */ }
  }, []);

  useEffect(() => {
    const node = chatScrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [activeChat?.messages?.length, activeChat?.messages?.at(-1)?.content, activeChat?.messages?.at(-1)?.activity]);

  useEffect(() => {
    const onShortcut = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (selectedProject) createChat(selectedProject);
        else if (profiles.length) setProjectModal({});
        else setModal({});
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [selectedProject, profiles.length]);

  const saveProfile = async form => {
    const editing = profiles.some(profile => profile.id === form.id);
    const saved = await api(editing ? `/api/profiles/${form.id}` : '/api/profiles', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(form) });
    setProfiles(current => editing ? current.map(profile => profile.id === saved.id ? saved : profile) : [saved, ...current]);
    setSelectedId(saved.id);
  };
  const logoutAccount = async () => {
    try { await window.nimbusDesktop?.logout?.(); }
    catch (error) { setChatError(error.message); return; }
    try { chatSocketRef.current?.close(); fileSocketRef.current?.close(); setupSocketRef.current?.close(); }
    catch { /* Account sockets are closed during sign-out. */ }
    setAccountModal(false); setAccount(null); setAccountConnectionStatus('signed_out'); setGatewayConfigured(false); setGatewayModels([]); setChats([]); setChatListCursor(null); setProjects([]); setProfiles([]); setActiveChatId(null); setSelectedProjectId(null);
  };
  const saveProject = async form => {
    const editing = projects.some(project => project.id === form.id);
    const saved = await api(editing ? `/api/projects/${form.id}` : '/api/projects', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(form) });
    setProjects(current => editing ? current.map(project => project.id === saved.id ? saved : project) : [saved, ...current]);
    setSelectedProjectId(saved.id); setSelectedId(saved.serverId || null);
    setActiveChatId(chats.find(chat => chat.projectId === saved.id)?.id || null);
  };
  const openExistingProject = async () => {
    try {
      const path = await window.nimbusDesktop?.selectProjectDirectory?.();
      if (!path) return;
      const existing = projects.find(project => project.mode === 'local' && project.path === path);
      if (existing) { openProject(existing, null); return; }
      const name = path.split(/[\\/]/).filter(Boolean).at(-1) || 'Проект';
      const saved = await api('/api/projects', { method: 'POST', body: JSON.stringify({ mode: 'local', name, path }) });
      setProjects(current => [saved, ...current]);
      selectProject(saved);
      setChatError('');
    } catch (error) {
      setChatError(`Не удалось открыть проект: ${error.message}`);
    }
  };
  const selectProject = project => {
    setSelectedProjectId(project.id); setSelectedId(project.serverId || null);
    setActiveSessionId(null);
    setActiveChatId(chats.find(chat => chat.projectId === project.id)?.id || null);
    setShowFiles(false);
  };
  const openProject = (project, server) => {
    selectProject(project);
    const existing = sessionsRef.current.find(session => session.projectId === project.id && !['closed', 'error'].includes(session.status));
    if (existing) { activateSession(existing); return; }
    if (server) connect(server, null, project);
  };
  const openServer = profile => {
    selectServer(profile);
    const existing = sessionsRef.current.find(session => session.profileId === profile.id && !['closed', 'error'].includes(session.status));
    if (existing) { activateSession(existing); return; }
    connect(profile, null, null);
  };
  const selectServer = profile => {
    setSelectedId(profile.id);
    const matchingProject = projects.find(project => project.serverId === profile.id);
    if (selectedProject?.serverId !== profile.id) setSelectedProjectId(matchingProject?.id || null);
    setActiveChatId(chats.find(chat => chat.profileId === profile.id)?.id || null);
    const matching = sessionsRef.current.find(session => session.profileId === profile.id && !['closed', 'error'].includes(session.status));
    if (matching) activateSession(matching); else setActiveSessionId(null);
  };
  const updateSession = (id, patch) => {
    const next = sessionsRef.current.map(session => session.id === id
      ? { ...session, ...(typeof patch === 'function' ? patch(session) : patch) }
      : session);
    sessionsRef.current = next;
    setSessions(next);
  };
  const attachSessionSocket = (row, mode = 'connect', suppliedProxyPassword = '') => {
    const current = socketsRef.current.get(row.id);
    if (current && [WebSocket.OPEN, WebSocket.CONNECTING].includes(current.readyState)) return current;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/ws/terminal`);
    socketsRef.current.set(row.id, socket);
    socket.onopen = () => {
      const instance = terminalsRef.current.get(row.id);
      if (mode === 'resume') {
        socket.send(JSON.stringify({ type: 'resume', sessionId: row.id, cols: instance?.terminal.cols || 100, rows: instance?.terminal.rows || 28 }));
        return;
      }
      instance?.fit.fit(); instance?.terminal.clear(); instance?.terminal.focus();
      instance?.terminal.writeln(`\x1b[90mConnecting to ${row.profile.username}@${row.profile.host}…\x1b[0m`);
      socket.send(JSON.stringify({ type: 'connect', sessionId: row.id, profileId: row.profileId, projectId: row.projectId || null, cols: instance?.terminal.cols || 100, rows: instance?.terminal.rows || 28, proxyPassword: suppliedProxyPassword || '' }));
    };
    socket.onmessage = event => {
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'resumed') {
        const terminal = terminalsRef.current.get(row.id)?.terminal;
        if (terminal) terminal.clear();
        else outputBuffersRef.current.set(row.id, '');
        updateSession(row.id, { status: message.status });
      }
      if (message.type === 'connected') { updateSession(row.id, { status: 'connected' }); terminalsRef.current.get(row.id)?.terminal.focus(); }
      if (message.type === 'output') {
        const terminal = terminalsRef.current.get(row.id)?.terminal;
        if (terminal) terminal.write(message.data);
        else outputBuffersRef.current.set(row.id, `${outputBuffersRef.current.get(row.id) || ''}${message.data}`.slice(-1_000_000));
        updateSession(row.id, { hasOutput: true });
      }
      if (message.type === 'error') { setTerminalError(message.message); updateSession(row.id, { status: 'error' }); }
      if (message.type === 'exit') {
        const failed = message.exitCode !== 0;
        updateSession(row.id, { status: 'closed' });
        if (failed) setTerminalError(`SSH завершился с кодом ${message.exitCode}. Текст ошибки оставлен в терминале.`);
      }
      if (message.type === 'disconnected') updateSession(row.id, { status: 'closed' });
      if (message.type === 'replaced') { updateSession(row.id, { status: 'detached' }); socket.close(); }
    };
    socket.onerror = () => {
      if (mode === 'resume') updateSession(row.id, { status: 'detached' });
      else { setTerminalError('Не удалось связаться с локальной службой терминала.'); updateSession(row.id, { status: 'error' }); }
    };
    socket.onclose = () => {
      if (socketsRef.current.get(row.id) === socket) socketsRef.current.delete(row.id);
      updateSession(row.id, currentRow => ['connected', 'connecting'].includes(currentRow.status) ? { status: 'detached' } : {});
    };
    return socket;
  };
  const activateSession = row => {
    if (!row) return;
    setActiveSessionId(row.id);
    setSelectedId(row.profileId);
    setSelectedProjectId(row.projectId || null);
    const socket = socketsRef.current.get(row.id);
    if (!socket || [WebSocket.CLOSING, WebSocket.CLOSED].includes(socket.readyState)) attachSessionSocket(row, 'resume');
  };
  const handleTerminalReady = (id, terminal, fit) => {
    if (!terminal) { terminalsRef.current.delete(id); return; }
    terminalsRef.current.set(id, { terminal, fit });
    if (outputBuffersRef.current.has(id)) { terminal.clear(); terminal.write(outputBuffersRef.current.get(id)); outputBuffersRef.current.delete(id); }
    const socket = socketsRef.current.get(id);
    if (socket?.readyState === WebSocket.OPEN) {
      fit.fit();
      socket.send(JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }));
    }
  };
  const handleTerminalInput = (id, data) => {
    const socket = socketsRef.current.get(id);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'input', data }));
  };
  const handleTerminalResize = (id, cols, rows) => {
    const socket = socketsRef.current.get(id);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'resize', cols, rows }));
  };
  const disconnect = (id = activeSessionId) => {
    if (!id) return;
    const socket = socketsRef.current.get(id);
    try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'disconnect' })); socket?.close(); } catch { /* Session is closing. */ }
    socketsRef.current.delete(id); outputBuffersRef.current.delete(id);
    const nextSessions = sessionsRef.current.filter(session => session.id !== id);
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    setActiveSessionId(active => {
      if (active !== id) return active;
      return nextSessions[0]?.id || null;
    });
  };
  const deleteProject = async project => {
    await api(`/api/projects/${project.id}`, { method: 'DELETE' });
    setProjects(current => current.filter(item => item.id !== project.id));
    if (selectedProjectId === project.id) { setSelectedProjectId(null); setActiveChatId(null); }
  };
  const deleteProfile = async profile => {
    if (!profile || deletingServer) return;
    setDeletingServer(true);
    const removedProjectIds = new Set(projects.filter(project => project.serverId === profile.id).map(project => project.id));
    try {
      await api(`/api/profiles/${profile.id}`, { method: 'DELETE' });
      for (const session of sessions.filter(item => item.profileId === profile.id)) {
        try { socketsRef.current.get(session.id)?.close(); } catch { /* Session is closing. */ }
        socketsRef.current.delete(session.id); terminalsRef.current.delete(session.id); outputBuffersRef.current.delete(session.id);
      }
      sessionsRef.current = sessionsRef.current.filter(item => item.profileId !== profile.id);
      setSessions(current => current.filter(item => item.profileId !== profile.id));
      if (files.projectId && removedProjectIds.has(files.projectId)) closeFilesConnection();
      if (chatProfile?.id === profile.id) {
        try { chatSocketRef.current?.close(); } catch { /* Chat connection is closing. */ }
        chatSocketRef.current = null; chatSocketIdRef.current = null;
        setChatStatus('idle'); setChatBusy(false); setChatActivity('');
      }
      setProfiles(current => current.filter(item => item.id !== profile.id));
      setProjects(current => current.filter(project => project.serverId !== profile.id));
      setChats(current => current.filter(chat => !removedProjectIds.has(chat.projectId)));
      setSelectedProjectId(null); setActiveChatId(null); setActiveSessionId(null); setShowFiles(false);
      setSelectedId(profiles.find(item => item.id !== profile.id)?.id || null);
      setModal(null); setServerToDelete(null); setChatError('');
    } catch (error) {
      setChatError(`Не удалось удалить сервер: ${error.message}`);
      setServerToDelete(null); setModal(null);
    } finally { setDeletingServer(false); }
  };
  const connect = (target = selected, suppliedProxyPassword = null, projectOverride = selectedProject) => {
    if (!target) return;
    const project = projectOverride?.serverId === target.id ? projectOverride : null;
    if (needsProxyPassword(target) && suppliedProxyPassword === null) {
      setProxyPassword('');
      setProxyPrompt({ target, project });
      return;
    }
    const activeCount = sessionsRef.current.filter(session => !['closed', 'error'].includes(session.status)).length;
    if (activeCount >= 5) { setTerminalError('Открыто пять SSH-сессий. Закройте одну, чтобы открыть новую.'); return; }
    setProxyPrompt(null);
    setTerminalError('');
    const id = crypto.randomUUID();
    const row = { id, profileId: target.id, projectId: project?.id || null, title: project?.name || target.name, profile: target, project, status: 'connecting', hasOutput: false };
    const nextSessions = [row, ...sessionsRef.current];
    sessionsRef.current = nextSessions;
    setSessions(nextSessions); setActiveSessionId(id);
    attachSessionSocket(row, 'connect', suppliedProxyPassword || '');
  };
  const submitProxyPassword = event => {
    event.preventDefault();
    const target = proxyPrompt?.target;
    const project = proxyPrompt?.project;
    const password = proxyPassword;
    setProxyPassword('');
    setProxyPrompt(null);
    connect(target, password, project);
  };
  const launchClaude = () => {
    if (activeSession && activeSession.status === 'connected') {
      if (activeSession.profile?.claudeProxy && activeSession.profile.claudeProxyUsername) {
        setClaudeProxyPassword(''); setClaudeProxyPrompt({ profile: activeSession.profile, sessionId: activeSession.id });
        return;
      }
      socketsRef.current.get(activeSession.id)?.send(JSON.stringify({ type: 'launch-claude' }));
      terminalsRef.current.get(activeSession.id)?.terminal.focus();
    }
  };
  const submitClaudeProxyPassword = event => {
    event.preventDefault();
    const sessionId = claudeProxyPrompt?.sessionId;
    const socket = sessionId ? socketsRef.current.get(sessionId) : null;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'launch-claude', claudeProxyPassword }));
    setClaudeProxyPassword(''); setClaudeProxyPrompt(null); if (sessionId) terminalsRef.current.get(sessionId)?.terminal.focus();
  };
  const sendFileRequest = (action, path, extra = {}) => {
    const socket = fileSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) { setFiles(current => ({ ...current, error: 'Файловое подключение закрыто. Подключитесь снова.' })); return null; }
    const id = String(++fileRequestRef.current);
    filePendingRef.current.set(id, { action, path, ...extra });
    socket.send(JSON.stringify({ type: 'request', id, action, path, ...extra }));
    return id;
  };
  const startFilesConnection = (project, proxyPasswordValue = '') => {
    const profile = profiles.find(item => item.id === project?.serverId);
    if (!project || !profile) return;
    try { fileSocketRef.current?.close(); } catch { /* Previous file connection is closing. */ }
    filePendingRef.current.clear();
    setFiles({ status: 'connecting', projectId: project.id, project, root: '', currentPath: '', entries: [], selectedPath: null, content: '', savedContent: '', binary: false, error: '', truncated: false, isNewFile: false, loadingFile: false, savingFile: false });
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/ws/files`);
    fileSocketRef.current = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: 'connect', profileId: profile.id, projectId: project.id, proxyPassword: proxyPasswordValue }));
    socket.onmessage = event => {
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'auth-required') {
        setFilePassword(''); setFilePrompt({ kind: message.kind, project, profile, prompt: message.prompt });
      } else if (message.type === 'ready') {
        setFiles(current => ({ ...current, status: 'connected', root: message.root, error: '' }));
        sendFileRequest('list', '');
      } else if (message.type === 'result') {
        const pending = filePendingRef.current.get(String(message.id));
        filePendingRef.current.delete(String(message.id));
        if (message.action === 'list') setFiles(current => ({ ...current, status: 'connected', currentPath: message.path, entries: message.entries || [], truncated: Boolean(message.truncated), error: '' }));
        else if (message.action === 'read') setFiles(current => ({ ...current, selectedPath: message.path, content: message.binary ? '' : message.text || '', savedContent: message.binary ? '' : message.text || '', binary: Boolean(message.binary), isNewFile: false, loadingFile: false, error: '' }));
        else if (message.action === 'write') { setFiles(current => ({ ...current, savedContent: pending?.content ?? current.content, isNewFile: false, savingFile: false, error: 'Изменения сохранены.' })); sendFileRequest('list', message.path.split('/').slice(0, -1).join('/')); }
        else if (message.action === 'mkdir') { setFiles(current => ({ ...current, error: 'Папка создана.' })); sendFileRequest('list', message.path.split('/').slice(0, -1).join('/')); }
        else if (message.action === 'error') setFiles(current => ({ ...current, loadingFile: false, savingFile: false, error: message.message || 'Не удалось выполнить операцию.' }));
      } else if (message.type === 'error') setFiles(current => ({ ...current, status: 'error', loadingFile: false, savingFile: false, error: message.message }));
      else if (message.type === 'closed') setFiles(current => ({ ...current, status: 'disconnected', error: current.error || 'Соединение с файловой системой закрыто.' }));
    };
    socket.onerror = () => setFiles(current => ({ ...current, status: 'error', loadingFile: false, savingFile: false, error: 'Не удалось открыть файловое SSH-подключение.' }));
    socket.onclose = () => {
      if (fileSocketRef.current === socket) {
        fileSocketRef.current = null;
        setFiles(current => ['connected', 'connecting'].includes(current.status) ? { ...current, status: 'disconnected' } : current);
      }
    };
  };
  const closeFilesConnection = () => {
    const socket = fileSocketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'disconnect' }));
    fileSocketRef.current = null;
    try { socket?.close(); } catch { /* File transport is closing. */ }
    setFiles(current => ({ ...current, status: 'disconnected' }));
  };
  const openFiles = project => {
    if (!project) return;
    selectProject(project);
    if (files.projectId === project.id && ['connected', 'connecting'].includes(files.status)) return;
    const profile = profiles.find(item => item.id === project.serverId);
    if (!profile) return;
    if (needsProxyPassword(profile)) {
      setFilePassword(''); setFilePrompt({ kind: 'proxy', project, profile });
    } else startFilesConnection(project);
  };
  const submitFilePassword = event => {
    event.preventDefault();
    const prompt = filePrompt;
    const password = filePassword;
    setFilePassword(''); setFilePrompt(null);
    if (!prompt) return;
    if (prompt.kind === 'ssh') {
      if (fileSocketRef.current?.readyState === WebSocket.OPEN) fileSocketRef.current.send(JSON.stringify({ type: 'auth', password }));
    } else startFilesConnection(prompt.project, password);
  };
  const navigateFiles = path => {
    setFiles(current => ({ ...current, selectedPath: null, content: '', savedContent: '', binary: false, loadingFile: false, error: '' }));
    sendFileRequest('list', path);
  };
  const readRemoteFile = path => {
    setFiles(current => ({ ...current, selectedPath: path, content: '', savedContent: '', binary: false, isNewFile: false, loadingFile: true, error: '' }));
    sendFileRequest('read', path);
  };
  const createRemoteEntry = kind => {
    const name = newEntryName.trim();
    if (!name || name === '.' || name === '..' || /[\/\0\r\n]/.test(name)) { setFiles(current => ({ ...current, error: 'Введите имя без слешей и переводов строки.' })); return; }
    const path = [files.currentPath, name].filter(Boolean).join('/');
    setNewEntryName('');
    if (kind === 'file') setFiles(current => ({ ...current, selectedPath: path, content: '', savedContent: '', binary: false, isNewFile: true, loadingFile: false, error: '' }));
    else sendFileRequest('mkdir', path);
  };
  const saveRemoteFile = () => {
    if (!files.selectedPath || files.binary) return;
    const content = files.content;
    setFiles(current => ({ ...current, savingFile: true, error: '' }));
    const id = sendFileRequest('write', files.selectedPath, { content: encodeTextBase64(content), createOnly: files.isNewFile });
    if (id) filePendingRef.current.set(id, { action: 'write', path: files.selectedPath, content });
    else setFiles(current => ({ ...current, savingFile: false }));
  };

  const startAuthProxy = profile => {
    if (!profile || setupAuthProxySocketRef.current?.readyState === WebSocket.OPEN) return;
    setSetupAuthProxyPort(null); setSetupClaudeProxyPort(null); setSetupAuthProxyStatus('connecting');
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/ws/auth-proxy`);
    setupAuthProxySocketRef.current = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: 'start', profileId: profile.id, proxyPassword: setupProxyPasswordRef.current || '' }));
    socket.onmessage = event => {
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'ready') { setSetupAuthProxyPort(Number(message.port)); setSetupClaudeProxyPort(Number(message.claudeProxyPort) || null); setSetupAuthProxyStatus('ready'); }
      else if (message.type === 'auth-required') { setSetupAuthPrompt({ kind: 'ssh', source: 'authProxy', prompt: message.prompt || 'Пароль SSH' }); setSetupAuthPassword(''); }
      else if (message.type === 'error') { setSetupAuthProxyStatus('error'); setSetupState(current => current ? { ...current, error: message.message } : current); }
      else if (message.type === 'closed') { setSetupAuthProxyStatus('closed'); setSetupAuthProxyPort(null); setSetupClaudeProxyPort(null); }
    };
    socket.onerror = () => { setSetupAuthProxyStatus('error'); setSetupState(current => current ? { ...current, error: 'Не удалось создать SSH-туннель для страницы входа.' } : current); };
  };

  const connectSetup = (profile, phase, proxyPassword = '') => {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/ws/setup`);
    setupSocketRef.current = socket;
    setupProfileRef.current = profile;
    setupProxyPasswordRef.current = proxyPassword;
    setSetupState({ profile, phase, status: 'connecting', output: '' });
    setSetupAuthUrl(''); setSetupInput(''); setSetupAuthPrompt(null); setSetupAuthPassword('');
    socket.onopen = () => socket.send(JSON.stringify({ type: 'start', profileId: profile.id, phase, proxyPassword }));
    socket.onmessage = event => {
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'phase') setSetupState(current => current ? { ...current, phase: message.phase, status: message.phase === 'install' ? 'installing' : 'authenticating' } : current);
      else if (message.type === 'output') {
        setSetupState(current => current ? { ...current, output: `${current.output || ''}${message.data}`.slice(-80000) } : current);
        if (message.data.includes('NIMBUS_STEP:checking')) setSetupState(current => current ? { ...current, stepLabel: 'Проверяем и устанавливаем системные зависимости…' } : current);
        if (message.data.includes('NIMBUS_STEP:installing-claude')) setSetupState(current => current ? { ...current, stepLabel: 'Устанавливаем Claude Code…' } : current);
        if (message.data.includes('NIMBUS_STEP:anthropic-login')) setSetupState(current => current ? { ...current, stepLabel: 'Ожидаем вход через Anthropic…' } : current);
      } else if (message.type === 'auth-required') {
        setSetupAuthPrompt({ kind: message.kind, source: 'setup', prompt: message.prompt || 'Введите пароль' });
        setSetupAuthPassword('');
      } else if (message.type === 'auth-url') { setSetupAuthUrl(message.url); startAuthProxy(profile); }
      else if (message.type === 'installed') {
        if (message.profile) setProfiles(current => current.map(item => item.id === message.profile.id ? message.profile : item));
        setSetupState(current => current ? { ...current, phase: 'login', status: 'authenticating', stepLabel: 'Claude Code установлен. Запускаем вход…' } : current);
        socket.send(JSON.stringify({ type: 'login', proxyPassword: setupProxyPasswordRef.current || '' }));
      } else if (message.type === 'authenticated') {
        if (message.profile) setProfiles(current => current.map(item => item.id === message.profile.id ? message.profile : item));
        setupProxyPasswordRef.current = ''; setupClaudeProxyPasswordRef.current = '';
        try { setupAuthProxySocketRef.current?.send(JSON.stringify({ type: 'cancel' })); setupAuthProxySocketRef.current?.close(); } catch { /* Auth tunnel is closing. */ }
        setupAuthProxySocketRef.current = null; setSetupAuthProxyPort(null); setSetupClaudeProxyPort(null); setSetupAuthProxyStatus('closed');
        void window.nimbusDesktop?.closeAuthBrowser?.();
        setSetupAuthUrl(''); setSetupAuthPrompt(null);
        setSetupState(current => current ? { ...current, status: 'complete', phase: 'complete', stepLabel: 'Сервер готов к работе с Claude Code.' } : current);
      } else if (message.type === 'exit') {
        setupProxyPasswordRef.current = ''; setupClaudeProxyPasswordRef.current = '';
        setSetupState(current => current ? { ...current, status: 'error', error: message.message, stepLabel: message.message } : current);
      } else if (message.type === 'error') setSetupState(current => current ? { ...current, status: 'error', error: message.message, stepLabel: message.message } : current);
      else if (message.type === 'cancelled') setSetupState(current => current ? { ...current, status: 'cancelled' } : current);
    };
    socket.onerror = () => setSetupState(current => current ? { ...current, status: 'error', error: 'Не удалось открыть SSH-подключение для настройки.', stepLabel: 'Не удалось подключиться.' } : current);
    socket.onclose = () => {
      if (setupSocketRef.current === socket) {
        setupSocketRef.current = null;
        setSetupState(current => current && ['connecting', 'installing', 'authenticating'].includes(current.status) ? { ...current, status: 'disconnected', stepLabel: 'Соединение закрыто.' } : current);
      }
    };
  };

  const startServerSetup = (profile = selected, phase = 'install') => {
    if (!profile) { setModal({}); return; }
    try { setupSocketRef.current?.close(); } catch { /* Previous setup connection is closing. */ }
    try { setupAuthProxySocketRef.current?.close(); } catch { /* Previous auth tunnel is closing. */ }
    void window.nimbusDesktop?.closeAuthBrowser?.();
    setupSocketRef.current = null; setupAuthProxySocketRef.current = null;
    setupProxyPasswordRef.current = ''; setupClaudeProxyPasswordRef.current = '';
    setSetupAuthProxyPort(null); setSetupClaudeProxyPort(null); setSetupAuthProxyStatus('idle'); setSetupAuthUrl(''); setSetupAuthPrompt(null); setSetupCredentialsPrompt(null);
    setChatError('');
    if (phase === 'login' && !profile.claudeInstalled) phase = 'install';
    setSetupState({ profile, phase, status: 'connecting', output: '', stepLabel: phase === 'install' ? 'Подготавливаем SSH-подключение…' : 'Открываем официальный вход Claude Code…' });
    if (needsProxyPassword(profile)) {
      setSetupCredentialsPrompt({ profile, phase });
    } else connectSetup(profile, phase);
  };

  const submitSetupCredentials = event => {
    event.preventDefault();
    const prompt = setupCredentialsPrompt;
    if (!prompt) return;
    const password = setupAuthPassword;
    setSetupAuthPassword(''); setSetupCredentialsPrompt(null);
    connectSetup(prompt.profile, prompt.phase, password);
  };

  const submitSetupAuth = event => {
    event.preventDefault();
    if (!setupAuthPassword || !setupAuthPrompt) return;
    const socket = setupAuthPrompt.source === 'authProxy' ? setupAuthProxySocketRef.current : setupSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (setupAuthPrompt.kind === 'claude-proxy') setupClaudeProxyPasswordRef.current = setupAuthPassword;
    socket.send(JSON.stringify({ type: 'auth', password: setupAuthPassword }));
    setSetupAuthPassword(''); setSetupAuthPrompt(null);
  };

  const sendSetupInput = event => {
    event?.preventDefault();
    const text = setupInput;
    if (!text || setupSocketRef.current?.readyState !== WebSocket.OPEN) return;
    setupSocketRef.current.send(JSON.stringify({ type: 'input', data: `${text}\r` }));
    setSetupInput('');
  };

  const sendSetupKey = key => {
    if (setupSocketRef.current?.readyState === WebSocket.OPEN) setupSocketRef.current.send(JSON.stringify({ type: 'input', data: key }));
  };

  const openAnthropicSignIn = async () => {
    if (!setupAuthUrl) return;
    if (setupState?.profile?.claudeProxy ? !setupClaudeProxyPort : !setupAuthProxyPort) { setSetupState(current => current ? { ...current, error: 'Дождитесь установки SSH-туннеля для окна входа.' } : current); return; }
    try {
      if (!window.nimbusDesktop?.openAuthBrowser) throw new Error('Защищённое окно входа доступно в приложении Nimbus для Mac.');
      if (setupState?.profile?.claudeProxyUsername && !setupClaudeProxyPasswordRef.current) throw new Error('Сначала введите пароль исходящего прокси в окне настройки сервера.');
      await window.nimbusDesktop.openAuthBrowser(setupAuthUrl, setupAuthProxyPort, setupClaudeProxyPort, setupState?.profile?.claudeProxyUsername || '', setupClaudeProxyPasswordRef.current || '');
    } catch (error) { setSetupState(current => current ? { ...current, error: error.message } : current); }
  };

  const cancelServerSetup = () => {
    try { if (setupSocketRef.current?.readyState === WebSocket.OPEN) setupSocketRef.current.send(JSON.stringify({ type: 'cancel' })); setupSocketRef.current?.close(); } catch { /* Setup transport is closing. */ }
    try { if (setupAuthProxySocketRef.current?.readyState === WebSocket.OPEN) setupAuthProxySocketRef.current.send(JSON.stringify({ type: 'cancel' })); setupAuthProxySocketRef.current?.close(); } catch { /* Auth tunnel is closing. */ }
    void window.nimbusDesktop?.closeAuthBrowser?.();
    setupSocketRef.current = null; setupProxyPasswordRef.current = ''; setupClaudeProxyPasswordRef.current = '';
    setupAuthProxySocketRef.current = null; setSetupAuthProxyPort(null); setSetupClaudeProxyPort(null); setSetupAuthProxyStatus('idle');
    setSetupCredentialsPrompt(null); setSetupAuthPrompt(null); setSetupAuthPassword(''); setSetupAuthUrl(''); setSetupInput(''); setSetupState(null);
  };

  const updateChat = (id, updater) => setChats(current => current.map(chat => chat.id === id
    ? { ...chat, ...(typeof updater === 'function' ? updater(chat) : updater) }
    : chat));

  const createChat = async (project = selectedProject) => {
    try {
      const chat = await api('/api/chats', { method: 'POST', body: JSON.stringify({ projectId: project?.id || null, model: defaultModel }) });
      try { chatSocketRef.current?.close(); } catch { /* Previous conversation is detaching. */ }
      chatSocketRef.current = null;
      chatSocketIdRef.current = null;
      const initializedChat = { ...chat, messages: chat.messages || [] };
      setChats(current => [initializedChat, ...current]);
      setSelectedProjectId(project?.id || null); if (project?.serverId) setSelectedId(project.serverId); setActiveChatId(chat.id);
      setChatStatus('idle'); setChatError(''); setChatActivity(''); setChatBusy(false);
      setShowFiles(false);
      return initializedChat;
    } catch (error) { setChatError(error.message); return null; }
  };

  const openChat = chat => {
    if (!chat) return;
    if (chatSocketIdRef.current && chatSocketIdRef.current !== chat.id) {
      try { chatSocketRef.current?.close(); } catch { /* Previous conversation is detaching. */ }
      chatSocketRef.current = null; chatSocketIdRef.current = null;
      setChatBusy(false); setChatActivity('');
    }
    const linkedProject = projects.find(project => project.id === chat.projectId);
    const normalizedChat = linkedProject ? chat : { ...chat, projectId: null, profileId: null };
    if (!linkedProject && chat.projectId) setChats(current => current.map(item => item.id === chat.id ? normalizedChat : item));
    setActiveChatId(chat.id); setSelectedProjectId(linkedProject?.id || null); setSelectedId(normalizedChat.profileId || null);
    setChatStatus(chatSocketIdRef.current === chat.id ? 'connected' : 'idle');
    setChatError(''); setShowFiles(false);
  };

  const dispatchChatPrompt = (chat, text, images = []) => {
    const socket = chatSocketRef.current;
    if (!chat || socket?.readyState !== WebSocket.OPEN || chatSocketIdRef.current !== chat.id) return;

    const userMessageId = crypto.randomUUID();
    const assistantMessageId = crypto.randomUUID();
    const createdAt = Date.now();
    const title = chat.title === 'Новый чат' ? text.replace(/\s+/g, ' ').trim().slice(0, 72) : chat.title;

    updateChat(chat.id, current => ({
      title, updatedAt: createdAt,
      messages: [...(current.messages || []),
        { id: userMessageId, role: 'user', content: text, attachments: images.map(({name, dataUrl}) => ({name, dataUrl})), status: 'complete', createdAt },
        { id: assistantMessageId, role: 'assistant', content: '', status: 'streaming', createdAt }]
    }));
    setChatBusy(true); setChatActivity(''); setChatError(''); setRetryableTurn(null);
    socket.send(JSON.stringify({
      type: 'prompt', text, images, userMessageId, assistantMessageId, turnId: crypto.randomUUID(),
      model: chat.model || defaultModel, permissionMode: chat.permissionMode || 'auto'
    }));
  };

  const connectChat = (chat, firstPrompt, credentials = {}) => {
    const project = projects.find(item => item.id === chat.projectId);
    const profile = profiles.find(item => item.id === chat.profileId) || profiles.find(item => item.id === project?.serverId);
    if (project && project.mode !== 'local' && !profile) { setChatError('У этого проекта нет сохранённого сервера. Проверьте настройки проекта.'); return; }
    try { chatSocketRef.current?.close(); } catch { /* Previous chat connection is closing. */ }
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/ws/chat`);
    chatSocketRef.current = socket; chatSocketIdRef.current = chat.id;
    pendingChatPromptRef.current = firstPrompt ? { chatId: chat.id, text: firstPrompt.text || '', images: firstPrompt.images || [] } : null;
    setChatStatus('connecting'); setChatBusy(Boolean(firstPrompt)); setChatError(''); setChatActivity(!project ? 'Подключаем Nimbus…' : project.mode === 'local' ? 'Подключаем локальный проект…' : 'Подключаемся к серверу…');
    socket.onopen = () => socket.send(JSON.stringify({
      type: 'connect', chatId: chat.id,
      proxyPassword: credentials.proxyPassword || '',
      claudeProxyPassword: credentials.claudeProxyPassword || ''
    }));
    socket.onmessage = event => {
      if (chatSocketRef.current !== socket) return;
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'ready') {
        setChatStatus('connected'); setChatActivity('');
        if (typeof message.model === 'string') updateChat(chat.id, { model: message.model });
        if (message.busy) setChatBusy(true);
        const queued = pendingChatPromptRef.current;
        if (queued?.chatId === chat.id) {
          pendingChatPromptRef.current = null;
          const queuedChat = chats.find(item => item.id === chat.id) || chat;
          dispatchChatPrompt(typeof message.model === 'string' ? { ...queuedChat, model: message.model } : queuedChat, queued.text, queued.images);
        }
      } else if (message.type === 'session') {
        updateChat(chat.id, { remoteSessionId: message.sessionId, model: chat.model || 'sonnet' });
      } else if (message.type === 'turn-start') {
        setChatBusy(true); setChatActivity('');
        if (message.title) updateChat(chat.id, { title: message.title });
      } else if (message.type === 'delta') {
        setChatActivity('');
        updateChat(chat.id, current => ({ messages: (current.messages || []).map(item => item.id === message.messageId ? { ...item, content: `${item.content || ''}${message.text}`, status: 'streaming' } : item), updatedAt: Date.now() }));
      } else if (message.type === 'image') {
        updateChat(chat.id, current => ({ messages: (current.messages || []).map(item => item.id === message.messageId ? { ...item, attachments: [...(item.attachments || []), message.image] } : item), updatedAt: Date.now() }));
      } else if (message.type === 'progress') {
        updateChat(chat.id, current => ({
          messages: (current.messages || []).map(item => item.id === message.messageId
            ? { ...item, activity: mergeActivity(item.activity, message.event) } : item),
          updatedAt: Date.now()
        }));
      } else if (message.type === 'activity') {
        const labels = { Read: 'Читает файл', Edit: 'Изменяет файл', Write: 'Создаёт файл', Bash: 'Выполняет команду', Glob: 'Ищет файлы', Grep: 'Ищет в коде', Task: 'Исследует задачу', WebSearch: 'Ищет в интернете', web_search: 'Ищет в интернете', WebFetch: 'Открывает страницу', web_fetch: 'Читает страницу', TodoWrite: 'Обновляет план', update_plan: 'Обновляет план работы', list_files: 'Изучает структуру проекта', find_files: 'Ищет файлы проекта', read_instructions: 'Читает правила проекта', read_file: 'Читает файл проекта', search_files: 'Ищет в коде', git_status: 'Проверяет изменения Git', git_diff: 'Проверяет diff файла', edit_file: 'Точечно изменяет файл', write_file: 'Изменяет файл проекта', run_command: 'Запускает команду', context_compaction: 'Сжимает историю чата для продолжения', continue_generation: 'Продолжает длинный ответ' };
        setChatActivity(labels[message.tool] || `Работает: ${message.tool || 'инструмент'}`);
      } else if (message.type === 'memory-stored') {
        updateChat(chat.id, current => ({
          messages: [...(current.messages || []), {
            id: `memory-${crypto.randomUUID()}`,
            role: 'system',
            type: 'memory-notification',
            scope: message.scope,
            fact: message.fact,
            updated: message.updated,
            createdAt: Date.now(),
            status: 'complete'
          }],
          updatedAt: Date.now()
        }));
      } else if (message.type === 'plan') {
        updateChat(chat.id, { plan: Array.isArray(message.plan) ? message.plan : [] });
      } else if (message.type === 'context-summary' || message.type === 'context-summary-updated') {
        updateChat(chat.id, { contextSummary: message.summary, contextSummaryMeta: message.meta || null });
        setContextSummarySaving(false);
        setContextSummaryError('');
      } else if (message.type === 'approval-required') {
        setToolApproval({ approvalId: message.approvalId, input: message.input || {}, kind: message.kind || 'command', label: message.label || '', remote: Boolean(message.remote), target: message.target || '' });
        setChatActivity('Ожидает вашего подтверждения');
      } else if (message.type === 'status' || message.type === 'notice') {
        setChatActivity(message.text || 'Claude Code выполняет запрос…');
      } else if (message.type === 'result') {
        updateChat(chat.id, current => ({ messages: (current.messages || []).map(item => item.id === message.messageId ? { ...item, metadata: { costUsd: message.costUsd, durationMs: message.durationMs, usage: message.usage, stopReason: message.stopReason } } : item) }));
      } else if (message.type === 'done') {
        setChatBusy(false); setChatActivity(''); setChatStatus('connected');
        updateChat(chat.id, current => ({ remoteSessionId: message.sessionId || current.remoteSessionId, updatedAt: Date.now(), messages: (current.messages || []).map(item => item.id === message.messageId && item.status === 'streaming' ? { ...item, status: 'complete' } : item) }));
        api('/api/account/status').then(payload => { if (payload.user) setAccount(payload.user); }).catch(() => {});
      } else if (message.type === 'auth-required') {
        setChatAuthPassword(''); setChatAuthPrompt({ chatId: chat.id, prompt: message.prompt || 'Пароль SSH' });
      } else if (message.type === 'error') {
        setChatError(message.message || 'Не удалось выполнить запрос.'); setChatBusy(false); setChatActivity(''); setChatStatus('error');
        setRetryableTurn(message.retryable === true && message.billingStatus === 'released'
          ? { chatId: chat.id, userMessageId: message.userMessageId, assistantMessageId: message.messageId }
          : null);
        if (!project || project.mode === 'local' || project.mode === 'remote') api('/api/account/status').then(payload => { if (payload.user) setAccount(payload.user); }).catch(() => {});
        if (message.messageId) updateChat(chat.id, current => ({ messages: (current.messages || []).map(item => item.id === message.messageId ? { ...item, status: item.content ? 'incomplete' : 'error' } : item) }));
      } else if (message.type === 'connection-closed') {
        setChatStatus('disconnected'); setChatBusy(false); setChatActivity('');
      } else if (message.type === 'replaced') {
        setChatStatus('disconnected'); setChatBusy(false); setChatActivity(''); socket.close();
      }
    };
    socket.onerror = () => { if (chatSocketRef.current !== socket) return; setChatStatus('error'); setChatError(!project || project.mode === 'local' ? 'Не удалось подключить Nimbus.' : 'Не удалось открыть зашифрованное SSH-подключение.'); setChatBusy(false); };
    socket.onclose = () => {
      if (chatSocketRef.current === socket) {
        chatSocketRef.current = null; chatSocketIdRef.current = null;
        setChatStatus(current => current === 'connecting' || current === 'connected' ? 'disconnected' : current);
        setChatBusy(false); setChatActivity('');
      }
    };
  };

  const retryChatTurn = () => {
    const socket = chatSocketRef.current;
    if (!retryableTurn || retryableTurn.chatId !== activeChatId || socket?.readyState !== WebSocket.OPEN || chatSocketIdRef.current !== activeChatId) return;
    updateChat(activeChatId, current => ({ messages: (current.messages || []).map(item => item.id === retryableTurn.assistantMessageId ? { ...item, content: '', status: 'streaming' } : item) }));
    setRetryableTurn(null); setChatError(''); setChatBusy(true); setChatActivity('Повторяем запрос…'); setChatStatus('connected');
    socket.send(JSON.stringify({ type: 'retry', userMessageId: retryableTurn.userMessageId, assistantMessageId: retryableTurn.assistantMessageId }));
  };

  const refreshAccountConnection = async () => {
    setAccountConnectionStatus('checking');
    try { await window.nimbusDesktop?.refreshSession?.(); } catch { /* Keep the cached account visible while offline. */ }
    try {
      const payload = await api('/api/account/status');
      setAccount(payload.user || null);
      setAccountConnectionStatus(payload.status || (payload.user ? 'online' : 'signed_out'));
      if (!payload.user && payload.status !== 'offline') await window.nimbusDesktop?.logout?.().catch(() => {});
    } catch {
      setAccountConnectionStatus('offline');
    }
  };

  const saveContextSummary = () => {
    const socket = chatSocketRef.current;
    const summary = contextSummaryDraft.trim();
    if (!summary || summary.length > 12_000) { setContextSummaryError('Введите выжимку длиной до 12 000 символов.'); return; }
    if (socket?.readyState !== WebSocket.OPEN || chatSocketIdRef.current !== activeChatId) { setContextSummaryError('Сначала подключитесь к этому чату.'); return; }
    setContextSummarySaving(true); setContextSummaryError('');
    socket.send(JSON.stringify({ type: 'set-context-summary', summary }));
  };

  const submitChat = async event => {
    event?.preventDefault();
    const text = chatInput.trim();
    const images = chatImages;
    if ((!text && !images.length) || chatBusy || chatNeedsDetail) return;
    const promptText = text || 'Проанализируй изображение.';

    // Clear input immediately after capturing values
    setChatInput('');
    setChatImages([]);

    if (selectedProject || gatewayChat) {
      if (!gatewayConfigured || (!ownerBalanceCheckDisabled && Number(account?.balance?.amountKopecks) <= 0)) { setAccountModal(true); return; }

      let chat = activeChat;
      if (!chat || (selectedProject ? chat.projectId !== selectedProject.id : chat.projectId)) {
        chat = await createChat(selectedProject || null);
        if (!chat) return;
      }

      if (selectedProject?.mode === 'remote') {
        const socket = chatSocketRef.current;
        if (chatSocketIdRef.current === chat.id && socket?.readyState === WebSocket.OPEN) {
          dispatchChatPrompt(chat, promptText, images);
          return;
        }
        if (chatSocketIdRef.current === chat.id && socket?.readyState === WebSocket.CONNECTING) {
          pendingChatPromptRef.current = { chatId: chat.id, text: promptText, images };
          setChatBusy(true);
          setChatActivity('Подключаемся к серверу по SSH…');
          return;
        }
        const profile = profiles.find(item => item.id === chat.profileId) || profiles.find(item => item.id === selectedProject.serverId);
        if (!profile) { setChatError('У проекта не найден сервер. Измените настройки проекта.'); return; }
        if (needsProxyPassword(profile)) {
          setChatCredentialsPrompt({ chat, text: promptText, images, profile });
          setChatCredentials({ proxyPassword: '', claudeProxyPassword: '' });
          return;
        }
        connectChat(chat, { text: promptText, images });
        return;
      }

      const socket = chatSocketRef.current;
      if (chatSocketIdRef.current === chat.id && socket?.readyState === WebSocket.OPEN) {
        dispatchChatPrompt(chat, promptText, images);
      } else {
        connectChat(chat, { text: promptText, images });
      }
      return;
    }
    setChatError('Сначала создайте проект или чат без проекта.');
  };

  const approveTool = approved => {
    const approval = toolApproval;
    if (!approval) return;
    const socket = chatSocketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'tool-approval', approvalId: approval.approvalId, approved }));
    setToolApproval(null);
    setChatActivity(approved ? 'Выполняем команду…' : 'Команда отклонена');
  };

  const submitChatCredentials = event => {
    event.preventDefault();
    if (!chatCredentialsPrompt) return;
    const { chat, text, images } = chatCredentialsPrompt;
    const credentials = { ...chatCredentials };
    setChatCredentialsPrompt(null); setChatCredentials({ proxyPassword: '', claudeProxyPassword: '' });
    connectChat(chat, { text, images }, credentials);
  };

  const submitChatAuth = event => {
    event.preventDefault();
    if (!chatAuthPassword || chatSocketRef.current?.readyState !== WebSocket.OPEN) return;
    chatSocketRef.current.send(JSON.stringify({ type: 'auth', password: chatAuthPassword }));
    setChatAuthPassword(''); setChatAuthPrompt(null);
  };

  const stopChat = () => {
    if (chatSocketRef.current?.readyState === WebSocket.OPEN) chatSocketRef.current.send(JSON.stringify({ type: 'stop' }));
    setChatActivity('Останавливаем ответ…');
  };

  const saveChatSetting = async (key, value) => {
    if (!activeChat) return;
    updateChat(activeChat.id, { [key]: value });
    try { await api(`/api/chats/${activeChat.id}`, { method: 'PUT', body: JSON.stringify({ [key]: value }) }); }
    catch (error) { setChatError(error.message); }
  };

  const deleteChat = async chat => {
    await api(`/api/chats/${chat.id}`, { method: 'DELETE' });
    if (chatSocketIdRef.current === chat.id) { try { chatSocketRef.current?.close(); } catch { /* Deleted chat transport is closing. */ } chatSocketRef.current = null; chatSocketIdRef.current = null; }
    setChats(current => current.filter(item => item.id !== chat.id));
    if (activeChatId === chat.id) setActiveChatId(null);
    setChatToDelete(null); setChatBusy(false); setChatStatus('idle');
  };

  const navigateSidebar = section => {
    const sidebar = document.querySelector('.sidebar-scroll');
    if (section === 'workspace') {
      sidebar?.scrollTo({ top: 0, behavior: 'smooth' });
      setActiveRailSection(section);
      return;
    }
    const target = document.getElementById(`${section}-section`);
    if (!sidebar || !target) return;
    const top = sidebar.scrollTop + target.getBoundingClientRect().top - sidebar.getBoundingClientRect().top;
    sidebar.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    setActiveRailSection(section);
  };

  if (isEmailVerificationPath(window.location.pathname)) return <EmailVerificationScreen Logo={NimbusLogo}/>;
  if (isPasswordResetPath(window.location.pathname)) return <PasswordResetScreen Logo={NimbusLogo}/>;
  if (!accountChecked) return <main className="account-loading"><span className="spinner"/>Проверяем аккаунт Nimbus…</main>;
  if (!account && accountConnectionStatus === 'offline') return <main className="account-loading account-offline-start"><NimbusLogo/><h1>Нет связи с Nimbus API</h1><p>Сохранённая сессия не удалена. Проверьте интернет и попробуйте подключиться снова.</p><button className="button button-primary" onClick={() => void refreshAccountConnection()}>Переподключить</button></main>;
  if (!account) return <NimbusLogin onAuthenticated={user => { setAccount(user); setAccountConnectionStatus('online'); setChatError(''); }}/>;
  if (loading) return <main className="account-loading"><span className="spinner"/>Загружаем рабочее пространство…</main>;

  return <div className="app-shell chat-shell">
    <WindowControls />
    <nav className="app-rail" aria-label="Основная навигация">
      <button className="rail-brand" aria-label="Nimbus Console"><NimbusLogo /></button>
      <div className="rail-nav-group">
        <button className={`rail-nav-button ${activeRailSection === 'workspace' ? 'rail-nav-active' : ''}`} aria-label="Рабочее пространство" title="Рабочее пространство" onClick={() => navigateSidebar('workspace')}><Icon name="home" size={19}/></button>
        <button className={`rail-nav-button ${activeRailSection === 'projects' ? 'rail-nav-active' : ''}`} aria-label="Проекты" title="Проекты" onClick={() => navigateSidebar('projects')}><Icon name="folderOpen" size={19}/></button>
        <button className={`rail-nav-button ${activeRailSection === 'chats' ? 'rail-nav-active' : ''}`} aria-label="Чаты" title="Чаты" onClick={() => navigateSidebar('chats')}><Icon name="message" size={19}/></button>
        <button className={`rail-nav-button ${activeRailSection === 'servers' ? 'rail-nav-active' : ''}`} aria-label="Серверы" title="Серверы" onClick={() => navigateSidebar('servers')}><Icon name="server" size={19}/></button>
        <button className={`rail-nav-button ${agentRunsOpen ? 'rail-nav-active' : ''}`} aria-label="Субагенты" title="Субагенты" aria-expanded={agentRunsOpen} onClick={() => setAgentRunsOpen(true)}><Icon name="spark" size={19}/></button>
        <button className="rail-nav-button" aria-label={selectedProject ? `Трекер проекта ${selectedProject.name}` : 'Выберите проект для трекера'} title={selectedProject ? `Трекер: ${selectedProject.name}` : 'Сначала выберите проект'} onClick={() => selectedProject && setProgressTrackerProject(selectedProject)} disabled={!selectedProject}><Icon name="target" size={19}/></button>
        <button className="rail-nav-button" aria-label={selectedProject?.mode === 'local' ? `Память проекта ${selectedProject.name}` : 'Память Nimbus'} title={selectedProject?.mode === 'local' ? `Память: ${selectedProject.name}` : 'Память Nimbus'} onClick={() => setMemoryModal({ project: selectedProject })}><Icon name="shield" size={19}/></button>
      </div>
      <div className="rail-bottom-group">
        <button className="rail-nav-button onboarding-help-button" aria-label="Помощь и быстрый старт" title="Помощь и быстрый старт" onClick={() => window.restartOnboardingTour?.()}>?</button>
        <div className="update-menu-wrap rail-update-wrap" ref={updateMenuRef}>
          <button
            className={`rail-update-button ${updateAvailable ? 'update-menu-available' : ''} ${updateChecking ? 'update-menu-checking' : ''}`}
            onClick={event => {
              event.stopPropagation();
              if (!updateChecking) {
                setUpdateMenuOpen(prev => !prev);
              }
            }}
            title={updateChecking ? 'Проверка обновлений...' : updateAvailable ? `Доступна версия ${latestVersion?.version}` : updateCheckError ? 'Проверить обновления повторно' : 'Проверить обновления'}
            aria-label="Обновления приложения"
            aria-expanded={updateMenuOpen}
            disabled={updateChecking}>
            {updateChecking && <svg className="update-spinner" viewBox="0 0 40 40" width="40" height="40">
              <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="2"/>
              <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth="2" strokeDasharray="113" strokeDashoffset="28" strokeLinecap="round"/>
            </svg>}
            <Icon name="refresh" size={14}/>
            {updateAvailable && !updateChecking && <i className="update-indicator" aria-label="Доступно обновление"/>}
          </button>
          {updateMenuOpen && <div className="update-menu rail-update-menu" role="menu">
            <div className="update-menu-heading">
              <strong>Nimbus {CURRENT_VERSION}</strong>
              <small>{updateChecking ? 'Проверяем версии…' : updateAvailable ? `Доступна версия ${latestVersion?.version || 'новее'}` : updateCheckError ? 'Проверка не удалась' : latestVersion ? 'Установлена актуальная версия' : 'Проверим доступность новой версии'}</small>
            </div>
            {updateCheckError && <p className="update-menu-error" role="status">{updateCheckError}</p>}
            {updateAvailable && latestVersion && <button role="menuitem" onClick={() => { setUpdateDialogOpen(true); setUpdateMenuOpen(false); }}>
              <Icon name="download" size={15}/>{inAppUpdaterSupported ? 'Скачать и установить' : 'Скачать обновление'}
            </button>}
            {updateAvailable && latestVersion && <button role="menuitem" onClick={() => { setUpdateDialogOpen(true); setUpdateMenuOpen(false); }}><Icon name="spark" size={15}/>Что нового</button>}
            <button role="menuitem" disabled={updateChecking} onClick={() => { void checkForUpdates(); }}>
              <Icon name="refresh" size={15}/>{updateChecking ? 'Проверяем…' : 'Проверить обновления'}
            </button>
          </div>}
        </div>
        <button className="rail-nav-button rail-bottom-button rail-user-button" aria-label="Аккаунт и настройки" title="Аккаунт и настройки" onClick={() => setAccountModal(true)}>{account.email?.slice(0, 1).toUpperCase() || 'N'}</button>
      </div>
    </nav>
    <aside className="sidebar chat-sidebar">
      <div className="sidebar-scroll">
        <div id="projects-section">
          <ProjectTracker 
            projects={projects}
            selectedProject={selectedProject}
            onProjectSelect={selectProject}
            onCreateProject={() => setProjectModal({ mode: 'local' })}
            onOpenProject={openExistingProject}
            onOpenTracker={project => { if (project?.id != null) setProgressTrackerProject(project); }}
          />
        </div>
        <div id="chats-section" className="workspace-label side-section-title chat-list-title"><span>Чаты</span><button onClick={() => createChat(selectedProject || null)} aria-label="Новый чат" title="Новый чат"><Icon name="plus" size={15}/></button></div>
        <div className="chat-groups-list">
          {projects.map(project => {
            const projectChats = chatsForProject(project.id);
            if (!projectChats.length) return null;
            const isCollapsed = collapsedChatGroups.has(project.id);
            return <section className={`chat-project-group ${selectedProjectId === project.id ? 'chat-project-group-active' : ''} ${isCollapsed ? 'chat-project-group-collapsed' : ''}`} key={project.id}>
              <button className="chat-project-group-title" onClick={() => toggleChatGroup(project.id)} title={project.name}>
                <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} size={12}/>
                <Icon name="folder" size={13}/>
                <span>{project.name}</span>
                <small>{projectChats.length}</small>
              </button>
              {!isCollapsed && <div className="chat-nav-list">
                {projectChats.map(chat => <div key={chat.id} className={`chat-nav-row ${activeChatId === chat.id ? 'chat-nav-row-active' : ''}`}>
                  <button className="chat-nav-button" onClick={() => openChat(chat)} title={chat.title}><Icon name="message" size={14}/><span>{chat.title || 'Новый чат'}</span></button>
                  <button className="chat-nav-delete" aria-label={`Удалить чат ${chat.title}`} onClick={() => setChatToDelete(chat)}><Icon name="close" size={13}/></button>
                </div>)}
              </div>}
            </section>;
          })}
          <section className={`chat-project-group chat-unassigned-group ${!selectedProjectId ? 'chat-project-group-active' : ''}`}>
            <div className="chat-project-group-title chat-project-group-title-row"><button type="button" onClick={() => { setSelectedProjectId(null); setActiveChatId(null); setShowFiles(false); }}><Icon name="message" size={13}/><span>Без проекта</span></button><button className="chat-project-add" type="button" onClick={() => createChat(null)} aria-label="Новый чат без проекта" title="Новый чат без проекта"><Icon name="plus" size={14}/></button></div>
            <div className="chat-nav-list">
              {unassignedChats.map(chat => <div key={chat.id} className={`chat-nav-row ${activeChatId === chat.id ? 'chat-nav-row-active' : ''}`}>
                <button className="chat-nav-button" onClick={() => openChat(chat)} title={chat.title}><Icon name="message" size={14}/><span>{chat.title || 'Новый чат'}</span></button>
                <button className="chat-nav-delete" aria-label={`Удалить чат ${chat.title}`} onClick={() => setChatToDelete(chat)}><Icon name="close" size={13}/></button>
              </div>)}
            </div>
          </section>
          {chatListCursor && <button type="button" className="chat-list-load-more" disabled={chatListLoading} onClick={loadMoreChats}>
            {chatListLoading ? 'Загрузка…' : 'Показать ещё чаты'}
          </button>}
          {!chats.length && <div className="sidebar-empty">Новые чаты будут собраны здесь по проектам.</div>}
        </div>
        <div id="servers-section" className="workspace-label side-section-title server-list-title"><span>Серверы</span><button onClick={() => setModal({})} aria-label="Добавить сервер"><Icon name="plus" size={15}/></button></div>
        <div className="server-nav-list">
          {profiles.map(profile => <button key={profile.id} className={`server-nav ${selected?.id === profile.id ? 'server-nav-selected' : ''}`} onClick={() => selectServer(profile)}>
            <span className={`server-dot ${chatSocketIdRef.current && profile.id === chatProfile?.id && chatStatus === 'connected' ? 'server-dot-live' : profile.claudeInstalled && profile.claudeAuthenticated ? 'server-dot-ready' : ''}`}></span><span className="server-nav-copy"><strong>{profile.name}</strong><small>{profile.host}</small></span>
          </button>)}
        </div>
      </div>
      <div className="sidebar-bottom">
        <button className="toolbar-icon" type="button" onClick={() => setSettingsOpen(true)} title="Настройки приложения" aria-label="Настройки приложения">Настройки</button>
        <button className="sidebar-balance-card" type="button" onClick={() => setAccountModal(true)} aria-label={`${account.role === 'owner' ? 'Баланс APINET' : 'Баланс Nimbus'}: ${accountBalanceLabel(account)}. Открыть аккаунт`}>
          <span className="sidebar-balance-copy"><small>{account.role === 'owner' ? 'Баланс APINET' : 'Баланс Nimbus'}</small><strong>{accountBalanceLabel(account)}</strong></span>
          <span className="sidebar-balance-action">{account.role === 'owner' ? account.balance?.source === 'apinet-disabled' ? 'Аккаунт' : 'Обновить' : 'Подробнее'}<Icon name="chevron" size={13}/></span>
        </button>
      </div>
    </aside>

    <main className="main-content chat-main">
      {selectedProject && <div className="workspace-quick-actions">
        <button type="button" className={`toolbar-icon project-files-toggle ${showFiles ? 'toolbar-icon-active' : ''}`} onClick={event => { event.stopPropagation(); setShowFiles(value => !value); }} title="Показать или скрыть дерево файлов проекта" aria-label="Файлы проекта" aria-expanded={showFiles} aria-controls="project-files-drawer"><Icon name="file" size={17}/><span>Файлы</span></button>
        {selectedProject.mode === 'remote' && selected && <button className="toolbar-icon server-settings-button" onClick={() => setModal(selected)} title="Настройки сервера" aria-label="Настройки сервера"><Icon name="route" size={16}/></button>}
      </div>}
      <div className="chat-workspace">
        <section className="chat-column">
          {account && accountConnectionStatus === 'offline' && <div className="account-offline-banner" role="status"><span>Нет связи с Nimbus API. История чатов и локальные файлы остаются на этом Mac.</span><button onClick={() => void refreshAccountConnection()}>Переподключить</button></div>}
          {account && accountConnectionStatus === 'checking' && accountChecked && <div className="account-offline-banner account-reconnecting-banner" role="status"><span>Проверяем связь с Nimbus…</span></div>}
          {chatError && <div className="chat-error-banner" role="alert"><span>{chatError}</span><div className="chat-error-actions">{retryableTurn?.chatId === activeChatId && <button className="chat-retry-button" onClick={retryChatTurn}>Повторить</button>}<button onClick={() => { setChatError(''); setRetryableTurn(null); }} aria-label="Закрыть"><Icon name="close" size={15}/></button></div></div>}
          {activeChat?.contextSummary && <div className="context-summary-notice"><span>Выжимка контекста активна{activeChat.contextSummaryMeta?.updatedAt ? ` · ${new Date(activeChat.contextSummaryMeta.updatedAt).toLocaleDateString('ru-RU')}` : ''}</span><button onClick={() => { setContextSummaryDraft(activeChat.contextSummary); setContextSummaryError(''); setContextSummaryOpen(true); }}>Посмотреть и изменить</button></div>}
          <div className="chat-scroll" ref={chatScrollRef}>
            {chatNeedsDetail ? <div className="welcome-state" role="status">
              {chatDetailError ? <><p>{chatDetailError}</p><button className="btn btn-secondary" type="button" onClick={() => setChatRetry(count => count + 1)}>Повторить загрузку</button></> : 'Загружаем переписку…'}
            </div> : activeChat && activeChat.messages && activeChat.messages.length > 0 ? <div className="message-list">
              {activeChat.plan?.length > 0 && <aside className="agent-plan" aria-label="План Nimbus"><div className="agent-plan-head"><strong>План работы</strong><span>{activeChat.plan.filter(step => step.status === 'completed').length}/{activeChat.plan.length}</span></div><ol>{activeChat.plan.map((step, index) => <li key={`${index}-${step.text}`} className={`agent-plan-step agent-plan-${step.status}`}><span>{step.status === 'completed' ? '✓' : step.status === 'in_progress' ? '◌' : index + 1}</span>{step.text}</li>)}</ol></aside>}
              {activeChat.messages.map(message => message.type === 'memory-notification' ? (
                <div key={message.id} className="chat-memory-notification">
                  <div className="memory-notification-icon">🧠</div>
                  <div className="memory-notification-content">
                    <strong>Запомнил:</strong> {message.fact?.text}
                    <small>{message.fact?.category} · {message.fact?.importance}</small>
                  </div>
                  <div className="memory-notification-actions">
                    <button
                      className="button button-quiet"
                      onClick={() => setMemoryModal({ project: projects.find(item => item.id === activeChat.projectId), scope: message.scope })}
                    >
                      Подробнее
                    </button>
                  </div>
                </div>
              ) : (
                <article key={message.id} className={`chat-message ${message.role === 'assistant' ? 'chat-message-assistant' : 'chat-message-user'}`}>
                <div className={`message-avatar ${message.role === 'assistant' ? 'message-avatar-assistant' : ''}`}>{message.role === 'assistant' ? <NimbusLogo className="mini-brand-mark"/> : 'Вы'}</div>
                <div className="message-body"><div className="message-author">{message.role === 'assistant' ? (gatewayModelCatalog ? 'Nimbus' : 'Claude') : 'Вы'}{message.role === 'assistant' && message.status === 'streaming' && <span className="message-live">ПИШЕТ</span>}</div>
                  {message.role === 'assistant' && message.activity?.length ? <ChatActivity content={message.content} events={message.activity}/> : message.content ? <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div> : message.role === 'assistant' && message.status === 'streaming' ? <div className="typing-indicator"><i></i><i></i><i></i><span>{chatActivity || 'Думает'}</span></div> : message.status === 'error' ? <div className="message-failed">Ответ не получен.</div> : message.status === 'incomplete' ? <div className="message-failed">Ответ остановлен.</div> : null}
                  {message.attachments?.map((image, index) => (image?.src || image?.dataUrl) && <figure className="chat-image-attachment" key={`${image.src || image.dataUrl}-${index}`}><img src={image.src || image.dataUrl} alt={image.alt || image.name || 'Изображение в чате'} loading="lazy"/><figcaption>{image.path || image.model || image.name || 'Изображение'}</figcaption></figure>)}
                  {message.role === 'assistant' && message.metadata?.durationMs && message.status === 'complete' && <div className="message-meta">{(message.metadata.durationMs / 1000).toFixed(1)} сек{typeof message.metadata.costUsd === 'number' ? ` · $${message.metadata.costUsd.toFixed(4)}` : ''}</div>}
                </div>
              </article>
              ))}
              {chatBusy && chatActivity && <div className="activity-line"><span className="activity-spinner"></span>{chatActivity}</div>}
            </div> : <div className="welcome-state chat-welcome">
              <div className="welcome-mark"><NimbusLogo /></div>
              <div className="eyebrow">{selectedProject ? <>{selectedProject.name} <span>·</span> {selectedProject.path}</> : 'NIMBUS · БЕЗ ПРОЕКТА'}</div><h1>{selectedProject ? 'О чём поработаем?' : 'Что обсудим?'}</h1>
              <p>{!selectedProject ? 'Чат работает через модельный шлюз Nimbus. Здесь доступны текст и изображения; файлы проекта и инструменты не подключены.' : localProject ? 'Nimbus будет работать с файлами проекта на этом Mac. Запросы к модели проходят через Nimbus API.' : 'Nimbus подключится к серверу по SSH и сможет читать и изменять файлы проекта. Команды на сервере выполняются после вашего подтверждения.'}</p>
              <div className="prompt-suggestions">
                {(selectedProject ? [['Обзор проекта', 'Изучи структуру проекта и кратко расскажи, как здесь всё устроено.'], ['Найти задачу', 'Посмотри на проект и предложи три полезных улучшения. Пока ничего не меняй.'], ['Проверить код', 'Проведи обзор кода на ошибки и потенциальные проблемы.']] : [['Объяснить тему', 'Объясни эту тему простыми словами и приведи пример.'], ['Придумать идеи', 'Помоги придумать несколько вариантов и сравнить их.'], ['Составить план', 'Помоги составить понятный план для моей задачи.']]).map(([label, prompt]) => <button key={label} onClick={() => setChatInput(prompt)}><span>{label}</span><Icon name="arrow" size={14}/></button>)}
              </div>
            </div>}
          </div>
          <div className="composer-area">
            <form className={`chat-composer ${chatDragActive ? 'chat-composer-dragging' : ''}`} onSubmit={submitChat} onDragOver={event => { if (event.dataTransfer?.types?.includes('Files')) { event.preventDefault(); setChatDragActive(true); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setChatDragActive(false); }} onDrop={async event => { event.preventDefault(); setChatDragActive(false); const files=[...event.dataTransfer.files].filter(file=>/^image\/(png|jpeg|webp)$/.test(file.type)).slice(0,4); try { const loaded=await Promise.all(files.map(encodeChatImage)); setChatImages(old=>[...old,...loaded].slice(0,4)); setChatError(''); } catch(error){setChatError(error.message);} }}>
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden id="nimbus-image-upload" onChange={async e => { const files=[...e.target.files].slice(0,4); try { const loaded=await Promise.all(files.map(encodeChatImage)); setChatImages(old=>[...old,...loaded].slice(0,4)); setChatError(''); } catch(error){setChatError(error.message);} e.target.value=''; }}/>
              {chatImages.length>0&&<div className="chat-upload-previews">{chatImages.map((image,i)=><span key={i}><img src={image.dataUrl} alt={image.name}/><button type="button" className="image-edit-btn" title="Редактировать" onClick={()=>{setImageEditorImage(image); setImageEditorOpen(true);}}><Icon name="edit" size={14}/></button><button type="button" onClick={()=>setChatImages(old=>old.filter((_,n)=>n!==i))}>×</button></span>)}</div>}
              <textarea value={chatInput} onChange={event => setChatInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submitChat(event); } }} placeholder={gatewayChat ? workspaceReady ? 'Сообщение Nimbus · без проекта' : 'Проверьте баланс Nimbus…' : selectedProject ? workspaceReady ? 'Работайте с Nimbus' : 'Проверьте баланс в аккаунте Nimbus…' : 'Создайте чат без проекта…'} aria-label="Сообщение Nimbus" maxLength={32000} disabled={(!selectedProject && !gatewayChat) || !workspaceReady || loading || chatNeedsDetail}/>
              <div className="composer-bottom gpt-composer-bottom">
                <div className="composer-tools-menu-wrap">
                  <button className="composer-plus-button" type="button" aria-label="Прикрепить изображение" title="Прикрепить изображение" onClick={() => document.getElementById('nimbus-image-upload')?.click()}><Icon name="plus" size={21}/></button>
                  <button className="composer-tools-trigger" type="button" aria-label="Инструменты Nimbus" title="Инструменты Nimbus" aria-haspopup="menu" aria-expanded={composerToolsOpen} onClick={() => setComposerToolsOpen(open => !open)}><Icon name="sliders" size={17}/></button>
                  {composerToolsOpen && <div className="composer-tools-menu" role="menu" onKeyDown={event => { if (event.key === 'Escape') setComposerToolsOpen(false); }}><button role="menuitem" type="button" onClick={() => { setComposerToolsOpen(false); createChat(selectedProject || null); }}>Новый чат</button><button role="menuitem" type="button" onClick={() => { setComposerToolsOpen(false); openExistingProject(); }}>Открыть проект</button><button role="menuitem" type="button" onClick={() => { setComposerToolsOpen(false); setProjectModal({ mode: 'local' }); }}>Создать проект</button><button role="menuitem" type="button" onClick={() => { setComposerToolsOpen(false); setMcpExtensionsOpen(true); }}>Подключаемые расширения (MCP)</button>{selectedProject?.mode === 'local' && <button role="menuitem" type="button" onClick={() => { setComposerToolsOpen(false); setBackgroundJobsOpen(true); }}>Запустить фоновую задачу на VPS</button>}</div>}
                </div>
                {!gatewayChat && <div className="gpt-access-wrap" ref={permissionMenuRef}>
                  <button className={`gpt-access-control ${activeChat?.permissionMode === 'acceptEdits' ? 'gpt-access-elevated' : ''}`} type="button" aria-label="Режим доступа Nimbus" aria-haspopup="menu" aria-expanded={permissionMenuOpen} disabled={!activeChat} onClick={() => setPermissionMenuOpen(open => !open)}><Icon name="shield" size={16}/><span>{activeChat?.permissionMode === 'plan' ? 'Планирование' : activeChat?.permissionMode === 'acceptEdits' ? 'Правки разрешены' : 'Автоматический режим'}</span><Icon name="chevrondown" size={12}/></button>
                  {permissionMenuOpen && <div className="gpt-permission-menu" role="menu" aria-label="Режим доступа Nimbus"><div className="gpt-permission-menu-head"><strong>Режим доступа</strong><small>Выберите, как Nimbus работает с проектом.</small></div>
                    <button type="button" className={`gpt-permission-option ${activeChat?.permissionMode === 'auto' ? 'gpt-permission-option-selected' : ''}`} role="menuitemradio" aria-checked={activeChat?.permissionMode === 'auto'} onClick={() => { saveChatSetting('permissionMode', 'auto'); setPermissionMenuOpen(false); }}><span className="gpt-permission-icon"><Icon name="shield" size={17}/></span><span className="gpt-permission-copy"><strong>Автоматический режим</strong><small>Nimbus работает с файлами проекта. Запуск команд требует подтверждения.</small></span>{activeChat?.permissionMode === 'auto' && <Icon name="check" size={17}/>}</button>
                    <button type="button" className={`gpt-permission-option ${activeChat?.permissionMode === 'plan' ? 'gpt-permission-option-selected' : ''}`} role="menuitemradio" aria-checked={activeChat?.permissionMode === 'plan'} onClick={() => { saveChatSetting('permissionMode', 'plan'); setPermissionMenuOpen(false); }}><span className="gpt-permission-icon"><Icon name="eye" size={17}/></span><span className="gpt-permission-copy"><strong>Планирование</strong><small>Только чтение: Nimbus изучает проект, но не меняет файлы и не запускает команды.</small></span>{activeChat?.permissionMode === 'plan' && <Icon name="check" size={17}/>}</button>
                    <button type="button" className={`gpt-permission-option gpt-permission-option-elevated ${activeChat?.permissionMode === 'acceptEdits' ? 'gpt-permission-option-selected' : ''}`} role="menuitemradio" aria-checked={activeChat?.permissionMode === 'acceptEdits'} onClick={() => { saveChatSetting('permissionMode', 'acceptEdits'); setPermissionMenuOpen(false); }}><span className="gpt-permission-icon"><Icon name="alert" size={17}/></span><span className="gpt-permission-copy"><strong>Правки разрешены</strong><small>Nimbus может изменять файлы проекта. Запуск команд по-прежнему требует подтверждения.</small></span>{activeChat?.permissionMode === 'acceptEdits' && <Icon name="check" size={17}/>}</button>
                  </div>}
                </div>}
                <div className="gpt-composer-spacer"/>
                {selectedProject?.mode === 'local' && <button className="claude-terminal-launch" type="button" title="Открыть Claude Code в Terminal через Nimbus" aria-label="Открыть Claude Code в Terminal через Nimbus" onClick={async () => { try { await window.nimbusDesktop.openClaudeTerminal(selectedProject.path, activeChat?.model || defaultModel); } catch (error) { setChatError(error.message); } }}><Icon name="terminal" size={15}/><span>Terminal</span></button>}
                <div className="gpt-model-wrap" ref={modelMenuRef}>
                  <button className="gpt-model-control" type="button" aria-label="Выбрать модель" aria-haspopup="listbox" aria-expanded={modelMenuOpen} disabled={!activeChat || (gatewayModelCatalog && !gatewayModels.length)} onClick={() => { setModelSearch(''); setModelMenuOpen(open => !open); }}><span>{selectedModel.name}</span><Icon name="chevrondown" size={12}/></button>
                  {modelMenuOpen && <div className="gpt-model-menu" role="dialog" aria-label="Модели Nimbus">
                    <div className="gpt-model-menu-head"><strong>Модель</strong><small>{gatewayModelCatalog ? 'Каталог Nimbus · сгруппирован по бренду' : 'Модели Claude Code'}</small></div>
                    <div className="gpt-model-search"><Icon name="search" size={15}/><input autoFocus aria-label="Поиск модели" placeholder="Найти модель…" value={modelSearch} onChange={event => setModelSearch(event.target.value)}/>{modelSearch && <button type="button" onClick={() => setModelSearch('')} aria-label="Очистить поиск"><Icon name="close" size={13}/></button>}</div>
                    <div className="gpt-model-list" role="listbox" aria-label="Список моделей">
                      {modelGroups.map(([brand, models]) => <section className="gpt-model-group" key={brand} aria-label={brand}>
                        <div className="gpt-model-brand">{brand}<span>{models.length}</span></div>
                        {models.map(model => {
                          const specs = modelSpecifications(model);
                          const enabled = !gatewayModelCatalog || model.enabled !== false;
                          const selected = model.id === (activeChat?.model || defaultModel);
                          const inputRate = Number.isSafeInteger(model.inputKopecksPerMillion) ? `${(model.inputKopecksPerMillion / 100).toLocaleString('ru-RU')} ₽` : null;
                          const outputRate = Number.isSafeInteger(model.outputKopecksPerMillion) ? `${(model.outputKopecksPerMillion / 100).toLocaleString('ru-RU')} ₽` : null;
                          return <button key={model.id} type="button" role="option" aria-selected={selected} aria-disabled={!enabled} className={`gpt-model-option ${selected ? 'gpt-model-option-selected' : ''} ${!enabled ? 'gpt-model-option-disabled' : ''}`} disabled={!enabled} onClick={() => { saveChatSetting('model', model.id); setModelMenuOpen(false); }}>
                            <span className="gpt-model-option-main"><strong>{model.name}</strong><small>{model.id}</small></span>
                            <span className="gpt-model-option-meta">{specs.length ? <span className="gpt-model-specs">{specs.map(spec => <i key={spec}>{spec}</i>)}</span> : <span className="gpt-model-no-specs">Характеристики не указаны шлюзом</span>}
                              {enabled ? inputRate && outputRate ? <span className="gpt-model-rates">Ввод {inputRate} / 1 млн · Вывод {outputRate} / 1 млн</span> : null : <span className="gpt-model-unpriced">Тариф не настроен</span>}</span>
                            {selected && <Icon name="check" size={16}/>}
                          </button>;
                        })}
                      </section>)}
                      {!modelGroups.length && <div className="gpt-model-empty">{gatewayModelCatalog && !gatewayModels.length ? 'Загружаем каталог шлюза…' : 'Модели не найдены.'}</div>}
                    </div>
                    {gatewayModelCatalog && gatewayModels.some(model => model.enabled === false) && <div className="gpt-model-menu-note">Для выбора и списания по моделям с неподключённым тарифом сначала нужно задать цены.</div>}
                  </div>}
                </div>
                {chatBusy ? <button className="gpt-send-button gpt-stop-button" type="button" aria-label="Остановить генерацию" onClick={stopChat}><Icon name="stop" size={17}/></button> : <button className="gpt-send-button" type="submit" aria-label="Отправить сообщение" disabled={chatNeedsDetail || (!chatInput.trim()&&!chatImages.length) || (!selectedProject && !gatewayChat) || !workspaceReady}><Icon name="send" size={17}/></button>}
              </div>
            </form>
          </div>
        </section>

        {showFiles && selectedProject && selectedProject.mode === 'local' && <FileTree project={selectedProject} onClose={() => setShowFiles(false)} />}

        {showFiles && selectedProject && selectedProject.mode !== 'local' && <aside id="project-files-drawer" className="files-drawer" aria-label="Файлы удалённого проекта">
          <header className="files-drawer-head"><div><span className="eyebrow">ПРОЕКТ</span><h2>Файлы</h2></div><button className="icon-button" onClick={() => setShowFiles(false)} aria-label="Закрыть файлы"><Icon name="close" size={17}/></button></header>
          <div className="files-project-path"><Icon name="folder" size={15}/><span>{selectedProject.path}</span></div>
          {files.error && files.projectId === selectedProject.id && <div className={`file-notice ${files.status === 'error' ? 'file-notice-error' : ''}`}>{files.error}</div>}
          {files.status === 'connected' && files.projectId === selectedProject.id ? <>
            <div className="files-drawer-tools"><button className="text-button" onClick={() => navigateFiles(files.currentPath)}>Обновить</button><button className="text-button" onClick={closeFilesConnection}>Отключить</button></div>
            <div className="file-location"><span>ПУТЬ</span><code>{files.currentPath ? `/${files.currentPath}` : '/'}</code><button className="file-up-button" onClick={() => navigateFiles(files.currentPath.split('/').slice(0, -1).join('/'))} disabled={!files.currentPath}>↑</button></div>
            <input className="file-search drawer-search" placeholder="Найти в папке…" value={fileSearch} onChange={event => setFileSearch(event.target.value)}/>
            <div className="drawer-new-entry"><input placeholder="Новый файл или папка" value={newEntryName} onChange={event => setNewEntryName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') createRemoteEntry('file'); }}/><button onClick={() => createRemoteEntry('file')}>Файл</button><button onClick={() => createRemoteEntry('folder')}>Папка</button></div>
            {files.selectedPath && <div className="drawer-editor"><div className="file-editor-head"><div><strong>{files.selectedPath.split('/').pop()}</strong><small>{files.selectedPath}</small></div>{!files.binary && <button className="button button-primary file-save-button" onClick={saveRemoteFile} disabled={files.savingFile || files.loadingFile || (!files.isNewFile && files.content === files.savedContent)}>{files.savingFile ? 'Сохранение…' : 'Сохранить'}</button>}</div>{files.loadingFile ? <div className="file-editor-empty"><span className="spinner"></span> Загружаем…</div> : files.binary ? <div className="file-editor-empty">Бинарный файл нельзя открыть здесь.</div> : <textarea className="file-editor-textarea" spellCheck="false" aria-label="Содержимое файла" value={files.content} onChange={event => setFiles(current => ({ ...current, content: event.target.value }))}/>}</div>}
            <div className="drawer-file-list"><div className="file-list-heading">СОДЕРЖИМОЕ ПАПКИ <span>{files.entries.length}</span></div>{files.currentPath && <button className="remote-file-row" onClick={() => navigateFiles(files.currentPath.split('/').slice(0, -1).join('/'))}><span className="file-type-icon">↰</span><span>..</span></button>}{files.entries.filter(entry => entry.name.toLowerCase().includes(fileSearch.trim().toLowerCase())).map(entry => <button key={entry.path} className={`remote-file-row ${files.selectedPath === entry.path ? 'remote-file-row-selected' : ''}`} onClick={() => entry.directory ? navigateFiles(entry.path) : readRemoteFile(entry.path)}><span className={`file-type-icon ${entry.directory ? 'file-type-folder' : ''}`}>{entry.directory ? '▰' : '·'}</span><span className="file-row-name">{entry.name}</span><small>{entry.directory ? 'Папка' : entry.size < 1024 ? `${entry.size} Б` : `${(entry.size / 1024).toFixed(1)} КБ`}</small></button>)}{!files.entries.length && <div className="file-empty-list">Папка пуста.</div>}</div>
          </> : <div className="files-drawer-empty"><div className="project-empty-icon"><Icon name="folder" size={18}/></div><strong>{files.status === 'connecting' && files.projectId === selectedProject.id ? 'Подключаемся…' : 'Откройте файлы проекта'}</strong><p>Соединение использует SSH и остаётся активным, пока открыта эта панель.</p><button className="button button-connect" onClick={() => openFiles(selectedProject)} disabled={files.status === 'connecting'}>{files.status === 'connecting' && files.projectId === selectedProject.id ? 'Подключаемся…' : 'Подключиться'}</button></div>}
        </aside>}
      </div>
    </main>

    {settingsOpen && <Settings onClose={() => setSettingsOpen(false)}/>}
    {modal && <ServerModal profile={modal.id ? modal : null} onClose={() => setModal(null)} onSave={saveProfile} onDelete={setServerToDelete}/>}
    {projectModal && <ProjectModal project={projectModal.id ? projectModal : null} profiles={profiles} defaultServerId={selectedId} onClose={() => setProjectModal(null)} onSave={saveProject}/>}
    {agentRunsOpen && <AgentRunsPanel projects={projects} models={gatewayModels} defaultProjectId={selectedProject?.id ?? null} defaultModel={activeChat?.model || defaultModel} activeChatId={agentRunsActiveChatId} onClose={() => setAgentRunsOpen(false)}/>}
    {backgroundJobsOpen && selectedProject?.mode === 'local' && <BackgroundJobsModal project={selectedProject} models={gatewayModels} initialModel={activeChat?.model || defaultModel} initialPrompt={chatInput} onClose={() => setBackgroundJobsOpen(false)} onStarted={() => setChatInput('')} onBalanceRefresh={() => api('/api/account/status').then(payload => { if (payload.user) setAccount(payload.user); }).catch(() => {})}/>}
    {mcpExtensionsOpen && <McpExtensionsModal onClose={() => setMcpExtensionsOpen(false)}/>}
    {progressTrackerProject && <ProgressTrackerModal key={String(progressTrackerProject.id)} project={progressTrackerProject} model={defaultModel} onClose={() => setProgressTrackerProject(null)}/>}
    {memoryModal && <ProjectMemoryModal key={String(memoryModal.project?.id)} project={memoryModal.project} initialScope={memoryModal.scope} onClose={() => setMemoryModal(null)} api={api}/>}
    {accountModal && <NimbusAccountModal account={account} onClose={() => setAccountModal(false)} onLogout={logoutAccount} onAccountUpdate={setAccount}/>}
    {updateDialogOpen && <div className="modal-scrim update-dialog-scrim" onMouseDown={event => { if (event.target === event.currentTarget) setUpdateDialogOpen(false); }}><section className="modal update-dialog" role="dialog" aria-modal="true" aria-labelledby="update-dialog-title">
      <header className="modal-head"><div><span className="eyebrow">ОБНОВЛЕНИЕ ПРИЛОЖЕНИЯ</span><h2 id="update-dialog-title">Nimbus Console {latestVersion?.version}</h2></div><button className="icon-button" onClick={() => setUpdateDialogOpen(false)} aria-label="Закрыть"><Icon name="close"/></button></header>
      <div className="update-dialog-meta"><span>Установлена версия {CURRENT_VERSION}</span>{latestVersion?.releaseDate && <span>{new Date(`${latestVersion.releaseDate}T12:00:00`).toLocaleDateString('ru-RU')}</span>}</div>
      <div className="update-release-notes"><strong>Что нового</strong><ul>{(latestVersion?.changelog?.length ? latestVersion.changelog : ['Исправления и улучшения']).map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
      {updateDownload.status === 'downloading' && <div className="update-download-progress" role="status"><div className="update-download-progress-label"><span>{inAppUpdaterSupported ? 'Загружаем обновление в Nimbus…' : 'Скачиваем и проверяем SHA-256…'}</span><strong>{updateDownload.percent == null ? 'Загрузка' : `${updateDownload.percent}%`}</strong></div><progress max="100" value={updateDownload.percent ?? undefined}/>{updateDownload.total > 0 && <small>{(updateDownload.transferred / 1024 / 1024).toFixed(1)} из {(updateDownload.total / 1024 / 1024).toFixed(1)} МБ</small>}</div>}
      {updateDownload.status === 'downloaded' && <div className="update-download-success" role="status"><strong>Обновление готово.</strong><span>Перезапустите Nimbus, чтобы установить его. Открывать DMG и перетаскивать приложение не нужно.</span></div>}
      {updateDownload.status === 'complete' && <div className="update-download-success" role="status"><strong>Пакет загружен и контрольная сумма совпала.</strong><span>Откройте DMG и перетащите Nimbus Console в «Программы», подтвердив замену.</span><button className="text-button" onClick={() => window.nimbusDesktop?.showUpdateDownload?.(latestVersion?.downloadFilename || '')}>Показать в Finder</button></div>}
      {updateDownload.status === 'error' && <div className="update-menu-error" role="alert">{updateDownload.error}</div>}
      {!inAppUpdaterSupported && !latestVersion?.expectedSha256 && <p className="update-install-note">Для этой сборки сервер не предоставил контрольную сумму. Откроется страница загрузки; проверьте файл перед установкой.</p>}
      {updateDownload.status !== 'complete' && updateDownload.status !== 'downloaded' && <p className="update-install-note">{inAppUpdaterSupported ? 'Nimbus загрузит обновление в фоне и установит его после перезапуска приложения.' : 'После загрузки откройте DMG и перетащите Nimbus Console в папку «Программы», подтвердив замену.'}</p>}
      <footer className="modal-foot"><span className="update-source-note">{updateDownload.status === 'complete' || updateDownload.status === 'downloaded' ? 'Загрузка проверена' : `Источник: ${latestVersion?.source === 'github' ? 'GitHub' : 'сервер Nimbus'}`}</span><div><button className="button button-quiet" onClick={() => setUpdateDialogOpen(false)}>Позже</button>{updateDownload.status === 'complete' ? <button className="button button-primary" onClick={() => window.nimbusDesktop?.showUpdateDownload?.(latestVersion?.downloadFilename || '')}><Icon name="folder" size={15}/>Показать файл</button> : updateDownload.status === 'downloaded' ? <button className="button button-primary" onClick={() => { void installLatestUpdate(); }}><Icon name="refresh" size={15}/>Перезапустить и установить</button> : <button className="button button-primary" disabled={updateDownload.status === 'downloading'} onClick={() => { void downloadLatestUpdate(); }}><Icon name={updateDownload.status === 'downloading' ? 'refresh' : 'download'} size={15}/>{updateDownload.status === 'downloading' ? 'Загружается…' : inAppUpdaterSupported ? 'Скачать и установить' : 'Скачать обновление'}</button>}</div></footer>
    </section></div>}
    {contextSummaryOpen && <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) setContextSummaryOpen(false); }}><section className="modal context-summary-modal" role="dialog" aria-modal="true" aria-labelledby="context-summary-title">
      <header className="modal-head"><div><span className="eyebrow">ПАМЯТЬ ДЛИННОГО ЧАТА</span><h2 id="context-summary-title">Выжимка контекста</h2></div><button className="icon-button" onClick={() => setContextSummaryOpen(false)} aria-label="Закрыть"><Icon name="close"/></button></header>
      <p className="field-note">Nimbus использует этот текст, чтобы продолжать переписку после сжатия старой истории. Полная лента сообщений остаётся в чате. Можно исправить важные детали перед следующими ответами.</p>
      <label className="field"><span>Краткая выжимка · до 12 000 символов</span><textarea className="context-summary-editor" maxLength={12_000} value={contextSummaryDraft} onChange={event => setContextSummaryDraft(event.target.value)} /></label>
      {contextSummaryError && <div className="background-job-error" role="alert">{contextSummaryError}</div>}
      <footer className="modal-foot"><span>{contextSummaryDraft.length.toLocaleString('ru-RU')} / 12 000</span><div><button className="button button-quiet" onClick={() => setContextSummaryOpen(false)}>Закрыть</button><button className="button button-primary" disabled={contextSummarySaving || !contextSummaryDraft.trim()} onClick={saveContextSummary}>{contextSummarySaving ? 'Сохраняем…' : 'Сохранить выжимку'}</button></div></footer>
    </section></div>}
    {toolApproval && <div className="modal-scrim"><section className="modal tool-approval-modal" role="dialog" aria-modal="true" aria-labelledby="tool-approval-title"><header className="modal-head"><div><span className="eyebrow">NIMBUS · ТРЕБУЕТСЯ ВАШЕ РЕШЕНИЕ</span><h2 id="tool-approval-title">Подтвердить действие?</h2></div><button className="icon-button" onClick={() => approveTool(false)} aria-label="Отклонить"><Icon name="close"/></button></header><p className="field-note">{toolApproval.kind === 'command' ? toolApproval.remote ? `Команда выполнится по SSH на сервере ${toolApproval.target}.` : 'Команда выполнится в папке проекта с правами вашей учётной записи Mac.' : toolApproval.kind === 'mcp' ? 'Запрос отправится подключённому MCP‑серверу. Проверьте имя инструмента и данные.' : 'Будут запущены исследовательские субагенты. Каждый делает дополнительные оплачиваемые запросы к модели Nimbus.'}</p><strong className="tool-approval-label">{toolApproval.label || toolApproval.tool}</strong><pre className="tool-approval-command">{toolApproval.kind === 'command' ? toolApproval.input.command : JSON.stringify(toolApproval.input, null, 2)}</pre><footer className="modal-foot"><span><Icon name="lock" size={15}/> Действие требует подтверждения</span><div><button className="button button-quiet" onClick={() => approveTool(false)}>Отклонить</button><button className="button button-primary" onClick={() => approveTool(true)}>Разрешить</button></div></footer></section></div>}
    {setupState && <div className="modal-scrim setup-scrim"><section className="modal setup-modal" role="dialog" aria-modal="true" aria-labelledby="setup-modal-title">
      <header className="modal-head"><div><span className="eyebrow">ПОДГОТОВКА СЕРВЕРА · {setupState.profile?.name || ''}</span><h2 id="setup-modal-title">{setupState.status === 'complete' ? 'Claude Code готов' : setupState.status === 'error' ? 'Не удалось завершить настройку' : 'Подключаем Claude Code'}</h2></div><button className="icon-button" onClick={cancelServerSetup} aria-label="Закрыть"><Icon name="close"/></button></header>
      <div className="setup-progress"><div className={setupState.phase === 'install' ? 'setup-progress-active' : 'setup-progress-done'}><i>{setupState.phase === 'install' && ['connecting','installing'].includes(setupState.status) ? <span className="spinner"/> : '1'}</i><span>Установка</span></div><b/><div className={setupState.phase === 'login' || setupState.status === 'complete' ? 'setup-progress-active' : ''}><i>{setupState.status === 'complete' ? '✓' : '2'}</i><span>Вход в аккаунт</span></div></div>
      <p className="setup-step-label">{setupState.stepLabel || (setupState.status === 'connecting' ? 'Подключаемся к серверу…' : 'Выполняется настройка…')}</p>
    {setupCredentialsPrompt && <form className="setup-auth-form" onSubmit={submitSetupCredentials}><label className="field"><span>Пароль SSH-прокси · {setupCredentialsPrompt.profile.proxyUsername}</span><input autoFocus type="password" autoComplete="off" required value={setupAuthPassword} onChange={event => setSetupAuthPassword(event.target.value)}/></label><p className="field-note">Пароль нужен только для подключения к серверу и не сохраняется.</p><button className="button button-primary" type="submit">Подключиться</button></form>}
      {setupAuthPrompt && <form className="setup-auth-form" onSubmit={submitSetupAuth}><label className="field"><span>{setupAuthPrompt.prompt}</span><input autoFocus type="password" autoComplete="off" required value={setupAuthPassword} onChange={event => setSetupAuthPassword(event.target.value)}/></label><p className="field-note">{setupAuthPrompt.kind === 'claude-proxy' ? 'Временно используется для исходящих запросов Claude и входа. После настройки пароль удаляется из памяти Nimbus.' : 'Этот пароль передаётся прямо в активную SSH-сессию и не сохраняется.'}</p><button className="button button-primary" type="submit">Продолжить</button></form>}
      {setupAuthUrl && setupState.status !== 'complete' && <div className="setup-auth-link"><div><strong>{setupAuthProxyStatus === 'ready' ? 'Откройте официальный вход Anthropic' : 'Подключаем защищённое окно входа'}</strong><small>{setupAuthProxyStatus === 'ready' ? setupState.profile?.claudeProxy ? 'Вход откроется через исходящий прокси Claude и защищённый SSH-туннель.' : 'Вход откроется через временный SSH-туннель выбранного сервера.' : setupState.profile?.claudeProxy ? 'Подготавливаем SSH-туннель от сервера к исходящему прокси.' : 'Подготавливаем SSH-туннель к выбранному серверу.'}</small></div><button className="button button-connect" onClick={openAnthropicSignIn} disabled={setupAuthProxyStatus !== 'ready' || (setupState.profile?.claudeProxy ? !setupClaudeProxyPort : !setupAuthProxyPort)}>{setupAuthProxyStatus === 'ready' ? 'Открыть страницу' : 'Подключаемся…'}</button></div>}
      {setupState.phase === 'login' && !setupAuthPrompt && !setupCredentialsPrompt && setupState.status !== 'complete' && <form className="setup-code-form" onSubmit={sendSetupInput}><label className="field"><span>Код из браузера, если Claude Code его запросит</span><input autoComplete="off" value={setupInput} onChange={event => setSetupInput(event.target.value)} placeholder="Вставьте одноразовый код"/></label><button className="button button-connect" type="submit" disabled={!setupInput.trim()}>Передать CLI</button></form>}
      {setupState.output && <pre className="setup-output" aria-label="Вывод настройки">{setupState.output.replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').slice(-24000)}</pre>}
      {setupState.error && <div className="setup-error" role="alert">{setupState.error}</div>}
      {setupState.status === 'complete' && <div className="setup-success"><span>✓</span><div><strong>Сервер подготовлен</strong><small>Теперь создайте проект и выберите папку с кодом на сервере.</small></div></div>}
      <footer className="modal-foot"><span><Icon name="lock" size={15}/> Вход выполняет официальный Claude Code</span><div>{setupState.status === 'complete' ? <button className="button button-primary" onClick={() => { cancelServerSetup(); if (!selectedProject) setProjectModal({}); }}>Перейти к проекту</button> : <button className="button button-quiet" onClick={cancelServerSetup}>{['error','cancelled','disconnected'].includes(setupState.status) ? 'Закрыть' : 'Отмена'}</button>}</div></footer>
    </section></div>}
    {filePrompt && <FilePasswordModal prompt={filePrompt} value={filePassword} onChange={setFilePassword} onCancel={() => { setFilePassword(''); setFilePrompt(null); }} onSubmit={submitFilePassword}/>}
    {chatCredentialsPrompt && <div className="modal-scrim"><section className="modal proxy-password-modal" role="dialog" aria-modal="true" aria-labelledby="chat-credentials-title">
      <header className="modal-head"><div><span className="eyebrow">ЗАЩИЩЁННОЕ ПОДКЛЮЧЕНИЕ</span><h2 id="chat-credentials-title">Доступ к прокси</h2></div><button className="icon-button" onClick={() => { setChatCredentialsPrompt(null); setChatInput(chatCredentialsPrompt.text); }} aria-label="Закрыть"><Icon name="close"/></button></header>
      <form onSubmit={submitChatCredentials}>
        {needsProxyPassword(chatCredentialsPrompt.profile) && <label className="field"><span>Пароль SSH-прокси · {chatCredentialsPrompt.profile.proxyUsername}</span><input autoFocus type="password" autoComplete="off" required value={chatCredentials.proxyPassword} onChange={event => setChatCredentials(current => ({ ...current, proxyPassword: event.target.value }))}/></label>}
        <p className="field-note">Пароль нужен только для SSH-прокси на время подключения и не сохраняется.</p>
        <footer className="modal-foot"><span><Icon name="lock" size={15}/> Только на время подключения</span><div><button type="button" className="button button-quiet" onClick={() => { setChatCredentialsPrompt(null); setChatInput(chatCredentialsPrompt.text); }}>Отмена</button><button type="submit" className="button button-primary">Подключиться</button></div></footer>
      </form>
    </section></div>}
    {chatAuthPrompt && <div className="modal-scrim"><section className="modal proxy-password-modal" role="dialog" aria-modal="true" aria-labelledby="chat-auth-title">
      <header className="modal-head"><div><span className="eyebrow">SSH · {chatAuthPrompt.prompt}</span><h2 id="chat-auth-title">Пароль сервера</h2></div><button className="icon-button" onClick={() => { setChatAuthPrompt(null); try { chatSocketRef.current?.close(); } catch { /* Connection is closing. */ } }} aria-label="Закрыть"><Icon name="close"/></button></header>
      <form onSubmit={submitChatAuth}><label className="field"><span>Пароль SSH</span><input autoFocus type="password" autoComplete="off" required value={chatAuthPassword} onChange={event => setChatAuthPassword(event.target.value)}/></label><p className="field-note">Используется только для этого подключения и не сохраняется.</p><footer className="modal-foot"><span><Icon name="lock" size={15}/> Не сохраняется</span><div><button type="button" className="button button-quiet" onClick={() => { setChatAuthPrompt(null); try { chatSocketRef.current?.close(); } catch { /* Connection is closing. */ } }}>Отмена</button><button type="submit" className="button button-primary">Продолжить</button></div></footer></form>
    </section></div>}
    {serverToDelete && <div className="modal-scrim server-delete-scrim"><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-server-title"><div className="confirm-icon"><Icon name="trash" size={20}/></div><h2 id="delete-server-title">Удалить сервер?</h2><p><strong>{serverToDelete.name}</strong> и связанные с ним проекты и локальные переписки будут удалены из Nimbus. Файлы на сервере и SSH-ключ на Mac останутся без изменений.</p><div className="confirm-actions"><button className="button button-quiet" onClick={() => setServerToDelete(null)} disabled={deletingServer}>Отмена</button><button className="button button-danger" onClick={() => deleteProfile(serverToDelete)} disabled={deletingServer}>{deletingServer ? 'Удаляем…' : 'Удалить сервер'}</button></div></section></div>}
    {projectToDelete && <div className="modal-scrim"><section className="confirm-modal" role="dialog" aria-modal="true"><div className="confirm-icon"><Icon name="trash" size={20}/></div><h2>Удалить проект?</h2><p><strong>{projectToDelete.name}</strong> будет удалён из локального списка проектов. Файлы на сервере не затрагиваются.</p><div className="confirm-actions"><button className="button button-quiet" onClick={() => setProjectToDelete(null)}>Оставить</button><button className="button button-danger" onClick={async () => { await deleteProject(projectToDelete); setProjectToDelete(null); }}>Удалить проект</button></div></section></div>}
    {chatToDelete && <div className="modal-scrim"><section className="confirm-modal" role="dialog" aria-modal="true"><div className="confirm-icon"><Icon name="trash" size={20}/></div><h2>Удалить переписку?</h2><p><strong>{chatToDelete.title}</strong> и её локальная история будут удалены. Файлы проекта останутся без изменений.</p><div className="confirm-actions"><button className="button button-quiet" onClick={() => setChatToDelete(null)}>Оставить</button><button className="button button-danger" onClick={() => deleteChat(chatToDelete)}>Удалить чат</button></div></section></div>}
    <OnboardingTour />
    {imageEditorOpen && imageEditorImage && <ImageEditor image={imageEditorImage} onClose={() => { setImageEditorOpen(false); setImageEditorImage(null); }} onGenerate={async (params) => { const response = await api('/api/generate-image', { method: 'POST', body: JSON.stringify(params) }); if (response?.imageUrl) { const generatedImage = { name: 'generated.png', dataUrl: response.imageUrl }; setChatImages(old => [...old, generatedImage]); return response; } throw new Error('Не удалось сгенерировать изображение'); }} />}
  </div>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
