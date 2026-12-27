const { admin, db } = require('../firebase-admin');
const {
  safeFirestoreQuery,
  isQuotaCooldownActive,
  markQuotaExceeded
} = require('./firestoreCache');

const LIVE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes active window for live visitors
const HEARTBEAT_WRITE_INTERVAL_MS = 10 * 60 * 1000; // Coalesce Firestore heartbeat writes per visitor (saves ~3x writes)
const VALID_PLATFORMS = new Set(['android_apk', 'mobile_web', 'desktop_web']);
const recentVisitorSyncMap = new Map();

function pruneVisitorSyncMap(now) {
  if (recentVisitorSyncMap.size < 2000) return;
  for (const [key, entry] of recentVisitorSyncMap.entries()) {
    if (!entry || now - entry.lastSyncedAt > LIVE_WINDOW_MS) {
      recentVisitorSyncMap.delete(key);
    }
  }
}

function getIstDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function getDateKeyDaysAgo(daysAgo) {
  const istNowStr = getIstDateKey(new Date());
  const [y, m, d] = istNowStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  utcDate.setUTCDate(utcDate.getUTCDate() - daysAgo);
  return utcDate.toISOString().slice(0, 10);
}

function enumerateDateKeys(startDateKey, endDateKey) {
  const keys = [];
  const [sy, sm, sd] = startDateKey.split('-').map(Number);
  const [ey, em, ed] = endDateKey.split('-').map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return keys;
  }

  // Cap at 180 days to prevent unbounded queries
  const maxDays = 180;
  const cursor = new Date(end);
  while (cursor >= start && keys.length < maxDays) {
    keys.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return keys;
}

function sanitizeId(value, maxLen = 80) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
}

function sanitizeShortText(value, fallback = '', maxLen = 120) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/[\r\n\t]+/g, ' ').slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizePlatform(value) {
  if (typeof value === 'string' && VALID_PLATFORMS.has(value)) {
    return value;
  }
  return 'desktop_web';
}

