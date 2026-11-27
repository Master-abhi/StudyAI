// Direct CDN URL for official CG Guru Android APK
export const APP_DOWNLOAD_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_APK_URL) 
  ? import.meta.env.VITE_APK_URL 
  : 'https://raw.githubusercontent.com/Master-abhi/StudyAI/main/cgguru.apk';

// Alias for backwards compatibility across existing components
export const SUPABASE_APK_URL = APP_DOWNLOAD_URL;

// Base app version definitions
export const CURRENT_APP_VERSION = '1.5';
export const CURRENT_APP_BUILD = '2';

/**
 * Extract dotted semantic version numbers (e.g. "v1.5", "CG Guru v1.5 (Build 2)" -> [1, 5]).
 * Avoids concatenating unrelated digits across parentheses or build labels.
 */
const parseSemverParts = (v?: string): number[] => {
  if (!v) return [];
  const match = String(v).trim().match(/(\d+(?:\.\d+)*)/);
  if (!match) return [];
  return match[1].split('.').map(part => parseInt(part, 10) || 0);
};

/**
 * Compare two version strings (e.g., '1.1.0' vs '1.0.0' or 'v2.0' vs '1.9' or '2' vs '1')
 * Returns true strictly if candidateVersion is newer than baseVersion.
 * Returns false if candidateVersion is equal to or older than baseVersion.
 */
export const isNewerVersion = (candidateVersion?: string, baseVersion?: string): boolean => {
  if (!candidateVersion || !baseVersion) return false;

  const cParts = parseSemverParts(candidateVersion);
  const bParts = parseSemverParts(baseVersion);
  if (cParts.length === 0 || bParts.length === 0) return false;

  const len = Math.max(cParts.length, bParts.length);

  for (let i = 0; i < len; i++) {
    const c = cParts[i] ?? 0;
    const b = bParts[i] ?? 0;
    if (c > b) return true;
    if (c < b) return false;
  }
  return false;
};

/**
 * Check if app update is required.
 * Returns true ONLY if remoteVersion is provided and strictly newer than installedVersion.
 */
export const isUpdateNeeded = (remoteVersion?: string, installedVersion?: string): boolean => {
  if (!remoteVersion || !remoteVersion.trim()) return false;
  if (!installedVersion || !installedVersion.trim()) return false;
  return isNewerVersion(remoteVersion, installedVersion);
};

/**
 * Returns dynamic versioned APK filename (e.g. CG_Guru_v1.5.apk)
 */
export const getApkFilename = (version?: string): string => {
  const cleanVer = (version || CURRENT_APP_VERSION).replace(/^v/i, '').trim();
  return `CG_Guru_v${cleanVer || '1.5'}.apk`;
};
