import Redis from 'ioredis';
import { config } from '../config/index.js';

/**
 * Redis Service wrapper for managing Redis connections and operations
 * Implements fail-open pattern for reliability
 */
class RedisService {
  constructor() {
    this.client = null;
    this.isConnected = false;
  }

  /**
   * Initialize Redis connection
   */
  async connect() {
    if (this.client) {
      return this.client;
    }

    try {
      this.client = new Redis(config.redisUrl, {
        retryStrategy: (times) => {
          const delay = Math.min(times * 50, 2000);
          return delay;
        },
        maxRetriesPerRequest: 3,
        lazyConnect: false,
      });

      this.client.on('connect', () => {
        console.log('Redis connected');
        this.isConnected = true;
      });

      this.client.on('error', (error) => {
        console.error('Redis error:', error.message);
        this.isConnected = false;
      });

      this.client.on('close', () => {
        console.log('Redis connection closed');
        this.isConnected = false;
      });

      await this.ping();
      return this.client;
    } catch (error) {
      console.error('Failed to connect to Redis:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  /**
   * Test Redis connection
   */
  async ping() {
    try {
      if (!this.client) {
        await this.connect();
      }
      await this.client.ping();
      this.isConnected = true;
    } catch (error) {
      console.error('Redis ping failed:', error.message);
      this.isConnected = false;
      throw error;
    }
  }

  /**
   * Get a value from Redis
   * Fails open (returns null) on error
   */
  async get(key) {
    try {
      if (!this.client) {
        await this.connect();
      }
      return await this.client.get(key);
    } catch (error) {
      console.error(`Redis GET error for key ${key}:`, error.message);
      // Fail open - return null to allow request
      return null;
    }
  }

  /**
   * Set a value in Redis with TTL
   * Fails open (returns false) on error
   */
  async set(key, value, expirySeconds = null) {
    try {
      if (!this.client) {
        await this.connect();
      }

      if (expirySeconds) {
        await this.client.setex(key, expirySeconds, value);
      } else {
        await this.client.set(key, value);
      }

      return true;
    } catch (error) {
      console.error(`Redis SET error for key ${key}:`, error.message);
      // Fail open - return false, request will be allowed
      return false;
    }
  }

  /**
   * Increment a counter in Redis
   * Fails open (returns current count) on error
   */
  async incr(key) {
    try {
      if (!this.client) {
        await this.connect();
      }
      return await this.client.incr(key);
    } catch (error) {
      console.error(`Redis INCR error for key ${key}:`, error.message);
      // Fail open - return 0 to allow request
      return 0;
    }
  }

  /**
   * Get TTL of a key
   * Fails open (returns 0) on error
   */
  async ttl(key) {
    try {
      if (!this.client) {
        await this.connect();
      }
      return await this.client.ttl(key);
    } catch (error) {
      console.error(`Redis TTL error for key ${key}:`, error.message);
      // Fail open - return 0
      return 0;
    }
  }

  /**
   * Delete a key from Redis
   */
  async del(key) {
    try {
      if (!this.client) {
        await this.connect();
      }
      return await this.client.del(key);
    } catch (error) {
      console.error(`Redis DEL error for key ${key}:`, error.message);
      return 0;
    }
  }

  /**
   * Execute Lua script for atomic operations
   * Fails open (returns null) on error
   */
  async eval(script, numKeys, ...keys) {
    try {
      if (!this.client) {
        await this.connect();
      }
      return await this.client.eval(script, numKeys, ...keys);
    } catch (error) {
      console.error('Redis EVAL error:', error.message);
      // Fail open - return null
      return null;
    }
  }

  /**
   * Check if Redis is connected
   */
  getConnectionStatus() {
    return this.isConnected;
  }

  /**
   * Disconnect from Redis
   */
  async disconnect() {
    try {
      if (this.client) {
        await this.client.quit();
        this.isConnected = false;
      }
    } catch (error) {
      console.error('Error disconnecting from Redis:', error.message);
    }
  }
}

// Export singleton instance
export const redisService = new RedisService();
export default redisService;
