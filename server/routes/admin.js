const express = require('express');
const router = express.Router();
const multer = require('multer');
const { admin, db, bucket, authAdmin } = require('../firebase-admin');
const { verifyAdmin, verifyStaffOrAdmin } = require('../middleware/verifyFirebaseToken');
const { extractTextFromPDF } = require('../services/syllabusParser');
const { getActiveAI, setActiveAI, getGeminiConfig, updateAIConfig, generateTest, summarizeNews, translateAndSummarizeNews, generateNewsIntelligence } = require('../services/aiManager');
const { fetchExamSyllabusContext } = require('../services/syllabusHelper');
const { safeFirestoreQuery, saveCache, invalidateCache } = require('../services/firestoreCache');
const { getTestsCatalog, invalidateTestsCatalog, invalidateSyllabiCatalog } = require('../services/sharedCatalogs');
const { setInMemoryNewsCache, getCachedNews, updateNewsCacheInFirestore } = require('../services/newsService');
const newsRouter = require('./news');
const { setInMemoryJobsCache, getCachedJobs, updateJobsCacheInFirestore } = require('../services/jobsService');
const { getUserAccessState, isPaidPlanActive } = require('../utils/planUtils');
const { getVisitorStats, getOverviewVisitorSummary } = require('../services/visitorService');
const {
  listAllAuthUsers,
  findOrphanedFirestoreUserDocs,
  invalidateUserStatsAndRankingCaches
} = require('../services/userDirectory');

function invalidateTestsAndPoolCache() {
  invalidateTestsCatalog();
}

// Helper to sanitize data for Firestore (Firestore strictly forbids nested arrays like table rows: [['a','b'],['c','d']])
function sanitizeForFirestore(val) {
  if (val === null || val === undefined) return null;
  if (Array.isArray(val)) {
    return val.map(item => {
      if (Array.isArray(item)) {
        return { __isRow: true, cells: item.map(c => (c === undefined || c === null ? '' : String(c))) };
      }
      return sanitizeForFirestore(item);
    });
  }
  if (typeof val === 'object') {
    const res = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        res[k] = sanitizeForFirestore(v);
      }
    }
    return res;
  }
  return val;
}

const logStaffActivity = async (req, action, details) => {
  try {
    const staffRef = db.collection('staff_logs').doc();
    const actorType = req.user.admin ? 'admin' : 'staff';
    const email = req.user.email || '';
    const staffId = req.user.name || req.user.displayName || email.split('@')[0] || 'Unknown';
    
    await staffRef.set({
      uid: req.user.uid,
      staffId,
      email,
      actorType,
      action,
      details,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('[Log Staff Activity Error]:', err.message);
  }
};

const verifyAdminPassword = async (email, password) => {
  if (!email || !password) return false;
  const apiKey = (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
  if (!apiKey) {
    console.warn('[Verify Admin Password] FIREBASE_API_KEY / VITE_FIREBASE_API_KEY not configured.');
    return false;
  }
  try {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true })
    });
    const data = await response.json();
    return response.ok && Boolean(data.idToken);
  } catch (err) {
    console.error('[Verify Admin Password Error]:', err.message);
    return false;
  }
};

// Use memory storage — PDFs go to Firebase Storage, not local disk
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Only PDFs allowed for materials'), false);
  },
  limits: { fileSize: 10 * 1024 * 1024 }
});

const logoUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files are allowed'), false);
  },
  limits: { fileSize: 3 * 1024 * 1024 } // 3MB limit
});

const MATERIALS_COL = db.collection('materials');

const normalizeQuestion = (q) => {
  const id = q.id || q.qId || '';
  let qType = q.qType || 'standard';
  if (typeof qType === 'string') {
    const upper = qType.toUpperCase();
    if (upper === 'MCQ' || upper === 'STANDARD') {
      qType = 'standard';
    } else if (upper === 'ASSERTION_REASON') {
      qType = 'assertion_reason';
    } else if (upper === 'MATCH_COLUMN') {
      qType = 'match_column';
    } else if (upper === 'ORDERING') {
      qType = 'ordering';
    } else if (upper === 'MULTI_STATEMENT') {
      qType = 'multi_statement';
    } else {
      qType = qType.toLowerCase();
    }
  }

  let columnI = q.columnI || [];
  let columnII = q.columnII || [];
  if (Array.isArray(q.columnA)) {
    columnI = q.columnA.map((col) => (typeof col === 'object' && col !== null ? (col.text || '') : String(col)));
  }
  if (Array.isArray(q.columnB)) {
    columnII = q.columnB.map((col) => (typeof col === 'object' && col !== null ? (col.text || '') : String(col)));
  }

  let statements = q.statements || [];
  let statementLabels = q.statementLabels || [];
  if (Array.isArray(q.itemsToOrder)) {
    statements = q.itemsToOrder.map((item) => (typeof item === 'object' && item !== null ? (item.text || '') : String(item)));
    statementLabels = q.itemsToOrder.map((item) => (typeof item === 'object' && item !== null ? (item.id || '') : ''));
  } else if (Array.isArray(q.statements) && q.statements.length > 0 && typeof q.statements[0] === 'object') {
    statements = q.statements.map((item) => (typeof item === 'object' && item !== null ? (item.text || '') : String(item)));
    statementLabels = q.statements.map((item) => (typeof item === 'object' && item !== null ? (item.id || '') : ''));
  }

  const options = Array.isArray(q.options) ? q.options.map(opt => String(opt)) : [];
  const correctIndex = typeof q.correctIndex === 'number' ? q.correctIndex : parseInt(q.correctIndex, 10) || 0;

  return {
    ...q,
    id,
    qType,
    columnI,
    columnII,
    statements,
    statementLabels,
    options,
    correctIndex
  };
};


// ── Administrative Overview Stats ──

// GET /api/admin/stats - Lightweight administrative overview metrics (cached)
router.get('/stats', verifyStaffOrAdmin('any'), async (req, res) => {
  try {
    const stats = await safeFirestoreQuery('admin_dashboard_stats', async () => {
      let testsCount = 0;
      let materialsCount = 0;
      let usersCount = 0;
      let articlesCount = 0;

      try {
        const testsSnap = await db.collection('tests').count().get();
        testsCount = testsSnap.data().count || 0;
      } catch (_) {}

      try {
        const matSnap = await db.collection('materials').count().get();
        materialsCount = matSnap.data().count || 0;
      } catch (_) {}

      try {
        const authUsers = await listAllAuthUsers();
        usersCount = authUsers.length;
      } catch (_) {
        try {
          const usrSnap = await db.collection('users').select('uid').get();
          usersCount = usrSnap.size;
        } catch (__) {}
      }

      try {
        const newsSnap = await db.collection('news').doc('cache').get();
        if (newsSnap.exists && Array.isArray(newsSnap.data()?.articles)) {
          articlesCount = newsSnap.data().articles.length;
        }
      } catch (_) {}

      return {
        testsCount,
        materialsCount,
        usersCount,
        articlesCount,
        timestamp: Date.now()
      };
    }, { testsCount: 0, materialsCount: 0, usersCount: 0, articlesCount: 0 }, 10 * 60 * 1000); // 10 min cache

    const activeAI = await getActiveAI().catch(() => 'gemini');
    const visitorSummary = await getOverviewVisitorSummary().catch(() => ({
      liveVisitors: 0,
      todayVisitors: 0,
      todayVisits: 0,
      totalVisitors: 0,
      totalVisits: 0
    }));

    res.json({
      ...stats,
      activeAI,
      ...visitorSummary
    });
  } catch (err) {
    console.error('[Admin Stats Error]:', err.message);
    res.json({
      testsCount: 0,
      materialsCount: 0,
      usersCount: 0,
      articlesCount: 0,
      activeAI: 'gemini',
      liveVisitors: 0,
      todayVisitors: 0,
      todayVisits: 0,
      totalVisitors: 0,
      totalVisits: 0
    });
  }
});

// GET /api/admin/visitors - Live and date-wise website/app visitor stats
router.get('/visitors', verifyAdmin, async (req, res) => {
  try {
    const { days, startDate, endDate } = req.query;
    const data = await getVisitorStats({ days, startDate, endDate });
    res.json(data);
  } catch (err) {
    console.error('[Admin Visitors Error]:', err.message);
    res.status(500).json({ error: 'Failed to load visitor analytics.' });
  }
});

// ── AI Config Routes ──

router.get('/config/ai', verifyAdmin, async (req, res) => {
  try {
    const activeAI = await getActiveAI();
    const geminiConfig = await getGeminiConfig();
    const doc = await db.collection('config').doc('app').get();
    let providerTest = 'gemini';
    let providerAnalytics = 'gemini';
    let providerChat = 'gemini';
    let providerNews = 'gemini';
    if (doc.exists) {
      const data = doc.data();
      providerTest = data.providerTest || data.activeAI || 'gemini';
      providerAnalytics = data.providerAnalytics || data.activeAI || 'gemini';
      providerChat = data.providerChat || data.activeAI || 'gemini';
      providerNews = data.providerNews || data.activeAI || 'gemini';
    }
    res.json({
      activeAI,
      providerTest,
      providerAnalytics,
      providerChat,
      providerNews,
      geminiModelTest: geminiConfig.test,
      geminiModelAnalytics: geminiConfig.analytics,
      geminiModelChat: geminiConfig.chat,
      geminiModelNews: geminiConfig.news
    });
  } catch (err) {
    console.error('[Admin Config GET Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve AI configuration' });
  }
});

router.post('/config/ai', verifyAdmin, async (req, res) => {
  try {
    const { 
      model, 
      providerTest, 
      providerAnalytics, 
      providerChat, 
      providerNews, 
      geminiModelTest, 
      geminiModelAnalytics, 
      geminiModelChat, 
      geminiModelNews 
    } = req.body;
    
    const updates = {};
    const validProviders = ['gemini', 'groq', 'claude'];
    
    if (model) {
      if (validProviders.includes(model)) {
        updates.activeAI = model;
      } else {
        return res.status(400).json({ error: 'Invalid active AI model provider' });
      }
    }

    if (providerTest) {
      if (!validProviders.includes(providerTest)) {
        return res.status(400).json({ error: `Invalid Test Provider: ${providerTest}` });
      }
      updates.providerTest = providerTest;
    }

    if (providerAnalytics) {
      if (!validProviders.includes(providerAnalytics)) {
        return res.status(400).json({ error: `Invalid Analytics Provider: ${providerAnalytics}` });
      }
      updates.providerAnalytics = providerAnalytics;
    }

    if (providerChat) {
      if (!validProviders.includes(providerChat)) {
        return res.status(400).json({ error: `Invalid Chat Provider: ${providerChat}` });
      }
      updates.providerChat = providerChat;
    }

    if (providerNews) {
      if (!validProviders.includes(providerNews)) {
        return res.status(400).json({ error: `Invalid News Provider: ${providerNews}` });
      }
      updates.providerNews = providerNews;
    }

    const validModels = [
      'gemini-3.8-flash',
      'gemini-3.5-flash',
      'gemini-3.5-pro',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemma-4-31b-it'
    ];

    if (geminiModelTest) {
      if (!validModels.includes(geminiModelTest)) {
        return res.status(400).json({ error: `Invalid Gemini Test Model: ${geminiModelTest}` });
      }
      updates.geminiModelTest = geminiModelTest;
    }
    if (geminiModelAnalytics) {
      if (!validModels.includes(geminiModelAnalytics)) {
        return res.status(400).json({ error: `Invalid Gemini Analytics Model: ${geminiModelAnalytics}` });
      }
      updates.geminiModelAnalytics = geminiModelAnalytics;
    }
    if (geminiModelChat) {
      if (!validModels.includes(geminiModelChat)) {
        return res.status(400).json({ error: `Invalid Gemini Chat Model: ${geminiModelChat}` });
      }
      updates.geminiModelChat = geminiModelChat;
    }
    if (geminiModelNews) {
      if (!validModels.includes(geminiModelNews)) {
        return res.status(400).json({ error: `Invalid Gemini News Model: ${geminiModelNews}` });
      }
      updates.geminiModelNews = geminiModelNews;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'Nothing to update' });
    }

    const success = await updateAIConfig(updates);
    if (success) {
      return res.json({ success: true, ...updates });
    }
    return res.status(500).json({ error: 'Failed to update configuration' });
  } catch (err) {
    console.error('[Admin Config POST Error]:', err.message);
    res.status(500).json({ error: 'Internal server error while updating configuration' });
  }
});

// ── Branding / Logo Config Routes ──

// GET /api/admin/config/branding - Retrieve website, app logo and app update configuration (publicly readable)
router.get('/config/branding', async (req, res) => {
  try {
    const defaultBranding = {
      websiteLogo: '',
      appLogo: '',
      appUpdateAvailable: false,
      appUpdateUrl: '',
      appUpdateVersion: ''
    };
    const branding = await safeFirestoreQuery(
      'admin_config_branding',
      async () => {
        const doc = await db.collection('config').doc('branding').get();
        if (doc.exists) {
          return { ...defaultBranding, ...(doc.data() || {}) };
        }
        return defaultBranding;
      },
      defaultBranding,
      30 * 60 * 1000
    );
    res.set('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
    return res.json({ success: true, ...defaultBranding, ...(branding || {}) });
  } catch (err) {
    console.error('[Admin Config Branding GET Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve branding configuration' });
  }
});

// POST /api/admin/config/branding - Save branding & app update configuration (admin only)
router.post('/config/branding', verifyAdmin, async (req, res) => {
  try {
    const { websiteLogo, appLogo, appUpdateAvailable, appUpdateUrl, appUpdateVersion } = req.body;
    const payload = {
      websiteLogo: websiteLogo || '',
      appLogo: appLogo || '',
      appUpdateAvailable: !!appUpdateAvailable,
      appUpdateUrl: appUpdateUrl || '',
      appUpdateVersion: appUpdateVersion || '',
      updatedAt: new Date().toISOString(),
      updatedBy: req.user.uid
    };
    await db.collection('config').doc('branding').set(payload, { merge: true });
    saveCache('admin_config_branding', payload);

    await logStaffActivity(req, 'update_branding_config', { 
      websiteLogo, 
      appLogo, 
      appUpdateAvailable: !!appUpdateAvailable, 
      appUpdateUrl: appUpdateUrl || '' 
    });
    res.json({ success: true, message: 'Branding and App Update configuration updated successfully.' });
  } catch (err) {
    console.error('[Admin Config Branding POST Error]:', err.message);
    res.status(500).json({ error: 'Failed to update branding configuration' });
  }
});

// POST /api/admin/config/branding/upload - Upload branding logo image to Firebase Storage (admin only)
router.post('/config/branding/upload', verifyAdmin, logoUpload.single('logoFile'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload an image file.' });
    }

    const fileExtension = req.file.originalname.split('.').pop() || 'png';
    const storageFileName = `branding/logo-${Date.now()}.${fileExtension}`;
    const fileRef = bucket.file(storageFileName);

    await fileRef.save(req.file.buffer, {
      metadata: {
        contentType: req.file.mimetype,
        uploadedBy: req.user.uid
      }
    });

    const [url] = await fileRef.getSignedUrl({
      action: 'read',
      expires: '01-01-2099'
    });

    res.json({
      success: true,
      url
    });
  } catch (err) {
    console.error('[Admin Logo Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload logo image.' });
  }
});

// ── Tab Config Routes ──

// GET /api/admin/config/tabs - Retrieve tab visibility settings (publicly readable)
router.get('/config/tabs', async (req, res) => {
  try {
    const defaultVisibility = {
      home: true,
      practice: true,
      chat: true,
      news: true,
      syllabus: true,
      profile: true,
      syllabus_ai_planner: true,
      syllabus_revision: true,
      syllabus_analytics: true,
      syllabus_strategy: true,
      practice_pyq: true
    };
    const visibility = await safeFirestoreQuery(
      'admin_config_tabs',
      async () => {
        const doc = await db.collection('config').doc('tabs').get();
        if (doc.exists) {
          const data = doc.data() || {};
          return { ...defaultVisibility, ...(data.visibility || {}) };
        }
        return defaultVisibility;
      },
      defaultVisibility,
      30 * 60 * 1000
    );
    res.set('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
    return res.json({ success: true, visibility: { ...defaultVisibility, ...(visibility || {}) } });
  } catch (err) {
    console.error('[Admin Config Tabs GET Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve tab configuration' });
  }
});

// POST /api/admin/config/tabs - Update tab visibility settings (admin only)
router.post('/config/tabs', verifyAdmin, async (req, res) => {
  try {
    const { visibility } = req.body;
    if (!visibility || typeof visibility !== 'object') {
      return res.status(400).json({ error: 'Invalid visibility payload' });
    }
    
    const updatedVisibility = {};
    const validTabs = [
      'home', 'practice', 'chat', 'news', 'syllabus', 'profile',
      'syllabus_ai_planner', 'syllabus_revision', 'syllabus_analytics', 'syllabus_strategy',
      'practice_pyq'
    ];
    for (const key of validTabs) {
      if (visibility.hasOwnProperty(key)) {
        updatedVisibility[key] = !!visibility[key];
      } else {
        updatedVisibility[key] = true;
      }
    }

    await db.collection('config').doc('tabs').set({
      visibility: updatedVisibility,
      updatedAt: new Date().toISOString()
    }, { merge: true });
    saveCache('admin_config_tabs', updatedVisibility);

    await logStaffActivity(req, 'update_tabs_config', { visibility: updatedVisibility });

    res.json({ success: true, visibility: updatedVisibility });
  } catch (err) {
    console.error('[Admin Config Tabs POST Error]:', err.message);
    res.status(500).json({ error: 'Internal server error while updating tab configuration' });
  }
});

// ── Exam Config Routes ──

// GET /api/admin/config/exams - Retrieve exam visibility settings (publicly readable)
router.get('/config/exams', async (req, res) => {
  try {
    const visibility = await safeFirestoreQuery(
      'admin_config_exams',
      async () => {
        const doc = await db.collection('config').doc('exams').get();
        if (doc.exists) {
          const data = doc.data() || {};
          return data.visibility || {};
        }
        return {};
      },
      {},
      30 * 60 * 1000
    );
    res.set('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
    return res.json({ success: true, visibility: visibility || {} });
  } catch (err) {
    console.error('[Admin Config Exams GET Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve exam visibility configuration' });
  }
});

// POST /api/admin/config/exams - Update exam visibility settings (admin only)
router.post('/config/exams', verifyAdmin, async (req, res) => {
  try {
    const { visibility } = req.body;
    if (!visibility || typeof visibility !== 'object') {
      return res.status(400).json({ error: 'Invalid visibility payload' });
    }

    await db.collection('config').doc('exams').set({
      visibility,
      updatedAt: new Date().toISOString()
    }, { merge: true });
    saveCache('admin_config_exams', visibility);

    await logStaffActivity(req, 'update_exams_config', { visibility });

    res.json({ success: true, visibility });
  } catch (err) {
    console.error('[Admin Config Exams POST Error]:', err.message);
    res.status(500).json({ error: 'Internal server error while updating exam visibility configuration' });
  }
});

// ── Upload Material Route ──

