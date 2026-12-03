import React, { useState, useEffect } from 'react';

// Icon component
const Icon = ({ name, size = 18 }) => {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const paths = {
    folder: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 10h18"/></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></>,
    chevronRight: <><path d="m9 18 6-6-6-6"/></>,
    chevronDown: <><path d="m6 9 6 6 6-6"/></>,
    close: <><path d="M18 6 6 18M6 6l12 12"/></>,
    refresh: <><path d="M21 2v6h-6M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6M21 12a9 9 0 0 1-15 6.7L3 16"/></>,
  };
  return <svg {...shared} aria-hidden="true">{paths[name]}</svg>;
};

/**
 * FileTreeNode - рекурсивный компонент для отображения узла дерева
 */
function FileTreeNode({ name, path, isDirectory, projectPath, level = 0, onFileClick }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [children, setChildren] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadChildren = async () => {
    if (!isDirectory || loading) return;

    setLoading(true);
    setError(null);

    try {
      const result = await window.nimbus.readProjectDirectory(projectPath, path);
      setChildren(result);
      setIsExpanded(true);
    } catch (err) {
      setError(err.message || 'Ошибка загрузки');
      console.error('Failed to load directory:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleClick = () => {
    if (isDirectory) {
      if (isExpanded) {
        setIsExpanded(false);
      } else {
        loadChildren();
      }
    } else {
      onFileClick?.(path);
    }
  };

  return (
    <div className="file-tree-node">
      <button
        className="file-tree-button"
        onClick={handleClick}
        style={{ paddingLeft: `${level * 16 + 8}px` }}
        title={path}
      >
        {isDirectory && (
          <span className="file-tree-chevron">
            <Icon name={isExpanded ? "chevronDown" : "chevronRight"} size={12}/>
          </span>
        )}
        {!isDirectory && <span className="file-tree-chevron file-tree-spacer"></span>}
        <span className="file-tree-icon">
          <Icon name={isDirectory ? "folder" : "file"} size={14}/>
        </span>
        <span className="file-tree-name">{name}</span>
        {loading && <span className="file-tree-loading">...</span>}
      </button>
      {error && (
        <div className="file-tree-error" style={{ paddingLeft: `${(level + 1) * 16 + 8}px` }}>
          {error}
        </div>
      )}
      {isExpanded && children.length > 0 && (
        <div className="file-tree-children">
          {children.map(child => (
            <FileTreeNode
              key={child.name}
              name={child.name}
              path={path ? `${path}/${child.name}` : child.name}
              isDirectory={child.isDirectory}
              projectPath={projectPath}
              level={level + 1}
              onFileClick={onFileClick}
            />
          ))}
        </div>
      )}
      {isExpanded && children.length === 0 && !loading && (
        <div className="file-tree-empty" style={{ paddingLeft: `${(level + 1) * 16 + 8}px` }}>
          Папка пуста
        </div>
      )}
    </div>
  );
}

/**
 * FileTree - компонент для отображения файлового дерева локального проекта
 */
export default function FileTree({ project, onClose }) {
  const [rootEntries, setRootEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadRootDirectory = async () => {
    if (!project || project.mode !== 'local') return;

    setLoading(true);
    setError(null);

    try {
      const result = await window.nimbus.readProjectDirectory(project.path, '');
      setRootEntries(result);
    } catch (err) {
      setError(err.message || 'Не удалось загрузить файлы проекта');
      console.error('Failed to load root directory:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRootDirectory();
  }, [project?.id, project?.path]);

  const handleFileClick = (path) => {
    console.log('File clicked:', path);
    // TODO: Добавить функционал открытия файла
  };

  return (
    <aside className="files-drawer">
      <header className="files-drawer-head">
        <div>
          <span className="eyebrow">ПРОЕКТ</span>
          <h2>Файлы</h2>
        </div>
        <button className="icon-button" onClick={onClose} aria-label="Закрыть файлы">
          <Icon name="close" size={17}/>
        </button>
      </header>

      <div className="files-project-path">
        <Icon name="folder" size={15}/>
        <span>{project.path}</span>
      </div>

      <div className="files-drawer-tools">
        <button className="text-button" onClick={loadRootDirectory} disabled={loading}>
          <Icon name="refresh" size={14}/> Обновить
        </button>
      </div>

      {error && (
        <div className="file-notice file-notice-error">
          {error}
        </div>
      )}

      {loading && !rootEntries.length ? (
        <div className="files-drawer-empty">
          <span className="spinner"></span> Загрузка файлов...
        </div>
      ) : (
        <div className="file-tree">
          {rootEntries.map(entry => (
            <FileTreeNode
              key={entry.name}
              name={entry.name}
              path={entry.name}
              isDirectory={entry.isDirectory}
              projectPath={project.path}
              level={0}
              onFileClick={handleFileClick}
            />
          ))}
          {rootEntries.length === 0 && !loading && (
            <div className="file-tree-empty">
              Нет файлов для отображения
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
