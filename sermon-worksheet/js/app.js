'use strict';
const $ = id => document.getElementById(id);
// Both deployments can live on one github.io origin, so storage is keyed by folder.
const NS = 'sermonWorksheet:' + location.pathname.replace(/index\.html$/, '');
const state = { doc: null, pages: [], answers: {}, timer: null };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/* ---------- storage ---------- */
function loadAnswers() {
  try { return JSON.parse(localStorage.getItem(NS)) || {}; } catch (e) { return {}; }
}
function flush() {
  clearTimeout(state.timer); state.timer = null;
  try { localStorage.setItem(NS, JSON.stringify(state.answers)); $('status').textContent = 'Saved'; }
  catch (e) { $('status').textContent = 'NOT SAVED: browser storage is blocked or full'; }
}
function scheduleSave() {
  $('status').textContent = 'Saving…';
  clearTimeout(state.timer); state.timer = setTimeout(flush, 300);
}
window.addEventListener('pagehide', () => { if (state.timer) flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state.timer) flush(); });

// The PDF itself is kept in IndexedDB so a refresh doesn't ask for it again.
function pdfStore(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(NS, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('pdf');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('pdf', mode);
      const req = run(tx.objectStore('pdf'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}

/* ---------- opening the PDF ---------- */
async function openPdf(buffer) {
  // isEvalSupported:false blocks the known script-injection hole in this PDF.js line.
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false }).promise;
  const pages = await readModel(doc);
  if (!pages.some(p => p.fields.length)) throw new Error('nofields');
  state.doc = doc; state.pages = pages; state.answers = loadAnswers();
  buildForm();
  $('start').hidden = true; $('form').hidden = false; $('toolbar').hidden = false;
}

$('file').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  $('error').textContent = '';
  try {
    const buffer = await file.arrayBuffer();
    await openPdf(buffer);
    try { await pdfStore('readwrite', s => s.put(buffer, 'file')); }
    catch (err) { $('status').textContent = 'Opened. This browser will ask for the PDF again after a refresh.'; }
  } catch (err) {
    console.warn(err);
    $('error').textContent = err.message === 'nofields'
      ? 'That PDF has no fillable fields. Choose the fillable version of the worksheet.'
      : 'That file could not be opened as a PDF.';
  }
  e.target.value = '';
});

/* ---------- form ---------- */
function grow(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 4) + 'px'; }

function setCheck(button, value) {
  button.dataset.state = value || '';
  button.querySelector('.box').textContent = value === 'keep' ? '✓' : value === 'cut' ? '✕' : '';
  button.setAttribute('aria-label', button.dataset.label + ': ' + (value === 'keep' ? 'kept' : value === 'cut' ? 'crossed out' : 'not marked'));
}

function fieldNode(f, id) {
  if (f.kind === 'check') {
    const b = el('button', 'check'); b.type = 'button'; b.dataset.label = f.label; b.dataset.key = f.key;
    b.append(el('span', 'box'), el('span', 'checktext', f.label));
    setCheck(b, state.answers[f.key]);
    b.addEventListener('click', () => {
      const next = { '': 'keep', keep: 'cut', cut: '' }[b.dataset.state];
      if (next) state.answers[f.key] = next; else delete state.answers[f.key];
      setCheck(b, next); scheduleSave();
    });
    return b;
  }
  const wrap = el('div', 'field');
  const head = el('div', 'fieldhead');
  const label = el('label', 'label', f.label); label.htmlFor = id;
  const clear = el('button', 'clear', 'Clear'); clear.type = 'button';
  clear.setAttribute('aria-label', 'Clear ' + f.name);
  head.append(label, clear);
  const input = el(f.kind === 'area' || f.kind === 'line' ? 'textarea' : 'input');
  input.id = id; input.dataset.key = f.key;
  if (f.kind === 'date') input.type = 'date'; else input.rows = f.kind === 'area' ? 5 : 1;
  input.value = state.answers[f.key] || '';
  input.addEventListener('input', () => {
    if (input.value) state.answers[f.key] = input.value; else delete state.answers[f.key];
    if (f.kind !== 'date') grow(input);
    scheduleSave();
  });
  clear.addEventListener('click', () => {
    if (input.value.length > 80 && !confirm('Clear this answer?')) return;
    input.value = ''; input.dispatchEvent(new Event('input')); input.focus();
  });
  wrap.append(head);
  if (f.prompt) wrap.append(el('p', 'prompt', f.prompt));
  wrap.append(input);
  return wrap;
}

function buildForm() {
  const form = $('form'); form.textContent = ''; $('jump').textContent = '';
  let id = 0;
  for (const p of state.pages) {
    const sec = el('section', 'page'); sec.id = 'page' + p.n;
    for (const b of p.blocks) {
      if (b.type === 'field') sec.append(fieldNode(b, 'f' + id++));
      else sec.append(el(b.size >= 20 ? 'h2' : 'p', b.size >= 20 ? 'title' : b.size < 9 ? 'small' : 'copy', b.text));
    }
    const view = el('details'); view.append(el('summary', '', 'View original page'));
    view.addEventListener('toggle', async () => {
      if (view.open && !view.querySelector('canvas')) view.append(await renderPage(p, 1.6));
    });
    sec.append(view); form.append(sec);
    if (p.fields.length) {
      const a = el('a', '', 'p.' + p.n); a.href = '#page' + p.n; $('jump').append(a);
    }
  }
  form.hidden = false;
  requestAnimationFrame(() => form.querySelectorAll('textarea').forEach(grow));
}
$('form').addEventListener('submit', e => e.preventDefault());
window.addEventListener('resize', () => $('form').querySelectorAll('textarea').forEach(grow));

async function renderPage(p, scale, tint) {
  const page = await state.doc.getPage(p.n);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // intent "print" renders without waiting on animation frames; annotationMode 0 leaves widgets out.
  await page.render({ canvasContext: ctx, viewport, intent: 'print', annotationMode: 0 }).promise;
  if (tint) {
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = tint;
    ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalCompositeOperation = 'source-over';
  }
  return canvas;
}

$('newBtn').addEventListener('click', () => {
  if (!confirm('Start a new sermon? All current answers will be deleted. Save a PDF first if you want to keep them.')) return;
  clearTimeout(state.timer); state.answers = {}; flush(); buildForm(); window.scrollTo(0, 0);
});
$('resetBtn').addEventListener('click', async () => {
  if (!confirm('Reset the app? This deletes all answers AND the stored PDF from this browser.')) return;
  clearTimeout(state.timer); state.timer = null; state.answers = {};
  try { localStorage.removeItem(NS); await pdfStore('readwrite', s => s.delete('file')); } catch (e) { console.warn(e); }
  location.reload();
});

(async () => {
  try {
    const saved = await pdfStore('readonly', s => s.get('file'));
    if (saved) await openPdf(saved);
  } catch (e) { console.warn(e); }
  document.body.dataset.ready = '1';
})();
