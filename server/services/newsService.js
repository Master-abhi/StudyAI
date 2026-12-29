const { db } = require('../firebase-admin');
const fs = require('fs');
const path = require('path');
const { resolveCacheDir } = require('../utils/planUtils');
const { sanitizeNewsArticle, sanitizeNewsIntelligence } = require('../utils/newsMcqSanitizer');

const NEWS_DOC = db.collection('news').doc('cache');
const LOCAL_CACHE_PATH = path.join(resolveCacheDir(path.join(__dirname, '../cache'), 'news'), 'news-cache.json');

// In-Memory cache to shield Firestore from 50k daily read limit exhaustion
let inMemoryNewsCache = null;
let lastNewsFetchTime = 0;
const NEWS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache in memory so updates propagate fast across instances

// Immediately load disk cache on module startup so cold starts are never empty
try {
  if (fs.existsSync(LOCAL_CACHE_PATH)) {
    const raw = fs.readFileSync(LOCAL_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.articles) && parsed.articles.length > 0) {
      parsed.articles = parsed.articles.map(sanitizeNewsArticle);
      inMemoryNewsCache = parsed;
      // Keep lastNewsFetchTime = 0 so the first request still refreshes from Firestore
      lastNewsFetchTime = 0;
      console.log(`[NewsService] Preloaded ${parsed.articles.length} news articles from local disk cache ✅`);
    }
  }
} catch (loadErr) {
  console.warn('[NewsService] Initial disk cache load error:', loadErr.message);
}

function setInMemoryNewsCache(data) {
  if (data && typeof data === 'object') {
    const cleanData = Array.isArray(data.articles)
      ? { ...data, articles: data.articles.map(sanitizeNewsArticle) }
      : data;
    inMemoryNewsCache = cleanData;
    lastNewsFetchTime = Date.now();
    try {
      const cacheDir = path.dirname(LOCAL_CACHE_PATH);
      if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(LOCAL_CACHE_PATH, JSON.stringify(cleanData, null, 2), 'utf-8');
    } catch (_) {}
  }
}

function getMemoryNewsCache() {
  return inMemoryNewsCache;
}

function getFallbackNews() {
  // If local disk cache is available, return its articles as fallback
  try {
    if (fs.existsSync(LOCAL_CACHE_PATH)) {
      const raw = fs.readFileSync(LOCAL_CACHE_PATH, 'utf-8');
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.articles) && data.articles.length > 0) {
        return data.articles;
      }
    }
  } catch (_) {}

  return [
    {
      title: "Chhattisgarh Government Launches Month-Long Seva Sankalp Abhiyan Across All Districts",
      title_hi: "छत्तीसगढ़ सरकार ने सभी जिलों में महीने भर चलने वाले 'सेवा संकल्प अभियान' का किया शुभारंभ",
      description: "State-wide public grievance redressal and welfare saturation mission initiated across all 33 districts.",
      category: "governance",
      source: "DPR Chhattisgarh",
      url: "https://dprcg.gov.in",
      date: new Date().toISOString().split('T')[0],
      icon: "🏛️",
      lang: "hi"
    }
  ];
}

/**
 * Reads cached news from memory/Firestore.
 * Prioritizes in-memory cache to prevent burning Firestore read quota.
 */
async function getCachedNews(forceRefresh = false) {
  const now = Date.now();

  // 1. Return in-memory cache if valid (avoids Firestore read completely)
  if (!forceRefresh && inMemoryNewsCache && (now - lastNewsFetchTime < NEWS_CACHE_TTL_MS)) {
    return inMemoryNewsCache;
  }

  // 2. Fetch from Firestore with timeout
  try {
    const firestorePromise = NEWS_DOC.get();
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Firestore read timeout')), 8000)
    );

    const doc = await Promise.race([firestorePromise, timeoutPromise]);
    if (doc && doc.exists && doc.data()?.articles?.length > 0) {
      const data = doc.data();
      // Ensure only news articles (no jobs) in news cache
      if (Array.isArray(data.articles)) {
        data.articles = data.articles.filter(a => {
          const c = (a.category || '').toLowerCase();
          return c !== 'jobs' && c !== 'job' && c !== 'job_alert' && c !== 'recruitment';
        });
      }
      setInMemoryNewsCache(data);
      return data;
    }
  } catch (err) {
    const isQuota = err.message && (err.message.includes('RESOURCE_EXHAUSTED') || err.message.includes('Quota exceeded') || err.code === 8);
    if (isQuota) {
      console.warn('[News Quota Shield] Firestore quota exceeded. Using in-memory/disk cache.');
    } else {
      console.error('[NewsService] Error reading Firestore cache:', err.message);
    }
  }

  // 3. Fallback to existing in-memory cache even if older than TTL
  if (inMemoryNewsCache && Array.isArray(inMemoryNewsCache.articles) && inMemoryNewsCache.articles.length > 0) {
    return inMemoryNewsCache;
  }

  // 4. Fallback to local disk cache if Firestore quota is exceeded
  try {
    if (fs.existsSync(LOCAL_CACHE_PATH)) {
      const raw = fs.readFileSync(LOCAL_CACHE_PATH, 'utf-8');
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.articles) && data.articles.length > 0) {
        setInMemoryNewsCache(data);
        return data;
      }
    }
  } catch (fsErr) {
    console.error('[NewsService] Error reading local disk cache fallback:', fsErr.message);
  }

  return { lastUpdated: null, articles: getFallbackNews() };
}

