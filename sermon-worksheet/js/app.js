'use strict';
const $ = id => document.getElementById(id);
// Both deployments can live on one github.io origin, so storage is keyed by folder.
const NS = 'sermonWorksheet:' + location.pathname.replace(/index\.html$/, '');
const state = { doc: null, pages: [], library: [], id: null, answers: {}, timer: null, session: {} };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/* ---------- storage ---------- */
// The library is a list of saved documents; each points at a PDF kept in IndexedDB.
// NS alone, and the PDF stored as 'file', are what the first version saved.
const LIST = NS + ':library', CURRENT = NS + ':current';
function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const storedList = () => { const l = readJson(LIST); return Array.isArray(l) ? l : null; };

// Re-read before writing, so a second open tab doesn't get its other documents overwritten.
function writeList(change) {
  const list = storedList() || state.library;
  change(list);
  state.library = list;
  try { localStorage.setItem(LIST, JSON.stringify(list)); localStorage.removeItem(NS); $('status').textContent = 'Saved'; return true; }
  catch (e) { $('status').textContent = 'NOT SAVED: browser storage is blocked or full'; return false; }
}
const current = () => state.library.find(d => d.id === state.id);
function flush() {
  clearTimeout(state.timer); state.timer = null;
  if (!state.id) return;
  const mine = { ...current(), answers: state.answers, updated: Date.now() };
  writeList(list => {
    const i = list.findIndex(d => d.id === mine.id);
    if (i < 0) list.push(mine); else list[i] = mine;
  });
  fillPicker();
}
function scheduleSave() {
  const d = current(); if (d) d.touched = true;
  $('status').textContent = 'Saving…';
  clearTimeout(state.timer); state.timer = setTimeout(flush, 300);
}
window.addEventListener('pagehide', () => { if (state.timer) flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state.timer) flush(); });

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
function hashBytes(buffer) {
  let h = 2166136261;
  for (const byte of new Uint8Array(buffer)) h = Math.imul(h ^ byte, 16777619);
  return buffer.byteLength + '-' + (h >>> 0).toString(36);
}

/* ---------- documents ---------- */
async function parsePdf(buffer) {
  // isEvalSupported:false blocks the known script-injection hole in this PDF.js line.
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false }).promise;
  return { doc, pages: await readModel(doc), buffer };
}
function entryFor(pdf, title, parsed) {
  const answers = {};
  parsed.pages.forEach(p => p.fields.forEach(f => { if (f.initial) answers[f.key] = f.initial; }));
  return { id: newId(), pdf, title, name: '', answers, touched: false, updated: Date.now() };
}
function docName(d) {
  if (d.name) return d.name;
  const find = re => { const k = Object.keys(d.answers).find(k => re.test(k)); return k ? d.answers[k].trim().split('\n')[0] : ''; };
  const passage = find(/^passage$/i);
  return (passage ? [passage, find(/date/i)].filter(Boolean).join(', ') : d.title).slice(0, 60);
}
function fillPicker() {
  const select = $('docs'), used = {}; select.textContent = '';
  state.library.forEach(d => {
    let name = docName(d); used[name] = (used[name] || 0) + 1;
    if (used[name] > 1) name += ' (' + used[name] + ')';
    const o = el('option', '', name); o.value = d.id; select.append(o);
  });
  select.value = state.id;
}
function showStart(message) {
  state.id = null; state.doc = null; state.pages = []; state.answers = {};
  $('form').hidden = true; $('toolbar').hidden = true; $('start').hidden = false; $('error').textContent = message || '';
}
function display(entry, parsed) {
  state.id = entry.id; state.doc = parsed.doc; state.pages = parsed.pages; state.buffer = parsed.buffer; state.answers = entry.answers;
  try { localStorage.setItem(CURRENT, entry.id); } catch (e) { console.warn(e); }
  state.fillable = parsed.pages.some(p => p.fields.length);
  $('start').hidden = true; $('form').hidden = false; $('toolbar').hidden = false;
  $('saveBtn').hidden = !state.fillable; $('newBtn').hidden = !state.fillable;
  fillPicker(); buildForm(); window.scrollTo(0, 0);
}
async function openEntry(id) {
  if (state.timer) flush();
  const entry = state.library.find(d => d.id === id);
  try {
    const kept = state.session[entry.pdf] || await pdfStore('readonly', s => s.get(entry.pdf));
    if (!kept) throw new Error('missing');
    display(entry, await parsePdf(kept));
  } catch (e) {
    console.warn(e);
    showStart(`The PDF for "${docName(entry)}" is no longer stored in this browser. Choose the same PDF again to reconnect it.`);
  }
}

