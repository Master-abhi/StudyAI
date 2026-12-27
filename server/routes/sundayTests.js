const express = require('express');
const router = express.Router();
const { admin, db, authAdmin } = require('../firebase-admin');
const { verifyFirebaseToken, verifyStaffOrAdmin } = require('../middleware/verifyFirebaseToken');
const { safeFirestoreQuery, invalidateCache } = require('../services/firestoreCache');

const COLLECTION = 'sunday_maha_tests';

async function getCachedRankedLeaderboard(testId) {
  return safeFirestoreQuery(
    `sunday_test_leaderboard_${testId}`,
    async () => {
      const subsSnap = await db.collection(COLLECTION).doc(testId).collection('submissions').get();
      const allSubs = subsSnap.docs.map(d => ({ uid: d.id, ...d.data() }));
      const ranked = sortSubmissionsForRanking(allSubs);
      return ranked.map((s) => ({
        uid: s.uid,
        displayName: s.displayName || 'Aspirant',
        score: s.score ?? 0,
        maxScore: s.maxScore ?? 0,
        correct: s.correct ?? 0,
        wrong: s.wrong ?? 0,
        accuracy: s.accuracy ?? 0,
        timeTakenSeconds: s.timeTakenSeconds ?? 0,
        prizePaid: Boolean(s.prizePaid)
      }));
    },
    [],
    15 * 60 * 1000
  );
}

async function getCachedTestDoc(testId) {
  return safeFirestoreQuery(
    `sunday_test_doc_${testId}`,
    async () => {
      const testSnap = await db.collection(COLLECTION).doc(testId).get();
      if (!testSnap.exists) return null;
      return { id: testSnap.id, ...(testSnap.data() || {}) };
    },
    null,
    5 * 60 * 1000
  );
}

function getPrizeForRank(rank) {
  if (rank === 1) return 101;
  if (rank === 2) return 51;
  if (rank === 3) return 21;
  if (rank >= 4 && rank <= 10) return 11;
  return 0;
}

async function resolveOptionalUser(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.split('Bearer ')[1];
  if (!idToken) return null;
  try {
    return await authAdmin.verifyIdToken(idToken);
  } catch (_) {
    return null;
  }
}

function getTestStatus(test, nowMs) {
  const startMs = Number(test.startTimeMs) || 0;
  const endMs = Number(test.endTimeMs) || 0;
  if (nowMs < startMs) return 'upcoming';
  if (nowMs >= startMs && nowMs < endMs) return 'live';
  return 'ended';
}

function normalizeQTypeValue(rawType) {
  const upper = String(rawType || 'standard').trim().toUpperCase();
  if (!upper || upper === 'MCQ' || upper === 'STANDARD') return 'standard';
  if (upper === 'ASSERTION_REASON' || upper === 'ASSERTION-REASON') return 'assertion_reason';
  if (upper === 'MATCH_COLUMN' || upper === 'MATCH-COLUMN' || upper === 'MATCH') return 'match_column';
  if (upper === 'ORDERING') return 'ordering';
  if (upper === 'MULTI_STATEMENT' || upper === 'MULTI-STATEMENT' || upper === 'STATEMENTS') return 'multi_statement';
  return upper.toLowerCase();
}

function extractStringList(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map(item => {
      if (item && typeof item === 'object') {
        return String(item.text ?? item.label ?? item.value ?? '').trim();
      }
      return String(item ?? '').trim();
    })
    .filter(Boolean);
}

function extractStatementsAndLabels(q) {
  const rawItems = Array.isArray(q.itemsToOrder) && q.itemsToOrder.length > 0
    ? q.itemsToOrder
    : (Array.isArray(q.statements) ? q.statements : []);

  const statements = [];
  const statementLabels = [];
  const existingLabels = Array.isArray(q.statementLabels) ? q.statementLabels.map(l => String(l ?? '').trim()) : [];

  rawItems.forEach((item, idx) => {
    if (item && typeof item === 'object') {
      const txt = String(item.text ?? item.statement ?? '').trim();
      if (txt) {
        statements.push(txt);
        statementLabels.push(String(item.id ?? existingLabels[idx] ?? '').trim());
      }
    } else {
      const txt = String(item ?? '').trim();
      if (txt) {
        statements.push(txt);
        statementLabels.push(existingLabels[idx] || '');
      }
    }
  });

  const hasAnyLabel = statementLabels.some(Boolean);
  return {
    statements,
    statementLabels: hasAnyLabel ? statementLabels : []
  };
}

