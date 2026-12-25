import React, { useState, useEffect, useCallback } from 'react';
import './settings.css';

const DEFAULT_SETTINGS = {
  theme: {
    mode: 'dark',
    accentColor: '#ffffff',
    fontSize: 'medium',
    compactMode: false
  },
  notifications: {
    enabled: true,
    sound: true,
    desktop: true,
    taskComplete: true,
    agentStatus: true,
    errors: true
  },
  shortcuts: {
    newChatShortcut: 'Ctrl+K',
    newChat: 'Ctrl+N',
    search: 'Ctrl+F',
    toggleSidebar: 'Ctrl+B',
    closeModal: 'Escape'
  }
};

function loadSettings() {
  try {
    const saved = localStorage.getItem('nimbus-settings');
    if (!saved) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(saved);
    return {
      theme: { ...DEFAULT_SETTINGS.theme, ...parsed.theme },
      notifications: { ...DEFAULT_SETTINGS.notifications, ...parsed.notifications },
      shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...parsed.shortcuts }
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem('nimbus-settings', JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

function applyThemeSettings(theme) {
  const root = document.documentElement;
  
  if (theme.mode === 'light') {
    root.style.setProperty('--bg-primary', '#ffffff');
    root.style.setProperty('--bg-secondary', '#f5f5f5');
    root.style.setProperty('--text-primary', '#11130f');
    root.style.setProperty('--text-secondary', '#666666');
  } else {
    root.style.removeProperty('--bg-primary');
    root.style.removeProperty('--bg-secondary');
    root.style.removeProperty('--text-primary');
    root.style.removeProperty('--text-secondary');
  }
  
  if (theme.accentColor && theme.accentColor !== '#ffffff') {
    root.style.setProperty('--accent-color', theme.accentColor);
  } else {
    root.style.removeProperty('--accent-color');
  }
  
  const fontSizeMap = {
    small: '13px',
    medium: '14px',
    large: '16px'
  };
  root.style.setProperty('--base-font-size', fontSizeMap[theme.fontSize] || '14px');
  
  if (theme.compactMode) {
    root.classList.add('compact-mode');
  } else {
    root.classList.remove('compact-mode');
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(loadSettings);

  const updateSettings = useCallback((updates) => {
    setSettings(current => {
      const next = {
        theme: { ...current.theme, ...updates.theme },
        notifications: { ...current.notifications, ...updates.notifications },
        shortcuts: { ...current.shortcuts, ...updates.shortcuts }
      };
      saveSettings(next);
      if (updates.theme) {
        applyThemeSettings(next.theme);
      }
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    saveSettings(DEFAULT_SETTINGS);
    applyThemeSettings(DEFAULT_SETTINGS.theme);
  }, []);

  useEffect(() => {
    applyThemeSettings(settings.theme);
  }, []);

  return { settings, updateSettings, resetSettings };
}

export default function Settings({ onClose }) {
  const { settings, updateSettings, resetSettings } = useSettings();
  const [activeTab, setActiveTab] = useState('theme');
  const [saved, setSaved] = useState(false);

  const handleThemeChange = (key, value) => {
    updateSettings({ theme: { [key]: value } });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleNotificationChange = (key, value) => {
    updateSettings({ notifications: { [key]: value } });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      onClose();
    }
  };

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={e => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Настройки</h2>
          <button className="settings-close" onClick={onClose} aria-label="Закрыть">×</button>
        </div>

        <div className="settings-tabs">
          <button 
            className={`settings-tab ${activeTab === 'theme' ? 'active' : ''}`}
            onClick={() => setActiveTab('theme')}
          >
            Тема
          </button>
          <button 
            className={`settings-tab ${activeTab === 'notifications' ? 'active' : ''}`}
            onClick={() => setActiveTab('notifications')}
          >
            Уведомления
          </button>
          <button 
            className={`settings-tab ${activeTab === 'shortcuts' ? 'active' : ''}`}
            onClick={() => setActiveTab('shortcuts')}
          >
            Горячие клавиши
          </button>
        </div>

        <div className="settings-content">
          {activeTab === 'theme' && (
            <div className="settings-section">
              <h3>Настройки темы</h3>
              
              <div className="settings-group">
                <label htmlFor="theme-mode">Режим</label>
                <select 
                  id="theme-mode"
                  value={settings.theme.mode}
                  onChange={e => handleThemeChange('mode', e.target.value)}
                >
                  <option value="dark">Тёмная</option>
                  <option value="light">Светлая</option>
                </select>
              </div>

              <div className="settings-group">
                <label htmlFor="accent-color">Цвет акцента</label>
                <div className="color-input-group">
                  <input 
                    id="accent-color"
                    type="color"
                    value={settings.theme.accentColor}
                    onChange={e => handleThemeChange('accentColor', e.target.value)}
                  />
                  <input 
                    type="text"
                    value={settings.theme.accentColor}
                    onChange={e => handleThemeChange('accentColor', e.target.value)}
                    placeholder="#ffffff"
                  />
                </div>
              </div>

              <div className="settings-group">
                <label htmlFor="font-size">Размер шрифта</label>
                <select 
                  id="font-size"
                  value={settings.theme.fontSize}
                  onChange={e => handleThemeChange('fontSize', e.target.value)}
                >
                  <option value="small">Маленький</option>
                  <option value="medium">Средний</option>
                  <option value="large">Большой</option>
                </select>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input 
                    type="checkbox"
                    checked={settings.theme.compactMode}
                    onChange={e => handleThemeChange('compactMode', e.target.checked)}
                  />
                  <span>Компактный режим</span>
                </label>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="settings-section">
              <h3>Настройки уведомлений</h3>
              
              <div className="settings-group">
                <label className="checkbox-label">
                  <input 
                    type="checkbox"
                    checked={settings.notifications.enabled}
                    onChange={e => handleNotificationChange('enabled', e.target.checked)}
                  />
                  <span>Включить уведомления</span>
                </label>
              </div>

              {settings.notifications.enabled && (
                <>
                  <div className="settings-group">
                    <label className="checkbox-label">
                      <input 
                        type="checkbox"
                        checked={settings.notifications.sound}
                        onChange={e => handleNotificationChange('sound', e.target.checked)}
                      />
                      <span>Звуковые уведомления</span>
                    </label>
                  </div>

                  <div className="settings-group">
                    <label className="checkbox-label">
                      <input 
                        type="checkbox"
                        checked={settings.notifications.desktop}
                        onChange={e => handleNotificationChange('desktop', e.target.checked)}
                      />
                      <span>Системные уведомления</span>
                    </label>
                  </div>

                  <h4>Уведомлять о:</h4>

                  <div className="settings-group">
                    <label className="checkbox-label">
                      <input 
                        type="checkbox"
                        checked={settings.notifications.taskComplete}
                        onChange={e => handleNotificationChange('taskComplete', e.target.checked)}
                      />
                      <span>Завершении задач</span>
                    </label>
                  </div>

                  <div className="settings-group">
                    <label className="checkbox-label">
                      <input 
                        type="checkbox"
                        checked={settings.notifications.agentStatus}
                        onChange={e => handleNotificationChange('agentStatus', e.target.checked)}
                      />
                      <span>Статусе агентов</span>
                    </label>
                  </div>

                  <div className="settings-group">
                    <label className="checkbox-label">
                      <input 
                        type="checkbox"
                        checked={settings.notifications.errors}
                        onChange={e => handleNotificationChange('errors', e.target.checked)}
                      />
                      <span>Ошибках</span>
                    </label>
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'shortcuts' && (
            <div className="settings-section">
              <h3>Горячие клавиши</h3>
              <p className="settings-note">Текущие горячие клавиши (только для просмотра):</p>
              
              <div className="shortcuts-list">
                <div className="shortcut-item">
                  <span className="shortcut-label">Новый чат или проект</span>
                  <kbd className="shortcut-key">{settings.shortcuts.newChatShortcut}</kbd>
                </div>
                <div className="shortcut-item">
                  <span className="shortcut-label">Новый чат</span>
                  <kbd className="shortcut-key">{settings.shortcuts.newChat}</kbd>
                </div>
                <div className="shortcut-item">
                  <span className="shortcut-label">Поиск</span>
                  <kbd className="shortcut-key">{settings.shortcuts.search}</kbd>
                </div>
                <div className="shortcut-item">
                  <span className="shortcut-label">Переключить боковую панель</span>
                  <kbd className="shortcut-key">{settings.shortcuts.toggleSidebar}</kbd>
                </div>
                <div className="shortcut-item">
                  <span className="shortcut-label">Закрыть модальное окно</span>
                  <kbd className="shortcut-key">{settings.shortcuts.closeModal}</kbd>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="settings-footer">
          {saved && <span className="settings-saved">✓ Сохранено</span>}
          <button className="settings-reset" onClick={resetSettings}>
            Сбросить настройки
          </button>
        </div>
      </div>
    </div>
  );
}

// Export utility functions for external use
export { loadSettings, saveSettings, applyThemeSettings, DEFAULT_SETTINGS };