router.post('/upload-material', verifyStaffOrAdmin('syllabus'), upload.single('materialFile'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'PDF file is required' });
    const { type, title } = req.body;

    // Extract text from in-memory PDF buffer
    const extractedText = await extractTextFromPDF(req.file.buffer);

    // Upload PDF buffer to Firebase Storage
    const storageFileName = `materials/material-${Date.now()}.pdf`;
    const fileRef = bucket.file(storageFileName);
    await fileRef.save(req.file.buffer, {
      metadata: {
        contentType: 'application/pdf',
        originalName: req.file.originalname
      }
    });

    // Save metadata + extracted text to Firestore
    const matId = `mat_${Date.now()}`;
    const newMaterial = {
      id: matId,
      title: title || req.file.originalname,
      type: type || 'study',
      storagePath: storageFileName,
      extractedText,
      createdAt: new Date().toISOString()
    };

    await MATERIALS_COL.doc(matId).set(newMaterial);

    await logStaffActivity(req, 'upload_material', { title: newMaterial.title, type: newMaterial.type, id: matId });

    res.json({
      success: true,
      material: { id: matId, title: newMaterial.title, type: newMaterial.type }
    });
  } catch (err) {
    console.error('[Admin Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload material' });
  }
});

// ── Get Materials List ──

router.get('/materials', verifyStaffOrAdmin('syllabus'), async (req, res) => {
  try {
    const snapshot = await MATERIALS_COL.get();
    const materials = snapshot.docs.map(doc => {
      const d = doc.data();
      return { id: d.id, title: d.title, type: d.type, storagePath: d.storagePath };
    });
    res.json(materials);
  } catch (err) {
    console.error('[Admin Materials Error]:', err.message);
    res.status(500).json({ error: 'Failed to fetch materials' });
  }
});

// ── Admin News Refresh Endpoint (Scraper Disabled) ──

// ── Admin News Refresh Endpoint (Scraper Disabled) ──

router.post('/news/refresh', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    console.log('[Admin News Refresh] Scraper disabled. Refreshing cache from manual news articles...');
    const cacheData = await updateNewsCacheInFirestore();
    if (typeof newsRouter.clearUserRecsCache === 'function') {
      newsRouter.clearUserRecsCache();
    }

    await logStaffActivity(req, 'refresh_news_cache', { totalArticles: cacheData?.articles?.length || 0 });

    res.json({
      success: true,
      message: 'Automated scraper disabled. Cache refreshed from manual news articles.',
      lastUpdated: cacheData?.lastUpdated || new Date().toISOString(),
      totalArticles: cacheData?.articles?.length || 0
    });
  } catch (err) {
    console.error('[Admin News Refresh Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to refresh news cache' });
  }
});

// ── Admin News Upload/Paste Endpoint ──

router.post('/news/upload', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { articles } = req.body;
    if (!articles || !Array.isArray(articles)) {
      return res.status(400).json({ error: 'Articles array is required' });
    }

    const crypto = require('crypto');
    const timestamp = new Date().toISOString();
    let batch = db.batch();
    let batchOpCount = 0;

    const commitBatchIfFull = async () => {
      if (batchOpCount >= 400) {
        await batch.commit();
        batch = db.batch();
        batchOpCount = 0;
      }
    };

    const cleanedArticles = [];
    const jobsToRoute = [];

    for (let index = 0; index < articles.length; index++) {
      const art = articles[index];
      const category = (art.category || 'general').toLowerCase();
      const cleanTitle = art.title || `News Article ${index + 1}`;
      const docId = crypto.createHash('md5').update(art.url || cleanTitle).digest('hex');

      // If item is a job, route to job_alerts collection
      if (category === 'jobs' || category === 'job' || category === 'job_alert' || category === 'recruitment') {
        const cleanJob = {
          title: cleanTitle,
          title_hi: art.title_hi || cleanTitle,
          description: art.description || art.details || '',
          description_hi: art.description_hi || art.details || '',
          category: 'jobs',
          department: art.department || art.dept || art.organization || art.board || '',
          totalPosts: art.totalPosts || art.posts || art.post || art.vacancies || art.total_posts || '',
          qualification: art.qualification || art.eligibility || art.education || '',
          qualification_hi: art.qualification_hi || '',
          lastDate: art.lastDate || art.last_date || art.deadline || art.pubDate || art.date || '',
          salary: art.salary || art.payScale || art.pay_scale || art.stipend || '',
          ageLimit: art.ageLimit || art.age_limit || art.age || '',
          fee: art.applicationFee || art.fee || art.application_fee || '',
          selectionProcess: art.selectionProcess || art.selection || art.selection_process || '',
          details: art.details || art.job_details || art.description || '',
          syllabus: art.syllabus || art.examPattern || art.exam_pattern || '',
          examPattern: art.syllabus || art.examPattern || art.exam_pattern || '',
          postDetails: art.postDetails || art.post_details || '',
          howToApply: art.howToApply || art.how_to_apply || '',
          examDate: art.examDate || art.exam_date || art.importantDates || '',
          source: art.source || 'Official Notification',
          url: art.url || '',
          date: art.lastDate || art.pubDate || timestamp.split('T')[0],
          pubDate: art.lastDate || art.pubDate || timestamp.split('T')[0],
          state: art.state || 'CG',
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        batch.set(db.collection('job_alerts').doc(docId), cleanJob, { merge: true });
        batchOpCount++;
        await commitBatchIfFull();
        jobsToRoute.push(cleanJob);
        continue;
      }

      // News intelligence
      const intelDocId = crypto.createHash('md5').update(cleanTitle).digest('hex');
      let intelObj = art.intelligence || art.aiAnalysis || null;
      if (!intelObj && art.quiz && Array.isArray(art.quiz)) {
        intelObj = {
          title: cleanTitle,
          summary_en: art.summary || art.description || '',
          summary_hi: art.summary_hi || art.description_hi || '',
          mcqs: art.quiz
        };
      }

      if (intelObj) {
        const fullIntel = {
          ...intelObj,
          title: cleanTitle,
          createdAt: timestamp
        };
        batch.set(db.collection('news_intelligence').doc(intelDocId), fullIntel, { merge: true });
        batchOpCount++;
        await commitBatchIfFull();
      }

      const historyEn = art.history || art.historicalContext || art.history_en || '';
      const historyHi = art.history_hi || art.historicalContext_hi || art.history_hi || '';

      const cleanArt = {
        title: cleanTitle,
        title_hi: art.title_hi || cleanTitle,
        description: art.description || art.summary || '',
        description_hi: art.description_hi || art.summary_hi || '',
        summary: art.summary || art.description || '',
        summary_hi: art.summary_hi || art.description_hi || '',
        history: historyEn,
        history_hi: historyHi,
        historicalContext: historyEn,
        historicalContext_hi: historyHi,
        source: art.source || 'Manual Upload',
        category: category,
        state: art.state || 'CG',
        pubDate: art.pubDate || art.date || timestamp.split('T')[0],
        date: art.date || art.pubDate || timestamp.split('T')[0],
        url: art.url || '',
        image: String(art.image || art.imageUrl || art.thumbnail || art.thumbnailUrl || '').trim(),
        examRelevance: art.examRelevance || true,
        icon: art.icon || (category === 'chhattisgarh' ? '🏔️' : '📰'),
        lang: art.lang || 'hi',
        intelligence: intelObj || null,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      };

      const docRef = db.collection('news_articles').doc(docId);
      batch.set(docRef, cleanArt, { merge: true });
      batchOpCount++;
      await commitBatchIfFull();
      cleanedArticles.push(cleanArt);
    }

    try {
      if (batchOpCount > 0) {
        await batch.commit();
      }
      console.log(`[Admin Upload] Committed batch: ${cleanedArticles.length} news to news_articles, ${jobsToRoute.length} jobs to job_alerts ✅`);
    } catch (batchErr) {
      console.warn('[Admin Upload] Batch commit warning (quota?):', batchErr.message);
    }

    if (cleanedArticles.length > 0) {
      await updateNewsCacheInFirestore();
      if (typeof newsRouter.clearUserRecsCache === 'function') {
        newsRouter.clearUserRecsCache();
      }
    }
    if (jobsToRoute.length > 0) {
      await updateJobsCacheInFirestore();
    }

    await logStaffActivity(req, 'upload_news', { totalNews: cleanedArticles.length, totalJobs: jobsToRoute.length });

    res.json({ success: true, totalArticles: cleanedArticles.length + jobsToRoute.length, totalNews: cleanedArticles.length, totalJobs: jobsToRoute.length });
  } catch (err) {
    console.error('[Admin News Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload news articles.' });
  }
});

// ── Admin News Edit Endpoint ──
router.post('/news/edit', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { article } = req.body;
    if (!article || (!article.id && !article.url && !article.title)) {
      return res.status(400).json({ error: 'Article payload with id, url or title is required' });
    }

    const crypto = require('crypto');
    const docId = article.id || crypto.createHash('md5').update(article.url || article.title).digest('hex');
    
    const updatedArt = {
      ...article,
      ...(article.image !== undefined || article.imageUrl !== undefined || article.thumbnail !== undefined || article.thumbnailUrl !== undefined
        ? { image: String(article.image || article.imageUrl || article.thumbnail || article.thumbnailUrl || '').trim() }
        : {}),
      id: docId,
      updatedAt: new Date().toISOString()
    };

    await db.collection('news_articles').doc(docId).set(updatedArt, { merge: true });
    await updateNewsCacheInFirestore();
    if (typeof newsRouter.clearUserRecsCache === 'function') {
      newsRouter.clearUserRecsCache();
    }

    await logStaffActivity(req, 'edit_news', { id: docId, title: article.title });

    res.json({ success: true, message: 'Article updated successfully' });
  } catch (err) {
    console.error('[Admin News Edit Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to edit article' });
  }
});

// ── Admin News Delete Endpoint ──
router.post('/news/delete', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { id, url, title } = req.body;
    if (!id && !url && !title) {
      return res.status(400).json({ error: 'id, url or title is required for deletion' });
    }

    const crypto = require('crypto');
    const docId = id || crypto.createHash('md5').update(url || title).digest('hex');

    await db.collection('news_articles').doc(docId).delete().catch(() => {});
    
    if (title || url) {
      const hashId = crypto.createHash('md5').update(url || title).digest('hex');
      if (hashId !== docId) {
        await db.collection('news_articles').doc(hashId).delete().catch(() => {});
      }
    }

    await updateNewsCacheInFirestore();
    if (typeof newsRouter.clearUserRecsCache === 'function') {
      newsRouter.clearUserRecsCache();
    }
    await logStaffActivity(req, 'delete_news', { id: docId, title });

    res.json({ success: true, message: 'Article deleted successfully' });
  } catch (err) {
    console.error('[Admin News Delete Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to delete article' });
  }
});

// ── Admin News Bulk Delete Endpoint ──
router.post('/news/delete-bulk', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { items } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Array of items to delete is required' });
    }

    const crypto = require('crypto');
    const batch = db.batch();

    for (const item of items) {
      const id = item.id || '';
      const url = item.url || '';
      const title = item.title || '';

      const docId = id || crypto.createHash('md5').update(url || title).digest('hex');
      const hashId = crypto.createHash('md5').update(url || title).digest('hex');

      batch.delete(db.collection('news_articles').doc(docId));
      if (hashId !== docId) {
        batch.delete(db.collection('news_articles').doc(hashId));
      }
    }

    await batch.commit().catch(() => {});
    await updateNewsCacheInFirestore();
    if (typeof newsRouter.clearUserRecsCache === 'function') {
      newsRouter.clearUserRecsCache();
    }
    await logStaffActivity(req, 'delete_news_bulk', { count: items.length });

    res.json({ success: true, count: items.length, message: `Successfully deleted ${items.length} news entries` });
  } catch (err) {
    console.error('[Admin News Bulk Delete Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to delete selected news entries' });
  }
});

// ==========================================
// ── DEDICATED ADMIN JOBS DATABASE ROUTES ──
// ==========================================

// ── Admin Jobs Refresh Cache Endpoint ──
router.post('/jobs/refresh', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const cacheData = await updateJobsCacheInFirestore();
    await logStaffActivity(req, 'refresh_jobs_cache', { totalJobs: cacheData?.articles?.length || 0 });

    res.json({
      success: true,
      message: 'Job alerts cache refreshed successfully.',
      lastUpdated: cacheData?.lastUpdated || new Date().toISOString(),
      totalJobs: cacheData?.articles?.length || 0
    });
  } catch (err) {
    console.error('[Admin Jobs Refresh Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to refresh jobs cache' });
  }
});

// ── Admin Jobs Upload/Paste Endpoint ──
router.post('/jobs/upload', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { jobs, articles } = req.body;
    const items = jobs || articles;
    if (!items || !Array.isArray(items)) {
      return res.status(400).json({ error: 'Jobs array is required' });
    }

    const crypto = require('crypto');
    const timestamp = new Date().toISOString();
    const batch = db.batch();
    const cleanedJobs = [];

    for (let index = 0; index < items.length; index++) {
      const job = items[index];
      const cleanTitle = job.title || `Job Alert ${index + 1}`;
      const docId = crypto.createHash('md5').update(job.url || cleanTitle).digest('hex');

      const cleanJob = {
        title: cleanTitle,
        title_hi: job.title_hi || cleanTitle,
        category: 'jobs',
        department: job.department || job.dept || job.organization || job.board || '',
        totalPosts: job.totalPosts || job.posts || job.post || job.vacancies || job.total_posts || '',
        qualification: job.qualification || job.eligibility || job.education || '',
        qualification_hi: job.qualification_hi || '',
        lastDate: job.lastDate || job.last_date || job.deadline || job.pubDate || job.date || '',
        salary: job.salary || job.payScale || job.pay_scale || job.stipend || '',
        ageLimit: job.ageLimit || job.age_limit || job.age || '',
        fee: job.applicationFee || job.fee || job.application_fee || '',
        selectionProcess: job.selectionProcess || job.selection || job.selection_process || '',
        details: job.details || job.job_details || job.description || '',
        syllabus: job.syllabus || job.examPattern || job.exam_pattern || '',
        examPattern: job.syllabus || job.examPattern || job.exam_pattern || '',
        postDetails: job.postDetails || job.post_details || '',
        howToApply: job.howToApply || job.how_to_apply || '',
        examDate: job.examDate || job.exam_date || job.importantDates || '',
        source: job.source || 'Official Notification',
        url: job.url || '',
        date: job.lastDate || job.pubDate || timestamp.split('T')[0],
        pubDate: job.lastDate || job.pubDate || timestamp.split('T')[0],
        state: job.state || 'CG',
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      };

      batch.set(db.collection('job_alerts').doc(docId), cleanJob, { merge: true });
      cleanedJobs.push(cleanJob);
    }

    try {
      await batch.commit();
      console.log(`[Admin Jobs Upload] Saved ${cleanedJobs.length} jobs to job_alerts collection ✅`);
    } catch (batchErr) {
      console.warn('[Admin Jobs Upload] Batch commit warning (quota?):', batchErr.message);
    }

    await updateJobsCacheInFirestore();
    await logStaffActivity(req, 'upload_jobs', { totalJobs: cleanedJobs.length });

    res.json({ success: true, totalJobs: cleanedJobs.length });
  } catch (err) {
    console.error('[Admin Jobs Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload job alerts.' });
  }
});

// ── Admin Jobs Edit Endpoint ──
router.post('/jobs/edit', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { article, job } = req.body;
    const target = article || job;
    if (!target || (!target.id && !target.url && !target.title)) {
      return res.status(400).json({ error: 'Job payload with id, url or title is required' });
    }

    const crypto = require('crypto');
    const docId = target.id || crypto.createHash('md5').update(target.url || target.title).digest('hex');

    const updatedJob = {
      ...target,
      id: docId,
      category: 'jobs',
      updatedAt: new Date().toISOString()
    };

    await db.collection('job_alerts').doc(docId).set(updatedJob, { merge: true });
    await updateJobsCacheInFirestore();

    await logStaffActivity(req, 'edit_job', { id: docId, title: target.title });

    res.json({ success: true, message: 'Job alert updated successfully' });
  } catch (err) {
    console.error('[Admin Jobs Edit Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to edit job alert' });
  }
});

// ── Admin Jobs Delete Endpoint ──
router.post('/jobs/delete', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { id, url, title } = req.body;
    if (!id && !url && !title) {
      return res.status(400).json({ error: 'id, url or title is required for deletion' });
    }

    const crypto = require('crypto');
    const docId = id || crypto.createHash('md5').update(url || title).digest('hex');

    await db.collection('job_alerts').doc(docId).delete().catch(() => {});

    if (title || url) {
      const hashId = crypto.createHash('md5').update(url || title).digest('hex');
      if (hashId !== docId) {
        await db.collection('job_alerts').doc(hashId).delete().catch(() => {});
      }
    }

    await updateJobsCacheInFirestore();
    await logStaffActivity(req, 'delete_job', { id: docId, title });

    res.json({ success: true, message: 'Job alert deleted successfully' });
  } catch (err) {
    console.error('[Admin Jobs Delete Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to delete job alert' });
  }
});

// ── Admin Jobs Bulk Delete Endpoint ──
router.post('/jobs/delete-bulk', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { items } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Array of items to delete is required' });
    }

    const crypto = require('crypto');
    const batch = db.batch();

    for (const item of items) {
      const id = item.id || '';
      const url = item.url || '';
      const title = item.title || '';

      const docId = id || crypto.createHash('md5').update(url || title).digest('hex');
      const hashId = crypto.createHash('md5').update(url || title).digest('hex');

      batch.delete(db.collection('job_alerts').doc(docId));
      if (hashId !== docId) {
        batch.delete(db.collection('job_alerts').doc(hashId));
      }
    }

    await batch.commit().catch(() => {});
    await updateJobsCacheInFirestore();
    await logStaffActivity(req, 'delete_jobs_bulk', { count: items.length });

    res.json({ success: true, count: items.length, message: `Successfully deleted ${items.length} job alerts` });
  } catch (err) {
    console.error('[Admin Jobs Bulk Delete Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to delete selected job alerts' });
  }
});


// Generate AI test and save to Firestore
router.post('/tests/generate', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { examId, examName, examIds, examNames, subject, mode, language, subjects, durationMinutes } = req.body;

    if (!examId || !examName) {
      return res.status(400).json({ error: 'examId and examName are required' });
    }

    const testMode = mode || 'quiz';
    const questionCount = (testMode === 'mock' || testMode === 'pyq') ? 25 : 5;
    const subjectName = subject || 'all';
    const lang = language || 'english';
    const examSubjects = subjects || [];

    console.log(`[Admin Test Gen] Generating ${testMode} (${questionCount} Qs) for ${examName} - ${subjectName}`);

    const syllabusContext = await fetchExamSyllabusContext(examId, subjectName);
    const result = await generateTest(examId, examName, subjectName, testMode, questionCount, lang, examSubjects, syllabusContext);

    const timestamp = new Date().toISOString();
    const enrichedQuestions = result.questions.map((q, index) => {
      return {
        ...q,
        timestamp,
        subject: q.subject || subjectName || 'General Knowledge'
      };
    });

    const testId = `test_${Date.now()}`;
    const newTest = {
      id: testId,
      examId,
      examName,
      examIds: Array.isArray(examIds) ? examIds : [examId],
      examNames: Array.isArray(examNames) ? examNames : [examName],
      subject: subjectName,
      mode: testMode,
      language: lang,
      questions: enrichedQuestions,
      pattern: {
        totalQuestions: enrichedQuestions.length,
        totalMarks: enrichedQuestions.length,
        durationMinutes: parseInt(durationMinutes, 10) || ((testMode === 'mock' || testMode === 'pyq') ? 120 : 10),
        markingScheme: (testMode === 'mock' || testMode === 'pyq') ? '+1 for correct, -0.25 for incorrect' : '+1 for correct, 0 for incorrect'
      },
      createdAt: timestamp
    };

    await db.collection('tests').doc(testId).set(newTest);
    invalidateTestsAndPoolCache();
    console.log(`[Admin Test Gen] Generated and saved test ${testId} ✅`);

    // Continuously save all generated questions to the 'questions' collection on the server
    const batch = db.batch();
    enrichedQuestions.forEach((q, index) => {
      const questionId = `q_${testId}_${index}`;
      const qRef = db.collection('questions').doc(questionId);
      batch.set(qRef, {
        id: questionId,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        subject: q.subject,
        timestamp: q.timestamp,
        examId,
        examName,
        examIds: Array.isArray(examIds) ? examIds : [examId],
        examNames: Array.isArray(examNames) ? examNames : [examName],
        testId,
        mode: testMode,
        language: lang
      });
    });
    await batch.commit();
    console.log(`[Admin Test Gen] Saved ${enrichedQuestions.length} individual questions to questions collection ✅`);

    await logStaffActivity(req, 'generate_test', { testId, examName, subject: subjectName, mode: testMode, language: lang });

    res.json({
      success: true,
      test: {
        id: testId,
        examId,
        examName,
        examIds: newTest.examIds,
        examNames: newTest.examNames,
        subject: subjectName,
        mode: testMode,
        language: lang,
        totalQuestions: enrichedQuestions.length,
        createdAt: newTest.createdAt
      }
    });
  } catch (err) {
    console.error('[Admin Test Generation Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to generate and save test questions.' });
  }
});