function normalizeStructuredFields(q) {
  const assertion = String(q.assertion || '').trim();
  const reason = String(q.reason || '').trim();
  const columnI = extractStringList(Array.isArray(q.columnI) && q.columnI.length > 0 ? q.columnI : q.columnA);
  const columnII = extractStringList(Array.isArray(q.columnII) && q.columnII.length > 0 ? q.columnII : q.columnB);
  const { statements, statementLabels } = extractStatementsAndLabels(q);

  let qType = normalizeQTypeValue(q.qType);
  if (qType === 'standard') {
    if (assertion && reason) {
      qType = 'assertion_reason';
    } else if (columnI.length > 0 && columnII.length > 0) {
      qType = 'match_column';
    } else if (statements.length > 0) {
      qType = 'multi_statement';
    }
  }

  let questionText = String(q.question || '').trim();
  if (!questionText) {
    if (qType === 'assertion_reason' && (assertion || reason)) {
      questionText = 'नीचे दिए गए कथन [As] और कारण [R] के लिए सही विकल्प चुनिए:';
    } else if (qType === 'match_column' && (columnI.length > 0 || columnII.length > 0)) {
      questionText = 'निम्नलिखित को सुमेलित कीजिए-';
    } else if ((qType === 'multi_statement' || qType === 'ordering') && statements.length > 0) {
      questionText = 'नीचे दिए गए कथनों को पढ़िए और सही विकल्प चुनिए:';
    }
  }

  const meta = {};
  if (q.difficulty) meta.difficulty = String(q.difficulty);
  if (q.weightage) meta.weightage = String(q.weightage);
  if (typeof q.isCgSpecific === 'boolean') meta.isCgSpecific = q.isCgSpecific;
  if (q.examRelevance) meta.examRelevance = String(q.examRelevance);
  if (q.topic) meta.topic = String(q.topic);
  if (q.sourcePattern) meta.sourcePattern = String(q.sourcePattern);
  if (q.yearTrend) meta.yearTrend = String(q.yearTrend);
  if (typeof q.expectedIn2026 === 'boolean') meta.expectedIn2026 = q.expectedIn2026;

  return {
    questionText,
    qType,
    assertion,
    reason,
    columnI,
    columnII,
    statements,
    statementLabels,
    meta
  };
}

function sanitizeQuestionForLive(q, index) {
  const s = normalizeStructuredFields(q || {});
  const options = Array.isArray(q?.options)
    ? q.options.map(opt => (opt && typeof opt === 'object' ? String(opt.text ?? opt.label ?? '') : String(opt ?? '')))
    : [];
  return {
    id: q.id || `sq_${index}`,
    question: s.questionText,
    options,
    subject: q.subject || 'General Knowledge',
    qType: s.qType,
    assertion: s.assertion,
    reason: s.reason,
    columnI: s.columnI,
    columnII: s.columnII,
    statements: s.statements,
    statementLabels: s.statementLabels,
    ...s.meta
  };
}

function normalizeAdminQuestion(q, index, testId) {
  const s = normalizeStructuredFields(q || {});
  const options = Array.isArray(q.options)
    ? q.options.map(opt => (opt && typeof opt === 'object' ? String(opt.text ?? opt.label ?? '') : String(opt ?? '')))
    : [];
  const rawIdx = typeof q.correctIndex === 'number' ? q.correctIndex : parseInt(q.correctIndex, 10) || 0;
  const correctIndex = Math.min(Math.max(rawIdx, 0), Math.max(0, options.length - 1));
  return {
    id: (q.id && String(q.id).trim()) || `sq_${testId}_${index}_${Date.now()}`,
    question: s.questionText,
    options,
    correctIndex,
    explanation: String(q.explanation || '').trim(),
    subject: String(q.subject || 'General Knowledge').trim() || 'General Knowledge',
    qType: s.qType,
    assertion: s.assertion,
    reason: s.reason,
    columnI: s.columnI,
    columnII: s.columnII,
    statements: s.statements,
    statementLabels: s.statementLabels,
    ...s.meta
  };
}

function sortSubmissionsForRanking(submissions) {
  return [...submissions].sort((a, b) => {
    if ((b.score ?? 0) !== (a.score ?? 0)) return (b.score ?? 0) - (a.score ?? 0);
    if ((b.accuracy ?? 0) !== (a.accuracy ?? 0)) return (b.accuracy ?? 0) - (a.accuracy ?? 0);
    if ((a.timeTakenSeconds ?? 999999) !== (b.timeTakenSeconds ?? 999999)) {
      return (a.timeTakenSeconds ?? 999999) - (b.timeTakenSeconds ?? 999999);
    }
    return (a.submittedAtMs ?? 0) - (b.submittedAtMs ?? 0);
  });
}

