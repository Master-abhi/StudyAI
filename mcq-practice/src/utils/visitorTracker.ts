import { getApiUrl, isCapacitorNative } from './api';

const VISITOR_ID_KEY = 'cg_visitor_id';
const SESSION_ID_KEY = 'cg_visit_session_id';

function generateRandomId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function getOrCreateVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_ID_KEY);
    if (!id || id.length < 6) {
      id = generateRandomId('vis');
      localStorage.setItem(VISITOR_ID_KEY, id);
    }
    return id;
  } catch {
    return generateRandomId('vis');
  }
}

export function getOrCreateSessionId(): string {
  try {
    let sid = sessionStorage.getItem(SESSION_ID_KEY);
    if (!sid || sid.length < 6) {
      sid = generateRandomId('ses');
      sessionStorage.setItem(SESSION_ID_KEY, sid);
    }
    return sid;
  } catch {
    return generateRandomId('ses');
  }
}

export function detectVisitorPlatform(): 'android_apk' | 'mobile_web' | 'desktop_web' {
  if (isCapacitorNative()) {
    return 'android_apk';
  }
  if (typeof window !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || window.innerWidth < 768) {
      return 'mobile_web';
    }
  }
  return 'desktop_web';
}

export async function sendVisitorTrack(options: {
  event: 'visit' | 'heartbeat';
  path: string;
  currentUser?: any;
}): Promise<void> {
  try {
    const visitorId = getOrCreateVisitorId();
    const sessionId = getOrCreateSessionId();
    const platform = detectVisitorPlatform();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };

    if (options.currentUser && typeof options.currentUser.getIdToken === 'function') {
      try {
        const token = await options.currentUser.getIdToken();
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }
      } catch {
        // Proceed without auth header
      }
    }

    await fetch(getApiUrl('/api/visitors/track'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        visitorId,
        sessionId,
        event: options.event,
        path: options.path || 'home',
        platform,
        userName: options.currentUser?.displayName || ''
      }),
      keepalive: true
    });
  } catch {
    // Never interrupt app UX on analytics failure
  }
}

export function sendVisitorLeave(path: string): void {
  try {
    const visitorId = getOrCreateVisitorId();
    const sessionId = getOrCreateSessionId();
    const platform = detectVisitorPlatform();
    const url = getApiUrl('/api/visitors/leave');
    const payload = JSON.stringify({
      visitorId,
      sessionId,
      path: path || 'home',
      platform
    });

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'text/plain' });
      navigator.sendBeacon(url, blob);
    } else {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true
      }).catch(() => {});
    }
  } catch {
    // Ignore errors during page unload
  }
}
