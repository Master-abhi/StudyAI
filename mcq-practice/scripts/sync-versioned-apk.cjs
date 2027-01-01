const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '../../');
const mcqDir = path.resolve(__dirname, '../');
const gradlePath = path.resolve(mcqDir, 'android/app/build.gradle');

let versionName = '1.0';
let versionCode = '1';

try {
  const gradleContent = fs.readFileSync(gradlePath, 'utf8');
  const verNameMatch = gradleContent.match(/versionName\s+["']([^"']+)["']/);
  const verCodeMatch = gradleContent.match(/versionCode\s+(\d+)/);
  if (verNameMatch) versionName = verNameMatch[1];
  if (verCodeMatch) versionCode = verCodeMatch[1];
} catch (e) {
  console.warn('[Sync APK] Could not read version from build.gradle, using fallback:', versionName);
}

const cleanVer = versionName.replace(/^v/i, '').trim();

// Locate generated APK
const debugApk = path.resolve(mcqDir, 'android/app/build/outputs/apk/debug/app-debug.apk');
const releaseApk = path.resolve(mcqDir, 'android/app/build/outputs/apk/release/app-release-unsigned.apk');

const sourceApk = fs.existsSync(debugApk) ? debugApk : (fs.existsSync(releaseApk) ? releaseApk : null);

if (!sourceApk) {
  console.error('[Sync APK] No built APK found in android/app/build/outputs/apk!');
  process.exit(1);
}

const apkTargets = [
  // Output a single canonical APK to project root (matches APP_DOWNLOAD_URL in constants.ts)
  path.resolve(rootDir, 'cgguru.apk')
];

console.log(`[Sync APK] Syncing v${cleanVer} (Code: ${versionCode}) from: ${sourceApk}`);

apkTargets.forEach(dest => {
  try {
    const parent = path.dirname(dest);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
    fs.copyFileSync(sourceApk, dest);
  } catch (err) {
    console.warn(`[Sync APK] Failed copying to ${dest}:`, err.message);
  }
});

const sizeMb = (fs.statSync(sourceApk).size / (1024 * 1024)).toFixed(2);
console.log(`[Sync APK] Successfully synced APK:`);
console.log(`  - cgguru.apk (${sizeMb} MB) ✅`);

function loadEnvFile(envPath) {
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in vars)) vars[key] = val;
  }
  return vars;
}

async function uploadApkToSupabase(envVars) {
  const supabaseUrl = String(envVars.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(envVars.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const customApkBucket = String(envVars.SUPABASE_APK_BUCKET || '').trim();
  const bucket = customApkBucket || String(envVars.SUPABASE_BUCKET || 'PDF notes').trim();
  const objectPath = String(envVars.SUPABASE_APK_PATH || (customApkBucket ? 'cgguru.apk' : 'apk/cgguru.apk')).trim().replace(/^\/+/, '');

  if (!supabaseUrl || !serviceKey) {
    console.warn('[Sync APK] Skipping Supabase upload: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not found in server/.env');
    return null;
  }

  const encodedBucket = encodeURIComponent(bucket);
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const uploadEndpoint = `${supabaseUrl}/storage/v1/object/${encodedBucket}/${encodedPath}`;

  console.log(`[Sync APK] Uploading v${cleanVer} (${sizeMb} MB) to Supabase: ${bucket}/${objectPath} ...`);

  try {
    const fileBuffer = fs.readFileSync(sourceApk);
    const res = await fetch(uploadEndpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${serviceKey}`,
        'apikey': serviceKey,
        'Content-Type': 'application/vnd.android.package-archive',
        'x-upsert': 'true',
        'cache-control': 'no-cache'
      },
      body: fileBuffer
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[Sync APK] Supabase upload failed (HTTP ${res.status}): ${errText}`);
      process.exitCode = 1;
      return null;
    }

    const publicUrl = `${supabaseUrl}/storage/v1/object/public/${encodedBucket}/${encodedPath}`;
    console.log(`[Sync APK] Supabase upload complete ✅`);
    console.log(`  - Public URL: ${publicUrl}`);
    return publicUrl;
  } catch (err) {
    console.error(`[Sync APK] Supabase upload error:`, err && err.cause ? err.cause.message || err.message : err.message);
    process.exitCode = 1;
    return null;
  }
}

async function updateFirestoreBrandingConfig(envVars, uploadedApkUrl) {
  const downloadUrl =
    uploadedApkUrl ||
    String(envVars.VITE_APK_URL || '').trim() ||
    'https://raw.githubusercontent.com/Master-abhi/StudyAI/main/cgguru.apk';

  const firebaseAdminPath = path.resolve(rootDir, 'server/firebase-admin.js');
  if (!fs.existsSync(firebaseAdminPath)) {
    console.warn('[Sync APK] Skipping Firestore update: server/firebase-admin.js not found.');
    return;
  }

  console.log(`[Sync APK] Updating Firestore config/branding (v${cleanVer}) ...`);
  try {
    const { db } = require(firebaseAdminPath);
    const payload = {
      appUpdateAvailable: true,
      appUpdateVersion: cleanVer,
      appUpdateUrl: downloadUrl,
      updatedAt: new Date().toISOString(),
      updatedBy: 'apk-sync-script'
    };
    await db.collection('config').doc('branding').set(payload, { merge: true });
    console.log(`[Sync APK] Firestore branding config updated ✅`);
    console.log(`  - appUpdateAvailable: true`);
    console.log(`  - appUpdateVersion:   ${cleanVer}`);
    console.log(`  - appUpdateUrl:       ${downloadUrl}`);
  } catch (err) {
    console.error(`[Sync APK] Firestore branding update failed:`, err.message);
    process.exitCode = 1;
  }
}

(async () => {
  const envVars = {
    ...loadEnvFile(path.resolve(rootDir, 'server/.env')),
    ...loadEnvFile(path.resolve(mcqDir, '.env')),
    ...process.env
  };

  const uploadedUrl = await uploadApkToSupabase(envVars);
  await updateFirestoreBrandingConfig(envVars, uploadedUrl);
  // Exit cleanly so Firebase Admin open handles don't hang the CLI
  process.exit(process.exitCode || 0);
})();