// ── Public / Student Routes ──

// GET /api/sunday-tests/current - List Sunday Maha Tests with user's enrollment/submission + Top 10 for ended tests
router.get('/current', async (req, res) => {
  try {
    const user = await resolveOptionalUser(req);
    const now = Date.now();

    const rawTests = await safeFirestoreQuery(
      'sunday_tests_catalog',
      async () => {
        const snapshot = await db.collection(COLLECTION).get();
        return snapshot.docs.map(doc => {
          const d = doc.data() || {};
          return {
            id: doc.id,
            title: d.title || 'Sunday Maha Test',
            description: d.description || '',
            startTime: d.startTime,
            endTime: d.endTime,
            startTimeMs: d.startTimeMs,
            endTimeMs: d.endTimeMs,
            durationMinutes: d.durationMinutes || 60,
            language: d.language || 'hindi',
            positiveMarks: typeof d.positiveMarks === 'number' ? d.positiveMarks : 1,
            negativeMarks: typeof d.negativeMarks === 'number' ? d.negativeMarks : 0.25,
            totalQuestions: Array.isArray(d.questions) ? d.questions.length : (d.totalQuestions || 0),
            enrolledCount: d.enrolledCount || 0,
            submittedCount: d.submittedCount || 0
          };
        });
      },
      [],
      5 * 60 * 1000
    );

    const sortedTests = [...(Array.isArray(rawTests) ? rawTests : [])];
    // Sort: Live first, then upcoming (nearest first), then ended (newest first)
    sortedTests.sort((a, b) => {
      const sa = getTestStatus(a, now);
      const sb = getTestStatus(b, now);
      const order = { live: 0, upcoming: 1, ended: 2 };
      if (order[sa] !== order[sb]) return order[sa] - order[sb];
      if (sa === 'upcoming') return (a.startTimeMs || 0) - (b.startTimeMs || 0);
      return (b.startTimeMs || 0) - (a.startTimeMs || 0);
    });

    const testsWithMeta = await Promise.all(
      sortedTests.map(async (t) => {
        const status = getTestStatus(t, now);
        let isEnrolled = false;
        let hasSubmitted = false;
        let mySubmission = null;
        let top10 = [];
        let myRank = null;

        if (user) {
          const forceFresh = req.query.fresh === '1';
          const fetchUserMeta = async () => {
            const [enrollSnap, subSnap] = await Promise.all([
              db.collection(COLLECTION).doc(t.id).collection('enrollments').doc(user.uid).get(),
              db.collection(COLLECTION).doc(t.id).collection('submissions').doc(user.uid).get()
            ]);
            let subData = null;
            if (subSnap.exists) {
              const sd = subSnap.data() || {};
              subData = {
                score: sd.score || 0,
                maxScore: sd.maxScore || 0,
                correct: sd.correct || 0,
                wrong: sd.wrong || 0,
                skipped: sd.skipped || 0,
                accuracy: sd.accuracy || 0,
                timeTakenSeconds: sd.timeTakenSeconds || 0,
                submittedAt: sd.submittedAt || ''
              };
            }
            return {
              isEnrolled: enrollSnap.exists,
              hasSubmitted: subSnap.exists,
              mySubmission: subData
            };
          };

          if (forceFresh) {
            invalidateCache(`sunday_test_user_${t.id}_${user.uid}`);
          }

          const userMeta = await safeFirestoreQuery(
            `sunday_test_user_${t.id}_${user.uid}`,
            fetchUserMeta,
            { isEnrolled: false, hasSubmitted: false, mySubmission: null },
            30 * 1000
          );
          isEnrolled = Boolean(userMeta?.isEnrolled);
          hasSubmitted = Boolean(userMeta?.hasSubmitted);
          mySubmission = userMeta?.mySubmission || null;
        }

        if (status === 'ended') {
          const ranked = await getCachedRankedLeaderboard(t.id);

          top10 = (Array.isArray(ranked) ? ranked : []).slice(0, 10).map((s, idx) => {
            const rank = idx + 1;
            return {
              rank,
              displayName: s.displayName || 'Aspirant',
              score: s.score ?? 0,
              maxScore: s.maxScore ?? 0,
              correct: s.correct ?? 0,
              wrong: s.wrong ?? 0,
              accuracy: s.accuracy ?? 0,
              timeTakenSeconds: s.timeTakenSeconds ?? 0,
              prizeAmount: getPrizeForRank(rank),
              prizePaid: Boolean(s.prizePaid),
              isMe: Boolean(user && s.uid === user.uid)
            };
          });

          if (user && Array.isArray(ranked)) {
            const myIdx = ranked.findIndex(s => s.uid === user.uid);
            if (myIdx !== -1) {
              myRank = {
                rank: myIdx + 1,
                totalParticipants: ranked.length,
                prizeAmount: getPrizeForRank(myIdx + 1)
              };
            }
          }
        }

        return {
          id: t.id,
          title: t.title || 'Sunday Maha Test',
          description: t.description || '',
          startTime: t.startTime,
          endTime: t.endTime,
          startTimeMs: t.startTimeMs,
          endTimeMs: t.endTimeMs,
          durationMinutes: t.durationMinutes || 60,
          language: t.language || 'hindi',
          positiveMarks: typeof t.positiveMarks === 'number' ? t.positiveMarks : 1,
          negativeMarks: typeof t.negativeMarks === 'number' ? t.negativeMarks : 0.25,
          totalQuestions: Array.isArray(t.questions) ? t.questions.length : (t.totalQuestions || 0),
          enrolledCount: t.enrolledCount || 0,
          submittedCount: t.submittedCount || 0,
          status,
          isEnrolled,
          hasSubmitted,
          mySubmission,
          myRank,
          top10
        };
      })
    );

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      success: true,
      serverTime: now,
      tests: testsWithMeta
    });
  } catch (err) {
    console.error('[Sunday Tests Current Error]:', err.message);
    res.status(500).json({ error: 'Failed to load Sunday Maha Tests.' });
  }
});

