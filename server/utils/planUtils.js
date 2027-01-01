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

const FREE_PASS_MONTHS = 3;
const PRO_PLAN_PRICE = 199;

/**
 * Returns true if the user has an active paid Pro plan (not expired).
 */
function isPaidPlanActive(userData) {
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
 * Returns the full access state for a user under the 3-month Free Pass + ₹199 Pro Plan model.
 */
function getUserAccessState(userData) {
  const safe = userData || {};

  // 1. Active Paid Pro Plan
  if (isPaidPlanActive(safe)) {
    const expiryMs = parseExpiryMs(safe.planExpiresAt);
    return {
      hasAccess: true,
      plan: 'paid',
      isPaid: true,
      isFreePass: false,
      freePassExpired: false,
      expiresAt: expiryMs !== null ? new Date(expiryMs).toISOString() : null
    };
  }

  // 2. Paid plan existed but has expired
  const hadPaidPlan = safe.isPaid === true || safe.plan === 'paid';
  if (hadPaidPlan) {
    const expiryMs = parseExpiryMs(safe.planExpiresAt);
    return {
      hasAccess: false,
      plan: 'free',
      isPaid: false,
      isFreePass: false,
      freePassExpired: true,
      expiresAt: expiryMs !== null ? new Date(expiryMs).toISOString() : null
    };
  }

  // 3. Active or expired 3-Month Free Pass
  const freePassExpiryMs = parseExpiryMs(safe.freePassExpiresAt || (safe.plan === 'free_pass' ? safe.planExpiresAt : null));
  if (safe.freePassGranted === true || safe.plan === 'free_pass') {
    if (freePassExpiryMs !== null && freePassExpiryMs > Date.now()) {
      return {
        hasAccess: true,
        plan: 'free_pass',
        isPaid: false,
        isFreePass: true,
        freePassExpired: false,
        expiresAt: new Date(freePassExpiryMs).toISOString()
      };
    }
    return {
      hasAccess: false,
      plan: 'free',
      isPaid: false,
      isFreePass: false,
      freePassExpired: true,
      expiresAt: freePassExpiryMs !== null ? new Date(freePassExpiryMs).toISOString() : null
    };
  }

  // 4. Explicitly marked expired without freePassGranted
  if (safe.plan === 'free' && safe.freePassExpiresAt) {
    return {
      hasAccess: false,
      plan: 'free',
      isPaid: false,
      isFreePass: false,
      freePassExpired: true,
      expiresAt: null
    };
  }

  // 5. New user eligible for 3-Month Free Pass
  return {
    hasAccess: true,
    plan: 'free_pass',
    isPaid: false,
    isFreePass: true,
    freePassExpired: false,
    needsFreePassGrant: true,
    expiresAt: null
  };
}

/**
 * Returns true if the user has unlimited access (active paid Pro Plan OR active 3-month Free Pass).
 */
function isUserPlanActive(userData) {
  return getUserAccessState(userData).hasAccess;
}

/**
 * Computes a Date 3 calendar months from the provided base date (default: now).
 */
function computeFreePassExpiry(fromDate = new Date()) {
  const expiry = new Date(fromDate.getTime());
  expiry.setMonth(expiry.getMonth() + FREE_PASS_MONTHS);
  return expiry;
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
  FREE_PASS_MONTHS,
  PRO_PLAN_PRICE,
  parseExpiryMs,
  isPaidPlanActive,
  getUserAccessState,
  isUserPlanActive,
  computeFreePassExpiry,
  sanitizeDocId,
  resolveCacheDir
};
