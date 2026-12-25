import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './agent-runs.css';

const BUILT_IN_ROLES = [
  { id: 'planner', label: 'Планировщик' },
  { id: 'researcher', label: 'Исследователь' },
  { id: 'implementer', label: 'Разработчик' },
  { id: 'reviewer', label: 'Ревьюер' },
  { id: 'tester', label: 'Тестировщик' },
  { id: 'security-reviewer', label: 'Специалист по безопасности' }
];

const STATUS_LABELS = {
  queued: 'В очереди', pending: 'В очереди', planning: 'Планирует', running: 'Работает',
  waiting_approval: 'Ждёт подтверждения', review: 'Готово к проверке', completed: 'Завершено',
  complete: 'Завершено', done: 'Завершено', succeeded: 'Завершено', error: 'Ошибка',
  failed: 'Ошибка', cancelled: 'Остановлено', canceled: 'Остановлено', stopped: 'Остановлено'
};

const STATUS_CLASS = {
  queued: 'queued', pending: 'queued', planning: 'running', running: 'running',
  waiting_approval: 'waiting', review: 'review', completed: 'completed', complete: 'completed', done: 'completed', succeeded: 'completed',
  failed: 'failed', error: 'failed', cancelled: 'stopped', canceled: 'stopped', stopped: 'stopped'
};

