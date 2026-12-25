# Settings Integration Example

This document shows how to integrate the Settings component into the main application (`src/main.jsx`).

## Quick Integration Steps

### 1. Import the Settings Component and Utilities

Add these imports at the top of `src/main.jsx`:

```jsx
import Settings from './Settings';
import { loadSettings, applyThemeSettings } from './Settings';
```

### 2. Add State Management

Inside your main component function, add:

```jsx
const [showSettings, setShowSettings] = useState(false);
```

### 3. Apply Theme on App Load

Add a useEffect to apply saved theme settings when the app starts:

```jsx
useEffect(() => {
  const settings = loadSettings();
  applyThemeSettings(settings.theme);
}, []);
```

### 4. Add Keyboard Shortcut Handler

Add a global keyboard event listener for opening settings (e.g., Ctrl+Comma):

```jsx
useEffect(() => {
  const handleKeyDown = (e) => {
    // Open settings with Ctrl+, (or Cmd+, on Mac)
    if ((e.ctrlKey || e.metaKey) && e.key === ',') {
      e.preventDefault();
      setShowSettings(true);
    }
  };

  window.addEventListener('keydown', handleKeyDown);
  return () => window.removeEventListener('keydown', handleKeyDown);
}, []);
```

### 5. Add Settings Button to UI

Add a button in your navigation or toolbar:

```jsx
<button 
  className="settings-button" 
  onClick={() => setShowSettings(true)}
  aria-label="Настройки"
  title="Настройки (Ctrl+,)"
>
  ⚙️
</button>
```

Or use an SVG icon for better styling:

```jsx
<button 
  className="settings-button" 
  onClick={() => setShowSettings(true)}
  aria-label="Настройки"
  title="Настройки (Ctrl+,)"
>
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor">
    <circle cx="12" cy="12" r="3" strokeWidth="2" />
    <path d="M12 1v6m0 6v10M1 12h6m6 0h10" strokeWidth="2" />
    <circle cx="12" cy="12" r="8" strokeWidth="2" />
  </svg>
</button>
```

### 6. Render Settings Panel

Add conditional rendering for the Settings component:

```jsx
{showSettings && (
  <Settings onClose={() => setShowSettings(false)} />
)}
```

## Complete Integration Example

Here's a minimal complete example:

```jsx
import React, { useState, useEffect } from 'react';
import Settings from './Settings';
import { loadSettings, applyThemeSettings } from './Settings';

function NimbusApp() {
  const [showSettings, setShowSettings] = useState(false);

  // Apply saved theme on mount
  useEffect(() => {
    const settings = loadSettings();
    applyThemeSettings(settings.theme);
  }, []);

  // Keyboard shortcut for settings (Ctrl+,)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setShowSettings(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="app">
      <header>
        <h1>Nimbus Console</h1>
        <button 
          className="settings-button" 
          onClick={() => setShowSettings(true)}
          aria-label="Настройки"
          title="Настройки (Ctrl+,)"
        >
          ⚙️
        </button>
      </header>

      <main>
        {/* Your app content */}
      </main>

      {/* Settings Panel */}
      {showSettings && (
        <Settings onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

export default NimbusApp;
```

## Styling the Settings Button

Add CSS for the settings button:

```css
.settings-button {
  background: transparent;
  border: 1px solid var(--border-subtle, #333);
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 18px;
  cursor: pointer;
  color: var(--text-secondary, #999);
  transition: all 0.2s ease;
}

.settings-button:hover {
  background: var(--bg-hover, rgba(255, 255, 255, 0.05));
  color: var(--text-primary, #fff);
  border-color: var(--border-hover, #555);
}

.settings-button:active {
  transform: scale(0.95);
}
```

## Using Settings in Other Components

If other components need to access or modify settings:

```jsx
import { useSettings } from './Settings';

function MyComponent() {
  const { settings, updateSettings, resetSettings } = useSettings();

  const toggleNotifications = () => {
    updateSettings({
      notifications: {
        enabled: !settings.notifications.enabled
      }
    });
  };

  return (
    <div>
      <p>Notifications: {settings.notifications.enabled ? 'On' : 'Off'}</p>
      <button onClick={toggleNotifications}>Toggle</button>
    </div>
  );
}
```

## Testing the Integration

After integration, test:

1. **Theme persistence**: Change theme settings, reload the page, verify settings persist
2. **Keyboard shortcut**: Press Ctrl+, (Cmd+, on Mac) to open settings
3. **Close methods**: 
   - Click X button
   - Press Escape
   - Click outside the panel
4. **Theme application**: Change theme mode, accent color, font size, compact mode
5. **Notification preferences**: Toggle various notification options
6. **Reset functionality**: Click "Reset settings" and verify defaults are restored

## Common Issues

### Settings not persisting
- Check browser console for localStorage errors
- Verify localStorage is not disabled in browser
- Check for private/incognito mode restrictions

### Theme not applying
- Verify `applyThemeSettings` is called on app mount
- Check CSS custom properties in browser DevTools
- Ensure design-system.css doesn't override settings

### Keyboard shortcut conflicts
- Adjust shortcut key if Ctrl+, conflicts with existing shortcuts
- Use different key combination (e.g., Ctrl+Shift+S)

## Future Enhancements

1. **Connect notifications**: Implement actual browser notifications using the stored preferences
2. **Custom shortcuts**: Allow users to customize keyboard shortcuts
3. **Theme preview**: Show real-time preview when hovering over theme options
4. **Export/Import**: Add ability to export/import settings as JSON
5. **Cloud sync**: Sync settings across devices via backend API
6. **Accessibility**: Add screen reader announcements for setting changes
7. **Sound effects**: Play confirmation sounds based on notification.sound preference

## API Reference

### Exported Functions

#### `loadSettings(): Settings`
Loads settings from localStorage, returns default settings if none exist.

#### `saveSettings(settings: Settings): boolean`
Saves settings to localStorage, returns true on success.

#### `applyThemeSettings(theme: ThemeSettings): void`
Applies theme settings to document.documentElement CSS properties and classes.

#### `useSettings(): { settings, updateSettings, resetSettings }`
React hook for managing settings state.

### Settings Schema

```typescript
interface Settings {
  theme: {
    mode: 'dark' | 'light';
    accentColor: string;      // hex color
    fontSize: 'small' | 'medium' | 'large';
    compactMode: boolean;
  };
  notifications: {
    enabled: boolean;
    sound: boolean;
    desktop: boolean;
    taskComplete: boolean;
    agentStatus: boolean;
    errors: boolean;
  };
  shortcuts: {
    toggleCommandPalette: string;
    newChat: string;
    search: string;
    toggleSidebar: string;
    closeModal: string;
  };
}
```
