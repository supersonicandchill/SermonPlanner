'use strict';
const STYLES = [
  { id: 1, name: '1. Printer friendly', note: 'White, plain text, minimal ink' },
  { id: 2, name: '2. Pretty printed', note: 'Original pages, white, with your answers' },
  { id: 3, name: '3. Visual / screen', note: 'Original design on cream, for iPad reading' },
  { id: 4, name: '4. Plain text', note: '12 pt Times New Roman, typed' }
];
const CREAM = '#F5F4EF';

function answerText(f) {
  let v = (state.answers[f.key] || '').replace(/\s+$/, '');
  if (f.kind === 'choice') v = (f.options.find(o => o.exportValue === v) || { displayValue: v }).displayValue;
  if (f.kind === 'date' && /^\d{4}-\d\d-\d\d$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }
  return v;
}

/* Styles 1 and 4: flowing text document */
function textDocument(style, only) {
  const root = el('div', 'doc s' + style);
  for (const p of state.pages) {
    if (only && p.n !== only) continue;
    let pending = [];
    const emit = node => {
      if (!pending.length) { root.append(node); return; }
      const keep = el('div', 'keep'); keep.append(...pending, node); root.append(keep); pending = [];
    };
    for (const b of p.blocks) {
      if (b.type === 'text') {
        if (b.size >= 20 || /^STEP [A-Z]+$/.test(b.text)) pending.push(el('p', b.size >= 20 ? 'h' : 'copy', b.text));
        else emit(el('p', 'copy', b.text));
      } else if (b.kind === 'radio') {
        emit(el('p', 'chk', (state.answers[b.key] === b.value ? '(x) ' : '( ) ') + b.label));
      } else if (b.kind === 'check') {
        const v = state.answers[b.key];
        const row = el('p', 'chk'); row.append((v === 'keep' ? '[x] ' : '[ ] '), el(v === 'cut' ? 's' : 'span', '', b.label));
        emit(row);
      } else {
        const text = answerText(b);
        const box = el('div', 'item' + (text.length > 700 || text.split('\n').length > 12 ? ' long' : ''));
        box.append(el('p', 'label', b.label));
        if (b.prompt) box.append(el('p', 'prompt', b.prompt));
        box.append(el('div', 'answer', text || ' '));
        emit(box);
      }
    }
    if (pending.length) root.append(...pending);
  }
  return root;
}

/* Styles 2 and 3: answers placed on the original pages */
function fits(node) { return node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1; }

// Shrinks to a readable floor; whatever still doesn't fit is returned for a continuation page.
function placeText(node, text, max) {
  const floor = 8;
  for (let size = max; size >= floor; size -= 0.5) {
    node.style.fontSize = size + 'pt'; node.textContent = text;
    if (fits(node)) return '';
  }
  const note = ' … (continued)';
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    node.textContent = text.slice(0, mid) + note;
    if (fits(node)) lo = mid; else hi = mid - 1;
  }
  const space = Math.max(text.lastIndexOf(' ', lo), text.lastIndexOf('\n', lo));
  if (lo < text.length && space > lo - 30) lo = space;
  node.textContent = text.slice(0, lo).trimEnd() + note;
  return text.slice(lo).trim();
}

