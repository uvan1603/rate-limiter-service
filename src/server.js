import createApp from './app.js';
import { config } from './config/index.js';
import { redisService } from './services/redis.service.js';

const app = createApp();
const PORT = config.port;

// Initialize Redis connection before starting server
async function startServer() {
  try {
    // Test Redis connection
    await redisService.ping();
    console.log('Redis connection established');

    const server = app.listen(PORT, () => {
      console.log(
        `Rate Limiter Service running on http://localhost:${PORT}`
      );
      console.log(`Environment: ${config.nodeEnv}`);
    });

    // Graceful shutdown handling
    process.on('SIGTERM', async () => {
      console.log('SIGTERM received, gracefully shutting down...');
      server.close(async () => {
        console.log('HTTP server closed');
        await redisService.disconnect();
        console.log('Redis connection closed');
        process.exit(0);
      });
    });

    process.on('SIGINT', async () => {
      console.log('SIGINT received, gracefully shutting down...');
      server.close(async () => {
        console.log('HTTP server closed');
        await redisService.disconnect();
        console.log('Redis connection closed');
        process.exit(0);
      });
    });
  } catch (error) {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
}

startServer();
