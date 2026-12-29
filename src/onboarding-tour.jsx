import React, { useState, useEffect, useCallback } from 'react';
import './onboarding-tour.css';

const STORAGE_KEY = 'nimbus-onboarding-tour:v1';

/**
 * Onboarding tour steps configuration
 */
const TOUR_STEPS = [
  {
    id: 'welcome',
    title: 'Добро пожаловать в Nimbus Console',
    content: 'Nimbus — это мощная платформа для работы с агентами и проектами. Давайте познакомимся с основными возможностями.',
    target: null,
    placement: 'center'
  },
  {
    id: 'projects',
    title: 'Работа с проектами',
    content: 'Выберите или создайте проект для начала работы. Все файлы и настройки сохраняются в контексте проекта.',
    target: '[aria-label="Проекты"]',
    placement: 'bottom'
  },
  {
    id: 'chat',
    title: 'Чат с агентами',
    content: 'Общайтесь с AI-агентами для решения задач. Агенты могут читать файлы, выполнять команды и помогать в разработке.',
    target: '.composer-area, .chat-composer',
    placement: 'top'
  },
  {
    id: 'agents',
    title: 'Панель агентов',
    content: 'Управляйте агентами: создавайте кастомные роли, отслеживайте выполнение задач и просматривайте историю.',
    target: '[aria-label="Субагенты"]',
    placement: 'left'
  },
  {
    id: 'files',
    title: 'Просмотр файлов',
    content: 'Навигация по файлам проекта. Открывайте, читайте и редактируйте файлы прямо в интерфейсе.',
    target: '.file-tree-node, [aria-label="Рабочее пространство"]',
    placement: 'right'
  },
  {
    id: 'tracker',
    title: 'Трекер прогресса',
    content: 'Следите за задачами и этапами разработки. Прогресс сохраняется для каждого проекта отдельно.',
    target: '[aria-label*="Трекер"], [aria-label="Выберите проект для трекера"]',
    placement: 'bottom'
  },
  {
    id: 'complete',
    title: 'Готово!',
    content: 'Теперь вы знаете основы Nimbus Console. Начните работать с проектом или пройдите тур заново в любое время.',
    target: null,
    placement: 'center'
  }
];

/**
 * Get tour state from localStorage
 */
function getTourState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return { completed: false, dismissed: false, currentStep: 0 };
    const parsed = JSON.parse(saved);
    return {
      completed: parsed.completed || false,
      dismissed: parsed.dismissed || false,
      currentStep: parsed.currentStep || 0
    };
  } catch {
    return { completed: false, dismissed: false, currentStep: 0 };
  }
}

/**
 * Save tour state to localStorage
 */
function saveTourState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to save tour state:', err);
  }
}

/**
 * Calculate tooltip position based on target element and placement
 */
function calculatePosition(targetElement, placement) {
  if (!targetElement) {
    return { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' };
  }

  const rect = targetElement.getBoundingClientRect();
  const offset = 16;

  switch (placement) {
    case 'top':
      return {
        top: `${rect.top - offset}px`,
        left: `${rect.left + rect.width / 2}px`,
        transform: 'translate(-50%, -100%)'
      };
    case 'bottom':
      return {
        top: `${rect.bottom + offset}px`,
        left: `${rect.left + rect.width / 2}px`,
        transform: 'translateX(-50%)'
      };
    case 'left':
      return {
        top: `${rect.top + rect.height / 2}px`,
        left: `${rect.left - offset}px`,
        transform: 'translate(-100%, -50%)'
      };
    case 'right':
      return {
        top: `${rect.top + rect.height / 2}px`,
        left: `${rect.right + offset}px`,
        transform: 'translateY(-50%)'
      };
    case 'center':
    default:
      return {
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)'
      };
  }
}

/**
 * OnboardingTour component - displays a step-by-step guide for new users
 */
