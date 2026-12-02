import React from 'react';

// Icon component (должен быть импортирован из main.jsx или передан как проп)
const Icon = ({ name, size = 18 }) => {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const paths = {
    plus: <><path d="M12 5v14M5 12h14" /></>,
    folder: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/></>,
    folderOpen: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 10h18l-2 9H5l-2-9Z"/><path d="M3 10V7"/></>,
  };
  return <svg {...shared} aria-hidden="true">{paths[name]}</svg>;
};

/**
 * ProjectTracker - компонент для отображения и управления проектами
 * @param {Object} props
 * @param {Array} props.projects - Список всех проектов
 * @param {Object} props.selectedProject - Текущий выбранный проект
 * @param {Function} props.onProjectSelect - Callback для выбора проекта
 * @param {Function} props.onCreateProject - Callback для создания нового проекта
 * @param {Function} props.onOpenProject - Callback для открытия существующего проекта
 */
export default function ProjectTracker({ 
  projects = [], 
  selectedProject = null, 
  onProjectSelect = () => {}, 
  onCreateProject = () => {},
  onOpenProject = () => {}
}) {
  return (
    <div className="project-tracker">
      <div className="project-tracker-header">
        <h3>Проекты</h3>
        <div className="project-tracker-actions">
          <button 
            className="project-tracker-btn project-tracker-btn-secondary"
            onClick={onOpenProject} 
            aria-label="Открыть существующий проект" 
            title="Открыть папку проекта"
          >
            <Icon name="folderOpen" size={15}/>
          </button>
          <button 
            className="project-tracker-btn project-tracker-btn-primary"
            onClick={onCreateProject} 
            aria-label="Создать проект" 
            title="Создать проект"
          >
            <Icon name="plus" size={15}/>
          </button>
        </div>
      </div>
      <div className="project-tracker-list">
        {projects.map(project => (
          <div
            key={project.id} 
            className={`project-tracker-item ${selectedProject?.id === project.id ? 'project-tracker-item-active' : ''}`} 
            onClick={() => onProjectSelect(project)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onProjectSelect(project); }}
          >
            <div className="project-tracker-item-icon">
              <Icon name="folder" size={18}/>
            </div>
            <div className="project-tracker-item-content">
              <div className="project-tracker-item-name">{project.name}</div>
              <div className="project-tracker-item-path">{project.path}</div>
            </div>
          </div>
        ))}
        {!projects.length && (
          <div className="project-tracker-empty">
            <p>Нет проектов</p>
            <small>Создайте локальный проект или подключите сервер.</small>
          </div>
        )}
      </div>
    </div>
  );
}
