const express = require('express');
const router = express.Router();
const multer = require('multer');
const { admin, db, bucket } = require('../firebase-admin');
const { safeFirestoreQuery, invalidateCache } = require('../services/firestoreCache');
const { getUserAccessState, computeFreePassExpiry } = require('../utils/planUtils');
const { getCachedAuthUidList } = require('../services/userDirectory');

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  },
  limits: { fileSize: 2 * 1024 * 1024 } // 2MB limit
});

const { sendOtpSms } = require('../services/smsService');

// --- Public OTP routes (for Fallback Sign Up verification) ---
router.post('/send-otp', async (req, res) => {
  try {
    const { mobile } = req.body;
    if (!mobile || !/^\d{10}$/.test(mobile.trim())) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number' });
    }
    const cleanMobile = mobile.trim();
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

    await db.collection('otps').doc(cleanMobile).set({
      otp: otpCode,
      expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
      verified: false,
      consumed: false,
      attempts: 0,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log(`[OTP SIGNUP] Generated OTP for mobile: ${cleanMobile}`);

    // Dispatch SMS via active SMS provider if configured
    await sendOtpSms(cleanMobile, otpCode);

    // CRITICAL SECURITY FIX: Do NOT leak actual OTP in the JSON response payload!
    res.json({
      success: true,
      message: 'OTP code has been sent to your mobile number'
    });
  } catch (err) {
    console.error('[Send OTP] Error:', err.message);
    res.status(500).json({ error: 'Failed to send OTP' });
  }
});

router.post('/verify-otp', async (req, res) => {
  try {
    const { mobile, otp } = req.body;
    if (!mobile || !otp) {
      return res.status(400).json({ error: 'Mobile number and OTP are required' });
    }
    const cleanMobile = mobile.trim();
    const cleanOtp = otp.trim();

    const otpDoc = await db.collection('otps').doc(cleanMobile).get();
    if (!otpDoc.exists) {
      return res.status(400).json({ error: 'No OTP requested for this mobile number' });
    }

    const data = otpDoc.data();
    const now = new Date();
    const expiresAt = data.expiresAt.toDate();

    if (now > expiresAt) {
      return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
    }

    if ((data.attempts || 0) >= 5) {
      return res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
    }

    if (data.otp !== cleanOtp) {
      await db.collection('otps').doc(cleanMobile).update({
        attempts: admin.firestore.FieldValue.increment(1)
      });
      return res.status(400).json({ error: 'Invalid OTP code. Please try again.' });
    }

    await db.collection('otps').doc(cleanMobile).update({
      verified: true,
      verifiedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    res.json({ success: true });
  } catch (err) {
    console.error('[Verify OTP] Error:', err.message);
    res.status(500).json({ error: 'Failed to verify OTP' });
  }
});

const { verifyFirebaseToken } = require('../middleware/verifyFirebaseToken');
router.use(verifyFirebaseToken);

const MAX_TEST_RESULTS = 50;
const MAX_POINTS = 1000000;
const MAX_MCQS_SOLVED = 1000000;
const MAX_STREAK = 5000;
const MAX_EXAMS = 100;
const MAX_ITEMS_PER_EXAM = 2000;

function clampInteger(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function cleanString(value, maxLength) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength);
}

function cleanExamId(value) {
  const cleaned = cleanString(value, 80);
  if (!cleaned || !/^[a-zA-Z0-9_-]+$/.test(cleaned)) return null;
  return cleaned;
}

function cleanStreak(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const count = clampInteger(value.count, 0, MAX_STREAK);
  const lastDate = cleanString(value.lastDate, 10);
  if (count === null) return null;
  return {
    count,
    lastDate: lastDate && /^\d{4}-\d{2}-\d{2}$/.test(lastDate) ? lastDate : ''
  };
}

function cleanQuestions(questions) {
  if (!Array.isArray(questions)) return [];
  return questions.map((q) => {
    if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
    const cleaned = {
      id: cleanString(q.id, 80) || '',
      question: cleanString(q.question, 8000) || '',
      options: Array.isArray(q.options) ? q.options.map(o => cleanString(String(o ?? ''), 1000) || '').filter((_, i, arr) => i < 10 && arr.length > 0) : [],
      correctIndex: clampInteger(q.correctIndex, 0, 10) ?? 0,
      explanation: cleanString(q.explanation, 6000) || '',
      subject: cleanString(q.subject, 120) || '',
      difficulty: cleanString(q.difficulty, 20) || 'medium',
      weightage: cleanString(q.weightage, 20) || 'medium',
      isCgSpecific: typeof q.isCgSpecific === 'boolean' ? q.isCgSpecific : false,
      examRelevance: cleanString(q.examRelevance, 200) || '',
      topic: cleanString(q.topic, 150) || '',
      sourcePattern: cleanString(q.sourcePattern, 150) || '',
      yearTrend: cleanString(q.yearTrend, 50) || '',
      expectedIn2026: typeof q.expectedIn2026 === 'boolean' ? q.expectedIn2026 : false
    };

    const qType = cleanString(q.qType, 40);
    if (qType) cleaned.qType = qType;

    const assertion = cleanString(q.assertion, 4000);
    if (assertion) cleaned.assertion = assertion;

    const reason = cleanString(q.reason, 4000);
    if (reason) cleaned.reason = reason;

    if (Array.isArray(q.columnI) && q.columnI.length > 0) {
      cleaned.columnI = q.columnI.slice(0, 30).map(item => cleanString(typeof item === 'string' ? item : String(item ?? ''), 1000) || '');
    }
    if (Array.isArray(q.columnII) && q.columnII.length > 0) {
      cleaned.columnII = q.columnII.slice(0, 30).map(item => cleanString(typeof item === 'string' ? item : String(item ?? ''), 1000) || '');
    }
    if (Array.isArray(q.statements) && q.statements.length > 0) {
      cleaned.statements = q.statements.slice(0, 30).map(item => cleanString(typeof item === 'string' ? item : String(item ?? ''), 2000) || '');
    }
    if (Array.isArray(q.statementLabels) && q.statementLabels.length > 0) {
      cleaned.statementLabels = q.statementLabels.slice(0, 30).map(item => cleanString(typeof item === 'string' ? item : String(item ?? ''), 40) || '');
    }

    return cleaned;
  }).filter(Boolean);
}

function cleanTestResults(value) {
  if (!Array.isArray(value)) return null;
  // App prepends newest results at index 0; detect order so MAX_TEST_RESULTS always retains the newest attempts
  let sliced = value;
  if (value.length > MAX_TEST_RESULTS) {
    const firstTs = new Date(value[0]?.timestamp || value[0]?.date || 0).getTime() || 0;
    const lastTs = new Date(value[value.length - 1]?.timestamp || value[value.length - 1]?.date || 0).getTime() || 0;
    sliced = firstTs >= lastTs ? value.slice(0, MAX_TEST_RESULTS) : value.slice(-MAX_TEST_RESULTS);
  }
  return sliced.map((result) => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    const correct = clampInteger(result.correct, 0, 1000);
    const wrong = clampInteger(result.wrong, 0, 1000);
    const skipped = clampInteger(result.skipped, 0, 1000);
    const percent = clampInteger(result.percent, 0, 100);
    
    // calculate total and score defaults if missing
    let total = clampInteger(result.total, 0, 1000);
    if (total === null && correct !== null && wrong !== null) {
      total = correct + wrong + (skipped ?? 0);
    }
    let score = clampInteger(result.score, 0, total ?? 1000);
    if (score === null && correct !== null) {
      score = correct;
    }

    const dateStr = cleanString(result.date, 50) || cleanString(result.timestamp, 50) || new Date().toISOString();
    const examId = cleanString(result.exam, 100) || '';
    const subjectName = cleanString(result.subject, 100) || '';
    const studyMode = cleanString(result.mode, 30) || 'quiz';
    const testId = cleanString(result.testId, 120) || '';

    const cleanQuestionsList = cleanQuestions(result.questions);
    const cleanUserAnswers = Array.isArray(result.userAnswers)
      ? result.userAnswers.map(ans => (ans === null || ans === undefined ? null : clampInteger(ans, 0, 10)))
      : [];

    const cleanedResult = {
      date: dateStr,
      timestamp: dateStr,
      exam: examId,
      subject: subjectName,
      mode: studyMode,
      score: score ?? 0,
      correct: correct ?? score ?? 0,
      wrong: wrong ?? 0,
      skipped: skipped ?? 0,
      total: total ?? 0,
      percent: percent ?? 0,
      questions: cleanQuestionsList,
      userAnswers: cleanUserAnswers
    };
    if (testId) cleanedResult.testId = testId;
    return cleanedResult;
  }).filter(Boolean);
}

function cleanNestedObject(value, leafCleaner) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const output = {};
  for (const [examId, examValue] of Object.entries(value).slice(0, MAX_EXAMS)) {
    const cleanId = cleanExamId(examId);
    if (!cleanId || !examValue || typeof examValue !== 'object' || Array.isArray(examValue)) continue;

    const cleanExamValue = {};
    for (const [key, itemValue] of Object.entries(examValue).slice(0, MAX_ITEMS_PER_EXAM)) {
      const cleanKey = cleanString(key, 120);
      if (!cleanKey) continue;
      const cleanedItem = leafCleaner(itemValue);
      if (cleanedItem !== null) cleanExamValue[cleanKey] = cleanedItem;
    }

    output[cleanId] = cleanExamValue;
  }

  return output;
}