// Upload JSON test and save to Firestore
router.post('/tests/upload', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { title, examId, examName, examIds, examNames, subject, mode, language, pattern, questions } = req.body;

    if (!examId || !examName || !questions || !Array.isArray(questions)) {
      return res.status(400).json({ error: 'examId, examName, and questions array are required' });
    }

    const testId = `test_${Date.now()}`;
    const timestamp = new Date().toISOString();

    const enrichedQuestions = questions.map((q, index) => {
      let questionId = '';
      if (q.id !== undefined && q.id !== null && q.id !== '') {
        questionId = String(q.id).trim();
      }
      if (!questionId) {
        questionId = `q_${testId}_${index}`;
      }

      return {
        id: questionId,
        question: q.question,
        options: q.options,
        correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
        explanation: q.explanation || '',
        subject: q.subject || subject || 'General Knowledge',
        difficulty: q.difficulty || 'medium',
        weightage: q.weightage || 'medium',
        timestamp,
        qType: q.qType || 'standard',
        assertion: q.assertion || '',
        reason: q.reason || '',
        columnI: q.columnI || [],
        columnII: q.columnII || [],
        statements: q.statements || [],
        statementLabels: q.statementLabels || [],
        topic: q.topic || '',
        sourcePattern: q.sourcePattern || '',
        yearTrend: q.yearTrend || '',
        expectedIn2026: q.expectedIn2026 === true
      };
    });

    const testMode = mode || 'quiz';
    const testPattern = pattern || {
      totalQuestions: enrichedQuestions.length,
      totalMarks: enrichedQuestions.length,
      durationMinutes: (testMode === 'mock' || testMode === 'pyq') ? 120 : 10,
      markingScheme: (testMode === 'mock' || testMode === 'pyq') ? '+1 for correct, -0.25 for incorrect' : '+1 for correct, 0 for incorrect'
    };

    const cleanTitle = typeof title === 'string' && title.trim() ? title.trim() : (req.body.title ? String(req.body.title).trim() : '');

    const newTest = {
      id: testId,
      title: cleanTitle,
      examId,
      examName,
      examIds: Array.isArray(examIds) ? examIds : [examId],
      examNames: Array.isArray(examNames) ? examNames : [examName],
      subject: subject || 'General',
      mode: testMode,
      language: language || 'hindi',
      questions: enrichedQuestions,
      pattern: testPattern,
      createdAt: timestamp
    };

    await db.collection('tests').doc(testId).set(newTest);
    invalidateTestsAndPoolCache();
    console.log(`[Admin Test Upload] Saved test ${testId} ✅`);

    // Save individual questions to questions collection
    const batch = db.batch();
    enrichedQuestions.forEach((q) => {
      const qRef = db.collection('questions').doc(q.id);
      batch.set(qRef, {
        id: q.id,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        subject: q.subject,
        difficulty: q.difficulty || 'medium',
        timestamp: q.timestamp,
        examId,
        examName,
        examIds: Array.isArray(examIds) ? examIds : [examId],
        examNames: Array.isArray(examNames) ? examNames : [examName],
        testId,
        mode: testMode,
        language: language || 'hindi',
        qType: q.qType || 'standard',
        assertion: q.assertion || '',
        reason: q.reason || '',
        columnI: q.columnI || [],
        columnII: q.columnII || [],
        statements: q.statements || [],
        statementLabels: q.statementLabels || [],
        topic: q.topic || '',
        sourcePattern: q.sourcePattern || '',
        yearTrend: q.yearTrend || '',
        expectedIn2026: q.expectedIn2026 === true
      });
    });
    await batch.commit();
    console.log(`[Admin Test Upload] Saved ${enrichedQuestions.length} individual questions to questions collection ✅`);

    await logStaffActivity(req, 'upload_test', { testId, title: newTest.title, examName, subject: newTest.subject, mode: testMode, language: newTest.language });

    res.json({
      success: true,
      test: {
        id: testId,
        title: newTest.title,
        examId,
        examName,
        examIds: newTest.examIds,
        examNames: newTest.examNames,
        subject: newTest.subject,
        mode: testMode,
        language: newTest.language,
        totalQuestions: enrichedQuestions.length,
        pattern: testPattern,
        createdAt: newTest.createdAt
      }
    });
  } catch (err) {
    console.error('[Admin Test Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload test.' });
  }
});

// Upload JSON questions directly to the global Question Bank
router.post('/questions/pool/upload', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { questions, examIds } = req.body;

    if (!questions || !Array.isArray(questions)) {
      return res.status(400).json({ error: 'questions array is required' });
    }

    const timestamp = new Date().toISOString();

    const normalizedQuestions = questions.map((q, index) => {
      const normQ = normalizeQuestion(q);
      let questionId = normQ.id || normQ.qId || '';
      if (!questionId) {
        questionId = `q_pool_${Date.now()}_${index}`;
      }

      // Merge examTags from question and selected examIds
      const qExamTags = Array.isArray(normQ.examTags) ? normQ.examTags : [];
      const inputExamIds = Array.isArray(examIds) ? examIds : [];
      const tagsSet = new Set([...qExamTags, ...inputExamIds]);
      const mergedExamTags = Array.from(tagsSet).filter(Boolean);

      return {
        id: questionId,
        question: normQ.question,
        options: normQ.options,
        correctIndex: normQ.correctIndex,
        explanation: normQ.explanation || '',
        subject: normQ.subject || 'General Knowledge',
        difficulty: normQ.difficulty || 'medium',
        weightage: normQ.weightage || 'medium',
        timestamp,
        qType: normQ.qType || 'standard',
        assertion: normQ.assertion || '',
        reason: normQ.reason || '',
        columnI: normQ.columnI || [],
        columnII: normQ.columnII || [],
        statements: normQ.statements || [],
        statementLabels: normQ.statementLabels || [],
        topic: normQ.topic || '',
        subtopic: normQ.subtopic || '',
        sourcePattern: normQ.sourcePattern || '',
        yearTrend: normQ.yearTrend || '',
        expectedIn2026: normQ.expectedIn2026 === true,
        examTags: mergedExamTags,
        isVerified: normQ.isVerified === true,
        isPYQ: normQ.isPYQ === true,
        pyqYear: normQ.pyqYear || null
      };
    });

    // Write to Firestore in batches of 500
    const BATCH_SIZE = 500;
    let successCount = 0;

    for (let i = 0; i < normalizedQuestions.length; i += BATCH_SIZE) {
      const chunk = normalizedQuestions.slice(i, i + BATCH_SIZE);
      const batch = db.batch();

      chunk.forEach((q) => {
        const qRef = db.collection('question_bank').doc(q.id);
        batch.set(qRef, q);
      });

      await batch.commit();
      successCount += chunk.length;
    }

    console.log(`[Admin Pool Upload] Saved ${successCount} questions to question_bank ✅`);
    await logStaffActivity(req, 'upload_question_pool', { count: successCount });

    res.json({
      success: true,
      message: `Successfully uploaded ${successCount} questions to the global Question Bank.`
    });
  } catch (err) {
    console.error('[Admin Pool Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload questions to the pool.' });
  }
});

function getCanonicalSubject(rawSubject) {
  if (!rawSubject || typeof rawSubject !== 'string') return 'General Knowledge';
  let trimmed = rawSubject.trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'General Knowledge';
  
  const lower = trimmed.toLowerCase();
  if (lower === 'all' || lower === 'all subjects' || lower === 'mixed' || lower === 'full syllabus') {
    return 'Full Syllabus / All Subjects';
  }
  
  if (lower === 'cg gk' || lower === 'cggk' || lower === 'cg general knowledge' || lower === 'chhattisgarh gk') return 'CG GK';
  if (lower === 'cg geography' || lower === 'chhattisgarh geography') return 'CG Geography';
  if (lower === 'cg history' || lower === 'chhattisgarh history') return 'CG History';
  if (lower === 'cg polity' || lower === 'cg admin' || lower === 'chhattisgarh polity') return 'CG Polity & Governance';
  if (lower === 'cg economy' || lower === 'chhattisgarh economy') return 'CG Economy';
  if (lower === 'cg culture' || lower === 'cg culture & tribe' || lower === 'cg tribe' || lower === 'chhattisgarh culture') return 'CG Culture & Tribes';
  if (lower === 'general knowledge' || lower === 'gk' || lower === 'general studies' || lower === 'gs') return 'General Knowledge';
  if (lower === 'indian history' || lower === 'history of india' || lower === 'history') return 'Indian History';
  if (lower === 'indian polity' || lower === 'indian constitution' || lower === 'polity') return 'Indian Polity';
  if (lower === 'indian geography' || lower === 'geography') return 'Indian Geography';
  if (lower === 'indian economy' || lower === 'economy') return 'Indian Economy';
  if (lower === 'general science' || lower === 'science') return 'General Science';
  if (lower === 'aptitude' || lower === 'maths' || lower === 'mathematics' || lower === 'quant') return 'Aptitude & Maths';
  if (lower === 'reasoning' || lower === 'logical reasoning') return 'Reasoning';
  if (lower === 'hindi' || lower === 'hindi language') return 'Hindi Language';
  if (lower === 'chhattisgarhi' || lower === 'chhattisgarhi language') return 'Chhattisgarhi Language';
  if (lower === 'english' || lower === 'english language') return 'English Language';
  if (lower === 'current affairs' || lower === 'ca') return 'Current Affairs';

  if (trimmed === trimmed.toLowerCase() || trimmed === trimmed.toUpperCase()) {
    return trimmed.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  }
  
  return trimmed;
}

// Get stats from the Question Bank & Test Questions
router.get('/questions/pool/stats', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const stats = await safeFirestoreQuery('pool_stats', async () => {
      const poolSnap = await db.collection('question_bank').get();
      const questionsSnap = await db.collection('questions').get();

      let totalCount = poolSnap.size + questionsSnap.size;

      const subjects = {};
      const exams = {};

      const processDoc = (doc) => {
        const q = doc.data() || {};
        const sub = getCanonicalSubject(q.subject);
        subjects[sub] = (subjects[sub] || 0) + 1;

        if (Array.isArray(q.examTags)) {
          q.examTags.forEach(tag => {
            exams[tag] = (exams[tag] || 0) + 1;
          });
        } else if (q.examId) {
          exams[q.examId] = (exams[q.examId] || 0) + 1;
        }
      };

      poolSnap.docs.forEach(processDoc);
      questionsSnap.docs.forEach(processDoc);

      return {
        totalCount,
        subjects,
        exams
      };
    }, { totalCount: 0, subjects: {}, exams: {} }, 10 * 60 * 1000);

    res.json(stats);
  } catch (err) {
    console.error('[Admin Pool Stats Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve question bank stats.' });
  }
});

// GET list of all questions in Question Bank pool & test questions with filtering & search
router.get('/questions/pool', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { subject, examTag, search, limit } = req.query;
    const maxLimit = parseInt(limit, 10) || 500;

    const poolSnap = await db.collection('question_bank').get();
    const questionsSnap = await db.collection('questions').get();

    const poolQuestions = poolSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    const testQuestions = questionsSnap.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        examTags: Array.isArray(data.examTags) ? data.examTags : (data.examId ? [data.examId] : [])
      };
    });

    // Merge both sources and deduplicate by id
    const map = new Map();
    poolQuestions.forEach(q => map.set(q.id, q));
    testQuestions.forEach(q => {
      if (!map.has(q.id)) {
        map.set(q.id, q);
      }
    });

    let questions = Array.from(map.values());

    // Apply subject filter
    if (subject && subject !== 'all') {
      const targetSub = subject.toLowerCase().trim();
      questions = questions.filter(q => (q.subject || '').toLowerCase().trim().includes(targetSub));
    }

    // Apply examTag filter
    if (examTag && examTag !== 'all') {
      const targetExam = examTag.toLowerCase().trim();
      questions = questions.filter(q => 
        Array.isArray(q.examTags) && q.examTags.some(tag => tag.toLowerCase().trim() === targetExam)
      );
    }

    // Apply search query filter
    if (search && search.trim() !== '') {
      const qLower = search.toLowerCase().trim();
      questions = questions.filter(q => 
        (q.question && q.question.toLowerCase().includes(qLower)) ||
        (q.explanation && q.explanation.toLowerCase().includes(qLower)) ||
        (Array.isArray(q.options) && q.options.some(opt => String(opt).toLowerCase().includes(qLower)))
      );
    }

    const totalMatches = questions.length;
    const paginated = questions.slice(0, maxLimit);

    res.json({
      success: true,
      totalCount: totalMatches,
      questions: paginated
    });
  } catch (err) {
    console.error('[Admin Pool Fetch Error]:', err.message);
    res.status(500).json({ error: 'Failed to fetch questions from pool' });
  }
});

// PUT update an individual question in Question Bank pool or test questions
router.put('/questions/pool/:id', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      question, options, correctIndex, explanation, subject, examTags, category,
      qType, assertion, reason, columnI, columnII, statements, statementLabels, topic, subtopic 
    } = req.body;

    if (!id) return res.status(400).json({ error: 'Question ID is required' });

    let qRef = db.collection('question_bank').doc(id);
    let doc = await qRef.get();

    if (!doc.exists) {
      qRef = db.collection('questions').doc(id);
      doc = await qRef.get();
    }

    if (!doc.exists) {
      return res.status(404).json({ error: 'Question not found in pool or test questions' });
    }

    const existing = doc.data();
    const updatedData = {
      ...existing,
      question: question !== undefined ? question : existing.question,
      options: Array.isArray(options) ? options : existing.options,
      correctIndex: typeof correctIndex === 'number' ? correctIndex : (parseInt(correctIndex, 10) || existing.correctIndex || 0),
      explanation: explanation !== undefined ? explanation : existing.explanation,
      subject: subject || existing.subject || 'General Knowledge',
      examTags: Array.isArray(examTags) ? examTags : (existing.examTags || []),
      category: category || existing.category || 'general',
      qType: qType !== undefined ? qType : (existing.qType || 'standard'),
      assertion: assertion !== undefined ? assertion : (existing.assertion || ''),
      reason: reason !== undefined ? reason : (existing.reason || ''),
      columnI: Array.isArray(columnI) ? columnI : (existing.columnI || []),
      columnII: Array.isArray(columnII) ? columnII : (existing.columnII || []),
      statements: Array.isArray(statements) ? statements : (existing.statements || []),
      statementLabels: Array.isArray(statementLabels) ? statementLabels : (existing.statementLabels || []),
      topic: topic !== undefined ? topic : (existing.topic || ''),
      subtopic: subtopic !== undefined ? subtopic : (existing.subtopic || ''),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await qRef.set(updatedData, { merge: true });
    await logStaffActivity(req, 'update_pool_question', { questionId: id, subject: updatedData.subject });

    res.json({ success: true, question: updatedData });
  } catch (err) {
    console.error('[Admin Pool Edit Error]:', err.message);
    res.status(500).json({ error: 'Failed to update question in pool' });
  }
});

// DELETE remove a question from Question Bank pool or test questions
router.delete('/questions/pool/:id', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'Question ID is required' });

    let qRef = db.collection('question_bank').doc(id);
    let doc = await qRef.get();
    if (!doc.exists) {
      qRef = db.collection('questions').doc(id);
    }

    await qRef.delete();

    await logStaffActivity(req, 'delete_pool_question', { questionId: id });
    res.json({ success: true, message: `Question ${id} deleted successfully.` });
  } catch (err) {
    console.error('[Admin Pool Delete Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete question from pool' });
  }
});

// BULK DELETE all questions in Question Bank pool & test questions (Requires Admin Password)
const handleBulkDeletePoolQuestions = async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ error: 'Admin password is required to perform bulk deletion.' });
    }

    const email = req.user.email;
    const isPasswordValid = await verifyAdminPassword(email, password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Incorrect admin password. Action denied.' });
    }

    const poolSnap = await db.collection('question_bank').get();
    const questionsSnap = await db.collection('questions').get();

    let totalDeleted = 0;

    if (!poolSnap.empty) {
      const docs = poolSnap.docs;
      for (let i = 0; i < docs.length; i += 500) {
        const chunk = docs.slice(i, i + 500);
        const batch = db.batch();
        chunk.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
        totalDeleted += chunk.length;
      }
    }

    if (!questionsSnap.empty) {
      const docs = questionsSnap.docs;
      for (let i = 0; i < docs.length; i += 500) {
        const chunk = docs.slice(i, i + 500);
        const batch = db.batch();
        chunk.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
        totalDeleted += chunk.length;
      }
    }

    await logStaffActivity(req, 'delete_all_pool_questions', { totalDeleted });
    console.log(`[Admin Bulk Pool Delete] Deleted ${totalDeleted} questions ✅`);

    res.json({ success: true, count: totalDeleted, message: `Successfully deleted ${totalDeleted} questions from the pool.` });
  } catch (err) {
    console.error('[Admin Bulk Pool Delete Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to bulk delete question pool.' });
  }
};

router.post('/questions/pool/bulk-delete', verifyStaffOrAdmin('tests'), handleBulkDeletePoolQuestions);
router.delete('/questions/pool/bulk-delete', verifyStaffOrAdmin('tests'), handleBulkDeletePoolQuestions);

