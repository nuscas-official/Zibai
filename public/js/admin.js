import { drawPixels, fromBase64 } from './pixels.js';

const $ = (id) => document.getElementById(id);
const PW_KEY = 'zibai.admin';

let password = '';
let rows = [];

try { password = sessionStorage.getItem(PW_KEY) || ''; } catch {}

async function api(action, body = {}) {
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
    body: JSON.stringify({ action, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    signOut(data.error);
    throw new Error(data.error);
  }
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

const pad = (id) => String(id).padStart(4, '0');
const avatarPath = (id) => `avatars/${id}.png`;
const winPath = (id) => `wins/${id}.png`;
const fileName = (row, kind) => `${pad(row.id)}_${row.nickname}_${kind}.png`;

function setStatus(text) { $('status').textContent = text; }
function showError(text) { $('galleryError').textContent = text || ''; }

// --- auth ---
function signOut(message) {
  password = '';
  try { sessionStorage.removeItem(PW_KEY); } catch {}
  $('gallery').hidden = true;
  $('login').hidden = false;
  $('loginError').textContent = message || '';
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  password = $('password').value;
  $('loginError').textContent = '';
  try {
    await load();
    try { sessionStorage.setItem(PW_KEY, password); } catch {}
    $('login').hidden = true;
    $('gallery').hidden = false;
  } catch (err) {
    $('loginError').textContent = err.message;
  }
});
$('logout').addEventListener('click', () => signOut());

// --- data ---
async function load() {
  const data = await api('list');
  rows = data.rows;
  render();
}

function render() {
  const onlyPending = $('onlyPending').checked;
  const visible = rows.filter((r) => !onlyPending || !r.loaded);
  const pending = rows.filter((r) => !r.loaded).length;
  $('count').textContent = `${rows.length} entries · ${pending} not loaded`;
  $('cards').replaceChildren(...visible.slice().reverse().map(card));
}

function card(row) {
  const el = document.createElement('div');
  el.className = 'card' + (row.loaded ? ' loaded' : '');

  const canvas = document.createElement('canvas');
  canvas.className = 'pixelated';
  drawPixels(canvas, fromBase64(row.pixels));

  const nick = document.createElement('div');
  nick.className = 'nick';
  nick.textContent = row.nickname;

  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = row.name;

  const meta = document.createElement('div');
  meta.className = 'muted';
  meta.textContent = `#${pad(row.id)} · ${new Date(row.created_at).toLocaleString()}`;

  // Inline rename
  const editRow = document.createElement('div');
  editRow.hidden = true;
  const nameInput = input(row.name, 24);
  const nickInput = input(row.nickname, 0);
  nickInput.addEventListener('input', () => {
    nickInput.value = nickInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  });
  const saveBtn = button('Save', async () => {
    try {
      const { row: updated } = await api('update', { id: row.id, name: nameInput.value, nickname: nickInput.value });
      Object.assign(row, updated);
      render();
    } catch (err) { showError(err.message); }
  });
  const cancelBtn = button('Cancel', () => { editRow.hidden = true; });
  editRow.append(nameInput, nickInput, wrap(saveBtn, cancelBtn));

  // Loaded checkbox
  const loadedLabel = document.createElement('label');
  const loaded = document.createElement('input');
  loaded.type = 'checkbox';
  loaded.checked = row.loaded;
  loaded.addEventListener('change', async () => {
    try {
      const { row: updated } = await api('update', { id: row.id, loaded: loaded.checked });
      Object.assign(row, updated);
      render();
    } catch (err) {
      loaded.checked = row.loaded;
      showError(err.message);
    }
  });
  loadedLabel.append(loaded, ' Loaded into game');

  // Win image preview (loaded on demand)
  const winBox = document.createElement('div');
  const actions = [
    button('Rename', () => { editRow.hidden = !editRow.hidden; }),
    button('Avatar', () => downloadOne(row, 'avatar')),
  ];
  if (row.has_win) {
    actions.push(button('Win', () => downloadOne(row, 'win')));
    actions.push(button('Open profile', async (e) => {
      if (winBox.firstChild) { winBox.replaceChildren(); e.target.textContent = 'Open profile'; return; }
      try {
        const [u] = await sign([winPath(row.id)]);
        const img = document.createElement('img');
        img.className = 'win';
        img.alt = `Profile image for ${row.nickname}`;
        img.src = u.url;
        winBox.replaceChildren(img);
        e.target.textContent = 'Hide profile';
      } catch (err) { showError(err.message); }
    }));
  }
  actions.push(button('Delete', async () => {
    if (!confirm(`Delete #${pad(row.id)} ${row.nickname}? This removes the entry and its files and cannot be undone.`)) return;
    try {
      await api('reject', { id: row.id });
      rows = rows.filter((r) => r.id !== row.id);
      render();
    } catch (err) { showError(err.message); }
  }));

  el.append(canvas, nick, name, meta, loadedLabel, editRow, wrap(...actions), winBox);
  return el;
}

function input(value, max) {
  const i = document.createElement('input');
  i.type = 'text';
  i.value = value;
  if (max) i.maxLength = max;
  return i;
}
function button(text, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}
function wrap(...children) {
  const d = document.createElement('div');
  d.className = 'row';
  d.append(...children);
  return d;
}

// --- downloads ---
async function sign(paths) {
  const { urls } = await api('sign', { paths });
  const bad = urls.find((u) => u.error || !u.url);
  if (bad) throw new Error(`Could not sign ${bad.path}`);
  return urls;
}

async function fetchBlob(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  return res.blob();
}

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

async function downloadOne(row, kind) {
  showError('');
  try {
    const [u] = await sign([kind === 'avatar' ? avatarPath(row.id) : winPath(row.id)]);
    save(await fetchBlob(u.url), fileName(row, kind));
  } catch (err) { showError(err.message); }
}

async function downloadZip(list, zipName) {
  showError('');
  if (!list.length) return showError('Nothing to download.');
  const files = [];
  for (const r of list) {
    files.push({ path: avatarPath(r.id), name: fileName(r, 'avatar') });
    if (r.has_win) files.push({ path: winPath(r.id), name: fileName(r, 'win') });
  }
  try {
    const urls = await sign(files.map((f) => f.path));
    const zip = new JSZip();
    let done = 0;
    // Small concurrency pool so a big export doesn't open hundreds of requests at once.
    const queue = files.map((f, i) => ({ ...f, url: urls[i].url }));
    async function worker() {
      while (queue.length) {
        const f = queue.shift();
        zip.file(f.name, await fetchBlob(f.url));
        setStatus(`Downloading ${++done}/${files.length}…`);
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    setStatus('Building zip…');
    save(await zip.generateAsync({ type: 'blob' }), zipName);
    setStatus(`Saved ${files.length} files.`);
  } catch (err) {
    setStatus('');
    showError(err.message);
  }
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
$('zipPending').addEventListener('click', () => downloadZip(rows.filter((r) => !r.loaded), `zibai_not-loaded_${stamp()}.zip`));
$('zipAll').addEventListener('click', () => downloadZip(rows, `zibai_all_${stamp()}.zip`));
$('refresh').addEventListener('click', () => load().catch((e) => showError(e.message)));
$('onlyPending').addEventListener('change', render);

// auto sign-in if a password is remembered for this tab
if (password) {
  load().then(() => { $('login').hidden = true; $('gallery').hidden = false; }).catch(() => {});
}