const isRunning = status => ['queued', 'pending', 'planning', 'running', 'waiting_approval'].includes(String(status || '').toLowerCase());

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  if (!response.ok) {
    let message = `Ошибка запроса (${response.status})`;
    try { message = (await response.json()).error || message; } catch { /* Keep the status message. */ }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

function readCustomRoles() {
  try {
    const saved = JSON.parse(localStorage.getItem('nimbus-agent-custom-roles') || '[]');
    return Array.isArray(saved) ? saved.filter(role => typeof role === 'string').slice(0, 30) : [];
  } catch { return []; }
}

function roleLabel(role) {
  if (role === 'free') return 'Свободная инструкция';
  if (typeof role === 'string' && role.startsWith('custom:')) return role.slice(7);
  return BUILT_IN_ROLES.find(item => item.id === role)?.label || role || 'Свободная инструкция';
}

function taskDepth(task, byId) {
  let depth = 0;
  let parentId = task.parentId;
  const visited = new Set([task.id]);
  while (parentId && byId.has(parentId) && depth < 8 && !visited.has(parentId)) {
    visited.add(parentId);
    depth += 1;
    parentId = byId.get(parentId)?.parentId;
  }
  return depth;
}

function taskStatusLabel(status) {
  return STATUS_LABELS[String(status || '').toLowerCase()] || status || 'Не начато';
}

function fileStatusLabel(status) {
  return ({ added: 'Добавлен', created: 'Добавлен', modified: 'Изменён', changed: 'Изменён', deleted: 'Удалён', removed: 'Удалён' })[String(status || '').toLowerCase()] || status || 'Изменение';
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function recommendedParallelism(taskCount) {
  const cpuCount = typeof navigator === 'undefined' ? 1 : Number(navigator.hardwareConcurrency) || 1;
  return Math.max(1, Math.min(taskCount, cpuCount));
}

export default function AgentRunsPanel({ projects = [], models = [], defaultProjectId = null, defaultModel = '', activeChatId = null, onClose }) {
  const [runs, setRuns] = useState([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [runDetail, setRunDetail] = useState(null);
  const [projectId, setProjectId] = useState(defaultProjectId == null ? '' : String(defaultProjectId));
  const [model, setModel] = useState(defaultModel || '');
  const [workspaceMode, setWorkspaceMode] = useState('isolated');
  const [accessMode, setAccessMode] = useState('isolated');
  const [tasks, setTasks] = useState([{ id: crypto.randomUUID(), title: '', role: 'implementer', customRole: '', prompt: '' }]);
  const [customRoles, setCustomRoles] = useState(readCustomRoles);
  const [newRole, setNewRole] = useState('');
  const [selectedFilePaths, setSelectedFilePaths] = useState([]);
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [approving, setApproving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmFullAccess, setConfirmFullAccess] = useState(false);
  const selectionRunRef = useRef('');
  const selectionInitializedRef = useRef(false);

  const selectedProject = projects.find(project => String(project.id) === projectId) || null;
  const selectedRun = runs.find(run => String(run.id) === selectedRunId) || null;
  const visibleDetail = runDetail && String(runDetail.id) === selectedRunId ? runDetail : null;
  const activeRun = isRunning(visibleDetail?.status || selectedRun?.status);
  const sortedRuns = useMemo(() => [...runs].sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0)), [runs]);

  useEffect(() => {
    if (defaultProjectId != null) setProjectId(String(defaultProjectId));
  }, [defaultProjectId]);

  useEffect(() => {
    if (defaultModel) setModel(defaultModel);
  }, [defaultModel]);

  useEffect(() => {
    try { localStorage.setItem('nimbus-agent-custom-roles', JSON.stringify(customRoles)); } catch { /* Custom role storage is optional. */ }
  }, [customRoles]);

  const refreshRuns = useCallback(async () => {
    try {
      const payload = await request('/api/agent-runs');
      const nextRuns = Array.isArray(payload?.runs) ? payload.runs : [];
      setRuns(nextRuns);
      setError('');
      setSelectedRunId(current => current && nextRuns.some(run => String(run.id) === current)
        ? current
        : String(nextRuns[0]?.id || ''));
    } catch (loadError) {
      setError(loadError.message || 'Не удалось загрузить запуски агентов.');
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadRuns = async () => {
      try {
        const payload = await request('/api/agent-runs');
        if (!mounted) return;
        const nextRuns = Array.isArray(payload?.runs) ? payload.runs : [];
        setRuns(nextRuns);
        setError('');
        setSelectedRunId(current => current && nextRuns.some(run => String(run.id) === current)
          ? current
          : String(nextRuns[0]?.id || ''));
      } catch (loadError) {
        if (mounted) setError(loadError.message || 'Не удалось загрузить запуски агентов.');
      }
    };
    void loadRuns();
    const timer = window.setInterval(() => { void loadRuns(); }, 6000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!selectedRunId) {
      setRunDetail(null);
      return undefined;
    }
    let mounted = true;
    let timer;
    const loadDetail = async () => {
      try {
        const payload = await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}`);
        if (!mounted) return;
        const detail = payload?.run || payload;
        setRunDetail(detail);
        setError('');
        const delay = isRunning(detail?.status) ? 2500 : 10000;
        timer = window.setTimeout(loadDetail, delay);
      } catch (loadError) {
        if (!mounted) return;
        setError(loadError.message || 'Не удалось загрузить запуск.');
        timer = window.setTimeout(loadDetail, 8000);
      }
    };
    setRunDetail(null);
    void loadDetail();
    return () => { mounted = false; window.clearTimeout(timer); };
  }, [selectedRunId]);

  useEffect(() => {
    if (!visibleDetail) return;
    const runKey = String(visibleDetail.id);
    if (selectionRunRef.current !== runKey) {
      selectionRunRef.current = runKey;
      selectionInitializedRef.current = false;
      setSelectedFilePaths([]);
      setSelectedFilePath('');
    }
    if (!selectionInitializedRef.current && Array.isArray(visibleDetail.files) && visibleDetail.files.length) {
      selectionInitializedRef.current = true;
      const files = visibleDetail.files;
      setSelectedFilePaths(files.filter(file => file.selected !== false && !file.applied).map(file => file.path));
      setSelectedFilePath(current => files.some(file => file.path === current) ? current : files[0].path);
    }
  }, [visibleDetail]);

  const updateTask = (taskId, patch) => setTasks(current => current.map(task => task.id === taskId ? { ...task, ...patch } : task));
  const addTask = () => setTasks(current => [...current, { id: crypto.randomUUID(), title: '', role: 'implementer', customRole: '', prompt: '' }]);
  const removeTask = taskId => setTasks(current => current.length > 1 ? current.filter(task => task.id !== taskId) : current);

  const createRun = async () => {
    const normalizedTasks = tasks.map(task => ({
      title: task.title.trim() || roleLabel(task.role === 'custom' ? task.customRole.trim() : task.role),
      role: task.role === 'custom' ? `custom:${task.customRole.trim()}` : task.role,
      prompt: task.prompt.trim()
    }));
    if (normalizedTasks.some(task => !task.prompt)) {
      setError('Добавьте инструкции для каждой задачи.');
      setConfirmFullAccess(false);
      return;
    }
    if (!model) {
      setError('Выберите модель.');
      setConfirmFullAccess(false);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = await request('/api/agent-runs', {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedProject?.id ?? null,
          ...(selectedProject?.mode === 'remote' && activeChatId ? { chatId: activeChatId } : {}),
          model,
          workspaceMode,
          accessMode,
          ...(accessMode === 'full' ? { fullAccessConfirmed: true } : {}),
          tasks: normalizedTasks
        })
      });
      const run = payload?.run || payload;
      if (!run?.id) throw new Error('Сервер не вернул идентификатор запуска.');
      setRuns(current => [run, ...current.filter(item => String(item.id) !== String(run.id))]);
      setSelectedRunId(String(run.id));
      setRunDetail(null);
      setNotice('Задачи отправлены координатору Nimbus.');
      setTasks([{ id: crypto.randomUUID(), title: '', role: 'implementer', customRole: '', prompt: '' }]);
      setConfirmFullAccess(false);
    } catch (startError) {
      setError(startError.message || 'Не удалось запустить агентов.');
      setConfirmFullAccess(false);
    } finally { setBusy(false); }
  };

  const requestStart = event => {
    event.preventDefault();
    setError('');
    if (selectedProject?.mode === 'remote' && !activeChatId) {
      setError('Сначала подключите выбранный сервер в чате Nimbus. Для запуска нужен активный SSH-сеанс.');
      return;
    }
    if (accessMode === 'full') setConfirmFullAccess(true);
    else void createRun();
  };

  const stopRun = async () => {
    if (!selectedRunId) return;
    setStopping(true);
    setError('');
    try {
      await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}/stop`, { method: 'POST' });
      setNotice('Запрос на остановку отправлен.');
      await refreshRuns();
    } catch (stopError) {
      setError(stopError.message || 'Не удалось остановить запуск.');
    } finally { setStopping(false); }
  };

  const approveRun = async () => {
    if (!selectedRunId) return;
    setApproving(true);
    setError('');
    try {
      await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}/approve`, { method: 'POST' });
      setNotice('Nimbus продолжит запуск с обновлённой оценкой.');
      await refreshRuns();
      const payload = await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}`);
      setRunDetail(payload?.run || payload);
    } catch (approvalError) {
      setError(approvalError.message || 'Не удалось подтвердить продолжение.');
    } finally { setApproving(false); }
  };

  const deleteRun = async () => {
    if (!selectedRunId) return;
    const hasUnappliedFiles = files.some(file => !file.applied);
    const message = hasUnappliedFiles
      ? 'Удалить запуск и все его изменения, которые ещё не применены? Это нельзя отменить.'
      : 'Удалить историю этого запуска?';
    if (!window.confirm(message)) return;
    setDeleting(true);
    setError('');
    try {
      await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}`, { method: 'DELETE' });
      setRunDetail(null);
      setSelectedRunId('');
      setSelectedFilePaths([]);
      setSelectedFilePath('');
      setNotice('Запуск и его рабочие данные удалены.');
      await refreshRuns();
    } catch (deleteError) {
      setError(deleteError.message || 'Не удалось удалить запуск.');
    } finally { setDeleting(false); }
  };

  const toggleFile = path => setSelectedFilePaths(current => current.includes(path)
    ? current.filter(item => item !== path)
    : [...current, path]);

  const applySelectedFiles = async () => {
    if (!selectedRunId || !selectedFilePaths.length) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}/apply`, {
        method: 'POST', body: JSON.stringify({ paths: selectedFilePaths })
      });
      setNotice(result?.partial
        ? `Применена часть diff (${result.appliedPaths?.length || 0} файлов). Остальные не применены: ${result.error || 'проверьте конфликт и повторите.'}`
        : `Применено файлов: ${result?.appliedPaths?.length ?? selectedFilePaths.length}.`);
      const appliedKeys = new Set(result?.appliedKeys || selectedFilePaths);
      setSelectedFilePaths(current => current.filter(path => !appliedKeys.has(path)));
      await refreshRuns();
      const payload = await request(`/api/agent-runs/${encodeURIComponent(selectedRunId)}`);
      setRunDetail(payload?.run || payload);
    } catch (applyError) {
      setError(applyError.message || 'Не удалось применить выбранные файлы.');
    } finally { setBusy(false); }
  };

  const addCustomRole = event => {
    event.preventDefault();
    const role = newRole.trim().slice(0, 80);
    if (!role || customRoles.some(item => item.toLowerCase() === role.toLowerCase()) || BUILT_IN_ROLES.some(item => item.label.toLowerCase() === role.toLowerCase())) return;
    setCustomRoles(current => [...current, role].slice(-30));
    setNewRole('');
  };

  const removeCustomRole = role => {
    setCustomRoles(current => current.filter(item => item !== role));
    setTasks(current => current.map(task => task.role === `custom:${role}` ? { ...task, role: 'implementer' } : task));
  };

  const detailTasks = Array.isArray(visibleDetail?.tasks) ? visibleDetail.tasks : [];
  const taskMap = useMemo(() => new Map(detailTasks.map(task => [task.id, task])), [detailTasks]);
  const files = Array.isArray(visibleDetail?.files) ? visibleDetail.files : [];
  const selectedFile = files.find(file => file.path === selectedFilePath) || null;
  const projectLabel = project => `${project.name || project.title || 'Проект'}${project.mode === 'remote' ? ' · сервер' : ''}`;

  return <div className="agent-runs-scrim" onMouseDown={event => { if (event.target === event.currentTarget && onClose) onClose(); }}>
    <section className="agent-runs-panel" role="dialog" aria-modal="true" aria-labelledby="agent-runs-title">
      <header className="agent-runs-header">
        <div><span className="agent-runs-eyebrow">NIMBUS · ПАРАЛЛЕЛЬНЫЕ ЗАДАЧИ</span><h2 id="agent-runs-title">Субагенты</h2></div>
        <div className="agent-runs-header-actions"><button type="button" className="agent-runs-refresh" onClick={() => void refreshRuns()} title="Обновить список">Обновить</button>{onClose && <button type="button" className="agent-runs-close" onClick={onClose} aria-label="Закрыть панель">×</button>}</div>
      </header>

      {(error || notice) && <div className={`agent-runs-notice ${error ? 'agent-runs-notice-error' : ''}`} role={error ? 'alert' : 'status'}>{error || notice}<button type="button" onClick={() => { setError(''); setNotice(''); }} aria-label="Скрыть сообщение">×</button></div>}

      <div className="agent-runs-layout">
        <section className="agent-runs-create" aria-labelledby="agent-run-create-title">
          <div className="agent-runs-section-heading"><div><span className="agent-runs-eyebrow">НОВЫЙ ЗАПУСК</span><h3 id="agent-run-create-title">Поставить задачи</h3></div></div>
          <form onSubmit={requestStart}>
            <label className="agent-runs-field"><span>Проект или сервер</span><select value={projectId} onChange={event => setProjectId(event.target.value)}><option value="">Без проекта</option>{projects.map(project => <option key={project.id} value={String(project.id)}>{projectLabel(project)}</option>)}</select></label>
            <label className="agent-runs-field"><span>Модель</span><select value={model} onChange={event => setModel(event.target.value)} disabled={!models.length}><option value="">{models.length ? 'Выберите модель' : 'Модели недоступны'}</option>{models.map(item => { const id = String(item.id || item.name || ''); return <option key={id} value={id}>{item.label || item.name || id}</option>; })}</select></label>

            <div className="agent-runs-mode-group"><span className="agent-runs-label">Рабочая копия</span><label><input type="radio" name="agent-workspace-mode" value="isolated" checked={workspaceMode === 'isolated'} onChange={() => setWorkspaceMode('isolated')}/><span>Отдельная копия для каждой задачи</span></label><label><input type="radio" name="agent-workspace-mode" value="shared" checked={workspaceMode === 'shared'} onChange={() => setWorkspaceMode('shared')}/><span>Общая копия запуска</span></label><small>Файловые изменения остаются в копии до применения выбранного diff.</small></div>

            <div className="agent-runs-mode-group"><span className="agent-runs-label">Доступ</span><label><input type="radio" name="agent-access-mode" value="isolated" checked={accessMode === 'isolated'} onChange={() => setAccessMode('isolated')}/><span>Только выбранный проект · изолированно</span></label><label><input type="radio" name="agent-access-mode" value="full" checked={accessMode === 'full'} onChange={() => setAccessMode('full')}/><span>Полный доступ к файлам Mac, сети и Nimbus</span></label><small>{accessMode === 'full' ? 'Агент сможет читать файлы Mac и обращаться к сети, проектам и серверам Nimbus. Токены приложения не передаются в командную среду; вывод с признаками секрета блокируется.' : 'Изолированный режим не передаёт агентам доступ к остальным данным Mac.'}</small></div>

            <div className="agent-runs-task-list">
              {tasks.map((task, index) => <fieldset className="agent-runs-task-card" key={task.id}>
                <legend>Задача {index + 1}</legend>
                {tasks.length > 1 && <button type="button" className="agent-runs-task-remove" onClick={() => removeTask(task.id)} aria-label={`Удалить задачу ${index + 1}`}>×</button>}
                <label className="agent-runs-field"><span>Короткое название</span><input value={task.title} maxLength={120} onChange={event => updateTask(task.id, { title: event.target.value })} placeholder="Например, проверить безопасность"/></label>
                <label className="agent-runs-field"><span>Роль</span><select value={task.role} onChange={event => updateTask(task.id, { role: event.target.value })}>
                  {BUILT_IN_ROLES.map(role => <option key={role.id} value={role.id}>{role.label}</option>)}
                  {customRoles.map(role => <option key={`custom-${role}`} value={`custom:${role}`}>{role} · своя роль</option>)}
                  <option value="custom">Новая своя роль…</option><option value="free">Свободная инструкция</option>
                </select></label>
                {task.role === 'custom' && <label className="agent-runs-field"><span>Название роли</span><input required maxLength={80} value={task.customRole} onChange={event => updateTask(task.id, { customRole: event.target.value })} placeholder="Например, UX-аудитор"/></label>}
                {task.role.startsWith('custom:') && <div className="agent-runs-custom-role-row"><span>Своя роль: {task.role.slice(7)}</span><button type="button" onClick={() => removeCustomRole(task.role.slice(7))}>Удалить роль</button></div>}
                <label className="agent-runs-field"><span>Инструкция</span><textarea required minLength={8} maxLength={8000} rows={4} value={task.prompt} onChange={event => updateTask(task.id, { prompt: event.target.value })} placeholder={task.role === 'free' ? 'Опишите задачу и ожидаемый результат.' : 'Что именно должен сделать агент?'}/></label>
              </fieldset>)}
            </div>
            <button type="button" className="agent-runs-add-task" onClick={addTask}>＋ Добавить задачу</button>

            <div className="agent-runs-custom-role-form">
              <label className="agent-runs-field"><span>Сохранить свою роль</span><div><input maxLength={80} value={newRole} onChange={event => setNewRole(event.target.value)} placeholder="Название роли"/><button type="button" onClick={addCustomRole} disabled={!newRole.trim()}>Добавить</button></div></label>
            </div>

            {selectedProject?.mode === 'remote' && <div className="agent-runs-remote-note">Для удалённого проекта требуется активное SSH-подключение к выбранному серверу в чате.</div>}
            <div className="agent-runs-cost-note">Nimbus рекомендует выполнять до {recommendedParallelism(tasks.length)} задач параллельно на этом Mac. Оценка для выбранной модели: {(() => { const selected = models.find(item => String(item.id || item.name) === model); if (!selected || !Number.isSafeInteger(selected.inputKopecksPerMillion) || !Number.isSafeInteger(selected.outputKopecksPerMillion)) return 'тариф не опубликован'; const estimate = Math.ceil((80_000 * selected.inputKopecksPerMillion + 16_000 * selected.outputKopecksPerMillion) * tasks.length / 1_000_000); return `${(estimate / 100).toFixed(2)} ₽ для ${tasks.length} задач`; })()}. Это ориентир, сумма зависит от числа ходов и размера контекста. Денежного лимита нет.</div>
            <button type="submit" className="agent-runs-start" disabled={busy || !model}>{busy ? 'Запускаем…' : accessMode === 'full' ? 'Продолжить к подтверждению' : 'Запустить агентов'}</button>
          </form>
        </section>

        <section className="agent-runs-results" aria-labelledby="agent-runs-results-title">
          <div className="agent-runs-section-heading"><div><span className="agent-runs-eyebrow">ЗАПУСКИ И РЕЗУЛЬТАТЫ</span><h3 id="agent-runs-results-title">Рабочая очередь</h3></div><span className="agent-runs-count">{runs.length}</span></div>
          <div className="agent-runs-results-layout">
            <aside className="agent-runs-list" aria-label="Список запусков">
              {sortedRuns.map(run => {
                const status = String(run.status || 'pending').toLowerCase();
                const stateClass = STATUS_CLASS[status] || 'queued';
                return <button type="button" key={run.id} className={`agent-runs-row ${String(run.id) === selectedRunId ? 'agent-runs-row-selected' : ''}`} onClick={() => setSelectedRunId(String(run.id))}>
                  <span className={`agent-runs-status-dot agent-runs-status-${stateClass}`}/><span className="agent-runs-row-copy"><strong>{run.title || run.projectName || projectLabel(projects.find(project => String(project.id) === String(run.projectId)) || {})}</strong><small>{taskStatusLabel(status)}{run.createdAt ? ` · ${formatTime(run.createdAt)}` : ''}</small></span>
                </button>;
              })}
              {!runs.length && <div className="agent-runs-empty-list">Запусков пока нет.</div>}
            </aside>

            <div className="agent-runs-detail">
              {visibleDetail ? <>
                <div className="agent-runs-detail-head"><div><strong>{visibleDetail.title || visibleDetail.projectName || 'Запуск Nimbus'}</strong><span className={`agent-runs-status-pill agent-runs-status-${STATUS_CLASS[String(visibleDetail.status || '').toLowerCase()] || 'queued'}`}>{taskStatusLabel(visibleDetail.status)}</span></div><div className="agent-runs-detail-actions">{activeRun && <button type="button" className="agent-runs-stop" onClick={() => void stopRun()} disabled={stopping}>{stopping ? 'Останавливаем…' : 'Остановить'}</button>}{!activeRun && <button type="button" className="agent-runs-discard" onClick={() => void deleteRun()} disabled={deleting}>{deleting ? 'Удаляем…' : 'Удалить запуск'}</button>}</div></div>
                <div className="agent-runs-meta">{visibleDetail.projectName || selectedProject?.name || 'Проект Nimbus'}{visibleDetail.model ? ` · ${visibleDetail.model}` : ''}{visibleDetail.workspaceMode ? ` · ${visibleDetail.workspaceMode === 'shared' ? 'общая копия' : 'отдельные копии'}` : ''}</div>
                {(visibleDetail.estimatedCostKopecks != null || visibleDetail.actualCostKopecks != null) && <div className="agent-runs-cost-summary">Оценка: {visibleDetail.estimatedCostKopecks == null ? 'тариф не опубликован' : `${(visibleDetail.estimatedCostKopecks / 100).toFixed(2)} ₽`}{visibleDetail.actualCostKopecks != null ? ` · по учёту модели: ${(visibleDetail.actualCostKopecks / 100).toFixed(2)} ₽` : ''}</div>}
                {visibleDetail.approvalRequest && <div className="agent-runs-approval" role="alert"><div><strong>Нужно подтвердить продолжение</strong><p>{visibleDetail.approvalRequest.message}</p></div><button type="button" onClick={() => void approveRun()} disabled={approving}>{approving ? 'Продолжаем…' : 'Продолжить'}</button></div>}
                {visibleDetail.sharedWorkspaceWarning && <div className="agent-runs-conflict-warning" role="status"><span>{visibleDetail.sharedWorkspaceWarning}</span>{Array.isArray(visibleDetail.sharedConflicts) && visibleDetail.sharedConflicts.length > 0 && <div className="agent-runs-conflict-files">{visibleDetail.sharedConflicts.map(conflict => <button key={conflict.path} type="button" onClick={() => setSelectedFilePath(`shared:${conflict.path}`)}><code>{conflict.path}</code><span>{conflict.participants?.map(item => item.title || roleLabel(item.role)).join(' · ')}</span></button>)}</div>}</div>}
                {Array.isArray(visibleDetail.tasks) && <div className="agent-runs-task-tree" aria-label="Задачи агентов">{detailTasks.map(task => {
                  const depth = taskDepth(task, taskMap);
                  const status = String(task.status || '').toLowerCase();
                  return <article className="agent-runs-task-result" data-depth={depth} key={task.id}>
                    <div className="agent-runs-task-result-head"><span className={`agent-runs-status-dot agent-runs-status-${STATUS_CLASS[status] || 'queued'}`}/><strong>{task.title || roleLabel(task.role)}</strong><small>{roleLabel(task.role)} · {taskStatusLabel(status)}</small></div>
                    {task.summary && <p>{task.summary}</p>}{task.error && <p className="agent-runs-task-error">{task.error}</p>}
                  </article>;
                })}{!detailTasks.length && <div className="agent-runs-empty-detail">Задачи появятся после начала работы.</div>}</div>}

                <div className="agent-runs-diff-section"><div className="agent-runs-diff-heading"><div><strong>Изменения файлов</strong><small>Отметьте файлы, которые хотите применить. За один раз можно выбрать до 1 000.</small></div><button type="button" onClick={() => { const available = files.filter(file => !file.applied); setSelectedFilePaths(available.slice(0, 1000).map(file => file.path)); setNotice(available.length > 1000 ? 'Выбраны первые 1 000 файлов. Примените их, затем выберите оставшиеся.' : ''); }} disabled={!files.some(file => !file.applied)}>Выбрать до 1 000</button></div>
                  {files.length ? <>
                    <div className="agent-runs-file-list">{files.map(file => <div className={`agent-runs-file-row ${file.path === selectedFilePath ? 'agent-runs-file-row-active' : ''}`} key={file.path}>
                      <label className="agent-runs-file-check"><input type="checkbox" checked={selectedFilePaths.includes(file.path)} disabled={file.applied} onChange={() => toggleFile(file.path)}/><span className="agent-runs-visually-hidden">Выбрать {file.displayPath || file.path}</span></label><button type="button" className="agent-runs-file-open" onClick={() => setSelectedFilePath(file.path)}><code>{file.displayPath || file.path}</code><span>{file.applied ? 'Применено' : fileStatusLabel(file.status)}</span></button>
                    </div>)}</div>
                    {selectedFile && <div className="agent-runs-diff-view"><div className="agent-runs-diff-pane"><span>До</span><pre>{selectedFile.before ?? 'Файл отсутствует'}</pre></div><div className="agent-runs-diff-pane agent-runs-diff-after"><span>После</span><pre>{selectedFile.after ?? 'Файл удалён'}</pre></div></div>}
                    <div className="agent-runs-apply-row"><span>{activeRun ? 'Применение доступно после остановки всех агентов' : `${selectedFilePaths.length} выбрано`}</span><button type="button" onClick={() => void applySelectedFiles()} disabled={activeRun || busy || !selectedFilePaths.length}>{busy ? 'Применяем…' : 'Применить выбранное'}</button></div>
                  </> : <div className="agent-runs-empty-detail">Файловых изменений пока нет.</div>}
                </div>
              </> : <div className="agent-runs-empty-detail">Выберите запуск или создайте задачи для агентов.</div>}
            </div>
          </div>
        </section>
      </div>
    </section>

    {confirmFullAccess && <div className="agent-runs-confirm-scrim"><section className="agent-runs-confirm" role="alertdialog" aria-modal="true" aria-labelledby="agent-full-access-title"><span className="agent-runs-eyebrow">ПОЛНЫЙ РЕЖИМ</span><h3 id="agent-full-access-title">Подтвердить полный доступ?</h3><p>Агенты смогут читать файлы Mac, обращаться к сети, проектам и серверам Nimbus. Сетевые действия могут изменить серверы, базы данных и внешние сервисы сразу. Файловые изменения будут показаны отдельно для ревью. Токены Nimbus не передаются в командную среду, а вывод с признаками секрета блокируется. Расходы не ограничены денежным лимитом.</p><div><button type="button" className="agent-runs-cancel-confirm" onClick={() => setConfirmFullAccess(false)}>Назад</button><button type="button" className="agent-runs-confirm-full" onClick={() => void createRun()} disabled={busy}>{busy ? 'Запускаем…' : 'Подтвердить и запустить'}</button></div></section></div>}
  </div>;
}