// Generate a test from the global Question Bank pool (Strict Syllabus & AI Augmentation)
// Generate a single test from the global Question Bank pool (Strict Syllabus, Difficulty Ratio & AI Augmentation)
router.post('/tests/generate-from-pool', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { examId, examName, examIds, examNames, subject, mode, language, questionCount, durationMinutes, difficultyRatio } = req.body;

    if (!examId || !examName) {
      return res.status(400).json({ error: 'examId and examName are required' });
    }

    const count = parseInt(questionCount, 10) || 10;
    const testMode = mode || 'quiz';
    const selectedSubject = subject || 'all';

    const targetExamIds = Array.isArray(examIds) && examIds.length > 0 ? examIds : [examId];
    const limitedExamIds = targetExamIds.slice(0, 10);

    // Fetch official syllabus context & verified textbook facts for this exam
    const syllabusContext = await fetchExamSyllabusContext(examId, selectedSubject);

    // 1. Fetch questions matching target exams
    let examQuestions = [];
    try {
      const examSnapshot = await db.collection('question_bank')
        .where('examTags', 'array-contains-any', limitedExamIds)
        .get();
      examQuestions = examSnapshot.docs.map(doc => doc.data());
    } catch (e) {
      console.warn('[Generate from Pool] Firestore array-contains-any query failed or no matches:', e.message);
    }

    // Helper to parse subject list
    const getSubjectList = (subVal) => {
      if (!subVal) return [];
      if (Array.isArray(subVal)) {
        return subVal.map(s => String(s).toLowerCase().trim()).filter(Boolean);
      }
      if (typeof subVal === 'string') {
        return subVal.split(',').map(s => s.toLowerCase().trim()).filter(Boolean);
      }
      return [String(subVal).toLowerCase().trim()];
    };

    const targetSubjects = getSubjectList(selectedSubject);
    const hasSubjectFilter = targetSubjects.length > 0 && !targetSubjects.includes('all') && !targetSubjects.includes('mixed');

    // 2. Filter matching questions strictly by target subject
    let primaryMatches = examQuestions;
    if (hasSubjectFilter) {
      primaryMatches = examQuestions.filter(q => targetSubjects.includes((q.subject || '').toLowerCase().trim()));
    }

    let finalQuestions = [...primaryMatches];

    // Helper to shuffle array in-place
    const shuffle = (array) => {
      for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
      }
      return array;
    };

    // Shuffle primary matches
    shuffle(finalQuestions);

    // 3. Fallback: Other subjects within the SAME exam if no subject filter or pool count is low
    if (finalQuestions.length < count && !hasSubjectFilter) {
      let otherSubjectsInExams = examQuestions.filter(q => 
        !finalQuestions.some(fq => fq.id === q.id)
      );

      shuffle(otherSubjectsInExams);
      const toAdd = otherSubjectsInExams.slice(0, count - finalQuestions.length);
      finalQuestions = [...finalQuestions, ...toAdd];
    }

    // Hardness level ratio filtering if requested
    if (difficultyRatio && difficultyRatio.enable) {
      const easyPct = Number(difficultyRatio.easy) || 30;
      const medPct = Number(difficultyRatio.medium) || 50;
      const hardPct = Number(difficultyRatio.hard) || 20;
      const totalPct = easyPct + medPct + hardPct || 100;

      const easyTarget = Math.round((count * easyPct) / totalPct);
      const medTarget = Math.round((count * medPct) / totalPct);
      const hardTarget = count - (easyTarget + medTarget);

      const easyQs = finalQuestions.filter(q => (q.difficulty || 'medium') === 'easy');
      const medQs = finalQuestions.filter(q => (q.difficulty || 'medium') === 'medium');
      const hardQs = finalQuestions.filter(q => (q.difficulty || 'medium') === 'hard');

      const selectedByRatio = [
        ...easyQs.slice(0, easyTarget),
        ...medQs.slice(0, medTarget),
        ...hardQs.slice(0, hardTarget)
      ];

      if (selectedByRatio.length < count) {
        const selectedIds = new Set(selectedByRatio.map(q => q.id));
        const remaining = finalQuestions.filter(q => !selectedIds.has(q.id));
        selectedByRatio.push(...remaining.slice(0, count - selectedByRatio.length));
      }
      finalQuestions = selectedByRatio;
    }

    // 4. SMART SYLLABUS AI AUGMENTATION:
    // If pool has fewer questions than requested, generate remaining count via AI
    if (finalQuestions.length < count) {
      const remainingNeeded = count - finalQuestions.length;
      console.log(`[Smart Pool Gen] Pool has ${finalQuestions.length}/${count} questions for ${examName}. Generating remaining ${remainingNeeded} verified syllabus questions via AI...`);

      try {
        const aiResult = await generateTest(
          examId,
          examName,
          selectedSubject,
          testMode,
          remainingNeeded,
          language || 'hindi',
          [],
          syllabusContext
        );

        if (aiResult && Array.isArray(aiResult.questions) && aiResult.questions.length > 0) {
          const batch = db.batch();
          const timestamp = new Date().toISOString();

          aiResult.questions.forEach((q, idx) => {
            const poolQId = `q_pool_gen_${Date.now()}_${idx}`;
            const poolItem = {
              id: poolQId,
              question: q.question,
              options: q.options,
              correctIndex: q.correctIndex,
              explanation: q.explanation,
              subject: q.subject || selectedSubject,
              difficulty: q.difficulty || 'medium',
              examTags: limitedExamIds,
              language: language || 'hindi',
              qType: q.qType || 'standard',
              verifiedSyllabus: true,
              createdAt: timestamp
            };
            const ref = db.collection('question_bank').doc(poolQId);
            batch.set(ref, poolItem);
            finalQuestions.push(poolItem);
          });

          await batch.commit();
          console.log(`[Smart Pool Gen] Saved ${aiResult.questions.length} new syllabus-verified questions to question_bank ✅`);
        }
      } catch (aiErr) {
        console.error('[Smart Pool Gen AI Augment Error]:', aiErr.message);
      }
    }

    if (finalQuestions.length === 0) {
      return res.status(400).json({ 
        error: `Could not find or generate questions matching Exam: "${examName}" and Subject: "${selectedSubject}".` 
      });
    }

    // Select the requested number
    const selectedQuestions = finalQuestions.slice(0, count);

    const testId = `test_pool_${Date.now()}`;
    const timestamp = new Date().toISOString();

    // Re-assign IDs and format for individual test consumption
    const enrichedQuestions = selectedQuestions.map((q, index) => {
      const newQId = `q_${testId}_${index}`;
      
      let directive = q.question || '';
      let formattedQuestion = directive;
      if (q.qType === 'assertion_reason') {
        const dir = directive || 'नीचे दिए गए कथन [As] और कारण [R] के लिए सही विकल्प चुनिए-';
        formattedQuestion = `${dir}\n\n**कथन [As] :** ${q.assertion || ''}\n\n**कारण [R] :** ${q.reason || ''}`;
      } else if (q.qType === 'match_column') {
        const dir = directive || 'निम्नलिखित को सुमेलित कीजिए-';
        let md = `${dir}\n\n| कॉलम-I | कॉलम-II |\n| :--- | :--- |\n`;
        const colI = q.columnI || [];
        const colII = q.columnII || [];
        const maxLen = Math.max(colI.length, colII.length);
        for (let idx = 0; idx < maxLen; idx++) {
          if (colI[idx] || colII[idx]) {
            md += `| ${colI[idx] || ''} | ${colII[idx] || ''} |\n`;
          }
        }
        formattedQuestion = md;
      } else if (q.qType === 'ordering' || q.qType === 'multi_statement') {
        const dir = directive || '';
        let md = `${dir}\n\n`;
        const stmts = q.statements || [];
        const labels = q.statementLabels || [];
        for (let idx = 0; idx < stmts.length; idx++) {
          if (stmts[idx]) {
            const label = labels[idx] ? `(${labels[idx]})` : `(${idx + 1})`;
            md += `${label} ${stmts[idx]}\n`;
          }
        }
        formattedQuestion = md.trim();
      }

      return {
        ...q,
        id: newQId,
        question: formattedQuestion,
        timestamp
      };
    });

    const testPattern = {
      totalQuestions: enrichedQuestions.length,
      totalMarks: enrichedQuestions.length,
      durationMinutes: parseInt(durationMinutes, 10) || ((testMode === 'mock' || testMode === 'pyq') ? 120 : 10),
      markingScheme: (testMode === 'mock' || testMode === 'pyq') ? '+1 for correct, -0.25 for incorrect' : '+1 for correct, 0 for incorrect'
    };

    const newTest = {
      id: testId,
      examId,
      examName,
      examIds: Array.isArray(examIds) ? examIds : [examId],
      examNames: Array.isArray(examNames) ? examNames : [examName],
      subject: hasSubjectFilter
        ? (Array.isArray(selectedSubject) ? selectedSubject.join(', ') : selectedSubject)
        : 'Mixed Subjects',
      mode: testMode,
      language: language || 'hindi',
      questions: enrichedQuestions,
      pattern: testPattern,
      createdAt: timestamp,
      generatedFromPool: true
    };

    // Save test to tests collection
    await db.collection('tests').doc(testId).set(newTest);
    invalidateTestsAndPoolCache();

    // Save individual questions to questions collection
    const batch = db.batch();
    enrichedQuestions.forEach((q) => {
      const qRef = db.collection('questions').doc(q.id);
      batch.set(qRef, {
        id: q.id,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        subject: q.subject,
        difficulty: q.difficulty || 'medium',
        timestamp: q.timestamp,
        examId,
        examName,
        examIds: Array.isArray(examIds) ? examIds : [examId],
        examNames: Array.isArray(examNames) ? examNames : [examName],
        testId,
        mode: testMode,
        language: language || 'hindi',
        qType: q.qType || 'standard',
        assertion: q.assertion || '',
        reason: q.reason || '',
        columnI: q.columnI || [],
        columnII: q.columnII || [],
        statements: q.statements || [],
        statementLabels: q.statementLabels || [],
        topic: q.topic || '',
        sourcePattern: q.sourcePattern || '',
        yearTrend: q.yearTrend || '',
        expectedIn2026: q.expectedIn2026 === true
      });
    });
    await batch.commit();

    console.log(`[Admin Test Pool Gen] Generated test ${testId} with ${enrichedQuestions.length} questions ✅`);
    await logStaffActivity(req, 'generate_test_from_pool', { testId, examName, count: enrichedQuestions.length });

    res.json({
      success: true,
      test: {
        id: testId,
        examId,
        examName,
        examIds: newTest.examIds,
        examNames: newTest.examNames,
        subject: newTest.subject,
        mode: testMode,
        language: newTest.language,
        totalQuestions: enrichedQuestions.length,
        pattern: testPattern,
        createdAt: newTest.createdAt
      }
    });
  } catch (err) {
    console.error('[Admin Test Pool Gen Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to generate test from the pool.' });
  }
});

// Generate MULTIPLE tests from the global Question Bank pool (Strict Syllabus, Hardness Ratio, Unique Non-repeating Qs & Warning Alert)
router.post('/tests/generate-multiple-from-pool', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { 
      examId, examName, examIds, examNames, subject, testCount, 
      questionCount, mode, language, durationMinutes, difficultyRatio 
    } = req.body;

    if (!examId || !examName) {
      return res.status(400).json({ error: 'examId and examName are required' });
    }

    const numTests = Math.max(1, parseInt(testCount, 10) || 5);
    const countPerTest = Math.max(1, parseInt(questionCount, 10) || 10);
    const testMode = mode || 'quiz';
    const selectedSubject = subject || 'all';
    const totalRequiredQuestions = numTests * countPerTest;

    const targetExamIds = Array.isArray(examIds) && examIds.length > 0 ? examIds : [examId];
    const limitedExamIds = targetExamIds.slice(0, 10);

    // Fetch official syllabus context for target exam & subject
    const syllabusContext = await fetchExamSyllabusContext(examId, selectedSubject);

    // Fetch questions matching target exams from question_bank
    let candidateQuestions = [];
    try {
      const examSnapshot = await db.collection('question_bank')
        .where('examTags', 'array-contains-any', limitedExamIds)
        .get();
      if (!examSnapshot.empty) {
        candidateQuestions = examSnapshot.docs.map(doc => doc.data());
      }
    } catch (e) {
      console.warn('[Multiple Pool Gen] Firestore array-contains-any query failed:', e.message);
    }

    // Helper to parse subject list
    const getSubjectList = (subVal) => {
      if (!subVal) return [];
      if (Array.isArray(subVal)) {
        return subVal.map(s => String(s).toLowerCase().trim()).filter(Boolean);
      }
      if (typeof subVal === 'string') {
        return subVal.split(',').map(s => s.toLowerCase().trim()).filter(Boolean);
      }
      return [String(subVal).toLowerCase().trim()];
    };

    const targetSubjects = getSubjectList(selectedSubject);
    const hasSubjectFilter = targetSubjects.length > 0 && !targetSubjects.includes('all') && !targetSubjects.includes('mixed');

    if (hasSubjectFilter) {
      candidateQuestions = candidateQuestions.filter(q => targetSubjects.includes((q.subject || '').toLowerCase().trim()));
    }

    // Shuffle candidate questions
    const shuffle = (array) => {
      const arr = [...array];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };

    candidateQuestions = shuffle(candidateQuestions);

    const availablePoolCount = candidateQuestions.length;
    let warningMessage = null;
    if (availablePoolCount < totalRequiredQuestions) {
      warningMessage = `⚠️ Warning: Requested ${numTests} tests (${totalRequiredQuestions} total questions), but pool has only ${availablePoolCount} matching questions. AI generated missing ${totalRequiredQuestions - availablePoolCount} syllabus questions so no question repeats.`;
      console.warn(`[Multiple Pool Gen] ${warningMessage}`);
    }

    const usedQuestionIds = new Set();
    const generatedTests = [];
    const timestamp = new Date().toISOString();

    for (let t = 0; t < numTests; t++) {
      let unusedPool = candidateQuestions.filter(q => !usedQuestionIds.has(q.id));
      let testQuestions = [];

      // Difficulty Ratio Filtering per test if enabled
      if (difficultyRatio && difficultyRatio.enable) {
        const easyPct = Number(difficultyRatio.easy) || 30;
        const medPct = Number(difficultyRatio.medium) || 50;
        const hardPct = Number(difficultyRatio.hard) || 20;
        const totalPct = easyPct + medPct + hardPct || 100;

        const easyTarget = Math.round((countPerTest * easyPct) / totalPct);
        const medTarget = Math.round((countPerTest * medPct) / totalPct);
        const hardTarget = countPerTest - (easyTarget + medTarget);

        const easyPool = unusedPool.filter(q => (q.difficulty || 'medium') === 'easy');
        const medPool = unusedPool.filter(q => (q.difficulty || 'medium') === 'medium');
        const hardPool = unusedPool.filter(q => (q.difficulty || 'medium') === 'hard');

        const pickedEasy = easyPool.slice(0, easyTarget);
        const pickedMed = medPool.slice(0, medTarget);
        const pickedHard = hardPool.slice(0, hardTarget);

        pickedEasy.forEach(q => { testQuestions.push(q); usedQuestionIds.add(q.id); });
        pickedMed.forEach(q => { testQuestions.push(q); usedQuestionIds.add(q.id); });
        pickedHard.forEach(q => { testQuestions.push(q); usedQuestionIds.add(q.id); });

        if (testQuestions.length < countPerTest) {
          const remainingUnused = candidateQuestions.filter(q => !usedQuestionIds.has(q.id));
          const fillCount = countPerTest - testQuestions.length;
          const fillQs = remainingUnused.slice(0, fillCount);
          fillQs.forEach(q => { testQuestions.push(q); usedQuestionIds.add(q.id); });
        }
      } else {
        const picked = unusedPool.slice(0, countPerTest);
        picked.forEach(q => { testQuestions.push(q); usedQuestionIds.add(q.id); });
      }

      // AI Augmentation if testQuestions fell short for this specific test
      if (testQuestions.length < countPerTest) {
        const remainingNeeded = countPerTest - testQuestions.length;
        console.log(`[Multiple Pool Gen] Test #${t + 1}: Pool has ${testQuestions.length}/${countPerTest} questions. Generating ${remainingNeeded} via AI...`);

        try {
          const aiResult = await generateTest(
            examId,
            examName,
            selectedSubject,
            testMode,
            remainingNeeded,
            language || 'hindi',
            [],
            syllabusContext
          );

          if (aiResult && Array.isArray(aiResult.questions) && aiResult.questions.length > 0) {
            const batch = db.batch();

            aiResult.questions.forEach((q, idx) => {
              const poolQId = `q_pool_multi_${Date.now()}_${t}_${idx}`;
              const poolItem = {
                id: poolQId,
                question: q.question,
                options: q.options,
                correctIndex: q.correctIndex,
                explanation: q.explanation,
                subject: q.subject || selectedSubject,
                difficulty: q.difficulty || 'medium',
                examTags: limitedExamIds,
                language: language || 'hindi',
                qType: q.qType || 'standard',
                verifiedSyllabus: true,
                createdAt: timestamp
              };
              const ref = db.collection('question_bank').doc(poolQId);
              batch.set(ref, poolItem);
              testQuestions.push(poolItem);
              usedQuestionIds.add(poolQId);
            });

            await batch.commit();
          }
        } catch (aiErr) {
          console.error(`[Multiple Pool Gen AI Augment Error in Test #${t + 1}]:`, aiErr.message);
        }
      }

      if (testQuestions.length === 0) {
        continue;
      }

      const testId = `test_pool_${Date.now()}_${t + 1}`;
      const enrichedQuestions = testQuestions.map((q, index) => {
        const newQId = `q_${testId}_${index}`;
        let directive = q.question || '';
        let formattedQuestion = directive;
        if (q.qType === 'assertion_reason') {
          const dir = directive || 'नीचे दिए गए कथन [As] और कारण [R] के लिए सही विकल्प चुनिए-';
          formattedQuestion = `${dir}\n\n**कथन [As] :** ${q.assertion || ''}\n\n**कारण [R] :** ${q.reason || ''}`;
        } else if (q.qType === 'match_column') {
          const dir = directive || 'निम्नलिखित को सुमेलित कीजिए-';
          let md = `${dir}\n\n| कॉलम-I | कॉलम-II |\n| :--- | :--- |\n`;
          const colI = q.columnI || [];
          const colII = q.columnII || [];
          const maxLen = Math.max(colI.length, colII.length);
          for (let idx = 0; idx < maxLen; idx++) {
            if (colI[idx] || colII[idx]) {
              md += `| ${colI[idx] || ''} | ${colII[idx] || ''} |\n`;
            }
          }
          formattedQuestion = md;
        } else if (q.qType === 'ordering' || q.qType === 'multi_statement') {
          const dir = directive || '';
          let md = `${dir}\n\n`;
          const stmts = q.statements || [];
          const labels = q.statementLabels || [];
          for (let idx = 0; idx < stmts.length; idx++) {
            if (stmts[idx]) {
              const label = labels[idx] ? `(${labels[idx]})` : `(${idx + 1})`;
              md += `${label} ${stmts[idx]}\n`;
            }
          }
          formattedQuestion = md.trim();
        }

        return {
          ...q,
          id: newQId,
          question: formattedQuestion,
          timestamp
        };
      });

      const testPattern = {
        totalQuestions: enrichedQuestions.length,
        totalMarks: enrichedQuestions.length,
        durationMinutes: parseInt(durationMinutes, 10) || ((testMode === 'mock' || testMode === 'pyq') ? 120 : 10),
        markingScheme: (testMode === 'mock' || testMode === 'pyq') ? '+1 for correct, -0.25 for incorrect' : '+1 for correct, 0 for incorrect'
      };

      const testSubjectName = hasSubjectFilter
        ? (Array.isArray(selectedSubject) ? selectedSubject.join(', ') : selectedSubject)
        : 'Mixed Subjects';

      const newTest = {
        id: testId,
        examId,
        examName: `${examName} (Test ${t + 1})`,
        examIds: Array.isArray(examIds) ? examIds : [examId],
        examNames: Array.isArray(examNames) ? examNames : [examName],
        subject: testSubjectName,
        mode: testMode,
        language: language || 'hindi',
        questions: enrichedQuestions,
        pattern: testPattern,
        createdAt: timestamp,
        generatedFromPool: true
      };

      await db.collection('tests').doc(testId).set(newTest);

      const batch = db.batch();
      enrichedQuestions.forEach((q) => {
        const qRef = db.collection('questions').doc(q.id);
        batch.set(qRef, {
          id: q.id,
          question: q.question,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          subject: q.subject,
          difficulty: q.difficulty || 'medium',
          timestamp: q.timestamp,
          examId,
          examName: newTest.examName,
          examIds: Array.isArray(examIds) ? examIds : [examId],
          examNames: Array.isArray(examNames) ? examNames : [examName],
          testId,
          mode: testMode,
          language: language || 'hindi',
          qType: q.qType || 'standard',
          assertion: q.assertion || '',
          reason: q.reason || '',
          columnI: q.columnI || [],
          columnII: q.columnII || [],
          statements: q.statements || [],
          statementLabels: q.statementLabels || [],
          topic: q.topic || '',
          sourcePattern: q.sourcePattern || '',
          yearTrend: q.yearTrend || '',
          expectedIn2026: q.expectedIn2026 === true
        });
      });
      await batch.commit();

      generatedTests.push({
        id: testId,
        examName: newTest.examName,
        subject: newTest.subject,
        totalQuestions: enrichedQuestions.length
      });
    }

    invalidateTestsAndPoolCache();

    await logStaffActivity(req, 'generate_multiple_tests_from_pool', {
      count: generatedTests.length,
      examName,
      totalQuestionsPicked: usedQuestionIds.size
    });

    res.json({
      success: true,
      count: generatedTests.length,
      tests: generatedTests,
      warning: warningMessage
    });
  } catch (err) {
    console.error('[Multiple Test Pool Gen Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to generate multiple tests from pool.' });
  }
});



