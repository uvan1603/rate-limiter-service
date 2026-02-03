import { redisService } from './redis.service.js';
import { getCurrentTimestamp, getResetTime } from '../utils/time.util.js';

/**
 * Sliding Window Algorithm
 * - Tracks individual request timestamps in a sorted set
 * - Removes requests older than the window
 * - Counts remaining requests in current window
 * - If count < limit, request allowed
 * - Atomic Redis operations prevent race conditions
 */

/**
 * Check if request is allowed using sliding window algorithm
 * @param {string} key - Unique identifier (namespace:apiKey:identifier)
 * @param {number} limit - Maximum requests allowed per window
 * @param {number} windowInSeconds - Window duration in seconds
 * @returns {Promise<{allowed: boolean, remaining: number, resetAt: string, retryAfter?: number}>}
 */
export async function checkSlidingWindow(key, limit, windowInSeconds) {
  const now = getCurrentTimestamp();
  const windowStart = now - windowInSeconds;

  // Lua script for atomic operation: cleanup old requests and check count
  const script = `
    local key = KEYS[1]
    local now = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local window = tonumber(ARGV[3])
    local windowStart = tonumber(ARGV[4])
    
    -- Remove requests older than window
    redis.call('ZREMRANGEBYSCORE', key, 0, windowStart)
    
    -- Count requests in current window
    local count = redis.call('ZCARD', key)
    
    if count < limit then
      -- Allow request: add current timestamp
      redis.call('ZADD', key, now, now)
      redis.call('EXPIRE', key, window)
      return {1, limit - count - 1, now}
    else
      -- Deny request
      return {0, 0, now}
    end
  `;

  try {
    const result = await redisService.eval(
      script,
      1,
      key,
      now.toString(),
      limit.toString(),
      windowInSeconds.toString(),
      windowStart.toString()
    );

    if (!result) {
      // Redis failed, fail open
      return {
        allowed: true,
        remaining: limit - 1,
        resetAt: getResetTime(windowInSeconds),
      };
    }

    const [allowed, remaining, lastRequestTime] = result;

    if (allowed) {
      return {
        allowed: true,
        remaining: Math.max(0, remaining),
        resetAt: getResetTime(windowInSeconds),
      };
    } else {
      // Calculate retry time: time until oldest request expires
      const oldestRequestExpiry = lastRequestTime - (now - windowStart - 1);
      const retryAfter = Math.max(1, Math.ceil(oldestRequestExpiry));
      return {
        allowed: false,
        retryAfter,
      };
    }
  } catch (error) {
    console.error('[SlidingWindow] Error checking rate limit:', error.message);
    // Fail open on error
    return {
      allowed: true,
      remaining: limit - 1,
      resetAt: getResetTime(windowInSeconds),
    };
  }
}

export default { checkSlidingWindow };
