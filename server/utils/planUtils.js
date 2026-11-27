const os = require('os');
const path = require('path');

/**
 * Parses a Firestore Timestamp, serialized timestamp object, Date, or ISO string to epoch ms.
 */
function parseExpiryMs(planExpiresAt) {
  if (!planExpiresAt) return null;
  if (typeof planExpiresAt.toDate === 'function') {
    const d = planExpiresAt.toDate();
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  if (typeof planExpiresAt._seconds === 'number') {
    return planExpiresAt._seconds * 1000;
  }
  if (typeof planExpiresAt.seconds === 'number') {
    return planExpiresAt.seconds * 1000;
  }
  const parsed = new Date(planExpiresAt).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Returns true only if the user has a paid plan that has not expired.
 */
function isUserPlanActive(userData) {
  if (!userData || (userData.isPaid !== true && userData.plan !== 'paid')) {
    return false;
  }
  const expiryMs = parseExpiryMs(userData.planExpiresAt);
  if (expiryMs !== null && expiryMs <= Date.now()) {
    return false;
  }
  return true;
}

/**
 * Sanitizes an untrusted string so it is safe to use as a single Firestore document ID.
 */
function sanitizeDocId(value, fallback = 'unknown') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/[\/#?[\]]/g, '_').replace(/\s+/g, '_').slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

/**
 * Uses OS temp directory in read-only serverless runtimes (e.g., Vercel) and local directory otherwise.
 */
function resolveCacheDir(localDir, ...subDirs) {
  const isServerless = Boolean(
    process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.NOW_REGION
  );
  if (isServerless) {
    return path.join(os.tmpdir(), 'cgguru-cache', ...subDirs);
  }
  return localDir;
}

module.exports = {
  parseExpiryMs,
  isUserPlanActive,
  sanitizeDocId,
  resolveCacheDir
};
