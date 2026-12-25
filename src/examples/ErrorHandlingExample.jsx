/**
 * Example React component demonstrating error handling with recovery suggestions
 * This shows how to integrate parseApiError and reportError in UI components
 */

import React, { useState } from 'react';

// Import the error reporter utilities
// In a real browser context, these would be available globally or via module import
// For this example, we'll assume they're imported from the error-reporter script
const { reportError, parseApiError } = window.errorReporter || {};

export function ExampleErrorHandling() {
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  // Example: Handle API call with proper error handling
  const handleApiCall = async () => {
    setError(null);
    setLoading(true);

    try {
      const response = await fetch('/api/some-endpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: 'example' })
      });

      const data = await response.json();

      if (!response.ok) {
        // Parse error response with recovery suggestion
        const errorInfo = parseApiError(data);
        setError(errorInfo);

        // Report error to server for monitoring
        await reportError(
          new Error(`API Error: ${errorInfo.message}`),
          {
            action: 'api_call',
            component: 'ExampleErrorHandling',
            errorCode: response.status
          }
        );
        return;
      }

      // Success handling
      console.log('Success:', data);
    } catch (err) {
      // Network or unexpected error
      const errorInfo = {
        message: 'Не удалось выполнить запрос. Проверьте соединение.',
        suggestion: 'Проверьте подключение к интернету и повторите попытку.'
      };
      setError(errorInfo);

      // Report to server
      await reportError(err, {
        action: 'api_call_network_error',
        component: 'ExampleErrorHandling'
      });
    } finally {
      setLoading(false);
    }
  };

  // Example: Handle form validation error
  const handleFormSubmit = async (formData) => {
    try {
      const response = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });

      const data = await response.json();

      if (!response.ok) {
        const errorInfo = parseApiError(data);
        
        // Show user-friendly error with recovery suggestion
        setError(errorInfo);

        // Report validation errors for analytics
        if (response.status === 400 || response.status === 422) {
          await reportError(
            new Error(`Validation Error: ${errorInfo.message}`),
            {
              action: 'form_validation',
              component: 'ExampleErrorHandling'
            }
          );
        }
        return;
      }

      setError(null);
      // Handle success
    } catch (err) {
      const errorInfo = {
        message: 'Не удалось отправить форму.',
        suggestion: 'Проверьте соединение и повторите попытку.'
      };
      setError(errorInfo);
      
      await reportError(err, {
        action: 'form_submit_error',
        component: 'ExampleErrorHandling'
      });
    }
  };

  return (
    <div className="example-error-handling">
      {/* Error display with recovery suggestion */}
      {error && (
        <div className="error-notification" role="alert">
          <div className="error-message">
            <strong>Ошибка:</strong> {error.message}
          </div>
          {error.suggestion && (
            <div className="error-suggestion">
              <strong>Рекомендация:</strong> {error.suggestion}
            </div>
          )}
          <button 
            onClick={() => setError(null)}
            className="error-dismiss"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* Example action buttons */}
      <button 
        onClick={handleApiCall}
        disabled={loading}
      >
        {loading ? 'Загрузка...' : 'Выполнить API запрос'}
      </button>
    </div>
  );
}

/**
 * Reusable error notification component
 */
export function ErrorNotification({ error, onDismiss }) {
  if (!error) return null;

  return (
    <div className="error-notification" role="alert" aria-live="assertive">
      <div className="error-content">
        <div className="error-icon" aria-hidden="true">⚠️</div>
        <div className="error-text">
          <div className="error-message">{error.message}</div>
          {error.suggestion && (
            <div className="error-suggestion">{error.suggestion}</div>
          )}
        </div>
      </div>
      {onDismiss && (
        <button 
          onClick={onDismiss}
          className="error-dismiss"
          aria-label="Закрыть уведомление об ошибке"
        >
          ✕
        </button>
      )}
    </div>
  );
}

/**
 * Higher-order component for error boundary with reporting
 */
export class ErrorBoundaryWithReporting extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  async componentDidCatch(error, errorInfo) {
    console.error('Error caught by boundary:', error, errorInfo);

    // Report error to server
    if (window.errorReporter?.reportError) {
      await window.errorReporter.reportError(error, {
        action: 'react_error_boundary',
        component: this.props.componentName || 'unknown',
        errorInfo: errorInfo.componentStack
      });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary-fallback" role="alert">
          <h2>Произошла непредвиденная ошибка</h2>
          <p>Попробуйте обновить страницу или вернуться на главную.</p>
          <button onClick={() => window.location.reload()}>
            Обновить страницу
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

/**
 * Usage example:
 * 
 * <ErrorBoundaryWithReporting componentName="UserProfile">
 *   <UserProfileComponent />
 * </ErrorBoundaryWithReporting>
 */
