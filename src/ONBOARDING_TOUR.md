# Onboarding Tour Documentation

## Overview

The Nimbus Console onboarding tour provides an interactive, step-by-step guide for new users. It features a dismissible welcome tour with progress tracking, localStorage persistence, and a quick start guide.

## Components

### OnboardingTour

Main component that displays an interactive tooltip-based tour.

**Props:**
- `autoStart` (boolean, default: `true`) - Automatically start tour for new users
- `onComplete` (function) - Callback when tour is completed
- `onDismiss` (function) - Callback when tour is dismissed

**Usage:**
```jsx
import OnboardingTour from './onboarding-tour.jsx';

function App() {
  return (
    <div>
      <OnboardingTour 
        autoStart={true}
        onComplete={() => console.log('Tour completed')}
        onDismiss={() => console.log('Tour dismissed')}
      />
      {/* Your app content */}
    </div>
  );
}
```

### QuickStartGuide

A modal component that displays a comprehensive quick start guide.

**Props:**
- `onClose` (function) - Callback when guide is closed

**Usage:**
```jsx
import { QuickStartGuide } from './onboarding-tour.jsx';

function App() {
  const [showGuide, setShowGuide] = useState(false);
  
  return (
    <div>
      <button onClick={() => setShowGuide(true)}>Show Quick Start</button>
      {showGuide && <QuickStartGuide onClose={() => setShowGuide(false)} />}
    </div>
  );
}
```

### useOnboardingTour Hook

A custom hook for controlling the onboarding tour programmatically.

**Returns:**
- `startTour()` - Start the tour from the beginning
- `resetTour()` - Reset tour state without showing it
- `isTourCompleted` - Boolean indicating if tour was completed
- `isTourDismissed` - Boolean indicating if tour was dismissed
- `shouldShowTour` - Boolean indicating if tour should be shown
- `currentStep` - Current step index

**Usage:**
```jsx
import { useOnboardingTour } from './onboarding-tour.jsx';

function HelpMenu() {
  const { startTour, isTourCompleted } = useOnboardingTour();
  
  return (
    <button onClick={startTour}>
      {isTourCompleted ? 'Restart Tour' : 'Start Tour'}
    </button>
  );
}
```

## Tour Steps

The tour consists of 7 steps:

1. **Welcome** - Introduction to Nimbus Console (center)
2. **Projects** - Project selection and management (`.project-selector`)
3. **Chat** - AI agent communication (`.chat-input-area`)
4. **Agents** - Agent panel overview (`.agent-runs-panel`)
5. **Files** - File tree navigation (`.file-tree-panel`)
6. **Tracker** - Progress tracking (`.tracker-button`)
7. **Complete** - Completion message (center)

## State Management

### localStorage Schema

```json
{
  "completed": false,
  "dismissed": false,
  "currentStep": 0
}
```

**Storage Key:** `nimbus-onboarding-tour:v1`

### State Transitions

```
Initial State (not completed, not dismissed)
  ├─> User completes tour → completed: true, currentStep: 0
  ├─> User dismisses tour → dismissed: true, currentStep: preserved
  └─> User navigates steps → currentStep: incremented/decremented

Completed State
  └─> User restarts → back to Initial State

Dismissed State
  └─> User restarts → back to Initial State
```

## Positioning System

The tooltip positioning system supports 5 placements:

- **center** - Centered on screen (no target)
- **top** - Above target element
- **bottom** - Below target element
- **left** - Left of target element
- **right** - Right of target element

Position calculation includes:
- Dynamic positioning based on target element bounds
- 16px offset from target elements
- Automatic centering with CSS transforms
- Responsive updates on window resize

## Styling

Custom CSS classes with dark theme:

- `.onboarding-overlay` - Semi-transparent backdrop
- `.onboarding-tooltip` - Main tooltip container
- `.onboarding-tooltip-header` - Header with title and close button
- `.onboarding-tooltip-content` - Main content area
- `.onboarding-tooltip-footer` - Footer with progress and navigation
- `.onboarding-button-primary` - Primary action button (blue)
- `.onboarding-button-secondary` - Secondary action button (gray)
- `.quick-start-guide` - Quick start modal container

## Features

### Persistence
- Tour progress saved to localStorage
- State survives page refreshes
- Versioned storage key for future migrations

### User Control
- Dismissible at any step
- Navigate back and forward through steps
- Restart tour at any time via `window.restartOnboardingTour()`

