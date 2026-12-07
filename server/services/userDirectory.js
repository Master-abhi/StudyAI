const { authAdmin, db } = require('../firebase-admin');
const { safeFirestoreQuery, invalidateCache } = require('./firestoreCache');

/**
 * Paginate through all Firebase Authentication users (supports >1000 accounts).
 */
async function listAllAuthUsers() {
  const users = [];
  let pageToken;
  do {
    const result = await authAdmin.listUsers(1000, pageToken);
    users.push(...result.users);
    pageToken = result.pageToken;
  } while (pageToken);
  return users;
}

/**
 * Cached list of all Firebase Auth UIDs (JSON-safe array for disk/memory cache).
 */
async function getCachedAuthUidList(ttlMs = 15 * 60 * 1000) {
  return safeFirestoreQuery(
    'global_auth_uid_list_v1',
    async () => {
      const users = await listAllAuthUsers();
      return users.map((u) => u.uid);
    },
    [],
    ttlMs
  );
}

/**
 * Identify Firestore `users` documents whose UID no longer exists in Firebase Auth.
 */
async function findOrphanedFirestoreUserDocs() {
  const [authUsers, snapshot] = await Promise.all([
    listAllAuthUsers(),
    db.collection('users').get()
  ]);
  const authUidSet = new Set(authUsers.map((u) => u.uid));
  const orphans = [];
  snapshot.forEach((doc) => {
    if (!authUidSet.has(doc.id)) {
      const data = doc.data() || {};
      orphans.push({
        uid: doc.id,
        displayName: data.displayName || data.email?.split('@')[0] || 'Unknown',
        email: data.email || '',
        mobile: data.mobile || '',
        points: Number(data.points) || 0
      });
    }
  });
  return { authUsers, snapshot, authUidSet, orphans };
}

/**
 * Clear overview, auth directory, leaderboard, and ranking caches after user changes.
 */
function invalidateUserStatsAndRankingCaches(uid) {
  invalidateCache('admin_dashboard_stats');
  invalidateCache('global_auth_uid_list_v1');
  invalidateCache('global_users_count_v1');
  invalidateCache('global_top_leaderboard_v1');
  invalidateCache('ranking_user_');
  if (uid) {
    invalidateCache(`user_data_${uid}`);
    invalidateCache(`dashboard_metrics_${uid}`);
  }
}

module.exports = {
  listAllAuthUsers,
  getCachedAuthUidList,
  findOrphanedFirestoreUserDocs,
  invalidateUserStatsAndRankingCaches
};
