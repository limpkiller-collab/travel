import { esc } from './util.js?v=1';
// Multi-currency exchange rate & expense tracker panel

export const fmtW = (n) => '₩' + Math.round(n || 0).toLocaleString('ko-KR');

export function expKrw(item, fallbackRate) {
  const amt = Number(item.amt) || 0;
  if (item.cur === 'KRW' || !item.cur) return amt;
  const r = Number(item.rate) || fallbackRate || 1;
  return amt * r;
}

export async function fetchExchangeRate(currency, storageKey) {
  if (!currency || currency.code === 'KRW') {
    return { rate: 1, src: 'KRW', date: '' };
  }
  const today = new Date().toISOString().slice(0, 10);
  try {
    const cached = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (cached && cached.rate && cached.date === today) {
      return { rate: cached.rate, src: '저장값', date: cached.date };
    }
  } catch {}

  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${currency.code}`);
    const json = await res.json();
    if (json && json.rates && json.rates.KRW) {
      const rate = json.rates.KRW;
      try {
        localStorage.setItem(storageKey, JSON.stringify({ rate, date: today }));
      } catch {}
      return { rate, src: '자동', date: today };
    }
  } catch {}

  return { rate: currency.fallbackRate || 1, src: '기본값', date: '' };
}

// Budget split: `budget.items` (category estimates) when present, otherwise per-day budgets
export function budgetTotals(tripData, rate) {
  const b = tripData.budget || {};
  const items = b.items || [];
  const sum = (list) =>
    list.reduce((s, it) => s + it.amount * (it.currency === 'KRW' ? 1 : rate), 0);
  if (items.length) {
    const fixed = (it) => it.cat === '항공' || it.cat === '숙박' || it.prepaid;
    return { total: sum(items), onsite: sum(items.filter((it) => !fixed(it))) };
  }
  const onsite = (tripData.days || []).reduce((s, d) => s + (d.budgetLocal || 0) * rate, 0);
  return { total: (b.flightKrw || 0) + (b.hotelLocal || 0) * rate + onsite, onsite };
}

export function renderSpendPanel({
  container,
  tripData,
  expenses,
  rateInfo,
  filterDay,
  filterCat,
  onFilterDay,
  onFilterCat,
  onAddClick,
  onDelete,
}) {
  if (!container) return;
  const cur = tripData.meta.currency || { code: 'KRW', symbol: '₩', fallbackRate: 1 };
  const rate = rateInfo.rate || cur.fallbackRate || 1;

  const { total: totalBudget } = budgetTotals(tripData, rate);
  const hasDayBudget = (tripData.days || []).some((d) => d.budgetLocal);

  const totalSpent = expenses.reduce((s, e) => s + expKrw(e, rate), 0);
  const prepaidSpent = expenses
    .filter((e) => e.day === 'pre')
    .reduce((s, e) => s + expKrw(e, rate), 0);
  const onsiteSpent = totalSpent - prepaidSpent;
  const pct = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0;

  // By category
  const byCat = {};
  expenses.forEach((e) => {
    const c = e.cat || '기타';
    byCat[c] = (byCat[c] || 0) + expKrw(e, rate);
  });
  const cats = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]);

  // Day budget vs actual
  const dayRows = (tripData.days || []).map((d) => {
    const bud = (d.budgetLocal || 0) * rate;
    const act = expenses
      .filter((e) => String(e.day) === String(d.day))
      .reduce((s, e) => s + expKrw(e, rate), 0);
    return { day: d.day, label: `DAY ${d.day} (${d.dateLabel || d.date})`, bud, act };
  });

  const maxDayAct = Math.max(...dayRows.map((r) => r.act), 1);

  const filtered = expenses.filter(
    (e) =>
      (filterDay === 'all' || String(e.day) === filterDay) &&
      (filterCat === 'all' || (e.cat || '기타') === filterCat)
  );
  const fSum = filtered.reduce((s, e) => s + expKrw(e, rate), 0);

  const dayTabs = [
    { v: 'all', label: '전체' },
    { v: 'pre', label: '사전결제' },
    ...(tripData.days || []).map((d) => ({ v: String(d.day), label: `DAY ${d.day}` })),
  ];
  const catTabs = ['all', '식비', '카페·간식', '교통', '숙박', '항공', '입장료', '마사지', '쇼핑', '기타'];
  cats.forEach((c) => {
    if (!catTabs.includes(c)) catTabs.push(c);
  });

  container.innerHTML = `
    <div class="toolbar">
      <div style="font-size:13px;font-weight:800">사용경비 현황 (${expenses.length}건)</div>
      <button type="button" class="btn-primary" id="spAddBtn">💸 사용경비</button>
    </div>

    <div class="spend-kpis">
      <div class="kpi-box">
        <span>총 사용액 (원화 환산)</span>
        <b>${fmtW(totalSpent)}</b>
        <small>사전결제 ${fmtW(prepaidSpent)} 포함</small>
      </div>
      <div class="kpi-box">
        <span>현장 사용액</span>
        <b>${fmtW(onsiteSpent)}</b>
        <small>사전결제 제외</small>
      </div>
      <div class="kpi-box">
        <span>예산 대비 사용률</span>
        <b style="color:${pct > 100 ? 'var(--neg)' : 'var(--pos)'}">${pct}%</b>
        <small>예산 ${fmtW(totalBudget)}</small>
      </div>
    </div>

    <div class="spend-grid">
      <div class="sp-card">
        <h3>카테고리별 비중</h3>
        ${
          cats.length
            ? cats
                .map((c) => {
                  const share = totalSpent > 0 ? Math.round((byCat[c] / totalSpent) * 100) : 0;
                  return `<div class="bar-row">
                    <div class="bar-row-top"><span>${c}</span><b>${fmtW(byCat[c])} (${share}%)</b></div>
                    <div class="bar-track"><div class="bar-fill accent" style="width:${share}%"></div></div>
                  </div>`;
                })
                .join('')
            : '<div class="empty-msg">입력된 경비가 없습니다.</div>'
        }
      </div>

      <div class="sp-card">
        <h3>${hasDayBudget ? 'DAY별 예산 vs 실사용' : 'DAY별 실사용'}</h3>
        ${dayRows
          .map((r) => {
            const maxv = hasDayBudget ? Math.max(r.bud, r.act, 1) : maxDayAct;
            const over = hasDayBudget && r.act > r.bud;
            return `<div class="bar-row">
              <div class="bar-row-top">
                <span>${r.label}</span>
                <span>${hasDayBudget ? `예산 ${fmtW(r.bud)} · ` : ''}실사용 <b style="color:${over ? 'var(--neg)' : 'var(--text)'}">${fmtW(r.act)}</b></span>
              </div>
              ${hasDayBudget ? `<div class="bar-track" style="margin-bottom:3px"><div class="bar-fill" style="width:${Math.round((r.bud / maxv) * 100)}%;opacity:.28"></div></div>` : ''}
              <div class="bar-track"><div class="bar-fill${over ? ' over' : ' accent'}" style="width:${Math.round((r.act / maxv) * 100)}%"></div></div>
            </div>`;
          })
          .join('')}
      </div>
    </div>

    <div class="chip-row" style="margin-bottom:8px">
      ${dayTabs
        .map(
          (t) =>
            `<button type="button" class="fchip${filterDay === t.v ? ' active' : ''}" data-spday="${t.v}">${t.label}</button>`
        )
        .join('')}
    </div>
    <div class="chip-row">
      ${catTabs
        .map(
          (c) =>
            `<button type="button" class="fchip${filterCat === c ? ' active' : ''}" data-spcat="${c}">${c === 'all' ? '카테고리 전체' : c}</button>`
        )
        .join('')}
    </div>

    <table class="exp-table">
      <thead>
        <tr><th>구분</th><th>카테고리</th><th>내용</th><th style="text-align:right">원화</th><th></th></tr>
      </thead>
      <tbody>
        ${
          filtered.length
            ? filtered
                .map(
                  (e) => `<tr>
                    <td>${e.day === 'pre' ? '사전결제' : 'DAY ' + e.day}</td>
                    <td>${esc(e.cat || '기타')}</td>
                    <td>${esc(e.title)} <small style="color:var(--text-sub)">${e.cur && e.cur !== 'KRW' ? `(${Number(e.amt).toLocaleString()} ${e.cur})` : ''}</small></td>
                    <td class="num"><b>${fmtW(expKrw(e, rate))}</b></td>
                    <td style="text-align:right"><button type="button" class="exp-del" data-del-exp="${e._id}">삭제</button></td>
                  </tr>`
                )
                .join('') +
              `<tr><td colspan="3"><b>합계 (${filtered.length}건)</b></td><td class="num"><b>${fmtW(fSum)}</b></td><td></td></tr>`
            : '<tr><td colspan="5" style="text-align:center;color:var(--text-sub);padding:24px">해당 조건의 내역이 없습니다.</td></tr>'
        }
      </tbody>
    </table>
  `;

  container.querySelector('#spAddBtn').onclick = onAddClick;
  container.querySelectorAll('[data-spday]').forEach((b) => {
    b.onclick = () => onFilterDay(b.dataset.spday);
  });
  container.querySelectorAll('[data-spcat]').forEach((b) => {
    b.onclick = () => onFilterCat(b.dataset.spcat);
  });
  container.querySelectorAll('[data-del-exp]').forEach((b) => {
    b.onclick = () => onDelete(b.dataset.delExp);
  });
}
