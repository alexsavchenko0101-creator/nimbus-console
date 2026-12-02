import React, { useState, useMemo } from 'react';

// Импорт данных трекера
const { phases, tasks, content } = typeof window !== 'undefined' && window.trackerData 
  ? window.trackerData 
  : require('../nimbus-tracker-data.js');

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
  const phaseTasks = tasksList.filter(t => t.phase === phaseId);
  if (phaseTasks.length === 0) return 0;
  const completedTasks = phaseTasks.filter(t => t.status === 'done').length;
  return Math.round((completedTasks / phaseTasks.length) * 100);
}

// Статус фазы на основе дат
function getPhaseStatus(phase) {
  const now = new Date();
  const start = new Date(phase.start);
  const end = new Date(phase.end);
  
  if (now < start) return 'upcoming';
  if (now > end) return 'completed';
  return 'active';
}

// Форматирование даты
function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

// Компонент карточки фазы
function PhaseCard({ phase, onSelect, isSelected }) {
  const progress = calculatePhaseProgress(phase.id, tasks);
  const status = getPhaseStatus(phase);
  const phaseTasks = tasks.filter(t => t.phase === phase.id);
  const completedCount = phaseTasks.filter(t => t.status === 'done').length;
  
  return (
    <button 
      className={`tracker-phase-card tracker-phase-${status} ${isSelected ? 'tracker-phase-selected' : ''}`}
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
function TaskItem({ task }) {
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
          <span className={`tracker-task-status tracker-status-${task.status}`}>
            {statusLabels[task.status] || task.status}
          </span>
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

// Основной компонент модального окна
export default function ProgressTrackerModal({ onClose }) {
  const [selectedPhase, setSelectedPhase] = useState(null);
  const [filterStatus, setFilterStatus] = useState('all'); // all, todo, done
  const [filterPriority, setFilterPriority] = useState('all'); // all, P0, P1, P2
  
  // Общая статистика
  const stats = useMemo(() => {
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter(t => t.status === 'done').length;
    const inProgressTasks = tasks.filter(t => t.status === 'in-progress').length;
    const todoTasks = tasks.filter(t => t.status === 'todo').length;
    const overallProgress = Math.round((completedTasks / totalTasks) * 100);
    
    return { totalTasks, completedTasks, inProgressTasks, todoTasks, overallProgress };
  }, []);
  
  // Фильтрованные задачи
  const filteredTasks = useMemo(() => {
    let filtered = tasks;
    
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
  }, [selectedPhase, filterStatus, filterPriority]);
  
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
  
  const selectedPhaseData = selectedPhase ? phases.find(p => p.id === selectedPhase) : null;
  
  return (
    <div className="modal-scrim tracker-scrim" onMouseDown={event => { 
      if (event.target === event.currentTarget) onClose(); 
    }}>
      <section className="modal tracker-modal" role="dialog" aria-modal="true" aria-labelledby="tracker-title">
        <header className="modal-head tracker-header">
          <div>
            <span className="eyebrow">NIMBUS LAUNCH TRACKER</span>
            <h2 id="tracker-title">Прогресс запуска продукта</h2>
            <div className="tracker-overall-progress">
              <div className="tracker-overall-stats">
                <span className="tracker-stat-primary">{stats.overallProgress}% завершено</span>
                <span className="tracker-stat-secondary">
                  {stats.completedTasks} / {stats.totalTasks} задач
                </span>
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
          {/* Список фаз */}
          <div className="tracker-phases-section">
            <h3 className="tracker-section-title">Этапы запуска</h3>
            <div className="tracker-phases-grid">
              {phases.map(phase => (
                <PhaseCard 
                  key={phase.id} 
                  phase={phase} 
                  onSelect={setSelectedPhase}
                  isSelected={selectedPhase === phase.id}
                />
              ))}
            </div>
          </div>
          
          {/* Детали выбранной фазы или все задачи */}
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
              {selectedPhase && (
                <button 
                  className="text-button" 
                  onClick={() => setSelectedPhase(null)}
                >
                  Показать все фазы
                </button>
              )}
            </div>
            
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
                        <TaskItem key={task.id} task={task}/>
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
