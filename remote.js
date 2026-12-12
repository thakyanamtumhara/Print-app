(function () {
  var API = 'https://track.sale91.com';
  try { if (localStorage.getItem('printApi')) API = localStorage.getItem('printApi'); } catch (e) {}
  var A4W = 2480, A4H = 3508, PAD = 58, GAP = 25;
  var MAX_B64 = 9.3 * 1024 * 1024;
  var FINAL = { printed: 1, done: 1, error: 1, cancelled: 1, gone: 1 };

  function ls(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    } catch (e) { return null; }
  }
  function key() { return ls('printKey') || ''; }
  function inApk() { try { return !!(window.AndroidBridge && window.AndroidBridge.isAndroid()); } catch (e) { return false; } }
  var directBadUntil = 0;
  function nsdFound() { try { return !!window.AndroidBridge.isPrinterConnected(); } catch (e) { return false; } }
  function agentOf(n) {
    var s = String(n || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    var a = s ? 'phone-' + s : 'phone';
    if (a.length > 24) a = a.slice(0, 24).replace(/-+$/, '');
    return a;
  }
  function keyNameOk() {
    try {
      var kn = ls('printKeyName');
      if (!kn) return true;
      return agentOf(kn) === agentOf(qcfg().deviceName);
    } catch (e) { return true; }
  }
  function directAvailable() {
    if (!inApk()) return false;
    if (key() && Date.now() < directBadUntil) return false;
    var fresh = ready && Date.now() - readyAt < 45000;
    if (fresh && key() && qcfg().running && keyNameOk()) return !!ready.here;
    if (nsdFound()) return true;
    return !!(fresh && ready.here);
  }
  function trail() {
    var fresh = ready && Date.now() - readyAt < 45000;
    return ' [here=' + (fresh ? (ready.here ? 1 : 0) : '?') + ' nsd=' + (nsdFound() ? 1 : 0) + ' relay=' + (qcfg().running ? 1 : 0) + ' key=' + (key() ? 1 : 0) + (keyNameOk() ? '' : ' name=0') + ']';
  }
  function beforeSend(m) {
    return /printer not responding|failed to connect|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|No route to host|Network is unreachable|connect timed out|Unable to resolve host/i.test(m || '');
  }
  function qcfg() {
    try { return JSON.parse(window.AndroidBridge.getQueueConfig() || '{}') || {}; } catch (e) { return {}; }
  }
  var autoTried = 0;
  function autoPair() {
    return new Promise(function (resolve) {
      if (!inApk() || key() || ls('printAutoBlocked')) return resolve(!!key());
      var cfg = qcfg();
      if (!cfg.token) return resolve(false);
      autoTried = Date.now();
      var x = new XMLHttpRequest();
      x.open('POST', API + '/api/print/k/autopair', true);
      x.timeout = 15000;
      x.setRequestHeader('Content-Type', 'application/json');
      x.setRequestHeader('x-print-token', cfg.token);
      x.onload = function () {
        var j = {};
        try { j = JSON.parse(x.responseText) || {}; } catch (e) {}
        if (x.status === 200 && j.key) { ls('printKey', j.key); ls('printKeyName', j.name || ''); refreshReady(); renderBar(); return resolve(true); }
        if (j.blocked) ls('printAutoBlocked', '1');
        resolve(false);
      };
      x.onerror = x.ontimeout = function () { resolve(false); };
      x.send(JSON.stringify({ name: cfg.deviceName || defaultName() }));
    });
  }
  function useInternet() {
    if (!inApk()) return true;
    if (directAvailable()) return false;
    return !!key();
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function hhmm(t) {
    try { return new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; }
  }

  function api(method, path, body, onProgress) {
    return new Promise(function (resolve) {
      var x = new XMLHttpRequest();
      x.open(method, API + path, true);
      x.timeout = body ? 180000 : 15000;
      if (key()) x.setRequestHeader('x-print-key', key());
      if (body) x.setRequestHeader('Content-Type', 'application/json');
      if (onProgress && x.upload) x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = function () {
        var j = null;
        try { j = JSON.parse(x.responseText); } catch (e) {}
        resolve({ status: x.status, body: j || {} });
      };
      x.onerror = function () { resolve({ status: 0, body: { error: 'No internet. Check the connection and try again.' } }); };
      x.ontimeout = function () { resolve({ status: 0, body: { error: 'The internet is too slow. Try again.' } }); };
      x.send(body ? JSON.stringify(body) : null);
    });
  }

  var seenRep = {};
  function report(t, msg, extra) {
    try {
      var k = t + '|' + (msg || '');
      if (seenRep[k] && Date.now() - seenRep[k] < 600000) return;
      seenRep[k] = Date.now();
      var cfg = {};
      try { if (window.AndroidBridge && window.AndroidBridge.getQueueConfig) cfg = JSON.parse(window.AndroidBridge.getQueueConfig() || '{}'); } catch (e) {}
      var ver = '';
      try { if (window.AndroidBridge) ver = (String(window.AndroidBridge.getAppVersion()).match(/build\s*(\d+)/i) || [])[1] || ''; } catch (e) {}
      var ua = navigator.userAgent || '';
      var body = {
        t: t, msg: String(msg || '').slice(0, 300), v: window.PRINT_WEB_VERSION || '', b: ver,
        m: ((ua.match(/;\s?([^;)]+)\s+Build\//) || [])[1] || (/Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /iPhone/.test(ua) ? 'iPhone' : 'browser')).slice(0, 40),
        n: (cfg.deviceName || ls('printKeyName') || ls('printDeviceName') || '').slice(0, 40),
        paired: !!key(), relay: !!cfg.running
      };
      if (extra) for (var x in extra) body[x] = extra[x];
      body._at = Date.now();
      var q = repQ();
      q.push(body);
      ls('rpRepQ', JSON.stringify(q.slice(-20)));
      flushReports();
    } catch (e) {}
  }
  function repQ() {
    try { var q = JSON.parse(ls('rpRepQ') || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; }
  }
  var flushing = false;
  function flushReports() {
    if (flushing) return;
    var q = repQ();
    if (!q.length) return;
    flushing = true;
    var body = {};
    for (var k in q[0]) if (k !== '_at') body[k] = q[0][k];
    if (q[0]._at && Date.now() - q[0]._at > 120000 && body.t !== 'hello') body.msg = (body.msg + ' (at ' + hhmm(q[0]._at) + ')').slice(0, 300);
    var xr = new XMLHttpRequest();
    xr.open('POST', API + '/api/print/k/report', true);
    xr.timeout = 15000;
    xr.setRequestHeader('Content-Type', 'application/json');
    xr.onload = function () {
      flushing = false;
      if (xr.status === 429 || xr.status >= 500) return;
      var rest = repQ();
      if (rest.length && rest[0]._at === q[0]._at && rest[0].t === q[0].t) rest.shift();
      ls('rpRepQ', rest.length ? JSON.stringify(rest) : null);
      if (rest.length) flushReports();
    };
    xr.onerror = xr.ontimeout = function () { flushing = false; };
    xr.send(JSON.stringify(body));
  }

  var card, cardIcon, cardText, cardSub, cardBtn, cardBtn2, sheet, codeInput, nameInput, sheetMsg, sheetGo;

  function buildUi() {
    card = document.createElement('div');
    card.className = 'rp-card';
    card.innerHTML = '<div class="rp-ic"></div><div class="rp-tx"><div class="rp-t"></div><div class="rp-s"></div></div><button class="rp-b2"></button><button class="rp-b"></button>';
    cardIcon = card.querySelector('.rp-ic'); cardText = card.querySelector('.rp-t'); cardSub = card.querySelector('.rp-s');
    cardBtn = card.querySelector('.rp-b'); cardBtn2 = card.querySelector('.rp-b2');
    var bar = document.querySelector('.bottom-bar');
    if (bar) bar.insertBefore(card, bar.firstChild);

    sheet = document.createElement('div');
    sheet.className = 'rp-sheet';
    sheet.innerHTML =
      '<div class="rp-box">' +
      '<div class="rp-h">Connect this device</div>' +
      '<div class="rp-p">Then it can print at the godam printer from anywhere, on any internet.</div>' +
      '<div class="rp-p">On a phone or laptop where you are logged in to the dashboard as owner, open<br><b>track.sale91.com/print/pair</b><br>and type the code shown there:</div>' +
      '<input class="rp-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456">' +
      '<div class="rp-p rp-small">Name of this device</div>' +
      '<input class="rp-name" maxlength="40">' +
      '<div class="rp-msg"></div>' +
      '<button class="rp-go">Connect</button>' +
      '<a class="rp-link" target="_blank" rel="noopener" href="' + API + '/print/pair">Open the code page</a>' +
      '<button class="rp-search">Search for the godam printer again</button>' +
      '<button class="rp-cancel">Close</button>' +
      '</div>';
    document.body.appendChild(sheet);
    codeInput = sheet.querySelector('.rp-code'); nameInput = sheet.querySelector('.rp-name');
    sheetMsg = sheet.querySelector('.rp-msg'); sheetGo = sheet.querySelector('.rp-go');
    if (inApk()) sheet.querySelector('.rp-link').style.display = 'none';
    else sheet.querySelector('.rp-search').style.display = 'none';
    sheet.querySelector('.rp-search').onclick = function () {
      try { window.AndroidBridge.rediscoverPrinter(); } catch (e) {}
      closeSheet();
      toast('Searching for the printer…');
    };
    sheet.querySelector('.rp-cancel').onclick = closeSheet;
    sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSheet(); });
    sheetGo.onclick = function () { pairWith(codeInput.value, nameInput.value); };
    codeInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') pairWith(codeInput.value, nameInput.value); });
  }

  function defaultName() {
    var n = '';
    try {
      if (window.AndroidBridge && window.AndroidBridge.getQueueConfig) n = (JSON.parse(window.AndroidBridge.getQueueConfig() || '{}').deviceName || '');
    } catch (e) {}
    if (!n) n = ls('printDeviceName') || '';
    if (!n) {
      var ua = navigator.userAgent || '';
      var m = ua.match(/;\s?([^;)]+)\s+Build\//);
      if (m) n = m[1];
      else if (/Macintosh/.test(ua)) n = 'MacBook';
      else if (/Windows/.test(ua)) n = 'Windows laptop';
      else if (/iPhone/.test(ua)) n = 'iPhone';
      else n = 'Device';
    }
    return n.trim().slice(0, 40);
  }

  function openSheet(msg) {
    sheet.classList.add('show');
    codeInput.value = '';
    nameInput.value = defaultName();
    sheetMsg.textContent = msg || '';
    sheetMsg.className = 'rp-msg';
    sheetGo.disabled = false;
    setTimeout(function () { try { codeInput.focus(); } catch (e) {} }, 150);
  }
  function closeSheet() { sheet.classList.remove('show'); }

  function pairWith(code, name, quiet) {
    code = String(code || '').replace(/\D/g, '');
    if (code.length !== 6) { sheetMsg.textContent = 'Type the 6-digit code.'; sheetMsg.className = 'rp-msg rp-warn'; return; }
    sheetGo.disabled = true;
    sheetMsg.textContent = 'Connecting…'; sheetMsg.className = 'rp-msg';
    api('POST', '/api/print/k/pair', { code: code, name: (name || defaultName()) }).then(function (r) {
      sheetGo.disabled = false;
      if (r.status === 200 && r.body.key) {
        ls('printKey', r.body.key);
        ls('printKeyName', r.body.name || '');
        closeSheet();
        toast('✓ Connected. This device can now print at the godam from anywhere.');
        refreshReady();
        renderBar();
        if (pendingPrint) { pendingPrint = false; printClicked(); }
      } else {
        if (quiet) toast(r.body.error || 'Could not connect', true);
        else openSheet();
        sheetMsg.textContent = r.body.error || 'Could not connect. Try again.';
        sheetMsg.className = 'rp-msg rp-warn';
      }
    });
  }

  function toast(m, bad) {
    try { if (window.PrintApp && window.PrintApp.toast) return window.PrintApp.toast(m, bad); } catch (e) {}
  }

  var ready = null, readyAt = 0;
  function refreshReady() {
    if (!key() || document.hidden) return;
    api('GET', '/api/print/k/ready').then(function (r) {
      if (r.status === 401) { ls('printKey', null); ready = null; renderBar(); return; }
      if (r.status === 200) { ready = r.body; readyAt = Date.now(); }
      renderBar();
      if (current && current.status === 'queued') paintJob();
    });
  }
  function readyWords() {
    if (!ready || ready.canPrintNow == null) return { ok: null, t: 'Godam printer · via internet' };
    var issue = printerIssue(ready.printerReasons);
    if (ready.canPrintNow > 0 && issue) return { ok: false, t: 'Godam printer: ' + issue };
    if (ready.canPrintNow > 0) return { ok: true, t: 'Godam printer ✓ ready' };
    if (ready.stateCode === 'PRINTER_UNREACHABLE') return { ok: false, t: '⚠ Godam printer is off' };
    return { ok: false, t: '⚠ No device on at godam' };
  }
  function printerIssue(rs) {
    if (!rs || !rs.length) return '';
    var s = rs.join(' ');
    if (/media-empty|media-needed/.test(s)) return '⚠ paper is empty';
    if (/media-jam/.test(s)) return '⚠ paper jam';
    if (/toner-empty|marker-supply-empty/.test(s)) return '⚠ toner is empty';
    if (/door-open|cover-open/.test(s)) return '⚠ printer cover is open';
    if (/paused/.test(s)) return '⚠ printer is paused';
    return '';
  }

  function renderBar() {
    var txt = document.getElementById('printerText');
    var dot = document.getElementById('printerDot');
    var btn = document.getElementById('printBtnLabel');
    var direct = directAvailable();
    if (btn) btn.textContent = useInternet() ? 'Print at godam' : 'Print';
    if (direct || !txt) return;
    if (!key() && inApk()) return;
    if (!key()) {
      txt.innerHTML = 'Godam printer · <b class="rp-connect">Connect ›</b>';
      if (dot) { dot.classList.remove('connected'); dot.classList.add('neutral'); }
      return;
    }
    var w = readyWords();
    txt.textContent = w.t;
    if (dot) {
      dot.classList.remove('connected', 'neutral');
      if (w.ok) dot.classList.add('connected'); else if (w.ok === null) dot.classList.add('neutral');
    }
  }

  function loadImg(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { rej(new Error('A page could not be read')); };
      im.src = src;
    });
  }
  function canvasJpeg(c, q) {
    return new Promise(function (res) {
      if (c.toBlob) {
        c.toBlob(function (b) {
          if (!b) return res(dataUrlBytes(c.toDataURL('image/jpeg', q)));
          var fr = new FileReader();
          fr.onload = function () { res(new Uint8Array(fr.result)); };
          fr.readAsArrayBuffer(b);
        }, 'image/jpeg', q);
      } else res(dataUrlBytes(c.toDataURL('image/jpeg', q)));
    });
  }
  function dataUrlBytes(u) {
    var b = atob(u.slice(u.indexOf(',') + 1));
    var a = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return a;
  }
  function bytesB64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }

  async function renderSheets(sheets, q, onStep) {
    var out = [];
    var c = document.createElement('canvas');
    c.width = A4W; c.height = A4H;
    var g = c.getContext('2d');
    for (var i = 0; i < sheets.length; i++) {
      if (onStep) onStep(i, sheets.length);
      g.fillStyle = '#fff'; g.fillRect(0, 0, A4W, A4H);
      g.imageSmoothingEnabled = true;
      try { g.imageSmoothingQuality = 'high'; } catch (e) {}
      for (var j = 0; j < sheets[i].length; j++) {
        var d = sheets[i][j];
        var im = await loadImg(d.src);
        var r = d.place(im.naturalWidth || im.width, im.naturalHeight || im.height);
        if (r.rot) {
          g.save();
          g.translate(r.x + r.w, r.y);
          g.rotate(Math.PI / 2);
          g.drawImage(im, 0, 0, r.h, r.w);
          g.restore();
        } else g.drawImage(im, r.x, r.y, r.w, r.h);
      }
      out.push(await canvasJpeg(c, q));
      await new Promise(function (r2) { setTimeout(r2, 0); });
    }
    c.width = 0; c.height = 0;
    return out;
  }

  function cellPlacer(layout, j) {
    var cols = layout === 4 ? 2 : 1;
    var rows = layout === 2 ? 2 : layout === 3 ? 3 : layout === 4 ? 2 : 1;
    var cw = Math.floor((A4W - 2 * PAD - (cols - 1) * GAP) / cols);
    var ch = Math.floor((A4H - 2 * PAD - (rows - 1) * GAP) / rows);
    var x0 = PAD + (j % cols) * (cw + GAP), y0 = PAD + Math.floor(j / cols) * (ch + GAP);
    return function (w, h) {
      var s = Math.min(cw / w, ch / h);
      var sw = Math.max(1, Math.floor(w * s)), sh = Math.max(1, Math.floor(h * s));
      return { x: x0 + Math.floor((cw - sw) / 2), y: y0 + Math.floor((ch - sh) / 2), w: sw, h: sh };
    };
  }
  function fitPlacer() {
    var cw = A4W - 2 * PAD, ch = A4H - 2 * PAD;
    return function (w, h) {
      var rot = w > h;
      var W = rot ? h : w, H = rot ? w : h;
      var s = Math.min(cw / W, ch / H);
      var sw = Math.max(1, Math.floor(W * s)), sh = Math.max(1, Math.floor(H * s));
      return { x: PAD + Math.floor((cw - sw) / 2), y: PAD + Math.floor((ch - sh) / 2), w: sw, h: sh, rot: rot };
    };
  }

  function jpegPdf(pages) {
    var enc = function (s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; };
    var chunks = [], offs = [], pos = 0;
    function put(x) { var b = typeof x === 'string' ? enc(x) : x; chunks.push(b); pos += b.length; }
    function obj(n, body, stream) {
      offs[n] = pos;
      put(n + ' 0 obj\n' + body);
      if (stream) { put('stream\n'); put(stream); put('\nendstream'); }
      put('\nendobj\n');
    }
    var n = pages.length;
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    var kids = [];
    for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>');
    var cs = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    for (var p = 0; p < n; p++) {
      var b = 3 + p * 3;
      obj(b, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + (b + 2) + ' 0 R >> >> /Contents ' + (b + 1) + ' 0 R >>');
      obj(b + 1, '<< /Length ' + cs.length + ' >>\n', enc(cs));
      obj(b + 2, '<< /Type /XObject /Subtype /Image /Width ' + A4W + ' /Height ' + A4H + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pages[p].length + ' >>\n', pages[p]);
    }
    var total = 3 + n * 3;
    var xref = pos;
    var x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var k = 1; k < total; k++) x += ('000000000' + offs[k]).slice(-10) + ' 00000 n \n';
    put(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var all = new Uint8Array(pos), o = 0;
    for (var c = 0; c < chunks.length; c++) { all.set(chunks[c], o); o += chunks[c].length; }
    return all;
  }

  function isA4Portrait(sz) { return sz && Math.abs(sz[0] - 595.28) < 8 && Math.abs(sz[1] - 841.89) < 8; }

  async function buildPdf(st, onStep) {
    var layout = st.layout;
    var sel = [];
    for (var i = 0; i < st.pageImages.length; i++) if (st.selected[i] !== false) sel.push(i);
    if (!sel.length) throw new Error('Select at least one page.');
    var allSel = sel.length === st.pageImages.length;
    if (st.contentType === 'pdf' && layout === 1 && allSel && !st.eraser && st.origPdf &&
        st.pageSizes.length === st.pageImages.length && st.pageSizes.every(isA4Portrait)) {
      var b64o = bytesB64(st.origPdf);
      if (b64o.length <= MAX_B64) return { b64: b64o, pages: sel.length, how: 'original' };
    }
    var sheets = [];
    if (st.contentType === 'image') {
      var cells = [];
      for (var c = 0; c < layout; c++) cells.push({ src: st.pageImages[0], place: layout === 1 ? fitPlacer() : cellPlacer(layout, c) });
      sheets.push(cells);
    } else if (layout === 1 && st.contentType === 'pdf' && !st.eraser) {
      sel.forEach(function (ix) {
        sheets.push([{ src: st.pageImages[ix], place: fitPlacer() }]);
      });
    } else {
      for (var s = 0; s < sel.length; s += layout) {
        var cs = [];
        for (var j = 0; j < layout && s + j < sel.length; j++) cs.push({ src: st.pageImages[sel[s + j]], place: cellPlacer(layout, j) });
        sheets.push(cs);
      }
    }
    var qs = [0.85, 0.7, 0.55];
    for (var qi = 0; qi < qs.length; qi++) {
      var jp = await renderSheets(sheets, qs[qi], onStep);
      var b64 = bytesB64(jpegPdf(jp));
      if (b64.length <= MAX_B64) return { b64: b64, pages: sheets.length, how: 'sheets' };
    }
    throw new Error('Too many pages to send at once. Select fewer pages and send again.');
  }

  var jobs = [];
  try { jobs = JSON.parse(ls('printJobs') || '[]') || []; } catch (e) { jobs = []; }
  function saveJobs() { ls('printJobs', JSON.stringify(jobs.slice(-6))); }
  var sending = false, pendingPrint = false, lastFail = '';

  function show(icon, title, sub, btn, onBtn, btn2, onBtn2, tone) {
    card.className = 'rp-card show' + (tone ? ' rp-' + tone : '');
    cardIcon.textContent = icon || '';
    cardText.textContent = title || '';
    cardSub.textContent = sub || '';
    cardSub.style.display = sub ? '' : 'none';
    cardBtn.style.display = btn ? '' : 'none';
    cardBtn.textContent = btn || '';
    cardBtn.onclick = onBtn || null;
    cardBtn2.style.display = btn2 ? '' : 'none';
    cardBtn2.textContent = btn2 || '';
    cardBtn2.onclick = onBtn2 || null;
    lift(card.offsetHeight + 8);
  }
  function hide() { card.className = 'rp-card'; lift(0); }
  function lift(h) {
    var e = document.getElementById('eraserToggle'), u = document.getElementById('undoBtn');
    if (e) e.style.bottom = (180 + h) + 'px';
    if (u) u.style.bottom = (230 + h) + 'px';
  }

  async function printClicked() {
    var st = window.PrintApp && window.PrintApp.state();
    if (!st || st.contentType === 'label' || !st.pageImages.length) { toast('Open a file first (PDF or photo).', true); return; }
    if (!st.ready) { toast('Still preparing pages — try again in a moment.'); return; }
    if (!key() && inApk()) {
      var okp = await autoPair();
      if (!okp) { toast(ls('printAutoBlocked') ? 'This phone was removed by the owner from printing from anywhere.' : 'Could not connect this phone. Check the internet and try again.', true); return; }
    }
    if (!key()) { pendingPrint = true; openSheet(); return; }
    if (sending) return;
    sending = true;
    var btn = document.getElementById('printBtn');
    if (btn) btn.disabled = true;
    var name = st.name || (st.contentType === 'image' ? 'photo' : 'file.pdf');
    try {
      try { window.PrintApp.bake(); st = window.PrintApp.state(); } catch (e) {}
      show('⏳', 'Preparing pages…', '', null, null, null, null, 'blue');
      var pdf = await buildPdf(st, function (i, n) { if (n > 1) show('⏳', 'Preparing page ' + (i + 1) + ' of ' + n + '…', '', null, null, null, null, 'blue'); });
      show('⏳', 'Sending to the godam printer…', '', null, null, null, null, 'blue');
      var r = await api('POST', '/api/print/k/send', { pdfB64: pdf.b64, name: name, pages: pdf.pages, duplex: !!st.duplex, copies: 1 }, function (f) {
        show('⏳', 'Sending… ' + Math.round(f * 100) + '%', '', null, null, null, null, 'blue');
      });
      if (r.status === 401) {
        ls('printKey', null); renderBar(); hide();
        if (inApk()) { toast('This phone is not connected any more. Tap Print again.', true); return; }
        pendingPrint = true; openSheet(); sheetMsg.textContent = 'This device is not connected any more. Connect it again.'; sheetMsg.className = 'rp-msg rp-warn'; return;
      }
      if (r.status !== 200 || !r.body.id) {
        report('send_fail', (r.body.error || ('Error ' + r.status)));
        show('⚠', 'Not sent', r.body.error || ('Error ' + r.status), 'Try again', printClicked, null, null, 'amber');
        return;
      }
      var job = { id: r.body.id, name: name, at: Date.now(), pages: pdf.pages };
      jobs = jobs.filter(function (j) { return j.id !== job.id; });
      jobs.push(job); saveJobs();
      follow(job, r.body.already ? 'already' : 'queued');
    } catch (e) {
      report('send_fail', e && e.message ? e.message : String(e));
      show('⚠', 'Not sent', e && e.message ? e.message : String(e), 'Try again', printClicked, null, null, 'amber');
    } finally {
      sending = false;
      if (btn) setTimeout(function () { btn.disabled = false; }, 1500);
    }
  }

  var pollTimer = null, current = null;
  function follow(job, first) {
    current = job;
    current.status = first === 'already' ? 'queued' : (first || current.status || 'queued');
    paintJob(first === 'already');
    clearTimeout(pollTimer);
    poll();
  }
  function poll() {
    clearTimeout(pollTimer);
    if (!current || FINAL[current.status]) return;
    if (Date.now() - current.at > 13 * 3600 * 1000) { current.status = 'gone'; paintJob(); return; }
    if (document.hidden) { pollTimer = setTimeout(poll, 4000); return; }
    if (current.status === 'queued' && Date.now() - readyAt > 8000) refreshReady();
    api('GET', '/api/print/k/status?ids=' + encodeURIComponent(current.id)).then(function (r) {
      var j = r.body && r.body.jobs && r.body.jobs[current.id];
      if (j) {
        current.status = j.status; current.message = j.message; current.doneAt = j.doneAt;
        var saved = jobs.filter(function (x) { return x.id === current.id; })[0];
        if (saved) { saved.status = j.status; saved.doneAt = j.doneAt; saveJobs(); }
      }
      paintJob();
      if (!FINAL[current.status]) pollTimer = setTimeout(poll, current.status === 'printing' ? 2000 : 3000);
    });
  }
  function readySub() {
    if (!ready || ready.canPrintNow == null) return '';
    if (ready.canPrintNow > 0) return printerIssue(ready.printerReasons) || ('Ready at the godam (' + ready.canPrintNow + (ready.canPrintNow > 1 ? ' devices' : ' device') + ')');
    if (ready.stateCode === 'PRINTER_UNREACHABLE') return 'The printer is off or not on Wi-Fi. It prints when the printer is on.';
    return 'No device at the godam is on. It prints when one comes on.';
  }
  function paintJob(wasAlready) {
    var j = current;
    if (!j) return hide();
    var nm = j.name + (j.pages ? ' · ' + j.pages + (j.pages > 1 ? ' pages' : ' page') : '');
    if (j.status === 'queued') {
      show('📤', wasAlready ? 'Already sent · waiting for the godam printer' : 'Sent ✓ · waiting for the godam printer', readySub() || nm, 'Cancel', cancelCurrent, null, null, 'blue');
    } else if (j.status === 'printing') {
      show('🖨', 'Printing at the godam…', nm, null, null, null, null, 'blue');
    } else if (j.status === 'printed' || j.status === 'done') {
      show('✓', 'Printed at the godam · ' + hhmm(j.doneAt || Date.now()), nm, 'OK', function () { current = null; hide(); }, null, null, 'blue');
    } else if (j.status === 'cancelled') {
      show('✕', 'Cancelled · not printed', nm, 'OK', function () { current = null; hide(); }, null, null, '');
    } else if (j.status === 'error') {
      report('job_fail', j.message || '', { ms: null });
      show('⚠', 'Not printed', plainReason(j.message), 'Send again', function () { current = null; printClicked(); }, '✕', function () { current = null; hide(); }, 'amber');
    } else {
      show('?', 'Could not check this print', nm, 'OK', function () { current = null; hide(); }, null, null, 'amber');
    }
  }
  function plainReason(m) {
    m = String(m || '');
    if (/12 h/.test(m)) return 'No device at the godam printed it in 12 hours.';
    if (/paper|media/i.test(m)) return 'Paper problem at the printer.';
    if (/gave up|attempt/i.test(m)) return 'The godam printer did not take it (tried 3 times).';
    return m || 'Unknown reason';
  }
  function cancelCurrent() {
    if (!current) return;
    var id = current.id;
    cardBtn.disabled = true;
    api('POST', '/api/print/k/cancel', { id: id }).then(function (r) {
      cardBtn.disabled = false;
      if (r.status === 200) { current.status = 'cancelled'; paintJob(); }
      else { toast(r.body.error || 'Could not cancel', true); poll(); }
    });
  }

  function offerAfterDirectFail(msg) {
    lastFail = msg || '';
    if (/job/i.test(lastFail)) {
      show('⚠', 'The printer took it but did not confirm', 'Look at the printer before sending again.', 'OK', hide, null, null, 'amber');
      return;
    }
    show('⚠', 'Printing here failed', lastFail.slice(0, 120), 'Send through internet', function () { hide(); printClicked(); }, '✕', hide, 'amber');
  }

  function checkVersion() {
    var mine = window.PRINT_WEB_VERSION || '';
    if (!mine) return;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.v || j.v === mine) return;
      var idle = isIdle();
      var tried = null;
      try { tried = JSON.parse(sessionStorage.getItem('rpAutoUpd') || 'null'); } catch (e) {}
      var fresh = tried && tried.v === j.v && Date.now() - tried.at < 15 * 60 * 1000;
      if (idle && !fresh) {
        try { sessionStorage.setItem('rpAutoUpd', JSON.stringify({ v: j.v, at: Date.now() })); } catch (e) {}
        applyUpdate(true, j);
        return;
      }
      showUpdateBar(j);
    }).catch(function () {});
  }
  function isIdle() {
    var st = window.PrintApp && window.PrintApp.state();
    return !!(st && st.contentType === 'label' && !sending && !(current && !FINAL[current.status]) && !(sheet && sheet.classList.contains('show')));
  }
  function showUpdateBar(j) {
      var b = document.getElementById('rpUpdate');
      if (b) return;
      b = document.createElement('div');
      b.id = 'rpUpdate';
      b.className = 'rp-update';
      b.textContent = 'New version ready' + (j.note ? ' · ' + j.note : '') + ' · tap to update';
      b.onclick = function () { b.textContent = 'Updating…'; applyUpdate(false, j); };
      document.body.appendChild(b);
  }

  var updating = false;
  function applyUpdate(auto, j) {
    if (updating) return;
    updating = true;
    var once = false;
    var done = function () {
      if (once) return;
      once = true;
      if (auto && !isIdle()) { updating = false; showUpdateBar(j); return; }
      location.reload();
    };
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      var ch = new MessageChannel();
      ch.port1.onmessage = done;
      navigator.serviceWorker.controller.postMessage({ type: 'refresh' }, [ch.port2]);
      setTimeout(done, 6000);
    } else done();
  }

  var armedAt = 0;
  function updateNow(btn) {
    if (!isIdle() && Date.now() - armedAt > 4000) {
      armedAt = Date.now();
      if (btn) { btn.textContent = 'Tap again'; setTimeout(function () { btn.textContent = '⟳ Update'; }, 4000); }
      toast('The open file will close. Tap Update again to update now.');
      return;
    }
    if (btn) btn.textContent = 'Updating…';
    try { if (window.AndroidBridge && window.AndroidBridge.checkForUpdate) window.AndroidBridge.checkForUpdate(); } catch (e) {}
    try { sessionStorage.setItem('rpUpdatedFrom', window.PRINT_WEB_VERSION || ''); } catch (e) {}
    applyUpdate(false, null);
  }

  function wireDrop() {
    var over = function (e) { e.preventDefault(); document.body.classList.add('rp-drag'); };
    var leave = function () { document.body.classList.remove('rp-drag'); };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', function (e) { if (!e.relatedTarget) leave(); });
    window.addEventListener('drop', function (e) {
      e.preventDefault(); leave();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && window.PrintApp) window.PrintApp.openFile(f);
    });
    window.addEventListener('paste', function (e) {
      var it = e.clipboardData && e.clipboardData.items;
      if (!it) return;
      for (var i = 0; i < it.length; i++) {
        if (it[i].kind === 'file') { var f = it[i].getAsFile(); if (f && window.PrintApp) { window.PrintApp.openFile(f); e.preventDefault(); return; } }
      }
    });
  }

  function init() {
    buildUi();
    var txt = document.getElementById('printerText');
    var barEl = document.querySelector('.printer-bar');
    if (barEl) barEl.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'buildChip') return;
      if (!inApk() && !key()) { e.stopPropagation(); openSheet(); }
    }, true);
    var progSeen = 0;
    var origProg = window.onPrintProgress;
    window.onPrintProgress = function (m) { progSeen = Date.now(); if (origProg) origProg(m); };
    var pb = document.getElementById('printBtn');
    if (pb) pb.addEventListener('click', function () { progSeen = 0; }, true);
    var origResult = window.onPrintResult;
    window.onPrintResult = function (ok, msg) {
      if (origResult) origResult(ok, msg);
      if (ok) return;
      var early = !progSeen;
      report('direct_fail', (msg || '') + trail() + (early ? '' : ' [after progress]'));
      if (early && beforeSend(msg) && inApk() && !ls('printAutoBlocked')) {
        directBadUntil = Date.now() + 120000;
        renderBar();
        toast('Printer did not answer here · sending through internet');
        printClicked();
        return;
      }
      if (key()) offerAfterDirectFail(msg);
    };
    var fromHash = function () {
      var m = /#pair=(\d{6})/.exec(location.hash || '');
      if (!m) return;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
      openSheet('Connecting…');
      pairWith(m[1], defaultName(), true);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    window.addEventListener('storage', function (e) { if (e.key === 'printKey') { refreshReady(); renderBar(); } });
    renderBar();
    refreshReady();
    if (inApk() && !key()) setTimeout(function () { autoPair(); }, 1500);
    setInterval(function () {
      renderBar();
      if (Date.now() - readyAt > 20000) refreshReady();
      if (inApk() && !key() && Date.now() - autoTried > 600000) autoPair();
    }, 5000);
    var lastVer = 0;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      refreshReady();
      if (current && !FINAL[current.status]) poll();
      if (Date.now() - lastVer > 60000) { lastVer = Date.now(); checkVersion(); }
    });
    var open = jobs.filter(function (j) { return !FINAL[j.status] && Date.now() - j.at < 13 * 3600 * 1000; }).pop();
    if (open && key()) follow(open, open.status || 'queued');
    wireDrop();
    window.addEventListener('error', function (e) { report('jserr', (e.message || 'error') + ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0)); });
    window.addEventListener('unhandledrejection', function (e) { report('jserr', 'promise: ' + String(e.reason && e.reason.message || e.reason || '').slice(0, 200)); });
    setTimeout(function () {
      var today = new Date().toISOString().slice(0, 10);
      var apk = '';
      try { if (window.AndroidBridge) apk = (String(window.AndroidBridge.getAppVersion()).match(/build\s*(\d+)/i) || [])[1] || ''; } catch (e) {}
      var hk = today + '|' + (window.PRINT_WEB_VERSION || '') + '|' + apk;
      if (ls('rpHello') !== hk) { ls('rpHello', hk); report('hello', ''); }
      try {
        var nav = performance.getEntriesByType('navigation')[0];
        if (nav && nav.domContentLoadedEventEnd > 3000) report('slow_open', '', { ms: nav.domContentLoadedEventEnd });
      } catch (e) {}
    }, 4000);
    var from = null;
    try { from = sessionStorage.getItem('rpUpdatedFrom'); sessionStorage.removeItem('rpUpdatedFrom'); } catch (e) {}
    if (from !== null) setTimeout(function () { toast(from && from !== window.PRINT_WEB_VERSION ? '✓ Updated to v' + window.PRINT_WEB_VERSION : '✓ Up to date · v' + window.PRINT_WEB_VERSION); }, 600);
    var lc = document.getElementById('labelContainer');
    var st0 = window.PrintApp && window.PrintApp.state();
    if (!inApk() && lc && st0 && st0.contentType === 'label') {
      lc.innerHTML = '<div class="rp-drop"><div class="rp-drop-i">📄</div><div class="rp-drop-t">Drop a PDF or photo here</div><div class="rp-drop-s">or click to choose a file · a copied screenshot can be pasted too</div></div>';
      lc.querySelector('.rp-drop').onclick = function () { var b = document.getElementById('openFileBtn'); if (b) b.click(); };
    }
    setTimeout(checkVersion, 2500);
    setInterval(function () { if (!document.hidden) checkVersion(); }, 30 * 60 * 1000);
    setTimeout(flushReports, 3000);
    setInterval(flushReports, 60000);
    window.addEventListener('online', flushReports);
  }

  window.PrintRemote = {
    directAvailable: directAvailable,
    useInternet: useInternet,
    updateNow: updateNow,
    report: report,
    printClicked: printClicked,
    renderBar: renderBar,
    openSheet: openSheet,
    _buildPdf: buildPdf,
    _jpegPdf: jpegPdf,
    _fitPlacer: fitPlacer,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
