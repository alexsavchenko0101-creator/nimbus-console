import React, { useEffect, useMemo, useState } from 'react';
import { phases, tasks as initialTasks, content as initialContent } from '../nimbus-tracker-data.js';

const STORAGE_PREFIX = 'nimbus-launch-tracker:v2:';
const LEGACY_STORAGE_KEY = 'nimbus-launch-tracker:v1';
const LEGACY_MIGRATION_KEY = 'nimbus-launch-tracker:v1:migrated-to-project';
const TASK_STATUSES = ['todo', 'in-progress', 'done'];
const CONTENT_STATUSES = ['idea', 'planned', 'in-progress', 'done'];

function parseProgress(value) {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readProgress(projectId) {
  if (!projectId) return {};

  const projectStorageKey = `${STORAGE_PREFIX}${encodeURIComponent(projectId)}`;
  try {
    const saved = localStorage.getItem(projectStorageKey);
    if (saved !== null) return parseProgress(saved);

    // The old tracker was global. Assign that one-time state to the first
    // project opened after upgrade so the remaining projects start clean.
    if (!localStorage.getItem(LEGACY_MIGRATION_KEY)) {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy !== null) {
        const progress = parseProgress(legacy);
        localStorage.setItem(projectStorageKey, JSON.stringify(progress));
        localStorage.setItem(LEGACY_MIGRATION_KEY, projectId);
        return progress;
      }
    }
  } catch {
    return {};
  }

  return {};
}

function restoreStatuses(items, savedStatuses, validStatuses) {
  return items.map(item => ({
    ...item,
    status: validStatuses.includes(savedStatuses?.[item.id]) ? savedStatuses[item.id] : item.status
  }));
}

function restoreTasks(progress) {
  if (Array.isArray(progress?.tasks)) {
    const savedById = new Map(progress.tasks.filter(task => task && typeof task.id === 'string').map(task => [task.id, task]));
    return [
      ...initialTasks.map(task => ({ ...task, ...(savedById.get(task.id) || {}) })),
      ...progress.tasks.filter(task => task && typeof task.id === 'string' && !initialTasks.some(base => base.id === task.id))
    ];
  }
  return restoreStatuses(initialTasks, progress?.tasks, TASK_STATUSES);
}

// Icon component (используется из main.jsx)
const Icon = ({ name, size = 18 }) => {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const paths = {
    close: <><path d="M18 6L6 18M6 6l12 12"/></>,
    checkCircle: <><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></>,
    circle: <><circle cx="12" cy="12" r="10"/></>,
    calendar: <><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>,
    target: <><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></>,
    play: <><polygon points="5 3 19 12 5 21 5 3"/></>,
    video: <><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><path d="m7 2 5 5-5 5"/></>,
  };
  return <svg {...shared} aria-hidden="true">{paths[name]}</svg>;
};

// Вычисление прогресса задач для фазы
function calculatePhaseProgress(phaseId, tasksList) {
  const phaseTasks = tasksList.filter(task => task.phase === phaseId);
  if (phaseTasks.length === 0) return 0;
  const completedTasks = phaseTasks.filter(t => t.status === 'done').length;
  return Math.round((completedTasks / phaseTasks.length) * 100);
}

// Статус фазы на основе дат
function parseLocalDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function getPhaseStatus(phase, progress) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = parseLocalDate(phase.start);
  const endExclusive = parseLocalDate(phase.end);
  endExclusive.setDate(endExclusive.getDate() + 1);

  if (progress === 100) return 'completed';
  if (today < start) return 'upcoming';
  if (today >= endExclusive) return 'overdue';
  return 'active';
}

