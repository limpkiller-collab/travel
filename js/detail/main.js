import { createAuth } from '../auth.js?v=1';
import { createFirebaseSync } from './firebase-sync.js?v=6';
import { createDayMapManager } from './leaflet-map.js?v=4';
import { budgetTotals, expKrw, fetchExchangeRate, fmtW, renderSpendPanel } from './expense.js?v=6';
import { esc, safeUrl, tmapLink } from './util.js?v=1';
import { KINDS, placeFormHtml, priceText, readPlaceForm, removeEntry, toPlace } from './places.js?v=1';
import { exportJson, mergeList, readImport } from './backup.js?v=1';
import { mountAiFill } from './ai-fill.js?v=1';
import { mountOldTaichung } from './old-taichung.js?v=1';

const params = new URLSearchParams(location.search);
const tripId = params.get('id') || 'vietnam2026';

let tripData = null;
let fbSync = null;
let user = null;
let rendered = false; // the cloud list has been drawn at least once
let rateInfo = { rate: 1, src: '기본값', date: '' };
const mapMgr = createDayMapManager();

// Mutable runtime state (synced with Firebase)
let state = {
  localExpense: [],
  food: [],
  cafe: [],
  schedule: [],
  hotel: [],
  done: [],
  hidden: [],
};

let activeTab = 'schedule';
let activeDay = 1;
const openItems = new Set(); // expanded memos stay open across re-renders
let foodArea = 'all';
let foodMenu = 'all';
let cafeArea = 'all';
let spotArea = 'all';
let spFilterDay = 'all';
let spFilterCat = 'all';

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2200);
}

function setSyncStatus(kind, text) {
  const dot = document.getElementById('syncDot');
  const lab = document.getElementById('syncLabel');
  if (!dot || !lab) return;
  const col = { ok: 'var(--pos)', syncing: 'var(--warn)', error: 'var(--neg)', offline: 'var(--text-sub)', locked: 'var(--warn)' };
  dot.style.background = col[kind] || col.ok;
  lab.textContent = text;
  const locked = kind === 'locked';
  document.getElementById('lockNotice').hidden = !locked;
  if (locked) {
    document.getElementById('lockText').textContent = user
      ? '지금 로그인한 계정으로는 기록을 볼 수 없습니다. 다른 계정으로 로그인해 주세요.'
      : '경비와 직접 추가한 기록은 로그인하면 보입니다.';
  }
}

function renderHero() {
  const m = tripData.meta;
  document.title = `${m.title} | Travel Archive`;
  if (m.accentColor) {
    document.documentElement.style.setProperty('--accent', m.accentColor);
  }
  document.getElementById('heroKicker').textContent = m.en || 'Travel Dashboard';
  document.getElementById('heroTitle').textContent = `${m.emoji ? m.emoji + ' ' : ''}${m.title}`;
  document.getElementById('heroSub').textContent = `${m.start.replaceAll('-', '.')} – ${m.end.replaceAll('-', '.')} · ${m.subtitle || ''}`;

  // Summary 3 chips (Design v2)
  const totalDays = (tripData.days || []).length;
  const totalItems = (tripData.days || []).reduce((s, d) => s + (d.items || []).length, 0) + state.schedule.length;
  const doneCount = state.done.length;
  const rate = rateInfo.rate || m.currency?.fallbackRate || 1;
  const onsiteSpent = state.localExpense
    .filter((e) => e.day !== 'pre')
    .reduce((s, e) => s + expKrw(e, rate), 0);
  const { onsite: onsiteBudget } = budgetTotals(tripData, rate);

  document.getElementById('summaryChips').innerHTML = `
    <div class="s-chip">
      <span>여행 일정</span>
      <b>${totalDays}일 · ${totalItems}개<i> 항목</i></b>
      <small>완료 ${doneCount}건</small>
    </div>
    <div class="s-chip">
      <span>장소<i> 큐레이션</i></span>
      <b>맛집 ${(tripData.places?.restaurants?.length || 0) + state.food.length} · 카페 ${(tripData.places?.cafes?.length || 0) + state.cafe.length}</b>
      <small>숙소 ${(tripData.stays?.length || 0) + state.hotel.length}곳</small>
    </div>
    <div class="s-chip">
      <span>현장 경비<i> (사전결제 제외)</i></span>
      <b>${fmtW(onsiteSpent)}</b>
      <small>현장 예산 ${fmtW(onsiteBudget)}</small>
    </div>
  `;

  const sightCnt = tripData.places?.sights?.length || 0;
  document.getElementById('cnt-food').textContent = (tripData.places?.restaurants?.length || 0) + state.food.length;
  document.getElementById('cnt-cafe').textContent = (tripData.places?.cafes?.length || 0) + state.cafe.length;
  document.getElementById('cnt-spot').textContent = sightCnt;
  document.getElementById('tabBtnSpot').hidden = sightCnt === 0;
  document.getElementById('cnt-hotel').textContent = (tripData.stays?.length || 0) + state.hotel.length;
}