export default function OnboardingTour({ autoStart = true, onComplete, onDismiss }) {
  const [tourState, setTourState] = useState(getTourState);
  const [position, setPosition] = useState({});
  const [isVisible, setIsVisible] = useState(false);

  const currentStep = TOUR_STEPS[tourState.currentStep];
  const isFirstStep = tourState.currentStep === 0;
  const isLastStep = tourState.currentStep === TOUR_STEPS.length - 1;

  // Calculate position when step changes
  useEffect(() => {
    if (!isVisible || !currentStep) return;

    const updatePosition = () => {
      if (!currentStep.target) {
        setPosition({ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' });
        return;
      }

      // Try to find target element
      const targetElement = document.querySelector(currentStep.target);
      if (targetElement) {
        setPosition(calculatePosition(targetElement, currentStep.placement));
      } else {
        // Fallback to center if target not found
        setPosition({ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' });
      }
    };

    updatePosition();

    // Update position on window resize
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isVisible, currentStep]);

  // Auto-start tour for new users
  useEffect(() => {
    if (autoStart && !tourState.completed && !tourState.dismissed) {
      setIsVisible(true);
    }
  }, [autoStart, tourState.completed, tourState.dismissed]);

  const handleNext = useCallback(() => {
    if (isLastStep) {
      const newState = { ...tourState, completed: true };
      setTourState(newState);
      saveTourState(newState);
      setIsVisible(false);
      onComplete?.();
    } else {
      const newState = { ...tourState, currentStep: tourState.currentStep + 1 };
      setTourState(newState);
      saveTourState(newState);
    }
  }, [tourState, isLastStep, onComplete]);

  const handlePrevious = useCallback(() => {
    if (!isFirstStep) {
      const newState = { ...tourState, currentStep: tourState.currentStep - 1 };
      setTourState(newState);
      saveTourState(newState);
    }
  }, [tourState, isFirstStep]);

  const handleDismiss = useCallback(() => {
    const newState = { ...tourState, dismissed: true };
    setTourState(newState);
    saveTourState(newState);
    setIsVisible(false);
    onDismiss?.();
  }, [tourState, onDismiss]);

  const handleRestart = useCallback(() => {
    const newState = { completed: false, dismissed: false, currentStep: 0 };
    setTourState(newState);
    saveTourState(newState);
    setIsVisible(true);
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    const onKey = event => { if (event.key === "Escape") handleDismiss(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVisible, handleDismiss]);

  // Expose restart function for external use
  useEffect(() => {
    window.restartOnboardingTour = handleRestart;
    return () => {
      delete window.restartOnboardingTour;
    };
  }, [handleRestart]);

  if (!isVisible) return null;

  return (
    <>
      <div className="onboarding-tour-overlay" onClick={handleDismiss} />
      <div className="onboarding-tour-tooltip" style={position}>
        <div className="onboarding-tour-header">
          <h3>{currentStep.title}</h3>
          <button
            className="onboarding-tour-button onboarding-tour-button-text"
            onClick={handleDismiss}
            aria-label="Закрыть тур"
          >
            ×
          </button>
        </div>
        <div className="onboarding-tour-content">
          <p>{currentStep.content}</p>
        </div>
        <div className="onboarding-tour-footer">
          <div className="onboarding-tour-progress">
            {tourState.currentStep + 1} / {TOUR_STEPS.length}
          </div>
          <div className="onboarding-tour-actions">
            {!isFirstStep && (
              <button
                className="onboarding-tour-button onboarding-tour-button-secondary"
                onClick={handlePrevious}
              >
                Назад
              </button>
            )}
            <button
              className="onboarding-tour-button onboarding-tour-button-primary"
              onClick={handleNext}
            >
              {isLastStep ? 'Завершить' : 'Далее'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * QuickStartGuide component - displays a comprehensive quick start guide
 */
export function QuickStartGuide({ onClose }) {
  return (
    <>
      <div className="onboarding-tour-overlay" onClick={onClose} />
      <div className="quick-start-guide">
        <div className="quick-start-header">
          <h2>Быстрый старт</h2>
          <button
            className="quick-start-close"
            onClick={onClose}
            aria-label="Закрыть руководство"
          >
            ×
          </button>
        </div>
        <div className="quick-start-content">
          <section>
            <h3>🚀 Начало работы</h3>
            <p>
              Выберите или создайте проект для работы. Проект может быть локальным
              (папка на вашем компьютере) или удалённым (на сервере через SSH).
            </p>
          </section>

          <section>
            <h3>💬 Общение с агентами</h3>
            <p>
              Используйте чат для взаимодействия с AI-агентами. Агенты могут
              помогать с кодом, документацией, тестированием и другими задачами.
            </p>
          </section>

          <section>
            <h3>📁 Работа с файлами</h3>
            <p>
              Просматривайте структуру проекта, открывайте файлы для чтения.
              Агенты могут анализировать и модифицировать файлы по вашему запросу.
            </p>
          </section>

          <section>
            <h3>🤖 Кастомные агенты</h3>
            <p>
              Создавайте специализированных агентов с уникальными навыками.
              Определите роль, навыки и инструкции для решения специфических задач.
            </p>
          </section>

          <section>
            <h3>📊 Трекер задач</h3>
            <p>
              Отслеживайте прогресс разработки. Трекер помогает структурировать
              работу и не терять важные задачи из виду.
            </p>
          </section>

          <section>
            <h3>⚙️ Настройки</h3>
            <p>
              Настройте профили подключения к серверам, параметры моделей AI,
              темы оформления и другие параметры системы.
            </p>
          </section>

          <div className="quick-start-actions">
            <button
              className="onboarding-tour-button onboarding-tour-button-primary"
              onClick={onClose}
            >
              Понятно
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Custom hook for controlling onboarding tour programmatically
 */
export function useOnboardingTour() {
  const [tourState, setTourState] = useState(getTourState);

  const startTour = useCallback(() => {
    const newState = { completed: false, dismissed: false, currentStep: 0 };
    setTourState(newState);
    saveTourState(newState);
    // Trigger re-render of OnboardingTour component
    if (window.restartOnboardingTour) {
      window.restartOnboardingTour();
    }
  }, []);

  const resetTour = useCallback(() => {
    const newState = { completed: false, dismissed: false, currentStep: 0 };
    setTourState(newState);
    saveTourState(newState);
  }, []);

  return {
    startTour,
    resetTour,
    isTourCompleted: tourState.completed,
    isTourDismissed: tourState.dismissed,
    shouldShowTour: !tourState.completed && !tourState.dismissed,
    currentStep: tourState.currentStep
  };
}
