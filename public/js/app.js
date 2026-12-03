import { Editor } from './editor.js';
import { Cropper } from './crop.js';
import { SIZE, BYTES, toBase64, fromBase64, blobToBase64 } from './pixels.js';
import { PALETTE } from './palette.js';

const $ = (id) => document.getElementById(id);
const DRAFT_KEY = 'zibai.draft';
const WIN_MAX = 1.5 * 1024 * 1024;


// --- draft (localStorage may be unavailable; never let it break the page) ---
function loadDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY)) || {}; } catch { return {}; }
}
function saveDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      pixels: toBase64(editor.pixels), name: $('name').value, nickname: $('nickname').value,
    }));
  } catch {}
}
function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch {}
}

// --- steps ---
function show(id) {
  document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== id));
  window.scrollTo(0, 0);
}
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => show(b.dataset.back)));

// --- editor ---
const editor = new Editor($('board'), {
  onChange: saveDraft,
  onColorPick: (rgb) => {
    if (rgb) { setColor(rgb); setTool('pencil'); } else setTool('eraser');
  },
  onViewChange: updateZoomButtons,
  onHistoryChange: updateHistoryButtons,
});
$('zoomIn').addEventListener('click', () => editor.zoomBy(1.5));
$('zoomOut').addEventListener('click', () => editor.zoomBy(1 / 1.5));
$('zoomReset').addEventListener('click', () => editor.resetZoom());

// Grey out (disable) controls that would do nothing right now.
function updateZoomButtons() {
  const { zoom } = editor;
  $('zoomLevel').textContent = `${Math.round(zoom * 100)}%`;
  $('zoomOut').disabled = zoom <= 1;
  $('zoomReset').disabled = zoom <= 1;
}
function updateHistoryButtons() {
  $('undo').disabled = !editor.undoStack.length;
  $('redo').disabled = !editor.redoStack.length;
}
updateZoomButtons();
updateHistoryButtons();

function setTool(tool) {
  editor.tool = tool;
  document.querySelectorAll('#tools button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === tool));
}
document.querySelectorAll('#tools button').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));

const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// `index` says which swatch was picked, since a few colours appear twice in the palette.
// Without it (eyedropper, custom picker) the first swatch of that colour is marked.
function setColor(rgb, index) {
  editor.color = rgb;
  const h = hex(rgb);
  $('colorInput').value = h;
  if (index === undefined) index = PALETTE.indexOf(h);
  document.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', Number(s.dataset.index) === index));
  if (editor.tool === 'eraser' || editor.tool === 'eyedropper') setTool('pencil');
}

// The same swatches appear in the scrolling row and in the colour window.
function addSwatches(container, onPick) {
  PALETTE.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.background = c;
    b.dataset.color = c;
    b.dataset.index = i;
    b.setAttribute('aria-label', c);
    b.addEventListener('click', () => { setColor(rgbOf(c), i); onPick?.(i); });
    container.append(b);
  });
}
addSwatches($('palette'));
addSwatches($('paletteGrid'), (i) => {
  $('colourWindow').close();
  $('palette').querySelector(`[data-index="${i}"]`).scrollIntoView({ block: 'nearest', inline: 'center' });
});

const colourWindow = $('colourWindow');
$('openColours').addEventListener('click', () => {
  colourWindow.showModal();
  colourWindow.querySelector('.swatch[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
});
$('closeColours').addEventListener('click', () => colourWindow.close());
// Clicking the dimmed backdrop (outside the window's box) closes it.
colourWindow.addEventListener('click', (e) => { if (e.target === colourWindow) colourWindow.close(); });
$('colorInput').addEventListener('input', (e) => setColor(rgbOf(e.target.value)));
$('undo').addEventListener('click', () => editor.undo());
$('redo').addEventListener('click', () => editor.redo());
$('clear').addEventListener('click', () => { if (!editor.isEmpty() && confirm('Clear the whole drawing?')) editor.clear(); });
$('gridToggle').addEventListener('click', (e) => {
  editor.showGrid = !editor.showGrid;
  e.currentTarget.setAttribute('aria-pressed', editor.showGrid);
  editor.render();
});
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.target.tagName === 'INPUT') return;
  if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); editor.undo(); }
  else if (e.key === 'y' || (e.key === 'Z' && e.shiftKey) || (e.key === 'z' && e.shiftKey)) { e.preventDefault(); editor.redo(); }
});

