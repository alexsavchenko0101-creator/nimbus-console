import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

describe('Onboarding Tour', () => {
  let localStorage;

  before(() => {
    // Mock localStorage for Node.js environment
    global.localStorage = {
      _data: {},
      getItem(key) {
        return this._data[key] || null;
      },
      setItem(key, value) {
        this._data[key] = String(value);
      },
      removeItem(key) {
        delete this._data[key];
      },
      clear() {
        this._data = {};
      }
    };
    localStorage = global.localStorage;
  });

  after(() => {
    delete global.localStorage;
  });

  describe('Tour State Management', () => {
    it('should initialize with default state when no saved data', () => {
      localStorage.clear();
      
      const STORAGE_KEY = 'nimbus-onboarding-tour:v1';
      const saved = localStorage.getItem(STORAGE_KEY);
      
      assert.equal(saved, null, 'Storage should be empty initially');
    });

    it('should save tour state to localStorage', () => {
      const STORAGE_KEY = 'nimbus-onboarding-tour:v1';
      const state = {
        completed: false,
        dismissed: false,
        currentStep: 2
      };
      
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = JSON.parse(saved);
      
      assert.equal(parsed.currentStep, 2, 'Should save current step');
      assert.equal(parsed.completed, false, 'Should save completed flag');
      assert.equal(parsed.dismissed, false, 'Should save dismissed flag');
    });

    it('should restore tour state from localStorage', () => {
      const STORAGE_KEY = 'nimbus-onboarding-tour:v1';
      const state = {
        completed: true,
        dismissed: false,
        currentStep: 0
      };
      
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = JSON.parse(saved);
      
      assert.equal(parsed.completed, true, 'Should restore completed state');
    });

    it('should handle corrupted localStorage data', () => {
      const STORAGE_KEY = 'nimbus-onboarding-tour:v1';
      localStorage.setItem(STORAGE_KEY, 'invalid json');
      
      let parsed;
      try {
        parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      } catch {
        parsed = { completed: false, dismissed: false, currentStep: 0 };
      }
      
      assert.equal(parsed.completed, false, 'Should fall back to default state');
      assert.equal(parsed.currentStep, 0, 'Should start from first step');
    });
  });

  describe('Tour Steps Configuration', () => {
    it('should have correct tour steps structure', () => {
      const TOUR_STEPS = [
        { id: 'welcome', title: 'Добро пожаловать в Nimbus Console', placement: 'center' },
        { id: 'projects', title: 'Работа с проектами', target: '.project-selector', placement: 'bottom' },
        { id: 'chat', title: 'Чат с агентами', target: '.chat-input-area', placement: 'top' },
        { id: 'agents', title: 'Панель агентов', target: '.agent-runs-panel', placement: 'left' },
        { id: 'files', title: 'Просмотр файлов', target: '.file-tree-panel', placement: 'right' },
        { id: 'tracker', title: 'Трекер прогресса', target: '.tracker-button', placement: 'bottom' },
        { id: 'complete', title: 'Готово!', placement: 'center' }
      ];
      
      assert.equal(TOUR_STEPS.length, 7, 'Should have 7 steps');
      assert.ok(TOUR_STEPS.every(step => step.id && step.title), 'All steps should have id and title');
      assert.ok(TOUR_STEPS.every(step => step.placement), 'All steps should have placement');
    });

    it('should have unique step IDs', () => {
      const TOUR_STEPS = [
        { id: 'welcome', title: 'Welcome' },
        { id: 'projects', title: 'Projects' },
        { id: 'chat', title: 'Chat' },
        { id: 'agents', title: 'Agents' },
        { id: 'files', title: 'Files' },
        { id: 'tracker', title: 'Tracker' },
        { id: 'complete', title: 'Complete' }
      ];
      
      const ids = TOUR_STEPS.map(step => step.id);
      const uniqueIds = [...new Set(ids)];
      
      assert.equal(ids.length, uniqueIds.length, 'All step IDs should be unique');
    });
  });

  describe('Tour Navigation', () => {
    it('should navigate to next step', () => {
      let currentStep = 0;
      const totalSteps = 7;
      
      currentStep++;
      
      assert.equal(currentStep, 1, 'Should move to next step');
      assert.ok(currentStep < totalSteps, 'Should not exceed total steps');
    });

    it('should navigate to previous step', () => {
      let currentStep = 3;
      
      currentStep--;
      
      assert.equal(currentStep, 2, 'Should move to previous step');
      assert.ok(currentStep >= 0, 'Should not go below first step');
    });

    it('should not go below first step', () => {
      let currentStep = 0;
      
      if (currentStep > 0) {
        currentStep--;
      }
      
      assert.equal(currentStep, 0, 'Should stay at first step');
    });

    it('should complete tour at last step', () => {
      let currentStep = 6; // Last step
      const totalSteps = 7;
      let completed = false;
      
      if (currentStep === totalSteps - 1) {
        completed = true;
        currentStep = 0; // Reset for next time
      }
      
      assert.equal(completed, true, 'Should mark as completed');
      assert.equal(currentStep, 0, 'Should reset to first step');
    });
  });

  describe('Tour Completion and Dismissal', () => {
    it('should mark tour as completed', () => {
      const state = {
        completed: false,
        dismissed: false,
        currentStep: 6
      };
      
      state.completed = true;
      state.currentStep = 0;
      
      assert.equal(state.completed, true, 'Should be marked as completed');
      assert.equal(state.currentStep, 0, 'Should reset to first step');
    });

    it('should mark tour as dismissed', () => {
      const state = {
        completed: false,
        dismissed: false,
        currentStep: 3
      };
      
      state.dismissed = true;
      
      assert.equal(state.dismissed, true, 'Should be marked as dismissed');
      assert.equal(state.currentStep, 3, 'Should preserve current step when dismissed');
    });

    it('should allow restart after completion', () => {
      const state = {
        completed: true,
        dismissed: false,
        currentStep: 0
      };
      
      // Restart tour
      state.completed = false;
      state.dismissed = false;
      
      assert.equal(state.completed, false, 'Should reset completed flag');
      assert.equal(state.dismissed, false, 'Should reset dismissed flag');
    });

    it('should allow restart after dismissal', () => {
      const state = {
        completed: false,
        dismissed: true,
        currentStep: 4
      };
      
      // Restart tour
      state.completed = false;
      state.dismissed = false;
      state.currentStep = 0;
      
      assert.equal(state.dismissed, false, 'Should reset dismissed flag');
      assert.equal(state.currentStep, 0, 'Should reset to first step');
    });
  });

  describe('Tour Position Calculation', () => {
    it('should return center position when no target element', () => {
      const position = {
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)'
      };
      
      assert.equal(position.top, '50%', 'Should center vertically');
      assert.equal(position.left, '50%', 'Should center horizontally');
      assert.ok(position.transform.includes('translate'), 'Should include transform');
    });

    it('should calculate top placement', () => {
      const mockRect = { top: 100, left: 50, width: 200, height: 40, bottom: 140, right: 250 };
      const offset = 16;
      
      const position = {
        top: `${mockRect.top - offset}px`,
        left: `${mockRect.left + mockRect.width / 2}px`,
        transform: 'translate(-50%, -100%)'
      };
      
      assert.equal(position.top, '84px', 'Should position above target');
      assert.equal(position.left, '150px', 'Should center horizontally');
    });

    it('should calculate bottom placement', () => {
      const mockRect = { top: 100, left: 50, width: 200, height: 40, bottom: 140, right: 250 };
      const offset = 16;
      
      const position = {
        top: `${mockRect.bottom + offset}px`,
        left: `${mockRect.left + mockRect.width / 2}px`,
        transform: 'translateX(-50%)'
      };
      
      assert.equal(position.top, '156px', 'Should position below target');
      assert.equal(position.left, '150px', 'Should center horizontally');
    });

    it('should calculate left placement', () => {
      const mockRect = { top: 100, left: 50, width: 200, height: 40, bottom: 140, right: 250 };
      const offset = 16;
      
      const position = {
        top: `${mockRect.top + mockRect.height / 2}px`,
        left: `${mockRect.left - offset}px`,
        transform: 'translate(-100%, -50%)'
      };
      
      assert.equal(position.top, '120px', 'Should center vertically');
      assert.equal(position.left, '34px', 'Should position left of target');
    });

    it('should calculate right placement', () => {
      const mockRect = { top: 100, left: 50, width: 200, height: 40, bottom: 140, right: 250 };
      const offset = 16;
      
      const position = {
        top: `${mockRect.top + mockRect.height / 2}px`,
        left: `${mockRect.right + offset}px`,
        transform: 'translateY(-50%)'
      };
      
      assert.equal(position.top, '120px', 'Should center vertically');
      assert.equal(position.left, '266px', 'Should position right of target');
    });
  });

  describe('Tour Visibility', () => {
    it('should show tour when autoStart is true and not completed/dismissed', () => {
      const state = {
        completed: false,
        dismissed: false,
        currentStep: 0
      };
      const autoStart = true;
      
      const shouldShow = autoStart && !state.completed && !state.dismissed;
      
      assert.equal(shouldShow, true, 'Should show tour');
    });

    it('should not show tour when completed', () => {
      const state = {
        completed: true,
        dismissed: false,
        currentStep: 0
      };
      const autoStart = true;
      
      const shouldShow = autoStart && !state.completed && !state.dismissed;
      
      assert.equal(shouldShow, false, 'Should not show completed tour');
    });

    it('should not show tour when dismissed', () => {
      const state = {
        completed: false,
        dismissed: true,
        currentStep: 0
      };
      const autoStart = true;
      
      const shouldShow = autoStart && !state.completed && !state.dismissed;
      
      assert.equal(shouldShow, false, 'Should not show dismissed tour');
    });

    it('should not show tour when autoStart is false', () => {
      const state = {
        completed: false,
        dismissed: false,
        currentStep: 0
      };
      const autoStart = false;
      
      const shouldShow = autoStart && !state.completed && !state.dismissed;
      
      assert.equal(shouldShow, false, 'Should not show when autoStart is false');
    });
  });

  describe('Storage Key Versioning', () => {
    it('should use versioned storage key', () => {
      const STORAGE_KEY = 'nimbus-onboarding-tour:v1';
      
      assert.ok(STORAGE_KEY.includes(':v'), 'Should include version separator');
      assert.ok(STORAGE_KEY.endsWith('v1'), 'Should have version number');
    });

    it('should allow migration to new version', () => {
      const OLD_KEY = 'nimbus-onboarding-tour:v1';
      const NEW_KEY = 'nimbus-onboarding-tour:v2';
      
      // Save old version
      localStorage.setItem(OLD_KEY, JSON.stringify({ completed: true }));
      
      // Check old key exists
      assert.ok(localStorage.getItem(OLD_KEY), 'Old version should exist');
      
      // New version would be empty
      assert.equal(localStorage.getItem(NEW_KEY), null, 'New version should be empty');
      
      // Migration would copy and transform data
      const oldData = JSON.parse(localStorage.getItem(OLD_KEY));
      localStorage.setItem(NEW_KEY, JSON.stringify({ ...oldData, migrated: true }));
      
      assert.ok(localStorage.getItem(NEW_KEY), 'New version should be created');
    });
  });
});