function renderSchedule() {
  const panel = document.getElementById('panel-schedule');
  const days = tripData.days || [];
  if (!days.length) {
    panel.innerHTML = '<div class="empty-msg">등록된 일정이 없습니다.</div>';
    return;
  }
  const curDay = days.find((d) => d.day === activeDay) || days[0];
  activeDay = curDay.day;

  const customForDay = state.schedule
    .filter((s) => Number(s.day) === curDay.day)
    .map((s) => ({
      id: s._id || 'custom-' + s.title,
      time: esc(s.time),
      title: esc(s.title),
      desc: esc(s.desc),
      tags: ['직접 추가'],
      links: [],
      isCustom: true,
    }));

  const allItems = [...(curDay.items || []), ...customForDay].filter(
    (it) => !state.hidden.includes(it.id)
  );

  panel.innerHTML = `
    <div class="toolbar">
      <div class="chip-row day-row">
        ${days
          .map(
            (d) =>
              `<button type="button" class="fchip${d.day === curDay.day ? ' active' : ''}" data-day="${d.day}">DAY ${d.day} (${d.dateLabel || d.date.slice(5)})</button>`
          )
          .join('')}
      </div>
      <div class="chip-row">
        <button type="button" class="btn-ghost" id="btnAddSchedule">📅 일정 추가</button>
        <button type="button" class="btn-primary" id="btnAddExpFromDay">💸 사용경비</button>
      </div>
    </div>

    <div class="day-head">
      <h2>DAY ${curDay.day} · ${curDay.title}</h2>
      <p>${curDay.subtitle || ''}</p>
      ${curDay.weather ? `<div class="weather-bar">${curDay.weather}</div>` : ''}
    </div>

    <div id="dayMapBox" class="day-map"></div>
    ${curDay.mapCaption ? `<p class="map-cap">${curDay.mapCaption}</p>` : ''}

    <div class="check-list">
      ${allItems
        .map((it) => {
          const isDone = state.done.includes(it.id);
          return `<div class="check-item${isDone ? ' is-done' : ''}${openItems.has(it.id) ? ' open' : ''}" data-item-id="${it.id}">
            <div class="ci-row">
              <label class="ci-hit"><input type="checkbox" class="ci-box" data-done-id="${it.id}" aria-label="완료: ${it.title.replaceAll('"', '&quot;')}" ${isDone ? 'checked' : ''}></label>
              <div class="ci-main" data-toggle-detail="${it.id}">
                <div class="ci-top">
                  ${it.time ? `<span class="ci-time">${it.time}</span>` : ''}
                  <span class="ci-title">${it.title}</span>
                  <span class="ci-tags">${(it.tags || []).map((tg) => `<span class="ci-tag">${tg}</span>`).join('')}</span>
                </div>
                <div class="ci-detail">
                  ${it.desc ? `<div>${it.desc}</div>` : '<div>추가 메모 없음</div>'}
                  ${
                    it.links?.length || (tripData.meta.tmap && it.goal)
                      ? `<div class="ci-links">${tripData.meta.tmap && it.goal ? tmapLink(it.goal, it) : ''}${(it.links || [])
                          .map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label || '지도 열기'} ↗</a>`)
                          .join('')}</div>`
                      : ''
                  }
                </div>
              </div>
              ${it.isCustom ? `<button type="button" class="ci-del" data-del-sched="${it.id}">삭제</button>` : ''}
            </div>
          </div>`;
        })
        .join('')}
    </div>
  `;

  mapMgr.renderDayMap('dayMapBox', curDay.route || []);

  panel.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = () => {
      activeDay = Number(b.dataset.day);
      renderSchedule();
    };
  });
  panel.querySelectorAll('[data-done-id]').forEach((cb) => {
    cb.onchange = () => {
      const id = cb.dataset.doneId;
      if (cb.checked) {
        edit('done', (list) => (list.includes(id) ? list : [...list, id]));
      } else {
        edit('done', (list) => list.filter((x) => x !== id));
      }
    };
  });
  panel.querySelectorAll('[data-toggle-detail]').forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest('a')) return; // a link inside the memo must not fold it
      const open = el.closest('.check-item').classList.toggle('open');
      if (open) openItems.add(el.dataset.toggleDetail);
      else openItems.delete(el.dataset.toggleDetail);
    };
  });
  panel.querySelectorAll('[data-del-sched]').forEach((btn) => {
    btn.onclick = () => {
      if (!confirm('삭제 시 되돌릴 수 없습니다. 삭제할까요?')) return;
      edit('schedule', (list) => list.filter((s) => s._id !== btn.dataset.delSched));
    };
  });
  panel.querySelector('#btnAddSchedule').onclick = () => {
    document.getElementById('sf-day').value = String(activeDay);
    openModal('scheduleModal');
  };
  panel.querySelector('#btnAddExpFromDay').onclick = () => {
    document.getElementById('ef-day').value = String(activeDay);
    openModal('expenseModal');
  };
}

function openPlaceSheet(item, kind) {
  const body = document.getElementById('sheetBody');
  body.innerHTML = `
    ${item.photo ? `<img class="sheet-img" src="${item.photo}" alt="${item.name}" referrerpolicy="no-referrer">` : ''}
    <h2 style="font-size:20px;font-weight:800">${item.name}${item.starred ? ' ⭐' : ''}</h2>
    ${item.subtitle ? `<p style="margin-top:4px;font-size:13px;color:var(--text-sub)">${item.subtitle}</p>` : ''}
    <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">
      ${(item.badges || []).map((b) => `<span class="ci-tag">${b}</span>`).join('')}
      ${item.rating ? `<span class="ci-tag">${item.rating}</span>` : ''}
    </div>
    ${item.facts?.length ? `<dl class="sheet-facts">${item.facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}
    ${item.desc ? `<p style="margin-top:14px;font-size:13.5px;line-height:1.7;color:var(--text-sub)">${item.desc}</p>` : ''}
    <div class="sheet-actions">
      ${item.mapUrl ? `<a class="btn-primary" href="${item.mapUrl}" target="_blank" rel="noopener">지도에서 보기 ↗</a>` : ''}
      ${tripData.meta.tmap ? tmapLink(item.name, item, 'btn-ghost') : ''}
      ${item.raw ? '<button type="button" class="btn-ghost" id="sheetDel">삭제</button>' : ''}
    </div>
  `;
  const del = body.querySelector('#sheetDel');
  if (del) {
    del.onclick = () => {
      if (!confirm('삭제 시 되돌릴 수 없습니다. 삭제할까요?')) return;
      closeModal('sheetModal');
      edit(kind, removeEntry(item.raw));
    };
  }
  const sheetImg = body.querySelector('.sheet-img');
  if (sheetImg) {
    sheetImg.addEventListener('error', () => { sheetImg.style.display = 'none'; });
  }
  openModal('sheetModal');
}