$('file').addEventListener('change', addFile);
$('more').addEventListener('change', addFile);
async function addFile(e) {
  const input = e.target, file = input.files[0]; if (!file) return;
  if (state.timer) flush();
  $('status').textContent = 'Opening…';
  try {
    const buffer = await file.arrayBuffer();
    const parsed = await parsePdf(buffer);
    const pdf = hashBytes(buffer);
    state.library = storedList() || state.library;
    // The first version stored its one PDF as 'file'; reconnect if this is that same PDF.
    const same = state.library.find(d => d.pdf === pdf);
    let entry = state.library.find(d => d.pdf === pdf && !d.touched);
    state.session[pdf] = buffer;
    try { await pdfStore('readwrite', s => s.put(buffer, pdf)); }
    catch (err) { console.warn(err); alert('This browser could not store the PDF. You can use it now, but you will need to add it again after a refresh.'); }
    if (!entry) {
      entry = entryFor(pdf, file.name.replace(/\.pdf$/i, ''), parsed);
      const orphan = readJson(NS);
      if (!same && !state.library.length && orphan) { entry.answers = orphan; entry.touched = true; }
      writeList(list => list.push(entry));
    }
    display(state.library.find(d => d.id === entry.id), parsed);
    $('status').textContent = 'Saved'; $('error').textContent = '';
  } catch (err) {
    console.warn(err);
    const message = err.name === 'PasswordException' ? 'That PDF is password protected, so it cannot be opened here.' : 'That file could not be opened as a PDF.';
    $('status').textContent = '';
    if (state.id) alert(message); else $('error').textContent = message;
  }
  input.value = '';
}

/* ---------- form ---------- */
function grow(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 4) + 'px'; }

function setCheck(button, value) {
  button.dataset.state = value || '';
  button.querySelector('.box').textContent = value === 'keep' ? '✓' : value === 'cut' ? '✕' : '';
  button.setAttribute('aria-label', button.dataset.label + ': ' + (value === 'keep' ? 'kept' : value === 'cut' ? 'crossed out' : 'not marked'));
}