// Форматирование даты
function formatDate(dateStr) {
  const date = parseLocalDate(dateStr);
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

// Компонент карточки фазы
function PhaseCard({ phase, tasksList, onSelect, isSelected }) {
  const progress = calculatePhaseProgress(phase.id, tasksList);
  const status = getPhaseStatus(phase, progress);
  const phaseTasks = tasksList.filter(task => task.phase === phase.id);
  const completedCount = phaseTasks.filter(t => t.status === 'done').length;
  
  return (
    <button 
      type="button"
      className={`tracker-phase-card tracker-phase-${status} ${isSelected ? 'tracker-phase-selected' : ''}`}
      aria-pressed={isSelected}
      onClick={() => onSelect(phase.id)}
    >
      <div className="tracker-phase-header">
        <div className="tracker-phase-id">{phase.id}</div>
        <div className="tracker-phase-progress-badge">{progress}%</div>
      </div>
      <h3 className="tracker-phase-title">{phase.title}</h3>
      <p className="tracker-phase-short">{phase.short}</p>
      <div className="tracker-phase-dates">
        <Icon name="calendar" size={14}/>
        <span>{phase.dates}</span>
      </div>
      <div className="tracker-phase-stats">
        <span>{completedCount} / {phaseTasks.length} задач</span>
      </div>
      <div className="tracker-phase-progress-bar">
        <div className="tracker-phase-progress-fill" style={{ width: `${progress}%` }}/>
      </div>
    </button>
  );
}

// Компонент задачи
function TaskItem({ task, onStatusChange }) {
  const priorityLabels = { P0: 'Критично', P1: 'Высокий', P2: 'Средний' };
  const statusLabels = { todo: 'К выполнению', done: 'Завершено', 'in-progress': 'В работе' };
  
  return (
    <div className={`tracker-task-item tracker-task-${task.status}`}>
      <div className="tracker-task-icon">
        <Icon name={task.status === 'done' ? 'checkCircle' : 'circle'} size={20}/>
      </div>
      <div className="tracker-task-content">
        <div className="tracker-task-header">
          <div className="tracker-task-id-title">
            <span className="tracker-task-id">{task.id}</span>
            <h4 className="tracker-task-title">{task.title}</h4>
          </div>
          <div className="tracker-task-meta">
            <span className={`tracker-task-priority tracker-priority-${task.priority.toLowerCase()}`}>
              {priorityLabels[task.priority] || task.priority}
            </span>
            {task.estimate && <span className="tracker-task-estimate">{task.estimate}</span>}
          </div>
        </div>
        <p className="tracker-task-description">{task.description}</p>
        <div className="tracker-task-footer">
          <label className="tracker-task-status-label">
            <span className="sr-only">Статус задачи {task.id}</span>
            <select
              className={`tracker-task-status tracker-status-${task.status}`}
              value={task.status}
              onChange={event => onStatusChange(task.id, event.target.value)}
              aria-label={`Статус задачи ${task.id}`}
            >
              {TASK_STATUSES.map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>
          </label>
          {task.due && (
            <span className="tracker-task-due">
              <Icon name="calendar" size={12}/>
              {formatDate(task.due)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ContentItem({ item, onStatusChange }) {
  const statusLabels = { idea: 'Идея', planned: 'Запланировано', 'in-progress': 'В работе', done: 'Готово' };
  return (
    <article className="tracker-content-item">
      <div className="tracker-content-item-main">
        <div className="tracker-content-item-heading">
          <span className="tracker-task-id">{item.id}</span>
          <span className="tracker-content-type">{item.type}</span>
          {item.due && <span className="tracker-content-due">{formatDate(item.due)}</span>}
        </div>
        <h4>{item.title}</h4>
        <p>{item.description}</p>
      </div>
      <label className="tracker-task-status-label">
        <span className="sr-only">Статус материала {item.id}</span>
        <select
          className={`tracker-task-status tracker-status-${item.status}`}
          value={item.status}
          onChange={event => onStatusChange(item.id, event.target.value)}
          aria-label={`Статус материала ${item.id}`}
        >
          {CONTENT_STATUSES.map(status => <option key={status} value={status}>{statusLabels[status]}</option>)}
        </select>
      </label>
    </article>
  );
}

// Основной компонент модального окна
export default function ProgressTrackerModal({ project, model, onClose }) {
  const projectId = project?.id == null ? '' : String(project.id);
  const trackerAgentAvailable = project?.mode === 'local';
  const storageKey = projectId ? `${STORAGE_PREFIX}${encodeURIComponent(projectId)}` : null;
  const [selectedPhase, setSelectedPhase] = useState(null);
  const [filterStatus, setFilterStatus] = useState('all'); // all, todo, done
  const [filterPriority, setFilterPriority] = useState('all'); // all, P0, P1, P2
  const [view, setView] = useState('tasks');
  const [taskList, setTaskList] = useState(() => restoreTasks(readProgress(projectId)));
  const [contentList, setContentList] = useState(() => restoreStatuses(initialContent, readProgress(projectId).content, CONTENT_STATUSES));
  const [agentInstruction, setAgentInstruction] = useState('');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentMessage, setAgentMessage] = useState('');
  const [agentError, setAgentError] = useState('');
  const [agentReport, setAgentReport] = useState(() => readProgress(projectId).analysis || '');
  const [agentReportAt, setAgentReportAt] = useState(() => readProgress(projectId).analysisAt || null);

  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        tasks: taskList,
        content: Object.fromEntries(contentList.map(item => [item.id, item.status])),
        analysis: agentReport,
        analysisAt: agentReportAt
      }));
    } catch (error) {
      console.error('Не удалось сохранить прогресс трекера:', error);
    }
  }, [storageKey, taskList, contentList, agentReport, agentReportAt]);

  const runTrackerAgent = async () => {
    if (!projectId || agentBusy) return;
    setAgentBusy(true);
    setAgentError('');
    setAgentMessage('Агент изучает состояние проекта…');
    try {
      const response = await fetch('/api/tracker/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, model, instruction: agentInstruction, tasks: taskList, phases })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `Ошибка агента (${response.status})`);
      const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
      const changes = Array.isArray(payload.changes) ? payload.changes : [];

      if (!summary && !changes.length) {
        throw new Error('Агент не вернул анализ и не создал задачи. Попробуйте снова с уточнённым запросом.');
      }

      if (changes.length) {
        setTaskList(current => {
          const next = [...current];
          for (const change of changes) {
            if (!change?.task?.id) continue;
            const index = next.findIndex(task => task.id === change.task.id);
            if (change.type === 'create' && index < 0) next.push(change.task);
            else if (change.type === 'update' && index >= 0) next[index] = { ...next[index], ...change.task };
          }
          return next;
        });
        const addedCount = changes.filter(ch => ch.type === 'create').length;
        const updatedCount = changes.filter(ch => ch.type === 'update').length;
        const changeSummary = [
          addedCount && `добавлено ${addedCount}`,
          updatedCount && `обновлено ${updatedCount}`
        ].filter(Boolean).join(', ');
        const report = summary || `Агент изменил задачи: ${changeSummary}.`;
        setAgentReport(`${report}\n\n**Изменения задач:** ${changeSummary}`);
        setAgentReportAt(Date.now());
        setAgentMessage(`Анализ завершён · ${changeSummary}`);
      } else {
        setAgentReport(summary);
        setAgentReportAt(Date.now());
        setAgentMessage('Анализ проекта завершён · задачи не изменены');
      }
    } catch (error) {
      setAgentError(error.message || 'Не удалось запустить агента трекера.');
      setAgentMessage('');
    } finally {
      setAgentBusy(false);
    }
  };

  const changeTaskStatus = (taskId, status) => {
    if (!TASK_STATUSES.includes(status)) return;
    setTaskList(current => current.map(task => task.id === taskId ? { ...task, status } : task));
  };

  const changeContentStatus = (itemId, status) => {
    if (!CONTENT_STATUSES.includes(status)) return;
    setContentList(current => current.map(item => item.id === itemId ? { ...item, status } : item));
  };
  
  // Общая статистика
  const stats = useMemo(() => {
    const totalTasks = taskList.length;
    const completedTasks = taskList.filter(task => task.status === 'done').length;
    const inProgressTasks = taskList.filter(task => task.status === 'in-progress').length;
    const overallProgress = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;
    
    return { totalTasks, completedTasks, inProgressTasks, overallProgress };
  }, [taskList]);
  
  // Фильтрованные задачи
  const filteredTasks = useMemo(() => {
    let filtered = taskList;
    
    // Фильтр по фазе
    if (selectedPhase) {
      filtered = filtered.filter(t => t.phase === selectedPhase);
    }
    
    // Фильтр по статусу
    if (filterStatus !== 'all') {
      filtered = filtered.filter(t => t.status === filterStatus);
    }
    
    // Фильтр по приоритету
    if (filterPriority !== 'all') {
      filtered = filtered.filter(t => t.priority === filterPriority);
    }
    
    return filtered;
  }, [taskList, selectedPhase, filterStatus, filterPriority]);
  
  // Группировка по lane
  const tasksByLane = useMemo(() => {
    const grouped = { product: [], growth: [], content: [] };
    filteredTasks.forEach(task => {
      if (grouped[task.lane]) {
        grouped[task.lane].push(task);
      }
    });
    return grouped;
  }, [filteredTasks]);
  
  const selectedPhaseData = selectedPhase ? phases.find(phase => phase.id === selectedPhase) : null;
  const completedContent = contentList.filter(item => item.status === 'done').length;
  
  return (
    <div className="modal-scrim tracker-scrim" onMouseDown={event => { 
      if (event.target === event.currentTarget) onClose(); 
    }}>
      <section className="modal tracker-modal" role="dialog" aria-modal="true" aria-labelledby="tracker-title">
        <header className="modal-head tracker-header">
          <div>
            <span className="eyebrow">ТРЕКЕР ПРОЕКТА</span>
            <h2 id="tracker-title">{project?.name || 'Прогресс проекта'}</h2>
            <div className="tracker-overall-progress">
              <div className="tracker-overall-stats">
                <span className="tracker-stat-primary">{stats.overallProgress}% завершено</span>
                <span className="tracker-stat-secondary">{stats.completedTasks}/{stats.totalTasks} завершено · {stats.inProgressTasks} в работе</span>
              </div>
              <div className="tracker-overall-bar">
                <div className="tracker-overall-fill" style={{ width: `${stats.overallProgress}%` }}/>
              </div>
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Закрыть">
            <Icon name="close"/>
          </button>
        </header>
        
        <div className="tracker-content">
          <div className="tracker-view-tabs" role="tablist" aria-label="Раздел трекера">
            <button type="button" role="tab" aria-selected={view === 'tasks'} className={view === 'tasks' ? 'tracker-view-tab-active' : ''} onClick={() => setView('tasks')}>
              Задачи <span>{taskList.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={view === 'content'} className={view === 'content' ? 'tracker-view-tab-active' : ''} onClick={() => setView('content')}>
              Контент <span>{completedContent}/{contentList.length}</span>
            </button>
          </div>

          {view === 'tasks' ? <>
            <div className="tracker-phases-section">
              <h3 className="tracker-section-title">Этапы запуска</h3>
              <div className="tracker-phases-grid">
                {phases.map(phase => (
                  <PhaseCard
                    key={phase.id}
                    phase={phase}
                    tasksList={taskList}
                    onSelect={setSelectedPhase}
                    isSelected={selectedPhase === phase.id}
                  />
                ))}
              </div>
            </div>
          
            <div className="tracker-tasks-section">
            <div className="tracker-tasks-header">
              <div>
                {selectedPhaseData ? (
                  <>
                    <h3 className="tracker-section-title">
                      {selectedPhaseData.id}: {selectedPhaseData.title}
                    </h3>
                    <p className="tracker-phase-goal">{selectedPhaseData.goal}</p>
                  </>
                ) : (
                  <h3 className="tracker-section-title">Все задачи</h3>
                )}
              </div>
              <div className="tracker-agent-actions">
                <input
                  className="tracker-agent-input"
                  value={agentInstruction}
                  onChange={event => setAgentInstruction(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); runTrackerAgent(); } }}
                  maxLength={4000}
                  placeholder="Уточнить анализ или дать поручение…"
                  aria-label="Уточнение анализа или поручение агенту трекера"
                  disabled={agentBusy}
                />
                <button type="button" className="button button-primary tracker-agent-button" onClick={runTrackerAgent} disabled={agentBusy || !projectId || !trackerAgentAvailable} title={trackerAgentAvailable ? 'Проверить структуру, реализацию, прогресс и риски проекта' : 'AI-агент трекера пока работает только с локальными проектами'}>
                  {agentBusy ? 'Анализ…' : 'Анализ проекта'}
                </button>
              </div>
              {selectedPhase && (
                <button 
                  className="text-button" 
                  onClick={() => setSelectedPhase(null)}
                >
                  Показать все фазы
                </button>
              )}
            </div>
            {!trackerAgentAvailable && <div className="tracker-agent-result">AI-агент доступен для локальных проектов. Задачи и статусы удалённого проекта по-прежнему можно вести вручную.</div>}
            {agentBusy && agentMessage && <div className="tracker-agent-progress" role="status">{agentMessage}</div>}
            {agentError && <div className="tracker-agent-result tracker-agent-error" role="alert">{agentError}</div>}
            {agentMessage && !agentBusy && <div className="tracker-agent-progress" role="status">{agentMessage}</div>}
            {agentReport && <div className="tracker-agent-report"><div className="tracker-agent-report-title">Результат анализа{agentReportAt ? ` · ${new Date(agentReportAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</div><div className="tracker-agent-result">{agentReport}</div></div>}
            
            {/* Фильтры */}
            <div className="tracker-filters">
              <div className="tracker-filter-group">
                <label>Статус:</label>
                <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
                  <option value="all">Все</option>
                  <option value="todo">К выполнению</option>
                  <option value="in-progress">В работе</option>
                  <option value="done">Завершено</option>
                </select>
              </div>
              <div className="tracker-filter-group">
                <label>Приоритет:</label>
                <select value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
                  <option value="all">Все</option>
                  <option value="P0">Критично</option>
                  <option value="P1">Высокий</option>
                  <option value="P2">Средний</option>
                </select>
              </div>
            </div>
            
            {/* Задачи по категориям */}
            <div className="tracker-tasks-lanes">
              {Object.entries(tasksByLane).map(([lane, laneTasks]) => {
                if (laneTasks.length === 0) return null;
                
                const laneLabels = {
                  product: 'Продукт',
                  growth: 'Рост',
                  content: 'Контент'
                };
                
                return (
                  <div key={lane} className="tracker-lane">
                    <h4 className="tracker-lane-title">
                      {laneLabels[lane]} 
                      <span className="tracker-lane-count">({laneTasks.length})</span>
                    </h4>
                    <div className="tracker-tasks-list">
                      {laneTasks.map(task => (
                        <TaskItem key={task.id} task={task} onStatusChange={changeTaskStatus}/>
                      ))}
                    </div>
                  </div>
                );
              })}
              
              {filteredTasks.length === 0 && (
                <div className="tracker-empty">
                  <p>Нет задач, соответствующих выбранным фильтрам</p>
                </div>
              )}
            </div>
            </div>
          </> : <section className="tracker-content-section">
            <div className="tracker-tasks-header">
              <div>
                <h3 className="tracker-section-title">Материалы к запуску</h3>
                <p className="tracker-phase-goal">Отмечайте идеи и готовность публикаций. Статусы сохраняются на этом устройстве.</p>
              </div>
            </div>
            <div className="tracker-content-list">
              {contentList.map(item => <ContentItem key={item.id} item={item} onStatusChange={changeContentStatus}/>) }
            </div>
          </section>}
        </div>
        
        <footer className="modal-foot tracker-footer">
          <span className="tracker-footer-info">
            <Icon name="target" size={15}/>
            Целевая дата запуска: 15 апреля 2027
          </span>
          <div>
            <button className="button button-quiet" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