function renderPlacePanel(kind) {
  const isFood = kind === 'food';
  const isSpot = kind === 'spot';
  const panel = document.getElementById(isFood ? 'panel-food' : isSpot ? 'panel-spot' : 'panel-cafe');
  const areas = tripData.places?.areas || [];
  const staticList = isFood
    ? tripData.places?.restaurants || []
    : isSpot
      ? tripData.places?.sights || []
      : tripData.places?.cafes || [];
  const customList = isSpot
    ? []
    : (isFood ? state.food : state.cafe).map((c, i) => toPlace(c, kind, i, tripData));
  const baseList = [...staticList, ...customList];
  const curArea = isFood ? foodArea : isSpot ? spotArea : cafeArea;
  const fallbackEmoji = isFood ? '🍜' : isSpot ? '🏛️' : '☕';

  const menus = isFood ? [...new Set(baseList.map((x) => x.menu).filter(Boolean))] : [];
  const filtered = baseList.filter(
    (x) =>
      (curArea === 'all' || x.area === curArea) &&
      (!isFood || foodMenu === 'all' || x.menu === foodMenu)
  );

  panel.innerHTML = `
    ${
      isSpot
        ? ''
        : `<div class="toolbar add-bar"><button type="button" class="btn-primary" data-add-place>+ ${isFood ? '맛집' : '카페'} 추가</button></div>`
    }
    <div class="chip-row">
      <button type="button" class="fchip${curArea === 'all' ? ' active' : ''}" data-area="all">전체 (${baseList.length})</button>
      ${areas
        .map((a) => {
          const cnt = baseList.filter((x) => x.area === a.id).length;
          return `<button type="button" class="fchip${curArea === a.id ? ' active' : ''}" data-area="${a.id}">${a.label} (${cnt})</button>`;
        })
        .join('')}
    </div>
    ${
      menus.length
        ? `<div class="chip-row" style="margin-top:8px">
            <button type="button" class="fchip${foodMenu === 'all' ? ' active' : ''}" data-menu="all">메뉴 전체</button>
            ${menus.map((m) => `<button type="button" class="fchip${foodMenu === m ? ' active' : ''}" data-menu="${esc(m)}">${esc(m)}</button>`).join('')}
          </div>`
        : ''
    }

    <div class="tile-grid">
      ${
        filtered.length
          ? filtered
              .map(
                (it) => `<div class="tile-card" data-place-id="${it.id}">
                  <div class="tile-img">
                    ${
                      it.photo
                        ? `<img src="${it.photo}" alt="${it.name}" loading="lazy" referrerpolicy="no-referrer">`
                        : `<div class="tile-noimg">${fallbackEmoji}</div>`
                    }
                    ${it.starred ? '<span class="tile-star">⭐ 별표</span>' : ''}
                  </div>
                  <div class="tile-body">
                    <div class="tile-name">${it.name}</div>
                    ${it.subtitle ? `<div class="tile-sub">${it.subtitle}</div>` : ''}
                    <div class="tile-badges">
                      ${(it.badges || []).slice(0, 3).map((b) => `<span>${b}</span>`).join('')}
                      ${it.rating ? `<span>${it.rating}</span>` : ''}
                    </div>
                  </div>
                </div>`
              )
              .join('')
          : '<div class="empty-msg">해당 조건의 장소가 없습니다.</div>'
      }
    </div>
  `;

  panel.querySelectorAll('.tile-img img').forEach((img) => {
    const swap = () => {
      const box = document.createElement('div');
      box.className = 'tile-noimg';
      box.textContent = fallbackEmoji;
      img.replaceWith(box);
    };
    img.addEventListener('error', swap, { once: true });
    if (img.complete && img.naturalWidth === 0) swap();
  });
  panel.querySelectorAll('[data-area]').forEach((b) => {
    b.onclick = () => {
      if (isFood) foodArea = b.dataset.area;
      else if (isSpot) spotArea = b.dataset.area;
      else cafeArea = b.dataset.area;
      renderPlacePanel(kind);
    };
  });
  panel.querySelectorAll('[data-menu]').forEach((b) => {
    b.onclick = () => {
      foodMenu = b.dataset.menu;
      renderPlacePanel(kind);
    };
  });
  const addBtn = panel.querySelector('[data-add-place]');
  if (addBtn) addBtn.onclick = () => openPlaceForm(kind);
  panel.querySelectorAll('[data-place-id]').forEach((card) => {
    card.onclick = () => {
      const target = baseList.find((x) => x.id === card.dataset.placeId);
      if (target) openPlaceSheet(target, kind);
    };
  });
}