async function trackVisitorEvent(payload = {}) {
  const visitorId = sanitizeId(payload.visitorId, 80);
  if (!visitorId || visitorId.length < 6) {
    return { tracked: false, reason: 'invalid_visitor_id' };
  }

  const sessionId = sanitizeId(payload.sessionId, 80);
  const event = payload.event === 'heartbeat' || payload.event === 'leave' ? payload.event : 'visit';
  const lastPath = sanitizeShortText(payload.path, 'home', 100);
  const platform = sanitizePlatform(payload.platform);
  const userId = sanitizeId(payload.userId, 128);
  const userName = sanitizeShortText(payload.userName, '', 80);

  const now = Date.now();
  const todayKey = getIstDateKey(new Date(now));

  if (isQuotaCooldownActive()) {
    return { tracked: false, reason: 'quota_shield' };
  }

  if (event === 'heartbeat') {
    const prev = recentVisitorSyncMap.get(visitorId);
    const sameDay = prev && prev.todayKey === todayKey;
    const sameSession = prev && (!sessionId || prev.sessionId === sessionId);
    const hasNewUser = Boolean(userId && (!prev || prev.userId !== userId));
    if (prev && sameDay && sameSession && !hasNewUser && (now - prev.lastSyncedAt < HEARTBEAT_WRITE_INTERVAL_MS)) {
      return { tracked: true, event, date: todayKey, throttled: true };
    }
  }

  const sessionRef = db.collection('visitor_sessions').doc(visitorId);
  const dailyRef = db.collection('visitor_daily_stats').doc(todayKey);
  const summaryRef = db.collection('site_stats').doc('visitors');

  try {
    if (event === 'leave') {
      recentVisitorSyncMap.delete(visitorId);
      await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(sessionRef);
        if (!snap.exists) return;
        const existing = snap.data() || {};
        if (sessionId && existing.lastSessionId && existing.lastSessionId !== sessionId) {
          return;
        }
        transaction.set(
          sessionRef,
          {
            lastActiveAt: now - LIVE_WINDOW_MS - 5000
          },
          { merge: true }
        );
      });
      return { tracked: true, event: 'leave' };
    }

    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(sessionRef);
      const existing = snap.exists ? snap.data() || {} : null;

      const isNewVisitor = !existing;
      const isNewDayForVisitor = !existing || existing.lastVisitDate !== todayKey;
      const isNewSession =
        event === 'visit' &&
        (!existing || (Boolean(sessionId) && existing.lastSessionId !== sessionId));

      const sessionUpdate = {
        visitorId,
        lastVisitDate: todayKey,
        lastActiveAt: now,
        lastPath,
        platform
      };

      if (sessionId) {
        sessionUpdate.lastSessionId = sessionId;
      }
      if (isNewVisitor) {
        sessionUpdate.firstSeenAt = now;
      }
      if (userId) {
        sessionUpdate.userId = userId;
      }
      if (userName) {
        sessionUpdate.userName = userName;
      }
      if (isNewSession) {
        sessionUpdate.totalSessions = admin.firestore.FieldValue.increment(1);
      }

      transaction.set(sessionRef, sessionUpdate, { merge: true });

      if (isNewDayForVisitor || isNewSession) {
        const dailyUpdate = {
          date: todayKey,
          updatedAt: now
        };
        if (isNewSession || isNewDayForVisitor) {
          // Count a visit if it's a new session or the visitor crossed into a new IST day
          if (isNewSession || (isNewDayForVisitor && event === 'heartbeat')) {
            dailyUpdate.visits = admin.firestore.FieldValue.increment(1);
          }
        }
        if (isNewDayForVisitor) {
          dailyUpdate.uniqueVisitors = admin.firestore.FieldValue.increment(1);
        }
        transaction.set(dailyRef, dailyUpdate, { merge: true });
      }

      if (isNewVisitor || isNewSession) {
        const summaryUpdate = {
          updatedAt: now
        };
        if (isNewSession) {
          summaryUpdate.totalVisits = admin.firestore.FieldValue.increment(1);
        }
        if (isNewVisitor) {
          summaryUpdate.uniqueVisitors = admin.firestore.FieldValue.increment(1);
        }
        transaction.set(summaryRef, summaryUpdate, { merge: true });
      }
    });

    pruneVisitorSyncMap(now);
    recentVisitorSyncMap.set(visitorId, {
      lastSyncedAt: now,
      todayKey,
      sessionId,
      userId
    });

    return { tracked: true, event, date: todayKey };
  } catch (err) {
    if (markQuotaExceeded(err)) {
      console.warn('[Visitor Service Quota Shield] Firestore quota exceeded; pausing visitor writes for 60s.');
      return { tracked: false, reason: 'quota_exceeded' };
    }
    throw err;
  }
}

async function getLiveVisitorsSnapshot() {
  const now = Date.now();
  const cutoff = now - LIVE_WINDOW_MS;

  const snap = await db
    .collection('visitor_sessions')
    .where('lastActiveAt', '>=', cutoff)
    .orderBy('lastActiveAt', 'desc')
    .limit(200)
    .get();

  const liveBreakdown = {
    desktop_web: 0,
    mobile_web: 0,
    android_apk: 0
  };

  const liveSessions = snap.docs.map((doc) => {
    const d = doc.data() || {};
    const plat = sanitizePlatform(d.platform);
    liveBreakdown[plat] = (liveBreakdown[plat] || 0) + 1;

    return {
      visitorId: d.visitorId || doc.id,
      userId: d.userId || null,
      userName: d.userName || null,
      platform: plat,
      lastPath: d.lastPath || 'home',
      lastActiveAt: typeof d.lastActiveAt === 'number' ? d.lastActiveAt : now
    };
  });

  return {
    liveVisitors: liveSessions.length,
    liveWindowSeconds: Math.round(LIVE_WINDOW_MS / 1000),
    liveBreakdown,
    liveSessions
  };
}

