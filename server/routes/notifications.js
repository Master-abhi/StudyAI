const express = require('express');
const router = express.Router();
const { db, admin } = require('../firebase-admin');
const { verifyFirebaseToken, verifyStaffOrAdmin } = require('../middleware/verifyFirebaseToken');

const fs = require('fs');
const path = require('path');
const { runJobDeadlineScheduler, parseToIsoDate, getTodayIsoDate } = require('../services/jobAlertScheduler');
const { resolveCacheDir } = require('../utils/planUtils');

// Helper to broadcast FCM Push Notifications to registered mobile devices
async function sendFcmPushToAll(title, body, actionUrl = '', notifId = '') {
  try {
    if (!admin || !admin.messaging) return;
    const tokensSnap = await db.collection('fcm_tokens').limit(500).get();
    if (tokensSnap.empty) return;

    const tokenRecords = [];
    tokensSnap.forEach(doc => {
      const data = doc.data();
      if (data && data.token) {
        tokenRecords.push({ id: doc.id, token: data.token });
      }
    });

    if (tokenRecords.length === 0) return;

    const message = {
      notification: {
        title: title || '🔔 CG Guru Alert',
        body: body || 'New update available on CG Guru!'
      },
      data: {
        actionUrl: actionUrl || '/tests',
        notifId: notifId || `notif_${Date.now()}`
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'cgguru_alerts',
          sound: 'default'
        }
      },
      tokens: tokenRecords.map(t => t.token)
    };

    const response = await admin.messaging().sendEachForMulticast(message);
    console.log(`[FCM Multicast] Sent push: ${response.successCount} success, ${response.failureCount} failed.`);

    // Clean up expired or invalid tokens
    if (response.failureCount > 0) {
      const staleTokenIds = [];
      response.responses.forEach((resp, idx) => {
        if (!resp.success && resp.error) {
          const errCode = resp.error.code;
          if (
            errCode === 'messaging/invalid-registration-token' ||
            errCode === 'messaging/registration-token-not-registered'
          ) {
            staleTokenIds.push(tokenRecords[idx].id);
          }
        }
      });
      if (staleTokenIds.length > 0) {
        const batch = db.batch();
        staleTokenIds.forEach(id => batch.delete(db.collection('fcm_tokens').doc(id)));
        await batch.commit();
        console.log(`[FCM Cleanup] Removed ${staleTokenIds.length} invalid tokens.`);
      }
    }
  } catch (fcmErr) {
    console.warn('[FCM Send Error]:', fcmErr.message);
  }
}

const { safeSharedCatalogQuery, invalidateSharedCatalog, loadCache } = require('../services/firestoreCache');
const NOTIFS_FEED_DOC = 'notifications_feed_v1';
const NOTIFS_FEED_KEY = 'notifications_feed_all';

// GET /api/notifications - Fetch public broadcast notifications (1-read shared catalog + CDN cached)
router.get('/', async (req, res) => {
  try {
    const todayStr = getTodayIsoDate();
    const rawList = await safeSharedCatalogQuery(
      NOTIFS_FEED_DOC,
      NOTIFS_FEED_KEY,
      async () => {
        const snap = await db.collection('notifications')
          .orderBy('createdAt', 'desc')
          .limit(50)
          .get();

        return snap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
      },
      [],
      {
        localTtlMs: 5 * 60 * 1000,
        sharedTtlMs: 6 * 60 * 60 * 1000
      }
    );

    const notifications = (Array.isArray(rawList) ? rawList : []).filter(notif => {
      // Filter out expired job deadline notifications (date < today)
      const lastDate = parseToIsoDate(notif.lastDate || notif.deadline || notif.expiryDate || notif.expiresAt);
      if (lastDate && lastDate < todayStr) {
        return false;
      }
      return true;
    });

    res.set('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=300');
    res.json({ success: true, notifications });
  } catch (err) {
    console.error('[Notifications GET Error]:', err.message);
    const fallback = loadCache(NOTIFS_FEED_KEY, []);
    res.json({ success: true, notifications: Array.isArray(fallback) ? fallback : [] });
  }
});

// POST /api/notifications/job-alerts/scan - Manually trigger job deadline scan & cleanup (Admin/Staff)
router.post('/job-alerts/scan', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const result = await runJobDeadlineScheduler();
    res.json(result);
  } catch (err) {
    console.error('[Job Deadline Scan Error]:', err.message);
    res.status(500).json({ error: 'Failed to scan job deadlines' });
  }
});

// POST /api/notifications/admin - Create a new notification broadcast (Admin/Staff)
router.post('/admin', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const { title, message, type, actionUrl, actionText, pinned, targetExam, lastDate } = req.body;
    if (!title || !message) {
      return res.status(400).json({ error: 'Title and message are required.' });
    }

    const notifId = (req.body.id && typeof req.body.id === 'string') ? req.body.id.trim() : `notif_${Date.now()}`;
    const newNotif = {
      id: notifId,
      title: title.trim(),
      message: message.trim(),
      type: type || 'announcement', // notice | offer | announcement | update | job_deadline
      actionUrl: actionUrl || '',
      actionText: actionText || '',
      pinned: !!pinned,
      targetExam: targetExam || 'all',
      lastDate: lastDate || null,
      createdAt: new Date().toISOString(),
      createdBy: req.user.email || req.user.uid || 'Admin'
    };

    await db.collection('notifications').doc(notifId).set(newNotif);

    // Invalidate shared 1-doc notifications feed so all serverless instances see it immediately
    invalidateSharedCatalog(NOTIFS_FEED_DOC, NOTIFS_FEED_KEY);

    // Broadcast FCM Push Notification directly to user devices in background
    sendFcmPushToAll(newNotif.title, newNotif.message, newNotif.actionUrl, notifId).catch(() => {});

    res.json({ success: true, notification: newNotif, message: 'Notification broadcast published successfully!' });
  } catch (err) {
    console.error('[Admin Notification POST Error]:', err.message);
    res.status(500).json({ error: err.message || 'Failed to publish notification' });
  }
});

// POST /api/notifications/fcm-token - Register device FCM token for authenticated user
router.post('/fcm-token', verifyFirebaseToken, async (req, res) => {
  try {
    const { token, platform } = req.body;
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'FCM token is required' });
    }

    const docId = Buffer.from(token).toString('base64').replace(/[/+=]/g, '_').substring(0, 80);
    await db.collection('fcm_tokens').doc(docId).set({
      token: token.trim(),
      platform: platform || 'android',
      userId: req.user.uid,
      updatedAt: new Date().toISOString()
    }, { merge: true });

    res.json({ success: true, message: 'FCM token registered successfully' });
  } catch (err) {
    console.warn('[FCM Token Register Error]:', err.message);
    res.json({ success: false, error: err.message });
  }
});

// DELETE /api/notifications/admin/:id - Delete notification broadcast (Admin/Staff)
router.delete('/admin/:id', verifyStaffOrAdmin('news'), async (req, res) => {
  try {
    const notifId = req.params.id;
    if (!notifId) return res.status(400).json({ error: 'Notification ID required' });

    await db.collection('notifications').doc(notifId).delete();

    // Invalidate shared 1-doc notifications feed
    invalidateSharedCatalog(NOTIFS_FEED_DOC, NOTIFS_FEED_KEY);

    res.json({ success: true, message: 'Notification deleted successfully.' });
  } catch (err) {
    console.error('[Admin Notification DELETE Error]:', err.message);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

module.exports = router;