// Delete a generated test
router.delete('/tests/:id', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection('tests').doc(id).delete();
    invalidateTestsAndPoolCache();
    invalidateCache(`test_detail_${id}`);
    console.log(`[Admin Test Delete] Deleted test ${id} ✅`);

    await logStaffActivity(req, 'delete_test', { testId: id });

    res.json({ success: true, message: 'Test deleted successfully' });
  } catch (err) {
    console.error('[Admin Delete Test Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete test.' });
  }
});

// BULK DELETE all generated tests (Requires Admin Password)
const handleBulkDeleteTests = async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ error: 'Admin password is required to perform bulk deletion.' });
    }

    const email = req.user.email;
    const isPasswordValid = await verifyAdminPassword(email, password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Incorrect admin password. Action denied.' });
    }

    const snapshot = await db.collection('tests').get();
    if (snapshot.empty) {
      return res.json({ success: true, count: 0, message: 'No tests found to delete.' });
    }

    let deletedCount = 0;
    const docs = snapshot.docs;

    for (let i = 0; i < docs.length; i += 500) {
      const chunk = docs.slice(i, i + 500);
      const batch = db.batch();
      chunk.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      deletedCount += chunk.length;
    }

    invalidateTestsAndPoolCache();
    await logStaffActivity(req, 'delete_all_tests', { deletedCount });
    console.log(`[Admin Bulk Test Delete] Deleted ${deletedCount} tests ✅`);

    res.json({ success: true, count: deletedCount, message: `Successfully deleted ${deletedCount} tests.` });
  } catch (err) {
    console.error('[Admin Bulk Test Delete Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to bulk delete tests.' });
  }
};

router.post('/tests/bulk-delete', verifyStaffOrAdmin('tests'), handleBulkDeleteTests);
router.delete('/tests/bulk-delete', verifyStaffOrAdmin('tests'), handleBulkDeleteTests);

// Rename a subject across tests, question_bank, questions, and exam configs
router.post('/subjects/rename', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { oldName, newName } = req.body;
    if (!oldName || !newName || !oldName.trim() || !newName.trim()) {
      return res.status(400).json({ error: 'oldName and newName are required' });
    }

    const trimmedOld = oldName.trim();
    const trimmedNew = newName.trim();
    const targetOldLower = trimmedOld.toLowerCase();

    let updatedQuestionsCount = 0;
    let updatedTestsCount = 0;
    let updatedExamsCount = 0;

    // 1. Always update global subject renames map in Firestore settings (1 write)
    try {
      const renamesRef = db.collection('settings').doc('subject_renames');
      const renamesDoc = await renamesRef.get();
      const currentMap = renamesDoc.exists ? (renamesDoc.data().map || {}) : {};
      currentMap[targetOldLower] = trimmedNew;
      await renamesRef.set({ map: currentMap, updatedAt: new Date().toISOString() }, { merge: true });
    } catch (e) {
      console.warn('[Subject Rename Settings Warning]:', e.message);
    }

    // Helper to safely commit in batches of max 400
    const commitInBatches = async (docsToUpdate, updateData) => {
      let count = 0;
      for (let i = 0; i < docsToUpdate.length; i += 400) {
        const chunk = docsToUpdate.slice(i, i + 400);
        const batch = db.batch();
        chunk.forEach(doc => {
          batch.update(doc.ref, updateData);
          count++;
        });
        await batch.commit();
      }
      return count;
    };

    // 2. Targeted update for tests collection
    try {
      const testsSnap = await db.collection('tests').get();
      const matchingTests = testsSnap.docs.filter(doc => {
        const sub = (doc.data().subject || '').trim().toLowerCase();
        return sub === targetOldLower || getCanonicalSubject(doc.data().subject).toLowerCase() === targetOldLower;
      });
      if (matchingTests.length > 0) {
        updatedTestsCount = await commitInBatches(matchingTests, { subject: trimmedNew });
      }
    } catch (e) {
      console.warn('[Subject Rename Tests Update Warning]:', e.message);
    }

    // 3. Targeted update for question_bank collection (in safe chunks)
    try {
      const poolSnap = await db.collection('question_bank').get();
      const matchingPool = poolSnap.docs.filter(doc => {
        const sub = (doc.data().subject || '').trim().toLowerCase();
        return sub === targetOldLower || getCanonicalSubject(doc.data().subject).toLowerCase() === targetOldLower;
      });
      if (matchingPool.length > 0) {
        updatedQuestionsCount += await commitInBatches(matchingPool, { subject: trimmedNew });
      }
    } catch (e) {
      console.warn('[Subject Rename Pool Update Warning]:', e.message);
    }

    // 4. Update exam configs
    try {
      const examsSnap = await db.collection('exams').get();
      for (const doc of examsSnap.docs) {
        const exam = doc.data();
        let changed = false;
        if (Array.isArray(exam.subjects)) {
          exam.subjects.forEach(s => {
            if (s && s.name && (s.name.trim().toLowerCase() === targetOldLower || getCanonicalSubject(s.name).toLowerCase() === targetOldLower)) {
              s.name = trimmedNew;
              changed = true;
            }
          });
        }
        if (changed) {
          await doc.ref.update({ subjects: exam.subjects });
          updatedExamsCount++;
        }
      }
    } catch (e) {
      console.warn('[Subject Rename Exams Update Warning]:', e.message);
    }

    await logStaffActivity(req, 'rename_subject', { oldName: trimmedOld, newName: trimmedNew, updatedQuestionsCount, updatedTestsCount });

    res.json({
      success: true,
      oldName: trimmedOld,
      newName: trimmedNew,
      updatedQuestionsCount,
      updatedTestsCount,
      updatedExamsCount,
      message: `Subject successfully renamed from "${trimmedOld}" to "${trimmedNew}"! 🏷️`
    });
  } catch (err) {
    console.error('[Admin Subject Rename Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to rename subject.' });
  }
});

// GET saved subject renames map
router.get('/subjects/renames', async (req, res) => {
  try {
    const renamesRef = db.collection('settings').doc('subject_renames');
    const renamesDoc = await renamesRef.get();
    const map = renamesDoc.exists ? (renamesDoc.data().map || {}) : {};
    res.json({ map });
  } catch (err) {
    res.json({ map: {} });
  }
});

// GET /api/admin/tests - List generated tests for admin registry (supports limit, offset, examId, all)
router.get('/tests', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { examId, limit: limitQuery, offset: offsetQuery, all } = req.query;

    const rawList = await getTestsCatalog();

    let list = Array.isArray(rawList) ? [...rawList] : [];

    if (examId && examId !== 'all') {
      list = list.filter(t => t.examId === examId || (Array.isArray(t.examIds) && t.examIds.includes(examId)));
    }

    list.sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt) : 0;
      const dateB = b.createdAt ? new Date(b.createdAt) : 0;
      return dateB - dateA;
    });

    const total = list.length;
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    // If limit or offset was specified (and not all=true), return paginated object
    if ((limitQuery !== undefined || offsetQuery !== undefined) && all !== 'true') {
      const limit = parseInt(limitQuery, 10) || 10;
      const offset = parseInt(offsetQuery, 10) || 0;
      const pagedTests = list.slice(offset, offset + limit);
      const hasMore = offset + pagedTests.length < total;

      return res.json({
        tests: pagedTests,
        total,
        offset,
        limit,
        hasMore
      });
    }

    // If client explicitly requested all=true as object
    if (all === 'true') {
      return res.json({
        tests: list,
        total,
        offset: 0,
        limit: total,
        hasMore: false
      });
    }

    res.json(list || []);
  } catch (err) {
    console.error('[Admin Get Tests Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve test registry.' });
  }
});

// Quick rename/update test title
router.patch('/tests/:id/title', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    const { title } = req.body;

    const testRef = db.collection('tests').doc(id);
    const doc = await testRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: 'Test not found' });
    }

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    await testRef.set({
      title: cleanTitle,
      updatedAt: new Date().toISOString()
    }, { merge: true });

    // Invalidate tests cache so registry reflects immediately
    invalidateTestsAndPoolCache();
    await logStaffActivity(req, 'rename_test_title', { testId: id, title: cleanTitle });

    res.json({ success: true, title: cleanTitle, message: 'Test title updated successfully! 🎉' });
  } catch (err) {
    console.error('[Admin Rename Test Title Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update test title.' });
  }
});

// Quick update test subject
router.patch('/tests/:id/subject', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    const { subject } = req.body;

    const testRef = db.collection('tests').doc(id);
    const doc = await testRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: 'Test not found' });
    }

    const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
    if (!cleanSubject) {
      return res.status(400).json({ error: 'Subject cannot be empty' });
    }

    await testRef.set({
      subject: cleanSubject,
      updatedAt: new Date().toISOString()
    }, { merge: true });

    // Invalidate tests cache so registry reflects immediately
    invalidateTestsAndPoolCache();
    await logStaffActivity(req, 'update_test_subject', { testId: id, subject: cleanSubject });

    res.json({ success: true, subject: cleanSubject, message: 'Test subject updated successfully! 🎉' });
  } catch (err) {
    console.error('[Admin Update Test Subject Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update test subject.' });
  }
});

// Edit a generated test (questions, metadata, options, explanation)
router.put('/tests/:id', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    const { title, examId, examName, examIds, examNames, subject, mode, language, pattern, questions } = req.body;

    const testRef = db.collection('tests').doc(id);
    const doc = await testRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: 'Test not found' });
    }

    const existing = doc.data() || {};
    const timestamp = new Date().toISOString();

    const resolvedExamId = examId || (Array.isArray(examIds) && examIds[0]) || existing.examId || (existing.examIds && existing.examIds[0]) || '';
    const resolvedExamName = examName || (Array.isArray(examNames) && examNames[0]) || existing.examName || (existing.examNames && existing.examNames[0]) || '';
    const resolvedExamIds = Array.isArray(examIds) && examIds.length > 0 ? examIds : (existing.examIds || (resolvedExamId ? [resolvedExamId] : []));
    const resolvedExamNames = Array.isArray(examNames) && examNames.length > 0 ? examNames : (existing.examNames || (resolvedExamName ? [resolvedExamName] : []));

    let enrichedQuestions = existing.questions || [];
    if (Array.isArray(questions)) {
      enrichedQuestions = questions.map((q, index) => {
        let questionId = '';
        if (q.id !== undefined && q.id !== null && q.id !== '') {
          questionId = String(q.id).trim();
        }
        if (!questionId) {
          questionId = `q_${id}_${index}`;
        }

        return {
          id: questionId,
          question: q.question,
          options: q.options,
          correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
          explanation: q.explanation || '',
          subject: q.subject || subject || existing.subject || 'General Knowledge',
          difficulty: q.difficulty || 'medium',
          weightage: q.weightage || 'medium',
          timestamp: q.timestamp || timestamp,
          qType: q.qType || 'standard',
          assertion: q.assertion || '',
          reason: q.reason || '',
          columnI: q.columnI || [],
          columnII: q.columnII || [],
          statements: q.statements || [],
          statementLabels: q.statementLabels || [],
          topic: q.topic || '',
          sourcePattern: q.sourcePattern || '',
          yearTrend: q.yearTrend || '',
          expectedIn2026: q.expectedIn2026 === true
        };
      });
    }

    const testMode = mode || existing.mode || 'quiz';
    const testPattern = pattern || existing.pattern || {
      totalQuestions: enrichedQuestions.length,
      totalMarks: enrichedQuestions.length,
      durationMinutes: (testMode === 'mock' || testMode === 'pyq') ? 120 : 10,
      markingScheme: (testMode === 'mock' || testMode === 'pyq') ? '+1 for correct, -0.25 for incorrect' : '+1 for correct, 0 for incorrect'
    };

    const updatedTest = {
      ...existing,
      id: existing.id || id,
      title: title !== undefined ? String(title).trim() : (existing.title || ''),
      examId: resolvedExamId,
      examName: resolvedExamName,
      examIds: resolvedExamIds,
      examNames: resolvedExamNames,
      subject: subject || existing.subject || 'General',
      mode: testMode,
      language: language || existing.language || 'hindi',
      questions: enrichedQuestions,
      pattern: testPattern,
      updatedAt: timestamp
    };

    // Update in Firestore tests collection
    await testRef.set(updatedTest, { merge: true });
    console.log(`[Admin Test Update] Updated test ${id} ✅`);

    // Write updated questions to questions collection if provided
    if (Array.isArray(questions) && enrichedQuestions.length > 0) {
      const batch = db.batch();
      enrichedQuestions.forEach((q) => {
        const qRef = db.collection('questions').doc(q.id);
        batch.set(qRef, {
          id: q.id,
          question: q.question,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          subject: q.subject,
          difficulty: q.difficulty || 'medium',
          timestamp: q.timestamp || timestamp,
          examId: resolvedExamId,
          examName: resolvedExamName,
          examIds: updatedTest.examIds,
          examNames: updatedTest.examNames,
          testId: id,
          mode: testMode,
          language: language || existing.language || 'hindi',
          qType: q.qType || 'standard',
          assertion: q.assertion || '',
          reason: q.reason || '',
          columnI: q.columnI || [],
          columnII: q.columnII || [],
          statements: q.statements || [],
          statementLabels: q.statementLabels || [],
          topic: q.topic || '',
          sourcePattern: q.sourcePattern || '',
          yearTrend: q.yearTrend || '',
          expectedIn2026: q.expectedIn2026 === true
        }, { merge: true });
      });
      await batch.commit();
      console.log(`[Admin Test Update] Updated individual questions in questions collection ✅`);
    }

    // Invalidate tests cache so changes reflect immediately across app
    invalidateTestsAndPoolCache();
    invalidateCache(`test_detail_${id}`);

    await logStaffActivity(req, 'edit_test', { testId: id, title: updatedTest.title, examName: resolvedExamName, subject: updatedTest.subject, mode: testMode, language: updatedTest.language });

    res.json({ success: true, message: 'Test updated successfully', test: updatedTest });
  } catch (err) {
    console.error('[Admin Update Test Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update test.' });
  }
});

// ── Daily Quizes (Date-wise dedicated quizzes) ──

function getTodayIstDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function formatDailyQuizDateLabel(dateStr) {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC'
    });
  } catch {
    return dateStr;
  }
}

// GET /api/admin/daily-quizzes - List all date-wise Daily Quizes
router.get('/daily-quizzes', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const snapshot = await db.collection('tests').where('isDailyQuiz', '==', true).get();
    const list = snapshot.docs.map(doc => {
      const d = doc.data() || {};
      return {
        id: d.id || doc.id,
        title: d.title || '',
        quizDate: d.quizDate || '',
        examId: d.examId || 'all',
        examIds: d.examIds || ['all'],
        examName: d.examName || 'All Exams',
        examNames: d.examNames || ['All Exams'],
        subject: d.subject || 'Daily Quizes',
        mode: d.mode || 'quiz',
        language: d.language || 'hindi',
        totalQuestions: Array.isArray(d.questions) ? d.questions.length : (d.totalQuestions || 0),
        pattern: d.pattern,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt
      };
    });

    list.sort((a, b) => {
      if (a.quizDate && b.quizDate && a.quizDate !== b.quizDate) {
        return b.quizDate.localeCompare(a.quizDate);
      }
      const dateA = a.createdAt ? new Date(a.createdAt) : 0;
      const dateB = b.createdAt ? new Date(b.createdAt) : 0;
      return dateB - dateA;
    });

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({ success: true, quizzes: list });
  } catch (err) {
    console.error('[Admin Daily Quizzes Fetch Error]:', err.message);
    res.status(500).json({ error: 'Failed to load Daily Quizes.' });
  }
});

