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
    <>
      <div className="workspace-label side-section-title">
        <span>Проекты</span>
        <div className="project-section-actions">
          <button 
            onClick={onOpenProject} 
            aria-label="Открыть существующий проект" 
            title="Открыть папку проекта"
          >
            <Icon name="folderOpen" size={15}/>
          </button>
          <button 
            onClick={onCreateProject} 
            aria-label="Создать проект" 
            title="Создать проект"
          >
            <Icon name="plus" size={15}/>
          </button>
        </div>
      </div>
      <div className="project-nav-list project-picker-list">
        {projects.map(project => (
          <button 
            key={project.id} 
            className={`project-nav ${selectedProject?.id === project.id ? 'project-nav-selected' : ''}`} 
            onClick={() => onProjectSelect(project)}
          >
            <span className="project-nav-icon">
              <Icon name="folder" size={14}/>
            </span>
            <span className="server-nav-copy">
              <strong>{project.name}</strong>
              <small>{project.path}</small>
            </span>
          </button>
        ))}
        {!projects.length && (
          <div className="sidebar-empty">Создайте локальный проект или подключите сервер.</div>
        )}
      </div>
    </>
  );
}
