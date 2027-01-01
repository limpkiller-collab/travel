// Pure statistics & data-quality engine for Travel Archive

export const REGIONS = ['동남아', '동북아', '유럽', '한국', '미주'];

export const parseDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const daysOf = (t) => Math.round((parseDate(t.end) - parseDate(t.start)) / 86400000) + 1;
export const nightsOf = (t) => Math.max(daysOf(t) - 1, 1);

export const tripStatus = (t, today = new Date()) => {
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!t.start || !t.end) return { k: 'up', label: '예정' };
  const s = parseDate(t.start);
  const e = parseDate(t.end);
  if (e < base) return { k: 'done', label: '다녀옴' };
  if (s > base) return { k: 'up', label: 'D-' + Math.ceil((s - base) / 86400000) };
  return { k: 'up', label: '여행 중' };
};

export const isPartial = (t) =>
  t.dataCompleteness === 'partial' || Boolean(t.expense && t.expense.partial);

export const median = (arr) => {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const mean = (arr) => {
  if (!arr.length) return null;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
};

export const tripCityKeys = (t) => {
  const keys = new Set();
  (t.cities || []).forEach((c) => {
    const k = (c.city || c.n || '').trim();
    if (k) keys.add(k);
  });
  return [...keys];
};

export const tripCountryNames = (t) => {
  const names = new Set();
  (t.countries || []).forEach((c) => {
    const n = (typeof c === 'string' ? c : c.name || '').trim();
    if (n) names.add(n);
  });
  return [...names];
};

export function computeStats(allTrips, selTrips, wishlist = [], today = new Date()) {
  const currentYear = String(today.getFullYear());
  const doneSel = selTrips.filter((t) => tripStatus(t, today).k === 'done');
  const upSel = selTrips.filter((t) => tripStatus(t, today).k === 'up');
  const plannedWish = wishlist.filter((w) => w.status === '예정');

  // ── 4.1 Summary ──
  const totalDays = selTrips.reduce((s, t) => s + daysOf(t), 0);
  const totalSpent = doneSel.reduce((s, t) => s + ((t.expense && t.expense.total) || 0), 0);
  const overseasCountries = new Set();
  const domesticCities = new Set();
  const allCities = new Set();

  doneSel.forEach((t) => {
    const cKeys = tripCityKeys(t);
    cKeys.forEach((c) => allCities.add(c));
    if (t.domestic) {
      cKeys.forEach((c) => domesticCities.add(c));
    } else {
      tripCountryNames(t).forEach((c) => overseasCountries.add(c));
    }
  });

  const thisYearTrips = selTrips.filter((t) => t.start && t.start.slice(0, 4) === currentYear);
  const thisYearDays = thisYearTrips.reduce((s, t) => s + daysOf(t), 0);
  const avgLength = selTrips.length ? totalDays / selTrips.length : 0;

  // ── Data quality filtering (3.2) ──
  const excludedPartial = doneSel
    .filter((t) => isPartial(t))
    .map((t) => ({
      id: t.id,
      title: t.title,
      year: t.start.slice(0, 4),
      note: t.dataNote || (t.expense && t.expense.note) || '부분 기록',
    }));

  const validCostTrips = doneSel.filter(
    (t) => !isPartial(t) && t.expense && Number(t.expense.total) > 0
  );

  // All complete trips globally (for region median used by wishlist estimation)
  const allDone = allTrips.filter((t) => tripStatus(t, today).k === 'done');
  const allValidCostTrips = allDone.filter(
    (t) => !isPartial(t) && t.expense && Number(t.expense.total) > 0
  );

  // ── 4.2 Money ──
  const years = [...new Set(allTrips.map((t) => t.start.slice(0, 4)))].sort();
  const yearlyMoney = years.map((y) => {
    const yt = doneSel.filter((t) => t.start.slice(0, 4) === y);
    const total = yt.reduce((s, t) => s + ((t.expense && t.expense.total) || 0), 0);
    const flight = yt.reduce((s, t) => s + ((t.expense && t.expense.flight) || 0), 0);
    const hotel = yt.reduce((s, t) => s + ((t.expense && t.expense.hotel) || 0), 0);
    const etc = yt.reduce((s, t) => s + ((t.expense && t.expense.etc) || 0), 0);
    const days = yt.reduce((s, t) => s + daysOf(t), 0);
    const count = yt.length;
    const sumParts = flight + hotel + etc;
    return {
      year: y,
      count,
      days,
      avgDays: count ? days / count : 0,
      total,
      flight,
      hotel,
      etc,
      shares:
        sumParts > 0
          ? {
              flight: (flight / sumParts) * 100,
              hotel: (hotel / sumParts) * 100,
              etc: (etc / sumParts) * 100,
            }
          : null,
    };
  });

  // Daily total cost (partial excluded)
  const dailyTotalList = validCostTrips
    .map((t) => ({ t, v: t.expense.total / daysOf(t) }))
    .sort((a, b) => b.v - a.v);

  // Local daily cost excluding flight: (total - flight) / days
  const localDailyList = validCostTrips
    .filter((t) => t.expense.flight != null)
    .map((t) => ({ t, v: (t.expense.total - (t.expense.flight || 0)) / daysOf(t) }))
    .filter((o) => o.v > 0)
    .sort((a, b) => b.v - a.v);

  // Hotel per night: hotel / nights (exclude partial, null, 0)
  const hotelNightList = validCostTrips
    .filter((t) => t.expense.hotel != null && t.expense.hotel > 0)
    .map((t) => ({ t, v: t.expense.hotel / nightsOf(t) }))
    .sort((a, b) => b.v - a.v);

  // Region daily medians (on selected scope AND global scope for wishlist)
  const calcRegionMedians = (pool) =>
    REGIONS.map((region) => {
      const rTrips = pool.filter((t) => t.region === region);
      const n = rTrips.length;
      if (n <= 2) {
        return { region, n, insufficient: true, medianDaily: null, medianLocalDaily: null };
      }
      const dailyVals = rTrips.map((t) => t.expense.total / daysOf(t));
      const localVals = rTrips
        .filter((t) => t.expense.flight != null)
        .map((t) => (t.expense.total - (t.expense.flight || 0)) / daysOf(t));
      return {
        region,
        n,
        insufficient: false,
        medianDaily: median(dailyVals),
        medianLocalDaily: localVals.length > 2 ? median(localVals) : null,
      };
    });

  const regionMedians = calcRegionMedians(validCostTrips);
  const globalRegionMedians = calcRegionMedians(allValidCostTrips);
  const globalRegionMedianMap = Object.fromEntries(
    globalRegionMedians.map((r) => [r.region, r])
  );

  // Extremes (partial excluded)
  const mostExpensive = validCostTrips.length
    ? [...validCostTrips].sort((a, b) => b.expense.total - a.expense.total)[0]
    : null;
  const highestDaily = dailyTotalList[0] || null;
  const lowestDaily = dailyTotalList.length ? dailyTotalList[dailyTotalList.length - 1] : null;

  // ── 4.3 Time ──
  const monthlyDist = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const trips = doneSel.filter((t) => Number(t.start.slice(5, 7)) === m);
    return { month: m, count: trips.length, trips };
  });

  const chronoDone = [...doneSel].sort((a, b) => (a.start < b.start ? -1 : 1));
  const gaps = [];
  for (let i = 1; i < chronoDone.length; i++) {
    const prev = chronoDone[i - 1];
    const curr = chronoDone[i];
    const gapDays = Math.round((parseDate(curr.start) - parseDate(prev.end)) / 86400000);
    if (gapDays >= 0) {
      gaps.push({ days: gapDays, from: prev, to: curr });
    }
  }
  const avgGap = mean(gaps.map((g) => g.days));
  const medianGap = median(gaps.map((g) => g.days));
  const longestGap = gaps.length ? [...gaps].sort((a, b) => b.days - a.days)[0] : null;

  const byLength = [...doneSel].sort((a, b) => daysOf(b) - daysOf(a));
  const longestTrip = byLength[0] || null;
  const shortestTrip = byLength.length ? byLength[byLength.length - 1] : null;

  // ── 4.4 Place ──
  const regionDist = REGIONS.map((region) => ({
    region,
    count: doneSel.filter((t) => t.region === region).length,
    wishCount: wishlist.filter((w) => w.region === region && w.status !== '다녀옴').length,
  }));

  const countryMap = new Map();
  const cityMap = new Map();
  doneSel.forEach((t) => {
    tripCountryNames(t).forEach((name) => {
      if (!countryMap.has(name)) countryMap.set(name, { name, count: 0, domestic: Boolean(t.domestic), trips: [] });
      const entry = countryMap.get(name);
      entry.count += 1;
      entry.trips.push(t);
    });
    tripCityKeys(t).forEach((city) => {
      if (!cityMap.has(city)) cityMap.set(city, { city, count: 0, region: t.region, domestic: Boolean(t.domestic), trips: [] });
      const entry = cityMap.get(city);
      entry.count += 1;
      entry.trips.push(t);
    });
  });

  const countryRanking = [...countryMap.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
  const cityRanking = [...cityMap.values()].sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, 'ko'));

  // New vs Revisit city trend by year (always computed chronologically on allDone, filtered to sel years)
  const seenCitiesBefore = new Set();
  const newVsRevisitByYear = [];
  const allChrono = [...allDone].sort((a, b) => (a.start < b.start ? -1 : 1));
  const byYearAll = new Map();
  allChrono.forEach((t) => {
    const y = t.start.slice(0, 4);
    if (!byYearAll.has(y)) byYearAll.set(y, []);
    byYearAll.get(y).push(t);
  });
  const selIdSet = new Set(doneSel.map((t) => t.id));
  years.forEach((y) => {
    const list = byYearAll.get(y) || [];
    let fresh = 0;
    let revisit = 0;
    list.forEach((t) => {
      const cKeys = tripCityKeys(t);
      const counted = selIdSet.has(t.id);
      cKeys.forEach((c) => {
        if (seenCitiesBefore.has(c)) {
          if (counted) revisit += 1;
        } else {
          if (counted) fresh += 1;
          seenCitiesBefore.add(c);
        }
      });
    });
    if (fresh + revisit > 0) {
      newVsRevisitByYear.push({
        year: y,
        fresh,
        revisit,
        total: fresh + revisit,
        freshPct: Math.round((fresh / (fresh + revisit)) * 100),
        revisitPct: Math.round((revisit / (fresh + revisit)) * 100),
      });
    }
  });

  // ── 4.5 Taste (auto-activates when satisfaction is populated) ──
  const ratedTrips = doneSel.filter((t) => t.satisfaction != null && Number(t.satisfaction) > 0);
  const revisitYesTrips = doneSel.filter((t) => t.revisitIntent === '다시 감');
  const placeStyleTrips = doneSel
    .filter((t) => t.places && Object.keys(t.places).length > 0)
    .map((t) => {
      const p = t.places;
      const food = p['맛집'] || 0;
      const cafe = p['카페'] || 0;
      const sight = p['관광'] || 0;
      const totalSpots = food + cafe + sight;
      const days = daysOf(t);
      return {
        t,
        totalSpots,
        spotsPerDay: totalSpots / days,
        foodShare: totalSpots > 0 ? (food / totalSpots) * 100 : 0,
      };
    });

  return {
    summary: {
      totalTrips: selTrips.length,
      doneCount: doneSel.length,
      upcomingCount: upSel.length + plannedWish.length,
      totalDays,
      totalSpent,
      overseasCountryCount: overseasCountries.size,
      domesticCityCount: domesticCities.size,
      totalCityCount: allCities.size,
      currentYear,
      thisYearCount: thisYearTrips.length,
      thisYearDays,
      avgLength,
    },
    quality: {
      excludedPartial,
      validCostCount: validCostTrips.length,
      totalDoneCount: doneSel.length,
    },
    money: {
      yearlyMoney,
      dailyTotalList,
      dailyTotalMedian: median(dailyTotalList.map((o) => o.v)),
      dailyTotalMean: mean(dailyTotalList.map((o) => o.v)),
      localDailyList,
      localDailyMedian: median(localDailyList.map((o) => o.v)),
      localDailyMean: mean(localDailyList.map((o) => o.v)),
      hotelNightList,
      hotelNightMedian: median(hotelNightList.map((o) => o.v)),
      hotelNightMean: mean(hotelNightList.map((o) => o.v)),
      regionMedians,
      globalRegionMedianMap,
      mostExpensive,
      highestDaily,
      lowestDaily,
    },
    time: {
      monthlyDist,
      gaps,
      avgGap,
      medianGap,
      longestGap,
      longestTrip,
      shortestTrip,
    },
    place: {
      regionDist,
      countryRanking,
      cityRanking,
      newVsRevisitByYear,
    },
    taste: {
      hasRatings: ratedTrips.length > 0,
      ratedTrips,
      revisitYesTrips,
      placeStyleTrips,
      avgSpotsPerDay: mean(placeStyleTrips.map((o) => o.spotsPerDay)),
      avgFoodShare: mean(placeStyleTrips.map((o) => o.foodShare)),
    },
  };
}
