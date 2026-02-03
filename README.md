# Rate Limiter as a Service

A production-grade, distributed rate limiting service built with Node.js, Express, and Redis. Designed to be called by other APIs to enforce rate limits on users, IPs, or API keys.

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Rate Limiting Algorithms](#rate-limiting-algorithms)
- [Quick Start](#quick-start)
- [API Endpoints](#api-endpoints)
- [Configuration](#configuration)
- [Redis Key Design](#redis-key-design)
- [Scaling & Overload Handling](#scaling--overload-handling)
- [Failure Scenarios](#failure-scenarios)
- [Development](#development)

## Architecture Overview

The Rate Limiter Service is a standalone backend that other APIs integrate with to check and enforce rate limits. It's designed as:

- **Stateless API Layer**: Horizontal scaling with load balancing
- **Centralized State**: All rate limit data stored in Redis
- **Atomic Operations**: Lua scripts prevent race conditions
- **Fail-Open Design**: Service degradation gracefully allows traffic on Redis failure

### System Diagram

```
Client API 1 ─┐
Client API 2 ─┼─→ Load Balancer ─→ Rate Limiter Service (Node.js instances)
Client API 3 ─┘                              ↓
                                          Redis Cluster
```

### Technology Stack

- **Runtime**: Node.js 18+ (LTS)
- **Framework**: Express.js 4.18+
- **Cache/State**: Redis (ioredis 5.3+)
- **Language**: JavaScript (ES modules)
- **Configuration**: dotenv

## Rate Limiting Algorithms

### 1. Token Bucket

The token bucket algorithm refills tokens at a constant rate. Each request consumes one token.

**How it works:**
1. Tokens are refilled at a rate of `limit / windowInSeconds` per second
2. Bucket has a maximum capacity of `limit` tokens
3. Each request consumes 1 token if available
4. If bucket is empty, request is denied
5. Tokens accumulate up to the limit

**Advantages:**
- Handles bursts well (client can make up to `limit` requests instantly if bucket is full)
- Efficient memory usage (stores only current token count and last refill time)
- Predictable and smooth rate limiting

**Use cases:**
- API rate limiting with burst allowance
- Bandwidth throttling
- General-purpose rate limiting

**Example:**
```
limit: 100 tokens
window: 60 seconds
refill rate: 100/60 ≈ 1.67 tokens/second

Timeline:
t=0s:   100 tokens available, client makes 50 requests → 50 remaining
t=6s:   10 new tokens added (60/10) → 60 remaining
t=60s:  Reset, 100 tokens available again
```

### 2. Sliding Window

The sliding window algorithm counts requests within a rolling time window and rejects when limit is reached.

**How it works:**
1. Track timestamps of individual requests in a sorted set
2. On each request, remove requests older than the window
3. Count remaining requests in the window
4. If count < limit, allow request; otherwise, deny

**Advantages:**
- Precise request counting (accurate to the second)
- No burst allowance (strict enforcement)
- Ideal for strict quota enforcement

**Use cases:**
- Strict API quotas
- Fair-use enforcement
- Preventing abuse

**Example:**
```
limit: 10 requests
window: 60 seconds

Timeline:
t=0s:   Request 1-10 made → 10 remaining (limit reached)
t=5s:   Request 11 attempted → Denied (limit exceeded)
t=60s:  Request 1 expires, request 11 allowed
t=65s:  Request 2 expires, request 12 allowed
```

## Quick Start

### Prerequisites

- Node.js 18+ LTS
- Redis 6.0+ (local or remote)

### Installation

1. Clone and navigate to the backend directory:
```bash
cd backend
npm install
```

2. Create `.env` file:
```bash
cp .env.example .env
```

3. Configure environment variables:
```env
PORT=8080
REDIS_URL=redis://localhost:6379
NODE_ENV=development
```

### Running the Service

**Development (with auto-reload):**
```bash
npm run dev
```

**Production:**
```bash
npm start
```

Service will start on `http://localhost:8080`

### Health Check

```bash
curl http://localhost:8080/v1/health
```

Response:
```json
{
  "status": "healthy",
  "timestamp": "2026-02-03T12:00:00.000Z"
}
```

## API Endpoints

### POST /v1/rate-limit/check

Check if a request is allowed under rate limits.

**Request:**
```json
{
  "apiKey": "client_123",
  "identifier": "user_42",
  "algorithm": "token_bucket",
  "limit": 100,
  "windowInSeconds": 60
}
```

**Parameters:**
- `apiKey` (string, required): API key for the client
- `identifier` (string, required): Unique identifier (user ID, IP, etc.)
- `algorithm` (string, required): `"token_bucket"` or `"sliding_window"`
- `limit` (integer, required): Maximum requests allowed in the window
- `windowInSeconds` (integer, required): Time window in seconds

**Response (Allowed - HTTP 200):**
```json
{
  "allowed": true,
  "remaining": 42,
  "resetAt": "2026-02-03T12:01:00.000Z"
}
```

**Response (Denied - HTTP 429):**
```json
{
  "allowed": false,
  "retryAfter": 12
}
```

**Parameters:**
- `allowed` (boolean): Whether the request is allowed
- `remaining` (integer, only if allowed): Requests remaining in current window
- `resetAt` (string, only if allowed): ISO timestamp when window resets
- `retryAfter` (integer, only if denied): Seconds to wait before retrying

### POST /v1/api-keys

Create a new API key with default rate limit configuration.

**Request:**
```json
{
  "name": "Mobile Client",
  "defaultLimit": 1000,
  "defaultWindowInSeconds": 3600
}
```

**Parameters:**
- `name` (string, required): Descriptive name for the API key
- `defaultLimit` (integer, required): Default request limit
- `defaultWindowInSeconds` (integer, required): Default window in seconds

**Response (HTTP 201):**
```json
{
  "apiKey": "key_1706956800000_a1b2c3d4e",
  "name": "Mobile Client",
  "defaultLimit": 1000,
  "defaultWindowInSeconds": 3600,
  "createdAt": "2026-02-03T12:00:00.000Z"
}
```

**Note:** In production, API keys should be persisted in a database with proper encryption and secret management.

### GET /v1/health

Health check endpoint for monitoring.

**Response (HTTP 200):**
```json
{
  "status": "healthy",
  "timestamp": "2026-02-03T12:00:00.000Z"
}
```

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8080` | HTTP server port |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection URL |
| `NODE_ENV` | `development` | Environment (development/production) |

### Redis Configuration

The service uses ioredis with these defaults:
- **Retry Strategy**: Exponential backoff (up to 2000ms)
- **Max Retries Per Request**: 3
- **Connection Type**: Standard Redis (TCP)

For Redis Cluster or Sentinel, modify `src/services/redis.service.js`.

## Redis Key Design

All rate limit data is stored with namespaced keys to prevent collisions:

### Key Format

```
rate_limit:{apiKey}:{identifier}
```

### Examples

- Token Bucket: `rate_limit:client_123:user_42`
- Sliding Window: `rate_limit:client_123:ip_192.168.1.1`

### Data Storage

**Token Bucket:**
```
Key: rate_limit:client_123:user_42
Value: "42:1706956800"  (tokens:lastRefillTime)
TTL: 60 seconds (window duration)
```

**Sliding Window:**
```
Key: rate_limit:client_123:user_42
Type: Sorted Set
Members: [timestamp1, timestamp2, ...]
Score: Unix timestamp of request
TTL: 60 seconds (window duration)
```

### Memory Considerations

- **Token Bucket**: ~50 bytes per key (overhead + string)
- **Sliding Window**: ~100+ bytes per key (overhead + sorted set members)
- **1M concurrent identifiers** (token bucket): ~50 MB
- **1M concurrent identifiers** (sliding window): ~100+ MB

## Scaling & Overload Handling

### Horizontal Scaling

The service is stateless and scales horizontally:

```
Client APIs ─→ Load Balancer ─→ Rate Limiter Service 1
                                Rate Limiter Service 2
                                Rate Limiter Service 3
                                          ↓
                                    Redis Cluster
```

**Scaling Steps:**
1. Deploy multiple instances behind a load balancer
2. Use Redis Cluster for distributed state
3. Configure load balancer health checks to `/v1/health`

### Performance Characteristics

- **Requests per second per instance**: 1,000+ (depends on Redis latency)
- **Typical latency**: 5-10ms per check (network + Redis)
- **Memory per instance**: ~100 MB (Node.js overhead)

### Overload Handling

When service is under heavy load:

1. **Request Queuing**: Express buffers requests naturally
2. **Fail-Open on Redis Timeout**: Allows traffic if Redis is slow/down
3. **Circuit Breaker Pattern**: Consider implementing upstream
4. **Backpressure**: Scale horizontally or upgrade Redis

### Redis Optimization

For high throughput, optimize Redis:

```
# redis.conf
maxmemory 4gb
maxmemory-policy allkeys-lru
timeout 300
tcp-keepalive 60

# For Cluster
cluster-node-timeout 15000
```

## Failure Scenarios

The service is designed with fail-open behavior for reliability:

### Scenario 1: Redis Connection Failure

**What happens:**
- Service attempts to reconnect with exponential backoff
- All rate limit checks return `allowed: true`
- Requests are allowed through

**Recovery:**
```bash
# Check Redis connection
redis-cli ping

# Restart Redis if needed
systemctl restart redis
```

### Scenario 2: Redis Timeout

**What happens:**
- Requests timeout after 3 retries
- Service logs the error
- Request is allowed (`allowed: true`)

**Mitigation:**
```javascript
// In redis.service.js, adjust timeout:
timeout: 5000, // 5 second timeout
```

### Scenario 3: High Redis Latency

**What happens:**
- Individual checks take longer (5-50ms instead of 5-10ms)
- Service remains operational but slower
- Requests are eventually allowed/denied

**Mitigation:**
- Scale Redis to reduce latency
- Use Redis Cluster for distributed reads
- Implement caching layer (Redis cache of cache)

### Scenario 4: Network Partition

**What happens:**
- Service instances can't reach Redis
- All rate limit checks allowed
- One partition can serve traffic

**Recovery:**
```bash
# Monitor with:
redis-cli CLUSTER INFO

# Wait for auto-recovery or manual intervention
```

### Scenario 5: High Memory Usage

**What happens:**
- Redis evicts old keys (LRU)
- Older rate limit windows are lost
- Requests in old windows start fresh

**Mitigation:**
- Monitor Redis memory: `redis-cli INFO memory`
- Set TTLs appropriately (auto-expires data)
- Use Redis Cluster for more memory

## Development

### Project Structure

```
src/
├── app.js                       # Express app factory
├── server.js                    # Server entry point & lifecycle
├── config/
│   └── index.js                # Configuration & env validation
├── controllers/
│   └── rateLimit.controller.js  # Request handlers & validation
├── services/
│   ├── redis.service.js        # Redis client & operations
│   ├── tokenBucket.service.js   # Token bucket algorithm
│   └── slidingWindow.service.js # Sliding window algorithm
├── middlewares/
│   └── error.middleware.js      # Error handling
├── routes/
│   └── rateLimit.routes.js     # Route definitions
└── utils/
    └── time.util.js             # Time utilities
```

### Code Quality

- **Modular Design**: Each concern isolated in its own file
- **Atomic Operations**: Lua scripts for race condition prevention
- **Error Handling**: Comprehensive try-catch with fail-open
- **Input Validation**: All endpoints validate input
- **Production-Ready**: Proper logging and graceful shutdown

### Adding New Algorithms

To add a new rate limiting algorithm:

1. Create `src/services/newAlgorithm.service.js`
2. Implement `checkNewAlgorithm(key, limit, windowInSeconds)` function
3. Add to algorithm selection in `rateLimit.controller.js`
4. Update validation to accept new algorithm name

Example:
```javascript
// src/services/leakyBucket.service.js
export async function checkLeakyBucket(key, limit, windowInSeconds) {
  // Implementation
}
```

### Monitoring & Logging

Key metrics to monitor:

- **Request Rate**: `/v1/rate-limit/check` RPS
- **Allow/Deny Ratio**: Percentage of allowed vs denied
- **Redis Latency**: 95th and 99th percentile
- **Error Rate**: Failed checks due to Redis errors
- **Memory Usage**: Redis and service memory consumption

## Production Deployment

### Best Practices

1. **Use Redis Cluster** for high availability and sharding
2. **Implement API Key Authentication** for `/v1/api-keys` endpoint
3. **Add Request Logging** for audit trails
4. **Use API Gateway** for authentication and routing
5. **Monitor with Prometheus** or similar
6. **Set up Alerts** for Redis connection failures
7. **Use Environment Variables** for all configuration
8. **Implement Graceful Shutdown** (already done)
9. **Use HTTPS** in front of load balancer
10. **Regular Redis Backups** for persistence

### Docker Deployment

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY src/ ./src/
EXPOSE 8080
CMD ["npm", "start"]
```

## Troubleshooting

### Service won't start
```bash
# Check Node.js version
node --version  # Should be 18+

# Check Redis connection
redis-cli ping

# Check env variables
cat .env
```

### High error rate
```bash
# Check Redis health
redis-cli INFO stats
redis-cli INFO memory

# Check service logs
npm run dev  # Run in foreground to see logs
```

### Slow responses
```bash
# Monitor Redis latency
redis-cli --latency

# Check Redis memory
redis-cli INFO memory

# Scale horizontally or upgrade Redis
```

## License

MIT