// POST /api/sunday-tests/:id/enroll - Enroll logged-in user into a Sunday Maha Test
router.post('/:id/enroll', verifyFirebaseToken, async (req, res) => {
  try {
    const testId = req.params.id;
    const uid = req.user.uid;
    const now = Date.now();

    const testData = await getCachedTestDoc(testId);
    if (!testData) {
      return res.status(404).json({ error: 'Sunday Maha Test not found.' });
    }
    if (now >= (testData.endTimeMs || 0)) {
      return res.status(400).json({ error: 'Enrollment closed because this Sunday Maha Test has already ended.' });
    }

    const testRef = db.collection(COLLECTION).doc(testId);
    const enrollRef = testRef.collection('enrollments').doc(uid);

    let resultStatus = 'enrolled';
    let enrolledCount = testData.enrolledCount || 0;

    // Only lock the user's own enrollment doc to eliminate single-doc transaction contention on testRef
    await db.runTransaction(async (transaction) => {
      const enrollSnap = await transaction.get(enrollRef);
      if (enrollSnap.exists) {
        resultStatus = 'already_enrolled';
        return;
      }

      let resolvedName = req.user.name || req.body?.displayName || '';
      if (!resolvedName) {
        try {
          const userDoc = await transaction.get(db.collection('users').doc(uid));
          if (userDoc.exists) {
            resolvedName = userDoc.data()?.displayName || userDoc.data()?.name || '';
          }
        } catch (_) {}
      }
      if (!resolvedName) {
        resolvedName = (req.user.email || 'Aspirant').split('@')[0];
      }

      transaction.set(enrollRef, {
        uid,
        displayName: String(resolvedName).trim().slice(0, 80) || 'Aspirant',
        email: req.user.email || '',
        enrolledAt: new Date(now).toISOString(),
        enrolledAtMs: now
      });
    });

    if (resultStatus === 'enrolled') {
      enrolledCount += 1;
      // Atomic counter increment outside transaction so concurrent enrolls never retry/fail
      testRef.set(
        { enrolledCount: admin.firestore.FieldValue.increment(1) },
        { merge: true }
      ).catch((incErr) => console.warn('[Sunday Test Enroll Count Increment Warn]:', incErr.message));
    }

    invalidateCache(`sunday_test_user_${testId}_${uid}`);
    invalidateCache('sunday_tests_catalog');

    res.json({
      success: true,
      status: resultStatus,
      enrolledCount
    });
  } catch (err) {
    console.error('[Sunday Test Enroll Error]:', err.message);
    res.status(err.statusCode || 500).json({ error: err.message || 'Failed to enroll in Sunday Maha Test.' });
  }
});

