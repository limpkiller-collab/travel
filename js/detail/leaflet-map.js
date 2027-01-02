// Leaflet OSM map renderer per DAY (with numbered markers & polyline)

export function createDayMapManager() {
  const maps = new Map();

  function renderDayMap(containerId, route = []) {
    if (typeof window.L === 'undefined') return;
    const el = document.getElementById(containerId);
    if (!el) return;

    if (maps.has(containerId)) {
      maps.get(containerId).remove();
      maps.delete(containerId);
    }

    if (!route.length) {
      el.style.display = 'none';
      return;
    }

    el.style.display = 'block';
    const map = window.L.map(el, { scrollWheelZoom: false, attributionControl: true });
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const latlngs = [];
    route.forEach((pt, idx) => {
      const ll = [pt.lat, pt.lng];
      latlngs.push(ll);
      window.L.marker(ll, {
        icon: window.L.divIcon({
          className: '',
          html: `<div class="num-pin">${idx + 1}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      })
        .addTo(map)
        .bindPopup(`<b>${idx + 1}. ${pt.name}</b>${pt.note ? `<br><small>${pt.note}</small>` : ''}`);
    });

    if (latlngs.length > 1) {
      window.L.polyline(latlngs, { color: '#FF385C', weight: 2.5, opacity: 0.75, dashArray: '5 6' }).addTo(map);
      map.fitBounds(latlngs, { padding: [26, 26] });
    } else {
      map.setView(latlngs[0], 13);
    }

    maps.set(containerId, map);
    setTimeout(() => {
      // A re-render may already have replaced this map
      if (maps.get(containerId) === map) map.invalidateSize();
    }, 120);
  }

  function invalidateAll() {
    maps.forEach((m) => m.invalidateSize());
  }

  return { renderDayMap, invalidateAll };
}