function cleanSubjectScore(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const count = clampInteger(value.count, 0, 10000) ?? 0;
  const totalScore = clampInteger(value.totalScore, 0, count * 100) ?? 0;
  const lastScore = clampInteger(value.lastScore, 0, 100) ?? 0;
  const bestScore = clampInteger(value.bestScore, 0, 100) ?? 0;
  const worstScore = clampInteger(value.worstScore, 0, 100) ?? 0;
  const recentScores = Array.isArray(value.recentScores)
    ? value.recentScores
      .map((score) => clampInteger(score, 0, 100))
      .filter((score) => score !== null)
      .slice(-5)
    : [];

  return {
    totalScore,
    count,
    lastScore,
    bestScore,
    worstScore,
    recentScores
  };
}

function cleanTypingResults(value) {
  if (!Array.isArray(value)) return null;
  return value.slice(-100).map((result) => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    return {
      date: cleanString(result.date, 50) || new Date().toISOString(),
      topicId: cleanString(result.topicId, 100) || '',
      topicTitle: cleanString(result.topicTitle, 150) || '',
      language: cleanString(result.language, 20) || 'english',
      duration: clampInteger(result.duration, 0, 3600) || 60,
      netWpm: clampInteger(result.netWpm, 0, 300) || 0,
      grossWpm: clampInteger(result.grossWpm, 0, 300) || 0,
      accuracy: clampInteger(result.accuracy, 0, 100) || 0,
      correctChars: clampInteger(result.correctChars, 0, 10000) || 0,
      incorrectChars: clampInteger(result.incorrectChars, 0, 10000) || 0
    };
  }).filter(Boolean);
}

