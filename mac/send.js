#!/usr/bin/env node
// Send a PDF to the godam printer over the internet (Print from anywhere).
//   node send.js --pair <6-digit code> [name]   connect this Mac once (code from track.sale91.com/print/pair)
//   node send.js <file.pdf> [title]             send one PDF; macOS notifications say what happened
// Used by "~/Library/PDF Services/Send to Godam Printer" (Cmd+P → PDF ▾) and by listen.js (the
// "Godam Printer (internet)" printer in every print dialog, Chrome's Destination list included).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const API = process.env.PRINT_API || 'https://track.sale91.com';
const DIR = path.join(os.homedir(), '.print-godam');
const KEY_FILE = path.join(DIR, 'key');
const LOG = path.join(DIR, 'send.log');

function log(m) { try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }
function notify(title, text) {
  const s = `display notification ${JSON.stringify(String(text).slice(0, 200))} with title ${JSON.stringify(title)}`;
  execFile('/usr/bin/osascript', ['-e', s], () => {});
}
async function call(method, p, body, key) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['x-print-key'] = key;
  const r = await fetch(API + p, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(body ? 180000 : 15000) });
  let j = {};
  try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function pair(code, name) {
  const r = await call('POST', '/api/print/k/pair', { code, name: name || 'MacBook print dialog' });
  if (r.status !== 200 || !r.body.key) { console.error('Not connected:', r.body.error || r.status); process.exit(1); }
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(KEY_FILE, r.body.key + '\n', { mode: 0o600 });
  console.log('Connected as', r.body.name);
}

async function send(file, title, copies) {
  let key = '';
  try { key = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch (e) {}
  if (!key) { notify('Godam printer', 'This Mac is not connected. Open track.sale91.com/print/pair for a code.'); return; }
  const buf = fs.readFileSync(file);
  if (buf.slice(0, 5).toString() !== '%PDF-') { notify('Godam printer', 'Not a PDF.'); return; }
  const b64 = buf.toString('base64');
  if (b64.length > 9.3 * 1024 * 1024) { notify('Godam printer', 'Too big to send. Print fewer pages.'); return; }
  const name = String(title || path.basename(file)).replace(/[\u0000-\u001f]/g, ' ').slice(0, 60);
  let r;
  try { r = await call('POST', '/api/print/k/send', { pdfB64: b64, name, copies: Math.min(30, Math.max(1, copies | 0 || 1)) }, key); }
  catch (e) { notify('Godam printer', 'Not sent: no internet.'); log('send error ' + e.message); return; }
  log('send ' + name + ' -> ' + r.status + ' ' + JSON.stringify(r.body));
  if (r.status !== 200 || !r.body.id) { notify('Godam printer · not sent', r.body.error || ('Error ' + r.status)); return; }
  notify('Godam printer', (r.body.already ? 'Already sent, waiting: ' : 'Sent: ') + name);
  const id = r.body.id;
  const until = Date.now() + 10 * 60 * 1000;
  let last = '';
  while (Date.now() < until) {
    await sleep(4000);
    let s;
    try { s = await call('GET', '/api/print/k/status?ids=' + encodeURIComponent(id), null, key); } catch (e) { continue; }
    const j = s.body && s.body.jobs && s.body.jobs[id];
    if (!j) continue;
    if (j.status !== last) log('status ' + id + ' ' + j.status);
    last = j.status;
    if (j.status === 'done') { notify('Godam printer', '✓ Printed: ' + name); return; }
    if (j.status === 'error') { notify('Godam printer · not printed', j.message || name); return; }
    if (j.status === 'cancelled' || j.status === 'gone') return;
  }
  notify('Godam printer', 'Still waiting at the godam: ' + name + '. It prints when a device there is on.');
}

module.exports = { send };
if (require.main === module) (async () => {
  const a = process.argv.slice(2);
  if (a[0] === '--pair') return pair(a[1], a[2]);
  if (!a[0]) { console.error('usage: send.js <file.pdf> [title] | --pair <code> [name]'); process.exit(1); }
  await send(a[0], a[1]);
})().catch(e => { log('fatal ' + (e && e.stack || e)); notify('Godam printer', 'Not sent: ' + (e && e.message || e)); });