// restore draft
const draft = loadDraft();
if (draft.pixels) {
  try {
    const px = fromBase64(draft.pixels);
    if (px.length === BYTES) editor.load(px);
  } catch {}
}
$('name').value = draft.name || '';
$('nickname').value = draft.nickname || '';
setColor([0, 0, 0]);

// --- details ---
$('nickname').addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  saveDraft();
});
$('name').addEventListener('input', saveDraft);

// --- win image ---
const cropper = new Cropper($('cropCanvas'));
let hasWin = false;

$('chooseWin').addEventListener('click', () => $('winFile').click());
$('winFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  $('winError').textContent = '';
  if (!file) return;
  try {
    await cropper.load(file);
    $('cropZoom').value = 1;
    $('cropArea').hidden = false;
    hasWin = true;
  } catch {
    $('winError').textContent = 'Could not open that image. Try a JPG or PNG.';
  }
});
$('cropZoom').addEventListener('input', (e) => cropper.setZoom(Number(e.target.value)));
$('removeWin').addEventListener('click', () => {
  hasWin = false;
  $('winFile').value = '';
  $('cropArea').hidden = true;
});

let winBlob = null;
let winUrl = null;

$('toPreview').addEventListener('click', async () => {
  const name = $('name').value.trim();
  const nick = $('nickname').value;
  $('drawError').textContent = editor.isEmpty() ? 'Draw something first.' : '';
  $('detailsError').textContent = !name ? 'Enter a character name.'
    : !/^[A-Z0-9]{3}$/.test(nick) ? 'Nickname must be exactly 3 letters or numbers.' : '';
  $('winError').textContent = '';

  winBlob = null;
  if (hasWin) {
    winBlob = await cropper.toBlob();
    if (!winBlob || winBlob.size > WIN_MAX) {
      $('winError').textContent = 'That image is too detailed to save under 1.5 MB. Try zooming in or another picture.';
      winBlob = null;
    }
  }

  const firstError = ['drawError', 'detailsError', 'winError'].map($).find((el) => el.textContent);
  if (firstError) {
    firstError.parentElement.scrollIntoView({ block: 'start' });
    return;
  }
  renderPreview();
  show('step-preview');
});

// --- preview ---
function renderPreview() {
  // 8× with checkerboard behind transparent cells.
  const big = $('previewLarge').getContext('2d');
  const k = 256 / SIZE;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    big.fillStyle = (x + y) % 2 ? '#e5e5e5' : '#ffffff';
    big.fillRect(x * k, y * k, k, k);
  }
  const src = document.createElement('canvas');
  src.width = src.height = SIZE;
  src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(editor.pixels), SIZE, SIZE), 0, 0);
  big.imageSmoothingEnabled = false;
  big.drawImage(src, 0, 0, 256, 256);

  const actual = $('previewActual').getContext('2d');
  actual.clearRect(0, 0, SIZE, SIZE);
  actual.drawImage(src, 0, 0);

  $('previewNick').textContent = $('nickname').value;
  $('previewName').textContent = $('name').value.trim();
  if (winUrl) URL.revokeObjectURL(winUrl);
  winUrl = winBlob ? URL.createObjectURL(winBlob) : null;
  $('previewWin').hidden = !winUrl;
  $('previewNoWin').hidden = !!winUrl;
  if (winUrl) $('previewWin').src = winUrl;
  $('submitError').textContent = '';
}

$('submit').addEventListener('click', async () => {
  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = 'Submitting…';
  $('submitError').textContent = '';
  try {
    const res = await fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: $('name').value.trim(),
        nickname: $('nickname').value,
        pixels: toBase64(editor.pixels),
        win: winBlob ? await blobToBase64(winBlob) : null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Submission failed. Please try again.');
    clearDraft();
    $('doneId').textContent = '#' + String(data.id).padStart(4, '0');
    $('doneNick').textContent = data.nickname;
    show('step-done');
  } catch (err) {
    $('submitError').textContent = err.message === 'Failed to fetch' ? 'No connection. Check your signal and try again.' : err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Submit';
  }
});

// --- reset ---
$('again').addEventListener('click', () => {
  editor.load(new Uint8ClampedArray(BYTES));
  $('name').value = '';
  $('nickname').value = '';
  $('removeWin').click();
  winBlob = null;
  setTool('pencil');
  show('step-form');
});
