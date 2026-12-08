const { db } = require('../firebase-admin');
const { invalidateSharedCatalog, isQuotaCooldownActive, markQuotaExceeded } = require('./firestoreCache');

/**
 * Parses date string (e.g. "2026-08-08", "08-08-2026", "2026-08-08T12:00:00Z") into standard YYYY-MM-DD string
 */
function parseToIsoDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const clean = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  
  // Try ISO parse
  const d = new Date(clean);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  
  // Try DD-MM-YYYY format
  const parts = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (parts) {
    const day = parts[1].padStart(2, '0');
    const month = parts[2].padStart(2, '0');
    const year = parts[3];
    return `${year}-${month}-${day}`;
  }

  return null;
}

/**
 * Gets today's date in YYYY-MM-DD format (IST timezone aware)
 */
function getTodayIsoDate() {
  const now = new Date();
  // Adjust for IST UTC+5:30
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(now.getTime() + istOffset);
  return istDate.toISOString().split('T')[0];
}

let lastSchedulerRunTime = 0;
const MIN_SCAN_INTERVAL_MS = 6 * 60 * 60 * 1000; // Run at most once per 6 hours across all instances

/**
 * Runs the automated job deadline alert scan & expired notification cleanup
 */
async function runJobDeadlineScheduler(force = false) {
  if (!force && (isQuotaCooldownActive() || Date.now() - lastSchedulerRunTime < MIN_SCAN_INTERVAL_MS)) {
    console.log('[Job Deadline Scheduler] Scan skipped: recently executed or quota shield active.');
    return { success: true, message: 'Scan skipped: already run recently' };
  }

  // Check shared Firestore lock doc (1 read) so serverless cold starts don't repeatedly scan collections
  if (!force) {
    try {
      const stateDoc = await db.collection('app_cache').doc('job_scheduler_state').get();
      const lastRunAt = stateDoc.exists ? (Number(stateDoc.data()?.lastRunAt) || 0) : 0;
      if (Date.now() - lastRunAt < MIN_SCAN_INTERVAL_MS) {
        lastSchedulerRunTime = lastRunAt;
        console.log('[Job Deadline Scheduler] Scan skipped via shared state (within 6h window).');
        return { success: true, message: 'Scan skipped: shared state fresh' };
      }
    } catch (lockErr) {
      if (markQuotaExceeded(lockErr)) {
        return { success: false, error: 'Quota shield active' };
      }
    }
  }

  console.log('[Job Deadline Scheduler] Running job deadline alert scan & expired notification cleanup...');
  const todayStr = getTodayIsoDate();
  console.log(`[Job Deadline Scheduler] Today IST Date: ${todayStr}`);

  let createdAlertsCount = 0;
  let deletedExpiredCount = 0;

  try {
    // 1. AUTO CLEANUP EXPIRED NOTIFICATIONS (date < today)
    const notifsSnap = await db.collection('notifications').get();
    const batchDelete = db.batch();
    let hasDeleteOps = false;

    // Track existing non-expired notifications to avoid duplicate alerts and redundant reads
    const existingTitlesSet = new Set();
    const existingJobIdsSet = new Set();

    notifsSnap.docs.forEach(doc => {
      const data = doc.data();
      const lastDate = parseToIsoDate(data.lastDate || data.deadline || data.expiryDate || data.expiresAt);

      // If notification has a last date / expiry date and it is in the past (< todayStr)
      if (lastDate && lastDate < todayStr) {
        console.log(`[Job Deadline Scheduler] Deleting expired notification: "${data.title}" (Expired on ${lastDate})`);
        batchDelete.delete(doc.ref);
        deletedExpiredCount++;
        hasDeleteOps = true;
      } else {
        if (data.title) existingTitlesSet.add(data.title.toLowerCase());
        if (data.jobId) existingJobIdsSet.add(data.jobId);
      }
    });

    if (hasDeleteOps) {
      await batchDelete.commit();
      console.log(`[Job Deadline Scheduler] Successfully deleted ${deletedExpiredCount} expired notifications from Firestore ✅`);
    }

    // 2. FETCH ALL JOBS & SCAN FOR DEADLINES EXPIRING TODAY OR SOON
    let articles = [];
    try {
      const cacheDoc = await db.collection('jobs').doc('cache').get();
      if (cacheDoc.exists && Array.isArray(cacheDoc.data()?.articles)) {
        articles = cacheDoc.data().articles;
      }
    } catch (e) {
      console.warn('[Job Deadline Scheduler] Error reading jobs cache from Firestore:', e.message);
    }

    // Also fetch from dedicated job_alerts collection if available
    try {
      const articlesSnap = await db.collection('job_alerts').limit(100).get();
      const firestoreJobs = articlesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      articles = [...articles, ...firestoreJobs];
    } catch (e) {
      // Ignore if query fails
    }

    // Deduplicate jobs by title
    const seenTitles = new Set();
    const uniqueJobs = articles.filter(art => {
      const title = (art.title || art.title_hi || '').trim();
      if (!title || seenTitles.has(title.toLowerCase())) return false;
      seenTitles.add(title.toLowerCase());
      return true;
    });

    // Check deadlines for each job
    const notifBatch = db.batch();
    let hasNotifOps = false;

    for (const job of uniqueJobs) {
      const lastDate = parseToIsoDate(job.lastDate || job.last_date || job.deadline);
      if (!lastDate) continue;

      const title = job.title_hi || job.title;
      const dept = job.department || job.dept || job.organization || job.board || 'सरकारी विभाग';
      const posts = job.totalPosts || job.posts || job.vacancies || '';

      // Check if job deadline is TODAY
      if (lastDate === todayStr) {
        const notifTitle = `⚠️ LAST DATE ALERT: ${title}`;
        const jobIdKey = job.id || job.url || title;

        // Check if alert already sent for this job today
        if (existingTitlesSet.has(notifTitle.toLowerCase()) || existingJobIdsSet.has(jobIdKey)) {
          continue;
        }

        const notifId = `deadline_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const notifDocRef = db.collection('notifications').doc(notifId);

        const newNotif = {
          id: notifId,
          jobId: jobIdKey,
          title: notifTitle,
          message: `🚨 आज (${lastDate}) फॉर्म भरने की अंतिम तिथि है! [${dept}] ${posts ? `(${posts})` : ''} के लिए तुरंत आवेदन करें ताकि मौका न छूटे!`,
          type: 'job_deadline',
          actionUrl: job.url || '/jobs',
          actionText: 'Apply Now',
          lastDate: lastDate,
          expiresAt: lastDate,
          pinned: true,
          targetExam: 'all',
          createdAt: new Date().toISOString(),
          createdBy: 'Auto Job Deadline Bot'
        };

        notifBatch.set(notifDocRef, newNotif);
        createdAlertsCount++;
        hasNotifOps = true;
        console.log(`[Job Deadline Scheduler] Created LAST DATE alert for: "${title}" (Deadline: ${lastDate})`);
      }
    }

    if (hasNotifOps) {
      await notifBatch.commit();
      console.log(`[Job Deadline Scheduler] Published ${createdAlertsCount} new job deadline alerts to Firestore ✅`);
    }

    lastSchedulerRunTime = Date.now();
    db.collection('app_cache').doc('job_scheduler_state').set({ lastRunAt: lastSchedulerRunTime }).catch(() => {});
    if (createdAlertsCount > 0 || deletedExpiredCount > 0) {
      invalidateSharedCatalog('notifications_feed_v1', 'notifications_feed_all');
    }
    return {
      success: true,
      createdAlertsCount,
      deletedExpiredCount,
      scannedTodayDate: todayStr
    };
  } catch (err) {
    lastSchedulerRunTime = Date.now();
    markQuotaExceeded(err);
    if (err.message && (err.message.includes('RESOURCE_EXHAUSTED') || err.message.includes('Quota exceeded') || err.code === 8)) {
      console.warn('[Job Deadline Scheduler] Firestore quota exceeded for today. Scheduler paused gracefully.');
    } else {
      console.error('[Job Deadline Scheduler Error]:', err.message);
    }
    return { success: false, error: err.message };
  }
}

/**
 * Initializes background interval trigger (disabled on serverless cold starts to save reads)
 */
function initJobAlertScheduler() {
  const isServerless = Boolean(
    process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.NOW_REGION
  );

  if (isServerless) {
    console.log('[Job Deadline Scheduler] Serverless runtime detected; skipping automatic cold-start scan to protect Firestore quota.');
    return;
  }

  console.log('[Job Deadline Scheduler] Initializing automated job deadline scheduler (6-hour interval)...');

  // Run once after 15 seconds delay (guarded by 6h shared Firestore state)
  setTimeout(() => {
    runJobDeadlineScheduler().catch(err => console.error('[Job Deadline Scheduler Startup Run Error]:', err));
  }, 15000);

  // Run every 6 hours
  setInterval(() => {
    runJobDeadlineScheduler().catch(err => console.error('[Job Deadline Scheduler Periodic Run Error]:', err));
  }, 6 * 60 * 60 * 1000);
}

module.exports = {
  runJobDeadlineScheduler,
  initJobAlertScheduler,
  getTodayIsoDate,
  parseToIsoDate
};
