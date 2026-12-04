if (typeof global.File === 'undefined') {
  global.File = class File {};
}

require('dotenv').config({ path: require('path').resolve(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const path = require('path');
const axios = require('axios');

// Initialize Firebase Admin SDK at startup
require('./firebase-admin');

const chatRoutes = require('./routes/chat');
const testRoutes = require('./routes/test');
const newsRoutes = require('./routes/news');
const syllabusRoutes = require('./routes/syllabus');
const adminRoutes = require('./routes/admin');
const studyRoutes = require('./routes/study');
// NOTE: auth routes removed — authentication is now handled by Firebase Auth client SDK
const analyticsRoutes = require('./routes/analytics');
const userRoutes = require('./routes/user');
const studyIntelligenceRoutes = require('./routes/studyIntelligence');
const jobsRoutes = require('./routes/jobs');
const notificationsRoutes = require('./routes/notifications');
const paymentRoutes = require('./routes/payment');
const visitorsRoutes = require('./routes/visitors');
const sundayTestsRoutes = require('./routes/sundayTests');
const { initJobAlertScheduler } = require('./services/jobAlertScheduler');

const { generalRateLimiter, otpRateLimiter } = require('./middleware/rateLimiter');

// Start background job deadline alert scheduler & expired notifications cleaner
initJobAlertScheduler();

const app = express();
const PORT = process.env.PORT || 3000;

// CORS Security: restrict allowed origins to trusted app domains
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const defaultAllowedOrigins = [
  'https://cgguru.in',
  'https://www.cgguru.in',
  'https://cg-guru.web.app',
  'https://cg-guru.firebaseapp.com',
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost:3000',
  'https://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://localhost:5173',
  'http://localhost:5174',
  'https://study-ai-olive.vercel.app'
];

const finalAllowedOrigins = [...new Set([...defaultAllowedOrigins, ...allowedOrigins])];

const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, native webviews, server-to-server)
    if (
      !origin ||
      origin === 'null' ||
      origin.includes('localhost') ||
      origin.startsWith('capacitor://') ||
      origin.startsWith('ionic://') ||
      origin.startsWith('http://192.168.') ||
      origin.startsWith('http://10.0.2.2') ||
      finalAllowedOrigins.includes(origin) ||
      /\.vercel\.app$/.test(origin) ||
      /\.web\.app$/.test(origin) ||
      /\.firebaseapp\.com$/.test(origin) ||
      /\.cgguru\.in$/.test(origin)
    ) {
      callback(null, true);
    } else {
      console.warn(`[CORS] Blocked request from unauthorized origin: ${origin}`);
      callback(null, false);
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  credentials: true
};

app.use(cors(corsOptions));
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/payment/webhook')) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Apply general rate limiting across all API routes
app.use('/api', generalRateLimiter);
app.use('/api/user/send-otp', otpRateLimiter);
app.use('/api/user/verify-otp', otpRateLimiter);

// Direct redirect for Android App APK to reliable CDN
const DEFAULT_APK_DOWNLOAD_URL = 'https://raw.githubusercontent.com/Master-abhi/StudyAI/main/cgguru.apk';
const APK_DOWNLOAD_URL = process.env.APK_DOWNLOAD_URL || process.env.SUPABASE_APK_URL || DEFAULT_APK_DOWNLOAD_URL;
app.get(['/cgguru.apk', '/download/app', '/api/app/download'], (req, res) => {
  res.redirect(302, APK_DOWNLOAD_URL);
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/chat', chatRoutes);
app.use('/api/tests', testRoutes);
app.use('/api/news', newsRoutes);
app.use('/api/syllabus', syllabusRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/study', studyRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/user', userRoutes);
app.use('/api/study-intelligence', studyIntelligenceRoutes);
app.use('/api/jobs', jobsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/visitors', visitorsRoutes);
app.use('/api/sunday-tests', sundayTestsRoutes);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    apiKeyConfigured: (!!process.env.GROQ_API_KEY && process.env.GROQ_API_KEY !== 'your-api-key-here') ||
                      (!!process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your-api-key-here') ||
                      (!!process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY !== 'your-api-key-here')
  });
});



// Return JSON 404 for unknown /api routes instead of falling back to SPA index.html
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.originalUrl}` });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('[Server Error]:', err.message);

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File too large. Maximum size is 10MB.' });
  }

  if (err.message && err.message.includes('Only PDF')) {
    return res.status(400).json({ error: err.message });
  }

  res.status(500).json({ error: 'Internal server error. Please try again.' });
});

// Schedule scraper runs via GitHub Action: .github/workflows/refresh-news.yml
// On Vercel (serverless), node-cron does NOT work — the Action calls POST /api/news/refresh

// Note: Background hourly scrape and startup scrape are disabled to prevent overwriting
// the admin's AI-translated and AI-summarized news cache. All updates are triggered manually
// by the admin via the Admin Panel.

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;
