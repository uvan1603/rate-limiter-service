import { checkTokenBucket } from '../services/tokenBucket.service.js';
import { checkSlidingWindow } from '../services/slidingWindow.service.js';
import { ValidationError } from '../middlewares/error.middleware.js';

/**
 * Validate rate limit check request
 */
function validateCheckRequest(body) {
  const { apiKey, identifier, algorithm, limit, windowInSeconds } = body;

  const errors = {};

  if (!apiKey || typeof apiKey !== 'string') {
    errors.apiKey = 'apiKey is required and must be a string';
  }

  if (!identifier || typeof identifier !== 'string') {
    errors.identifier = 'identifier is required and must be a string';
  }

  if (!algorithm || !['token_bucket', 'sliding_window'].includes(algorithm)) {
    errors.algorithm =
      'algorithm is required and must be "token_bucket" or "sliding_window"';
  }

  if (!Number.isInteger(limit) || limit <= 0) {
    errors.limit = 'limit is required and must be a positive integer';
  }

  if (!Number.isInteger(windowInSeconds) || windowInSeconds <= 0) {
    errors.windowInSeconds =
      'windowInSeconds is required and must be a positive integer';
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError('Invalid request parameters', errors);
  }
}

/**
 * POST /v1/rate-limit/check
 * Check if a request is allowed under rate limit
 */
export async function checkRateLimit(req, res, next) {
  try {
    const { apiKey, identifier, algorithm, limit, windowInSeconds } =
      req.body;

    // Validate request
    validateCheckRequest(req.body);

    // Create Redis key: rate_limit:apiKey:identifier
    const key = `rate_limit:${apiKey}:${identifier}`;

    // Choose algorithm
    let result;
    if (algorithm === 'token_bucket') {
      result = await checkTokenBucket(key, limit, windowInSeconds);
    } else if (algorithm === 'sliding_window') {
      result = await checkSlidingWindow(key, limit, windowInSeconds);
    }

    // Return response
    if (result.allowed) {
      return res.status(200).json({
        allowed: true,
        remaining: result.remaining,
        resetAt: result.resetAt,
      });
    } else {
      return res.status(429).json({
        allowed: false,
        retryAfter: result.retryAfter,
      });
    }
  } catch (error) {
    next(error);
  }
}

/**
 * POST /v1/api-keys
 * Create or update an API key with default rate limit configuration
 * (Note: This is a simplified version. In production, you would persist this in a database)
 */
export async function createApiKey(req, res, next) {
  try {
    const { name, defaultLimit, defaultWindowInSeconds } = req.body;

    // Validate request
    if (!name || typeof name !== 'string') {
      throw new ValidationError('name is required and must be a string');
    }

    if (!Number.isInteger(defaultLimit) || defaultLimit <= 0) {
      throw new ValidationError(
        'defaultLimit is required and must be a positive integer'
      );
    }

    if (!Number.isInteger(defaultWindowInSeconds) || defaultWindowInSeconds <= 0) {
      throw new ValidationError(
        'defaultWindowInSeconds is required and must be a positive integer'
      );
    }

    // Generate API key (simple implementation)
    const apiKey = `key_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // In a production system, you would save this to a database
    // For now, we just return the configuration
    return res.status(201).json({
      apiKey,
      name,
      defaultLimit,
      defaultWindowInSeconds,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
}

export default {
  checkRateLimit,
  createApiKey,
};
