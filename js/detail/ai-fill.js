// "AI로 채우기": photos, a link or a memo -> form fields. Uses the same server and PIN as the earlier Vietnam page.
const ASK_URL =
  'https://script.google.com/macros/s/AKfycbxMhbpg7WE_mWyafJXAa6FtAhAT28Ifb-J0qqlG7jDQpGhsGxdLxqk-NgnhzNr_XPwy/exec';
const TOKEN_KEY = 'mb_ask_token';
const MAX_PHOTOS = 3;
const MAX_SIDE = 1600;

const store = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (v) => { try { localStorage.setItem(TOKEN_KEY, v); } catch { /* private mode */ } },
  del: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } },
};
let memoryToken = null; // used when storage is blocked

async function api(path, action, extra, token) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    // text/plain avoids a CORS preflight, which Apps Script cannot answer
    const r = await fetch(ASK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, path, ...extra }),
      signal: ctrl.signal,
    });
    return await r.json();
  } catch (e) {
    return {
      ok: false,
      message: e.name === 'AbortError' ? '응답이 너무 늦습니다. 다시 시도해 주세요.' : '네트워크 연결을 확인해 주세요.',
    };
  } finally {
    clearTimeout(timer);
  }
}

// Ask for the 6-digit PIN once; resolves null when the dialog is closed
function askPin(path, openModal, closeModal) {
  const modal = document.getElementById('pinModal');
  const form = document.getElementById('pinForm');
  const input = document.getElementById('pinInput');
  const msg = document.getElementById('pinMsg');
  const btn = form.querySelector('[type=submit]');
  input.value = '';
  msg.textContent = '';
  openModal('pinModal');
  input.focus();
  return new Promise((resolve) => {
    let open = true;
    modal.addEventListener('modal-close', () => { open = false; resolve(null); }, { once: true });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const pin = input.value.trim();
      btn.disabled = true;
      msg.textContent = '확인하고 있습니다…';
      const r = await api(path, 'status', {}, pin);
      btn.disabled = false;
      if (!open) return;
      if (!r.ok) {
        msg.textContent = r.message || '확인하지 못했습니다. 다시 시도해 주세요.';
        input.value = '';
        input.focus();
        return;
      }
      store.set(pin);
      memoryToken = pin;
      resolve(pin);
      closeModal('pinModal');
    };
  });
}

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return { media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const label = (sel) => sel.options[sel.selectedIndex]?.textContent.trim() || '';

// fields: { serverFieldName: element }. `keep` lists fields the person has already chosen, which AI must not change.
function applyFields(target, fields, els, url) {
  const keep = target === 'schedule' ? ['day', ...(els.time.value ? ['time'] : [])] : target === 'expense' ? ['day'] : [];
  let n = 0;
  Object.entries(els).forEach(([k, el]) => {
    if (keep.includes(k)) return;
    const val = fields[k];
    if (val === '' || val == null || val === 0) return;
    if (el.tagName === 'SELECT') {
      const i = [...el.options].findIndex((o) => o.textContent.trim() === String(val) || o.value === String(val));
      if (i < 0) return;
      el.selectedIndex = i;
    } else {
      el.value = String(val);
    }
    n++;
  });
  if (els.map && url && !els.map.value) {
    els.map.value = url;
    n++;
  }
  return n;
}

/** Put the AI box at the top of a form. getFields() returns the current { name: element } map. */
export function mountAiFill({ form, target, getFields, path, localCode, openModal, closeModal }) {
  form.querySelector('.ai-fill')?.remove();
  const box = document.createElement('div');
  box.className = 'ai-fill';
  box.innerHTML = `
    <div class="ai-head"><b>✨ AI로 채우기</b> 사진·링크·메모를 넣으면 아래 칸을 채웁니다</div>
    <textarea class="ai-text" rows="2" aria-label="AI에 보낼 링크나 메모" placeholder="링크나 메모"></textarea>
    <div class="ai-row">
      <label class="btn-ghost ai-pick">📷 사진<input type="file" accept="image/*" multiple></label>
      <button type="button" class="btn-primary ai-go">채우기</button>
    </div>
    <div class="ai-status" role="status" aria-live="polite"></div>`;
  form.prepend(box);
  const text = box.querySelector('.ai-text');
  const go = box.querySelector('.ai-go');
  const status = box.querySelector('.ai-status');
  const file = box.querySelector('input[type=file]');
  let images = [];
  let run = 0; // bumped on close so a late answer never fills a form opened afterwards
  const say = (t, kind = '') => {
    status.textContent = t;
    status.dataset.kind = kind;
  };

  form.closest('.modal-backdrop').addEventListener('modal-close', () => {
    run++;
    images = [];
    text.value = '';
    go.disabled = false;
    say('');
  });

  file.onchange = async () => {
    const picked = [...file.files].slice(0, MAX_PHOTOS);
    file.value = '';
    if (!picked.length) return;
    const mine = run;
    say('사진을 준비하고 있습니다…');
    try {
      const ready = await Promise.all(picked.map(shrink));
      if (mine !== run) return;
      images = ready;
      say(`사진 ${images.length}장을 준비했습니다. 채우기를 눌러 주세요.`);
    } catch {
      if (mine === run) say('사진을 읽지 못했습니다.', 'err');
    }
  };

  go.onclick = async () => {
    const raw = text.value.trim();
    const url = (raw.match(/https?:\/\/\S+/) || [''])[0];
    const memo = (url ? raw.replace(url, ' ') : raw).trim();
    if (!raw && !images.length) return say('사진이나 링크·메모를 먼저 넣어 주세요.', 'err');
    const mine = run;
    go.disabled = true;
    const token = store.get() || memoryToken || (await askPin(path, openModal, closeModal));
    if (mine !== run) return;
    if (!token) {
      go.disabled = false;
      return say('비밀번호를 입력해야 쓸 수 있습니다.', 'err');
    }
    const els = getFields();
    const options = {};
    Object.entries(els).forEach(([k, el]) => {
      if (el.tagName === 'SELECT') options[k] = [...el.options].map((o) => o.textContent.trim());
    });
    if (els.currency) options.currency = [...new Set([localCode, 'KRW'])];
    const now = new Date();
    const hints = {
      today: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
    };
    if (els.day) hints.day = label(els.day);
    if (els.time?.value) hints.time = els.time.value;
    say(images.length ? '사진을 읽고 있습니다… (10~30초)' : '내용을 정리하고 있습니다…');
    const r = await api(path, 'extract', { target: target(), text: memo, url, images, options, hints }, token);
    if (mine !== run) return;
    go.disabled = false;
    if (!r.ok) {
      if (r.code === 'auth') {
        store.del();
        memoryToken = null;
      }
      return say(r.message || '채우지 못했습니다. 다시 시도해 주세요.', 'err');
    }
    const n = applyFields(target(), r.fields || {}, els, url);
    const cost = typeof r.cost === 'number' ? ` ($${r.cost.toFixed(3)})` : '';
    say(`${n}칸을 채웠습니다. 확인한 뒤 저장해 주세요.${r.note ? ' 참고: ' + r.note : ''}${cost}`, 'ok');
  };
}
