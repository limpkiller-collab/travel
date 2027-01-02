import {
  REGIONS,
  computeStats,
  daysOf,
  isPartial,
  nightsOf,
  tripStatus,
} from './stats.js';
import { estimateWishCost, renderWishlist, WISH_EMPTY } from './wishlist.js?v=2';
import { createMapController } from './map.js?v=2';
import { createAuth, FIREBASE_CONFIG } from './auth.js?v=1';

const FB_BASE = FIREBASE_CONFIG.databaseURL + '/';
const RCOLOR = {
  동남아: 'var(--r-se)',
  동북아: 'var(--r-ne)',
  유럽: 'var(--r-eu)',
  한국: 'var(--r-kr)',
  미주: 'var(--r-am)',
};
const RHEX = {
  동남아: '#059669',
  동북아: '#d97706',
  유럽: '#6366f1',
  한국: '#0ea5e9',
  미주: '#db2777',
};

const fmt = (n) => (n == null ? '—' : '₩' + Math.round(n).toLocaleString('ko-KR'));
const fmtMan = (n) => {
  if (n == null) return '—';
  const man = n / 10000;
  return man >= 10000
    ? (man / 10000).toFixed(1).replace(/\.0$/, '') + '억원'
    : Math.round(man).toLocaleString('ko-KR') + '만원';
};
const fmtK = (n) => (n == null ? '—' : Math.round(n / 1000).toLocaleString('ko-KR') + '천원');

const nightsLabel = (t) => {
  const d = daysOf(t);
  return `${d - 1}박 ${d}일`;
};
const dateLabel = (t) => {
  const sy = t.start.slice(0, 4);
  const ey = t.end.slice(0, 4);
  const s = t.start.replaceAll('-', '.');
  const e = (sy === ey ? t.end.slice(5) : t.end).replaceAll('-', '.');
  return `${s} – ${e}`;
};

const today = new Date();
today.setHours(0, 0, 0, 0);

let TRIPS = [];
let WISHLIST = [];
let activeView = 'home'; // 'home' | 'trips' | 'wishlist'
let fYear = '전체';
let fRegion = '전체';
let yMetric = 'total';
let dMode = 'total'; // 'total' | 'local' | 'hotel'
let statsTab = 'money'; // 'money' | 'time' | 'place' | 'taste'
let wishFilter = '전체';
const live = {};

