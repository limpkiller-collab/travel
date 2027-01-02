// Firebase Realtime Database v2 sync (100% compatible with dashboards/<tripId>)
import { firebaseApp } from '../auth.js?v=1';

const isDenied = (e) => /permission[_-]denied/i.test(`${e?.code} ${e?.message}`);

const CAT_MAP_TO_V2 = {
  항공: 'flight',
  숙박: 'hotel',
  교통: 'transport',
  '교통·주유': 'transport',
  식비: 'meal',
  '카페·간식': 'cafe',
  입장료: 'activity',
  마사지: 'activity',
  쇼핑: 'souvenir',
  장보기: 'etc',
  기타: 'etc',
};

const CAT_MAP_FROM_V2 = {
  flight: '항공',
  hotel: '숙박',
  transport: '교통',
  meal: '식비',
  cafe: '카페·간식',
  activity: '입장료',
  souvenir: '쇼핑',
  etc: '기타',
};

// RTDB may return sparse arrays as objects
const asArray = (v) => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);

// Stable id from content, so a delete never hits a different row when the list changes elsewhere
function contentIds(list, prefix) {
  const seen = {};
  return list.map((e) => {
    const s = JSON.stringify(e);
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    const key = (h >>> 0).toString(36);
    seen[key] = (seen[key] || 0) + 1;
    return `${prefix}_${key}_${seen[key]}`;
  });
}

// `src` keeps the original cloud entry so link/place/date and unknown fields survive a rewrite
export function convertV2ToLocal(expensesV2) {
  const list = asArray(expensesV2);
  const ids = contentIds(list, 'fb');
  return list.map((e, i) => ({
    _id: ids[i],
    day: e.prepaid || Number(e.day) === 0 ? 'pre' : String(e.day),
    cat: CAT_MAP_FROM_V2[e.category] || '기타',
    title: e.desc || e.place || '',
    amt: String(e.amount ?? e.amountKRW ?? 0),
    cur: e.currency || 'KRW',
    rate: Number(e.exchangeRate) || 1,
    rateDate: e.exchangeRateDate || '',
    src: e,
  }));
}

export function convertV1ToLocal(expenseV1) {
  const list = asArray(expenseV1);
  const ids = contentIds(list, 'fb1');
  return list.map((e, i) => ({
    _id: ids[i],
    day: e.day ? String(e.day) : 'pre',
    cat: CAT_MAP_FROM_V2[e.category] || e.category || '기타',
    title: e.desc || e.place || e.title || '',
    amt: String(e.amountKRW || e.amount || 0),
    cur: 'KRW',
    rate: 1,
    rateDate: e.date || '',
    src: e,
  }));
}

export function normalizeRemote(val) {
  const local = asArray(val.localExpense);
  return {
    localExpense: local.length
      ? local
      : val.expenses
        ? convertV2ToLocal(val.expenses)
        : convertV1ToLocal(val.expense),
    food: asArray(val.food),
    cafe: asArray(val.cafe),
    schedule: asArray(val.schedule),
    hotel: asArray(val.hotel),
    done: asArray(val.done),
    hidden: asArray(val.hidden),
  };
}

