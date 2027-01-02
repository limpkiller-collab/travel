// Google sign-in shared by the hub and the trip page.
// Who may read and write is decided by the Firebase rules, never here: this file only says who is asking.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCJbue9jFzeUTWImTm1zbFQ6V3TDZp1i-0',
  authDomain: 'travel-dashboard-sync.firebaseapp.com',
  databaseURL: 'https://travel-dashboard-sync-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'travel-dashboard-sync',
};

const SIGN_IN_ERRORS = {
  'auth/unauthorized-domain': '이 주소가 Firebase 승인 도메인에 아직 없습니다',
  'auth/operation-not-allowed': 'Firebase에서 구글 로그인이 아직 켜져 있지 않습니다',
  'auth/configuration-not-found': 'Firebase에서 구글 로그인이 아직 켜져 있지 않습니다',
  'auth/popup-blocked': '로그인 창이 차단됐습니다. 팝업을 허용한 뒤 다시 눌러 주세요',
  'auth/network-request-failed': '네트워크 연결을 확인한 뒤 다시 눌러 주세요',
};
const CANCELLED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];

// Returns null when the SDK did not load or cannot start
export function firebaseApp() {
  const fb = window.firebase;
  if (!fb) return null;
  try {
    return fb.apps.length ? fb.app() : fb.initializeApp(FIREBASE_CONFIG);
  } catch (e) {
    console.error('Firebase init failed:', e);
    return null;
  }
}

/**
 * onUser(user|null) runs once the saved login is known, then again after each login.
 * Logging out reloads the page so nothing already loaded stays on screen.
 */
export function createAuth({ button, onUser, onMessage }) {
  const app = firebaseApp();
  const auth = app && typeof app.auth === 'function' ? app.auth() : null;
  if (!auth) {
    onUser(null);
    return { signIn: () => onMessage('로그인 기능을 불러오지 못했습니다. 새로고침해 주세요') };
  }

  async function signIn() {
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await auth.signInWithPopup(provider);
    } catch (e) {
      if (CANCELLED.includes(e.code)) return;
      console.error('Sign-in failed:', e);
      onMessage(SIGN_IN_ERRORS[e.code] || `로그인하지 못했습니다 (${e.code || e.message})`);
    }
  }

  async function signOut() {
    if (!confirm('이 기기에서 로그아웃할까요?')) return;
    await auth.signOut();
    location.reload();
  }

  let leaving = false;
  auth.onAuthStateChanged((user) => {
    if (leaving) return;
    button.hidden = false;
    button.textContent = user ? '로그아웃' : '로그인';
    button.onclick = user
      ? () => {
          leaving = true;
          signOut().finally(() => { leaving = false; });
        }
      : signIn;
    onUser(user);
  });
  return { signIn };
}
