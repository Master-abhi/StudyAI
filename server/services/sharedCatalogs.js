const { db } = require('../firebase-admin');
const {
  safeSharedCatalogQuery,
  invalidateCache,
  invalidateSharedCatalog
} = require('./firestoreCache');

const TESTS_CATALOG_DOC = 'tests_catalog_v1';
const TESTS_CATALOG_KEY = 'tests_catalog_shared_v1';
const SYLLABI_CATALOG_DOC = 'syllabi_catalog_v1';
const SYLLABI_CATALOG_KEY = 'syllabi_custom_all';

/**
 * Builds and caches lightweight metadata for all tests in a single Firestore catalog doc.
 * Shared by /api/tests, /api/tests/subjects, /api/syllabus/topic-tests, and /api/admin/tests.
 */
async function getTestsCatalog(forceRefresh = false) {
  return safeSharedCatalogQuery(
    TESTS_CATALOG_DOC,
    TESTS_CATALOG_KEY,
    async () => {
      const snapshot = await db.collection('tests').get();
      return snapshot.docs.map(doc => {
        const d = doc.data() || {};
        const pat = d.pattern || {};
        const qCount = pat.totalQuestions || d.totalQuestions || (Array.isArray(d.questions) ? d.questions.length : 0);
        const rawDur = pat.durationMinutes || d.durationMinutes;
        const durMins = (rawDur && !(qCount <= 25 && rawDur >= 60))
          ? rawDur
          : (qCount <= 10 ? 15 : qCount <= 25 ? Math.round(qCount * 1.5) : (d.mode === 'mock' ? 120 : 15));
        const marks = pat.totalMarks || d.totalMarks || (Array.isArray(d.questions) ? d.questions.length : 10);

        return {
          id: d.id || doc.id,
          title: d.title || '',
          topic: d.topic || d.topicName || d.topicNameHi || d.subTopic || '',
          topicId: d.topicId || '',
          topicIds: Array.isArray(d.topicIds) ? d.topicIds : [],
          examId: d.examId || (Array.isArray(d.examIds) && d.examIds[0]) || '',
          examIds: Array.isArray(d.examIds) ? d.examIds : (d.examId ? [d.examId] : []),
          examName: d.examName || (Array.isArray(d.examNames) && d.examNames[0]) || '',
          examNames: Array.isArray(d.examNames) ? d.examNames : (d.examName ? [d.examName] : []),
          subject: d.subject || 'General Knowledge',
          mode: d.mode || 'quiz',
          language: d.language || 'hindi',
          totalQuestions: qCount,
          durationMinutes: durMins,
          totalMarks: marks,
          pattern: pat,
          isDailyQuiz: Boolean(d.isDailyQuiz),
          quizDate: d.quizDate || '',
          createdAt: d.createdAt || ''
        };
      });
    },
    [],
    {
      localTtlMs: 10 * 60 * 1000,
      sharedTtlMs: 12 * 60 * 60 * 1000,
      forceRefresh
    }
  );
}

function invalidateTestsCatalog() {
  invalidateSharedCatalog(TESTS_CATALOG_DOC, TESTS_CATALOG_KEY);
  invalidateCache('tests');
  invalidateCache('test_subjects');
  invalidateCache('topic_tests_catalog');
  invalidateCache('admin_tests_meta');
  invalidateCache('pool_stats');
  invalidateCache('daily_quizzes');
}

function invalidateSyllabiCatalog() {
  invalidateSharedCatalog(SYLLABI_CATALOG_DOC, SYLLABI_CATALOG_KEY);
  invalidateSharedCatalog('study_notes_knowledge_v1', 'study_notes_knowledge_all');
}

module.exports = {
  TESTS_CATALOG_DOC,
  TESTS_CATALOG_KEY,
  SYLLABI_CATALOG_DOC,
  SYLLABI_CATALOG_KEY,
  getTestsCatalog,
  invalidateTestsCatalog,
  invalidateSyllabiCatalog
};
