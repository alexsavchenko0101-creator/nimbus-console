import React from 'react';

// Icon component (должен быть импортирован из main.jsx или передан как проп)
const Icon = ({ name, size = 18 }) => {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const paths = {
    plus: <><path d="M12 5v14M5 12h14" /></>,
    folder: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/></>,
    folderOpen: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 10h18l-2 9H5l-2-9Z"/><path d="M3 10V7"/></>,
    target: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></>,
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
  onOpenProject = () => {},
  onOpenTracker = () => {}
}) {
  return (
    <div className="project-tracker">
      <div className="project-tracker-header">
        <h3>Проекты</h3>
        <div className="project-tracker-actions">
          <button
            type="button"
            className="project-tracker-btn project-tracker-btn-launch"
            onClick={() => onOpenTracker(selectedProject)}
            disabled={!selectedProject}
            aria-label={selectedProject ? `Открыть трекер проекта ${selectedProject.name}` : 'Сначала выберите проект'}
            title={selectedProject ? `Трекер проекта: ${selectedProject.name}` : 'Сначала выберите проект'}
          >
            <Icon name="target" size={14}/>
            <span>Трекер</span>
          </button>
          <button 
            type="button"
            className="project-tracker-btn project-tracker-btn-secondary"
            onClick={onOpenProject} 
            aria-label="Открыть существующий проект" 
            title="Открыть папку проекта"
          >
            <Icon name="folderOpen" size={15}/>
          </button>
          <button 
            type="button"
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
          <div className="project-tracker-item-row" key={project.id}>
            <div
              className={`project-tracker-item ${selectedProject?.id === project.id ? 'project-tracker-item-active' : ''}`}
              onClick={() => onProjectSelect(project)}
              role="button"
              tabIndex={0}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onProjectSelect(project); } }}
            >
              <div className="project-tracker-item-icon">
                <Icon name="folder" size={18}/>
              </div>
              <div className="project-tracker-item-content">
                <div className="project-tracker-item-name">{project.name}</div>
                <div className="project-tracker-item-path">{project.path}</div>
              </div>
            </div>
            <button
              type="button"
              className="project-tracker-item-tracker-btn"
              onClick={event => { event.stopPropagation(); onOpenTracker(project); }}
              aria-label={`Открыть трекер проекта ${project.name}`}
              title={`Трекер проекта ${project.name}`}
            >
              <Icon name="target" size={15}/>
            </button>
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