// POST /api/admin/daily-quizzes - Create or append questions to a date-wise Daily Quiz
router.post('/daily-quizzes', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const {
      quizDate: rawDate,
      title,
      language,
      durationMinutes,
      examIds,
      examNames,
      questions,
      appendToDate = true
    } = req.body;

    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'At least one question is required.' });
    }

    const validDateRe = /^\d{4}-\d{2}-\d{2}$/;
    const quizDate = validDateRe.test(String(rawDate || '').trim())
      ? String(rawDate).trim()
      : getTodayIstDateKey();

    const resolvedExamIds = Array.isArray(examIds) && examIds.length > 0 ? examIds : ['all'];
    const resolvedExamNames = Array.isArray(examNames) && examNames.length > 0 ? examNames : ['All Exams'];
    const primaryExamId = resolvedExamIds[0] || 'all';
    const primaryExamName = resolvedExamNames[0] || 'All Exams';
    const lang = language === 'english' ? 'english' : 'hindi';
    const timestamp = new Date().toISOString();

    let existingDoc = null;
    if (appendToDate !== false) {
      const existingSnap = await db.collection('tests').where('isDailyQuiz', '==', true).get();
      existingDoc = existingSnap.docs.find(doc => (doc.data()?.quizDate || '') === quizDate) || null;
    }

    const targetTestId = existingDoc ? (existingDoc.data()?.id || existingDoc.id) : `dq_${quizDate}_${Date.now()}`;
    const existingQuestions = existingDoc && Array.isArray(existingDoc.data()?.questions)
      ? existingDoc.data().questions
      : [];

    const enrichedNewQuestions = questions.map((q, index) => {
      const norm = normalizeQuestion(q);
      const qId = norm.id && String(norm.id).trim()
        ? String(norm.id).trim()
        : `q_${targetTestId}_${existingQuestions.length + index}_${Date.now()}`;
      return sanitizeForFirestore({
        id: qId,
        question: norm.question,
        options: norm.options,
        correctIndex: typeof norm.correctIndex === 'number' ? norm.correctIndex : 0,
        explanation: norm.explanation || '',
        subject: q.subject || 'Daily Quizes',
        difficulty: q.difficulty || 'medium',
        weightage: q.weightage || 'medium',
        timestamp,
        qType: norm.qType || 'standard',
        assertion: q.assertion || '',
        reason: q.reason || '',
        columnI: norm.columnI || [],
        columnII: norm.columnII || [],
        statements: norm.statements || [],
        statementLabels: norm.statementLabels || [],
        topic: q.topic || `Daily Quiz (${quizDate})`,
        quizDate
      });
    });

    const combinedQuestions = existingDoc
      ? [...existingQuestions, ...enrichedNewQuestions]
      : enrichedNewQuestions;

    const resolvedDuration = Math.max(1, parseInt(durationMinutes, 10) || (existingDoc?.data()?.pattern?.durationMinutes) || Math.max(5, combinedQuestions.length));
    const cleanTitle = (typeof title === 'string' && title.trim())
      ? title.trim()
      : (existingDoc?.data()?.title || `Daily Quiz - ${formatDailyQuizDateLabel(quizDate)}`);

    const testPattern = {
      totalQuestions: combinedQuestions.length,
      totalMarks: combinedQuestions.length,
      durationMinutes: resolvedDuration,
      markingScheme: '+1 for correct, 0 for incorrect'
    };

    const docPayload = {
      id: targetTestId,
      title: cleanTitle,
      isDailyQuiz: true,
      quizDate,
      examId: primaryExamId,
      examName: primaryExamName,
      examIds: resolvedExamIds,
      examNames: resolvedExamNames,
      subject: 'Daily Quizes',
      mode: 'quiz',
      language: lang,
      questions: combinedQuestions,
      pattern: testPattern,
      createdAt: existingDoc?.data()?.createdAt || timestamp,
      updatedAt: timestamp
    };

    await db.collection('tests').doc(targetTestId).set(docPayload, { merge: true });

    // Save newly added questions into questions collection
    const batch = db.batch();
    enrichedNewQuestions.forEach((q) => {
      const qRef = db.collection('questions').doc(q.id);
      batch.set(qRef, {
        ...q,
        examId: primaryExamId,
        examName: primaryExamName,
        examIds: resolvedExamIds,
        examNames: resolvedExamNames,
        testId: targetTestId,
        mode: 'quiz',
        language: lang,
        isDailyQuiz: true,
        quizDate
      }, { merge: true });
    });
    await batch.commit();

    invalidateTestsAndPoolCache();
    invalidateCache(`test_detail_${targetTestId}`);

    await logStaffActivity(req, existingDoc ? 'append_daily_quiz' : 'create_daily_quiz', {
      testId: targetTestId,
      quizDate,
      addedQuestions: enrichedNewQuestions.length,
      totalQuestions: combinedQuestions.length
    });

    res.json({
      success: true,
      merged: Boolean(existingDoc),
      test: {
        id: targetTestId,
        title: cleanTitle,
        quizDate,
        subject: 'Daily Quizes',
        mode: 'quiz',
        language: lang,
        totalQuestions: combinedQuestions.length,
        addedCount: enrichedNewQuestions.length,
        pattern: testPattern,
        createdAt: docPayload.createdAt,
        updatedAt: timestamp
      }
    });
  } catch (err) {
    console.error('[Admin Daily Quiz Save Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to save Daily Quiz.' });
  }
});

// GET /api/admin/users - Retrieves all user profiles
router.get('/users', verifyAdmin, async (req, res) => {
  try {
    // 1. List all users from Firebase Auth
    const authUsers = await listAllAuthUsers();

    // 2. Fetch all user documents from Firestore
    const snapshot = await db.collection('users').get();
    const firestoreUsersMap = {};
    snapshot.forEach(doc => {
      firestoreUsersMap[doc.id] = doc.data();
    });

    // 3. Merge Auth details with Firestore metrics
    const users = authUsers.map(user => {
      const fDoc = firestoreUsersMap[user.uid] || {};
      
      const email = user.email || '';
      const displayId = email.endsWith('@studyworld.app') ? email.split('@')[0] : email;

      return {
        uid: user.uid,
        email: email,
        displayId: displayId,
        displayName: user.displayName || displayId,
        createdAt: user.metadata.creationTime,
        lastSignInTime: user.metadata.lastSignInTime,
        isAdmin: !!(user.customClaims && user.customClaims.admin),
        isStaff: !!(user.customClaims && user.customClaims.staff),
        roles: (user.customClaims && user.customClaims.roles) || [],
        disabled: user.disabled || false,
        mobile: fDoc.mobile || '',
        username: fDoc.username || '',
        points: fDoc.points !== undefined ? fDoc.points : 120, // default match client initial
        streak: fDoc.streak?.count || 0,
        mcqsSolved: fDoc.mcqsSolved !== undefined ? fDoc.mcqsSolved : 25, // default match client initial
        testResultsCount: Array.isArray(fDoc.testResults) ? fDoc.testResults.length : 0,
        ...(() => {
          const access = getUserAccessState(fDoc);
          return {
            isPaid: isPaidPlanActive(fDoc),
            isFreePass: access.isFreePass,
            plan: access.needsFreePassGrant ? 'free_pass' : access.plan,
            planExpiresAt: access.expiresAt || null
          };
        })()
      };
    });

    res.json(users);
  } catch (err) {
    console.error('[Admin Get Users Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve registered users list.' });
  }
});

// GET /api/admin/users/orphans - Lists Firestore user docs with no matching Firebase Auth account
router.get('/users/orphans', verifyAdmin, async (req, res) => {
  try {
    const { orphans } = await findOrphanedFirestoreUserDocs();
    res.json({ count: orphans.length, orphans });
  } catch (err) {
    console.error('[Admin Get Orphan Users Error]:', err.message);
    res.status(500).json({ error: 'Failed to inspect orphaned user documents.' });
  }
});

// DELETE /api/admin/users/orphans - Removes Firestore user docs whose Firebase Auth account no longer exists
router.delete('/users/orphans', verifyAdmin, async (req, res) => {
  try {
    const { orphans } = await findOrphanedFirestoreUserDocs();
    if (orphans.length === 0) {
      invalidateUserStatsAndRankingCaches();
      return res.json({ success: true, deletedCount: 0 });
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < orphans.length; i += CHUNK_SIZE) {
      const batch = db.batch();
      for (const orphan of orphans.slice(i, i + CHUNK_SIZE)) {
        batch.delete(db.collection('users').doc(orphan.uid));
      }
      await batch.commit();
    }

    invalidateUserStatsAndRankingCaches();
    await logStaffActivity(req, 'cleanup_orphan_user_docs', {
      deletedCount: orphans.length,
      uids: orphans.map((o) => o.uid)
    });

    console.log(`[Admin Orphan Users Cleanup] Deleted ${orphans.length} orphaned Firestore user doc(s) ✅`);
    res.json({ success: true, deletedCount: orphans.length });
  } catch (err) {
    console.error('[Admin Delete Orphan Users Error]:', err.message);
    res.status(500).json({ error: 'Failed to clean up orphaned user documents.' });
  }
});

// POST /api/admin/users/:uid/tier - Toggles or sets user tier (paid/free)
router.post('/users/:uid/tier', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;
    const { isPaid, plan } = req.body;

    if (isPaid === undefined && plan === undefined) {
      return res.status(400).json({ error: 'Tier status fields (isPaid or plan) are required' });
    }

    const updates = {};
    if (isPaid !== undefined) {
      updates.isPaid = !!isPaid;
    }
    if (plan !== undefined) {
      if (plan === 'paid') {
        updates.plan = 'paid';
        updates.isPaid = true;
      } else if (plan === 'free_pass') {
        const now = new Date();
        const expiry = new Date(now.getTime());
        expiry.setMonth(expiry.getMonth() + 3);
        updates.plan = 'free_pass';
        updates.isPaid = false;
        updates.freePassGranted = true;
        updates.freePassStartedAt = admin.firestore.Timestamp.fromDate(now);
        updates.freePassExpiresAt = admin.firestore.Timestamp.fromDate(expiry);
      } else {
        updates.plan = 'free';
        updates.isPaid = false;
        updates.freePassGranted = true;
        updates.freePassExpiresAt = admin.firestore.Timestamp.fromDate(new Date());
      }
    } else if (isPaid !== undefined) {
      updates.plan = isPaid ? 'paid' : 'free';
      if (!isPaid) {
        updates.freePassGranted = true;
        updates.freePassExpiresAt = admin.firestore.Timestamp.fromDate(new Date());
      }
    }

    updates.updatedAt = admin.firestore.FieldValue.serverTimestamp();

    await db.collection('users').doc(uid).set(updates, { merge: true });
    console.log(`[Admin User Tier Update] Updated user ${uid} tier to ${updates.plan} ✅`);
    res.json({ success: true, uid, plan: updates.plan, isPaid: updates.isPaid });
  } catch (err) {
    console.error('[Admin Update User Tier Error]:', err.message);
    res.status(500).json({ error: 'Failed to update user tier status.' });
  }
});

// POST /api/admin/users/:uid/status - Block or activate a user account
router.post('/users/:uid/status', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;
    const { disabled } = req.body;

    if (disabled === undefined) {
      return res.status(400).json({ error: 'disabled status field (boolean) is required' });
    }

    // 1. Update in Firebase Authentication
    await authAdmin.updateUser(uid, { disabled: !!disabled });

    // 2. Sync to Firestore user document
    await db.collection('users').doc(uid).set({ 
      disabled: !!disabled,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    console.log(`[Admin User Status Update] Set user ${uid} disabled status to ${!!disabled} ✅`);
    res.json({ success: true, uid, disabled: !!disabled });
  } catch (err) {
    console.error('[Admin Update User Status Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update user status.' });
  }
});

// GET /api/admin/users/:uid/details - Full user data (profile, testResults, typingResults, topicProgress, etc.)
router.get('/users/:uid/details', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;

    // 1. Fetch Firebase Auth profile
    let authUser = null;
    try {
      authUser = await authAdmin.getUser(uid);
    } catch (e) {
      console.warn(`[Admin User Details] Auth user ${uid} not found:`, e.message);
    }

    // 2. Fetch Firestore user document
    const userDoc = await db.collection('users').doc(uid).get();
    const firestoreData = userDoc.exists ? userDoc.data() : {};

    // 3. Fetch topic mastery records if any
    const masterySnap = await db.collection('topic_mastery').where('userId', '==', uid).get();
    const topicMasteryList = masterySnap.docs.map(doc => doc.data());

    res.json({
      uid,
      auth: authUser ? {
        email: authUser.email,
        displayName: authUser.displayName,
        phoneNumber: authUser.phoneNumber,
        photoURL: authUser.photoURL,
        disabled: authUser.disabled,
        emailVerified: authUser.emailVerified,
        creationTime: authUser.metadata.creationTime,
        lastSignInTime: authUser.metadata.lastSignInTime,
        customClaims: authUser.customClaims || {}
      } : null,
      firestore: firestoreData,
      topicMastery: topicMasteryList
    });
  } catch (err) {
    console.error('[Admin User Details Error]:', err.message);
    res.status(500).json({ error: 'Failed to fetch user full details.' });
  }
});

// POST /api/admin/users/:uid/profile - Admin updates user profile (name, email, mobile, username)
router.post('/users/:uid/profile', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;
    const { displayName, email, mobile, username } = req.body;

    const authUpdates = {};
    const firestoreUpdates = {
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (displayName !== undefined) {
      const cleanName = String(displayName).trim().slice(0, 100);
      authUpdates.displayName = cleanName;
      firestoreUpdates.displayName = cleanName;
    }

    if (email !== undefined && email.trim()) {
      const cleanEmail = String(email).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Invalid email address format' });
      }
      authUpdates.email = cleanEmail;
      firestoreUpdates.email = cleanEmail;
    }

    if (mobile !== undefined) {
      firestoreUpdates.mobile = String(mobile).trim().slice(0, 20);
    }

    if (username !== undefined) {
      firestoreUpdates.username = String(username).trim().slice(0, 50);
    }

    // Update in Firebase Auth if needed — abort before Firestore write on Auth failure to keep accounts synced
    if (Object.keys(authUpdates).length > 0) {
      try {
        await authAdmin.updateUser(uid, authUpdates);
      } catch (authErr) {
        console.error('[Admin User Profile Auth Update Error]:', authErr.message);
        return res.status(400).json({ error: authErr.message || 'Failed to update user in Firebase Auth' });
      }
    }

    // Update in Firestore
    await db.collection('users').doc(uid).set(firestoreUpdates, { merge: true });
    invalidateUserStatsAndRankingCaches(uid);

    await logStaffActivity(req, 'admin_update_user_profile', {
      targetUid: uid,
      updates: { ...authUpdates, ...firestoreUpdates }
    });

    console.log(`[Admin User Profile Update] Updated user ${uid} profile ✅`);
    res.json({
      success: true,
      uid,
      profile: {
        displayName: firestoreUpdates.displayName,
        email: firestoreUpdates.email,
        mobile: firestoreUpdates.mobile,
        username: firestoreUpdates.username
      }
    });
  } catch (err) {
    console.error('[Admin Update User Profile Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update user profile.' });
  }
});

// POST /api/admin/users/:uid/email - Admin updates user email directly
router.post('/users/:uid/email', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ error: 'New email address is required' });
    }

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return res.status(400).json({ error: 'Invalid email address format' });
    }

    // 1. Update in Firebase Authentication
    await authAdmin.updateUser(uid, { email: trimmedEmail });

    // 2. Sync to Firestore user document
    await db.collection('users').doc(uid).set({ 
      email: trimmedEmail,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    invalidateUserStatsAndRankingCaches(uid);

    // 3. Log staff/admin activity
    await logStaffActivity(req, 'admin_update_user_email', { targetUid: uid, newEmail: trimmedEmail });

    console.log(`[Admin User Email Update] Set user ${uid} email to ${trimmedEmail} ✅`);
    res.json({ success: true, uid, email: trimmedEmail });
  } catch (err) {
    console.error('[Admin Update User Email Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update user email address.' });
  }
});

// DELETE /api/admin/users/:uid - Permanently deletes a user account
router.delete('/users/:uid', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;

    // 1. Delete from Firebase Authentication
    try {
      await authAdmin.deleteUser(uid);
    } catch (authErr) {
      if (authErr.code === 'auth/user-not-found') {
        console.warn(`[Admin User Delete Warning] User ${uid} not found in Firebase Auth during deletion.`);
      } else {
        throw authErr;
      }
    }

    // 2. Delete from Firestore users collection
    await db.collection('users').doc(uid).delete();
    invalidateUserStatsAndRankingCaches(uid);

    console.log(`[Admin User Delete] Deleted user account ${uid} permanently ✅`);
    res.json({ success: true, message: 'User deleted successfully' });
  } catch (err) {
    console.error('[Admin Delete User Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to delete user account.' });
  }
});

// POST /api/admin/syllabus/save - Save or update a syllabus configuration in Firestore
router.post('/syllabus/save', verifyStaffOrAdmin('syllabus'), async (req, res) => {
  try {
    const exam = req.body;
    if (!exam || !exam.id || !exam.name) {
      return res.status(400).json({ error: 'Invalid syllabus payload. id and name are required.' });
    }

    // Strip heavy studyNotes from topics before saving to syllabi collection to respect Firestore's 1MB limit
    if (Array.isArray(exam.subjects)) {
      exam.subjects.forEach(sub => {
        if (Array.isArray(sub.chapters)) {
          sub.chapters.forEach(chap => {
            if (Array.isArray(chap.topics)) {
              chap.topics.forEach(top => {
                if (top.studyNotes) {
                  top.hasStudyNotes = true;
                  delete top.studyNotes;
                }
              });
            }
          });
        }
      });
    }

    // Save to firestore collection 'syllabi'
    const cleanExam = sanitizeForFirestore({
      ...exam,
      updatedAt: new Date().toISOString()
    });
    await db.collection('syllabi').doc(exam.id).set(cleanExam);

    console.log(`[Admin Syllabus Save] Saved/updated syllabus config ${exam.id} ✅`);

    invalidateSyllabiCatalog();
    await logStaffActivity(req, 'save_syllabus', { id: exam.id, name: exam.name });

    res.json({ success: true, exam });
  } catch (err) {
    console.error('[Admin Syllabus Save Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to save syllabus configuration.' });
  }
});


// POST /api/admin/syllabus/generate-notes - Generate structured CG GURU premium study notes from educator raw material
router.post('/syllabus/generate-notes', verifyStaffOrAdmin('syllabus'), async (req, res) => {
  try {
    const { topicName, topicNameHi, subjectName, examName, targetExams, rawMaterial, provider } = req.body;
    if (!topicName && !rawMaterial) {
      return res.status(400).json({ error: 'topicName or rawMaterial is required' });
    }

    const { generatePdfStudyNotes } = require('../services/aiManager');
    const result = await generatePdfStudyNotes({
      topicName: topicName || topicNameHi,
      topicNameHi: topicNameHi || topicName,
      subjectName,
      examName,
      targetExams: Array.isArray(targetExams) ? targetExams : ['CGPSC', 'CG Vyapam', 'Chhattisgarh Police', 'SI', 'Patwari', 'Teacher', 'State Exams'],
      rawMaterial: rawMaterial || '',
      provider: provider || 'gemini'
    });

    res.json(result);
  } catch (err) {
    console.error('[Admin Generate Study Notes Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to generate study notes' });
  }
});

// POST /api/admin/syllabus/topic-pdf - Upload and attach PDF notes to a topic in Supabase Storage
router.post('/syllabus/topic-pdf', verifyStaffOrAdmin('syllabus'), upload.single('pdfFile'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'PDF file is required' });
    const { examId, topicId, examData } = req.body;
    if (!examId || !topicId) return res.status(400).json({ error: 'examId and topicId are required' });

    // Verify PDF format
    const isPdf = req.file.mimetype === 'application/pdf' || req.file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      return res.status(400).json({ error: 'Only PDF files are allowed' });
    }

    // 1. Upload file buffer to Supabase Storage
    const cleanFileName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `topics/${examId}/${topicId}_${Date.now()}_${cleanFileName}`;
    await uploadTopicPdf(storagePath, req.file.buffer, 'application/pdf');

    // 2. Fetch or initialize syllabus document in Firestore
    const docRef = db.collection('syllabi').doc(examId);
    const docSnap = await docRef.get();
    let examObj = null;

    if (docSnap.exists) {
      examObj = docSnap.data();
    } else if (examData) {
      try {
        examObj = typeof examData === 'string' ? JSON.parse(examData) : examData;
      } catch (parseErr) {
        console.warn('[Parse ExamData Error]:', parseErr.message);
      }
    }

    if (!examObj) {
      // Clean up uploaded file if exam not found
      try { await deleteTopicPdf(storagePath); } catch (_) {}
      return res.status(404).json({ error: 'Exam syllabus configuration not found. Please provide examData.' });
    }

    // 3. Find target topic and attach PDF metadata
    // 3. Find target topic and attach PDF metadata
    let topicFound = false;
    let oldPdfPath = null;

    const attachPdfToTopic = (top) => {
      if (top && (top.id === topicId || String(top.id) === String(topicId))) {
        topicFound = true;
        oldPdfPath = top.pdfPath;
        top.pdfPath = storagePath;
        top.pdfName = req.file.originalname;
        top.pdfSize = req.file.size;
        top.pdfUpdatedAt = new Date().toISOString();
      }
    };

    if (Array.isArray(examObj.subjects)) {
      examObj.subjects.forEach(sub => {
        if (Array.isArray(sub.chapters)) {
          sub.chapters.forEach(chap => {
            if (Array.isArray(chap.topics)) {
              chap.topics.forEach(attachPdfToTopic);
            }
          });
        }
        if (Array.isArray(sub.topics)) {
          sub.topics.forEach(attachPdfToTopic);
        }
      });
    }

    if (!topicFound) {
      try { await deleteTopicPdf(storagePath); } catch (_) {}
      return res.status(404).json({ error: `Topic "${topicId}" not found in syllabus for exam "${examId}".` });
    }

    // 4. Clean up old PDF if replacing
    if (oldPdfPath && oldPdfPath !== storagePath) {
      try { await deleteTopicPdf(oldPdfPath); } catch (_) {}
    }

    // 5. Save updated syllabus config in Firestore (stripping any bulky studyNotes)
    if (Array.isArray(examObj.subjects)) {
      examObj.subjects.forEach(sub => {
        if (Array.isArray(sub.chapters)) {
          sub.chapters.forEach(chap => {
            if (Array.isArray(chap.topics)) {
              chap.topics.forEach(top => {
                if (top.studyNotes) {
                  top.hasStudyNotes = true;
                  delete top.studyNotes;
                }
              });
            }
          });
        }
        if (Array.isArray(sub.topics)) {
          sub.topics.forEach(top => {
            if (top.studyNotes) {
              top.hasStudyNotes = true;
              delete top.studyNotes;
            }
          });
        }
      });
    }
    examObj.id = examId;
    examObj.updatedAt = new Date().toISOString();
    const cleanExamObj = sanitizeForFirestore(examObj);
    await docRef.set(cleanExamObj);

    invalidateSyllabiCatalog();
    invalidateCache('topic_pdf');
    invalidateCache(topicId);
    invalidateCache(examId);
    await logStaffActivity(req, 'upload_topic_pdf', { examId, topicId, pdfName: req.file.originalname, storagePath });

    res.json({
      success: true,
      message: 'PDF notes uploaded to Supabase and attached successfully! 📄',
      topicId,
      pdfPath: storagePath,
      pdfName: req.file.originalname,
      pdfSize: req.file.size,
      exam: examObj
    });
  } catch (err) {
    console.error('[Upload Topic PDF Error]:', err);
    res.status(500).json({ error: err.message || 'Failed to upload topic PDF notes' });
  }
});