// GET /api/sunday-tests/:id/questions - Fetch live test questions (no answers) for enrolled user
router.get('/:id/questions', verifyFirebaseToken, async (req, res) => {
  try {
    const testId = req.params.id;
    const uid = req.user.uid;
    const now = Date.now();

    const testRef = db.collection(COLLECTION).doc(testId);
    const [testData, enrollSnap, subSnap] = await Promise.all([
      getCachedTestDoc(testId),
      testRef.collection('enrollments').doc(uid).get(),
      testRef.collection('submissions').doc(uid).get()
    ]);

    if (!testData) {
      return res.status(404).json({ error: 'Sunday Maha Test not found.' });
    }
    if (!enrollSnap.exists) {
      return res.status(403).json({ error: 'Pehle Enroll karein tabhi live test start kar sakte hain.' });
    }

    if (subSnap.exists) {
      return res.status(400).json({ error: 'Aap ye Sunday Maha Test pehle hi submit kar chuke hain.' });
    }

    const startMs = Number(testData.startTimeMs) || 0;
    const endMs = Number(testData.endTimeMs) || 0;
    if (now < startMs) {
      return res.status(403).json({ error: 'Test abhi start nahi hua hai. Scheduled time ka wait karein.' });
    }
    if (now >= endMs) {
      return res.status(403).json({ error: 'Test window samapt ho chuki hai.' });
    }

    const questions = Array.isArray(testData.questions)
      ? testData.questions.map((q, idx) => sanitizeQuestionForLive(q, idx))
      : [];

    if (questions.length === 0) {
      return res.status(400).json({ error: 'Is test me abhi koi questions available nahi hain.' });
    }

    const durationSec = (testData.durationMinutes || 60) * 60;
    const windowRemainingSec = Math.max(1, Math.floor((endMs - now) / 1000));
    const remainingSeconds = Math.min(durationSec, windowRemainingSec);

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      success: true,
      serverTime: now,
      remainingSeconds,
      test: {
        id: testData.id || testId,
        title: testData.title || 'Sunday Maha Test',
        durationMinutes: testData.durationMinutes || 60,
        language: testData.language || 'hindi',
        positiveMarks: typeof testData.positiveMarks === 'number' ? testData.positiveMarks : 1,
        negativeMarks: typeof testData.negativeMarks === 'number' ? testData.negativeMarks : 0.25,
        endTimeMs: endMs
      },
      questions
    });
  } catch (err) {
    console.error('[Sunday Test Questions Error]:', err.message);
    res.status(500).json({ error: 'Failed to load live test questions.' });
  }
});

