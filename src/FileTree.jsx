import React, { useState, useEffect, useCallback, useRef } from 'react';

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
    copy: <><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></>,
    check: <><path d="M20 6 9 17l-5-5"/></>,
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
      if (!window.nimbusDesktop?.readProjectDirectory) throw new Error('Просмотр локальных файлов доступен в desktop-версии Nimbus.');
      const result = await window.nimbusDesktop.readProjectDirectory(projectPath, path);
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
    <div className={`file-tree-node ${isExpanded ? 'expanded' : ''}`}>
      <button
        type="button"
        className="file-tree-button"
        onClick={handleClick}
        aria-expanded={isDirectory ? isExpanded : undefined}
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
      {error && <div className="file-tree-error" role="alert">{error}</div>}
      {isExpanded && (children.length > 0 || !loading) && (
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
          {!error && !children.length && !loading && <div className="file-tree-empty">Папка пуста</div>}
        </div>
      )}
    </div>
  );
}

/**
 * FileViewer - модальное окно для просмотра содержимого файла
 */
function FileViewer({ projectPath, filePath, fileName, onClose }) {
  const [content, setContent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const loadFile = async () => {
      setLoading(true);
      setError(null);

      try {
        if (!window.nimbusDesktop?.readProjectFile) throw new Error('Просмотр локальных файлов доступен в desktop-версии Nimbus.');
        const result = await window.nimbusDesktop.readProjectFile(projectPath, filePath);
        setContent(result.content);
      } catch (err) {
        setError(err.message || 'Не удалось прочитать файл');
        console.error('Failed to read file:', err);
      } finally {
        setLoading(false);
      }
    };

    loadFile();
  }, [projectPath, filePath]);

  const handleCopy = async () => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  return (
    <div className="modal-scrim" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal file-viewer-modal" role="dialog" aria-modal="true" aria-labelledby="file-viewer-title">
        <header className="modal-head">
          <div>
            <span className="eyebrow">ФАЙЛ ПРОЕКТА</span>
            <h2 id="file-viewer-title">{fileName}</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Закрыть">
            <Icon name="close" size={17}/>
          </button>
        </header>

        <div className="file-viewer-content">
          {loading && (
            <div className="file-viewer-loading">
              <span className="spinner"></span> Загрузка файла...
            </div>
          )}

          {error && (
            <div className="file-notice file-notice-error">
              {error}
            </div>
          )}

          {content !== null && !loading && (
            <pre className="file-viewer-code">{content}</pre>
          )}
        </div>

        <footer className="modal-foot">
          <span className="file-viewer-path">
            <Icon name="file" size={14}/>
            {filePath}
          </span>
          <div>
            <button
              type="button"
              className="button button-quiet"
              onClick={handleCopy}
              disabled={!content}
            >
              <Icon name={copied ? "check" : "copy"} size={13}/>
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
            <button type="button" className="button button-primary" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </footer>
      </section>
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
  const [selectedFile, setSelectedFile] = useState(null);
  const [treeVersion, setTreeVersion] = useState(0);
  const loadRequestRef = useRef(0);

  const loadRootDirectory = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    if (!project || project.mode !== 'local') {
      setRootEntries([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    setRootEntries([]);

    try {
      if (!window.nimbusDesktop?.readProjectDirectory) throw new Error('Просмотр локальных файлов доступен в desktop-версии Nimbus.');
      const result = await window.nimbusDesktop.readProjectDirectory(project.path, '');
      if (!Array.isArray(result)) throw new Error('Nimbus вернул некорректный список файлов.');
      if (requestId !== loadRequestRef.current) return;
      setRootEntries(result);
      setTreeVersion(version => version + 1);
    } catch (err) {
      if (requestId === loadRequestRef.current) {
        setError(err.message || 'Не удалось загрузить файлы проекта');
        console.error('Failed to load root directory:', err);
      }
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  }, [project?.mode, project?.path]);

  useEffect(() => {
    setSelectedFile(null);
    void loadRootDirectory();
    return () => { loadRequestRef.current += 1; };
  }, [project?.id, loadRootDirectory]);

  const handleFileClick = (path) => {
    setSelectedFile({
      path,
      name: path.split('/').pop()
    });
  };

  return (
    <>
      <aside id="project-files-drawer" className="files-drawer" aria-label="Дерево файлов проекта">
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
                key={`${treeVersion}:${entry.name}`}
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

      {selectedFile && (
        <FileViewer
          projectPath={project.path}
          filePath={selectedFile.path}
          fileName={selectedFile.name}
          onClose={() => setSelectedFile(null)}
        />
      )}
    </>
  );
}