function renderHotelPanel() {
  const panel = document.getElementById('panel-hotel');
  // Stays added by hand on the earlier pages live in the cloud, not in the JSON
  const added = state.hotel.map((h) => ({
    raw: h,
    name: esc(h.name || '추가 숙소'),
    status: '직접 추가',
    note: esc(h.type),
    specs: Object.fromEntries(
      [['지역', h.region], ['체크인', h.cin], ['체크아웃', h.cout], ['숙박', h.nights], ['요금', priceText(h.price, tripData)]]
        .filter(([, v]) => v)
        .map(([k, v]) => [k, esc(v)])
    ),
    url: safeUrl(h.map),
  }));
  const stays = [...(tripData.stays || []), ...added];
  panel.innerHTML = `
    <div class="toolbar add-bar"><button type="button" class="btn-primary" data-add-place>+ 숙소 추가</button></div>
    ${stays.length ? '' : '<div class="empty-msg">등록된 숙소가 없습니다.</div>'}
    <div class="stay-grid">
      ${stays
        .map(
          (s) => `<div class="stay-card">
            <div class="stay-top">
              <h3>${s.name}</h3>
              ${s.status ? `<span class="stay-badge">${s.status}</span>` : ''}
            </div>
            ${s.note ? `<p class="stay-note">${s.note}</p>` : ''}
            <div class="stay-specs">
              ${Object.entries(s.specs || {})
                .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`)
                .join('')}
            </div>
            <div class="sheet-actions">
              ${s.url ? `<a class="btn-ghost" href="${s.url}" target="_blank" rel="noopener">숙소 링크 ↗</a>` : ''}
              ${tripData.meta.tmap ? tmapLink(s.name, s, 'btn-ghost') : ''}
              ${s.raw ? `<button type="button" class="btn-ghost" data-del-stay="${state.hotel.indexOf(s.raw)}">삭제</button>` : ''}
            </div>
          </div>`
        )
        .join('')}
    </div>
  `;
  panel.querySelector('[data-add-place]').onclick = () => openPlaceForm('hotel');
  panel.querySelectorAll('[data-del-stay]').forEach((btn) => {
    const { raw } = added[Number(btn.dataset.delStay)];
    btn.onclick = () => {
      if (!confirm('삭제 시 되돌릴 수 없습니다. 삭제할까요?')) return;
      edit('hotel', removeEntry(raw));
    };
  });
}

function renderInfoPanel() {
  const panel = document.getElementById('panel-info');
  const tips = tripData.tips || [];
  panel.innerHTML = `
    <div class="backup-box">
      <div><b>직접 입력한 데이터 백업</b><p>추가한 일정·장소·숙소와 사용경비를 JSON 파일로 내려받습니다. 불러오기는 없는 항목만 더합니다.</p></div>
      <div class="chip-row">
        <button type="button" class="btn-ghost" id="btnExport">⬇ 내보내기</button>
        <label class="btn-ghost">⬆ 불러오기<input type="file" id="importFile" accept="application/json,.json" hidden></label>
      </div>
    </div>
    ${tips.length ? '' : '<div class="empty-msg">등록된 여행 정보가 없습니다.</div>'}
    <div class="info-grid">
      ${tips
        .map(
          (t) => `<div class="info-card">
            <h3>${t.title}</h3>
            ${
              t.table && t.table.length
                ? `<table>${t.table
                    .map((row, idx) =>
                      `<tr>${row.map((c) => (idx === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`
                    )
                    .join('')}</table>`
                : ''
            }
            ${t.items && t.items.length ? `<ul>${t.items.map((i) => `<li>${i}</li>`).join('')}</ul>` : ''}
          </div>`
        )
        .join('')}
    </div>
  `;
  wireBackup();
}

function wireBackup() {
  document.getElementById('btnExport').onclick = () => {
    // Before the first cloud read the lists are still placeholders, and the file would silently miss entries
    if (!fbSync.isLoaded()) {
      showToast('클라우드 데이터를 불러온 뒤 다시 눌러 주세요');
      return;
    }
    exportJson(tripData, state);
  };
  document.getElementById('importFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!fbSync.isLoaded()) {
      showToast('클라우드 데이터를 불러온 뒤 다시 시도해 주세요');
      return;
    }
    try {
      const parts = await readImport(file, tripData, state);
      const total = parts.reduce((s, p) => s + p.added, 0);
      if (!total) {
        showToast('새로 더할 항목이 없습니다');
        return;
      }
      if (!confirm(`지금 없는 항목 ${total}건을 더할까요? 기존 항목은 바뀌지 않습니다.`)) return;
      parts.forEach((p) => edit(p.key, mergeList(p.incoming)));
    } catch (err) {
      showToast(err instanceof SyntaxError ? 'JSON 파일을 읽지 못했습니다' : err.message);
    }
  };
}

function openPlaceForm(kind) {
  document.getElementById('placeTitle').textContent = KINDS[kind].title;
  const form = document.getElementById('placeForm');
  form.dataset.kind = kind;
  document.getElementById('placeFields').innerHTML = placeFormHtml(kind, tripData);
  const area = kind === 'food' ? foodArea : cafeArea;
  const region = document.getElementById('pf-region');
  if (kind !== 'hotel' && area !== 'all') region.value = area;
  openModal('placeModal');
}

function wireAiFill() {
  const path = tripData.meta.askContextPath;
  if (!path) return;
  const common = { path, localCode: tripData.meta.currency?.code || 'KRW', openModal, closeModal };
  const byId = (map) => () =>
    Object.fromEntries(Object.entries(map).map(([k, id]) => [k, document.getElementById(id)]));
  mountAiFill({
    ...common,
    form: document.getElementById('expenseForm'),
    target: () => 'expense',
    getFields: byId({ title: 'ef-title', category: 'ef-cat', day: 'ef-day', currency: 'ef-cur', amount: 'ef-amt' }),
  });
  mountAiFill({
    ...common,
    form: document.getElementById('scheduleForm'),
    target: () => 'schedule',
    getFields: byId({ day: 'sf-day', time: 'sf-time', title: 'sf-title', desc: 'sf-desc' }),
  });
  const placeForm = document.getElementById('placeForm');
  mountAiFill({
    ...common,
    form: placeForm,
    target: () => placeForm.dataset.kind,
    getFields: () => Object.fromEntries([...placeForm.querySelectorAll('[data-f]')].map((el) => [el.dataset.f, el])),
  });
}

function renderSpend() {
  renderSpendPanel({
    container: document.getElementById('panel-spend'),
    tripData,
    expenses: state.localExpense,
    rateInfo,
    filterDay: spFilterDay,
    filterCat: spFilterCat,
    onFilterDay: (d) => {
      spFilterDay = d;
      renderSpend();
    },
    onFilterCat: (c) => {
      spFilterCat = c;
      renderSpend();
    },
    onAddClick: () => openModal('expenseModal'),
    onDelete: (id) => {
      if (!confirm('삭제 시 되돌릴 수 없습니다. 삭제할까요?')) return;
      edit('localExpense', (list) => list.filter((e) => e._id !== id));
    },
  });
  // Only next to the real cloud list, so the two can be compared
  if (fbSync.isLoaded()) {
    mountOldTaichung({
      container: document.getElementById('panel-spend'),
      tripData,
      expenses: state.localExpense,
      onAdd: (items) => edit('localExpense', (list) => items.reduce((l, it) => addItem(it)(l), list)),
    });
  }
}

function renderAll() {
  renderHero();
  renderSchedule();
  renderPlacePanel('food');
  renderPlacePanel('cafe');
  if (tripData.places?.sights?.length) renderPlacePanel('spot');
  renderHotelPanel();
  renderSpend();
  renderInfoPanel();
}

// Every change goes through here; the sync layer re-applies it on top of the latest cloud data
function edit(key, apply) {
  if (fbSync.isLocked()) {
    showToast(LOGIN_FIRST);
    renderAll(); // put a ticked checkbox back
    return;
  }
  fbSync.edit(key, apply);
  if (!fbSync.canSave()) showToast('클라우드에 연결되지 않아 저장되지 않습니다');
}

// Adding is safe to re-apply: an item that is already there is not added twice
const addItem = (item) => (list) => (list.some((x) => x._id === item._id) ? list : [...list, item]);

const LOGIN_FIRST = '로그인한 뒤에 저장할 수 있습니다';
const SAVING_FORMS = ['expenseModal', 'scheduleModal', 'placeModal'];

function openModal(id) {
  if (SAVING_FORMS.includes(id) && fbSync.isLocked()) {
    showToast(LOGIN_FIRST);
    return;
  }
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (!el || el.hidden) return;
  el.hidden = true;
  el.dispatchEvent(new CustomEvent('modal-close'));
}

function wireControls() {
  document.querySelectorAll('#mainTabs .nav-tab').forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      document.querySelectorAll('#mainTabs .nav-tab').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + activeTab));
      if (activeTab === 'schedule') mapMgr.invalidateAll();
    };
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.onclick = () => closeModal(btn.dataset.close);
  });
  document.querySelectorAll('.modal-backdrop').forEach((bg) => {
    bg.onclick = (e) => {
      if (e.target === bg) closeModal(bg.id);
    };
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const top = [...document.querySelectorAll('.modal-backdrop:not([hidden])')].pop();
    if (top) closeModal(top.id);
  });

  // Populate day/currency selects
  const dayOpts = (tripData.days || []).map((d) => `<option value="${d.day}">DAY ${d.day} (${d.dateLabel || d.date})</option>`).join('');
  document.getElementById('ef-day').innerHTML = `<option value="pre">사전결제</option>${dayOpts}`;
  document.getElementById('sf-day').innerHTML = dayOpts;

  const localCode = tripData.meta.currency?.code || 'KRW';
  document.getElementById('ef-cur').innerHTML =
    localCode === 'KRW'
      ? '<option value="KRW">KRW (원)</option>'
      : `<option value="${localCode}">${localCode}</option><option value="KRW">KRW (원)</option>`;

  document.getElementById('expenseForm').onsubmit = (e) => {
    e.preventDefault();
    const cur = document.getElementById('ef-cur').value;
    const item = {
      _id: 'exp_' + Date.now(),
      day: document.getElementById('ef-day').value,
      cat: document.getElementById('ef-cat').value,
      title: document.getElementById('ef-title').value.trim(),
      amt: String(Number(document.getElementById('ef-amt').value) || 0),
      cur,
      rate: cur === 'KRW' ? 1 : rateInfo.rate,
      rateDate: rateInfo.date || new Date().toISOString().slice(0, 10),
    };
    e.target.reset();
    closeModal('expenseModal');
    edit('localExpense', addItem(item));
  };

  document.getElementById('placeForm').onsubmit = (e) => {
    e.preventDefault();
    const { kind } = e.target.dataset;
    const item = readPlaceForm(e.target, kind);
    if (!item.name) return;
    closeModal('placeModal');
    edit(kind, addItem(item));
  };

  document.getElementById('scheduleForm').onsubmit = (e) => {
    e.preventDefault();
    const day = Number(document.getElementById('sf-day').value);
    const item = {
      _id: 'sch_' + Date.now(),
      day,
      time: document.getElementById('sf-time').value.trim(),
      title: document.getElementById('sf-title').value.trim(),
      desc: document.getElementById('sf-desc').value.trim(),
    };
    e.target.reset();
    closeModal('scheduleModal');
    activeDay = day;
    edit('schedule', addItem(item));
  };
}

async function boot() {
  try {
    const res = await fetch(`./data/trips/${encodeURIComponent(tripId)}.json`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    tripData = await res.json();
  } catch (err) {
    document.getElementById('heroTitle').textContent = '여행 데이터를 찾을 수 없습니다';
    document.getElementById('heroSub').textContent = `data/trips/${tripId}.json 로드 실패 (${err.message})`;
    return;
  }

  // Initial local state from budget prepaid before Firebase arrives
  if (tripData.budget?.prepaid?.length) {
    state.localExpense = tripData.budget.prepaid.map((p, i) => ({ _id: 'pre_' + i, ...p }));
  }

  const cur = tripData.meta.currency;
  rateInfo = await fetchExchangeRate(cur, `${tripId}_rate`);
  document.getElementById('footerRate').textContent =
    cur && cur.code !== 'KRW'
      ? `1 ${cur.code} ≈ ${rateInfo.rate.toFixed(4)}원 (${rateInfo.src}${rateInfo.date ? ' ' + rateInfo.date : ''})`
      : '기준 통화: KRW (원)';

  fbSync = createFirebaseSync({
    tripData,
    initialState: state,
    getRate: () => rateInfo.rate,
    onState: (next) => {
      // The cloud echoes our own saves back; skip identical data to avoid redrawing the map
      if (rendered && JSON.stringify(next) === JSON.stringify(state)) return;
      rendered = fbSync.isLoaded();
      state = next;
      renderAll();
    },
    onStatus: setSyncStatus,
    onSaved: () => showToast('클라우드에 저장되었습니다'),
  });
  wireControls();
  wireAiFill();
  renderAll();
  const auth = createAuth({
    button: document.getElementById('authBtn'),
    onMessage: showToast,
    onUser: (u) => {
      user = u;
      fbSync.start();
    },
  });
  document.getElementById('lockBtn').onclick = auth.signIn;
}

boot();
