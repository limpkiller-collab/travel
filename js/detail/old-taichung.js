import { esc } from './util.js?v=1';
// The earlier Taichung page kept expenses only in this browser. Offer them here so they are not left behind.
const KEY = 'taiwan_expense_v14';
const RATE_KEY = 'taiwan_expense_rate_v14';
const HIDE_KEY = 'taiwan_expense_v14_hidden';
const CATS = { transport: '교통', food: '식비', cafe: '카페·간식', spot: '입장료', stay: '숙박', shop: '쇼핑' };

const read = (k) => {
  try { return localStorage.getItem(k); } catch { return null; }
};

export function oldTaichungRecords(tripData) {
  if (tripData.id !== 'taichung2026' || read(HIDE_KEY)) return [];
  let list;
  try { list = JSON.parse(read(KEY) || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const rate = Number(read(RATE_KEY)) || 45;
  return list.filter((e) => e && Number(e.amount) > 0).map((e) => {
    const day = tripData.days.find((d) => d.date === e.date);
    return {
      _id: 'old_' + e.id,
      day: day ? String(day.day) : 'pre',
      cat: CATS[e.category] || '기타',
      title: [e.item, e.memo].filter(Boolean).join(' · '),
      amt: String(e.amount),
      cur: 'TWD',
      rate,
      rateDate: e.date || '',
    };
  });
}

/** Nothing is ticked at first: some of these may already be in the cloud under another name. */
export function mountOldTaichung({ container, tripData, expenses, onAdd }) {
  const saved = new Set(expenses.map((e) => e._id));
  const left = oldTaichungRecords(tripData).filter((e) => !saved.has(e._id));
  if (!left.length) return;
  const box = document.createElement('form');
  box.className = 'old-records';
  box.innerHTML = `
    <b>옛 타이중 페이지에서 이 기기에만 저장된 경비가 ${left.length}건 있습니다</b>
    <p>아래 목록과 비교해 빠진 항목만 골라 더해 주세요.</p>
    ${left
      .map(
        (e, i) => `<label><input type="checkbox" value="${i}">
          <span>${e.day === 'pre' ? '여행 전후' : 'DAY ' + e.day} · ${esc(e.cat)} · ${esc(e.title)}</span>
          <b>NT$${Number(e.amt).toLocaleString()}</b></label>`
      )
      .join('')}
    <div class="chip-row">
      <button type="submit" class="btn-primary">선택한 항목 더하기</button>
      <button type="button" class="btn-ghost">이 안내 숨기기</button>
    </div>`;
  box.onsubmit = (ev) => {
    ev.preventDefault();
    const picked = [...box.querySelectorAll('input:checked')].map((c) => left[c.value]);
    if (picked.length) onAdd(picked);
  };
  box.querySelector('.btn-ghost').onclick = () => {
    try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* private mode */ }
    box.remove();
  };
  container.prepend(box);
}
