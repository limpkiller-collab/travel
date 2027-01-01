// Firebase Realtime Database v2 sync (100% compatible with dashboards/<tripId>)

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCJbue9jFzeUTWImTm1zbFQ6V3TDZp1i-0',
  authDomain: 'travel-dashboard-sync.firebaseapp.com',
  databaseURL: 'https://travel-dashboard-sync-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'travel-dashboard-sync',
};

const CAT_MAP_TO_V2 = {
  항공: 'flight',
  숙박: 'hotel',
  교통: 'transport',
  식비: 'meal',
  '카페·간식': 'cafe',
  입장료: 'activity',
  마사지: 'activity',
  쇼핑: 'souvenir',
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

export function createFirebaseSync({ tripData, onRemoteState, onStatus }) {
  let db = null;
  let syncTimer = null;
  let lastTs = 0;
  const fbPath = tripData.meta.firebasePath;

  if (typeof window.firebase !== 'undefined' && fbPath) {
    try {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(FIREBASE_CONFIG);
      }
      db = window.firebase.database();
    } catch (e) {
      console.error('Firebase init failed:', e);
    }
  }

  function convertV2ToLocal(expensesV2 = []) {
    return (Array.isArray(expensesV2) ? expensesV2 : Object.values(expensesV2 || {}))
      .filter(Boolean)
      .map((e, i) => ({
        _id: 'fb_' + i + '_' + (e.day || 0),
        day: e.prepaid || Number(e.day) === 0 ? 'pre' : String(e.day),
        cat: CAT_MAP_FROM_V2[e.category] || '기타',
        title: e.desc || e.place || '',
        amt: String(e.amount ?? e.amountKRW ?? 0),
        cur: e.currency || 'KRW',
        rate: Number(e.exchangeRate) || 1,
        rateDate: e.exchangeRateDate || '',
      }));
  }

  function convertV1ToLocal(expenseV1 = []) {
    return (Array.isArray(expenseV1) ? expenseV1 : Object.values(expenseV1 || {}))
      .filter(Boolean)
      .map((e, i) => ({
        _id: 'fb1_' + i,
        day: e.day ? String(e.day) : 'pre',
        cat: CAT_MAP_FROM_V2[e.category] || e.category || '기타',
        title: e.desc || e.place || e.title || '',
        amt: String(e.amountKRW || e.amount || 0),
        cur: 'KRW',
        rate: 1,
        rateDate: e.date || '',
      }));
  }

  function start() {
    if (!db || !fbPath) {
      onStatus('offline', '로컬 모드');
      return;
    }
    onStatus('syncing', '동기화 중…');
    db.ref(fbPath).on(
      'value',
      (snap) => {
        const val = snap.val();
        if (!val) {
          onStatus('ok', '클라우드 최신');
          return;
        }
        const ts = Number(val._ts) || 0;
        if (ts > 0 && ts === lastTs) {
          onStatus('ok', '클라우드 최신');
          return;
        }
        if (ts > 0) lastTs = ts;
        const localExpense =
          Array.isArray(val.localExpense) && val.localExpense.length
            ? val.localExpense
            : val.expenses
              ? convertV2ToLocal(val.expenses)
              : val.expense
                ? convertV1ToLocal(val.expense)
                : [];

        onRemoteState({
          localExpense,
          food: Array.isArray(val.food) ? val.food : [],
          cafe: Array.isArray(val.cafe) ? val.cafe : [],
          schedule: Array.isArray(val.schedule) ? val.schedule : [],
          hotel: Array.isArray(val.hotel) ? val.hotel : [],
          done: Array.isArray(val.done) ? val.done : [],
          hidden: Array.isArray(val.hidden) ? val.hidden : [],
        });
        onStatus('ok', '클라우드 최신');
      },
      (err) => {
        console.error('Firebase read error:', err);
        onStatus('error', '연결 오류');
      }
    );
  }

  function buildExpensesV2(localExpense, fallbackRate) {
    const dayIso = Object.fromEntries((tripData.days || []).map((d) => [String(d.day), d.date]));
    const localCur = tripData.meta.currency?.code || 'KRW';
    return localExpense.map((e) => {
      const cur = e.cur === 'KRW' ? 'KRW' : e.cur || localCur;
      return {
        amount: Number(e.amt) || 0,
        currency: cur,
        exchangeRate: cur === 'KRW' ? 1 : Number(e.rate) || fallbackRate || 1,
        exchangeRateDate: e.rateDate || '',
        category: CAT_MAP_TO_V2[e.cat] || 'etc',
        date: dayIso[String(e.day)] || '',
        day: e.day === 'pre' ? 0 : Number(e.day) || 0,
        desc: e.title || '',
        place: e.title || '',
        link: '',
        prepaid: e.day === 'pre',
      };
    });
  }

  function schedulePush(state, fallbackRate, onSaved) {
    if (!db || !fbPath) return;
    onStatus('syncing', '저장 대기…');
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const payload = {
        expenses: buildExpensesV2(state.localExpense, fallbackRate),
        localExpense: state.localExpense,
        food: state.food,
        cafe: state.cafe,
        schedule: state.schedule,
        hotel: state.hotel,
        done: state.done,
        hidden: state.hidden,
        _ts: Date.now(),
        _version: tripData.meta.tripCode || tripData.id,
      };
      lastTs = payload._ts;
      onStatus('syncing', '저장 중…');
      db.ref(fbPath)
        .update(payload)
        .then(() => {
          onStatus('ok', '클라우드 최신');
          if (onSaved) onSaved();
        })
        .catch((err) => {
          console.error('Firebase push error:', err);
          onStatus('error', '저장 오류');
        });
    }, 1200);
  }

  return { start, schedulePush };
}
