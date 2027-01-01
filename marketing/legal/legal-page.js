// CopHub published legal document viewer. Renders only documents returned by
// the public Supabase RPC (published + effective). Drafts never exist in this asset.
(function () {
  var CFG = window.COPHUB_LEGAL_CONFIG || {};
  var root = document.getElementById('legal-document');
  var meta = document.getElementById('legal-meta');
  var nav = document.getElementById('legal-nav');
  if (!root) return;
  var KEY = root.getAttribute('data-document-key');
  function el(tag, text) { var n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; }
  function addInline(parent, text) {
    // Controlled corpus supports **bold** only; everything else is textContent.
    String(text || '').split(/(\*\*[^*]+\*\*)/g).forEach(function (part) {
      if (!part) return;
      if (part.slice(0, 2) === '**' && part.slice(-2) === '**') parent.appendChild(el('strong', part.slice(2, -2)));
      else parent.appendChild(document.createTextNode(part));
    });
  }
  function renderMarkdown(md) {
    var frag = document.createDocumentFragment();
    var lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    var para = [], list = null;
    function flushPara() { if (para.length) { var p = el('p'); para.forEach(function (line, i) { if (i) p.appendChild(el('br')); addInline(p, line); }); frag.appendChild(p); para = []; } }
    function closeList() { if (list) { frag.appendChild(list); list = null; } }
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) { flushPara(); closeList(); return; }
      var h = line.match(/^(#{1,3})\s+(.*)$/);
      if (h) { flushPara(); closeList(); var hd = el('h' + h[1].length); addInline(hd, h[2]); frag.appendChild(hd); return; }
      var b = line.match(/^[*-]\s+(.*)$/);
      if (b) { flushPara(); if (!list) list = el('ul'); var li = el('li'); addInline(li, b[1]); list.appendChild(li); return; }
      closeList(); para.push(line);
    });
    flushPara(); closeList(); return frag;
  }
  function fmtDate(iso) {
    if (!iso) return 'To be assigned upon approval.';
    var parts = String(iso).slice(0, 10).split('-');
    if (parts.length !== 3) return String(iso);
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }
  function pending(title, detail) {
    root.textContent = '';
    var wrap = el('div', null); wrap.className = 'pending';
    var strong = el('strong', title); wrap.appendChild(strong);
    wrap.appendChild(el('p', detail));
    wrap.style.marginBottom = '0'; root.appendChild(wrap);
    if (meta) meta.textContent = 'Version 1.0 · Not yet published';
    document.documentElement.setAttribute('data-legal-state', 'pending');
  }
  function renderDoc(doc) {
    root.textContent = '';
    var header = el('div'); header.className = 'doc';
    var h = el('h1', doc.title); header.appendChild(h);
    var info = el('p'); info.className = 'meta';
    info.textContent = 'Company: ' + (CFG.company && CFG.company.legalName || 'CopHub LLC') + '\nVersion: ' + doc.version + '\nEffective Date: ' + fmtDate(doc.effective_date);
    header.appendChild(info);
    var body = renderMarkdown(doc.content_md);
    header.appendChild(body);
    root.appendChild(header);
    if (meta) meta.textContent = 'Version ' + doc.version + ' · Effective ' + fmtDate(doc.effective_date);
    document.documentElement.setAttribute('data-legal-state', 'published');
  }
  function renderNav(docs) {
    if (!nav) return;
    var staticLinks = Array.prototype.slice.call(document.querySelectorAll('[data-public-doc]'));
    nav.textContent = '';
    staticLinks.forEach(function (a) {
      var key = a.getAttribute('data-public-doc');
      if (key === KEY) return;
      var hit = docs.find(function (d) { return d.key === key; });
      var link = el('a', hit ? hit.short_title || hit.title : (a.getAttribute('data-fallback-label') || key));
      link.href = a.getAttribute('href');
      nav.appendChild(link);
    });
    var support = el('a', 'Contact Support'); support.href = 'mailto:support@cophub.app?subject=CopHub%20Legal%20Question'; nav.appendChild(support);
  }
  if (!CFG.supabaseUrl || !CFG.supabaseKey) { pending('Legal documents unavailable', 'The document service is not configured. Please contact support@cophub.app.'); return; }
  fetch(CFG.supabaseUrl + '/rest/v1/rpc/legal_public_documents', {
    method: 'POST', cache: 'no-store',
    headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + CFG.supabaseKey, 'Content-Type': 'application/json' },
    body: '{}'
  }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (data) {
    var docs = (data && data.documents) || [];
    renderNav(docs);
    var doc = docs.find(function (d) { return d.document_key === KEY; });
    if (!doc) { pending('Not yet published', 'This legal document is still a draft pending owner and attorney review. It is not an effective agreement. Questions may be sent to support@cophub.app.'); return; }
    renderDoc(doc);
  }).catch(function () {
    pending('Unable to load published document', 'Check your connection and try again. If this continues, contact support@cophub.app. Draft documents are never shown here.');
  });
})();