// ── Register Service Worker ──
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ── On-screen debug console (tap to toggle, persistent 6-hour log) ──
(function() {
  var LOG_KEY = 'dbg_logs';
  var LOG_MAX = 500;
  var LOG_TTL = 6 * 60 * 60 * 1000; // 6 hours in ms

  // Restore saved logs, drop entries older than 6 hours
  function loadLogs() {
    try {
      var saved = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
      var cutoff = Date.now() - LOG_TTL;
      return saved.filter(function(e) { return e.t > cutoff; });
    } catch(e) { return []; }
  }
  function saveLogs() {
    try { localStorage.setItem(LOG_KEY, JSON.stringify(logEntries)); } catch(e) {}
  }

  var saveTimer = null;
  var logEntries = loadLogs(); // [{t: timestamp, m: message}]

  var debugEl = document.createElement('div');
  debugEl.id = 'debugOverlay';
  debugEl.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:40%;overflow-y:auto;background:rgba(0,0,0,0.92);color:#0f0;font:14px/1.6 monospace;padding:12px;z-index:99999;display:none;white-space:pre-wrap;word-break:break-all;-webkit-overflow-scrolling:touch;';
  document.body.appendChild(debugEl);

  var debugBtn = document.createElement('div');
  debugBtn.id = 'updateBtn';
  debugBtn.textContent = '⟳ Update';
  debugBtn.style.cssText = 'position:fixed;top:6px;right:6px;background:#1d4ed8;color:#fff;font:bold 13px sans-serif;padding:7px 12px;border-radius:12px;z-index:100000;cursor:pointer;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;';
  var pressTimer = null, longPressed = false;
  function toggleDebug() {
    debugEl.style.display = debugEl.style.display === 'none' ? 'block' : 'none';
    if (debugEl.style.display === 'block') refreshDisplay();
  }
  debugBtn.addEventListener('pointerdown', function() {
    longPressed = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function() { longPressed = true; toggleDebug(); }, 900);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(ev) {
    debugBtn.addEventListener(ev, function() { clearTimeout(pressTimer); });
  });
  debugBtn.addEventListener('contextmenu', function(e) { e.preventDefault(); });
  debugBtn.addEventListener('click', function() {
    if (longPressed) { longPressed = false; return; }
    if (debugEl.style.display === 'block') { toggleDebug(); return; }
    if (window.PrintRemote && window.PrintRemote.updateNow) window.PrintRemote.updateNow(debugBtn);
    else location.reload();
  });
  document.body.appendChild(debugBtn);

  function timeStr(ts) {
    var d = new Date(ts);
    var hh = ('0' + d.getHours()).slice(-2);
    var mm = ('0' + d.getMinutes()).slice(-2);
    var ss = ('0' + d.getSeconds()).slice(-2);
    return hh + ':' + mm + ':' + ss;
  }

  function refreshDisplay() {
    debugEl.textContent = logEntries.map(function(e) { return '[' + timeStr(e.t) + '] ' + e.m; }).join('\n');
    debugEl.scrollTop = debugEl.scrollHeight;
  }

  function addLine(prefix, args) {
    var parts = [];
    for (var i = 0; i < args.length; i++) {
      try { parts.push(typeof args[i] === 'object' ? JSON.stringify(args[i]) : String(args[i])); }
      catch(e) { parts.push('[obj]'); }
    }
    var msg = prefix + parts.join(' ');
    logEntries.push({ t: Date.now(), m: msg });
    if (logEntries.length > LOG_MAX) logEntries = logEntries.slice(-LOG_MAX);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveLogs, 1500);
    if (debugEl.style.display !== 'none') refreshDisplay();
  }

  // Show session start marker
  addLine('', ['━━━ SESSION START ━━━']);

  var origLog = console.log, origErr = console.error, origWarn = console.warn;
  console.log = function() { origLog.apply(console, arguments); addLine('', arguments); };
  console.error = function() { origErr.apply(console, arguments); addLine('ERR ', arguments); };
  console.warn = function() { origWarn.apply(console, arguments); addLine('WRN ', arguments); };
})();

