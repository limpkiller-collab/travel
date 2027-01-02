// Wishlist section renderer (New vs Revisit, auto budget estimation, status sync)

const fmtMan = (n) => {
  if (n == null) return '—';
  const man = n / 10000;
  return man >= 10000
    ? (man / 10000).toFixed(1).replace(/\.0$/, '') + '억원'
    : Math.round(man).toLocaleString('ko-KR') + '만원';
};

const PRIORITY_ORDER = { 높음: 0, 보통: 1, 낮음: 2 };
export const WISH_EMPTY = '아직 등록한 곳이 없습니다. 가고 싶은 곳을 추가하면 지도와 함께 여기에 표시됩니다.';
const STATUS_CYCLE = ['위시', '예정', '다녀옴'];

export function estimateWishCost(item, globalRegionMedianMap) {
  const reg = globalRegionMedianMap[item.region];
  if (!reg || reg.insufficient || !reg.medianDaily || !item.expectedDays) {
    return {
      ok: false,
      label: '추정 불가',
      detail: reg ? `${item.region} 표본 부족 (n=${reg.n})` : '표본 부족',
    };
  }
  const est = reg.medianDaily * item.expectedDays;
  return {
    ok: true,
    amount: est,
    label: `약 ${fmtMan(est)}`,
    detail: `${item.region} 1일 중앙값 ${Math.round(reg.medianDaily / 1000).toLocaleString()}천원 × ${item.expectedDays}일 (n=${reg.n})`,
  };
}

export function renderWishlist({
  container,
  wishlist,
  globalRegionMedianMap,
  rcolor,
  filterType,
  onFilterType,
  onCycleStatus,
}) {
  if (!container) return;
  if (!wishlist.length) {
    container.innerHTML = `<div class="wish-empty">${WISH_EMPTY}</div>`;
    return;
  }

  const newItems = wishlist.filter((w) => w.type === '신규 희망');
  const revisitItems = wishlist.filter((w) => w.type === '재방문 희망');

  const tabs = [
    { v: '전체', label: `전체 (${wishlist.length})` },
    { v: '신규 희망', label: `신규 희망 (${newItems.length})` },
    { v: '재방문 희망', label: `재방문 희망 (${revisitItems.length})` },
  ];

  const renderGroup = (title, items) => {
    const sorted = [...items].sort(
      (a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9)
    );
    if (!sorted.length) {
      return `<div class="wish-group">
        <div class="wish-group-title">${title}</div>
        <div class="wish-empty">등록된 항목이 없습니다.</div>
      </div>`;
    }
    return `<div class="wish-group">
      <div class="wish-group-title">${title} <span class="wish-cnt">${sorted.length}</span></div>
      <div class="wish-grid">
        ${sorted
          .map((w) => {
            const est = estimateWishCost(w, globalRegionMedianMap);
            const stClass =
              w.status === '예정' ? 'up' : w.status === '다녀옴' ? 'done' : 'wish';
            const dateStr =
              w.status === '예정' && w.start && w.end
                ? `${w.start.replaceAll('-', '.')} – ${w.end.replaceAll('-', '.')}`
                : w.plannedPeriod || '';
            return `<div class="wish-card" id="wish-${w.id}">
              <div class="wish-top">
                <span class="wish-meta">
                  <span class="rdot" style="background:${rcolor[w.region] || 'var(--mute)'}"></span>
                  ${w.region} · ${w.country}
                </span>
                <div class="wish-badges">
                  ${w.cityTag ? `<span class="tag-iata" title="항공 특가 연동 태그">${w.cityTag}</span>` : ''}
                  <button type="button" class="badge ${stClass} wish-status-btn" data-wish-id="${w.id}" title="클릭해 상태 전환 미리보기 (위시 → 예정 → 다녀옴)">${w.status} ↻</button>
                </div>
              </div>
              <div class="wish-city">
                <h3>${w.city}</h3>
                <span class="wish-prio prio-${w.priority === '높음' ? 'hi' : w.priority === '낮음' ? 'lo' : 'mid'}">${w.priority}</span>
              </div>
              <p class="wish-reason">${w.reason || ''}</p>
              <div class="wish-specs">
                <div><b>${w.bestSeason || '—'}</b>적정 계절</div>
                <div><b>${w.expectedDays ? w.expectedDays + '일' : '—'}</b>예상 기간</div>
                <div title="${est.detail}"><b>${est.label}</b>예상 경비</div>
              </div>
              ${dateStr ? `<div class="wish-date">예정 일정: ${dateStr}</div>` : ''}
              <div class="wish-est-note">${est.detail}</div>
            </div>`;
          })
          .join('')}
      </div>
    </div>`;
  };

  let bodyHtml = '';
  if (filterType === '전체') {
    bodyHtml =
      renderGroup('신규 희망', newItems) + renderGroup('재방문 희망', revisitItems);
  } else if (filterType === '신규 희망') {
    bodyHtml = renderGroup('신규 희망', newItems);
  } else {
    bodyHtml = renderGroup('재방문 희망', revisitItems);
  }

  container.innerHTML = `
    <div class="wish-head">
      <div class="mini-chips" id="wishTypeChips">
        ${tabs
          .map(
            (tb) =>
              `<button type="button" class="mchip${tb.v === filterType ? ' on' : ''}" data-wtype="${tb.v}">${tb.label}</button>`
          )
          .join('')}
      </div>
      <div class="wish-hint">예상 경비는 해당 지역 1일 경비 중앙값(부분 기록 제외)으로 자동 계산됩니다 · 상태 버튼 클릭 시 지도·요약 반영을 미리 볼 수 있습니다</div>
    </div>
    ${bodyHtml}
  `;

  container.querySelectorAll('[data-wtype]').forEach((btn) => {
    btn.onclick = () => onFilterType(btn.dataset.wtype);
  });
  container.querySelectorAll('[data-wish-id]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.wishId;
      const target = wishlist.find((w) => w.id === id);
      if (!target) return;
      const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(target.status) + 1) % STATUS_CYCLE.length];
      onCycleStatus(id, next);
    };
  });
}
