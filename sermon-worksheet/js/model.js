// Reads the user's PDF at runtime. No worksheet text is stored in this code.
'use strict';

// Letter-spaced headings arrive as "W O R D"; close them up.
function unspace(s) {
  const spaced = /^(\S ){2,}\S( ?[,:?])?$/.test(s) || /^\S \S$/.test(s);
  return { text: spaced ? s.replace(/ /g, '') : s, spaced };
}

async function textRuns(page, vp) {
  const content = await page.getTextContent();
  const items = content.items.filter(i => i.str.trim()).map(i => {
    const u = unspace(i.str.trim());
    const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
    return { text: u.text, spaced: u.spaced, x, y,
             w: i.width, size: Math.hypot(i.transform[0], i.transform[1]) };
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of items) {
    const r = rows.find(r => Math.abs(r.y - it.y) < 2 && it.x - (r.x + r.w) < 14 && it.x >= r.x
                             && Math.abs(r.size - it.size) < 2);
    if (r) {
      const gap = it.x - (r.x + r.w);
      r.text += (gap > 1 ? ' ' : '') + it.text;
      r.w = it.x + it.w - r.x;
      r.spaced = r.spaced || it.spaced;
    } else rows.push({ ...it });
  }
  return rows;
}

function paragraphs(rows) {
  const out = [];
  for (const r of rows) {
    const p = out.find(p => Math.abs(p.x - r.x) < 3 && r.y - p.lastY > 0 && r.y - p.lastY <= Math.max(23, p.size * 1.7)
                            && (Math.abs(p.size - r.size) < 2 || p.size > 18 && r.size < 14));
    if (p) { p.text += ' ' + r.text; p.lastY = r.y; }
    else out.push({ type: 'text', text: r.text, x: r.x, y: r.y, lastY: r.y, size: r.size });
  }
  return out;
}

// A line near the top that recurs on other pages (page numbers aside) is a running header.
function dropRunningHeaders(all) {
  const sig = r => Math.round(r.x / 4) + ':' + Math.round(r.y / 4) + ':' + r.text.replace(/\d+/g, '');
  const count = {};
  all.forEach(rows => new Set(rows.filter(r => r.y < 70).map(sig)).forEach(k => count[k] = (count[k] || 0) + 1));
  return all.map(rows => rows.filter(r => !(r.y < 70 && count[sig(r)] > 1)));
}

async function readModel(doc) {
  const pages = [], seen = {}, texts = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    texts.push(await textRuns(page, page.getViewport({ scale: 1 })));
  }
  const cleaned = dropRunningHeaders(texts);
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const annots = (await page.getAnnotations()).filter(a => a.subtype === 'Widget' && !a.hidden &&
      (a.fieldType === 'Tx' || a.fieldType === 'Ch' || a.checkBox || a.radioButton));
    const crossOut = cleaned[n - 1].some(r => /cross out/i.test(r.text));
    const fields = annots.map(a => {
      const r = vp.convertToViewportRectangle(a.rect);
      const x = Math.min(r[0], r[2]), top = Math.min(r[1], r[3]), w = Math.abs(r[2] - r[0]), h = Math.abs(r[3] - r[1]);
      let key = a.fieldName || `p${n}_${Math.round(x)}_${Math.round(top)}`;
      if (!a.radioButton) { // radio buttons share one name on purpose
        seen[key] = (seen[key] || 0) + 1;
        if (seen[key] > 1) key += '#' + seen[key];
      }
      const kind = a.checkBox ? 'check' : a.radioButton ? 'radio' : a.fieldType === 'Ch' ? 'choice'
        : /\bdate\b/i.test(a.fieldName) ? 'date' : a.multiLine ? 'area' : 'line';
      let initial = typeof a.fieldValue === 'string' ? a.fieldValue : Array.isArray(a.fieldValue) ? a.fieldValue[0] || '' : '';
      if (kind === 'check') initial = initial && initial !== 'Off' ? 'keep' : '';
      if (kind === 'radio') initial = initial === a.buttonValue ? initial : '';
      if (kind === 'date' && !/^\d{4}-\d\d-\d\d$/.test(initial)) initial && (a.asText = true);
      return { type: 'field', kind: a.asText ? 'line' : kind, key, name: a.fieldName || 'Field', page: n, x, top, w, h, initial,
               value: a.buttonValue, options: a.options || [], crossOut, label: [], prompt: [] };
    });
    const toggle = f => f.kind === 'check' || f.kind === 'radio';
    const rest = [];
    for (const r of cleaned[n - 1]) {
      let f = fields.find(f => toggle(f) && r.x > f.x && r.x - (f.x + f.w) < 16 && r.y > f.top - 2 && r.y < f.top + f.h + 4);
      if (!f) f = fields.find(f => !toggle(f) && r.x < f.x && f.x - r.x < 70 && r.x + r.w < f.x && r.y > f.top && r.y <= f.top + f.h + 3);
      if (!f && r.size < 13) f = fields.filter(f => !toggle(f) && r.x >= f.x - 4 && r.x < f.x + f.w && f.top - r.y >= -4 && f.top - r.y <= 50)
                                     .sort((a, b) => (a.top - r.y) - (b.top - r.y))[0];
      if (!f) { rest.push(r); continue; }
      if (!toggle(f) && r.y >= f.top - 2 && r.x >= f.x - 4) f.tight = true; // label sits on the field's top edge
      if (toggle(f) || r.spaced) f.label.push(r.text); else f.prompt.push(r.text);
    }
    for (const f of fields) {
      f.label = f.label.join(' ') || (f.kind === 'radio' ? f.name + ': ' + f.value : f.name);
      f.prompt = f.prompt.join(' ');
      if (f.prompt.toLowerCase() === f.label.toLowerCase()) f.prompt = '';
      f.y = toggle(f) ? f.top + 8 : f.top;
    }
    const blocks = [...paragraphs(rest), ...fields].sort((a, b) => (Math.abs(a.y - b.y) < 12 ? a.x - b.x : a.y - b.y));
    // Checklists read down the left column, then the right.
    const checks = blocks.filter(b => b.kind === 'check');
    if (checks.length) {
      const at = blocks.indexOf(checks[0]);
      const others = blocks.filter(b => b.kind !== 'check');
      checks.sort((a, b) => Math.round(a.x - b.x) || a.top - b.top);
      others.splice(at, 0, ...checks);
      pages.push({ n, width: vp.width, height: vp.height, blocks: others, fields });
    } else pages.push({ n, width: vp.width, height: vp.height, blocks, fields });
  }
  return pages;
}