// --- Device Session Control (Policy: Max 1 Mobile + 1 Computer/Tablet) ---
router.post('/session/verify', async (req, res) => {
  try {
    const { deviceId, deviceType, deviceName } = req.body;
    if (!deviceId) {
      return res.status(400).json({ error: 'deviceId is required' });
    }
    const cleanType = (deviceType === 'desktop' || deviceType === 'mobile') ? deviceType : 'desktop';

    const userDocRef = db.collection('users').doc(req.user.uid);
    const userDoc = await userDocRef.get();
    const data = userDoc.exists ? userDoc.data() : {};

    // Admin & Staff bypass: rely on verified custom claims, verified primary admin email, or Firestore role
    const isAdminOrStaff = !!(
      (req.user && (
        req.user.admin ||
        req.user.staff ||
        (req.user.email === 'a8hi.sao@gmail.com' && req.user.email_verified === true)
      )) ||
      data.role === 'admin' ||
      data.role === 'staff' ||
      data.isAdmin === true ||
      data.isStaff === true
    );
    if (isAdminOrStaff) {
      return res.json({
        allowed: true,
        isCurrentActive: true,
        conflict: false,
        deviceType: cleanType,
        isAdmin: true
      });
    }

    const activeDevices = data.activeDevices || {};

    const mobileSlot = activeDevices.mobile || null;
    const desktopSlot = activeDevices.desktop || null;

    // Check if this device is already the active device for its type
    const isCurrentActive = 
      (cleanType === 'mobile' && mobileSlot && mobileSlot.deviceId === deviceId) ||
      (cleanType === 'desktop' && desktopSlot && desktopSlot.deviceId === deviceId);

    // If current slot is occupied by another device
    const occupiedSlot = cleanType === 'mobile' ? mobileSlot : desktopSlot;
    const isOccupiedByOther = occupiedSlot && occupiedSlot.deviceId !== deviceId;

    res.json({
      allowed: isCurrentActive || !occupiedSlot,
      isCurrentActive,
      conflict: !isCurrentActive && !!isOccupiedByOther,
      deviceType: cleanType,
      currentSlot: occupiedSlot,
      activeDevices: {
        mobile: mobileSlot,
        desktop: desktopSlot
      }
    });
  } catch (err) {
    console.error('[Device Session Verify Error]:', err.message);
    res.status(500).json({ error: 'Failed to verify device session' });
  }
});

