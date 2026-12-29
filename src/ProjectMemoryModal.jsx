import React, { useEffect, useState } from 'react';

// Icon component
const Icon = ({ name, size = 18 }) => {
  const shared = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const paths = {
    close: <><path d="M18 6L6 18M6 6l12 12"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    edit: <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></>,
    trash: <><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></>,
    target: <><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></>,
    alert: <><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></>,
  };
  return <svg {...shared} aria-hidden="true">{paths[name]}</svg>;
};

function groupBy(array, key) {
  return array.reduce((result, item) => {
    const group = item[key] || 'other';
    if (!result[group]) result[group] = [];
    result[group].push(item);
    return result;
  }, {});
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function MemoryFactsList({ facts, searchQuery, onEdit, onDelete, onPin }) {
  const filtered = searchQuery
    ? facts.filter(f => f.text.toLowerCase().includes(searchQuery.toLowerCase()))
    : facts;

  const byCategory = groupBy(filtered, 'category');

  if (!filtered.length) {
    return (
      <div className="memory-empty">
        {searchQuery
          ? 'Ничего не найдено'
          : 'Память пока пуста. Она наполнится сама по ходу чатов — или добавьте первый факт вручную.'}
      </div>
    );
  }

  return (
    <div className="memory-facts-list">
      {Object.entries(byCategory).map(([category, categoryFacts]) => (
        <div key={category} className="memory-category">
          <h3>{capitalize(category)}</h3>
          {categoryFacts.map(fact => (
            <div key={fact.id} className={`memory-fact ${fact.pinned ? 'pinned' : ''}`}>
              <div className="memory-fact-header">
                <span className={`memory-importance memory-importance-${fact.importance}`}>
                  {fact.importance}
                </span>
                {fact.pinned && <Icon name="target" size={14} title="Закреплено" />}
                {fact.manuallyEdited && <Icon name="edit" size={14} title="Отредактировано вручную" />}
              </div>
              <p className="memory-fact-text">{fact.text}</p>
              <div className="memory-fact-meta">
                <small>
                  {new Date(fact.updatedAt).toLocaleDateString('ru-RU')}
                  {fact.source && ` • из ${fact.source.split(':')[0]}`}
                </small>
                <div className="memory-fact-actions">
                  <button onClick={() => onPin(fact.id, !fact.pinned)} title={fact.pinned ? 'Открепить' : 'Закрепить'}>
                    <Icon name="target" size={14} />
                  </button>
                  <button onClick={() => onEdit(fact)} title="Редактировать">
                    <Icon name="edit" size={14} />
                  </button>
                  <button onClick={() => onDelete(fact.id)} title="Удалить">
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function FactForm({ fact, saving, scope, onSave, onClose }) {
  const [category, setCategory] = useState(fact?.category || 'stack');
  const [importance, setImportance] = useState(fact?.importance || 'high');
  const [text, setText] = useState(fact?.text || '');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!text.trim()) {
      setError('Введите текст факта');
      return;
    }
    try {
      await onSave({ scope, category, importance, text: text.trim() });
      onClose();
    } catch (err) {
      setError(err.message || 'Не удалось сохранить факт');
    }
  };

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal memory-add-form">
        <header className="modal-head">
          <h2>{fact ? 'Редактировать факт' : 'Добавить факт'}</h2>
          <button className="icon-button" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <form onSubmit={handleSubmit}>
          <div className="memory-form-fields">
            <label className="field">
              <span>Категория</span>
              <select value={category} onChange={e => setCategory(e.target.value)}>
                <option value="stack">Stack</option>
                <option value="architecture">Architecture</option>
                <option value="conventions">Conventions</option>
                <option value="decisions">Decisions</option>
                <option value="integrations">Integrations</option>
                <option value="other">Other</option>
              </select>
            </label>

            <label className="field">
              <span>Важность</span>
              <div className="memory-importance-radios">
                <label>
                  <input
                    type="radio"
                    value="critical"
                    checked={importance === 'critical'}
                    onChange={e => setImportance(e.target.value)}
                  />
                  Critical
                </label>
                <label>
                  <input
                    type="radio"
                    value="high"
                    checked={importance === 'high'}
                    onChange={e => setImportance(e.target.value)}
                  />
                  High
                </label>
                <label>
                  <input
                    type="radio"
                    value="medium"
                    checked={importance === 'medium'}
                    onChange={e => setImportance(e.target.value)}
                  />
                  Medium
                </label>
              </div>
            </label>

            <label className="field">
              <span>Текст факта</span>
              <textarea
                rows={4}
                maxLength={1000}
                placeholder="Например: В проекте используется React 19 с Vite"
                value={text}
                onChange={e => setText(e.target.value)}

              />
            </label>

            {error && <div className="memory-error" role="alert">{error}</div>}
          </div>

          <footer className="modal-foot">
            <span />
            <div>
              <button type="button" className="button button-quiet" onClick={onClose}>
                Отмена
              </button>
              <button disabled={saving} type="submit" className="button button-primary">
                Сохранить
              </button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}

function ChangeLogModal({ log, onClose }) {
  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal memory-changelog-modal">
        <header className="modal-head">
          <h2>Журнал изменений</h2>
          <button className="icon-button" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="memory-changelog-list">
          {!log || log.length === 0 ? (
            <div className="memory-empty">Журнал изменений пуст</div>
          ) : (
            log.slice(-50).reverse().map((entry, index) => (
              <div key={index} className="memory-changelog-entry">
                <div className="memory-changelog-entry-time">
                  {new Date(entry.timestamp).toLocaleString('ru-RU')}
                </div>
                <div className="memory-changelog-entry-action">
                  {entry.action === 'create' && '✓ Создан факт'}
                  {entry.action === 'update' && '↻ Обновлён факт'}
                  {entry.action === 'delete' && '✗ Удалён факт'}
                  {entry.action === 'import-claude-md' && '📥 Импорт из CLAUDE.md'}
                </div>
                {entry.newValue && (
                  <div className="memory-changelog-entry-details">
                    {entry.newValue.text || `Изменено: ${JSON.stringify(entry.newValue)}`}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function HandbookSection({ handbook, searchQuery }) {
  if (!handbook || !handbook.sections) return null;

  const filtered = searchQuery
    ? handbook.sections.filter(s =>
        s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.content.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : handbook.sections;

  return (
    <div className="handbook-section">
      <h3>Справочник Nimbus</h3>
      {filtered.map(section => (
        <div key={section.id} className="handbook-item">
          <h4>{section.title}</h4>
          <div className="handbook-item-preview">
            {section.content.slice(0, 200)}...
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ProjectMemoryModal({ project, initialScope, onClose, api }) {
  const [activeTab, setActiveTab] = useState(project?.mode === 'local' && initialScope !== 'nimbus' ? 'project' : 'nimbus');
  const [projectMemory, setProjectMemory] = useState({ facts: [], updatedAt: null, changeLog: [] });
  const [nimbusMemory, setNimbusMemory] = useState({ facts: [], updatedAt: null, changeLog: [] });
  const [handbook, setHandbook] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editor, setEditor] = useState(null);
  const [showChangeLog, setShowChangeLog] = useState(false);
  const [importClaude, setImportClaude] = useState(false);
  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const endpoint = activeTab === 'project' ? `/api/projects/${project.id}/memory` : '/api/account/memory';
  const currentMemory = activeTab === 'project' ? projectMemory : nimbusMemory;
  const setMemory = activeTab === 'project' ? setProjectMemory : setNimbusMemory;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError('');
    setImportClaude(false);
    api(endpoint, { signal }).then(data => {
      if (signal.aborted) return;
      if (!Array.isArray(data?.facts)) throw new Error('Не удалось прочитать список фактов.');
      setMemory(data);
      setImportClaude(activeTab === 'project' && !data.facts.length && !data.changeLog?.some(e => e.action === 'import-claude-md'));
    }).catch(error => {
      if (!signal.aborted) setLoadError(error.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    if (activeTab === 'nimbus') {
      api('/api/handbook', { signal }).then(data => {
        if (!signal.aborted) setHandbook(data);
      }).catch(() => { if (!signal.aborted) setHandbook(null); });
    }
    return () => controller.abort();
  }, [api, endpoint, activeTab, setMemory, retry]);

  const handleImportClaudeMd = async () => {
    setSaving(true);
    try {
      const result = await api(`${endpoint}/import-claude-md`, { method: 'POST' });
      setImportClaude(false);
      setRetry(value => value + 1);
      alert(`Импортировано ${result.imported} правил из CLAUDE.md`);
    } catch (error) {
      alert(`Ошибка импорта: ${error.message}`);
    } finally {
      setSaving(false);
    }
  };

  const saveFacts = async (facts, entry) => {
    const changeLog = [...(currentMemory.changeLog || []), { timestamp: new Date().toISOString(), ...entry }];
    setSaving(true);
    try {
      const saved = await api(endpoint, { method: 'PUT', body: JSON.stringify({ facts, changeLog }) });
      setMemory(saved);
      setImportClaude(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFact = async fields => {
    const existing = editor.fact;
    const now = new Date().toISOString();
    const fact = {
      ...(existing || { id: crypto.randomUUID(), createdAt: now, source: 'manual', pinned: false }),
      ...fields, updatedAt: now, manuallyEdited: true
    };
    const facts = existing
      ? currentMemory.facts.map(item => item.id === fact.id ? fact : item)
      : [...currentMemory.facts, fact];
    await saveFacts(facts, {
      action: existing ? 'update' : 'create', factId: fact.id,
      oldValue: existing ? { text: existing.text } : null, newValue: fields
    });
  };

  const handleDeleteFact = async factId => {
    if (!confirm('Удалить этот факт?')) return;
    try {
      await saveFacts(currentMemory.facts.filter(f => f.id !== factId), { action: 'delete', factId });
    } catch (error) {
      alert(`Не удалось удалить факт: ${error.message}`);
    }
  };

  const handlePinFact = async (factId, pinned) => {
    const facts = currentMemory.facts.map(f => f.id === factId
      ? { ...f, pinned, updatedAt: new Date().toISOString() } : f);
    try {
      await saveFacts(facts, { action: 'update', factId, newValue: { pinned } });
    } catch (error) {
      alert(`Не удалось изменить закрепление: ${error.message}`);
    }
  };

  const currentFacts = activeTab === 'project' ? projectMemory.facts : nimbusMemory.facts;
  const currentChangeLog = activeTab === 'project' ? projectMemory.changeLog : nimbusMemory.changeLog;

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal memory-modal">
        <header className="modal-head">
          <div>
            <span className="eyebrow">ПАМЯТЬ ПРОЕКТА</span>
            <h2>{project ? project.name : 'Nimbus'}</h2>
          </div>
          <button className="icon-button" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <div className="memory-tabs">
          <button
            className={activeTab === 'project' ? 'active' : ''}
            onClick={() => setActiveTab('project')}
            disabled={project?.mode !== 'local' || saving}
          >
            Этот проект ({projectMemory.facts.length})
          </button>
          <button
            className={activeTab === 'nimbus' ? 'active' : ''}
            disabled={saving} onClick={() => setActiveTab('nimbus')}
          >
            Nimbus (общая) ({nimbusMemory.facts.length})
          </button>
        </div>

        {importClaude && activeTab === 'project' && (
          <div className="memory-import-banner">
            <Icon name="alert" size={16} />
            <span>Импортировать правила из CLAUDE.md в память проекта?</span>
            <button className="button button-primary" disabled={saving} onClick={handleImportClaudeMd}>
              Импортировать
            </button>
            <button className="button button-quiet" onClick={() => setImportClaude(false)}>
              Не сейчас
            </button>
          </div>
        )}

        <div className="memory-toolbar">
          <input
            type="text"
            placeholder="Поиск фактов..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="memory-search-input"
          />
          <button className="button button-primary" disabled={loading || saving || !!loadError} onClick={() => setEditor({})}>
            <Icon name="plus" size={14} />
            Добавить факт
          </button>
          <button className="button button-quiet" disabled={loading || saving || !!loadError} onClick={() => setShowChangeLog(true)}>
            <Icon name="file" size={14} />
            Журнал
          </button>
        </div>

        {loading || saving ? (
          <div className="memory-empty">{saving ? 'Сохранение…' : 'Загрузка…'}</div>
        ) : loadError ? (
          <div className="memory-empty" role="alert">
            {loadError} <button className="button button-quiet" onClick={() => setRetry(value => value + 1)}>Повторить</button>
          </div>
        ) : (
          <>
            <MemoryFactsList
              facts={currentFacts}
              searchQuery={searchQuery}
              onEdit={fact => setEditor({ fact })}
              onDelete={handleDeleteFact}
              onPin={handlePinFact}
            />
            {activeTab === 'nimbus' && <HandbookSection handbook={handbook} searchQuery={searchQuery} />}
          </>
        )}

        {editor && (
          <FactForm fact={editor.fact} saving={saving}
            scope={activeTab}
            onSave={handleSaveFact}
            onClose={() => !saving && setEditor(null)}
          />
        )}

        {showChangeLog && (
          <ChangeLogModal
            log={currentChangeLog}
            onClose={() => setShowChangeLog(false)}
          />
        )}
      </section>
    </div>
  );
}
