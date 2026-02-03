import express from 'express';
import { errorMiddleware } from './middlewares/error.middleware.js';
import rateLimitRoutes from './routes/rateLimit.routes.js';

export function createApp() {
  const app = express();

  // Middleware
  app.use(express.json());

  // Routes
  app.use('/v1/rate-limit', rateLimitRoutes);

  // Health check endpoint
  app.get('/v1/health', (req, res) => {
    res.status(200).json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  // 404 handler
  app.use((req, res) => {
    res.status(404).json({
      error: 'Not Found',
      message: `Route ${req.method} ${req.path} does not exist`,
    });
  });

  // Error handling middleware (must be last)
  app.use(errorMiddleware);

  return app;
}

export default createApp;
