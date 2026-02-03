import { redisService } from './redis.service.js';
import { getCurrentTimestamp, getResetTime } from '../utils/time.util.js';

/**
 * Token Bucket Algorithm
 * - Tokens are replenished at a fixed rate (limit / windowInSeconds)
 * - Each request consumes 1 token
 * - If tokens available, request allowed; otherwise, denied
 * - Atomic Redis operations prevent race conditions
 */

/**
 * Check if request is allowed using token bucket algorithm
 * @param {string} key - Unique identifier (namespace:apiKey:identifier)
 * @param {number} limit - Total tokens allowed per window
 * @param {number} windowInSeconds - Window duration in seconds
 * @returns {Promise<{allowed: boolean, remaining: number, resetAt: string, retryAfter?: number}>}
 */
export async function checkTokenBucket(key, limit, windowInSeconds) {
  const now = getCurrentTimestamp();

  // Lua script ensures atomicity: update bucket and check in one operation
  const script = `
    local key = KEYS[1]
    local now = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local window = tonumber(ARGV[3])
    
    -- Get current bucket state: {tokens, lastRefill}
    local bucket = redis.call('GET', key)
    
    if not bucket then
      -- First request, initialize bucket with full tokens
      local state = tostring(limit - 1) .. ':' .. tostring(now)
      redis.call('SETEX', key, window, state)
      return {1, limit - 1, now}
    end
    
    -- Parse bucket state
    local parts = {}
    for part in string.gmatch(bucket, "[^:]+") do
      table.insert(parts, part)
    end
    
    local tokens = tonumber(parts[1])
    local lastRefill = tonumber(parts[2])
    
    -- Calculate tokens to add based on elapsed time
    local secondsElapsed = now - lastRefill
    local tokensToAdd = math.floor(secondsElapsed * limit / window)
    
    -- Refill tokens up to limit
    tokens = math.min(tokens + tokensToAdd, limit)
    lastRefill = now
    
    -- Check if request allowed
    if tokens > 0 then
      -- Allow request, consume 1 token
      tokens = tokens - 1
      local state = tostring(tokens) .. ':' .. tostring(lastRefill)
      redis.call('SETEX', key, window, state)
      return {1, tokens, lastRefill}
    else
      -- Deny request
      return {0, 0, lastRefill}
    end
  `;

  try {
    const result = await redisService.eval(
      script,
      1,
      key,
      now.toString(),
      limit.toString(),
      windowInSeconds.toString()
    );

    if (!result) {
      // Redis failed, fail open
      return {
        allowed: true,
        remaining: limit - 1,
        resetAt: getResetTime(windowInSeconds),
      };
    }

    const [allowed, remaining, refillTime] = result;

    if (allowed) {
      return {
        allowed: true,
        remaining: Math.max(0, remaining),
        resetAt: getResetTime(windowInSeconds),
      };
    } else {
      // Calculate retry time based on refill rate
      const retryAfter = Math.ceil(windowInSeconds / limit);
      return {
        allowed: false,
        retryAfter,
      };
    }
  } catch (error) {
    console.error('[TokenBucket] Error checking rate limit:', error.message);
    // Fail open on error
    return {
      allowed: true,
      remaining: limit - 1,
      resetAt: getResetTime(windowInSeconds),
    };
  }
}

export default { checkTokenBucket };