async function getVisitorStats({ days = 30, startDate, endDate } = {}) {
  const now = Date.now();
  const todayKey = getIstDateKey(new Date(now));

  const validDateRe = /^\d{4}-\d{2}-\d{2}$/;
  const parsedDays = Math.min(Math.max(parseInt(days, 10) || 30, 1), 180);

  const resolvedEnd = validDateRe.test(String(endDate || '')) ? String(endDate) : todayKey;
  const resolvedStart = validDateRe.test(String(startDate || ''))
    ? String(startDate)
    : getDateKeyDaysAgo(parsedDays - 1);

  const cacheKey = `visitor_stats_${resolvedStart}_${resolvedEnd}`;
  const fallback = {
    liveVisitors: 0,
    liveWindowSeconds: Math.round(LIVE_WINDOW_MS / 1000),
    liveBreakdown: { desktop_web: 0, mobile_web: 0, android_apk: 0 },
    liveSessions: [],
    today: { date: todayKey, uniqueVisitors: 0, visits: 0 },
    totals: { uniqueVisitors: 0, totalVisits: 0 },
    rangeTotals: { days: 0, uniqueVisitors: 0, visits: 0 },
    daily: [],
    serverTime: now
  };

  return safeFirestoreQuery(
    cacheKey,
    async () => {
      const [summarySnap, todaySnap, dailyQuerySnap, liveInfo] = await Promise.all([
        db.collection('site_stats').doc('visitors').get(),
        db.collection('visitor_daily_stats').doc(todayKey).get(),
        db
          .collection('visitor_daily_stats')
          .where('date', '>=', resolvedStart)
          .where('date', '<=', resolvedEnd)
          .orderBy('date', 'desc')
          .get(),
        getLiveVisitorsSnapshot()
      ]);

      const summaryData = summarySnap.exists ? summarySnap.data() || {} : {};
      const todayData = todaySnap.exists ? todaySnap.data() || {} : {};

      const dailyMap = new Map();
      dailyQuerySnap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const dateKey = d.date || doc.id;
        dailyMap.set(dateKey, {
          date: dateKey,
          uniqueVisitors: Number(d.uniqueVisitors) || 0,
          visits: Number(d.visits) || 0
        });
      });

      const orderedKeys = enumerateDateKeys(resolvedStart, resolvedEnd);
      const daily = orderedKeys.map((dateKey) => {
        return (
          dailyMap.get(dateKey) || {
            date: dateKey,
            uniqueVisitors: 0,
            visits: 0
          }
        );
      });

      const rangeTotals = daily.reduce(
        (acc, row) => {
          acc.uniqueVisitors += row.uniqueVisitors;
          acc.visits += row.visits;
          return acc;
        },
        { days: daily.length, uniqueVisitors: 0, visits: 0 }
      );

      return {
        ...liveInfo,
        today: {
          date: todayKey,
          uniqueVisitors: Number(todayData.uniqueVisitors) || 0,
          visits: Number(todayData.visits) || 0
        },
        totals: {
          uniqueVisitors: Number(summaryData.uniqueVisitors) || 0,
          totalVisits: Number(summaryData.totalVisits) || 0
        },
        rangeTotals,
        daily,
        serverTime: Date.now()
      };
    },
    fallback,
    60 * 1000
  );
}

async function getOverviewVisitorSummary() {
  const todayKey = getIstDateKey(new Date());
  return safeFirestoreQuery(
    `visitor_overview_${todayKey}`,
    async () => {
      const cutoff = Date.now() - LIVE_WINDOW_MS;

      const [liveSnap, todaySnap, summarySnap] = await Promise.all([
        db
          .collection('visitor_sessions')
          .where('lastActiveAt', '>=', cutoff)
          .select('visitorId')
          .get(),
        db.collection('visitor_daily_stats').doc(todayKey).get(),
        db.collection('site_stats').doc('visitors').get()
      ]);

      const todayData = todaySnap.exists ? todaySnap.data() || {} : {};
      const summaryData = summarySnap.exists ? summarySnap.data() || {} : {};

      return {
        liveVisitors: liveSnap.size,
        todayVisitors: Number(todayData.uniqueVisitors) || 0,
        todayVisits: Number(todayData.visits) || 0,
        totalVisitors: Number(summaryData.uniqueVisitors) || 0,
        totalVisits: Number(summaryData.totalVisits) || 0
      };
    },
    { liveVisitors: 0, todayVisitors: 0, todayVisits: 0, totalVisitors: 0, totalVisits: 0 },
    60 * 1000
  );
}

module.exports = {
  LIVE_WINDOW_MS,
  getIstDateKey,
  trackVisitorEvent,
  getVisitorStats,
  getOverviewVisitorSummary
};