router.post('/session/register', async (req, res) => {
  try {
    const { deviceId, deviceType, deviceName, forceReplace } = req.body;
    if (!deviceId) {
      return res.status(400).json({ error: 'deviceId is required' });
    }

    const cleanType = (deviceType === 'mobile' || deviceType === 'desktop') ? deviceType : 'desktop';
    const cleanName = cleanString(deviceName, 100) || (cleanType === 'mobile' ? 'Mobile Device' : 'Computer/Tablet');
    const userDocRef = db.collection('users').doc(req.user.uid);

    // Admin & Staff bypass: Admins and staff have unlimited device sessions
    const isAdminOrStaff = !!(
      req.user && (
        req.user.admin ||
        req.user.staff ||
        (req.user.email === 'a8hi.sao@gmail.com' && req.user.email_verified === true)
      )
    );
    if (isAdminOrStaff) {
      await userDocRef.set({
        activeDevices: admin.firestore.FieldValue.delete(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      return res.json({
        success: true,
        deviceType: cleanType,
        isAdmin: true
      });
    }

    const userDoc = await userDocRef.get();
    const data = userDoc.exists ? userDoc.data() : {};

    // Firestore role fallback check for Admin & Staff
    if (data.role === 'admin' || data.role === 'staff' || data.isAdmin === true || data.isStaff === true) {
      await userDocRef.set({
        activeDevices: admin.firestore.FieldValue.delete(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      return res.json({
        success: true,
        deviceType: cleanType,
        isAdmin: true
      });
    }
    const activeDevices = { ...(data.activeDevices || {}) };

    // Register/update device slot (new login always takes active slot)
    activeDevices[cleanType] = {
      deviceId,
      deviceType: cleanType,
      deviceName: cleanName,
      lastLogin: new Date().toISOString(),
      updatedAt: admin.firestore.Timestamp.now()
    };

    await userDocRef.set({
      activeDevices,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    invalidateCache(`user_data_${req.user.uid}`);

    console.log(`[Device Session Registered] User ${req.user.uid} registered on ${cleanType} (${cleanName}, ID: ${deviceId})`);

    res.json({
      success: true,
      deviceType: cleanType,
      activeDevices
    });
  } catch (err) {
    console.error('[Device Session Register Error]:', err.message);
    res.status(500).json({ error: 'Failed to register device' });
  }
});

router.post('/session/logout', async (req, res) => {
  try {
    const { deviceId, deviceType } = req.body;
    const userDocRef = db.collection('users').doc(req.user.uid);
    const userDoc = await userDocRef.get();
    if (!userDoc.exists) return res.json({ success: true });

    const data = userDoc.data();
    const activeDevices = { ...(data.activeDevices || {}) };

    if (deviceType && activeDevices[deviceType] && activeDevices[deviceType].deviceId === deviceId) {
      delete activeDevices[deviceType];
    } else {
      if (activeDevices.mobile && activeDevices.mobile.deviceId === deviceId) delete activeDevices.mobile;
      if (activeDevices.desktop && activeDevices.desktop.deviceId === deviceId) delete activeDevices.desktop;
    }

    await userDocRef.set({ activeDevices }, { merge: true });
    invalidateCache(`user_data_${req.user.uid}`);
    res.json({ success: true });
  } catch (err) {
    console.error('[Device Session Logout Error]:', err.message);
    res.status(500).json({ error: 'Failed to logout device session' });
  }
});

router.get('/data', async (req, res) => {
  try {
    const uid = req.user.uid;
    const data = await safeFirestoreQuery(
      `user_data_${uid}`,
      async () => {
        const doc = await db.collection('users').doc(uid).get();
        if (!doc.exists) {
          return { selectedExam: 'cgv_master' };
        }
        return doc.data() || { selectedExam: 'cgv_master' };
      },
      { selectedExam: 'cgv_master' },
      2 * 60 * 1000
    );

    let safeData = data || { selectedExam: 'cgv_master' };
    let access = getUserAccessState(safeData);

    // Automatically grant 3-month Unlimited Free Pass to every new/eligible user once
    if (access.needsFreePassGrant) {
      const now = new Date();
      const freePassExpiry = computeFreePassExpiry(now);
      const grantPayload = {
        freePassGranted: true,
        freePassStartedAt: admin.firestore.Timestamp.fromDate(now),
        freePassExpiresAt: admin.firestore.Timestamp.fromDate(freePassExpiry),
        plan: 'free_pass',
        isPaid: false
      };
      try {
        await db.collection('users').doc(uid).set(grantPayload, { merge: true });
        invalidateCache(`user_data_${uid}`);
        safeData = {
          ...safeData,
          freePassGranted: true,
          freePassStartedAt: now.toISOString(),
          freePassExpiresAt: freePassExpiry.toISOString(),
          plan: 'free_pass',
          isPaid: false
        };
        access = getUserAccessState(safeData);
      } catch (grantErr) {
        console.warn('[User Free Pass Grant Error]:', grantErr.message);
      }
    }

    res.json({
      ...safeData,
      selectedExam: safeData.selectedExam || 'cgv_master',
      isPaid: access.isPaid,
      isFreePass: access.isFreePass,
      freePassExpired: access.freePassExpired,
      freePassExpiresAt: safeData.freePassExpiresAt || null,
      planExpiresAt: access.expiresAt || safeData.planExpiresAt || null,
      plan: access.plan
    });
  } catch (err) {
    console.error('[User Data] Read error:', err.message);
    res.status(500).json({ error: 'Failed to load user data' });
  }
});

router.post('/upgrade-plan', async (req, res) => {
  return res.status(403).json({
    error: 'Direct plan upgrades are disabled. Complete payment verification via /api/payment/verify-payment.'
  });
});

function cleanDateKey(value) {
  const cleaned = cleanString(value, 10);
  if (!cleaned || !/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return null;
  return cleaned;
}

function cleanStringArray(value, maxItems = 100, maxLen = 300) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const cleaned = cleanString(typeof item === 'string' ? item : '', maxLen);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function cleanDailyTasksPayload(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  const qsSolvedDate = cleanDateKey(value.qsSolvedDate);
  const qsSolvedCount = clampInteger(value.qsSolvedCount, 0, 10000);
  const qsSolvedDelta = clampInteger(value.qsSolvedDelta, 0, 1000);
  if (qsSolvedDate) {
    out.qsSolvedDate = qsSolvedDate;
    if (qsSolvedCount !== null) out.qsSolvedCount = qsSolvedCount;
    if (qsSolvedDelta !== null && qsSolvedDelta > 0) out.qsSolvedDelta = qsSolvedDelta;
  }
  const completedTopicDate = cleanDateKey(value.completedTopicDate);
  if (completedTopicDate) out.completedTopicDate = completedTopicDate;
  const mockTestDate = cleanDateKey(value.mockTestDate);
  if (mockTestDate) out.mockTestDate = mockTestDate;
  const revisedTopicDate = cleanDateKey(value.revisedTopicDate);
  if (revisedTopicDate) out.revisedTopicDate = revisedTopicDate;
  const bonusClaimedDate = cleanDateKey(value.bonusClaimedDate);
  if (bonusClaimedDate) out.bonusClaimedDate = bonusClaimedDate;
  return Object.keys(out).length > 0 ? out : null;
}

function cleanCompletedTasksToday(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  if (value.completedTopic === true) out.completedTopic = true;
  if (value.mockTestDone === true) out.mockTestDone = true;
  if (value.revisedTopic === true) out.revisedTopic = true;
  if (value.bonusClaimed === true) out.bonusClaimed = true;
  const qsSolved = clampInteger(value.qsSolved, 0, 10000);
  if (qsSolved !== null) out.qsSolved = qsSolved;
  return Object.keys(out).length > 0 ? out : null;
}

function pickLaterDate(a, b) {
  if (a && b) return a >= b ? a : b;
  return a || b || null;
}

router.post('/sync', async (req, res) => {
  try {
    // Enforce email verification check disabled to allow sync before verification
    // const signInProvider = req.user.firebase && req.user.firebase.sign_in_provider;
    // if (signInProvider === 'password' && req.user.email_verified !== true) {
    //   return res.status(403).json({ error: 'Please verify your email address before syncing data.' });
    // }

    const { testResults, points, mcqsSolved, streak, subjects, progress, selectedExam, mobile, displayName, email, username, photoURL, typingResults, topicProgress, bookmarks, readArticlesToday, readArticlesDate, completedTasksToday, completedTasksDate, dailyTasks, savedNews, savedJobs, examTargetDates, appLanguage, theme, testProgress } = req.body;

    const update = {};
    const cleanTyping = cleanTypingResults(typingResults);
    if (cleanTyping) update.typingResults = cleanTyping;
    const cleanResults = cleanTestResults(testResults);
    const cleanPoints = clampInteger(points, 0, MAX_POINTS);
    const cleanMcqsSolved = clampInteger(mcqsSolved, 0, MAX_MCQS_SOLVED);
    const cleanStreakValue = cleanStreak(streak);
    const cleanSubjects = cleanNestedObject(subjects, cleanSubjectScore);
    const cleanProgress = cleanNestedObject(progress, (value) => value === true ? true : null);
    const cleanSelectedExam = cleanExamId(selectedExam);
    const cleanMobile = cleanString(mobile, 20);
    const cleanDisplayName = cleanString(displayName, 80);
    const cleanEmail = cleanString(email, 120);
    const cleanUsername = cleanString(username, 50);
    const cleanPhotoURL = cleanString(photoURL, 2083);

    if (cleanResults) update.testResults = cleanResults;
    if (cleanPoints !== null) update.points = cleanPoints;
    if (cleanMcqsSolved !== null) update.mcqsSolved = cleanMcqsSolved;
    if (cleanStreakValue) update.streak = cleanStreakValue;
    if (cleanSubjects) update.subjects = cleanSubjects;
    if (cleanProgress) update.progress = cleanProgress;
    if (cleanSelectedExam) update.selectedExam = cleanSelectedExam;
    if (cleanPhotoURL) update.photoURL = cleanPhotoURL;
    if (topicProgress && typeof topicProgress === 'object') update.topicProgress = topicProgress;
    if (Array.isArray(bookmarks)) update.bookmarks = bookmarks;
    const cleanReadDate = cleanDateKey(readArticlesDate);
    const cleanReadArticles = Array.isArray(readArticlesToday) ? cleanStringArray(readArticlesToday) : null;
    const cleanTasksDate = cleanDateKey(completedTasksDate);
    const cleanTasksToday = cleanCompletedTasksToday(completedTasksToday);
    const cleanDailyTasks = cleanDailyTasksPayload(dailyTasks);
    const hasDailyTaskSync = Boolean(cleanReadDate || cleanReadArticles || cleanTasksDate || cleanTasksToday || cleanDailyTasks);
    if (Array.isArray(savedNews)) update.savedNews = savedNews;
    if (Array.isArray(savedJobs)) update.savedJobs = savedJobs;
    if (examTargetDates && typeof examTargetDates === 'object') update.examTargetDates = examTargetDates;
    if (cleanString(appLanguage, 10)) update.appLanguage = cleanString(appLanguage, 10);
    if (cleanString(theme, 20)) update.theme = cleanString(theme, 20);
    if (testProgress && typeof testProgress === 'object') update.testProgress = testProgress;
    if (cleanMobile) {
      const userDoc = await db.collection('users').doc(req.user.uid).get();
      const currentMobile = userDoc.exists ? userDoc.data().mobile : null;

      if (cleanMobile !== currentMobile) {
        let verified = false;

        // Check 1: Check if verified in Firebase Auth token claims
        const firebasePhone = req.user.phone_number;
        let normalizedMobile = cleanMobile;
        if (!normalizedMobile.startsWith('+')) {
          normalizedMobile = `+91${normalizedMobile}`;
        }
        if (firebasePhone === normalizedMobile) {
          verified = true;
        }

        // Check 2: Check fallback internal OTP verification in Firestore (must be unexpired & unconsumed)
        if (!verified) {
          const otpDoc = await db.collection('otps').doc(cleanMobile).get();
          const otpData = otpDoc.exists ? otpDoc.data() : null;
          const otpExpiresAt = otpData?.expiresAt?.toDate ? otpData.expiresAt.toDate() : null;
          if (otpData && otpData.verified === true && !otpData.consumed && (!otpExpiresAt || otpExpiresAt > new Date())) {
            verified = true;
            await db.collection('otps').doc(cleanMobile).delete().catch(() => {});
          }
        }

        update.mobileVerified = verified;
      }
      update.mobile = cleanMobile;
    }
    if (cleanDisplayName) update.displayName = cleanDisplayName;
    if (cleanEmail) update.email = cleanEmail;
    if (cleanUsername) update.username = cleanUsername;

    update.updatedAt = admin.firestore.FieldValue.serverTimestamp();

    if (Object.keys(update).length <= 1 && !hasDailyTaskSync) {
      return res.json({ success: true, skipped: true });
    }

    const userRef = db.collection('users').doc(req.user.uid);
    if (hasDailyTaskSync) {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const existing = snap.exists ? (snap.data() || {}) : {};
        const mergedUpdate = { ...update };

        // 1. Merge readArticlesToday safely by date (never overwrite another device's articles)
        if (cleanReadDate && cleanReadArticles) {
          const existingReadDate = cleanDateKey(existing.readArticlesDate) || '';
          if (cleanReadDate === existingReadDate) {
            const existingArticles = cleanStringArray(existing.readArticlesToday);
            mergedUpdate.readArticlesDate = cleanReadDate;
            mergedUpdate.readArticlesToday = Array.from(new Set([...existingArticles, ...cleanReadArticles])).slice(0, 100);
          } else if (cleanReadDate > existingReadDate) {
            mergedUpdate.readArticlesDate = cleanReadDate;
            mergedUpdate.readArticlesToday = cleanReadArticles;
          }
        }

        // 2. Merge legacy-compatible completedTasksDate / completedTasksToday safely by date
        if (cleanTasksDate && cleanTasksToday) {
          const existingTasksDate = cleanDateKey(existing.completedTasksDate) || '';
          if (cleanTasksDate === existingTasksDate) {
            const prevTasks = (existing.completedTasksToday && typeof existing.completedTasksToday === 'object') ? existing.completedTasksToday : {};
            const nextTasks = { ...prevTasks };
            if (cleanTasksToday.completedTopic) nextTasks.completedTopic = true;
            if (cleanTasksToday.mockTestDone) nextTasks.mockTestDone = true;
            if (cleanTasksToday.revisedTopic) nextTasks.revisedTopic = true;
            if (cleanTasksToday.bonusClaimed) nextTasks.bonusClaimed = true;
            if (typeof cleanTasksToday.qsSolved === 'number') {
              nextTasks.qsSolved = Math.max(Number(prevTasks.qsSolved) || 0, cleanTasksToday.qsSolved);
            }
            mergedUpdate.completedTasksDate = cleanTasksDate;
            mergedUpdate.completedTasksToday = nextTasks;
          } else if (cleanTasksDate > existingTasksDate) {
            mergedUpdate.completedTasksDate = cleanTasksDate;
            mergedUpdate.completedTasksToday = {
              completedTopic: Boolean(cleanTasksToday.completedTopic),
              mockTestDone: Boolean(cleanTasksToday.mockTestDone),
              revisedTopic: Boolean(cleanTasksToday.revisedTopic),
              bonusClaimed: Boolean(cleanTasksToday.bonusClaimed),
              qsSolved: typeof cleanTasksToday.qsSolved === 'number' ? cleanTasksToday.qsSolved : 0
            };
          }
        }

        // 3. Merge date-stamped dailyTasks atomically (zero stale-day leakage across devices)
        if (cleanDailyTasks) {
          const prevDaily = (existing.dailyTasks && typeof existing.dailyTasks === 'object') ? existing.dailyTasks : {};
          const nextDaily = { ...prevDaily };

          const prevTopicDate = cleanDateKey(prevDaily.completedTopicDate);
          const nextTopicDate = pickLaterDate(prevTopicDate, cleanDailyTasks.completedTopicDate);
          if (nextTopicDate) nextDaily.completedTopicDate = nextTopicDate;

          const prevMockDate = cleanDateKey(prevDaily.mockTestDate);
          const nextMockDate = pickLaterDate(prevMockDate, cleanDailyTasks.mockTestDate);
          if (nextMockDate) nextDaily.mockTestDate = nextMockDate;

          const prevRevisedDate = cleanDateKey(prevDaily.revisedTopicDate);
          const nextRevisedDate = pickLaterDate(prevRevisedDate, cleanDailyTasks.revisedTopicDate);
          if (nextRevisedDate) nextDaily.revisedTopicDate = nextRevisedDate;

          const prevBonusDate = cleanDateKey(prevDaily.bonusClaimedDate);
          const nextBonusDate = pickLaterDate(prevBonusDate, cleanDailyTasks.bonusClaimedDate);
          if (nextBonusDate) nextDaily.bonusClaimedDate = nextBonusDate;

          if (cleanDailyTasks.qsSolvedDate) {
            const prevQsDate = cleanDateKey(prevDaily.qsSolvedDate) || '';
            const prevQsCount = prevQsDate === cleanDailyTasks.qsSolvedDate ? (Number(prevDaily.qsSolvedCount) || 0) : 0;
            if (cleanDailyTasks.qsSolvedDate >= prevQsDate) {
              let nextQsCount = prevQsCount;
              if (typeof cleanDailyTasks.qsSolvedDelta === 'number') {
                nextQsCount = prevQsCount + cleanDailyTasks.qsSolvedDelta;
              }
              if (typeof cleanDailyTasks.qsSolvedCount === 'number') {
                nextQsCount = Math.max(nextQsCount, cleanDailyTasks.qsSolvedCount);
              }
              nextDaily.qsSolvedDate = cleanDailyTasks.qsSolvedDate;
              nextDaily.qsSolvedCount = nextQsCount;
            }
          }

          mergedUpdate.dailyTasks = nextDaily;
        }

        tx.set(userRef, mergedUpdate, { merge: true });
      });
    } else {
      await userRef.set(update, { merge: true });
    }
    invalidateCache(`user_data_${req.user.uid}`);
    invalidateCache(`dashboard_metrics_${req.user.uid}`);
    if (update.points !== undefined || update.displayName !== undefined || update.photoURL !== undefined) {
      invalidateCache('global_top_leaderboard_v1');
      invalidateCache(`ranking_user_${req.user.uid}`);
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[User Sync] Error:', err.message);
    res.status(500).json({ error: 'Sync failed' });
  }
});

router.get('/ranking', async (req, res) => {
  try {
    const currentUid = req.user.uid;
    const rankingData = await safeFirestoreQuery(`ranking_user_${currentUid}`, async () => {
      let authUidList = await getCachedAuthUidList();
      if (Array.isArray(authUidList) && authUidList.length > 0 && !authUidList.includes(currentUid)) {
        invalidateCache('global_auth_uid_list_v1');
        invalidateCache('admin_dashboard_stats');
        invalidateCache('global_top_leaderboard_v1');
        authUidList = await getCachedAuthUidList();
      }
      const hasAuthSet = Array.isArray(authUidList) && authUidList.length > 0;
      const authUidSet = hasAuthSet ? new Set(authUidList) : null;

      const [topLeaderboard, totalUsersCount, currentUserData] = await Promise.all([
        safeFirestoreQuery('global_top_leaderboard_v1', async () => {
          const topSnap = await db.collection('users').orderBy('points', 'desc').limit(30).get();
          return topSnap.docs
            .filter(doc => !authUidSet || authUidSet.has(doc.id))
            .slice(0, 10)
            .map(doc => {
              const data = doc.data() || {};
              return {
                uid: doc.id,
                displayName: data.displayName || data.email?.split('@')[0] || 'Aspirant',
                points: data.points !== undefined ? data.points : 0,
                photoURL: data.photoURL || ''
              };
            });
        }, [], 15 * 60 * 1000),
        authUidSet
          ? Promise.resolve(Math.max(authUidSet.size, 1))
          : safeFirestoreQuery('global_users_count_v1', async () => {
              const countSnap = await db.collection('users').count().get();
              return Math.max(countSnap.data().count || 1, 1);
            }, 1, 15 * 60 * 1000),
        safeFirestoreQuery(`user_data_${currentUid}`, async () => {
          const doc = await db.collection('users').doc(currentUid).get();
          return doc.exists ? (doc.data() || {}) : {};
        }, {}, 2 * 60 * 1000)
      ]);

      const leaderboard = Array.isArray(topLeaderboard) ? topLeaderboard.slice(0, 5) : [];
      const totalUsers = Math.max(Number(totalUsersCount) || 1, leaderboard.length || 1);
      const topIdx = Array.isArray(topLeaderboard) ? topLeaderboard.findIndex(u => u.uid === currentUid) : -1;

      let rank = totalUsers;
      if (topIdx !== -1) {
        rank = topIdx + 1;
      } else {
        const userPoints = Number(currentUserData?.points) || 0;
        const higherSnap = await db.collection('users').where('points', '>', userPoints).count().get();
        rank = Math.min((higherSnap.data().count || 0) + 1, totalUsers);
      }

      return {
        rank,
        totalUsers,
        leaderboard,
        followersCount: 0,
        followingCount: 0
      };
    }, { rank: 1, totalUsers: 1, leaderboard: [], followersCount: 0, followingCount: 0 }, 5 * 60 * 1000);

    res.json(rankingData);
  } catch (err) {
    console.error('[User Ranking] Error:', err.message);
    res.json({ rank: 1, totalUsers: 1, leaderboard: [], followersCount: 0, followingCount: 0 });
  }
});

// GET /api/user/profile/:uid - Fetch public profile of a user
router.get('/profile/:uid', async (req, res) => {
  try {
    const { uid } = req.params;
    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }

    const data = userDoc.data();
    
    // Check if the current user is following this user
    const currentUserDoc = await db.collection('users').doc(req.user.uid).get();
    const followingList = currentUserDoc.exists ? (currentUserDoc.data().following || []) : [];
    const isFollowing = followingList.includes(uid);

    // Count followers using aggregate count query (1 read per 1,000 index entries instead of N docs)
    const followersSnapshot = await db.collection('users').where('following', 'array-contains', uid).count().get();
    const followersCount = followersSnapshot.data().count || 0;
    const followingCount = Array.isArray(data.following) ? data.following.length : 0;

    res.json({
      uid,
      displayName: data.displayName || 'Aspirant',
      photoURL: data.photoURL || '',
      points: data.points || 0,
      streak: data.streak?.count || 0,
      mcqsSolved: data.mcqsSolved || 0,
      testsCount: Array.isArray(data.testResults) ? data.testResults.length : 0,
      isFollowing,
      followersCount,
      followingCount,
      plan: data.plan || 'free'
    });
  } catch (err) {
    console.error('[Public Profile] Error:', err.message);
    res.status(500).json({ error: 'Failed to load public profile' });
  }
});

// POST /api/user/follow - Toggle follow/unfollow a user
router.post('/follow', async (req, res) => {
  try {
    const { targetUid } = req.body;
    if (!targetUid || targetUid === req.user.uid) {
      return res.status(400).json({ error: 'Invalid target user' });
    }

    const currentUserRef = db.collection('users').doc(req.user.uid);
    const currentUserDoc = await currentUserRef.get();
    if (!currentUserDoc.exists) {
      return res.status(404).json({ error: 'Current user not found' });
    }

    const following = currentUserDoc.data().following || [];
    let isFollowingNow = false;

    if (following.includes(targetUid)) {
      // Unfollow
      await currentUserRef.update({
        following: admin.firestore.FieldValue.arrayRemove(targetUid)
      });
      isFollowingNow = false;
    } else {
      // Follow
      await currentUserRef.update({
        following: admin.firestore.FieldValue.arrayUnion(targetUid)
      });
      isFollowingNow = true;
    }

    res.json({ success: true, isFollowing: isFollowingNow });
  } catch (err) {
    console.error('[Follow Toggle] Error:', err.message);
    res.status(500).json({ error: 'Failed to update follow status' });
  }
});

// POST /api/user/upload-avatar - Upload user avatar to Firebase Storage
router.post('/upload-avatar', upload.single('avatar'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload an image file.' });
    }

    const mimeExtMap = {
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif'
    };
    const fileExtension = mimeExtMap[req.file.mimetype] || 'png';
    const storageFileName = `avatars/avatar-${req.user.uid}-${Date.now()}.${fileExtension}`;
    const fileRef = bucket.file(storageFileName);

    await fileRef.save(req.file.buffer, {
      metadata: {
        contentType: req.file.mimetype,
        userId: req.user.uid
      }
    });

    const [url] = await fileRef.getSignedUrl({
      action: 'read',
      expires: '01-01-2099'
    });

    // Update the user's document in Firestore with this photoURL
    await db.collection('users').doc(req.user.uid).set({
      photoURL: url,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    invalidateCache(`user_data_${req.user.uid}`);

    res.json({
      success: true,
      photoURL: url
    });
  } catch (err) {
    console.error('[Upload Avatar Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to upload profile image.' });
  }
});

// POST /api/user/feedback - User submits app feedback
router.post('/feedback', async (req, res) => {
  try {
    const { feedback } = req.body;
    if (!feedback || typeof feedback !== 'string' || !feedback.trim()) {
      return res.status(400).json({ error: 'Feedback message is required' });
    }

    const cleanFeedback = feedback.trim().slice(0, 2000);
    const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    await db.collection('feedbacks').doc(feedbackId).set({
      id: feedbackId,
      uid: req.user.uid,
      email: req.user.email || '',
      displayName: req.user.name || req.user.displayName || 'Aspirant',
      feedback: cleanFeedback,
      createdAt: new Date().toISOString()
    });

    res.json({ success: true, message: 'Feedback submitted successfully' });
  } catch (err) {
    console.error('[Feedback Submit] Error:', err.message);
    res.status(500).json({ error: 'Failed to submit feedback' });
  }
});

// POST /api/user/report - User reports an error in a question or requests review
router.post('/report', async (req, res) => {
  try {
    const { question, reason } = req.body;
    if (!question || !reason || typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({ error: 'Question details and reason for review are required' });
    }

    const reportId = `rep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    await db.collection('reported_questions').doc(reportId).set({
      id: reportId,
      uid: req.user.uid,
      email: req.user.email || '',
      displayName: req.user.name || req.user.displayName || 'Aspirant',
      question: question,
      reason: reason.trim().slice(0, 2000),
      createdAt: new Date().toISOString()
    });

    res.json({ success: true, message: 'Question reported successfully' });
  } catch (err) {
    console.error('[Question Report Submit] Error:', err.message);
    res.status(500).json({ error: 'Failed to submit question report' });
  }
});

// GET /api/user/badges - Fetch all configured badges/achievements
router.get('/badges', async (req, res) => {
  const defaultBadges = [
    {
      id: 'first_step',
      name: 'First Step',
      desc: 'Complete your first practice test.',
      criteriaType: 'tests',
      criteriaValue: 1,
      icon: 'Rocket',
      emoji: '🚀',
      color: 'from-blue-500/15 to-indigo-500/15 border-blue-500/25 text-blue-400',
      createdAt: new Date().toISOString()
    },
    {
      id: 'streak_3',
      name: 'Consistency King',
      desc: 'Maintain a study streak of 3+ days.',
      criteriaType: 'streak',
      criteriaValue: 3,
      icon: 'Flame',
      emoji: '🔥',
      color: 'from-orange-500/15 to-red-500/15 border-orange-500/25 text-orange-400',
      createdAt: new Date(Date.now() + 1000).toISOString()
    },
    {
      id: 'mcq_50',
      name: 'Practice Guru',
      desc: 'Solve 50 or more practice questions.',
      criteriaType: 'mcqs',
      criteriaValue: 50,
      icon: 'BookOpen',
      emoji: '📖',
      color: 'from-amber-500/15 to-yellow-500/15 border-amber-500/25 text-yellow-400',
      createdAt: new Date(Date.now() + 2000).toISOString()
    },
    {
      id: 'accuracy_75',
      name: 'Accuracy Master',
      desc: 'Achieve over 75% average test accuracy.',
      criteriaType: 'accuracy',
      criteriaValue: 75,
      icon: 'Target',
      emoji: '🎯',
      color: 'from-emerald-500/15 to-teal-500/15 border-emerald-500/25 text-emerald-400',
      createdAt: new Date(Date.now() + 3000).toISOString()
    },
    {
      id: 'syllabus_50',
      name: 'Scholar',
      desc: 'Acquire 500+ XP points in study sessions.',
      criteriaType: 'xp',
      criteriaValue: 500,
      icon: 'Award',
      emoji: '🏅',
      color: 'from-purple-500/15 to-pink-500/15 border-purple-500/25 text-purple-400',
      createdAt: new Date(Date.now() + 4000).toISOString()
    }
  ];

  try {
    const badges = await safeFirestoreQuery('badges_all', async () => {
      const snapshot = await db.collection('badges').orderBy('createdAt', 'asc').get();
      if (snapshot.empty) {
        return defaultBadges;
      }
      return snapshot.docs.map(doc => doc.data());
    }, defaultBadges);

    res.set('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=1200');
    res.json(badges);
  } catch (err) {
    console.error('[Get Badges Error]:', err.message);
    res.json(defaultBadges);
  }
});

module.exports = router;

