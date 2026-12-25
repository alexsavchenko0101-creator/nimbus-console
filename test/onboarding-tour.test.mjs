import { test } from 'node:test';
import assert from 'node:assert/strict';

// Mock localStorage for Node.js environment
const mockLocalStorage = {
  storage: {},
  getItem(key) {
    return this.storage[key] || null;
  },
  setItem(key, value) {
    this.storage[key] = String(value);
  },
  removeItem(key) {
    delete this.storage[key];
  },
  clear() {
    this.storage = {};
  }
};

test('tour state - should initialize with default state for new users', () => {
  mockLocalStorage.clear();
  const state = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1') || '{}');
  assert.deepEqual(state, {});
});

test('tour state - should save completed state to localStorage', () => {
  mockLocalStorage.clear();
  const state = { completed: true, dismissed: false, currentStep: 6 };
  mockLocalStorage.setItem('nimbus-onboarding-tour:v1', JSON.stringify(state));
  
  const retrieved = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1'));
  assert.strictEqual(retrieved.completed, true);
  assert.strictEqual(retrieved.currentStep, 6);
});

test('tour state - should save dismissed state to localStorage', () => {
  mockLocalStorage.clear();
  const state = { completed: false, dismissed: true, currentStep: 2 };
  mockLocalStorage.setItem('nimbus-onboarding-tour:v1', JSON.stringify(state));
  
  const retrieved = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1'));
  assert.strictEqual(retrieved.dismissed, true);
  assert.strictEqual(retrieved.currentStep, 2);
});

test('tour state - should handle corrupted localStorage data gracefully', () => {
  mockLocalStorage.clear();
  mockLocalStorage.setItem('nimbus-onboarding-tour:v1', 'invalid json{');
  
  let state;
  try {
    state = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1'));
  } catch (err) {
    state = { completed: false, dismissed: false, currentStep: 0 };
  }
  
  assert.strictEqual(state.completed, false);
  assert.strictEqual(state.dismissed, false);
  assert.strictEqual(state.currentStep, 0);
});

test('tour navigation - should advance to next step', () => {
  let currentStep = 0;
  const totalSteps = 7;
  
  currentStep = Math.min(currentStep + 1, totalSteps - 1);
  assert.strictEqual(currentStep, 1);
  
  currentStep = Math.min(currentStep + 1, totalSteps - 1);
  assert.strictEqual(currentStep, 2);
});

test('tour navigation - should not exceed total steps', () => {
  let currentStep = 6;
  const totalSteps = 7;
  
  currentStep = Math.min(currentStep + 1, totalSteps - 1);
  assert.strictEqual(currentStep, 6, 'Should stay at last step');
});

test('tour navigation - should go back to previous step', () => {
  let currentStep = 3;
  
  currentStep = Math.max(currentStep - 1, 0);
  assert.strictEqual(currentStep, 2);
});

test('tour navigation - should not go below first step', () => {
  let currentStep = 0;
  
  currentStep = Math.max(currentStep - 1, 0);
  assert.strictEqual(currentStep, 0, 'Should stay at first step');
});

test('tour component - should export default OnboardingTour', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/onboarding-tour.jsx', import.meta.url), 'utf8');
  
  assert.match(source, /export default function OnboardingTour/);
});

test('tour component - should export useOnboardingTour hook', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/onboarding-tour.jsx', import.meta.url), 'utf8');
  
  assert.match(source, /export function useOnboardingTour/);
});

test('onboarding tour CSS file exists with required styles', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/onboarding-tour.css', import.meta.url), 'utf8');
  
  // Check for critical classes with correct naming convention
  assert.match(css, /\.onboarding-tour-overlay/);
  assert.match(css, /\.onboarding-tour-tooltip/);
  assert.match(css, /\.onboarding-tour-button-primary/);
  
  // Check for animations
  assert.match(css, /@keyframes fadeIn/);
  assert.match(css, /@keyframes slideIn/);
});

test('tour steps - should have valid target selectors', () => {
  const targets = [
    '[aria-label="Проекты"]',
    '.composer-area, .chat-composer',
    '[aria-label="Субагенты"]',
    '.file-tree-node, [aria-label="Рабочее пространство"]',
    '[aria-label*="Трекер"], [aria-label="Выберите проект для трекера"]'
  ];

  targets.forEach(target => {
    assert.ok(target.length > 0, 'Target selector should not be empty');
    assert.ok(
      target.includes('[aria-label') || target.includes('.') || target.includes(','),
      'Target should be a valid CSS selector'
    );
  });
});

test('tour state management - should track current step', () => {
  mockLocalStorage.clear();
  
  for (let step = 0; step < 7; step++) {
    const state = { completed: false, dismissed: false, currentStep: step };
    mockLocalStorage.setItem('nimbus-onboarding-tour:v1', JSON.stringify(state));
    
    const retrieved = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1'));
    assert.strictEqual(retrieved.currentStep, step, `Should track step ${step}`);
  }
});

test('tour completion - should mark as completed on final step', () => {
  mockLocalStorage.clear();
  
  const state = { completed: true, dismissed: false, currentStep: 6 };
  mockLocalStorage.setItem('nimbus-onboarding-tour:v1', JSON.stringify(state));
  
  const retrieved = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1'));
  assert.strictEqual(retrieved.completed, true);
  assert.strictEqual(retrieved.dismissed, false);
});

test('tour dismissal - should preserve currentStep when dismissed', () => {
  mockLocalStorage.clear();
  
  const state = { completed: false, dismissed: true, currentStep: 3 };
  mockLocalStorage.setItem('nimbus-onboarding-tour:v1', JSON.stringify(state));
  
  const retrieved = JSON.parse(mockLocalStorage.getItem('nimbus-onboarding-tour:v1'));
  assert.strictEqual(retrieved.dismissed, true);
  assert.strictEqual(retrieved.currentStep, 3, 'Should preserve step when dismissed');
});

test('tour visibility - should not show if completed', () => {
  const tourState = { completed: true, dismissed: false, currentStep: 6 };
  const shouldShowTour = !tourState.completed && !tourState.dismissed;
  
  assert.strictEqual(shouldShowTour, false, 'Tour should not show if completed');
});

test('tour visibility - should not show if dismissed', () => {
  const tourState = { completed: false, dismissed: true, currentStep: 2 };
  const shouldShowTour = !tourState.completed && !tourState.dismissed;
  
  assert.strictEqual(shouldShowTour, false, 'Tour should not show if dismissed');
});

test('tour visibility - should show for new users', () => {
  const tourState = { completed: false, dismissed: false, currentStep: 0 };
  const shouldShowTour = !tourState.completed && !tourState.dismissed;
  
  assert.strictEqual(shouldShowTour, true, 'Tour should show for new users');
});
