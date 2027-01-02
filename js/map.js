// D3 + TopoJSON 4-color world map with city pins & visit counts
import { tripStatus } from './stats.js';

export const MAP_COLORS = {
  visitedOverseas: { fill: 'var(--map-overseas)', stroke: '#34d399', pin: '#059669', label: '다녀온 해외' },
  visitedDomestic: { fill: 'var(--map-domestic)', stroke: '#38bdf8', pin: '#0ea5e9', label: '다녀온 국내' },
  planned: { fill: 'var(--map-planned)', stroke: '#60a5fa', pin: '#2563eb', label: '예정' },
  wish: { fill: 'var(--map-wish)', stroke: '#fbbf24', pin: '#d97706', label: '가고 싶음' },
  empty: { fill: 'var(--map-empty)', stroke: 'var(--map-line)' },
};

const padIso = (id) => String(id).padStart(3, '0');

export function createMapController({ boxEl, tipEl, legendEl, summaryEl, onSelectTrip, onSelectWish }) {
  let mapReady = false;
  let countryLayer = null;
  let pinLayer = null;
  let projection = null;
  let latestArgs = null;

  function init() {
    if (typeof window.d3 === 'undefined' || typeof window.topojson === 'undefined') {
      const sec = boxEl.closest('.map-sec');
      if (sec) sec.style.display = 'none';
      return;
    }
    const W = 920;
    const H = 430;
    const svg = window.d3
      .select(boxEl)
      .insert('svg', ':first-child')
      .attr('viewBox', `0 0 ${W} ${H}`)
      .attr('preserveAspectRatio', 'xMidYMid meet');

    projection = window.d3
      .geoNaturalEarth1()
      .center([65, 22])
      .scale(265)
      .translate([W / 2, H / 2]);
    const path = window.d3.geoPath(projection);

    fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json')
      .then((r) => r.json())
      .then((world) => {
        const countries = window.topojson.feature(world, world.objects.countries).features;
        countryLayer = svg.append('g').attr('class', 'countries');
        countryLayer
          .selectAll('path')
          .data(countries)
          .join('path')
          .attr('class', 'country-poly')
          .attr('data-iso', (d) => padIso(d.id))
          .attr('d', path)
          .attr('fill', MAP_COLORS.empty.fill)
          .attr('stroke', MAP_COLORS.empty.stroke)
          .attr('stroke-width', 0.5);

        pinLayer = svg.append('g').attr('class', 'pins');
        mapReady = true;
        if (latestArgs) update(latestArgs);
      })
      .catch(() => {
        const sec = boxEl.closest('.map-sec');
        if (sec) sec.style.display = 'none';
      });

    legendEl.innerHTML = [
      MAP_COLORS.visitedOverseas,
      MAP_COLORS.visitedDomestic,
      MAP_COLORS.planned,
      MAP_COLORS.wish,
    ]
      .map((c) => `<span><i style="background:${c.pin}"></i>${c.label}</span>`)
      .join('');
  }

  function showTip(x, y, html) {
    const svgEl = boxEl.querySelector('svg');
    if (!svgEl) return;
    const pt = svgEl.createSVGPoint();
    pt.x = x;
    pt.y = y;
    const sp = pt.matrixTransform(svgEl.getScreenCTM());
    const bp = boxEl.getBoundingClientRect();
    tipEl.style.left = sp.x - bp.x + 'px';
    tipEl.style.top = sp.y - bp.y + 'px';
    tipEl.innerHTML = html;
    tipEl.style.opacity = 1;
  }

  function hideTip() {
    tipEl.style.opacity = 0;
  }

  function scrollFlash(elId) {
    const row = document.getElementById(elId);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 1600);
  }

  function update(args) {
    latestArgs = args;
    const { allTrips, selTrips, wishlist, summary, today } = args;

    if (summaryEl && summary) {
      const wishCnt = wishlist.filter((w) => w.status === '위시').length;
      const planCnt =
        allTrips.filter((t) => tripStatus(t, today).k === 'up').length +
        wishlist.filter((w) => w.status === '예정').length;
      summaryEl.innerHTML = `해외 <b>${summary.overseasCountryCount}</b>개국 · 국내 <b>${summary.domesticCityCount}</b>도시 · 예정 <b>${planCnt}</b> · 가고 싶음 <b>${wishCnt}</b>`;
    }

    if (!mapReady || !countryLayer || !pinLayer) return;

    const selIds = new Set(selTrips.map((t) => t.id));

    // Build ISO country state map
    const countryInfo = new Map();
    const ensure = (iso, name) => {
      const key = padIso(iso);
      if (!countryInfo.has(key)) {
        countryInfo.set(key, {
          iso: key,
          name: name || '',
          visitedOverseas: [],
          visitedDomestic: [],
          planned: [],
          wish: [],
        });
      }
      const entry = countryInfo.get(key);
      if (name && !entry.name) entry.name = name;
      return entry;
    };

    allTrips.forEach((t) => {
      const st = tripStatus(t, today);
      (t.countries || []).forEach((c) => {
        if (!c.isoNumeric) return;
        const entry = ensure(c.isoNumeric, c.name);
        if (st.k === 'done') {
          if (t.domestic) entry.visitedDomestic.push(t);
          else entry.visitedOverseas.push(t);
        } else {
          entry.planned.push(t);
        }
      });
    });

    wishlist.forEach((w) => {
      if (!w.countryIso) return;
      const entry = ensure(w.countryIso, w.country);
      if (w.status === '예정') entry.planned.push(w);
      else if (w.status === '위시') entry.wish.push(w);
      else if (w.status === '다녀옴') {
        if (w.domestic) entry.visitedDomestic.push(w);
        else entry.visitedOverseas.push(w);
      }
    });

    // Color polygons
    countryLayer
      .selectAll('path.country-poly')
      .each(function (d) {
        const iso = padIso(d.id);
        const info = countryInfo.get(iso);
        const pathSel = window.d3.select(this);
        let style = MAP_COLORS.empty;
        let interactive = false;

        if (info) {
          if (info.visitedDomestic.length) {
            style = MAP_COLORS.visitedDomestic;
            interactive = true;
          } else if (info.visitedOverseas.length) {
            style = MAP_COLORS.visitedOverseas;
            interactive = true;
          } else if (info.planned.length) {
            style = MAP_COLORS.planned;
            interactive = true;
          } else if (info.wish.length) {
            style = MAP_COLORS.wish;
            interactive = true;
          }
        }

        pathSel
          .attr('fill', style.fill)
          .attr('stroke', style.stroke)
          .style('cursor', interactive ? 'pointer' : 'default')
          .on('mouseenter', interactive ? (ev) => {
            const parts = [];
            const vCount = info.visitedOverseas.length + info.visitedDomestic.length;
            if (vCount) parts.push(`다녀옴 ${vCount}회`);
            if (info.planned.length) parts.push(`예정 ${info.planned.length}건`);
            if (info.wish.length) parts.push(`가고 싶음 ${info.wish.length}건`);
            const rect = boxEl.getBoundingClientRect();
            tipEl.style.left = ev.clientX - rect.left + 'px';
            tipEl.style.top = ev.clientY - rect.top + 'px';
            tipEl.innerHTML = `${info.name || iso}<small>${parts.join(' · ')}</small>`;
            tipEl.style.opacity = 1;
          } : null)
          .on('mouseleave', interactive ? hideTip : null)
          .on('click', interactive ? () => {
            const firstTrip =
              info.visitedOverseas[0] ||
              info.visitedDomestic[0] ||
              info.planned.find((x) => x.start);
            if (firstTrip) {
              if (onSelectTrip) onSelectTrip(firstTrip.id);
              else scrollFlash('trip-' + firstTrip.id);
              return;
            }
            const firstWish = info.planned[0] || info.wish[0];
            if (firstWish) {
              if (onSelectWish) onSelectWish(firstWish.id);
              else scrollFlash('wish-' + firstWish.id);
            }
          } : null);
      });

    // Aggregate city pins with visit counts
    const cityClusters = new Map();
    allTrips.forEach((t) => {
      const st = tripStatus(t, today);
      const inFilter = selIds.has(t.id);
      const seenInTrip = new Set();
      (t.cities || []).forEach((c) => {
        const key = (c.city || c.n).trim();
        if (!cityClusters.has(key)) {
          cityClusters.set(key, {
            key,
            label: key,
            coords: c.c,
            visits: 0,
            planned: 0,
            wish: 0,
            domestic: Boolean(t.domestic),
            inFilter: false,
            trips: [],
            wishes: [],
          });
        }
        const cl = cityClusters.get(key);
        if (inFilter) cl.inFilter = true;
        if (!seenInTrip.has(key)) {
          seenInTrip.add(key);
          if (st.k === 'done') cl.visits += 1;
          else cl.planned += 1;
          cl.trips.push(t);
        }
      });
    });

    wishlist.forEach((w) => {
      if (!w.coords) return;
      const key = w.city.trim();
      if (!cityClusters.has(key)) {
        cityClusters.set(key, {
          key,
          label: key,
          coords: w.coords,
          visits: 0,
          planned: 0,
          wish: 0,
          domestic: Boolean(w.domestic),
          inFilter: true,
          trips: [],
          wishes: [],
        });
      }
      const cl = cityClusters.get(key);
      cl.wishes.push(w);
      if (w.status === '예정') cl.planned += 1;
      else if (w.status === '위시') cl.wish += 1;
      else if (w.status === '다녀옴' && cl.visits === 0) cl.visits += 1;
    });

    pinLayer.selectAll('*').remove();

    cityClusters.forEach((cl) => {
      const proj = projection([cl.coords[1], cl.coords[0]]);
      if (!proj) return;
      const [x, y] = proj;
      const color =
        cl.visits > 0
          ? cl.domestic
            ? MAP_COLORS.visitedDomestic.pin
            : MAP_COLORS.visitedOverseas.pin
          : cl.planned > 0
            ? MAP_COLORS.planned.pin
            : MAP_COLORS.wish.pin;

      const isUp = cl.planned > 0;
      const dim = cl.trips.length > 0 && !cl.inFilter;
      const g = pinLayer
        .append('g')
        .attr('class', 'pin' + (dim ? ' dim' : '') + (isUp ? ' up' : ''))
        .attr('transform', `translate(${x},${y})`);

      const r = cl.visits >= 2 ? 6.2 : 4.3;
      g.append('circle')
        .attr('class', 'halo')
        .attr('r', r + 1.4)
        .attr('stroke', color)
        .attr('style', 'transform-origin:center;transform-box:fill-box');
      g.append('circle')
        .attr('class', 'core')
        .attr('r', r)
        .attr('fill', color);

      if (cl.visits >= 2) {
        g.append('text')
          .attr('class', 'pin-cnt')
          .attr('text-anchor', 'middle')
          .attr('dy', '0.35em')
          .text(cl.visits);
      }

      g.on('mouseenter', () => {
        const sub = [];
        if (cl.visits > 0) sub.push(`방문 ${cl.visits}회`);
        if (cl.planned > 0) sub.push(`예정 ${cl.planned}건`);
        if (cl.wish > 0) sub.push('위시리스트');
        const names = cl.trips.map((t) => `${t.title}(’${t.start.slice(2, 4)})`).join(', ');
        showTip(x, y, `${cl.label} · ${sub.join(' · ')}${names ? `<small>${names}</small>` : ''}`);
      })
        .on('mouseleave', hideTip)
        .on('click', () => {
          if (cl.trips.length) {
            const latest = [...cl.trips].sort((a, b) => (a.start < b.start ? 1 : -1))[0];
            if (onSelectTrip) onSelectTrip(latest.id);
            else scrollFlash('trip-' + latest.id);
          } else if (cl.wishes.length) {
            if (onSelectWish) onSelectWish(cl.wishes[0].id);
            else scrollFlash('wish-' + cl.wishes[0].id);
          }
        });
    });
  }

  return { init, update };
}
