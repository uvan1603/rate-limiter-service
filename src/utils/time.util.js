/**
 * Get current Unix timestamp in seconds
 * @returns {number} Current Unix timestamp in seconds
 */
export function getCurrentTimestamp() {
  return Math.floor(Date.now() / 1000);
}

/**
 * Get current ISO timestamp string
 * @returns {string} Current ISO timestamp (e.g., "2026-02-03T12:00:00Z")
 */
export function getCurrentISOTimestamp() {
  return new Date().toISOString();
}

/**
 * Calculate reset time for a given window
 * @param {number} windowInSeconds - Window duration in seconds
 * @returns {string} ISO timestamp when the window resets
 */
export function getResetTime(windowInSeconds) {
  const resetAtMs = Date.now() + windowInSeconds * 1000;
  return new Date(resetAtMs).toISOString();
}

/**
 * Calculate seconds until reset
 * @param {number} windowInSeconds - Window duration in seconds
 * @returns {number} Seconds until reset
 */
export function getSecondsUntilReset(windowInSeconds) {
  return windowInSeconds;
}