async function pageDocument(style, only) {
  const root = el('div', 'pages s' + style), overflow = [];
  const host = el('div', 'measure'); host.append(root); document.body.append(host);
  try {
    for (const p of state.pages) {
      if (only && p.n !== only) continue;
      // Any page size is scaled to fit a letter sheet.
      const frame = el('div', 'sheetpage'), sheet = el('div', 'sheetinner');
      const fit = Math.min(612 / p.width, 792 / p.height);
      Object.assign(sheet.style, { width: p.width + 'pt', height: p.height + 'pt', transform: `scale(${fit})` });
      frame.append(sheet);
      const canvas = await renderPage(p, only ? 1.2 : 2.5, style === 3 ? CREAM : null);
      const ctx = canvas.getContext('2d'), k = canvas.width / p.width;
      const img = el('img'); img.alt = ''; img.src = canvas.toDataURL('image/png');
      await img.decode(); sheet.append(img); root.append(frame);
      for (const f of p.fields) {
        const px = ctx.getImageData(Math.round((f.x + f.w / 2) * k), Math.round((f.top + f.h / 2) * k), 1, 1).data;
        const dark = px[0] * .3 + px[1] * .6 + px[2] * .1 < 110;
        const node = el('div', 'fill ' + f.kind + (dark ? ' ondark' : ''));
        Object.assign(node.style, { left: f.x + 'pt', top: f.top + 'pt', width: f.w + 'pt', height: f.h + 'pt' });
        if (f.tight) node.style.paddingTop = '4pt';
        sheet.append(node);
        if (f.kind === 'check' || f.kind === 'radio') { // draw the box if the page itself has none
          const area = ctx.getImageData(Math.floor(f.x * k) - 1, Math.floor(f.top * k) - 1, Math.ceil(f.w * k) + 2, Math.ceil(f.h * k) + 2).data;
          let inked = false;
          for (let i = 0; i < area.length; i += 4) if (area[i] + area[i + 1] + area[i + 2] < 500) { inked = true; break; }
          if (!inked) node.classList.add('outline', f.kind);
        }
        if (f.kind === 'radio') { node.textContent = state.answers[f.key] === f.value ? '●' : ''; node.classList.add('check'); continue; }
        if (f.kind === 'check') {
          const v = state.answers[f.key];
          node.textContent = v === 'keep' ? '✓' : v === 'cut' ? '✕' : '';
          if (v === 'cut') {
            const line = el('div', 'strike');
            Object.assign(line.style, { left: (f.x + 18) + 'pt', top: (f.top + 5) + 'pt', width: Math.min(220, f.label.length * 4.7) + 'pt' });
            sheet.append(line);
          }
          continue;
        }
        const text = answerText(f);
        if (!text) continue;
        const rest = placeText(node, text, f.h < 25 ? 11 : 10.5);
        if (rest) overflow.push({ f, rest });
      }
    }
  } finally { host.remove(); }
  if (overflow.length) {
    const more = el('div', 'continued'); more.append(el('p', 'h', 'Continued answers'));
    for (const { f, rest } of overflow) {
      const box = el('div', 'item' + (rest.length > 700 ? ' long' : ''));
      box.append(el('p', 'label', `${f.name} (from page ${f.page})`), el('div', 'answer', rest));
      more.append(box);
    }
    root.append(more);
  }
  return root;
}

async function buildDocument(style, only) {
  return style === 1 || style === 4 ? textDocument(style, only) : pageDocument(style, only);
}

async function printStyle(style) {
  const doc = await buildDocument(style);
  const target = $('print'); target.textContent = ''; target.append(doc);
  const bg = style === 3 ? CREAM : '#fff';
  // Original pages are full-bleed; text styles use 1 inch margins.
  $('pageRule').textContent = (style === 2 || style === 3)
    ? `@page { size: letter portrait; margin: 0; } @media print { html, body { background: ${bg} !important; } }`
    : '@page { size: letter portrait; margin: 1in; } @media print { html, body { background: #fff !important; } }';
  await document.fonts.ready;
  await Promise.all([...target.querySelectorAll('img')].map(i => i.decode()));
  const title = document.title;
  const passage = state.pages.flatMap(p => p.fields).find(f => /passage/i.test(f.name) && f.kind === 'line');
  const when = state.pages.flatMap(p => p.fields).find(f => f.kind === 'date');
  const name = (current().name || [passage && answerText(passage), when && state.answers[when.key]].filter(Boolean).join(' ') || current().title)
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim();
  if (name) document.title = name; // becomes the suggested file name
  window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
  window.print();
}

async function openChooser() {
  if (state.timer) flush();
  $('chooser').hidden = false; document.body.classList.add('modal');
  const list = $('styles'); list.textContent = '';
  const sample = state.pages.find(p => p.fields.some(f => state.answers[f.key])) || state.pages.find(p => p.fields.length);
  const jobs = [];
  for (const s of STYLES) {
    const card = el('div', 'stylecard');
    const frame = el('div', 'preview s' + s.id), paper = el('div', 'paper');
    frame.append(paper);
    const use = el('button', 'primary', 'Use ' + s.name); use.dataset.style = s.id;
    use.addEventListener('click', async () => {
      use.disabled = true; use.textContent = 'Preparing…';
      try { await printStyle(s.id); }
      catch (e) { console.error(e); alert('Could not prepare the PDF: ' + e.message); }
      use.disabled = false; use.textContent = 'Use ' + s.name;
    });
    card.append(el('h3', '', s.name), el('p', '', s.note), frame, use);
    list.append(card);
    jobs.push({ s, frame, paper });
  }
  for (const { s, frame, paper } of jobs) {
    const doc = await buildDocument(s.id, sample.n);
    const more = doc.querySelector('.continued'); if (more) more.remove();
    paper.append(doc);
    paper.style.transform = `scale(${frame.clientWidth / 816})`;
  }
}
function scalePreviews() {
  document.querySelectorAll('.preview').forEach(f => { f.firstChild.style.transform = `scale(${f.clientWidth / 816})`; });
}
window.addEventListener('resize', scalePreviews);
function closeChooser() { $('chooser').hidden = true; document.body.classList.remove('modal'); }
$('saveBtn').addEventListener('click', openChooser);
$('closeChooser').addEventListener('click', closeChooser);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeChooser(); });