// POST /api/sunday-tests/:id/submit - Submit and grade Sunday Maha Test server-side
router.post('/:id/submit', verifyFirebaseToken, async (req, res) => {
  try {
    const testId = req.params.id;
    const uid = req.user.uid;
    const now = Date.now();
    const { answers, timeTakenSeconds } = req.body || {};

    if (!Array.isArray(answers)) {
      return res.status(400).json({ error: 'Answers array is required.' });
    }

    const testData = await getCachedTestDoc(testId);
    if (!testData) {
      return res.status(404).json({ error: 'Sunday Maha Test not found.' });
    }

    const startMs = Number(testData.startTimeMs) || 0;
    const endMs = Number(testData.endTimeMs) || 0;
    if (now < startMs) {
      return res.status(400).json({ error: 'Test has not started yet.' });
    }
    // 2-minute grace period for auto-submit right at endTime
    if (now > endMs + 2 * 60 * 1000) {
      return res.status(400).json({ error: 'Submission window has closed.' });
    }

    const testRef = db.collection(COLLECTION).doc(testId);
    const enrollRef = testRef.collection('enrollments').doc(uid);
    const subRef = testRef.collection('submissions').doc(uid);

    let savedSubmission = null;

    // Only lock this user's own enrollment/submission docs (no single-doc hotspot on testRef)
    await db.runTransaction(async (transaction) => {
      const [enrollSnap, subSnap] = await Promise.all([
        transaction.get(enrollRef),
        transaction.get(subRef)
      ]);

      if (!enrollSnap.exists) {
        const err = new Error('You must enroll before submitting this test.');
        err.statusCode = 403;
        throw err;
      }

      if (subSnap.exists) {
        const existingSd = subSnap.data() || {};
        const err = new Error('You have already submitted this Sunday Maha Test.');
        err.statusCode = 409;
        err.alreadySubmitted = true;
        err.existingSubmission = {
          score: existingSd.score || 0,
          maxScore: existingSd.maxScore || 0,
          correct: existingSd.correct || 0,
          wrong: existingSd.wrong || 0,
          skipped: existingSd.skipped || 0,
          accuracy: existingSd.accuracy || 0,
          timeTakenSeconds: existingSd.timeTakenSeconds || 0,
          submittedAt: existingSd.submittedAt || ''
        };
        throw err;
      }

      const questions = Array.isArray(testData.questions) ? testData.questions : [];
      const positiveMarks = typeof testData.positiveMarks === 'number' ? testData.positiveMarks : 1;
      const negativeMarks = typeof testData.negativeMarks === 'number' ? testData.negativeMarks : 0.25;

      let correct = 0;
      let wrong = 0;
      let skipped = 0;
      const cleanedAnswers = questions.map((q, idx) => {
        const ans = answers[idx];
        if (typeof ans !== 'number' || ans < 0 || !Array.isArray(q.options) || ans >= q.options.length) {
          skipped += 1;
          return null;
        }
        if (ans === q.correctIndex) {
          correct += 1;
        } else {
          wrong += 1;
        }
        return ans;
      });

      const rawScore = correct * positiveMarks - wrong * negativeMarks;
      const score = Math.round(rawScore * 100) / 100;
      const maxScore = Math.round(questions.length * positiveMarks * 100) / 100;
      const attempted = correct + wrong;
      const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
      const maxDurationSec = (testData.durationMinutes || 60) * 60;
      const cleanTimeTaken = Math.min(maxDurationSec, Math.max(1, Math.round(Number(timeTakenSeconds) || 1)));

      const enrollData = enrollSnap.data() || {};
      const displayName = enrollData.displayName || req.user.name || (req.user.email || 'Aspirant').split('@')[0];

      savedSubmission = {
        uid,
        displayName,
        email: req.user.email || enrollData.email || '',
        answers: cleanedAnswers,
        correct,
        wrong,
        skipped,
        score,
        maxScore,
        accuracy,
        timeTakenSeconds: cleanTimeTaken,
        submittedAt: new Date(now).toISOString(),
        submittedAtMs: now,
        prizePaid: false
      };

      transaction.set(subRef, savedSubmission);
    });

    // Atomic counter increment outside transaction so simultaneous submits never contend
    testRef.set(
      { submittedCount: admin.firestore.FieldValue.increment(1) },
      { merge: true }
    ).catch((incErr) => console.warn('[Sunday Test Submit Count Increment Warn]:', incErr.message));

    invalidateCache(`sunday_test_user_${testId}_${uid}`);
    invalidateCache('sunday_tests_catalog');
    invalidateCache(`sunday_test_leaderboard_${testId}`);

    res.json({
      success: true,
      submission: {
        score: savedSubmission.score,
        maxScore: savedSubmission.maxScore,
        correct: savedSubmission.correct,
        wrong: savedSubmission.wrong,
        skipped: savedSubmission.skipped,
        accuracy: savedSubmission.accuracy,
        timeTakenSeconds: savedSubmission.timeTakenSeconds,
        submittedAt: savedSubmission.submittedAt
      }
    });
  } catch (err) {
    console.error('[Sunday Test Submit Error]:', err.message);
    if (err.alreadySubmitted) {
      invalidateCache(`sunday_test_user_${req.params.id}_${req.user.uid}`);
      return res.status(409).json({
        error: err.message,
        alreadySubmitted: true,
        submission: err.existingSubmission || null
      });
    }
    res.status(err.statusCode || 500).json({ error: err.message || 'Failed to submit Sunday Maha Test.' });
  }
});

