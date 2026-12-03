const express = require('express');
const router = express.Router();
const { authAdmin } = require('../firebase-admin');
const { trackVisitorEvent } = require('../services/visitorService');

// Support navigator.sendBeacon which may send text/plain JSON payloads
router.use(express.text({ type: 'text/plain', limit: '32kb' }));

function parseBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch (_) {
      return {};
    }
  }
  return {};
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

router.post('/track', async (req, res) => {
  try {
    const body = parseBody(req);
    const decodedUser = await resolveOptionalUser(req);

    const result = await trackVisitorEvent({
      visitorId: body.visitorId,
      sessionId: body.sessionId,
      event: body.event === 'heartbeat' ? 'heartbeat' : 'visit',
      path: body.path,
      platform: body.platform,
      userId: decodedUser?.uid || '',
      userName: decodedUser?.name || body.userName || decodedUser?.email?.split('@')[0] || ''
    });

    res.json(result);
  } catch (err) {
    console.error('[Visitor Track Error]:', err.message);
    res.status(200).json({ tracked: false });
  }
});

router.post('/leave', async (req, res) => {
  try {
    const body = parseBody(req);
    await trackVisitorEvent({
      visitorId: body.visitorId,
      sessionId: body.sessionId,
      event: 'leave',
      path: body.path,
      platform: body.platform
    });
    res.json({ tracked: true, event: 'leave' });
  } catch (err) {
    console.error('[Visitor Leave Error]:', err.message);
    res.status(200).json({ tracked: false });
  }
});

module.exports = router;
