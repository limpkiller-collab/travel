// Add form for food / cafe / stays. Field names match the earlier pages, which share the same cloud data.
import { esc } from './util.js?v=1';

const BADGES = {
  'badge-must': '📅 일정 포함',
  'badge-michelin': '미쉐린',
  'badge-local': '로컬',
  'badge-street': '길거리',
  'badge-market': '시장',
  'badge-dessert': '디저트',
  'badge-tourist': '여행자용',
  'badge-backup': '예비',
  'badge-view': '뷰 맛집',
  'badge-cafe-type': '특색',
  'badge-blackpork': '흑돼지',
  'badge-dog': '🐕 애견동반',
};
const FOOD = ['local', 'must', 'michelin', 'street', 'market', 'dessert', 'tourist', 'backup', 'view'];
const CAFE = ['local', 'must', 'view', 'dessert', 'cafe-type', 'backup'];
const KOREA_ONLY = { food: ['blackpork', 'dog'], cafe: ['dog'] };

export const KINDS = {
  food: { title: '🍜 맛집 추가', name: '식당 이름' },
  cafe: { title: '☕ 카페 추가', name: '카페 이름' },
  hotel: { title: '🏨 숙소 추가', name: '숙소 이름' },
};

export const badgeLabel = (b) => BADGES[b] || '';

export function priceText(price, tripData) {
  const raw = String(price ?? '').trim();
  const n = Number(raw.replace(/,/g, ''));
  if (!raw || Number.isNaN(n)) return raw;
  const code = tripData.meta.currency?.code || 'KRW';
  return code === 'KRW' ? `${n.toLocaleString()}원` : `${n.toLocaleString()} ${code}`;
}

// One custom entry from the cloud -> the shape the place tiles use
export function toPlace(c, kind, i, tripData) {
  return {
    id: c._id || `custom-${kind}-${i}`,
    raw: c,
    name: esc(c.name || c.title || '추가 장소'),
    subtitle: esc(c.sub || c.reco || c.menu || ''),
    area: c.region || c.area || 'all',
    menu: c.menu || '',
    starred: Boolean(c.starred),
    badges: [badgeLabel(c.badge), '직접 추가'].filter(Boolean),
    rating: esc(c.rating || ''),
    photo: /^https?:\/\//i.test(c.photo || '') ? esc(c.photo) : '',
    desc: esc(c.desc || c.note || ''),
    facts: [
      ['추천', c.reco],
      ['가격', priceText(c.price, tripData)],
      ['주소·시간', c.addr],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => [k, esc(v)]),
    mapUrl: /^https?:\/\//i.test(c.map || c.link || c.mapUrl || '') ? esc(c.map || c.link || c.mapUrl) : '',
  };
}

// Entries from the earlier pages always have _id; fall back to content for any that do not
export const removeEntry = (raw) => {
  const key = JSON.stringify(raw);
  return (list) => list.filter((x) => (raw._id ? x._id !== raw._id : JSON.stringify(x) !== key));
};

const row = (label, field) => `<div class="form-row"><label>${label}</label>${field}</div>`;
const two = (a, b) => `<div class="form-row two-col"><div><label>${a[0]}</label>${a[1]}</div><div><label>${b[0]}</label>${b[1]}</div></div>`;
const input = (f, attrs = '') => `<input id="pf-${f}" data-f="${f}" type="text" ${attrs}>`;
const select = (f, opts) =>
  `<select id="pf-${f}" data-f="${f}">${opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`;

export function placeFormHtml(kind, tripData) {
  const code = tripData.meta.currency?.code || 'KRW';
  const unit = code === 'KRW' ? '원' : code;
  const name = row(`${KINDS[kind].name} *`, input('name', 'required maxlength="80"'));
  const map = row('지도·링크 주소', `<input id="pf-map" data-f="map" type="url" placeholder="https://">`);
  if (kind === 'hotel') {
    return (
      name +
      two(['유형', select('type', ['호텔', '홈스테이', '아파트', '게스트하우스'].map((x) => [x, x]))], ['지역', input('region')]) +
      two(['체크인', input('cin', 'placeholder="예: 12.02 15:00"')], ['체크아웃', input('cout', 'placeholder="예: 12.04 11:00"')]) +
      two(
        ['숙박 수', '<input id="pf-nights" data-f="nights" type="number" min="1" value="1">'],
        [`총 금액 (${unit})`, input('price', 'inputmode="numeric"')]
      ) +
      map
    );
  }
  const areas = (tripData.places?.areas || []).map((a) => [a.id, a.label]);
  const keys = [...(kind === 'food' ? FOOD : CAFE), ...(code === 'KRW' ? KOREA_ONLY[kind] : [])];
  const badges = keys.map((k) => [`badge-${k}`, BADGES[`badge-${k}`]]);
  const menus =
    kind === 'food' ? [...new Set((tripData.places?.restaurants || []).map((x) => x.menu).filter(Boolean))] : [];
  return (
    name +
    two(['지역', select('region', areas.length ? areas : [['all', '전체']])], ['유형', select('badge', badges)]) +
    (menus.length ? row('메뉴 분류', select('menu', menus.map((m) => [m, m]))) : '') +
    row('메모', '<textarea id="pf-desc" data-f="desc" rows="2"></textarea>') +
    two(['추천 메뉴', input('reco')], [`가격 (${unit})`, input('price', 'inputmode="numeric"')]) +
    row('주소·영업시간', input('addr')) +
    map
  );
}

export function readPlaceForm(form, kind) {
  const item = { _id: `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
  form.querySelectorAll('[data-f]').forEach((el) => {
    item[el.dataset.f] = el.value.trim();
  });
  return item;
}
