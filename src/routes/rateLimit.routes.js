import express from 'express';
import { checkRateLimit, createApiKey } from '../controllers/rateLimit.controller.js';

const router = express.Router();

/**
 * POST /v1/rate-limit/check
 * Check if a request is allowed under rate limits
 */
router.post('/check', checkRateLimit);

/**
 * POST /v1/api-keys
 * Create a new API key with default rate limit configuration
 */
router.post('/api-keys', createApiKey);

export default router;
