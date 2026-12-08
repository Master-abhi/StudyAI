const fs = require('fs');
const path = require('path');
const { resolveCacheDir } = require('../utils/planUtils');
const { db } = require('../firebase-admin');

const cacheDir = resolveCacheDir(path.join(__dirname, '..', 'data_cache'), 'data_cache');
if (!fs.existsSync(cacheDir)) {
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
  } catch (e) {
    console.warn('[Cache Dir Init Error]:', e.message);
  }
}

const memoryCache = new Map();
const inFlightQueries = new Map();
let quotaCooldownUntil = 0;
const QUOTA_COOLDOWN_MS = 120 * 1000; // 2-minute cooldown after RESOURCE_EXHAUSTED
const MAX_SHARED_DOC_BYTES = 850 * 1024; // Stay safely under Firestore's 1MB doc limit

function isQuotaExceededError(err) {
  if (!err) return false;
  const msg = String(err.message || '');
  return err.code === 8 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota exceeded');
}

function isQuotaCooldownActive() {
  return Date.now() < quotaCooldownUntil;
}

function markQuotaExceeded(err) {
  if (isQuotaExceededError(err)) {
    quotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
    return true;
  }
  return false;
}

function saveCache(key, data) {
  try {
    memoryCache.set(key, { data, timestamp: Date.now() });
    const filePath = path.join(cacheDir, `${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.warn(`[Disk Cache Save Warning (${key})]:`, e.message);
  }
}

function loadCache(key, fallbackValue = null) {
  if (memoryCache.has(key)) {
    return memoryCache.get(key).data;
  }
  try {
    const filePath = path.join(cacheDir, `${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const data = JSON.parse(content);
      memoryCache.set(key, { data, timestamp: Date.now() });
      return data;
    }
  } catch (e) {
    console.warn(`[Disk Cache Read Warning (${key})]:`, e.message);
  }
  return fallbackValue;
}

async function safeFirestoreQuery(key, queryFn, fallbackValue = null, ttlMs = 10 * 60 * 1000) {
  const now = Date.now();

  // 1. Cache-first: Check in-memory cache if still within TTL
  if (memoryCache.has(key)) {
    const entry = memoryCache.get(key);
    if (entry && (now - entry.timestamp < ttlMs)) {
      return entry.data;
    }
  }

  // 2. Check disk cache if still within TTL
  try {
    const filePath = path.join(cacheDir, `${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
    if (fs.existsSync(filePath)) {
      const stats = fs.statSync(filePath);
      if (now - stats.mtimeMs < ttlMs) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const data = JSON.parse(content);
        memoryCache.set(key, { data, timestamp: stats.mtimeMs });
        return data;
      }
    }
  } catch (_) {}

  // 3. If Firestore quota was just exceeded, serve stale cache / fallback without hammering Firestore
  if (isQuotaCooldownActive()) {
    const stale = loadCache(key, fallbackValue);
    return stale !== null ? stale : fallbackValue;
  }

  // 4. Singleflight deduplication: coalesce concurrent cold-start requests for the same key
  if (inFlightQueries.has(key)) {
    return inFlightQueries.get(key);
  }

  const runPromise = (async () => {
    try {
      const result = await queryFn();
      if (result !== undefined && result !== null) {
        saveCache(key, result);
      }
      return result;
    } catch (err) {
      if (markQuotaExceeded(err)) {
        console.warn(`[Firestore Quota Shield] Quota exceeded for "${key}". Serving cached fallback for ${QUOTA_COOLDOWN_MS / 1000}s.`);
      } else {
        console.warn(`[Firestore Safe Query Error (${key})]:`, err.message);
      }
      const cached = loadCache(key, fallbackValue);
      if (cached !== null) {
        return cached;
      }
      return fallbackValue;
    } finally {
      inFlightQueries.delete(key);
    }
  })();

  inFlightQueries.set(key, runPromise);
  return runPromise;
}

/**
 * Serverless-safe 1-read catalog cache:
 * 1) Checks local memory & /tmp disk cache (0 Firestore reads).
 * 2) On cold start, reads ONE compiled document from `app_cache/{docId}` (1 Firestore read instead of N).
 * 3) Only runs `buildFn()` if `app_cache/{docId}` is missing, expired, or explicitly invalidated.
 */
async function safeSharedCatalogQuery(docId, cacheKey, buildFn, fallbackValue = null, options = {}) {
  const localTtlMs = options.localTtlMs ?? 10 * 60 * 1000;
  const sharedTtlMs = options.sharedTtlMs ?? 12 * 60 * 60 * 1000;
  const forceRefresh = Boolean(options.forceRefresh);
  const now = Date.now();

  if (!forceRefresh) {
    if (memoryCache.has(cacheKey)) {
      const entry = memoryCache.get(cacheKey);
      if (entry && (now - entry.timestamp < localTtlMs)) {
        return entry.data;
      }
    }

    try {
      const filePath = path.join(cacheDir, `${cacheKey.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
      if (fs.existsSync(filePath)) {
        const stats = fs.statSync(filePath);
        if (now - stats.mtimeMs < localTtlMs) {
          const content = fs.readFileSync(filePath, 'utf-8');
          const data = JSON.parse(content);
          memoryCache.set(cacheKey, { data, timestamp: stats.mtimeMs });
          return data;
        }
      }
    } catch (_) {}
  }

  if (isQuotaCooldownActive()) {
    const stale = loadCache(cacheKey, fallbackValue);
    return stale !== null ? stale : fallbackValue;
  }

  const flightKey = `shared:${docId}`;
  if (inFlightQueries.has(flightKey)) {
    return inFlightQueries.get(flightKey);
  }

  const runPromise = (async () => {
    try {
      // Check shared 1-doc catalog in Firestore first
      if (!forceRefresh) {
        try {
          const snap = await db.collection('app_cache').doc(docId).get();
          if (snap.exists) {
            const docData = snap.data() || {};
            const updatedAt = Number(docData.updatedAt) || 0;
            if (!docData.stale && docData.payload !== undefined && (Date.now() - updatedAt < sharedTtlMs)) {
              saveCache(cacheKey, docData.payload);
              return docData.payload;
            }
          }
        } catch (sharedReadErr) {
          if (markQuotaExceeded(sharedReadErr)) {
            const stale = loadCache(cacheKey, fallbackValue);
            return stale !== null ? stale : fallbackValue;
          }
          console.warn(`[Shared Catalog Read Warn (${docId})]:`, sharedReadErr.message);
        }
      }

      // Rebuild catalog once and persist to app_cache/{docId}
      const result = await buildFn();
      if (result !== undefined && result !== null) {
        saveCache(cacheKey, result);
        try {
          const serialized = JSON.stringify(result);
          if (Buffer.byteLength(serialized, 'utf8') < MAX_SHARED_DOC_BYTES) {
            const cleanPayload = JSON.parse(serialized);
            await db.collection('app_cache').doc(docId).set({
              payload: cleanPayload,
              updatedAt: Date.now(),
              stale: false
            });
          } else {
            console.warn(`[Shared Catalog (${docId})] Payload exceeds ${MAX_SHARED_DOC_BYTES} bytes; skipping Firestore doc persist.`);
          }
        } catch (persistErr) {
          console.warn(`[Shared Catalog Persist Warn (${docId})]:`, persistErr.message);
        }
      }
      return result;
    } catch (err) {
      if (markQuotaExceeded(err)) {
        console.warn(`[Firestore Quota Shield] Quota exceeded for "${docId}". Serving cached fallback for ${QUOTA_COOLDOWN_MS / 1000}s.`);
      } else {
        console.warn(`[Shared Catalog Build Error (${docId})]:`, err.message);
      }
      const cached = loadCache(cacheKey, fallbackValue);
      return cached !== null ? cached : fallbackValue;
    } finally {
      inFlightQueries.delete(flightKey);
    }
  })();

  inFlightQueries.set(flightKey, runPromise);
  return runPromise;
}

function invalidateCache(keyPattern) {
  try {
    for (const k of memoryCache.keys()) {
      if (!keyPattern || k.includes(keyPattern)) {
        memoryCache.delete(k);
      }
    }
    if (fs.existsSync(cacheDir)) {
      const files = fs.readdirSync(cacheDir);
      files.forEach(file => {
        if (!keyPattern || file.includes(keyPattern)) {
          try {
            fs.unlinkSync(path.join(cacheDir, file));
          } catch (_) {}
        }
      });
    }
  } catch (e) {
    console.warn('[Cache Invalidation Warning]:', e.message);
  }
}

function invalidateSharedCatalog(docId, keyPattern) {
  invalidateCache(keyPattern || docId);
  if (docId) {
    db.collection('app_cache').doc(docId).delete().catch(() => {});
  }
}

module.exports = {
  saveCache,
  loadCache,
  safeFirestoreQuery,
  safeSharedCatalogQuery,
  invalidateCache,
  invalidateSharedCatalog,
  isQuotaExceededError,
  isQuotaCooldownActive,
  markQuotaExceeded
};