// DELETE /api/admin/syllabus/topic-pdf - Detach and remove topic PDF from Supabase and Firestore
router.delete('/syllabus/topic-pdf', verifyStaffOrAdmin('syllabus'), async (req, res) => {
  try {
    const { examId, topicId, examData } = req.body;
    if (!examId || !topicId) return res.status(400).json({ error: 'examId and topicId are required' });

    const docRef = db.collection('syllabi').doc(examId);
    const docSnap = await docRef.get();
    let examObj = null;

    if (docSnap.exists) {
      examObj = docSnap.data();
    } else if (examData) {
      try {
        examObj = typeof examData === 'string' ? JSON.parse(examData) : examData;
      } catch (parseErr) {
        console.warn('[Parse ExamData Error]:', parseErr.message);
      }
    }

    let topicFound = false;
    let oldPdfPath = null;

    const detachPdf = (top) => {
      if (top && (top.id === topicId || String(top.id) === String(topicId))) {
        topicFound = true;
        if (top.pdfPath) oldPdfPath = top.pdfPath;
        delete top.pdfPath;
        delete top.pdfName;
        delete top.pdfSize;
        delete top.pdfUpdatedAt;
      }
    };

    if (examObj && Array.isArray(examObj.subjects)) {
      examObj.subjects.forEach(sub => {
        if (Array.isArray(sub.chapters)) {
          sub.chapters.forEach(chap => {
            if (Array.isArray(chap.topics)) {
              chap.topics.forEach(detachPdf);
            }
          });
        }
        if (Array.isArray(sub.topics)) {
          sub.topics.forEach(detachPdf);
        }
      });
    }

    if (oldPdfPath) {
      try { await deleteTopicPdf(oldPdfPath); } catch (_) {}
    }

    if (examObj) {
      examObj.updatedAt = new Date().toISOString();
      const cleanExamObj = sanitizeForFirestore(examObj);
      await docRef.set(cleanExamObj);
    }

    invalidateSyllabiCatalog();
    invalidateCache('topic_pdf');
    invalidateCache(topicId);
    invalidateCache(examId);
    await logStaffActivity(req, 'delete_topic_pdf', { examId, topicId });

    res.json({ success: true, message: 'PDF notes detached from topic successfully.', exam: examObj });
  } catch (err) {
    console.error('[Delete Topic PDF Error]:', err);
    res.status(500).json({ error: err.message || 'Failed to delete topic PDF.' });
  }
});

// POST /api/admin/syllabus/topic-notes - Save formatted interactive study notes (JSON) directly to topic
router.post('/syllabus/topic-notes', verifyStaffOrAdmin('syllabus'), async (req, res) => {
  try {
    const { examId, topicId, studyNotes, examData } = req.body;
    if (!examId || !topicId || !studyNotes) {
      return res.status(400).json({ error: 'examId, topicId, and studyNotes are required' });
    }

    const docRef = db.collection('syllabi').doc(examId);
    const docSnap = await docRef.get();
    let examObj = null;

    if (docSnap.exists) {
      examObj = docSnap.data();
    } else if (examData) {
      try {
        examObj = typeof examData === 'string' ? JSON.parse(examData) : examData;
      } catch (parseErr) {
        console.warn('[Parse ExamData Error]:', parseErr.message);
      }
    }

    if (!examObj) {
      return res.status(404).json({ error: 'Exam syllabus configuration not found.' });
    }

    // 1. Always save the full formatted study notes in dedicated collection 'topic_study_notes'
    const cleanNotes = sanitizeForFirestore(studyNotes);
    await db.collection('topic_study_notes').doc(`${examId}_${topicId}`).set({
      examId,
      topicId,
      studyNotes: cleanNotes,
      updatedAt: new Date().toISOString()
    });

    // 2. In syllabus document, only store metadata flags
    let topicFound = false;
    const markTopicNotes = (top) => {
      if (top && (top.id === topicId || String(top.id) === String(topicId))) {
        topicFound = true;
        top.hasStudyNotes = true;
        top.notesUpdatedAt = new Date().toISOString();
      }
      if (top && top.studyNotes) {
        top.hasStudyNotes = true;
        delete top.studyNotes;
      }
    };

    if (Array.isArray(examObj.subjects)) {
      examObj.subjects.forEach(sub => {
        if (Array.isArray(sub.chapters)) {
          sub.chapters.forEach(chap => {
            if (Array.isArray(chap.topics)) {
              chap.topics.forEach(markTopicNotes);
            }
          });
        }
        if (Array.isArray(sub.topics)) {
          sub.topics.forEach(markTopicNotes);
        }
      });
    }

    examObj.id = examId;
    examObj.updatedAt = new Date().toISOString();
    const cleanExamObj = sanitizeForFirestore(examObj);
    await docRef.set(cleanExamObj);

    invalidateSyllabiCatalog();
    invalidateCache('topic_notes');
    invalidateCache(topicId);
    invalidateCache(examId);
    await logStaffActivity(req, 'save_topic_study_notes', { examId, topicId });

    res.json({
      success: true,
      message: 'Formatted study notes saved to topic successfully! 📖✨',
      topicId,
      exam: examObj
    });
  } catch (err) {
    console.error('[Save Topic Notes Error]:', err);
    res.status(500).json({ error: err.message || 'Failed to save study notes to topic' });
  }
});

// DELETE /api/admin/syllabus/topic-notes - Remove formatted study notes from topic
router.delete('/syllabus/topic-notes', verifyStaffOrAdmin('syllabus'), async (req, res) => {
  try {
    const { examId, topicId, examData, deleteCrossExam } = req.body;
    if (!examId || !topicId) {
      return res.status(400).json({ error: 'examId and topicId are required' });
    }

    const docRef = db.collection('syllabi').doc(examId);
    const docSnap = await docRef.get();
    let examObj = null;

    if (docSnap.exists) {
      examObj = docSnap.data();
    } else if (examData) {
      try {
        examObj = typeof examData === 'string' ? JSON.parse(examData) : examData;
      } catch (parseErr) {
        console.warn('[Parse ExamData Error]:', parseErr.message);
      }
    }

    let topicFound = false;

    const clearTopicNotes = (top) => {
      if (top && (top.id === topicId || String(top.id) === String(topicId))) {
        topicFound = true;
        delete top.studyNotes;
        delete top.hasStudyNotes;
        delete top.notesUpdatedAt;
      }
      if (top && top.studyNotes) {
        top.hasStudyNotes = true;
        delete top.studyNotes;
      }
    };

    if (examObj && Array.isArray(examObj.subjects)) {
      examObj.subjects.forEach(sub => {
        if (Array.isArray(sub.chapters)) {
          sub.chapters.forEach(chap => {
            if (Array.isArray(chap.topics)) {
              chap.topics.forEach(clearTopicNotes);
            }
          });
        }
        if (Array.isArray(sub.topics)) {
          sub.topics.forEach(clearTopicNotes);
        }
      });
    }

    if (examObj) {
      examObj.updatedAt = new Date().toISOString();
      const cleanExamObj = sanitizeForFirestore(examObj);
      await docRef.set(cleanExamObj);
    }

    // 1. Delete document from 'topic_study_notes'
    try {
      await db.collection('topic_study_notes').doc(`${examId}_${topicId}`).delete();
    } catch (_) {}

    // 2. Also delete any matching copies in 'topic_study_notes'
    try {
      const qSnap = await db.collection('topic_study_notes').where('topicId', '==', topicId).get();
      for (const d of qSnap.docs) {
        const dData = d.data();
        if (dData.examId === examId || !dData.examId || d.id === `${examId}_${topicId}` || examId === 'cgv_master' || deleteCrossExam) {
          await d.ref.delete();
        }
      }
    } catch (_) {}

    // 3. If deleted from or deleteCrossExam is true, also delete cgv_master doc
    if (examId === 'cgv_master' || deleteCrossExam) {
      try {
        await db.collection('topic_study_notes').doc(`cgv_master_${topicId}`).delete();
      } catch (_) {}
    }

    // 4. Invalidate all memory and disk caches
    invalidateSyllabiCatalog();
    invalidateCache('topic_notes');
    invalidateCache(topicId);
    invalidateCache(examId);

    await logStaffActivity(req, 'delete_topic_study_notes', { examId, topicId });

    res.json({ success: true, message: 'Study notes removed from topic.', exam: examObj });
  } catch (err) {
    console.error('[Delete Topic Notes Error]:', err);
    res.status(500).json({ error: err.message || 'Failed to delete study notes.' });
  }
});

// DELETE /api/admin/syllabus/:id - Delete a custom syllabus configuration from Firestore
router.delete('/syllabus/:id', verifyStaffOrAdmin('syllabus'), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (id === 'topic-notes' || id === 'topic-pdf') {
      return next();
    }
    await db.collection('syllabi').doc(id).delete();
    console.log(`[Admin Syllabus Delete] Deleted custom syllabus ${id} ✅`);

    invalidateSyllabiCatalog();
    await logStaffActivity(req, 'delete_syllabus', { id });

    res.json({ success: true, message: 'Custom syllabus deleted successfully.' });
  } catch (err) {
    console.error('[Admin Delete Syllabus Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete custom syllabus.' });
  }
});

// ── Staff Management Routes (verifyAdmin-only) ──

// GET /api/admin/staffs - Lists all staff accounts
router.get('/staffs', verifyAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection('staffs').orderBy('createdAt', 'desc').get();
    const staffs = snapshot.docs.map(doc => doc.data());
    res.json(staffs);
  } catch (err) {
    console.error('[Admin Get Staffs Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve staff accounts.' });
  }
});

// POST /api/admin/staff/generate - Generates a new staff account
router.post('/staff/generate', verifyAdmin, async (req, res) => {
  try {
    const { staffId, password, roles } = req.body;

    if (!staffId || !password || !Array.isArray(roles)) {
      return res.status(400).json({ error: 'staffId, password, and roles (array) are required' });
    }

    const trimmedId = staffId.trim();
    if (!trimmedId) {
      return res.status(400).json({ error: 'staffId cannot be empty' });
    }

    const email = `${trimmedId.toLowerCase()}@studyworld.app`;

    // 1. Create user in Firebase Auth
    const userRecord = await authAdmin.createUser({
      email,
      password,
      displayName: trimmedId,
    });

    // 2. Set Custom Claims: staff: true, roles
    await authAdmin.setCustomUserClaims(userRecord.uid, {
      staff: true,
      roles
    });

    // 3. Save to Firestore 'staffs' collection
    const staffDoc = {
      uid: userRecord.uid,
      staffId: trimmedId,
      email,
      roles,
      createdAt: new Date().toISOString()
    };

    await db.collection('staffs').doc(userRecord.uid).set(staffDoc);

    console.log(`[Admin Staff Generate] Generated staff ${trimmedId} (${userRecord.uid}) ✅`);
    res.json({ success: true, staff: staffDoc });
  } catch (err) {
    console.error('[Admin Staff Generate Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to generate staff account.' });
  }
});

// PUT /api/admin/staffs/:uid/roles - Updates roles for a staff member
router.put('/staffs/:uid/roles', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;
    const { roles } = req.body;

    if (!Array.isArray(roles)) {
      return res.status(400).json({ error: 'roles (array) is required' });
    }

    // 1. Check if staff exists in Firestore
    const staffRef = db.collection('staffs').doc(uid);
    const staffDoc = await staffRef.get();
    if (!staffDoc.exists) {
      return res.status(404).json({ error: 'Staff account not found' });
    }

    // 2. Update claims in Firebase Auth
    await authAdmin.setCustomUserClaims(uid, {
      staff: true,
      roles
    });

    // 3. Update document in Firestore
    await staffRef.update({
      roles,
      updatedAt: new Date().toISOString()
    });

    console.log(`[Admin Staff Roles Update] Updated roles for staff UID ${uid} to: ${roles.join(', ')} ✅`);
    res.json({ success: true, uid, roles });
  } catch (err) {
    console.error('[Admin Staff Roles Update Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to update staff roles.' });
  }
});

// DELETE /api/admin/staffs/:uid - Revokes staff status (demotes staff)
router.delete('/staffs/:uid', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;

    // 1. Reset Custom Claims in Firebase Auth (remove staff: true)
    try {
      await authAdmin.setCustomUserClaims(uid, {});
    } catch (authErr) {
      if (authErr.code === 'auth/user-not-found') {
        console.warn(`[Admin Staff Revoke Warning] User ${uid} not found in Firebase Auth during claim revocation. Proceeding to delete Firestore record.`);
      } else {
        throw authErr;
      }
    }

    // 2. Delete from Firestore staffs collection
    await db.collection('staffs').doc(uid).delete();

    // 3. Log staff revocation activity
    await logStaffActivity(req, 'revoke_staff_status', { uid });

    console.log(`[Admin Staff Revoke] Revoked staff status for UID ${uid} ✅`);
    res.json({ success: true, message: 'Staff status revoked successfully.' });
  } catch (err) {
    console.error('[Admin Staff Revoke Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to revoke staff status.' });
  }
});

// POST /api/admin/users/:uid/promote - Converts a student user into a staff member
router.post('/users/:uid/promote', verifyAdmin, async (req, res) => {
  try {
    const { uid } = req.params;
    const { roles } = req.body;

    if (!Array.isArray(roles)) {
      return res.status(400).json({ error: 'roles (array) is required' });
    }

    // 1. Fetch user from Firebase Auth
    const userRecord = await authAdmin.getUser(uid);
    const email = userRecord.email || '';
    const displayId = email.endsWith('@studyworld.app') ? email.split('@')[0] : email;

    // 2. Preserve existing custom claims (e.g., admin: true) while adding staff roles
    const existingClaims = userRecord.customClaims || {};
    await authAdmin.setCustomUserClaims(uid, {
      ...existingClaims,
      staff: true,
      roles
    });

    // 3. Create staff profile in Firestore 'staffs' collection
    const staffDoc = {
      uid,
      staffId: userRecord.displayName || displayId,
      email,
      roles,
      createdAt: new Date().toISOString()
    };

    await db.collection('staffs').doc(uid).set(staffDoc);

    // 4. Log staff conversion activity
    await logStaffActivity(req, 'promote_user_to_staff', { uid, email, roles });

    console.log(`[Admin User Promote] Promoted user ${uid} to staff with roles: ${roles.join(', ')} ✅`);
    res.json({ success: true, uid, roles });
  } catch (err) {
    console.error('[Admin Promote User Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to promote user to staff.' });
  }
});

// GET /api/admin/logs/user - Retrieves user activity logs
router.get('/logs/user', verifyAdmin, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 1000;
    
    // 1. Fetch from activity_logs
    const activitySnapshot = await db.collection('activity_logs').orderBy('timestamp', 'desc').limit(limit).get();
    
    // 2. Fetch from mcq_attempts
    const mcqSnapshot = await db.collection('mcq_attempts').orderBy('timestamp', 'desc').limit(limit).get();

    // 3. Fetch all users from Firebase Auth to map uid to readable userID/email prefix
    const listUsersResult = await authAdmin.listUsers(1000);
    const authUsers = listUsersResult.users;
    
    // Fetch all user docs to map userId to display name
    const usersSnapshot = await db.collection('users').get();
    const firestoreUsersMap = {};
    usersSnapshot.forEach(doc => {
      firestoreUsersMap[doc.id] = doc.data();
    });

    const userMap = {};
    authUsers.forEach(user => {
      const fDoc = firestoreUsersMap[user.uid] || {};
      const email = user.email || '';
      const displayId = email.endsWith('@studyworld.app') ? email.split('@')[0] : email;
      userMap[user.uid] = {
        displayName: user.displayName || fDoc.displayName || displayId,
        displayId: displayId
      };
    });

    const combinedLogs = [];

    // Map activity logs
    activitySnapshot.forEach(doc => {
      const d = doc.data();
      const ts = d.timestamp;
      const formattedTimestamp = ts?.toDate ? ts.toDate().toISOString() : (ts || new Date().toISOString());
      const userInfo = userMap[d.userId] || { displayName: d.userId, displayId: d.userId };
      
      combinedLogs.push({
        id: doc.id,
        userId: d.userId,
        userName: userInfo.displayName,
        userDisplayId: userInfo.displayId,
        examId: d.examId || 'general',
        activityType: d.activityType,
        subjectId: d.subjectId || 'general',
        topicId: d.topicId || 'general',
        timeSpentSeconds: d.timeSpentSeconds || 0,
        timestamp: formattedTimestamp
      });
    });

    // Map MCQ attempts
    mcqSnapshot.forEach(doc => {
      const d = doc.data();
      const ts = d.timestamp;
      const formattedTimestamp = ts?.toDate ? ts.toDate().toISOString() : (ts || new Date().toISOString());
      const userInfo = userMap[d.userId] || { displayName: d.userId, displayId: d.userId };
      
      combinedLogs.push({
        id: doc.id,
        userId: d.userId,
        userName: userInfo.displayName,
        userDisplayId: userInfo.displayId,
        examId: d.examId || 'general',
        activityType: 'mcq_attempt',
        subjectId: d.subjectId || 'general',
        topicId: d.topicId || 'general',
        timeSpentSeconds: d.responseTimeMs ? Math.round(d.responseTimeMs / 1000) : 0,
        timestamp: formattedTimestamp
      });
    });

    // Sort combined logs by timestamp desc
    combinedLogs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // Slice to match limit
    res.json(combinedLogs.slice(0, limit));
  } catch (err) {
    console.error('[Admin Get User Logs Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve user activity logs.' });
  }
});

// GET /api/admin/logs/staff - Retrieves staff action logs
router.get('/logs/staff', verifyAdmin, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const snapshot = await db.collection('staff_logs').orderBy('timestamp', 'desc').limit(limit).get();
    const logs = snapshot.docs.map(doc => {
      const d = doc.data();
      return {
        id: doc.id,
        uid: d.uid,
        staffId: d.staffId,
        email: d.email,
        actorType: d.actorType || 'staff',
        action: d.action,
        details: d.details || {},
        timestamp: d.timestamp
      };
    });
    res.json(logs);
  } catch (err) {
    console.error('[Admin Get Staff Logs Error]:', err.message);
    res.status(500).json({ error: 'Failed to retrieve staff activity logs.' });
  }
});