// GET /api/sunday-tests/:id/leaderboard - Get Top 10 Ranking & Prizes after test ends
router.get('/:id/leaderboard', async (req, res) => {
  try {
    const testId = req.params.id;
    const user = await resolveOptionalUser(req);
    const now = Date.now();

    const testData = await getCachedTestDoc(testId);
    if (!testData) {
      return res.status(404).json({ error: 'Sunday Maha Test not found.' });
    }

    const endMs = Number(testData.endTimeMs) || 0;
    if (now < endMs) {
      return res.json({
        success: true,
        locked: true,
        endTimeMs: endMs,
        serverTime: now,
        top10: []
      });
    }

    const ranked = await getCachedRankedLeaderboard(testId);

    const top10 = ranked.slice(0, 10).map((s, idx) => {
      const rank = idx + 1;
      return {
        rank,
        displayName: s.displayName || 'Aspirant',
        score: s.score ?? 0,
        maxScore: s.maxScore ?? 0,
        correct: s.correct ?? 0,
        wrong: s.wrong ?? 0,
        accuracy: s.accuracy ?? 0,
        timeTakenSeconds: s.timeTakenSeconds ?? 0,
        prizeAmount: getPrizeForRank(rank),
        prizePaid: Boolean(s.prizePaid),
        isMe: Boolean(user && s.uid === user.uid)
      };
    });

    let myRank = null;
    if (user) {
      const myIdx = ranked.findIndex(s => s.uid === user.uid);
      if (myIdx !== -1) {
        myRank = {
          rank: myIdx + 1,
          totalParticipants: ranked.length,
          prizeAmount: getPrizeForRank(myIdx + 1)
        };
      }
    }

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      success: true,
      locked: false,
      totalParticipants: ranked.length,
      top10,
      myRank,
      serverTime: now
    });
  } catch (err) {
    console.error('[Sunday Test Leaderboard Error]:', err.message);
    res.status(500).json({ error: 'Failed to load Sunday Maha Test ranking.' });
  }
});

// ── Admin Routes ──

// GET /api/sunday-tests/admin/list - List all Sunday Maha Tests for Admin Panel
router.get('/admin/list', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const now = Date.now();
    const snapshot = await db.collection(COLLECTION).get();
    const tests = snapshot.docs.map(doc => {
      const d = doc.data() || {};
      return {
        id: doc.id,
        title: d.title || 'Sunday Maha Test',
        description: d.description || '',
        startTime: d.startTime,
        endTime: d.endTime,
        startTimeMs: d.startTimeMs,
        endTimeMs: d.endTimeMs,
        durationMinutes: d.durationMinutes || 60,
        language: d.language || 'hindi',
        positiveMarks: typeof d.positiveMarks === 'number' ? d.positiveMarks : 1,
        negativeMarks: typeof d.negativeMarks === 'number' ? d.negativeMarks : 0.25,
        totalQuestions: Array.isArray(d.questions) ? d.questions.length : (d.totalQuestions || 0),
        enrolledCount: d.enrolledCount || 0,
        submittedCount: d.submittedCount || 0,
        status: getTestStatus(d, now),
        createdAt: d.createdAt,
        updatedAt: d.updatedAt
      };
    });

    tests.sort((a, b) => (b.startTimeMs || 0) - (a.startTimeMs || 0));
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({ success: true, tests, serverTime: now });
  } catch (err) {
    console.error('[Admin Sunday Tests List Error]:', err.message);
    res.status(500).json({ error: 'Failed to load Sunday Maha Tests.' });
  }
});

// GET /api/sunday-tests/admin/:id - Full details, questions, enrollments & ranked submissions for Admin
router.get('/admin/:id', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const testId = req.params.id;
    const testRef = db.collection(COLLECTION).doc(testId);
    const [testSnap, enrollSnap, subSnap] = await Promise.all([
      testRef.get(),
      testRef.collection('enrollments').get(),
      testRef.collection('submissions').get()
    ]);

    if (!testSnap.exists) {
      return res.status(404).json({ error: 'Sunday Maha Test not found.' });
    }

    const data = testSnap.data() || {};
    const enrollments = enrollSnap.docs.map(d => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => (b.enrolledAtMs || 0) - (a.enrolledAtMs || 0));

    const rawSubs = subSnap.docs.map(d => ({ uid: d.id, ...d.data() }));
    const rankedSubmissions = sortSubmissionsForRanking(rawSubs).map((s, idx) => {
      const rank = idx + 1;
      return {
        rank,
        uid: s.uid,
        displayName: s.displayName || 'Aspirant',
        email: s.email || '',
        score: s.score ?? 0,
        maxScore: s.maxScore ?? 0,
        correct: s.correct ?? 0,
        wrong: s.wrong ?? 0,
        skipped: s.skipped ?? 0,
        accuracy: s.accuracy ?? 0,
        timeTakenSeconds: s.timeTakenSeconds ?? 0,
        submittedAt: s.submittedAt || '',
        prizeAmount: getPrizeForRank(rank),
        prizePaid: Boolean(s.prizePaid)
      };
    });

    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      success: true,
      test: {
        id: testSnap.id,
        ...data,
        status: getTestStatus(data, Date.now())
      },
      enrollments,
      rankedSubmissions
    });
  } catch (err) {
    console.error('[Admin Sunday Test Detail Error]:', err.message);
    res.status(500).json({ error: 'Failed to load Sunday Maha Test details.' });
  }
});