### Responsive Design
- Mobile-friendly layout
- Adaptive tooltip sizing
- Dynamic repositioning on resize

### Accessibility
- ARIA labels on buttons
- Keyboard-friendly navigation
- Semantic HTML structure
- High contrast colors

## Integration

### Basic Integration

```jsx
import React from 'react';
import OnboardingTour from './onboarding-tour.jsx';
import './onboarding-tour.css';

function NimbusConsole() {
  return (
    <div className="nimbus-console">
      <OnboardingTour autoStart={true} />
      {/* Rest of your application */}
    </div>
  );
}
```

### Advanced Integration with Menu

```jsx
import { useOnboardingTour, QuickStartGuide } from './onboarding-tour.jsx';

function HelpMenu() {
  const { startTour, isTourCompleted } = useOnboardingTour();
  const [showGuide, setShowGuide] = useState(false);
  
  return (
    <div className="help-menu">
      <button onClick={startTour}>
        {isTourCompleted ? '🔄 Restart Tour' : '🎯 Start Tour'}
      </button>
      <button onClick={() => setShowGuide(true)}>
        📖 Quick Start Guide
      </button>
      {showGuide && <QuickStartGuide onClose={() => setShowGuide(false)} />}
    </div>
  );
}
```

### Conditional Auto-Start

```jsx
import { useEffect } from 'react';
import OnboardingTour from './onboarding-tour.jsx';

function App() {
  const [showTour, setShowTour] = useState(false);
  
  useEffect(() => {
    // Show tour only on first visit
    const hasVisited = localStorage.getItem('nimbus-visited');
    if (!hasVisited) {
      setShowTour(true);
      localStorage.setItem('nimbus-visited', 'true');
    }
  }, []);
  
  return (
    <div>
      {showTour && <OnboardingTour autoStart={true} />}
      {/* App content */}
    </div>
  );
}
```

## Testing

The tour includes comprehensive unit tests covering:

- State management (save/restore/reset)
- Navigation (next/previous/complete/dismiss)
- Position calculation for all placements
- Error handling (corrupted data, storage errors)
- Visibility logic
- Progress tracking
- Storage key versioning

**Run tests:**
```bash
node --test test/onboarding-tour.test.mjs
```

## Customization

### Adding New Steps

Edit `TOUR_STEPS` array in `src/onboarding-tour.jsx`:

```javascript
const TOUR_STEPS = [
  // ... existing steps
  {
    id: 'new-feature',
    title: 'New Feature',
    content: 'Description of the new feature.',
    target: '.new-feature-selector',
    placement: 'bottom'
  }
];
```

### Customizing Styles

Override CSS variables or classes in your stylesheet:

```css
.onboarding-tooltip {
  --tooltip-bg: #1a1d1a;
  --tooltip-border: #2a2d2a;
  --tooltip-text: #e8e9e8;
  --primary-color: #4a9eff;
}
```

### Custom Callbacks

```jsx
<OnboardingTour
  autoStart={true}
  onComplete={() => {
    // Track completion analytics
    analytics.track('onboarding_completed');
  }}
  onDismiss={() => {
    // Track dismissal analytics
    analytics.track('onboarding_dismissed');
  }}
/>
```

## Limitations

1. **Target Elements**: Tour steps require target elements to exist in DOM. Steps with missing targets will be centered.

2. **Single Instance**: Only one tour instance should be active at a time.

3. **localStorage Dependency**: Tour state requires localStorage. Falls back gracefully if unavailable.

4. **Static Steps**: Tour steps are defined at compile time. Dynamic step generation not currently supported.

5. **No Animation Interruption**: Step transitions are immediate without animation interruption handling.

## Future Enhancements

Potential improvements for future versions:

- [ ] Dynamic step configuration via props
- [ ] Custom tooltip themes
- [ ] Multi-language support with i18n
- [ ] Progress indicators with visual checkmarks
- [ ] Skip-to-step functionality
- [ ] Video/GIF support in step content
- [ ] Conditional steps based on user permissions
- [ ] Analytics integration hooks
- [ ] Keyboard navigation (arrow keys)
- [ ] Tour branching based on user choices

## Browser Support

- Chrome/Edge 90+
- Firefox 88+
- Safari 14+
- Mobile browsers (iOS Safari, Chrome Mobile)

Requires:
- CSS Grid and Flexbox
- localStorage API
- ES6+ JavaScript features
- React 16.8+ (Hooks)

## License

Part of Nimbus Console project.
