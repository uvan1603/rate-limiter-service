/**
 * Express error handling middleware
 * Catches all errors and returns standardized JSON responses
 */

export function errorMiddleware(err, req, res, next) {
  console.error('[Error]', err.message || err);

  // Default error response
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Internal Server Error';

  // Validation errors
  if (err.name === 'ValidationError' || status === 400) {
    return res.status(400).json({
      error: 'Bad Request',
      message: message,
      ...(err.details && { details: err.details }),
    });
  }

  // Not found errors
  if (status === 404) {
    return res.status(404).json({
      error: 'Not Found',
      message: message,
    });
  }

  // Server errors
  return res.status(status).json({
    error: status >= 500 ? 'Internal Server Error' : 'Request Error',
    message: message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}

/**
 * Create a custom error with status code
 */
export class ApiError extends Error {
  constructor(message, status = 500, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Validation error
 */
export class ValidationError extends ApiError {
  constructor(message, details = null) {
    super(message, 400, details);
    this.name = 'ValidationError';
  }
}