/**
 * Recompiles news cache in Firestore and memory
 */
async function updateNewsCacheInFirestore() {
  try {
    const timestamp = new Date().toISOString();
    let allStored = [];
    let dbReadFailed = false;
    try {
      const snap = await db.collection('news_articles').orderBy('createdAt', 'desc').limit(500).get();
      allStored = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (readErr) {
      dbReadFailed = true;
      console.warn('[Update News Cache Firestore read fail]:', readErr.message);
    }

    // Only fall back to existing in-memory cache if Firestore read failed (avoids resurrecting deleted articles)
    if (dbReadFailed && inMemoryNewsCache && Array.isArray(inMemoryNewsCache.articles)) {
      const existingMap = new Map();
      allStored.forEach(a => existingMap.set(a.id || a.url || a.title, a));
      inMemoryNewsCache.articles.forEach(a => {
        const key = a.id || a.url || a.title;
        if (!existingMap.has(key)) {
          allStored.push(a);
          existingMap.set(key, a);
        }
      });
    }

    // Filter out any accidentally mixed job articles
    allStored = allStored.filter(a => {
      const c = (a.category || '').toLowerCase();
      return c !== 'jobs' && c !== 'job' && c !== 'job_alert' && c !== 'recruitment';
    });

    allStored.sort((a, b) => {
      const dateA = String(a.pubDate || a.date || '');
      const dateB = String(b.pubDate || b.date || '');
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const createA = a.createdAt ? (a.createdAt.toDate ? a.createdAt.toDate().getTime() : new Date(a.createdAt).getTime()) : 0;
      const createB = b.createdAt ? (b.createdAt.toDate ? b.createdAt.toDate().getTime() : new Date(b.createdAt).getTime()) : 0;
      return createB - createA;
    });

    // Clean up redundant fields so each article stays compact and hundreds fit cleanly
    const cleanedArticles = allStored.map(art => ({
      id: art.id,
      title: art.title,
      title_hi: art.title_hi || art.title,
      description: art.description || art.summary || '',
      description_hi: art.description_hi || art.summary_hi || '',
      summary: art.summary || art.description || '',
      summary_hi: art.summary_hi || art.description_hi || '',
      history: art.history || art.historicalContext || '',
      history_hi: art.history_hi || art.historicalContext_hi || '',
      source: art.source || 'News',
      category: art.category || 'general',
      state: art.state || 'CG',
      pubDate: art.pubDate || art.date || timestamp.split('T')[0],
      date: art.date || art.pubDate || timestamp.split('T')[0],
      url: art.url || '',
      image: art.image || art.imageUrl || art.thumbnail || '',
      examRelevance: art.examRelevance || true,
      icon: art.icon || '📰',
      lang: art.lang || 'hi',
      intelligence: art.intelligence ? sanitizeNewsIntelligence(art.intelligence) : null,
      createdAt: art.createdAt || null
    }));

    // In-memory and local disk cache holds ALL articles without any 50-article cap
    const fullCacheData = {
      lastUpdated: timestamp,
      totalArticles: cleanedArticles.length,
      articles: cleanedArticles
    };
    setInMemoryNewsCache(fullCacheData);

    // Prepare Firestore cache doc ensuring UTF-8 byte size stays well under Firestore's 1 MiB limit
    // (Hindi Devanagari chars are 3 bytes each in UTF-8, so check Buffer.byteLength rather than .length)
    // Deduplicate identical summary/description fields in Firestore cache to fit 200+ bilingual articles cleanly
    let firestoreArticles = cleanedArticles.map((art, idx) => {
      const compact = {
        id: art.id,
        title: art.title,
        title_hi: art.title_hi,
        description: art.description,
        description_hi: art.description_hi,
        history: art.history,
        history_hi: art.history_hi,
        source: art.source,
        category: art.category,
        state: art.state,
        pubDate: art.pubDate,
        date: art.date,
        url: art.url,
        ...(art.image ? { image: art.image } : {}),
        examRelevance: art.examRelevance,
        icon: art.icon,
        lang: art.lang
      };
      if (art.summary && art.summary !== art.description) compact.summary = art.summary;
      if (art.summary_hi && art.summary_hi !== art.description_hi) compact.summary_hi = art.summary_hi;
      if (idx < 25 && art.intelligence) compact.intelligence = art.intelligence;
      return compact;
    });

    const getPayloadBytes = (arts) =>
      Buffer.byteLength(JSON.stringify({ lastUpdated: timestamp, totalArticles: arts.length, articles: arts }), 'utf8');

    if (getPayloadBytes(firestoreArticles) > 850000) {
      firestoreArticles = firestoreArticles.map(({ intelligence, ...rest }) => rest);
    }

    while (getPayloadBytes(firestoreArticles) > 850000 && firestoreArticles.length > 5) {
      firestoreArticles = firestoreArticles.slice(0, Math.max(5, firestoreArticles.length - 10));
    }

    const firestoreCacheData = {
      lastUpdated: timestamp,
      totalArticles: firestoreArticles.length,
      articles: firestoreArticles
    };

    try {
      await NEWS_DOC.set(firestoreCacheData);
    } catch (writeErr) {
      console.warn('[Update News Cache Firestore write fail]:', writeErr.message);
    }

    return fullCacheData;
  } catch (err) {
    console.error('[Update News Cache Error]:', err.message);
  }
}

module.exports = {
  getCachedNews,
  setInMemoryNewsCache,
  getMemoryNewsCache,
  getFallbackNews,
  updateNewsCacheInFirestore
};