var _pdfJsP = null;
function loadPdfJs() {
  if (typeof pdfjsLib !== 'undefined') return Promise.resolve();
  if (_pdfJsP) return _pdfJsP;
  _pdfJsP = new Promise(function (res, rej) {
    var s = document.createElement('script');
    s.src = 'vendor/pdf.min.js?v=3.11.174';
    s.onload = function () {
      try { pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js?v=3.11.174'; } catch (e) {}
      res();
    };
    s.onerror = function () { _pdfJsP = null; rej(new Error('pdf.js not loaded')); };
    document.head.appendChild(s);
  });
  return _pdfJsP;
}
window.addEventListener('load', function () { setTimeout(function () { loadPdfJs().catch(function () {}); }, 1200); });

// ── Global error handler (visible in logcat via console.error) ──
window.onerror = function(msg, url, line, col, err) {
  console.error('JS Error: ' + msg + ' at ' + url + ':' + line + ':' + col);
};

// ── Fix app height for Android WebView ──
// CSS height units can fail in WebView. Set pixels + overflow:hidden together
// so content is never clipped before height is established.
// Root cause of "the picked image never opens": the WebView reports a
// zero-height initial containing block, so EVERY `vh` unit computes to 0px.
// The preview <img> was sized with max-height:70vh, i.e. max-height:0 — it
// loaded fine and then rendered 0x0, with no error to show for it.
// window.innerHeight is correct, so publish it as --vh and size off that.
(function() {
  function fixHeight() {
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    if (h <= 0) return;
    document.documentElement.style.setProperty('--vh', h + 'px');
    var el = document.querySelector('.app');
    if (el) { el.style.height = h + 'px'; el.style.overflow = 'hidden'; }
  }
  fixHeight();
  window.addEventListener('resize', fixHeight);
  window.addEventListener('orientationchange', fixHeight);
  window.addEventListener('load', fixHeight);
})();

document.addEventListener('DOMContentLoaded', () => {
  var printBtn = document.getElementById('printBtn');
  var layoutSelect = document.getElementById('layoutSelect');
  var labelContainer = document.getElementById('labelContainer');
  var previewWrapper = document.getElementById('previewWrapper');
  var previewArea = document.getElementById('previewArea');
  var whiteoutCanvas = document.getElementById('whiteoutCanvas');
  var undoBtn = document.getElementById('undoBtn');
  var eraserToggle = document.getElementById('eraserToggle');
  var printArea = document.getElementById('printArea');
  var printerDot = document.getElementById('printerDot');
  var printerText = document.getElementById('printerText');
  var openFileBtn = document.getElementById('openFileBtn');
  var downloadBtn = document.getElementById('downloadBtn');
  var shareBtn = document.getElementById('shareBtn');
  var duplexBtn = document.getElementById('duplexBtn');
  var fileInput = document.getElementById('fileInput');
  var dashBtn = document.getElementById('dashBtn');
  var dashModal = document.getElementById('dashModal');
  var dashWodUrl = document.getElementById('dashWodUrl');
  var dashToken = document.getElementById('dashToken');
  var dashPrinterIp = document.getElementById('dashPrinterIp');
  var dashEnabled = document.getElementById('dashEnabled');
  var dashPing = document.getElementById('dashPing');
  var dashStatus = document.getElementById('dashStatus');

  function isA4Page(sz) { return sz && Math.abs(sz[0] - 595.28) < 8 && Math.abs(sz[1] - 841.89) < 8; }
  function needFit() {
    if (!pageSizes.length || pageSizes.length !== pageImages.length || pageImages.length > 12) return false;
    for (var i = 0; i < pageSizes.length; i++) if (!isA4Page(pageSizes[i])) return true;
    return false;
  }
  function turnWide(imgs) {
    return Promise.all(imgs.map(function (src) {
      return new Promise(function (ok) {
        var im = new Image();
        im.onload = function () {
          var w = im.naturalWidth, h = im.naturalHeight;
          if (!(w > h)) { ok(src); return; }
          try {
            var c = document.createElement('canvas');
            c.width = h; c.height = w;
            var g = c.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, h, w);
            g.translate(h, 0);
            g.rotate(Math.PI / 2);
            g.drawImage(im, 0, 0, w, h);
            var out = c.toDataURL('image/jpeg', 0.92);
            c.width = 0; c.height = 0;
            ok(out);
          } catch (e) { ok(src); }
        };
        im.onerror = function () { ok(src); };
        im.src = src;
      });
    }));
  }

  var pageImages = [];     // data-URL per PDF/image page (for printing)
  var pageOrientations = []; // 'landscape' | 'portrait' per page
  var contentType = 'label'; // 'label' | 'pdf' | 'image'
  var selectedPages = [];  // boolean array — true = page selected for printing
  var pdfRenderComplete = true; // false while PDF pages are still rendering
  var origPdf = null;
  var pageSizes = [];
  var fileName = '';
  var duplexEnabled = false; // both-side printing
  var lastPrintProgressAt = 0;
  var eraserEnabled = false;
  var eraserEverUsed = false; // tracks if eraser was used on current file

  // ── Log available AndroidBridge methods for diagnostics ──
  if (window.AndroidBridge) {
    var bridgeMethods = [];
    for (var k in window.AndroidBridge) {
      try { bridgeMethods.push(k + '(' + typeof window.AndroidBridge[k] + ')'); } catch(e) { bridgeMethods.push(k + '(err)'); }
    }
    console.log('[BRIDGE] methods: ' + (bridgeMethods.length ? bridgeMethods.join(', ') : 'NONE found'));
  } else {
    console.log('[BRIDGE] AndroidBridge not present (web browser mode)');
  }

  // ── Printer status ──
  // Android app: green/red blink based on actual WiFi detection
  // Web browser: neutral gray (browser print dialog picks printer)
  function updatePrinterStatus(status) {
    // status: 'connected' | 'disconnected' | 'neutral'
    printerDot.classList.remove('connected', 'neutral');
    if (status === 'connected') {
      printerDot.classList.add('connected');
      printerText.textContent = 'Brother HL-B2080DW';
    } else if (status === 'disconnected') {
      printerText.textContent = 'Printer not found';
    } else {
      printerDot.classList.add('neutral');
      printerText.textContent = 'Prints via system dialog';
    }
  }

  function checkPrinter() {
    if (Date.now() - lastPrintProgressAt < 8000) return;
    if (window.AndroidBridge) {
      try {
        updatePrinterStatus(window.AndroidBridge.isPrinterConnected() ? 'connected' : 'disconnected');
      } catch(e) {
        updatePrinterStatus('neutral');
      }
    } else {
      updatePrinterStatus('neutral');
    }
  }

  window.updatePrinterConnected = function(connected) {
    updatePrinterStatus(connected ? 'connected' : 'disconnected');
    if (window.PrintRemote) window.PrintRemote.renderBar();
  };

  // Poll every 5s (only useful when Android bridge is present)
  function checkPrinterAndBar() {
    checkPrinter();
    if (window.PrintRemote) window.PrintRemote.renderBar();
  }
  setInterval(checkPrinterAndBar, 5000);
  checkPrinter();

  // Tap printer bar to retry discovery when printer not found
  var printerBar = document.querySelector('.printer-bar');
  if (printerBar) {
    printerBar.style.cursor = 'pointer';
    printerBar.addEventListener('click', function() {
      if (window.AndroidBridge) {
        try {
          console.log('[PRINT-DEBUG] Tapped printer bar → rediscoverPrinter()');
          window.AndroidBridge.rediscoverPrinter();
          printerText.textContent = 'Searching...';
        } catch(e) { console.log('[PRINT-DEBUG] rediscoverPrinter failed: ' + e.message); }
      }
    });
  }

  // ── Duplex (both side print) toggle ──
  duplexBtn.addEventListener('click', function() {
    duplexEnabled = !duplexEnabled;
    duplexBtn.classList.toggle('active', duplexEnabled);
    console.log('[PRINT-DEBUG] Duplex toggled: ' + duplexEnabled);
  });

  var toastEl = document.createElement('div');
  toastEl.className = 'app-toast';
  document.body.appendChild(toastEl);
  var toastTimer = null;

  function showToast(msg, isError) {
    toastEl.textContent = msg;
    toastEl.classList.toggle('app-toast-error', !!isError);
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function() { toastEl.classList.remove('show'); }, 4000);
  }

  window.onPrintProgress = function(msg) {
    lastPrintProgressAt = Date.now();
    printerText.textContent = msg;
  };

  window.onPrintResult = function(ok, msg) {
    lastPrintProgressAt = 0;
    showToast(msg, !ok);
    checkPrinter();
  };

  window.onQueuePing = function(ok, msg) {
    if (dashModal.style.display !== 'none') {
      dashPing.textContent = (ok ? '✓ ' : '✗ ') + msg;
      dashPing.style.color = ok ? '#34c759' : '#ff3b30';
    } else {
      showToast(msg, !ok);
    }
  };

  var dashTimer = null;

  function readQueueConfig() {
    try { return JSON.parse(window.AndroidBridge.getQueueConfig()); }
    catch(e) { console.log('[DASH] getQueueConfig failed: ' + e.message); return null; }
  }

  function refreshDashStatus() {
    var cfg = readQueueConfig();
    if (!cfg) { dashStatus.textContent = 'Status not available'; return; }
    var line = cfg.running ? 'Auto-print service running' : 'Auto-print service stopped';
    if (cfg.lastResult) line += ' · ' + cfg.lastResult;
    dashStatus.textContent = line;
  }

  function openDashModal() {
    var cfg = readQueueConfig() || {};
    dashWodUrl.value = cfg.wodUrl || 'https://track.sale91.com';
    dashToken.value = cfg.token || '';
    dashPrinterIp.value = cfg.printerIp || '';
    dashEnabled.checked = !!cfg.enabled;
    dashPing.textContent = '';
    dashModal.style.display = 'flex';
    refreshDashStatus();
    clearInterval(dashTimer);
    dashTimer = setInterval(refreshDashStatus, 3000);
  }

  function closeDashModal() {
    dashModal.style.display = 'none';
    clearInterval(dashTimer);
  }

  function saveDashConfig(quiet) {
    try {
      window.AndroidBridge.setQueueConfig(JSON.stringify({
        wodUrl: dashWodUrl.value.trim(),
        token: dashToken.value.trim(),
        printerIp: dashPrinterIp.value.trim(),
        enabled: dashEnabled.checked
      }));
      if (!quiet) showToast('Settings saved');
      refreshDashStatus();
      return true;
    } catch(e) {
      showToast('Save failed: ' + e.message, true);
      return false;
    }
  }

  if (window.AndroidBridge && typeof window.AndroidBridge.getQueueConfig === 'function') {
    dashBtn.style.display = 'flex';
  }

  function appVersion() {
    if (!window.AndroidBridge) return '';
    try { return window.AndroidBridge.getAppVersion(); }
    catch (e) { return 'OLD VERSION'; }
  }

  // Build number + this phone's name shown in the bottom printer bar — out of
  // the A4 preview area and clear of the status bar / notch (the earlier
  // top-centre banner sat behind the clock/signal icons on some phones). The
  // printer dot beside it already shows the connection, so this stays compact.
  // Tap it to name this phone; CVD-safe (blue = current build, amber = old).
  (function showBuildChip() {
    var chip = document.getElementById('buildChip');
    if (!chip) return;
    var v = appVersion();
    if (!v) {
      chip.style.background = '#1d4ed8'; chip.style.color = '#fff';
      chip.textContent = 'v' + (window.PRINT_WEB_VERSION || '?');
      return;
    }

    function deviceModel() {
      try { var m = (navigator.userAgent.match(/;\s?([^;)]+)\s+Build\//) || [])[1]; return (m || '').trim(); }
      catch (e) { return ''; }
    }
    function nativeDeviceName() {
      try {
        if (window.AndroidBridge && window.AndroidBridge.getQueueConfig) {
          var c = JSON.parse(window.AndroidBridge.getQueueConfig() || '{}');
          return (c.deviceName || '').trim();
        }
      } catch (e) {}
      return '';
    }
    function deviceLabel() {
      var n = nativeDeviceName();                       // build 96+: same name the relay reports
      if (n) return n;
      try { n = localStorage.getItem('printDeviceName') || ''; } catch (e) {}
      return n || deviceModel() || 'phone';
    }
    function buildNum(ver) { return (String(ver).match(/build\s*(\d+)/i) || [])[1] || '?'; }

    function render() {
      var ver = appVersion();
      var old = ver === 'OLD VERSION' || !ver;
      chip.style.background = old ? '#b45309' : '#1d4ed8';   // amber = old build, blue = current
      chip.style.color = '#fff';
      chip.textContent = (old ? '⚠ OLD BUILD' : ('Build ' + buildNum(ver))) + ' · ' + deviceLabel();
      var t = document.querySelector('#dashModal .dash-title');
      if (t) t.textContent = '🖨 Dashboard · ' + (old ? 'OLD VERSION' : 'v' + ver);
    }

    render();
    setInterval(render, 4000);
    chip.style.cursor = 'pointer';
    chip.addEventListener('click', function (e) {
      e.stopPropagation();                              // don't trigger the printer-bar's rediscover tap
      var cur = '';
      try { cur = localStorage.getItem('printDeviceName') || deviceModel() || ''; } catch (e2) {}
      var name = window.prompt('Name this phone (e.g. Ravi, Godam-1):', cur);
      if (name != null) {
        var val = String(name).trim();
        try { localStorage.setItem('printDeviceName', val); } catch (e2) {}
        try { if (window.AndroidBridge && window.AndroidBridge.setDeviceName) window.AndroidBridge.setDeviceName(val); } catch (e2) {}
        render();
      }
    });
  })();

  dashBtn.addEventListener('click', openDashModal);
  document.getElementById('dashCloseBtn').addEventListener('click', closeDashModal);
  dashModal.addEventListener('click', function(e) {
    if (e.target === dashModal) closeDashModal();
  });
  document.getElementById('dashSaveBtn').addEventListener('click', function() {
    saveDashConfig(false);
  });
  document.getElementById('dashTestBtn').addEventListener('click', function() {
    dashPing.style.color = '#8e8e93';
    dashPing.textContent = 'Testing…';
    if (!saveDashConfig(true)) { dashPing.textContent = ''; return; }
    try { window.AndroidBridge.queuePing(); }
    catch(e) {
      dashPing.style.color = '#ff3b30';
      dashPing.textContent = '✗ ' + e.message;
    }
  });
  document.getElementById('dashUpdateBtn').addEventListener('click', function() {
    try {
      window.AndroidBridge.checkForUpdate();
      showToast('Checking for update…');
    } catch(e) {
      showToast('Update check failed: ' + e.message, true);
    }
  });

  // ── Layout change → update in-app preview ──
  layoutSelect.addEventListener('change', function() {
    bakeStrokes(); // preserve eraser marks before rebuilding layout
    updatePreviewLayout();
  });

  function initSelectedPages() {
    selectedPages = [];
    for (var i = 0; i < pageImages.length; i++) selectedPages.push(true);
  }

  function togglePage(idx) {
    selectedPages[idx] = !selectedPages[idx];
    // Ensure at least one page is selected
    var anySelected = false;
    for (var i = 0; i < selectedPages.length; i++) {
      if (selectedPages[i]) { anySelected = true; break; }
    }
    if (!anySelected) { selectedPages[idx] = true; }
    bakeStrokes(); // preserve eraser marks before rebuilding layout
    updatePreviewLayout();
  }

  function updatePreviewLayout() {
    if (contentType === 'label' || pageImages.length === 0) return;
    var layout = parseInt(layoutSelect.value, 10);
    labelContainer.innerHTML = '';

    // For images: duplicate the single image to fill the layout
    var allPages = (contentType === 'image') ? Array(layout).fill(pageImages[0]) : pageImages;

    // Build selected-only list for N-up preview
    var selPages = [];
    var selOrients = [];
    for (var i = 0; i < allPages.length; i++) {
      if (selectedPages[i] !== false) {
        selPages.push(allPages[i]);
        selOrients.push(pageOrientations[i] || 'portrait');
      }
    }

    var container = document.createElement('div');
    container.className = 'preview-sheets';

    // ── Page selector strip (thumbnails with checkmarks) ──
    if (allPages.length > 1 || contentType === 'pdf') {
      var strip = document.createElement('div');
      strip.className = 'page-selector-strip';
      for (var i = 0; i < allPages.length; i++) {
        var thumb = document.createElement('div');
        thumb.className = 'page-thumb' + (selectedPages[i] !== false ? ' selected' : '') + (pageOrientations[i] === 'landscape' ? ' page-thumb-landscape' : '');
        thumb.setAttribute('data-page', i);
        var thumbImg = document.createElement('img');
        thumbImg.src = allPages[i];
        thumb.appendChild(thumbImg);
        var check = document.createElement('div');
        check.className = 'page-check';
        check.innerHTML = selectedPages[i] !== false ? '&#10003;' : '';
        thumb.appendChild(check);
        var pageNum = document.createElement('div');
        pageNum.className = 'page-thumb-label';
        pageNum.textContent = (i + 1);
        thumb.appendChild(pageNum);
        (function(idx) {
          thumb.addEventListener('click', function() { togglePage(idx); });
        })(i);
        strip.appendChild(thumb);
      }
      container.appendChild(strip);
    }

    // ── A4 sheet previews ──
    var totalSheets = Math.ceil(selPages.length / layout);
    for (var i = 0; i < selPages.length; i += layout) {
      var sheet = document.createElement('div');
      sheet.className = 'preview-sheet preview-layout-' + layout;
      // Show landscape pages in landscape orientation in preview
      if (layout === 1 && selOrients[i] === 'landscape') {
        sheet.classList.add('preview-sheet-landscape');
      }

      for (var j = 0; j < layout && (i + j) < selPages.length; j++) {
        var tile = document.createElement('div');
        tile.className = 'preview-tile';
        var img = document.createElement('img');
        img.src = selPages[i + j];
        tile.appendChild(img);
        sheet.appendChild(tile);
      }
      container.appendChild(sheet);

      var lbl = document.createElement('div');
      lbl.className = 'preview-sheet-label';
      lbl.textContent = 'Sheet ' + (Math.floor(i / layout) + 1) + ' of ' + totalSheets;
      container.appendChild(lbl);
    }

    if (selPages.length === 0) {
      var msg = document.createElement('div');
      msg.style.cssText = 'text-align:center;color:#888;padding:20px;font-size:14px';
      msg.textContent = 'No pages selected';
      container.appendChild(msg);
    }

    labelContainer.appendChild(container);
    resizeCanvas();
  }

  // ══════════════════════════════════════════
  // ── PINCH ZOOM (preview only) ──
  // Two fingers on preview = zoom. One finger = draw white.
  // ══════════════════════════════════════════
  var zoom = 1;
  var isPinching = false;
  var pinchStartDist = 0;
  var pinchStartZoom = 1;

  function getPinchDist(touches) {
    var dx = touches[0].clientX - touches[1].clientX;
    var dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function applyZoom() {
    previewWrapper.style.transform = 'scale(' + zoom + ')';
    var extraW = previewWrapper.scrollWidth * (zoom - 1);
    var extraH = previewWrapper.scrollHeight * (zoom - 1);
    previewWrapper.style.marginRight = extraW + 'px';
    previewWrapper.style.marginBottom = extraH + 'px';
  }

  // ── Pinch zoom on preview area (works when eraser is OFF) ──
  // When eraser is ON, canvas captures touches instead (with stopPropagation).
  previewArea.addEventListener('touchstart', function(e) {
    if (e.touches.length >= 2) {
      e.preventDefault();
      isPinching = true;
      pinchStartDist = getPinchDist(e.touches);
      pinchStartZoom = zoom;
    }
  }, { passive: false });

  previewArea.addEventListener('touchmove', function(e) {
    if (e.touches.length >= 2 && isPinching) {
      e.preventDefault();
      var dist = getPinchDist(e.touches);
      zoom = Math.max(1, Math.min(5, pinchStartZoom * (dist / pinchStartDist)));
      applyZoom();
    }
  }, { passive: false });

  previewArea.addEventListener('touchend', function(e) {
    if (e.touches.length < 2) isPinching = false;
  });

  // ══════════════════════════════════════════
  // ── WHITE-OUT CANVAS (always active) ──
  // One finger = draw white. Two fingers = pinch zoom.
  // touch-action: none — we handle ALL touches in JS.
  // ══════════════════════════════════════════
  var strokes = [];
  var currentStroke = null;
  var BRUSH_SIZES = [6, 10, 18, 28];
  var brushIndex = 1;
  var ctx = whiteoutCanvas.getContext('2d');

  function getBrush() { return BRUSH_SIZES[brushIndex]; }

  function resizeCanvas() {
    var w = labelContainer.offsetWidth;
    var h = labelContainer.offsetHeight;
    if (w === 0 || h === 0) return;
    whiteoutCanvas.width = w;
    whiteoutCanvas.height = h;
    redrawStrokes();
  }

  function redrawStrokes() {
    ctx.clearRect(0, 0, whiteoutCanvas.width, whiteoutCanvas.height);
    for (var i = 0; i < strokes.length; i++) {
      paintStroke(strokes[i]);
    }
  }

  function paintStroke(s) {
    if (!s.pts.length) return;
    var r = s.brush;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = r * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(s.pts[0].x, s.pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    if (s.pts.length > 1) {
      ctx.beginPath();
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (var i = 1; i < s.pts.length; i++) {
        ctx.lineTo(s.pts[i].x, s.pts[i].y);
      }
      ctx.stroke();
    }
  }

  function pos(e) {
    var r = whiteoutCanvas.getBoundingClientRect();
    var cx = e.touches ? e.touches[0].clientX : e.clientX;
    var cy = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((cx - r.left) / r.width) * whiteoutCanvas.width,
      y: ((cy - r.top) / r.height) * whiteoutCanvas.height
    };
  }

  function drawStart(e) {
    // Two fingers → pinch zoom (handled here when eraser is on)
    if (e.touches && e.touches.length >= 2) {
      e.preventDefault();
      e.stopPropagation(); // prevent previewArea from double-handling
      isPinching = true;
      currentStroke = null;
      pinchStartDist = getPinchDist(e.touches);
      pinchStartZoom = zoom;
      return;
    }
    // Don't start drawing right after a pinch ends
    if (isPinching) return;
    // One finger → record start (don't preventDefault yet, let browser decide scroll vs draw)
    var p = pos(e);
    currentStroke = { pts: [p], brush: getBrush() };
  }

  function drawMove(e) {
    // Pinch zoom — prevent scroll during pinch
    if (e.touches && e.touches.length >= 2 && isPinching) {
      e.preventDefault();
      e.stopPropagation(); // prevent previewArea from double-handling
      var dist = getPinchDist(e.touches);
      zoom = Math.max(1, Math.min(5, pinchStartZoom * (dist / pinchStartDist)));
      applyZoom();
      currentStroke = null;
      return;
    }
    if (!e.touches) e.preventDefault();
    // If second finger was just added, cancel drawing
    if (e.touches && e.touches.length >= 2) {
      isPinching = true;
      currentStroke = null;
      pinchStartDist = getPinchDist(e.touches);
      pinchStartZoom = zoom;
      return;
    }
    if (!currentStroke) return;
    var p = pos(e);
    currentStroke.pts.push(p);
    // Paint initial dot on first move
    if (currentStroke.pts.length === 2) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(currentStroke.pts[0].x, currentStroke.pts[0].y, currentStroke.brush, 0, Math.PI * 2);
      ctx.fill();
    }
    var prev = currentStroke.pts[currentStroke.pts.length - 2];
    var br = currentStroke.brush;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = br * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  function drawEnd(e) {
    // If fingers still down, don't finalize
    if (e.touches && e.touches.length >= 2) return;
    if (e.touches && e.touches.length === 1 && isPinching) return;
    if (e.touches && e.touches.length === 0) isPinching = false;
    if (currentStroke && currentStroke.pts.length > 0) {
      eraserEverUsed = true;
      // If it was just a tap (no move), paint the dot now
      if (currentStroke.pts.length === 1) {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(currentStroke.pts[0].x, currentStroke.pts[0].y, currentStroke.brush, 0, Math.PI * 2);
        ctx.fill();
      }
      strokes.push(currentStroke);
      updateUndoBtn();
    }
    currentStroke = null;
  }

  function drawCancel() {
    // Browser took over (scrolling) — discard partial stroke
    currentStroke = null;
    isPinching = false;
  }

  // Touch
  whiteoutCanvas.addEventListener('touchstart', drawStart, { passive: false });
  whiteoutCanvas.addEventListener('touchmove', drawMove, { passive: false });
  whiteoutCanvas.addEventListener('touchend', drawEnd, { passive: false });
  whiteoutCanvas.addEventListener('touchcancel', drawCancel);
  // Mouse (desktop)
  whiteoutCanvas.addEventListener('mousedown', drawStart);
  whiteoutCanvas.addEventListener('mousemove', drawMove);
  whiteoutCanvas.addEventListener('mouseup', drawEnd);
  whiteoutCanvas.addEventListener('mouseleave', drawEnd);

  // ── Brush thickness selector ──
  var thicknessBar = document.getElementById('thicknessBar');
  var thicknessBtns = thicknessBar.querySelectorAll('.thick-btn');

  function updateThicknessUI() {
    for (var i = 0; i < thicknessBtns.length; i++) {
      thicknessBtns[i].classList.toggle('active', i === brushIndex);
    }
  }

  for (var ti = 0; ti < thicknessBtns.length; ti++) {
    (function(idx) {
      thicknessBtns[idx].addEventListener('click', function() {
        brushIndex = idx;
        updateThicknessUI();
      });
    })(ti);
  }
  updateThicknessUI();

  // ── Eraser toggle ──
  thicknessBar.style.display = 'none'; // hidden by default
  eraserToggle.addEventListener('click', function() {
    eraserEnabled = !eraserEnabled;
    if (eraserEnabled) {
      whiteoutCanvas.style.pointerEvents = 'auto';
      whiteoutCanvas.style.touchAction = 'none'; // we handle all gestures in JS
      whiteoutCanvas.style.cursor = 'crosshair';
      eraserToggle.classList.add('active');
      thicknessBar.style.display = 'flex';
    } else {
      whiteoutCanvas.style.pointerEvents = 'none';
      whiteoutCanvas.style.touchAction = 'pan-y';
      whiteoutCanvas.style.cursor = 'default';
      eraserToggle.classList.remove('active');
      thicknessBar.style.display = 'none';
    }
  });

  // Floating undo button
  function updateUndoBtn() {
    undoBtn.style.display = strokes.length > 0 ? 'flex' : 'none';
  }

  undoBtn.addEventListener('click', function() {
    strokes.pop();
    redrawStrokes();
    updateUndoBtn();
  });

  // Auto-resize canvas
  new ResizeObserver(function() { resizeCanvas(); }).observe(labelContainer);

  // ══════════════════════════════════════════
  // ── PRINT ──
  // ══════════════════════════════════════════
  function buildPrintArea(selectedImgs, layout) {
    console.log('[PRINT-DEBUG] buildPrintArea: contentType=' + contentType
      + ' selectedImgs=' + selectedImgs.length + ' layout=' + layout);
    printArea.innerHTML = '';
    printArea.className = '';

    if ((contentType === 'pdf' || contentType === 'image') && selectedImgs.length > 0) {
      var pages = contentType === 'image'
        ? Array(layout).fill(selectedImgs[0])
        : selectedImgs;
      console.log('[PRINT-DEBUG] buildPrintArea: PDF/Image path, pages=' + pages.length);

      for (var i = 0; i < pages.length; i += layout) {
        var sheet = document.createElement('div');
        sheet.className = 'print-sheet layout-' + layout;
        for (var j = 0; j < layout && (i + j) < pages.length; j++) {
          var tile = document.createElement('div');
          tile.className = 'print-tile';
          tile.innerHTML = '<img src="' + pages[i + j] + '">';
          sheet.appendChild(tile);
        }
        printArea.appendChild(sheet);
      }
      console.log('[PRINT-DEBUG] buildPrintArea: created ' + printArea.children.length + ' sheets');
    } else {
      console.log('[PRINT-DEBUG] buildPrintArea: Label path, layout=' + layout);
      var sheet = document.createElement('div');
      sheet.className = 'print-sheet layout-' + layout;
      var html = labelContainer.innerHTML;
      console.log('[PRINT-DEBUG] buildPrintArea: labelContainer HTML length=' + html.length);
      var whiteoutImg = whiteoutCanvas.toDataURL('image/png');
      var hasMarks = strokes.length > 0;
      console.log('[PRINT-DEBUG] buildPrintArea: hasMarks=' + hasMarks + ' strokes=' + strokes.length);

      for (var i = 0; i < layout; i++) {
        var tile = document.createElement('div');
        tile.className = 'print-tile';
        var inner = '<div class="print-tile-content"><div class="label-container">' + html + '</div></div>';
        if (hasMarks) {
          inner += '<img class="print-tile-overlay" src="' + whiteoutImg + '">';
        }
        tile.innerHTML = inner;
        sheet.appendChild(tile);
      }
      printArea.appendChild(sheet);
      console.log('[PRINT-DEBUG] buildPrintArea: created 1 sheet with ' + layout + ' tiles');
    }
  }

  var isPrinting = false;
  printBtn.addEventListener('click', function() {
    console.log('[PRINT-DEBUG] Print button clicked. isPrinting=' + isPrinting
      + ' contentType=' + contentType
      + ' pageImages.length=' + pageImages.length
      + ' pdfRenderComplete=' + pdfRenderComplete
      + ' isAndroid=' + !!(window.AndroidBridge && window.AndroidBridge.isAndroid()));

    if (isPrinting) {
      console.log('[PRINT-DEBUG] Print BLOCKED — already printing');
      return;
    }

    if (window.PrintRemote && window.PrintRemote.useInternet()) {
      window.PrintRemote.printClicked();
      return;
    }

    // Guard: don't print while PDF is still rendering — but TELL the user, so
    // the button doesn't feel dead.
    if (contentType === 'pdf' && !pdfRenderComplete) {
      console.log('[PRINT-DEBUG] Print BLOCKED — PDF still rendering');
      try { if (window.AndroidBridge && window.AndroidBridge.showToast) window.AndroidBridge.showToast('Still preparing pages — try again in a moment'); } catch (e) {}
      return;
    }

    isPrinting = true;
    printBtn.disabled = true;

    // Visual press feedback
    printBtn.classList.add('print-btn-pressed');
    setTimeout(function() { printBtn.classList.remove('print-btn-pressed'); }, 200);

    try {
      // Bake any eraser marks into page images before printing
      bakeStrokes();

      var layout = parseInt(layoutSelect.value, 10);
      var isAndroid = !!(window.AndroidBridge && window.AndroidBridge.isAndroid());

      // Filter to only selected pages
      var selectedImgs = [];
      for (var si = 0; si < pageImages.length; si++) {
        if (selectedPages[si] !== false) selectedImgs.push(pageImages[si]);
      }
      console.log('[PRINT-DEBUG] selectedImgs=' + selectedImgs.length + '/' + pageImages.length + ' layout=' + layout + ' orientations=' + JSON.stringify(pageOrientations));

      // Validate data URLs before sending
      var validCount = 0;
      for (var vi = 0; vi < selectedImgs.length; vi++) {
        if (selectedImgs[vi] && selectedImgs[vi].length > 100 && selectedImgs[vi].indexOf('data:') === 0) {
          validCount++;
        } else {
          console.error('[PRINT-DEBUG] selectedImgs[' + vi + '] INVALID — length='
            + (selectedImgs[vi] ? selectedImgs[vi].length : 0));
        }
      }
      console.log('[PRINT-DEBUG] validated ' + validCount + '/' + selectedImgs.length + ' images OK');

      if (isAndroid) {
        if ((contentType === 'pdf' || contentType === 'image') && validCount > 0) {
          // Whole clean PDF at layout 1 → page-streamed native path (memory-safe
          // for long PDFs; the engine renders one page at a time)
          var allPagesSelected = selectedImgs.length === pageImages.length;
          var hasOrigPdf = false;
          try { hasOrigPdf = window.AndroidBridge.hasOriginalPdf(); } catch (e) {}
          if (contentType === 'pdf' && layout === 1 && allPagesSelected && !eraserEverUsed && hasOrigPdf && !needFit()) {
            try {
              console.log('[PRINT-DEBUG] Calling AndroidBridge.printDirectPdf() duplex=' + duplexEnabled);
              window.AndroidBridge.printDirectPdf(1, duplexEnabled);
              return;
            } catch (e) {
              console.log('[PRINT-DEBUG] printDirectPdf failed (' + e.message + '), falling back to printDirect');
            }
          }
          // Android native path: send data URLs directly to native bridge
          // Do NOT call buildPrintArea — it creates unnecessary hidden DOM copies
          // of large base64 images, wasting memory and causing intermittent blank pages
          // A single image at N-up must be duplicated to fill the grid — the
          // native tiler draws one cell per array item, so sending 1 image at
          // "4 per sheet" printed ONE copy in the corner (the preview showed 4).
          // Mirror the preview's Array(layout).fill for images.
          var printImgs = (contentType === 'image' && layout > 1)
            ? Array(layout).fill(selectedImgs[0])
            : selectedImgs;
          console.log('[PRINT-DEBUG] Calling AndroidBridge.printDirect() layout=' + layout
            + ' pages=' + printImgs.length + ' duplex=' + duplexEnabled);
          var sendDirect = function (imgs) {
            try { window.AndroidBridge.printDirect(JSON.stringify(imgs), layout, 1, duplexEnabled); }
            catch (e) { console.error('[PRINT-DEBUG] printDirect failed: ' + e.message); }
          };
          if (layout === 1) turnWide(printImgs).then(sendDirect, function () { sendDirect(printImgs); });
          else sendDirect(printImgs);
        } else {
          // Label path: needs buildPrintArea for the DOM content
          buildPrintArea(selectedImgs, layout);
          console.log('[PRINT-DEBUG] Calling AndroidBridge.print()');
          window.AndroidBridge.print(1);
        }
      } else {
        // Browser path: needs buildPrintArea for window.print()
        buildPrintArea(selectedImgs, layout);
        console.log('[PRINT-DEBUG] Calling window.print() (browser path)');
        window.print();
      }
    } catch (err) {
      console.error('[PRINT-DEBUG] Print FAILED: ' + err.message + '\n' + err.stack);
      try {
        if (window.AndroidBridge) {
          console.log('[PRINT-DEBUG] Trying fallback: AndroidBridge.print()');
          window.AndroidBridge.print(1);
        } else {
          console.log('[PRINT-DEBUG] Trying fallback: window.print()');
          window.print();
        }
      } catch (e2) {
        console.error('[PRINT-DEBUG] Fallback also FAILED: ' + e2.message);
      }
    } finally {
      // Block re-prints for 5 seconds to prevent duplicate jobs
      setTimeout(function() {
        isPrinting = false;
        printBtn.disabled = false;
        console.log('[PRINT-DEBUG] Print button re-enabled');
      }, 5000);
    }
  });

  // ══════════════════════════════════════════
  // ── FILE HANDLING ──
  // ══════════════════════════════════════════
  function clearWhiteout() {
    strokes = [];
    currentStroke = null;
    // NOTE: do NOT reset eraserEverUsed here — bakeStrokes calls clearWhiteout
    // after baking marks into pageImages. eraserEverUsed is only reset in displayFile/displayFileFromBase64.
    ctx.clearRect(0, 0, whiteoutCanvas.width, whiteoutCanvas.height);
    updateUndoBtn();
  }

  // Bake white-out strokes permanently into pageImages so eraser marks
  // survive layout changes and appear in print output for PDF/image content.
  function bakeStrokes() {
    if (strokes.length === 0 || pageImages.length === 0) return;
    if (contentType === 'label') return;

    var containerRect = labelContainer.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) return;

    var scaleX = whiteoutCanvas.width / containerRect.width;
    var scaleY = whiteoutCanvas.height / containerRect.height;

    // Collect displayed page <img> elements, skipping thumbnail strip
    var allImgs = labelContainer.querySelectorAll('img');
    var pageImgEls = [];
    for (var i = 0; i < allImgs.length; i++) {
      if (!allImgs[i].closest('.page-thumb')) pageImgEls.push(allImgs[i]);
    }
    if (pageImgEls.length === 0) return;

    // Map displayed tile index → pageImages index (accounting for deselected pages)
    var selIndexes = [];
    for (var i = 0; i < selectedPages.length; i++) {
      if (selectedPages[i] !== false) selIndexes.push(i);
    }

    var baked = {};
    for (var t = 0; t < pageImgEls.length; t++) {
      var pageIdx = (contentType === 'image') ? 0 : (t < selIndexes.length ? selIndexes[t] : -1);
      if (pageIdx < 0 || baked[pageIdx]) continue;

      var imgEl = pageImgEls[t];
      var imgRect = imgEl.getBoundingClientRect();

      // Map image position to canvas pixel coordinates
      var cx = (imgRect.left - containerRect.left) * scaleX;
      var cy = (imgRect.top - containerRect.top) * scaleY;
      var cw = imgRect.width * scaleX;
      var ch = imgRect.height * scaleY;
      if (cw <= 0 || ch <= 0) continue;

      // Composite: draw original page then overlay whiteout region
      var tmpCanvas = document.createElement('canvas');
      tmpCanvas.width = imgEl.naturalWidth || Math.round(cw);
      tmpCanvas.height = imgEl.naturalHeight || Math.round(ch);
      var tmpCtx = tmpCanvas.getContext('2d');
      tmpCtx.drawImage(imgEl, 0, 0, tmpCanvas.width, tmpCanvas.height);
      tmpCtx.drawImage(whiteoutCanvas, cx, cy, cw, ch, 0, 0, tmpCanvas.width, tmpCanvas.height);

      pageImages[pageIdx] = tmpCanvas.toDataURL('image/jpeg', 0.98);
      baked[pageIdx] = true;
    }

    clearWhiteout();
  }

  function renderPdfPages(pdfData, retried) {
    labelContainer.innerHTML = '';
    pageImages = [];
    pageOrientations = [];
    pageSizes = [];
    contentType = 'pdf';
    pdfRenderComplete = false;
    var container = document.createElement('div');
    container.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;padding:4px';
    labelContainer.appendChild(container);

    // pdf.js is loaded from a CDN — at the godam the WiFi sometimes has the LAN
    // + printer but no internet, so the engine can be missing. Fail with a clear
    // message instead of throwing an uncaught ReferenceError and leaving a blank
    // screen the operator can't recover from.
    if (typeof pdfjsLib === 'undefined' && !retried) {
      labelContainer.innerHTML = '<div style="padding:32px 16px;text-align:center;color:#888;font-size:14px">Opening PDF…</div>';
      loadPdfJs().then(function () { renderPdfPages(pdfData, true); }, function () { renderPdfPages(pdfData, true); });
      return;
    }
    if (typeof pdfjsLib === 'undefined') {
      try { if (window.PrintRemote) window.PrintRemote.report('pdf_fail', 'pdf.js did not load'); } catch (e) {}
      pdfRenderComplete = true;
      labelContainer.innerHTML =
        '<div style="padding:32px 16px;text-align:center;color:#c00">' +
        '<div style="font-size:15px;font-weight:600">Could not open PDF</div>' +
        '<div style="font-size:13px;margin-top:4px;color:#888">PDF viewer not loaded (no internet). Connect to WiFi with internet once, then reopen.</div>' +
        '</div>';
      return;
    }
    var pdfTask;
    try { pdfTask = pdfjsLib.getDocument(pdfData); }
    catch (e) {
      pdfRenderComplete = true;
      labelContainer.innerHTML = '<div style="padding:32px 16px;text-align:center;color:#c00"><div style="font-size:15px;font-weight:600">Could not open PDF</div><div style="font-size:13px;margin-top:4px;color:#888">' + (e.message || e) + '</div></div>';
      return;
    }
    pdfTask.promise.then(function(pdf) {
      function renderPage(num) {
        if (num > pdf.numPages) { resizeCanvas(); return; }
        pdf.getPage(num).then(function(page) {
          var containerWidth = labelContainer.offsetWidth - 16;
          var vp = page.getViewport({ scale: 1 });
          pageSizes[num - 1] = [vp.width, vp.height];
          var scale = Math.min(2480 / vp.width, 10);
          console.log('[RENDER] Page ' + num + ': vp=' + vp.width.toFixed(0) + 'x' + vp.height.toFixed(0) + ' scale=' + scale.toFixed(2));
          var scaled = page.getViewport({ scale: scale });

          var canvas = document.createElement('canvas');
          canvas.width = scaled.width;
          canvas.height = scaled.height;
          canvas.style.cssText = 'width:100%;display:block;border-radius:4px;background:#fff';
          container.appendChild(canvas);

          page.render({ canvasContext: canvas.getContext('2d'), viewport: scaled }).promise.then(function() {
            var orient = scaled.width > scaled.height ? 'landscape' : 'portrait';
            pageOrientations.push(orient);
            console.log('[RENDER] Page ' + num + ': canvas=' + canvas.width + 'x' + canvas.height + ' orient=' + orient);
            var durl = canvas.toDataURL('image/jpeg', 0.95);
            pageImages.push(durl);
            // A 600-DPI A4 canvas is ~35M pixels (~140 MB backing store). Keeping
            // one per page in the DOM crashes the WebView on long PDFs. Swap the
            // canvas for a lightweight <img> of the captured JPEG (same preview)
            // and free the canvas, so only ONE big canvas exists at a time.
            var pimg = document.createElement('img');
            pimg.src = durl;
            pimg.style.cssText = 'width:100%;display:block;border-radius:4px;background:#fff';
            try { container.replaceChild(pimg, canvas); } catch (e) {}
            canvas.width = 0; canvas.height = 0;
            if (num === pdf.numPages) {
              pdfRenderComplete = true;
              console.log('[RENDER] All ' + pdf.numPages + ' pages rendered, pdfRenderComplete=true');
              initSelectedPages();
              updatePreviewLayout();
            }
            renderPage(num + 1);
          });
        });
      }
      renderPage(1);
    }).catch(function(err) {
      try { if (window.PrintRemote) window.PrintRemote.report('pdf_fail', String(err && err.message || err)); } catch (e) {}
      pdfRenderComplete = true; // unblock print button even on failure
      labelContainer.innerHTML =
        '<div style="padding:32px 16px;text-align:center;color:#c00">' +
        '<div style="font-size:15px;font-weight:600">Could not load PDF</div>' +
        '<div style="font-size:13px;margin-top:4px;color:#888">' + (err.message || err) + '</div>' +
        '</div>';
    });
  }

  function base64ToUint8Array(b64) {
    var raw = atob(b64);
    var arr = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  // Many providers (Telegram, some file managers, Downloads) hand a PDF/image
  // over with a null or "application/octet-stream" type. Branch on the mime
  // when it's usable, else fall back to the filename extension, so the document
  // still opens instead of dead-ending on a bare filename card.
  function resolveMime(name, mime) {
    var m = (mime || '').toLowerCase();
    if (m.indexOf('image/') === 0 || m === 'application/pdf') return m;
    var ext = (String(name || '').split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return 'application/pdf';
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif'].indexOf(ext) >= 0) {
      return 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    }
    return m || 'application/octet-stream';
  }
  function unsupportedCard(name) {
    contentType = 'label';
    pageImages = [];
    pageOrientations = [];
    labelContainer.innerHTML =
      '<div style="padding:32px 16px;text-align:center;color:#555">' +
      '<div style="font-size:15px;font-weight:600">Cannot preview this file</div>' +
      '<div style="font-size:13px;margin-top:4px;color:#888">' + (name || '') + '</div>' +
      '<div style="font-size:12px;margin-top:8px;color:#aaa">Only PDF and image files can be printed.</div>' +
      '</div>';
  }

  function displayFile(file) {
    origPdf = null;
    fileName = file && file.name || '';
    clearWhiteout();
    eraserEverUsed = false;
    zoom = 1;
    applyZoom();
    var ftype = resolveMime(file.name, file.type);
    if (ftype.startsWith('image/')) {
      contentType = 'image';
      pageImages = [];
      pageOrientations = [];
      // Read as data URL for printing
      var imgReader = new FileReader();
      imgReader.onload = function() {
        pageImages = [imgReader.result];
        initSelectedPages();
        updatePreviewLayout();
      };
      imgReader.readAsDataURL(file);
    } else if (ftype === 'application/pdf') {
      var reader = new FileReader();
      reader.onload = function() {
        var u8 = new Uint8Array(reader.result);
        origPdf = u8.slice(0);
        renderPdfPages({ data: u8 });
      };
      reader.readAsArrayBuffer(file);
    } else {
      unsupportedCard(file.name);
    }
  }

  function displayFileFromBase64(name, mimeType, base64Data) {
    origPdf = null;
    fileName = name || '';
    clearWhiteout();
    eraserEverUsed = false;
    zoom = 1;
    applyZoom();
    var ftype = resolveMime(name, mimeType);   // providers often send null/octet-stream
    if (ftype.startsWith('image/')) {
      contentType = 'image';
      pageOrientations = [];
      var dataUrl = 'data:' + ftype + ';base64,' + base64Data;
      pageImages = [dataUrl];
      initSelectedPages();
      // An image used to be dropped into the preview as a bare centred <img>,
      // so it never showed the A4 sheet the PDF path builds — "it doesn't open
      // the A4 layout". updatePreviewLayout already handles images (it fills
      // the N-up grid with copies) and keeps the eraser canvas aligned.
      updatePreviewLayout();
    } else if (ftype === 'application/pdf') {
      var u8b = base64ToUint8Array(base64Data);
      origPdf = u8b.slice(0);
      renderPdfPages({ data: u8b });
    } else {
      unsupportedCard(name);
    }
  }

  // ── Open File button (file picker) ──
  openFileBtn.addEventListener('click', function() {
    console.log('Open File button clicked');
    // Use native Android file picker if available (WebView fileInput.click() is unreliable)
    if (window.AndroidBridge) {
      try { window.AndroidBridge.openFilePicker(); }
      catch(e) { console.log('[FILE] openFilePicker failed: ' + e.message); fileInput.click(); }
    } else {
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', function() {
    console.log('File selected:', fileInput.files[0] ? fileInput.files[0].name : 'none');
    if (fileInput.files && fileInput.files[0]) {
      displayFile(fileInput.files[0]);
      fileInput.value = '';
    }
  });

  // ── Helper: export selected pages (download or share) ──
  // ── Web-native PDF builder from JPEG data URLs ──
  // Builds a valid PDF with embedded JPEG images (no external library needed)
  function buildPdfFromImages(imageDataUrls) {
    console.log('[PDF-BUILD] Building PDF from ' + imageDataUrls.length + ' images');
    var objects = [];
    var xref = [];

    function addObj(content) {
      var num = objects.length + 1;
      objects.push(num + ' 0 obj\n' + content + '\nendobj\n');
      return num;
    }

    // Decode base64 JPEG data URLs to binary arrays
    var imgBinaries = [];
    for (var i = 0; i < imageDataUrls.length; i++) {
      var dataUrl = imageDataUrls[i];
      var base64 = dataUrl.indexOf(',') >= 0 ? dataUrl.split(',')[1] : dataUrl;
      var raw = atob(base64);
      var bytes = new Uint8Array(raw.length);
      for (var j = 0; j < raw.length; j++) bytes[j] = raw.charCodeAt(j);
      imgBinaries.push(bytes);
      console.log('[PDF-BUILD] Image ' + i + ': base64len=' + base64.length + ' bytes=' + bytes.length);
    }

    // Get image dimensions from JPEG SOF marker
    function getJpegDimensions(data) {
      var pos = 2;
      while (pos < data.length - 1) {
        if (data[pos] !== 0xFF) break;
        var marker = data[pos + 1];
        if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
          var h = (data[pos + 5] << 8) | data[pos + 6];
          var w = (data[pos + 7] << 8) | data[pos + 8];
          return { width: w, height: h };
        }
        var len = (data[pos + 2] << 8) | data[pos + 3];
        pos += 2 + len;
      }
      return { width: 595, height: 842 }; // fallback A4
    }

    // Object 1: Catalog
    var catalogNum = addObj('<< /Type /Catalog /Pages 2 0 R >>');

    // Build page tree — we need to know all objects first
    // Reserve object 2 for Pages
    objects.push(''); // placeholder for Pages object
    var pagesNum = 2;

    var pageObjNums = [];
    var imgObjNums = [];

    for (var p = 0; p < imageDataUrls.length; p++) {
      var dim = getJpegDimensions(imgBinaries[p]);
      console.log('[PDF-BUILD] Page ' + p + ': imgDim=' + dim.width + 'x' + dim.height);

      // Determine page size in points (A4 = 595x842)
      var landscape = dim.width > dim.height;
      var pageW = landscape ? 842 : 595;
      var pageH = landscape ? 595 : 842;

      // Image XObject — stored as obj num
      var imgNum = objects.length + 1;
      // We'll build the stream content after, using a special marker
      imgObjNums.push({ num: imgNum, dataIdx: p, w: dim.width, h: dim.height });
      objects.push('IMG_PLACEHOLDER_' + p); // will be replaced

      // Content stream: draw image scaled to full page
      var contentStr = 'q ' + pageW + ' 0 0 ' + pageH + ' 0 0 cm /Img' + p + ' Do Q';
      var contentNum = addObj('<< /Length ' + contentStr.length + ' >>\nstream\n' + contentStr + '\nendstream');

      // Page object
      var pageNum = addObj('<< /Type /Page /Parent ' + pagesNum + ' 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Contents ' + contentNum + ' 0 R /Resources << /XObject << /Img' + p + ' ' + imgNum + ' 0 R >> >> >>');
      pageObjNums.push(pageNum);
    }

    // Now fill in Pages object (object 2)
    var kidsStr = '';
    for (var k = 0; k < pageObjNums.length; k++) {
      kidsStr += pageObjNums[k] + ' 0 R ';
    }
    objects[1] = pagesNum + ' 0 obj\n<< /Type /Pages /Kids [' + kidsStr.trim() + '] /Count ' + pageObjNums.length + ' >>\nendobj\n';

    // Now build the actual PDF binary
    // First, build all non-image object strings
    var header = '%PDF-1.4\n%\xFF\xFF\xFF\xFF\n';
    var chunks = [header];
    var offsets = [];

    for (var o = 0; o < objects.length; o++) {
      if (typeof objects[o] === 'string' && objects[o].indexOf('IMG_PLACEHOLDER_') === 0) {
        // This is an image object — we'll handle it specially
        var idx = parseInt(objects[o].replace('IMG_PLACEHOLDER_', ''));
        var imgInfo = imgObjNums[idx];
        var imgHeader = (o + 1) + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgInfo.w + ' /Height ' + imgInfo.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + imgBinaries[idx].length + ' >>\nstream\n';
        var imgFooter = '\nendstream\nendobj\n';

        offsets.push(chunks.reduce(function(sum, c) { return sum + (typeof c === 'string' ? c.length : c.length); }, 0));
        chunks.push(imgHeader);
        chunks.push(imgBinaries[idx]); // raw binary
        chunks.push(imgFooter);
      } else {
        offsets.push(chunks.reduce(function(sum, c) { return sum + (typeof c === 'string' ? c.length : c.length); }, 0));
        chunks.push(objects[o]);
      }
    }

    // Cross-reference table
    var xrefOffset = chunks.reduce(function(sum, c) { return sum + (typeof c === 'string' ? c.length : c.length); }, 0);
    var xrefStr = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    for (var x = 0; x < offsets.length; x++) {
      var off = offsets[x].toString();
      while (off.length < 10) off = '0' + off;
      xrefStr += off + ' 00000 n \n';
    }
    xrefStr += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogNum + ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF';
    chunks.push(xrefStr);

    // Combine all chunks into a single Uint8Array
    var totalLen = 0;
    for (var ci = 0; ci < chunks.length; ci++) {
      totalLen += (typeof chunks[ci] === 'string') ? chunks[ci].length : chunks[ci].length;
    }
    var result = new Uint8Array(totalLen);
    var pos = 0;
    for (var ci2 = 0; ci2 < chunks.length; ci2++) {
      var chunk = chunks[ci2];
      if (typeof chunk === 'string') {
        for (var si = 0; si < chunk.length; si++) {
          result[pos++] = chunk.charCodeAt(si);
        }
      } else {
        result.set(chunk, pos);
        pos += chunk.length;
      }
    }

    console.log('[PDF-BUILD] Final PDF size: ' + result.length + ' bytes');
    return result;
  }

  function exportPdf(action) {
    try {
      var isAndroid = !!(window.AndroidBridge && window.AndroidBridge.isAndroid && window.AndroidBridge.isAndroid());
      console.log('[EXPORT] ' + action + ' clicked. contentType=' + contentType
        + ' pageImages=' + pageImages.length + ' eraserEverUsed=' + eraserEverUsed
        + ' isAndroid=' + isAndroid);

      // Check if anything is loaded
      if (pageImages.length === 0) {
        console.log('[EXPORT] ' + action + ': no pages loaded, aborting');
        alert('Open a file first');
        return;
      }

      // Save eraser state BEFORE baking (bakeStrokes→clearWhiteout clears strokes)
      var hadEraser = eraserEverUsed;
      console.log('[EXPORT] ' + action + ': hadEraser=' + hadEraser + ' strokes=' + strokes.length);
      bakeStrokes();

      // Build selected pages list
      var selectedImgs = [];
      for (var i = 0; i < pageImages.length; i++) {
        if (selectedPages[i] !== false) selectedImgs.push(pageImages[i]);
      }
      console.log('[EXPORT] ' + action + ': selectedImgs=' + selectedImgs.length
        + '/' + pageImages.length + ' contentType=' + contentType);

      if (selectedImgs.length === 0) {
        console.log('[EXPORT] ' + action + ': no pages selected, aborting');
        alert('No pages selected');
        return;
      }

      // ── Composite N-up sheets when layout > 1 ──
      var layout = parseInt(layoutSelect.value, 10) || 1;
      console.log('[EXPORT] layout=' + layout);
      if (layout > 1 && (contentType === 'pdf' || contentType === 'image')) {
        var pages = (contentType === 'image')
          ? Array(layout).fill(selectedImgs[0])
          : selectedImgs;
        // Preload all images first (data URLs don't decode synchronously)
        var imgPromises = [];
        for (var k = 0; k < pages.length; k++) {
          imgPromises.push((function(src) {
            return new Promise(function(resolve) {
              var img = new Image();
              img.onload = function() { resolve(img); };
              img.onerror = function() { resolve(img); };
              img.src = src;
            });
          })(pages[k]));
        }
        Promise.all(imgPromises).then(function(images) {
          var composited = [];
          var sheetW = 4960;  // A4 width at 600 DPI
          var sheetH = 7016;  // A4 height at 600 DPI
          for (var i = 0; i < images.length; i += layout) {
            var count = Math.min(layout, images.length - i);
            var cols, rows;
            if (layout === 2) { cols = 1; rows = 2; }
            else if (layout === 3) { cols = 1; rows = 3; }
            else { cols = 2; rows = 2; }
            var tileW = Math.floor(sheetW / cols);
            var tileH = Math.floor(sheetH / rows);
            var sheetCanvas = document.createElement('canvas');
            sheetCanvas.width = sheetW;
            sheetCanvas.height = sheetH;
            var sCtx = sheetCanvas.getContext('2d');
            sCtx.fillStyle = '#ffffff';
            sCtx.fillRect(0, 0, sheetW, sheetH);
            for (var j = 0; j < count; j++) {
              var col = j % cols;
              var row = Math.floor(j / cols);
              var img = images[i + j];
              var dx = col * tileW;
              var dy = row * tileH;
              var imgW = img.naturalWidth || img.width;
              var imgH = img.naturalHeight || img.height;
              if (imgW > 0 && imgH > 0) {
                var scale = Math.min(tileW / imgW, tileH / imgH);
                var drawW = imgW * scale;
                var drawH = imgH * scale;
                var offsetX = dx + (tileW - drawW) / 2;
                var offsetY = dy + (tileH - drawH) / 2;
                sCtx.drawImage(img, offsetX, offsetY, drawW, drawH);
              } else {
                sCtx.drawImage(img, dx, dy, tileW, tileH);
              }
            }
            composited.push(sheetCanvas.toDataURL('image/jpeg', 0.92));
          }
          console.log('[EXPORT] composited ' + images.length + ' pages into ' + composited.length + ' sheets (layout=' + layout + ')');
          finishExport(composited, action, hadEraser, isAndroid, layout);
        });
        return;
      }

      finishExport(selectedImgs, action, hadEraser, isAndroid, layout);
    } catch (err) {
      console.error('[EXPORT] ' + action + ' ERROR: ' + err.message + '\n' + err.stack);
      alert('Export failed: ' + err.message);
    }
  }

  function finishExport(selectedImgs, action, hadEraser, isAndroid, layout) {
    try {
      // ── Android path (try/catch because typeof is unreliable for bridge methods) ──
      if (isAndroid) {
        var allSelected = selectedImgs.length === pageImages.length;
        var hasOriginal = false;
        try { hasOriginal = window.AndroidBridge.hasOriginalPdf(); } catch(e) {}
        var useOriginal = !hadEraser && allSelected && contentType === 'pdf' && hasOriginal && layout === 1;

        console.log('[EXPORT] Android path: allSelected=' + allSelected
          + ' hasOriginal=' + hasOriginal + ' useOriginal=' + useOriginal);

        var bridgeHandled = false;
        if (action === 'download') {
          if (useOriginal) {
            try { window.AndroidBridge.downloadOriginalPdf(); bridgeHandled = true;
              console.log('[EXPORT] downloadOriginalPdf() OK'); } catch(e) {
              console.log('[EXPORT] downloadOriginalPdf() failed: ' + e.message); }
          }
          if (!bridgeHandled) {
            try { window.AndroidBridge.downloadPdf(JSON.stringify(selectedImgs)); bridgeHandled = true;
              console.log('[EXPORT] downloadPdf() OK'); } catch(e) {
              console.log('[EXPORT] downloadPdf() failed: ' + e.message); }
          }
        } else {
          if (useOriginal) {
            try { window.AndroidBridge.shareOriginalPdf(); bridgeHandled = true;
              console.log('[EXPORT] shareOriginalPdf() OK'); } catch(e) {
              console.log('[EXPORT] shareOriginalPdf() failed: ' + e.message); }
          }
          if (!bridgeHandled) {
            try { window.AndroidBridge.sharePdf(JSON.stringify(selectedImgs)); bridgeHandled = true;
              console.log('[EXPORT] sharePdf() OK'); } catch(e) {
              console.log('[EXPORT] sharePdf() failed: ' + e.message); }
          }
        }
        if (bridgeHandled) return;
        console.log('[EXPORT] All bridge methods failed, falling through to web path');
      }

      // ── Web path (browser / GitHub Pages / WebView fallback) ──
      console.log('[EXPORT] Web path: building PDF from ' + selectedImgs.length + ' images');
      var pdfBytes = buildPdfFromImages(selectedImgs);
      var blob = new Blob([pdfBytes], { type: 'application/pdf' });
      var fileName = 'print-document-' + Date.now() + '.pdf';
      console.log('[EXPORT] PDF blob created: ' + blob.size + ' bytes, fileName=' + fileName);

      // Helper: convert blob to base64 data URL
      function blobToDataUrl(b, cb) {
        var reader = new FileReader();
        reader.onloadend = function() { cb(reader.result); };
        reader.readAsDataURL(b);
      }

      // Helper: trigger download using best available method
      function triggerDownload(b, name) {
        // Method 1: <a> download (works in browsers, not in most WebViews)
        var url = URL.createObjectURL(b);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        console.log('[EXPORT] Tried <a>.click() download');

        // Method 2: window.open with blob URL (triggers WebView DownloadListener)
        setTimeout(function() {
          try {
            var w = window.open(url, '_blank');
            if (w) { console.log('[EXPORT] window.open(blobUrl) OK'); }
            else { console.log('[EXPORT] window.open blocked, trying data URL'); }
          } catch(e) {
            console.log('[EXPORT] window.open failed: ' + e.message);
          }
        }, 300);

        setTimeout(function() { URL.revokeObjectURL(url); }, 10000);
      }

      if (action === 'share' && navigator.share) {
        // Share via Web Share API (Chrome, modern browsers)
        var file = new File([blob], fileName, { type: 'application/pdf' });
        var shareData = { files: [file], title: 'Print Document' };
        if (navigator.canShare && navigator.canShare(shareData)) {
          navigator.share(shareData).then(function() {
            console.log('[EXPORT] Share completed');
          }).catch(function(err) {
            console.log('[EXPORT] Share failed: ' + err.message + ', downloading instead');
            triggerDownload(blob, fileName);
          });
        } else {
          console.log('[EXPORT] canShare false, downloading instead');
          triggerDownload(blob, fileName);
        }
      } else {
        // Download (or share fallback)
        if (action === 'share') console.log('[EXPORT] Web Share API not available, downloading instead');
        triggerDownload(blob, fileName);
      }
    } catch (err) {
      console.error('[EXPORT] ' + action + ' ERROR: ' + err.message + '\n' + err.stack);
      alert('Export failed: ' + err.message);
    }
  }

  // ── Download PDF button ──
  downloadBtn.addEventListener('click', function() { exportPdf('download'); });

  // ── Share PDF button ──
  shareBtn.addEventListener('click', function() { exportPdf('share'); });

  window.PrintApp = {
    state: function () {
      return {
        contentType: contentType, pageImages: pageImages, selected: selectedPages,
        layout: parseInt(layoutSelect.value, 10) || 1, eraser: eraserEverUsed,
        ready: pdfRenderComplete, duplex: duplexEnabled, origPdf: origPdf,
        pageSizes: pageSizes, name: fileName
      };
    },
    bake: function () { bakeStrokes(); },
    toast: function (m, bad) { showToast(m, bad); },
    openFile: function (f) { displayFile(f); }
  };

  window.handleNativeFile = displayFileFromBase64;

  // Chunked native-file transfer (build 99+). A phone photo/PDF is 2-6 MB, so
  // its base64 is several MB — passing that in ONE evaluateJavascript call
  // silently fails on Android above ~1-2 MB, which is why "the image doesn't
  // open". The native side now streams it in 512 KB pieces: start → chunks →
  // end. We reassemble and render only on end.
  window._nfStart = function () { window.__nfBuf = []; };
  window._nfChunk = function (c) { (window.__nfBuf = window.__nfBuf || []).push(c); };
  window._nfEnd = function (name, mime) {
    var b64 = (window.__nfBuf || []).join('');
    window.__nfBuf = [];
    console.log('[FILE] native sent ' + b64.length + ' b64 chars: ' + name + ' (' + mime + ')');
    if (b64) {
      displayFileFromBase64(name, mime, b64);
    } else {
      labelContainer.innerHTML =
        '<div style="padding:32px 16px;text-align:center;color:#555">' +
        '<div style="font-size:15px;font-weight:600">Could not read that file</div>' +
        '<div style="font-size:13px;margin-top:4px;color:#888">' + (name || '') + '</div>' +
        '<div style="font-size:12px;margin-top:8px;color:#aaa">Open it again, or pick it from a different folder.</div>' +
        '</div>';
    }
  };

  if (window._pendingFile) {
    displayFileFromBase64(window._pendingFile.name, window._pendingFile.type, window._pendingFile.data);
    window._pendingFile = null;
  }

  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async function(launchParams) {
      if (launchParams.files && launchParams.files.length > 0) {
        var handle = launchParams.files[0];
        var file = await handle.getFile();
        displayFile(file);
      }
    });
  }
});
