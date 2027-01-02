// Escape text typed by hand (or filled by AI) before it goes into innerHTML
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '');

// Tmap app deep link; opens turn-by-turn navigation when Tmap is installed on the phone
export const tmapUrl = (name, p) =>
  `tmap://route?goalname=${encodeURIComponent(name.replace(/\p{Extended_Pictographic}|\uFE0F/gu, '').trim())}&goalx=${p.lng}&goaly=${p.lat}`;
export const tmapLink = (name, p, cls = '') =>
  p && p.lat && p.lng
    ? `<a class="${cls}" href="${esc(tmapUrl(name, p))}" title="휴대폰에 티맵이 설치되어 있으면 바로 길안내">🚘 티맵</a>`
    : '';