// GET /api/admin/feedbacks - Retrieve all user feedbacks (admin only)
router.get('/feedbacks', verifyAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection('feedbacks').orderBy('createdAt', 'desc').get();
    const feedbacks = snapshot.docs.map(doc => doc.data());
    res.json(feedbacks);
  } catch (err) {
    console.error('[Admin Feedbacks GET] Error:', err.message);
    res.status(500).json({ error: 'Failed to retrieve feedbacks.' });
  }
});

// DELETE /api/admin/feedbacks/:id - Delete a user feedback entry (admin only)
router.delete('/feedbacks/:id', verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection('feedbacks').doc(id).delete();
    console.log(`[Admin Feedback Delete] Deleted feedback ${id} ✅`);
    res.json({ success: true, message: 'Feedback deleted successfully' });
  } catch (err) {
    console.error('[Admin Feedback Delete] Error:', err.message);
    res.status(500).json({ error: 'Failed to delete feedback.' });
  }
});

// GET /api/admin/reports - Retrieve all reported questions (admin only)
router.get('/reports', verifyAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection('reported_questions').orderBy('createdAt', 'desc').get();
    const reports = snapshot.docs.map(doc => doc.data());
    res.json(reports);
  } catch (err) {
    console.error('[Admin Reports GET] Error:', err.message);
    res.status(500).json({ error: 'Failed to retrieve reported questions.' });
  }
});

// DELETE /api/admin/reports/:id - Delete a reported question entry (admin only)
router.delete('/reports/:id', verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection('reported_questions').doc(id).delete();
    console.log(`[Admin Report Delete] Deleted reported question ${id} ✅`);
    res.json({ success: true, message: 'Report deleted successfully' });
  } catch (err) {
    console.error('[Admin Report Delete] Error:', err.message);
    res.status(500).json({ error: 'Failed to delete report.' });
  }
});

// PUT /api/admin/reports/:id - Edit question details in a reported entry (admin only)
router.put('/reports/:id', verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { question, options, correctIndex, explanation } = req.body;

    const reportRef = db.collection('reported_questions').doc(id);
    const reportDoc = await reportRef.get();

    if (!reportDoc.exists) {
      return res.status(404).json({ error: 'Reported question entry not found.' });
    }

    const existingData = reportDoc.data();
    const updatedQuestionObj = {
      ...(existingData.question || {}),
      question: question !== undefined ? question : existingData.question?.question,
      options: Array.isArray(options) ? options : (existingData.question?.options || []),
      correctIndex: typeof correctIndex === 'number' ? correctIndex : (existingData.question?.correctIndex || 0),
      explanation: explanation !== undefined ? explanation : (existingData.question?.explanation || ''),
      updatedAt: new Date().toISOString()
    };

    await reportRef.set({
      question: updatedQuestionObj,
      status: 'resolved_and_edited',
      editedAt: new Date().toISOString()
    }, { merge: true });

    await logStaffActivity(req, 'edit_reported_question', { reportId: id, question: updatedQuestionObj.question });

    res.json({ success: true, message: 'Question updated successfully.', question: updatedQuestionObj });
  } catch (err) {
    console.error('[Admin Report Edit] Error:', err.message);
    res.status(500).json({ error: 'Failed to update reported question.' });
  }
});

// POST /api/admin/badges - Add a new badge (admin only)
router.post('/badges', verifyAdmin, async (req, res) => {
  try {
    const { name, desc, criteriaType, criteriaValue, icon, emoji, color } = req.body;

    if (!name || !desc || !criteriaType || criteriaValue === undefined || !icon || !emoji || !color) {
      return res.status(400).json({ error: 'All badge fields are required: name, desc, criteriaType, criteriaValue, icon, emoji, color' });
    }

    const validCriteriaTypes = ['streak', 'tests', 'mcqs', 'xp', 'accuracy'];
    if (!validCriteriaTypes.includes(criteriaType)) {
      return res.status(400).json({ error: `Invalid criteriaType. Must be one of: ${validCriteriaTypes.join(', ')}` });
    }

    const valueNum = Number(criteriaValue);
    if (isNaN(valueNum) || valueNum < 0) {
      return res.status(400).json({ error: 'criteriaValue must be a non-negative number' });
    }

    const badgeId = `badge_${Date.now()}`;
    const newBadge = {
      id: badgeId,
      name: name.trim().slice(0, 100),
      desc: desc.trim().slice(0, 200),
      criteriaType,
      criteriaValue: valueNum,
      icon: icon.trim().slice(0, 50),
      emoji: emoji.trim().slice(0, 10),
      color: color.trim().slice(0, 200),
      createdAt: new Date().toISOString()
    };

    await db.collection('badges').doc(badgeId).set(newBadge);
    console.log(`[Admin Badge Create] Created badge ${badgeId} ✅`);

    await logStaffActivity(req, 'create_badge', { id: badgeId, name: newBadge.name });

    res.json({ success: true, badge: newBadge });
  } catch (err) {
    console.error('[Admin Badge Create Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to create badge.' });
  }
});

// DELETE /api/admin/badges/:id - Delete a badge (admin only)
router.delete('/badges/:id', verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection('badges').doc(id).delete();
    console.log(`[Admin Badge Delete] Deleted badge ${id} ✅`);

    await logStaffActivity(req, 'delete_badge', { id });

    res.json({ success: true, message: 'Badge deleted successfully' });
  } catch (err) {
    console.error('[Admin Badge Delete Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete badge.' });
  }
});

// ======================== TRAINING DATA (Knowledge Base) ========================

const { invalidateTrainingDataCache } = require('../services/trainingData');

// POST /api/admin/training-data/upload - Upload single training data entry
router.post('/training-data/upload', verifyAdmin, async (req, res) => {
  try {
    const { subject, topic, content, source, examTags } = req.body;

    if (!subject || !topic || !content) {
      return res.status(400).json({ error: 'subject, topic, and content are required.' });
    }

    const id = `td_${Date.now()}`;
    const entry = {
      id,
      subject: subject.trim(),
      topic: topic.trim(),
      content: content.trim(),
      source: source ? source.trim() : '',
      examTags: Array.isArray(examTags) ? examTags : [],
      createdAt: new Date().toISOString(),
      charCount: content.trim().length
    };

    await db.collection('training_data').doc(id).set(entry);
    invalidateTrainingDataCache();

    console.log(`[Admin Training Data] Uploaded entry ${id} — ${subject} / ${topic} (${entry.charCount} chars) ✅`);
    await logStaffActivity(req, 'upload_training_data', { id, subject, topic, charCount: entry.charCount });

    res.json({ success: true, id, message: 'Training data uploaded successfully.' });
  } catch (err) {
    console.error('[Admin Training Data Upload Error]:', err.message);
    res.status(500).json({ error: 'Failed to upload training data.' });
  }
});

// POST /api/admin/training-data/upload-bulk - Bulk upload training data (max 50)
router.post('/training-data/upload-bulk', verifyAdmin, async (req, res) => {
  try {
    const { entries } = req.body;

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'entries array is required and must not be empty.' });
    }
    if (entries.length > 50) {
      return res.status(400).json({ error: 'Maximum 50 entries per bulk upload.' });
    }

    const batch = db.batch();
    const ids = [];

    for (let i = 0; i < entries.length; i++) {
      const { subject, topic, content, source, examTags } = entries[i];

      if (!subject || !topic || !content) {
        return res.status(400).json({ error: `Entry at index ${i} is missing required fields (subject, topic, content).` });
      }

      const id = `td_${Date.now()}_${i}`;
      const entry = {
        id,
        subject: subject.trim(),
        topic: topic.trim(),
        content: content.trim(),
        source: source ? source.trim() : '',
        examTags: Array.isArray(examTags) ? examTags : [],
        createdAt: new Date().toISOString(),
        charCount: content.trim().length
      };

      batch.set(db.collection('training_data').doc(id), entry);
      ids.push(id);
    }

    await batch.commit();
    invalidateTrainingDataCache();

    console.log(`[Admin Training Data] Bulk uploaded ${ids.length} entries ✅`);
    await logStaffActivity(req, 'bulk_upload_training_data', { count: ids.length, ids });

    res.json({ success: true, count: ids.length, ids, message: `${ids.length} training data entries uploaded successfully.` });
  } catch (err) {
    console.error('[Admin Training Data Bulk Upload Error]:', err.message);
    res.status(500).json({ error: 'Failed to bulk upload training data.' });
  }
});

// GET /api/admin/training-data-stats - Training data statistics (placed before :id to avoid conflict)
router.get('/training-data-stats', verifyAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection('training_data').get();

    let totalChars = 0;
    const subjects = {};
    const examTagCounts = {};

    snapshot.forEach(doc => {
      const data = doc.data();
      totalChars += data.charCount || 0;

      const subj = data.subject || 'Unknown';
      subjects[subj] = (subjects[subj] || 0) + 1;

      if (Array.isArray(data.examTags)) {
        for (const tag of data.examTags) {
          examTagCounts[tag] = (examTagCounts[tag] || 0) + 1;
        }
      }
    });

    res.json({
      totalEntries: snapshot.size,
      totalChars,
      subjects,
      examTags: examTagCounts
    });
  } catch (err) {
    console.error('[Admin Training Data Stats Error]:', err.message);
    res.status(500).json({ error: 'Failed to fetch training data stats.' });
  }
});

// GET /api/admin/training-data - List all training data (without full content)
router.get('/training-data', verifyAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection('training_data').orderBy('createdAt', 'desc').get();

    const entries = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: data.id,
        subject: data.subject,
        topic: data.topic,
        source: data.source,
        examTags: data.examTags,
        createdAt: data.createdAt,
        charCount: data.charCount
      };
    });

    res.json({ entries, total: entries.length });
  } catch (err) {
    console.error('[Admin Training Data List Error]:', err.message);
    res.status(500).json({ error: 'Failed to fetch training data.' });
  }
});

// GET /api/admin/training-data/:id - Get single training data entry (with full content)
router.get('/training-data/:id', verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const doc = await db.collection('training_data').doc(id).get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Training data entry not found.' });
    }

    res.json(doc.data());
  } catch (err) {
    console.error('[Admin Training Data Get Error]:', err.message);
    res.status(500).json({ error: 'Failed to fetch training data entry.' });
  }
});

// DELETE /api/admin/training-data/:id - Delete a training data entry
router.delete('/training-data/:id', verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const doc = await db.collection('training_data').doc(id).get();

    if (!doc.exists) {
      return res.status(404).json({ error: 'Training data entry not found.' });
    }

    await db.collection('training_data').doc(id).delete();
    invalidateTrainingDataCache();

    console.log(`[Admin Training Data] Deleted entry ${id} ✅`);
    await logStaffActivity(req, 'delete_training_data', { id });

    res.json({ success: true, message: 'Training data entry deleted successfully.' });
  } catch (err) {
    console.error('[Admin Training Data Delete Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete training data entry.' });
  }
});

// POST /api/admin/training-data/upload-file - Upload PDF/TXT file and AI-extract training data
const trainingFileUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const allowed = ['application/pdf', 'text/plain'];
    if (allowed.includes(file.mimetype) || file.originalname.endsWith('.txt') || file.originalname.endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF and TXT files are allowed'), false);
    }
  },
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

router.post('/training-data/upload-file', verifyAdmin, trainingFileUpload.single('trainingFile'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. PDF ya TXT file select karo.' });
    }

    const { subject, source, aiExtract, examTags } = req.body;
    const parsedExamTags = examTags ? JSON.parse(examTags) : ['cgpsc', 'vyapam'];
    const fileName = req.file.originalname;
    const ext = fileName.split('.').pop().toLowerCase();

    console.log(`[Training File Upload] Processing "${fileName}" (${(req.file.size / 1024).toFixed(1)} KB, type: ${ext})`);

    // Step 1: Extract text from file
    let extractedText = '';
    
    if (ext === 'pdf') {
      const pdfParse = require('pdf-parse');
      const pdfData = await pdfParse(req.file.buffer);
      extractedText = pdfData.text;
      console.log(`[Training File Upload] PDF parsed: ${pdfData.numpages} pages, ${extractedText.length} chars`);
    } else if (ext === 'txt') {
      extractedText = req.file.buffer.toString('utf-8');
      console.log(`[Training File Upload] TXT loaded: ${extractedText.length} chars`);
    } else {
      return res.status(400).json({ error: 'Unsupported file type. Only PDF and TXT supported.' });
    }

    // Clean extracted text
    extractedText = extractedText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

    if (!extractedText || extractedText.length < 50) {
      return res.status(400).json({ error: 'File se bahut kam text extract hua. File me readable text hona chahiye.' });
    }

    // Truncate if too long (max ~100K chars for AI processing)
    const MAX_TEXT_FOR_AI = 100000;
    if (extractedText.length > MAX_TEXT_FOR_AI) {
      extractedText = extractedText.substring(0, MAX_TEXT_FOR_AI);
      console.log(`[Training File Upload] Text truncated to ${MAX_TEXT_FOR_AI} chars for AI processing`);
    }

    let entries = [];

    // Step 2: AI Smart Extract or direct save
    if (aiExtract === 'true') {
      // Use Gemini AI to structure the text into topic-wise entries
      const { GoogleGenerativeAI } = require('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

      // For large texts, process in chunks
      const CHUNK_SIZE = 25000; // chars per chunk
      const textChunks = [];
      for (let i = 0; i < extractedText.length; i += CHUNK_SIZE) {
        textChunks.push(extractedText.substring(i, i + CHUNK_SIZE));
      }

      console.log(`[Training File Upload] Processing ${textChunks.length} chunk(s) with AI...`);

      for (let chunkIdx = 0; chunkIdx < textChunks.length; chunkIdx++) {
        const chunk = textChunks[chunkIdx];

        const aiPrompt = `You are a knowledge extraction expert. Analyze the following text extracted from a study book/document and convert it into structured training data entries for an AI educational chatbot.

${subject ? `The admin has indicated the subject is: "${subject}". Use this as the primary subject, but you can create sub-topics.` : 'Detect the subject(s) from the content automatically.'}
${source ? `Source: "${source}"` : `Source: "${fileName}"`}

RULES:
1. Break the text into logical topic-wise chunks. Each entry should cover ONE specific topic.
2. Each entry's content should be comprehensive and factually complete for that topic.
3. Remove any garbage characters, page numbers, headers/footers, or irrelevant formatting artifacts.
4. Keep the original language of the content (Hindi/English/Hinglish).
5. Each entry should have at least 100 characters of meaningful content.
6. Create as many entries as logically needed - don't merge unrelated topics.
7. Maximum 20 entries per chunk.

Respond ONLY with a valid JSON array:
[
  {
    "subject": "Subject name in Hindi/English",
    "topic": "Specific topic name",
    "content": "Detailed extracted and cleaned content for this topic..."
  }
]

TEXT TO PROCESS (chunk ${chunkIdx + 1}/${textChunks.length}):
---
${chunk}
---`;

        try {
          const model = genAI.getGenerativeModel({
            model: 'gemini-3.8-flash',
            generationConfig: {
              responseMimeType: 'application/json',
              maxOutputTokens: 8192,
              temperature: 0.1
            }
          });

          const result = await model.generateContent(aiPrompt);
          const responseText = result.response.text().trim();
          const parsed = JSON.parse(responseText);

          if (Array.isArray(parsed)) {
            entries.push(...parsed.map(e => ({
              subject: e.subject || subject || 'सामान्य ज्ञान',
              topic: e.topic || 'Unknown Topic',
              content: (e.content || '').trim(),
              source: source || fileName,
              examTags: parsedExamTags
            })).filter(e => e.content.length >= 50));
          }

          console.log(`[Training File Upload] Chunk ${chunkIdx + 1}: ${parsed.length || 0} entries extracted`);
        } catch (aiErr) {
          console.error(`[Training File Upload] AI extraction error for chunk ${chunkIdx + 1}:`, aiErr.message);
          // Fallback: save the chunk as a single entry
          entries.push({
            subject: subject || 'सामान्य ज्ञान',
            topic: `${fileName} - Part ${chunkIdx + 1}`,
            content: chunk.trim(),
            source: source || fileName,
            examTags: parsedExamTags
          });
        }
      }
    } else {
      // No AI extraction - save entire text as single entry (or split by paragraphs if too large)
      const MAX_ENTRY_SIZE = 10000;
      if (extractedText.length <= MAX_ENTRY_SIZE) {
        entries.push({
          subject: subject || 'सामान्य ज्ञान',
          topic: fileName.replace(/\.[^.]+$/, ''),
          content: extractedText,
          source: source || fileName,
          examTags: parsedExamTags
        });
      } else {
        // Split by double newlines into manageable chunks
        const paragraphs = extractedText.split(/\n\n+/);
        let currentContent = '';
        let partNum = 1;

        for (const para of paragraphs) {
          if ((currentContent + '\n\n' + para).length > MAX_ENTRY_SIZE && currentContent.length > 100) {
            entries.push({
              subject: subject || 'सामान्य ज्ञान',
              topic: `${fileName.replace(/\.[^.]+$/, '')} - Part ${partNum}`,
              content: currentContent.trim(),
              source: source || fileName,
              examTags: parsedExamTags
            });
            partNum++;
            currentContent = para;
          } else {
            currentContent += (currentContent ? '\n\n' : '') + para;
          }
        }
        if (currentContent.length > 50) {
          entries.push({
            subject: subject || 'सामान्य ज्ञान',
            topic: `${fileName.replace(/\.[^.]+$/, '')} - Part ${partNum}`,
            content: currentContent.trim(),
            source: source || fileName,
            examTags: parsedExamTags
          });
        }
      }
    }

    if (entries.length === 0) {
      return res.status(400).json({ error: 'File se koi valid training data extract nahi ho paya.' });
    }

    // Step 3: Save all entries to Firestore
    const savedEntries = [];
    const batch = db.batch();
    let totalChars = 0;

    for (const entry of entries) {
      const id = `td_file_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const docData = {
        id,
        subject: entry.subject.trim(),
        topic: entry.topic.trim(),
        content: entry.content.trim(),
        source: entry.source.trim(),
        examTags: entry.examTags,
        createdAt: new Date().toISOString(),
        charCount: entry.content.trim().length,
        uploadedFrom: 'file',
        fileName
      };
      batch.set(db.collection('training_data').doc(id), docData);
      savedEntries.push({ id, subject: docData.subject, topic: docData.topic, charCount: docData.charCount });
      totalChars += docData.charCount;
    }

    await batch.commit();
    invalidateTrainingDataCache();

    console.log(`[Training File Upload] ✅ Saved ${savedEntries.length} entries (${totalChars} total chars) from "${fileName}"`);
    await logStaffActivity(req, 'upload_training_file', { fileName, entriesCreated: savedEntries.length, totalChars, aiExtract: aiExtract === 'true' });

    res.json({
      success: true,
      entriesCreated: savedEntries.length,
      totalChars,
      entries: savedEntries,
      message: `${savedEntries.length} training data entries extracted and saved from "${fileName}".`
    });
  } catch (err) {
    console.error('[Training File Upload Error]:', err.message);
    res.status(500).json({ error: err.message || 'File upload and extraction failed.' });
  }
});

module.exports = router;