// POST /api/sunday-tests/admin/save - Create or Update Sunday Maha Test
router.post('/admin/save', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const {
      id,
      title,
      description,
      startTime,
      durationMinutes,
      language,
      positiveMarks,
      negativeMarks,
      questions
    } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'Test title is required.' });
    }
    if (!startTime) {
      return res.status(400).json({ error: 'Test start date and time are required.' });
    }

    const parsedStartMs = new Date(startTime).getTime();
    if (Number.isNaN(parsedStartMs)) {
      return res.status(400).json({ error: 'Invalid start date/time.' });
    }

    const durMins = Math.min(Math.max(parseInt(durationMinutes, 10) || 60, 1), 360);
    const parsedEndMs = parsedStartMs + durMins * 60 * 1000;

    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'At least 1 question is required.' });
    }

    const testId = (id && String(id).trim()) || `smt_${Date.now()}`;
    const testRef = db.collection(COLLECTION).doc(testId);
    const existingSnap = id ? await testRef.get() : null;
    const existingData = existingSnap && existingSnap.exists ? existingSnap.data() || {} : null;

    const normalizedQuestions = questions.map((q, idx) => normalizeAdminQuestion(q, idx, testId));
    for (let i = 0; i < normalizedQuestions.length; i++) {
      if (!normalizedQuestions[i].question || normalizedQuestions[i].options.length < 2) {
        return res.status(400).json({ error: `Question #${i + 1} must have text and at least 2 options.` });
      }
    }

    const nowIso = new Date().toISOString();
    const posMarks = typeof positiveMarks === 'number' && positiveMarks > 0 ? positiveMarks : (parseFloat(positiveMarks) || 1);
    const negMarks = typeof negativeMarks === 'number' && negativeMarks >= 0 ? negativeMarks : Math.max(0, parseFloat(negativeMarks) || 0);

    const payload = {
      id: testId,
      title: String(title).trim(),
      description: String(description || '').trim(),
      startTime: new Date(parsedStartMs).toISOString(),
      endTime: new Date(parsedEndMs).toISOString(),
      startTimeMs: parsedStartMs,
      endTimeMs: parsedEndMs,
      durationMinutes: durMins,
      language: language === 'english' ? 'english' : 'hindi',
      positiveMarks: posMarks,
      negativeMarks: negMarks,
      questions: normalizedQuestions,
      totalQuestions: normalizedQuestions.length,
      enrolledCount: existingData ? (existingData.enrolledCount || 0) : 0,
      submittedCount: existingData ? (existingData.submittedCount || 0) : 0,
      createdAt: existingData?.createdAt || nowIso,
      updatedAt: nowIso
    };

    await testRef.set(payload, { merge: true });
    invalidateCache('sunday_tests_catalog');
    invalidateCache(`sunday_test_doc_${testId}`);

    res.json({
      success: true,
      test: {
        ...payload,
        status: getTestStatus(payload, Date.now())
      }
    });
  } catch (err) {
    console.error('[Admin Sunday Test Save Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to save Sunday Maha Test.' });
  }
});

// PATCH /api/sunday-tests/admin/:id/prize-status - Mark prize payout status for a ranker
router.patch('/admin/:id/prize-status', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    const { uid, prizePaid } = req.body || {};
    if (!uid) {
      return res.status(400).json({ error: 'uid is required.' });
    }
    await db
      .collection(COLLECTION)
      .doc(id)
      .collection('submissions')
      .doc(uid)
      .set({ prizePaid: Boolean(prizePaid) }, { merge: true });
    invalidateCache(`sunday_test_leaderboard_${id}`);
    res.json({ success: true, uid, prizePaid: Boolean(prizePaid) });
  } catch (err) {
    console.error('[Admin Prize Status Error]:', err.message);
    res.status(500).json({ error: 'Failed to update prize payout status.' });
  }
});

// DELETE /api/sunday-tests/admin/:id - Delete a Sunday Maha Test
router.delete('/admin/:id', verifyStaffOrAdmin('tests'), async (req, res) => {
  try {
    const { id } = req.params;
    await db.collection(COLLECTION).doc(id).delete();
    invalidateCache('sunday_tests_catalog');
    invalidateCache(`sunday_test_doc_${id}`);
    invalidateCache(`sunday_test_leaderboard_${id}`);
    res.json({ success: true });
  } catch (err) {
    console.error('[Admin Sunday Test Delete Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete Sunday Maha Test.' });
  }
});

module.exports = router;