function switchView(view, scrollTargetId = null) {
  if (!['home', 'trips', 'wishlist'].includes(view)) view = 'home';
  activeView = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  if (location.hash !== '#' + view) {
    history.replaceState(null, '', '#' + view);
  }
  if (scrollTargetId) {
    setTimeout(() => {
      const el = document.getElementById(scrollTargetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1600);
      }
    }, 60);
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

const mapCtrl = createMapController({
  boxEl: document.getElementById('mapBox'),
  tipEl: document.getElementById('mapTip'),
  legendEl: document.getElementById('mapLegend'),
  summaryEl: document.getElementById('mapSummary'),
  onSelectTrip: (tripId) => switchView('trips', 'trip-' + tripId),
  onSelectWish: (wishId) => switchView('wishlist', 'wish-' + wishId),
});

function chips(el, items, cur, onpick) {
  el.innerHTML = '';
  items.forEach(({ v, n, label }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (v === cur ? ' on' : '');
    b.textContent = label || (n != null ? `${v} (${n})` : v);
    b.disabled = n === 0 && v !== '전체';
    b.onclick = () => onpick(v);
    el.appendChild(b);
  });
}

function miniChips(el, items, cur, onpick) {
  el.innerHTML = '';
  items.forEach(({ v, label }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mchip' + (v === cur ? ' on' : '');
    b.textContent = label;
    b.onclick = () => onpick(v);
    el.appendChild(b);
  });
}

function selectedTrips() {
  return TRIPS.filter(
    (t) =>
      (fYear === '전체' || t.start.slice(0, 4) === fYear) &&
      (fRegion === '전체' || t.region === fRegion)
  );
}

function renderSummary(st) {
  const s = st.summary;
  document.getElementById('summary').innerHTML = `
    <div><b>${s.totalTrips}</b>번의 여행</div>
    <div><b>${s.totalDays}일</b>평균 ${s.avgLength.toFixed(1)}일</div>
    <div><b>해외 ${s.overseasCountryCount}개국</b>국내 ${s.domesticCityCount}도시 · 총 ${s.totalCityCount}도시</div>
    <div><b>${s.thisYearCount}회 · ${s.thisYearDays}일</b>올해 (${s.currentYear})</div>
    <div><b>${s.upcomingCount}</b>번의 예정</div>
    <div><b>${fmtMan(s.totalSpent)}</b>총 사용경비</div>
  `;
}

function renderTripList(sel) {
  const upcoming = sel
    .filter((t) => tripStatus(t, today).k === 'up')
    .sort((a, b) => (a.start < b.start ? -1 : 1));
  const past = sel
    .filter((t) => tripStatus(t, today).k === 'done')
    .sort((a, b) => (a.start < b.start ? 1 : -1));
  const ordered = [...upcoming, ...past];

  const list = document.getElementById('list');
  list.innerHTML = '';
  if (!ordered.length) {
    list.innerHTML = '<div class="empty">조건에 맞는 여행이 없습니다.</div>';
    return;
  }

  ordered.forEach((t, i) => {
    const st = tripStatus(t, today);
    const money = t.expense || t.budget || null;
    const isPlan = !t.expense && Boolean(t.budget);
    const partial = isPartial(t);
    const placesTxt = Object.entries(t.places || {})
      .map(([k, v]) => `${k} <b>${v}</b>`)
      .join(' · ');

    const a = document.createElement(t.url ? 'a' : 'div');
    if (t.url) a.href = t.url;
    a.className = 'row';
    a.id = 'trip-' + t.id;
    a.innerHTML = `
      <span class="emoji">${t.emoji || '✈️'}</span>
      <div class="no">
        <span class="rdot" style="background:${RCOLOR[t.region] || 'var(--mute)'}"></span>
        ${String(i + 1).padStart(2, '0')} — ${t.region}
        <span class="badge ${st.k}">${st.label}</span>
        ${live[t.id] ? '<span class="badge live">실시간</span>' : ''}
        ${partial ? '<span class="badge partial">부분 기록</span>' : ''}
      </div>
      <div class="title"><h2>${t.title}</h2><span class="en">${t.en || ''}</span></div>
      <div class="when">${dateLabel(t)} <span class="dot"></span> ${nightsLabel(t)}</div>
      ${t.desc ? `<p class="blurb">${t.desc}</p>` : ''}
      ${placesTxt ? `<div class="places">${placesTxt}</div>` : ''}
      <div class="bottom">
        ${
          money
            ? `<div class="facts">
                <div class="total"><b>${fmt(money.total)}${partial ? ' *' : ''}</b>${isPlan ? '예상 경비' : '총 경비'}</div>
                <div><b>${fmt(money.flight)}</b>항공 ¹</div>
                <div><b>${fmt(money.hotel)}</b>숙소</div>
                <div><b>${fmt(money.etc)}</b>기타 경비</div>
              </div>`
            : '<div class="facts"></div>'
        }
        ${t.url ? `<span class="open">${t.linkLabel || '열기 ↗'}</span>` : ''}
      </div>
    `;
    list.appendChild(a);
  });
}

function renderStats(st) {
  const tabBar = document.getElementById('statsTabs');
  miniChips(
    tabBar,
    [
      { v: 'money', label: '돈' },
      { v: 'time', label: '시간' },
      { v: 'place', label: '장소' },
      { v: 'taste', label: st.taste.hasRatings ? '취향' : '취향 (준비)' },
    ],
    statsTab,
    (v) => {
      statsTab = v;
      renderStats(st);
    }
  );

  const partialBanner = document.getElementById('partialNotice');
  if (st.quality.excludedPartial.length) {
    const names = st.quality.excludedPartial
      .map((p) => `${p.title}’${p.year.slice(2)}(${p.note})`)
      .join(' · ');
    partialBanner.style.display = 'block';
    partialBanner.innerHTML = `<b>데이터 품질 기준</b>: 부분 기록 <b>${st.quality.excludedPartial.length}건</b>을 경비 순위·평균·중앙값에서 기본 제외했습니다 (유효 표본 n=${st.quality.validCostCount}) — ${names}`;
  } else {
    partialBanner.style.display = 'none';
  }

  const panel = document.getElementById('statsPanel');
  if (statsTab === 'money') renderMoneyTab(panel, st);
  else if (statsTab === 'time') renderTimeTab(panel, st);
  else if (statsTab === 'place') renderPlaceTab(panel, st);
  else renderTasteTab(panel, st);
}

function renderMoneyTab(panel, st) {
  const m = st.money;
  const METRIC_LABEL = { total: '총 경비', flight: '항공', hotel: '숙소', etc: '기타 경비' };
  const yMax = Math.max(...m.yearlyMoney.map((o) => o[yMetric]), 1);
  const ySum = m.yearlyMoney.reduce((s, o) => s + o[yMetric], 0);

  const activeList =
    dMode === 'total'
      ? m.dailyTotalList
      : dMode === 'local'
        ? m.localDailyList
        : m.hotelNightList;
  const activeMed =
    dMode === 'total'
      ? m.dailyTotalMedian
      : dMode === 'local'
        ? m.localDailyMedian
        : m.hotelNightMedian;
  const activeMean =
    dMode === 'total'
      ? m.dailyTotalMean
      : dMode === 'local'
        ? m.localDailyMean
        : m.hotelNightMean;
  const dUnit = dMode === 'hotel' ? '천원/박' : '천원/일';
  const dTitle =
    dMode === 'total'
      ? '1일 평균 총 경비'
      : dMode === 'local'
        ? '항공 제외 현지 1일 경비'
        : '숙소 1박 단가';
  const dMax = Math.max(...activeList.map((o) => o.v), 1);

  panel.innerHTML = `
    <div class="stats-grid">
      <div>
        <div class="chart-head">
          <div class="chart-title">연도별 경비 (횟수·일수 병기)</div>
          <div class="mini-chips" id="yMetricChips"></div>
        </div>
        <div class="chart-sub">${METRIC_LABEL[yMetric]} 합계 · 전체 ${fmtMan(ySum)}</div>
        <div class="ybars">
          ${m.yearlyMoney
            .map(
              (o) => `
            <div class="ybar">
              <span class="val">${o[yMetric] ? fmtMan(o[yMetric]) : ''}</span>
              <div class="col${o[yMetric] ? '' : ' zero'}" style="height:${Math.max(Math.round((o[yMetric] / yMax) * 110), 3)}px"></div>
              <span class="lab">${o.year}</span>
              <span class="sublab">${o.count}회·${o.days}일</span>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div>
        <div class="chart-head">
          <div class="chart-title">${dTitle}</div>
          <div class="mini-chips" id="dModeChips"></div>
        </div>
        <div class="chart-sub">
          중앙값 <b>${fmtK(activeMed)}</b> · 평균 ${fmtK(activeMean)} (n=${activeList.length}, 부분 기록 제외)
        </div>
        <div class="dbars">
          ${
            activeList
              .map(
                (o) => `
            <div class="dbar">
              <span class="n">${o.t.title} <span style="color:var(--mute);font-weight:400">’${o.t.start.slice(2, 4)}</span></span>
              <div class="track"><div class="fill" style="width:${(o.v / dMax) * 100}%;background:${RHEX[o.t.region] || '#999'}"></div></div>
              <span class="v">${Math.round(o.v / 1000).toLocaleString()}${dUnit}</span>
            </div>`
              )
              .join('') || '<div class="muted-msg">표시할 기록이 없습니다.</div>'
          }
        </div>
      </div>
    </div>

    <div class="stats-grid" style="margin-top:36px">
      <div>
        <div class="chart-head">
          <div class="chart-title">연도별 경비 구성 비중</div>
        </div>
        <div class="chart-sub">항공 · 숙소 · 기타 비중 추이 (2026년부터 항공 분리 기준)</div>
        <div class="stack-list">
          ${m.yearlyMoney
            .filter((o) => o.shares)
            .map(
              (o) => `
            <div class="stack-row${o.year === '2026' ? ' split-mark' : ''}">
              <span class="stack-yr">${o.year}${o.year === '2026' ? ' *' : ''}</span>
              <div class="stack-bar" title="항공 ${o.shares.flight.toFixed(0)}% · 숙소 ${o.shares.hotel.toFixed(0)}% · 기타 ${o.shares.etc.toFixed(0)}%">
                <div class="sb-flight" style="width:${o.shares.flight}%"></div>
                <div class="sb-hotel" style="width:${o.shares.hotel}%"></div>
                <div class="sb-etc" style="width:${o.shares.etc}%"></div>
              </div>
              <span class="stack-pct">${Math.round(o.shares.flight)} / ${Math.round(o.shares.hotel)} / ${Math.round(o.shares.etc)}%</span>
            </div>`
            )
            .join('')}
        </div>
        <div class="stack-legend">
          <span><i class="sb-flight"></i>항공</span>
          <span><i class="sb-hotel"></i>숙소</span>
          <span><i class="sb-etc"></i>기타</span>
          <span class="muted">* 2025년 이전은 교통비 통합, 2026년부터 항공 분리</span>
        </div>
      </div>

      <div>
        <div class="chart-head">
          <div class="chart-title">지역별 1일 경비 중앙값</div>
        </div>
        <div class="chart-sub">다음 여행 예산 추정 기준 (표본 2건 이하는 표본 부족 표시)</div>
        <div class="kv-table">
          ${m.regionMedians
            .map(
              (r) => `
            <div class="kv-row">
              <span><span class="rdot" style="background:${RCOLOR[r.region]}"></span> ${r.region} <small class="muted">(n=${r.n})</small></span>
              <span class="kv-val">${
                r.insufficient
                  ? `<span class="muted">표본 부족 (n=${r.n})</span>`
                  : `<b>${fmtK(r.medianDaily)}/일</b> <small class="muted">현지 ${r.medianLocalDaily ? fmtK(r.medianLocalDaily) : '—'}</small>`
              }</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="record-strip">
      <div class="rec-card">
        <span class="rec-k">가장 비쌌던 여행</span>
        <b>${m.mostExpensive ? `${m.mostExpensive.title} ’${m.mostExpensive.start.slice(2, 4)}` : '—'}</b>
        <small>${m.mostExpensive ? fmtMan(m.mostExpensive.expense.total) : ''}</small>
      </div>
      <div class="rec-card">
        <span class="rec-k">1일 경비 최고 (부분 제외)</span>
        <b>${m.highestDaily ? `${m.highestDaily.t.title} ’${m.highestDaily.t.start.slice(2, 4)}` : '—'}</b>
        <small>${m.highestDaily ? fmtK(m.highestDaily.v) + '/일' : ''}</small>
      </div>
      <div class="rec-card">
        <span class="rec-k">1일 경비 최저 (부분 제외)</span>
        <b>${m.lowestDaily ? `${m.lowestDaily.t.title} ’${m.lowestDaily.t.start.slice(2, 4)}` : '—'}</b>
        <small>${m.lowestDaily ? fmtK(m.lowestDaily.v) + '/일' : ''}</small>
      </div>
    </div>
  `;

  miniChips(
    document.getElementById('yMetricChips'),
    [
      { v: 'total', label: '총 경비' },
      { v: 'flight', label: '항공' },
      { v: 'hotel', label: '숙소' },
      { v: 'etc', label: '기타' },
    ],
    yMetric,
    (v) => {
      yMetric = v;
      renderMoneyTab(panel, st);
    }
  );
  miniChips(
    document.getElementById('dModeChips'),
    [
      { v: 'total', label: '1일 총 경비' },
      { v: 'local', label: '항공 제외 현지' },
      { v: 'hotel', label: '숙소 1박' },
    ],
    dMode,
    (v) => {
      dMode = v;
      renderMoneyTab(panel, st);
    }
  );
}

function renderTimeTab(panel, st) {
  const m = st.money;
  const tm = st.time;
  const maxDays = Math.max(...m.yearlyMoney.map((o) => o.days), 1);
  const maxMonth = Math.max(...tm.monthlyDist.map((o) => o.count), 1);

  panel.innerHTML = `
    <div class="stats-grid">
      <div>
        <div class="chart-head"><div class="chart-title">연도별 여행일수 · 평균 길이</div></div>
        <div class="chart-sub">총 ${st.summary.totalDays}일 · 전체 평균 ${st.summary.avgLength.toFixed(1)}일/회</div>
        <div class="ybars">
          ${m.yearlyMoney
            .map(
              (o) => `
            <div class="ybar">
              <span class="val">${o.days ? o.days + '일' : ''}</span>
              <div class="col${o.days ? '' : ' zero'}" style="height:${Math.max(Math.round((o.days / maxDays) * 110), 3)}px"></div>
              <span class="lab">${o.year}</span>
              <span class="sublab">${o.count ? '평균 ' + o.avgDays.toFixed(1) + '일' : '0회'}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div>
        <div class="chart-head"><div class="chart-title">출발월별 분포 (1~12월)</div></div>
        <div class="chart-sub">출발월 기준 히스토그램 (n=${st.summary.doneCount})</div>
        <div class="ybars month-bars">
          ${tm.monthlyDist
            .map(
              (o) => `
            <div class="ybar">
              <span class="val">${o.count || ''}</span>
              <div class="col${o.count ? '' : ' zero'}" style="height:${Math.max(Math.round((o.count / maxMonth) * 100), 3)}px"></div>
              <span class="lab">${o.month}월</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="record-strip" style="margin-top:32px">
      <div class="rec-card">
        <span class="rec-k">여행 간격 (n=${tm.gaps.length})</span>
        <b>중앙값 ${tm.medianGap != null ? Math.round(tm.medianGap) + '일' : '—'}</b>
        <small>평균 ${tm.avgGap != null ? Math.round(tm.avgGap) + '일' : '—'}</small>
      </div>
      <div class="rec-card">
        <span class="rec-k">최장 공백 기간</span>
        <b>${tm.longestGap ? tm.longestGap.days + '일' : '—'}</b>
        <small>${tm.longestGap ? `${tm.longestGap.from.title} → ${tm.longestGap.to.title}` : ''}</small>
      </div>
      <div class="rec-card">
        <span class="rec-k">최장 · 최단 여행</span>
        <b>${tm.longestTrip ? `${tm.longestTrip.title} (${daysOf(tm.longestTrip)}일)` : '—'}</b>
        <small>${tm.shortestTrip ? `최단: ${tm.shortestTrip.title} (${daysOf(tm.shortestTrip)}일)` : ''}</small>
      </div>
    </div>
  `;
}

function renderPlaceTab(panel, st) {
  const pl = st.place;
  const maxReg = Math.max(...pl.regionDist.map((r) => r.count), 1);
  const maxCountry = Math.max(...pl.countryRanking.map((c) => c.count), 1);
  const maxCity = Math.max(...pl.cityRanking.map((c) => c.count), 1);

  panel.innerHTML = `
    <div class="stats-grid">
      <div>
        <div class="chart-head"><div class="chart-title">지역 분포 & 빈칸</div></div>
        <div class="chart-sub">방문이 없는 지역은 위시리스트와 연결해 표시합니다</div>
        <div class="dbars">
          ${pl.regionDist
            .map(
              (r) => `
            <div class="dbar">
              <span class="n"><span class="rdot" style="background:${RCOLOR[r.region]}"></span> ${r.region}</span>
              <div class="track"><div class="fill" style="width:${(r.count / maxReg) * 100}%;background:${RHEX[r.region]}"></div></div>
              <span class="v">${r.count}회${r.count === 0 && r.wishCount > 0 ? ` <small class="wish-link">(위시 ${r.wishCount})</small>` : ''}</span>
            </div>`
            )
            .join('')}
        </div>

        <div class="chart-head" style="margin-top:28px"><div class="chart-title">연도별 신규 vs 재방문 도시 비율</div></div>
        <div class="chart-sub">처음 간 도시 vs 다시 간 도시 (시간순 누적 기준)</div>
        <div class="stack-list">
          ${pl.newVsRevisitByYear
            .map(
              (y) => `
            <div class="stack-row">
              <span class="stack-yr">${y.year}</span>
              <div class="stack-bar">
                <div class="sb-fresh" style="width:${y.freshPct}%"></div>
                <div class="sb-revisit" style="width:${y.revisitPct}%"></div>
              </div>
              <span class="stack-pct">신규 ${y.fresh} · 재방문 ${y.revisit}</span>
            </div>`
            )
            .join('')}
        </div>
        <div class="stack-legend">
          <span><i class="sb-fresh"></i>신규 도시</span>
          <span><i class="sb-revisit"></i>재방문 도시</span>
        </div>
      </div>

      <div>
        <div class="chart-head"><div class="chart-title">국가별 방문 횟수</div></div>
        <div class="chart-sub">복수 국가 여행은 각 국가에 모두 집계</div>
        <div class="dbars">
          ${pl.countryRanking
            .map(
              (c) => `
            <div class="dbar">
              <span class="n">${c.name}${c.domestic ? ' <small class="muted">국내</small>' : ''}</span>
              <div class="track"><div class="fill" style="width:${(c.count / maxCountry) * 100}%;background:${c.domestic ? '#0ea5e9' : '#059669'}"></div></div>
              <span class="v">${c.count}회</span>
            </div>`
            )
            .join('')}
        </div>

        <div class="chart-head" style="margin-top:28px"><div class="chart-title">도시별 방문 횟수 (상위)</div></div>
        <div class="chart-sub">총 ${pl.cityRanking.length}개 도시 · 재방문 도시 강조</div>
        <div class="dbars">
          ${pl.cityRanking
            .slice(0, 10)
            .map(
              (c) => `
            <div class="dbar">
              <span class="n">${c.city}${c.count >= 2 ? ' ★' : ''}</span>
              <div class="track"><div class="fill" style="width:${(c.count / maxCity) * 100}%;background:${RHEX[c.region] || '#666'}"></div></div>
              <span class="v">${c.count}회</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderTasteTab(panel, st) {
  const ta = st.taste;
  const ratingBlock = ta.hasRatings
    ? `<div class="stats-grid">
        <div>
          <div class="chart-head"><div class="chart-title">만족도 상위 여행</div></div>
          <div class="chart-sub">n=${ta.ratedTrips.length}</div>
          <div class="kv-table">
            ${[...ta.ratedTrips]
              .sort((a, b) => b.satisfaction - a.satisfaction)
              .slice(0, 6)
              .map(
                (t) => `<div class="kv-row">
                  <span>${t.emoji || ''} ${t.title} ’${t.start.slice(2, 4)}</span>
                  <span class="kv-val"><b>${'★'.repeat(t.satisfaction)}</b> (${t.satisfaction}/5)</span>
                </div>`
              )
              .join('')}
          </div>
        </div>
        <div>
          <div class="chart-head"><div class="chart-title">경비 대비 만족도 & 재방문 의향</div></div>
          <div class="chart-sub">1일 경비 vs 만족도 (부분 기록 제외)</div>
          <div class="kv-table">
            ${ta.ratedTrips
              .filter((t) => !isPartial(t) && t.expense && t.expense.total > 0)
              .map(
                (t) => `<div class="kv-row">
                  <span>${t.title} (${t.revisitIntent || '—'})</span>
                  <span class="kv-val">${fmtK(t.expense.total / daysOf(t))}/일 · <b>${t.satisfaction}점</b></span>
                </div>`
              )
              .join('')}
          </div>
        </div>
      </div>`
    : `<div class="taste-placeholder">
        <b>만족도·재방문 의향 입력 대기 중</b>
        <p><code>data/trips.json</code>의 <code>satisfaction</code>(1~5)과 <code>revisitIntent</code>(다시 감 / 모르겠음 / 안 감)를 입력하면 만족도 분포, 경비 대비 만족도, 다시 갈 도시 통계가 자동으로 활성화됩니다.</p>
      </div>`;

  const styleBlock = ta.placeStyleTrips.length
    ? `<div style="margin-top:28px">
        <div class="chart-head"><div class="chart-title">여행 스타일 지표 (장소 기록 보유 여행 한정)</div></div>
        <div class="chart-sub">장소 개수가 기록된 ${ta.placeStyleTrips.length}건 기준 · 평균 일 ${ta.avgSpotsPerDay.toFixed(1)}곳 방문 · 맛집 비중 ${ta.avgFoodShare.toFixed(0)}% (과거 미기록 여행은 추정하지 않음)</div>
        <div class="kv-table">
          ${ta.placeStyleTrips
            .map(
              (o) => `<div class="kv-row">
                <span>${o.t.emoji || ''} ${o.t.title} (${daysOf(o.t)}일)</span>
                <span class="kv-val">일 평균 <b>${o.spotsPerDay.toFixed(1)}곳</b> · 맛집 비중 <b>${o.foodShare.toFixed(0)}%</b> <small class="muted">(총 ${o.totalSpots}곳)</small></span>
              </div>`
            )
            .join('')}
        </div>
      </div>`
    : '';

  panel.innerHTML = ratingBlock + styleBlock;
}

function renderWishlistPreview(globalRegionMedianMap) {
  const box = document.getElementById('wishlistPreviewBox');
  if (!box) return;
  const order = { 높음: 0, 보통: 1, 낮음: 2 };
  const top = [...WISHLIST]
    .filter((w) => w.status !== '다녀옴')
    .sort((a, b) => (order[a.priority] ?? 9) - (order[b.priority] ?? 9))
    .slice(0, 3);
  if (!top.length) {
    box.innerHTML = `<div class="wish-empty">${WISH_EMPTY}</div>`;
    return;
  }
  box.innerHTML = `<div class="wish-grid">${top
    .map((w) => {
      const est = estimateWishCost(w, globalRegionMedianMap);
      return `<div class="wish-card" style="cursor:pointer" data-preview-wish="${w.id}">
        <div class="wish-top">
          <span class="wish-meta"><span class="rdot" style="background:${RCOLOR[w.region] || 'var(--mute)'}"></span>${w.type} · ${w.country}</span>
          <span class="badge ${w.status === '예정' ? 'up' : 'wish'}">${w.status}</span>
        </div>
        <div class="wish-city"><h3>${w.city}</h3><span class="wish-prio prio-${w.priority === '높음' ? 'hi' : w.priority === '낮음' ? 'lo' : 'mid'}">${w.priority}</span></div>
        <p class="wish-reason">${w.reason || ''}</p>
        <div class="wish-specs">
          <div><b>${w.bestSeason || '—'}</b>적정 계절</div>
          <div><b>${w.expectedDays ? w.expectedDays + '일' : '—'}</b>예상 기간</div>
          <div><b>${est.label}</b>예상 경비</div>
        </div>
      </div>`;
    })
    .join('')}</div>`;
  box.querySelectorAll('[data-preview-wish]').forEach((c) => {
    c.onclick = () => switchView('wishlist', 'wish-' + c.dataset.previewWish);
  });
}

function render() {
  const navTrips = document.getElementById('navCntTrips');
  const navWish = document.getElementById('navCntWish');
  if (navTrips) navTrips.textContent = TRIPS.length;
  if (navWish) navWish.textContent = WISHLIST.length;

  const years = [...new Set(TRIPS.map((t) => t.start.slice(0, 4)))].sort();
  const byY = (t) => fYear === '전체' || t.start.slice(0, 4) === fYear;
  const byR = (t) => fRegion === '전체' || t.region === fRegion;

  chips(
    document.getElementById('yearChips'),
    [{ v: '전체' }, ...years.map((y) => ({ v: y, n: TRIPS.filter((t) => t.start.slice(0, 4) === y && byR(t)).length }))],
    fYear,
    (v) => {
      fYear = v;
      render();
    }
  );
  chips(
    document.getElementById('regionChips'),
    [{ v: '전체' }, ...REGIONS.map((r) => ({ v: r, n: TRIPS.filter((t) => t.region === r && byY(t)).length }))],
    fRegion,
    (v) => {
      fRegion = v;
      render();
    }
  );

  const sel = selectedTrips();
  const allStats = computeStats(TRIPS, TRIPS, WISHLIST, today);

  renderSummary(allStats);
  renderTripList(sel);
  renderStats(allStats);
  renderWishlistPreview(allStats.money.globalRegionMedianMap);
  renderWishlist({
    container: document.getElementById('wishlistBox'),
    wishlist: WISHLIST,
    globalRegionMedianMap: allStats.money.globalRegionMedianMap,
    rcolor: RCOLOR,
    filterType: wishFilter,
    onFilterType: (v) => {
      wishFilter = v;
      render();
    },
    onCycleStatus: (id, nextStatus) => {
      const target = WISHLIST.find((w) => w.id === id);
      if (target) {
        target.status = nextStatus;
        render();
      }
    },
  });

  mapCtrl.update({
    allTrips: TRIPS,
    selTrips: TRIPS,
    wishlist: WISHLIST,
    summary: allStats.summary,
    today,
  });

  const notes = [
    '* 부분 기록(타이중 2026, 달랏 2024, 제주 2021)은 경비 순위·평균·중앙값 통계에서 기본 제외됩니다.',
    '¹ 2021~2025 여행은 스프레드시트의 교통비(항공+현지 장거리 교통) 기준이며, 2026년부터 항공비가 분리됩니다.',
    '경비는 지출 당시 환율로 원화 환산된 기준이며, 연도 간 비교 시 환율·물가 차이는 보정하지 않습니다. 2026년 이후 여행은 Firebase 기록과 실시간 동기화됩니다.',
    '2021~2024 여행은 원본 시트에서 두 번 더해졌거나 빠진 항목을 바로잡아 총액과 항목 합을 맞췄습니다. 달랏 2024는 원본 경비를 확인하지 못해 그대로 두었습니다.',
    '인원수(partySize) 예외 건이 최종 확정되기 전까지 1인당 경비 통계는 표시하지 않습니다.',
  ];
  document.getElementById('footnote').innerHTML = notes.join('<br>');
}

function applyFb(t, items) {
  if (!items) return false;
  const arr = Array.isArray(items) ? items.filter(Boolean) : Object.values(items);
  if (!arr.length) return false;
  let flight = 0;
  let hotel = 0;
  let etc = 0;
  arr.forEach((e) => {
    let v;
    if (t.fb.schema === 1) {
      v = Number(e.amountKRW) || 0;
    } else {
      const amt = Number(e.amount) || 0;
      v = e.currency === 'KRW' || !e.currency ? amt : amt * (Number(e.exchangeRate) || 0);
    }
    if (e.category === 'flight') flight += v;
    else if (e.category === 'hotel') hotel += v;
    else etc += v;
  });
  const partial = isPartial(t);
  const note = t.dataNote || (t.expense && t.expense.note) || '';
  t.expense = {
    total: flight + hotel + etc,
    flight: flight || null,
    hotel: hotel || null,
    etc: etc || null,
    partial,
    note,
  };
  return true;
}

function authNote(text) {
  const el = document.getElementById('authNote');
  el.textContent = text;
  el.hidden = !text;
}

async function syncFirebase(user) {
  const targets = TRIPS.filter((t) => t.fb);
  const token = user ? await user.getIdToken().catch(() => null) : null;
  let denied = false;
  Promise.allSettled(
    targets.map((t) =>
      fetch(FB_BASE + t.fb.path + '.json' + (token ? '?auth=' + token : ''))
        .then((r) => {
          if (r.status === 401 || r.status === 403) denied = true;
          return r.ok ? r.json() : null;
        })
        .then((d) => {
          if (applyFb(t, d)) live[t.id] = true;
        })
    )
  ).then(() => {
    if (!denied) authNote('');
    else if (user) authNote('지금 로그인한 계정으로는 경비 기록을 볼 수 없습니다. 다른 계정으로 로그인해 주세요.');
    else authNote('로그인하면 여행 중에 기록한 최신 경비까지 합산해 보여 줍니다.');
    if (Object.keys(live).length) render();
  });
}

async function boot() {
  try {
    const [tripsRes, wishRes] = await Promise.all([
      fetch('./data/trips.json'),
      fetch('./data/wishlist.json'),
    ]);
    TRIPS = await tripsRes.json();
    WISHLIST = wishRes.ok ? await wishRes.json() : [];
  } catch (err) {
    document.getElementById('list').innerHTML =
      '<div class="empty">여행 데이터를 불러오지 못했습니다. (로컬 파일 직접 열기 대신 웹 서버에서 열어주세요)</div>';
    console.error(err);
    return;
  }
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.onclick = () => switchView(btn.dataset.view);
  });
  document.querySelectorAll('[data-view-link]').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      switchView(a.dataset.viewLink);
    };
  });
  const goWish = document.getElementById('goWishlistBtn');
  if (goWish) goWish.onclick = () => switchView('wishlist');

  const initHash = location.hash.replace('#', '');
  if (['home', 'trips', 'wishlist'].includes(initHash)) {
    switchView(initHash);
  }
  window.addEventListener('hashchange', () => {
    const h = location.hash.replace('#', '');
    if (['home', 'trips', 'wishlist'].includes(h) && h !== activeView) {
      switchView(h);
    }
  });

  mapCtrl.init();
  render();
  createAuth({ button: document.getElementById('authBtn'), onUser: syncFirebase, onMessage: authNote });
}

boot();
