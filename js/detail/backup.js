// JSON export / import. Same file shape as the earlier pages, so their files can be read here too.
const LISTS = { food: 'food', cafe: 'cafe', schedule: 'schedule', hotel: 'hotel', expense: 'localExpense' };

export function exportJson(tripData, state) {
  const out = {
    _version: tripData.meta.tripCode || tripData.id,
    _exported: new Date().toLocaleString('ko-KR'),
    done: state.done,
    hidden: state.hidden,
  };
  Object.entries(LISTS).forEach(([k, s]) => {
    out[k] = state[s];
  });
  const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${tripData.id || tripData.meta.tripCode}_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const content = ({ _id, src, ...rest }) => JSON.stringify(rest);

// Import only ever adds: entries already present (same id, or same content when there is no id) are skipped
export function mergeList(incoming) {
  return (list) => {
    const ids = new Set(list.map((x) => x._id).filter(Boolean));
    const bodies = new Set(list.map(content));
    return [...list, ...incoming.filter((x) => (x._id ? !ids.has(x._id) : !bodies.has(content(x))))];
  };
}

export async function readImport(file, tripData, state) {
  const data = JSON.parse(await file.text());
  const code = tripData.meta.tripCode || tripData.id;
  if (data._version !== code) throw new Error('이 여행에서 내보낸 파일이 아닙니다');
  return Object.entries(LISTS)
    .map(([k, key]) => {
      const incoming = (Array.isArray(data[k]) ? data[k] : []).filter((x) => x && typeof x === 'object');
      return { key, incoming, added: mergeList(incoming)(state[key]).length - state[key].length };
    })
    .filter((x) => x.added > 0);
}