function fieldNode(f, id) {
  if (f.kind === 'radio') {
    const row = el('label', 'check radio'), input = el('input');
    input.type = 'radio'; input.name = f.key; input.dataset.key = f.key; input.value = f.value;
    input.checked = state.answers[f.key] === f.value;
    input.addEventListener('change', () => { state.answers[f.key] = f.value; scheduleSave(); });
    row.append(input, el('span', 'checktext', f.label));
    return row;
  }
  if (f.kind === 'check') {
    const b = el('button', 'check'); b.type = 'button'; b.dataset.label = f.label; b.dataset.key = f.key;
    b.append(el('span', 'box'), el('span', 'checktext', f.label));
    setCheck(b, state.answers[f.key]);
    b.addEventListener('click', () => {
      const next = f.crossOut ? { '': 'keep', keep: 'cut', cut: '' }[b.dataset.state] : b.dataset.state ? '' : 'keep';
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
  const input = el(f.kind === 'area' || f.kind === 'line' ? 'textarea' : f.kind === 'choice' ? 'select' : 'input');
  if (f.kind === 'choice') {
    for (const o of [{ exportValue: '', displayValue: '' }, ...f.options]) {
      const node = el('option', '', o.displayValue); node.value = o.exportValue; input.append(node);
    }
  }
  input.id = id; input.dataset.key = f.key;
  if (f.kind === 'date') input.type = 'date'; else if (f.kind !== 'choice') input.rows = f.kind === 'area' ? 5 : 1;
  input.value = state.answers[f.key] || '';
  const isText = f.kind === 'area' || f.kind === 'line';
  input.addEventListener('input', () => {
    if (input.value) state.answers[f.key] = input.value; else delete state.answers[f.key];
    if (isText) grow(input);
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
  if (!state.fillable) form.append(el('p', 'notice', 'This PDF has no fillable fields. It is saved here to read and download.'));
  const lazy = new IntersectionObserver(seen => seen.forEach(async s => {
    if (!s.isIntersecting) return;
    lazy.unobserve(s.target);
    const p = state.pages[+s.target.dataset.index];
    if (p) s.target.append(await renderPage(p, 1.6));
  }), { rootMargin: '400px' });
  for (const [index, p] of state.pages.entries()) {
    const sec = el('section', 'page'); sec.id = 'page' + p.n;
    if (!state.fillable) {
      sec.dataset.index = index; sec.style.minHeight = '200px'; sec.append(el('p', 'small', 'Page ' + p.n));
      form.append(sec); lazy.observe(sec); continue;
    }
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

$('docs').addEventListener('change', e => openEntry(e.target.value));
$('newBtn').addEventListener('click', async () => {
  flush(); // keep the one being left
  const from = current();
  const empty = state.library.find(d => d.pdf === from.pdf && !d.touched);
  if (empty) return openEntry(empty.id);
  const entry = entryFor(from.pdf, from.title, { pages: state.pages });
  if (writeList(list => list.push(entry))) openEntry(entry.id);
});
$('renameBtn').addEventListener('click', () => {
  const name = prompt('Name for this saved item (leave blank for the automatic name):', docName(current()));
  if (name === null) return;
  current().name = name.trim(); flush();
});
$('originalBtn').addEventListener('click', () => {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([state.buffer], { type: 'application/pdf' }));
  a.download = (current().title || 'document') + '.pdf';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
});
$('deleteBtn').addEventListener('click', async () => {
  const entry = current();
  if (!confirm(`Delete "${docName(entry)}"? Your other saved items are kept.`)) return;
  clearTimeout(state.timer); state.timer = null;
  if (!writeList(list => { const i = list.findIndex(d => d.id === entry.id); if (i >= 0) list.splice(i, 1); })) return;
  state.id = null;
  if (!state.library.some(d => d.pdf === entry.pdf)) {
    delete state.session[entry.pdf];
    try { await pdfStore('readwrite', s => s.delete(entry.pdf)); } catch (e) { console.warn(e); }
  }
  if (state.library.length) openEntry(state.library[state.library.length - 1].id); else showStart();
});
$('resetBtn').addEventListener('click', async () => {
  if (!confirm('Reset the app? This deletes EVERY saved item and stored PDF from this browser.')) return;
  clearTimeout(state.timer); state.timer = null; state.id = null;
  try { [NS, LIST, CURRENT].forEach(k => localStorage.removeItem(k)); await pdfStore('readwrite', s => s.clear()); } catch (e) { console.warn(e); }
  location.reload();
});
window.addEventListener('storage', e => {
  if (e.key !== LIST || !state.id) return;
  const list = storedList(); if (!list) return;
  const mine = current();
  state.library = list.some(d => d.id === state.id) ? list : [...list, mine];
  fillPicker();
});

(async () => {
  try {
    state.library = storedList() || [];
    if (!storedList()) { // first run after the single-document version
      const old = await pdfStore('readonly', s => s.get('file'));
      if (old) {
        const entry = entryFor('file', 'Sermon prep', await parsePdf(old));
        const answers = readJson(NS);
        if (answers) { entry.answers = answers; entry.touched = true; }
        writeList(list => list.push(entry));
      }
    }
    if (state.library.length) {
      const wanted = localStorage.getItem(CURRENT);
      await openEntry((state.library.find(d => d.id === wanted) || state.library[state.library.length - 1]).id);
    }
  } catch (e) { console.warn(e); }
  document.body.dataset.ready = '1';
})();
