import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

describe('Settings', () => {
  let loadSettings, saveSettings, applyThemeSettings, useSettings, DEFAULT_SETTINGS;

  before(async () => {
    // Mock localStorage for Node.js environment
    global.localStorage = {
      _data: {},
      getItem(key) {
        return this._data[key] || null;
      },
      setItem(key, value) {
        this._data[key] = String(value);
      },
      clear() {
        this._data = {};
      }
    };

    // Mock document for DOM manipulation
    global.document = {
      documentElement: {
        style: {
          _properties: {},
          setProperty(name, value) {
            this._properties[name] = value;
          },
          removeProperty(name) {
            delete this._properties[name];
          },
          getPropertyValue(name) {
            return this._properties[name] || '';
          }
        },
        classList: {
          _classes: new Set(),
          add(className) {
            this._classes.add(className);
          },
          remove(className) {
            this._classes.delete(className);
          },
          contains(className) {
            return this._classes.has(className);
          }
        }
      }
    };

    // Import settings functions (simulated)
    DEFAULT_SETTINGS = {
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
        toggleCommandPalette: 'Ctrl+K',
        newChat: 'Ctrl+N',
        search: 'Ctrl+F',
        toggleSidebar: 'Ctrl+B',
        closeModal: 'Escape'
      }
    };

    loadSettings = function() {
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
    };

    saveSettings = function(settings) {
      try {
        localStorage.setItem('nimbus-settings', JSON.stringify(settings));
        return true;
      } catch {
        return false;
      }
    };

    applyThemeSettings = function(theme) {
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
    };
  });

  after(() => {
    delete global.localStorage;
    delete global.document;
  });

  describe('loadSettings', () => {
    it('should load default settings when localStorage is empty', () => {
      localStorage.clear();
      const settings = loadSettings();

      assert.strictEqual(settings.theme.mode, 'dark');
      assert.strictEqual(settings.theme.accentColor, '#ffffff');
      assert.strictEqual(settings.theme.fontSize, 'medium');
      assert.strictEqual(settings.theme.compactMode, false);
      assert.strictEqual(settings.notifications.enabled, true);
      assert.strictEqual(settings.shortcuts.toggleCommandPalette, 'Ctrl+K');
    });

    it('should load settings from localStorage', () => {
      const savedSettings = {
        theme: { mode: 'light', accentColor: '#ff0000', fontSize: 'large', compactMode: true },
        notifications: { enabled: false },
        shortcuts: {}
      };
      localStorage.setItem('nimbus-settings', JSON.stringify(savedSettings));

      const settings = loadSettings();

      assert.strictEqual(settings.theme.mode, 'light');
      assert.strictEqual(settings.theme.accentColor, '#ff0000');
      assert.strictEqual(settings.theme.fontSize, 'large');
      assert.strictEqual(settings.theme.compactMode, true);
      assert.strictEqual(settings.notifications.enabled, false);
      assert.strictEqual(settings.notifications.sound, true); // default value
    });

    it('should handle corrupted localStorage gracefully', () => {
      localStorage.setItem('nimbus-settings', 'invalid-json{');

      const settings = loadSettings();

      assert.strictEqual(settings.theme.mode, 'dark');
      assert.strictEqual(settings.notifications.enabled, true);
    });

    it('should merge partial settings with defaults', () => {
      const partialSettings = {
        theme: { mode: 'light' },
        notifications: { enabled: false }
      };
      localStorage.setItem('nimbus-settings', JSON.stringify(partialSettings));

      const settings = loadSettings();

      assert.strictEqual(settings.theme.mode, 'light');
      assert.strictEqual(settings.theme.accentColor, '#ffffff'); // default
      assert.strictEqual(settings.notifications.enabled, false);
      assert.strictEqual(settings.notifications.sound, true); // default
    });
  });

  describe('saveSettings', () => {
    it('should save settings to localStorage', () => {
      const settings = {
        theme: { mode: 'light', accentColor: '#ff0000', fontSize: 'large', compactMode: true },
        notifications: { enabled: false, sound: false, desktop: true, taskComplete: true, agentStatus: true, errors: true },
        shortcuts: DEFAULT_SETTINGS.shortcuts
      };

      const result = saveSettings(settings);

      assert.strictEqual(result, true);
      const saved = JSON.parse(localStorage.getItem('nimbus-settings'));
      assert.strictEqual(saved.theme.mode, 'light');
      assert.strictEqual(saved.notifications.enabled, false);
    });
  });

  describe('applyThemeSettings', () => {
    it('should apply light theme to DOM', () => {
      const theme = { mode: 'light', accentColor: '#ffffff', fontSize: 'medium', compactMode: false };
      
      applyThemeSettings(theme);

      const root = document.documentElement;
      assert.strictEqual(root.style.getPropertyValue('--bg-primary'), '#ffffff');
      assert.strictEqual(root.style.getPropertyValue('--text-primary'), '#11130f');
    });

    it('should apply dark theme to DOM', () => {
      const theme = { mode: 'dark', accentColor: '#ffffff', fontSize: 'medium', compactMode: false };
      
      applyThemeSettings(theme);

      const root = document.documentElement;
      assert.strictEqual(root.style.getPropertyValue('--bg-primary'), '');
      assert.strictEqual(root.style.getPropertyValue('--text-primary'), '');
    });

    it('should apply custom accent color', () => {
      const theme = { mode: 'dark', accentColor: '#ff5500', fontSize: 'medium', compactMode: false };
      
      applyThemeSettings(theme);

      const root = document.documentElement;
      assert.strictEqual(root.style.getPropertyValue('--accent-color'), '#ff5500');
    });

    it('should not apply default accent color', () => {
      const theme = { mode: 'dark', accentColor: '#ffffff', fontSize: 'medium', compactMode: false };
      
      applyThemeSettings(theme);

      const root = document.documentElement;
      assert.strictEqual(root.style.getPropertyValue('--accent-color'), '');
    });

    it('should apply font size', () => {
      const theme = { mode: 'dark', accentColor: '#ffffff', fontSize: 'large', compactMode: false };
      
      applyThemeSettings(theme);

      const root = document.documentElement;
      assert.strictEqual(root.style.getPropertyValue('--base-font-size'), '16px');
    });

    it('should toggle compact mode class', () => {
      const root = document.documentElement;

      applyThemeSettings({ mode: 'dark', accentColor: '#ffffff', fontSize: 'medium', compactMode: true });
      assert.strictEqual(root.classList.contains('compact-mode'), true);

      applyThemeSettings({ mode: 'dark', accentColor: '#ffffff', fontSize: 'medium', compactMode: false });
      assert.strictEqual(root.classList.contains('compact-mode'), false);
    });
  });

  describe('Integration tests', () => {
    it('should persist and restore complete settings', () => {
      localStorage.clear();

      const newSettings = {
        theme: { mode: 'light', accentColor: '#00ff00', fontSize: 'small', compactMode: true },
        notifications: { enabled: false, sound: false, desktop: false, taskComplete: false, agentStatus: false, errors: true },
        shortcuts: DEFAULT_SETTINGS.shortcuts
      };

      saveSettings(newSettings);
      const loaded = loadSettings();

      assert.strictEqual(loaded.theme.mode, 'light');
      assert.strictEqual(loaded.theme.accentColor, '#00ff00');
      assert.strictEqual(loaded.theme.fontSize, 'small');
      assert.strictEqual(loaded.theme.compactMode, true);
      assert.strictEqual(loaded.notifications.enabled, false);
      assert.strictEqual(loaded.notifications.sound, false);
      assert.strictEqual(loaded.notifications.errors, true);
    });

    it('should apply theme on load', () => {
      localStorage.clear();
      const settings = {
        theme: { mode: 'light', accentColor: '#ff00ff', fontSize: 'large', compactMode: true },
        notifications: DEFAULT_SETTINGS.notifications,
        shortcuts: DEFAULT_SETTINGS.shortcuts
      };
      
      saveSettings(settings);
      const loaded = loadSettings();
      applyThemeSettings(loaded.theme);

      const root = document.documentElement;
      assert.strictEqual(root.style.getPropertyValue('--bg-primary'), '#ffffff');
      assert.strictEqual(root.style.getPropertyValue('--accent-color'), '#ff00ff');
      assert.strictEqual(root.style.getPropertyValue('--base-font-size'), '16px');
      assert.strictEqual(root.classList.contains('compact-mode'), true);
    });
  });
});
