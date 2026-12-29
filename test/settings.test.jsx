import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSettings } from '../src/Settings';

describe('Settings', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.style.cssText = '';
    document.documentElement.className = '';
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.style.cssText = '';
    document.documentElement.className = '';
  });

  describe('useSettings hook', () => {
    it('should load default settings on first use', () => {
      const { result } = renderHook(() => useSettings());

      expect(result.current.settings.theme.mode).toBe('dark');
      expect(result.current.settings.theme.accentColor).toBe('#ffffff');
      expect(result.current.settings.theme.fontSize).toBe('medium');
      expect(result.current.settings.theme.compactMode).toBe(false);

      expect(result.current.settings.notifications.enabled).toBe(true);
      expect(result.current.settings.notifications.sound).toBe(true);
      expect(result.current.settings.notifications.desktop).toBe(true);
      expect(result.current.settings.notifications.taskComplete).toBe(true);
      expect(result.current.settings.notifications.agentStatus).toBe(true);
      expect(result.current.settings.notifications.errors).toBe(true);

      expect(result.current.settings.shortcuts.toggleCommandPalette).toBe('Ctrl+K');
    });

    it('should load settings from localStorage', () => {
      const savedSettings = {
        theme: { mode: 'light', accentColor: '#ff0000', fontSize: 'large', compactMode: true },
        notifications: { enabled: false, sound: false, desktop: false, taskComplete: false, agentStatus: false, errors: false },
        shortcuts: { toggleCommandPalette: 'Ctrl+K', newChat: 'Ctrl+N', search: 'Ctrl+F', toggleSidebar: 'Ctrl+B', closeModal: 'Escape' }
      };
      localStorage.setItem('nimbus-settings', JSON.stringify(savedSettings));

      const { result } = renderHook(() => useSettings());

      expect(result.current.settings.theme.mode).toBe('light');
      expect(result.current.settings.theme.accentColor).toBe('#ff0000');
      expect(result.current.settings.theme.fontSize).toBe('large');
      expect(result.current.settings.theme.compactMode).toBe(true);
      expect(result.current.settings.notifications.enabled).toBe(false);
    });

    it('should update theme settings', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { mode: 'light' } });
      });

      expect(result.current.settings.theme.mode).toBe('light');
      expect(result.current.settings.theme.accentColor).toBe('#ffffff');

      const saved = JSON.parse(localStorage.getItem('nimbus-settings'));
      expect(saved.theme.mode).toBe('light');
    });

    it('should update notification settings', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ notifications: { enabled: false, sound: false } });
      });

      expect(result.current.settings.notifications.enabled).toBe(false);
      expect(result.current.settings.notifications.sound).toBe(false);
      expect(result.current.settings.notifications.desktop).toBe(true);

      const saved = JSON.parse(localStorage.getItem('nimbus-settings'));
      expect(saved.notifications.enabled).toBe(false);
      expect(saved.notifications.sound).toBe(false);
    });

    it('should reset settings to defaults', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { mode: 'light', fontSize: 'large' } });
      });

      expect(result.current.settings.theme.mode).toBe('light');

      act(() => {
        result.current.resetSettings();
      });

      expect(result.current.settings.theme.mode).toBe('dark');
      expect(result.current.settings.theme.fontSize).toBe('medium');

      const saved = JSON.parse(localStorage.getItem('nimbus-settings'));
      expect(saved.theme.mode).toBe('dark');
    });

    it('should apply theme to DOM on update', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { mode: 'light' } });
      });

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--bg-primary')).toBe('#ffffff');
      expect(root.style.getPropertyValue('--text-primary')).toBe('#11130f');
    });

    it('should apply accent color to DOM', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { accentColor: '#ff5500' } });
      });

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--accent-color')).toBe('#ff5500');
    });

    it('should apply font size to DOM', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { fontSize: 'large' } });
      });

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--base-font-size')).toBe('16px');
    });

    it('should toggle compact mode class', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { compactMode: true } });
      });

      expect(document.documentElement.classList.contains('compact-mode')).toBe(true);

      act(() => {
        result.current.updateSettings({ theme: { compactMode: false } });
      });

      expect(document.documentElement.classList.contains('compact-mode')).toBe(false);
    });

    it('should handle corrupted localStorage gracefully', () => {
      localStorage.setItem('nimbus-settings', 'invalid-json{');

      const { result } = renderHook(() => useSettings());

      expect(result.current.settings.theme.mode).toBe('dark');
      expect(result.current.settings.notifications.enabled).toBe(true);
    });

    it('should merge partial settings from localStorage', () => {
      const partialSettings = {
        theme: { mode: 'light' },
        notifications: { enabled: false }
      };
      localStorage.setItem('nimbus-settings', JSON.stringify(partialSettings));

      const { result } = renderHook(() => useSettings());

      expect(result.current.settings.theme.mode).toBe('light');
      expect(result.current.settings.theme.accentColor).toBe('#ffffff');
      expect(result.current.settings.notifications.enabled).toBe(false);
      expect(result.current.settings.notifications.sound).toBe(true);
    });

    it('should preserve other settings when updating one category', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { mode: 'light' } });
      });

      act(() => {
        result.current.updateSettings({ notifications: { enabled: false } });
      });

      expect(result.current.settings.theme.mode).toBe('light');
      expect(result.current.settings.notifications.enabled).toBe(false);
      expect(result.current.settings.notifications.sound).toBe(true);
    });
  });

  describe('Theme application', () => {
    it('should remove light theme properties when switching to dark', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { mode: 'light' } });
      });

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--bg-primary')).toBe('#ffffff');

      act(() => {
        result.current.updateSettings({ theme: { mode: 'dark' } });
      });

      expect(root.style.getPropertyValue('--bg-primary')).toBe('');
    });

    it('should remove accent color when set to default', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ theme: { accentColor: '#ff0000' } });
      });

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--accent-color')).toBe('#ff0000');

      act(() => {
        result.current.updateSettings({ theme: { accentColor: '#ffffff' } });
      });

      expect(root.style.getPropertyValue('--accent-color')).toBe('');
    });

    it('should apply theme on initial mount', () => {
      const savedSettings = {
        theme: { mode: 'light', accentColor: '#00ff00', fontSize: 'small', compactMode: true },
        notifications: {},
        shortcuts: {}
      };
      localStorage.setItem('nimbus-settings', JSON.stringify(savedSettings));

      renderHook(() => useSettings());

      const root = document.documentElement;
      expect(root.style.getPropertyValue('--bg-primary')).toBe('#ffffff');
      expect(root.style.getPropertyValue('--accent-color')).toBe('#00ff00');
      expect(root.style.getPropertyValue('--base-font-size')).toBe('13px');
      expect(root.classList.contains('compact-mode')).toBe(true);
    });
  });

  describe('localStorage persistence', () => {
    it('should save settings to localStorage on update', () => {
      const { result } = renderHook(() => useSettings());

      act(() => {
        result.current.updateSettings({ 
          theme: { mode: 'light', fontSize: 'large' },
          notifications: { enabled: false }
        });
      });

      const saved = JSON.parse(localStorage.getItem('nimbus-settings'));
      expect(saved.theme.mode).toBe('light');
      expect(saved.theme.fontSize).toBe('large');
      expect(saved.notifications.enabled).toBe(false);
    });

    it('should handle localStorage quota exceeded', () => {
      const { result } = renderHook(() => useSettings());

      // Mock localStorage.setItem to throw quota exceeded error
      const originalSetItem = localStorage.setItem;
      localStorage.setItem = vi.fn(() => {
        throw new Error('QuotaExceededError');
      });

      act(() => {
        result.current.updateSettings({ theme: { mode: 'light' } });
      });

      // Should not crash, just fail silently
      expect(result.current.settings.theme.mode).toBe('light');

      localStorage.setItem = originalSetItem;
    });
  });
});