export function createFirebaseSync({ tripData, initialState, getRate, onState, onStatus, onSaved }) {
  let ref = null;
  let loaded = false;
  let locked = false; // the rules refused this visitor
  let saving = false;
  let syncTimer = null;
  let base = initialState; // last known cloud state
  let pending = []; // edits not yet confirmed by the cloud: { key, apply(list) => list }
  const fbPath = tripData.meta.firebasePath;
  const isV1 = tripData.meta.firebaseSchema === 1;

  const app = fbPath ? firebaseApp() : null;
  if (app) {
    try {
      ref = app.database().ref(fbPath);
    } catch (e) {
      console.error('Firebase init failed:', e);
    }
  }

  const withEdits = (state, edits) =>
    edits.reduce((s, op) => ({ ...s, [op.key]: op.apply(s[op.key]) }), state);

  function toCloudExpenses(localExpense) {
    const dayIso = Object.fromEntries((tripData.days || []).map((d) => [String(d.day), d.date]));
    const localCur = tripData.meta.currency?.code || 'KRW';
    return localExpense.map((e) => {
      const src = e.src || {};
      const cur = e.cur || localCur;
      const rate = cur === 'KRW' ? 1 : Number(e.rate) || getRate() || 1;
      const amount = Number(e.amt) || 0;
      const common = {
        ...src,
        category: src.category || CAT_MAP_TO_V2[e.cat] || 'etc',
        date: src.date || dayIso[String(e.day)] || '',
        day: e.day === 'pre' ? 0 : Number(e.day) || 0,
        desc: src.desc || e.title || '',
        place: src.place ?? e.title ?? '',
        link: src.link || '',
      };
      // v1 entries are totals in KRW; the hub reads amountKRW from <path>/expense
      if (isV1) return { ...common, amountKRW: src.amountKRW ?? Math.round(amount * rate) };
      return {
        ...common,
        amount,
        currency: cur,
        exchangeRate: rate,
        exchangeRateDate: e.rateDate || '',
        prepaid: e.day === 'pre',
      };
    });
  }

  // Merge edits into whatever the cloud holds right now, touching only the edited keys
  function mergeIntoCloud(cur, edits) {
    const state = withEdits(cur ? normalizeRemote(cur) : initialState, edits);
    const out = { ...(cur || {}), _ts: Date.now() };
    if (!out._version) out._version = tripData.meta.tripCode || tripData.id;
    new Set(edits.map((op) => op.key)).forEach((key) => {
      out[key] = state[key];
      if (key === 'localExpense') {
        out[isV1 ? 'expense' : 'expenses'] = toCloudExpenses(state.localExpense);
      }
    });
    return out;
  }

  // Edits made before the refusal stay in `pending` and are saved after a login
  function lock() {
    locked = true;
    loaded = false;
    onStatus('locked', '로그인 필요');
  }

  // Also called again after a login: a refused listener does not come back by itself
  function start() {
    if (!ref) {
      onStatus('offline', '로컬 모드');
      return;
    }
    ref.off('value');
    locked = false;
    onStatus('syncing', '동기화 중…');
    ref.on(
      'value',
      (snap) => {
        const val = snap.val();
        loaded = true;
        base = val ? normalizeRemote(val) : initialState;
        onState(withEdits(base, pending));
        if (pending.length) scheduleSave();
        else onStatus('ok', '클라우드 최신');
      },
      (err) => {
        console.error('Firebase read error:', err);
        if (isDenied(err)) lock();
        else onStatus('error', '연결 오류');
      }
    );
  }

  function scheduleSave(delay = 1200) {
    // Never write before the first cloud read: edits wait in `pending`
    if (!ref || !loaded || saving) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(save, delay);
  }

  async function save() {
    clearTimeout(syncTimer);
    if (!ref || !loaded || saving || !pending.length) return;
    const edits = pending;
    saving = true;
    onStatus('syncing', '저장 중…');
    try {
      const res = await ref.transaction((cur) => mergeIntoCloud(cur, edits));
      if (!res.committed) throw new Error('transaction not committed');
      pending = pending.filter((op) => !edits.includes(op));
      saving = false;
      if (pending.length) scheduleSave();
      else {
        onStatus('ok', '클라우드 최신');
        if (onSaved) onSaved();
      }
    } catch (err) {
      saving = false;
      console.error('Firebase push error:', err);
      if (isDenied(err)) lock();
      else onStatus('error', '저장 오류');
    }
  }

  function edit(key, apply) {
    pending = [...pending, { key, apply }];
    onState(withEdits(base, pending));
    if (!ref) return;
    onStatus('syncing', loaded ? '저장 대기…' : '연결 후 저장');
    scheduleSave();
  }

  // Leaving the page or switching apps: do not wait for the debounce
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });

  return { start, edit, canSave: () => Boolean(ref), isLoaded: () => loaded, isLocked: () => locked };
}
