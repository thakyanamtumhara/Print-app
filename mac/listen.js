#!/usr/bin/env node
// The Mac printer "Godam Printer (internet)": CUPS hands each job's PDF to this
// listener (socket://127.0.0.1:9101, pass-through PPD), and it goes to the godam
// print queue through send.js. Runs as a launchd agent (com.ketu.godamprint).
'use strict';
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { send } = require('./send.js');
const { execFile } = require('child_process');
function notify(text) {
  execFile('/usr/bin/osascript', ['-e', `display notification ${JSON.stringify(text)} with title "Godam printer"`], () => {});
}

const PORT = Number(process.env.GODAM_PRINT_PORT || 9101);
const DIR = path.join(os.homedir(), '.print-godam');
const MAX = 40 * 1024 * 1024;

function log(m) { try { fs.appendFileSync(path.join(DIR, 'listen.log'), new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} }

function splitCopies(buf) {
  const marks = [];
  let i = buf.indexOf('%PDF-');
  while (i >= 0) { marks.push(i); i = buf.indexOf('%PDF-', i + 5); }
  if (!marks.length) return null;
  const first = buf.slice(marks[0], marks.length > 1 ? marks[1] : buf.length);
  let copies = 1;
  for (let k = 1; k < marks.length; k++) {
    const part = buf.slice(marks[k], k + 1 < marks.length ? marks[k + 1] : buf.length);
    if (Math.abs(part.length - first.length) <= 2) copies++;
  }
  if (copies !== marks.length) return { pdf: buf.slice(marks[0]), copies: 1 };
  return { pdf: first, copies };
}

async function handle(buf) {
  const s = splitCopies(buf);
  if (!s) {
    log('not a PDF (' + buf.length + ' bytes, starts ' + JSON.stringify(buf.slice(0, 12).toString('latin1')) + ')');
    notify('Not sent: this app gave a file the godam printer cannot take. Save it as PDF and print the PDF.');
    return;
  }
  const stamp = new Date();
  const file = path.join(DIR, 'cups-' + stamp.getTime() + '.pdf');
  fs.writeFileSync(file, s.pdf, { mode: 0o600 });
  const title = 'Mac print ' + stamp.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  log('job ' + s.pdf.length + ' bytes, copies ' + s.copies);
  try { await send(file, title, s.copies); } catch (e) { log('send failed ' + (e && e.message)); }
  finally { fs.unlink(file, () => {}); }
}

fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
net.createServer((sock) => {
  const chunks = [];
  let size = 0;
  let over = false;
  sock.setTimeout(120000, () => sock.destroy());
  sock.on('data', (d) => {
    size += d.length;
    if (size > MAX) { over = true; sock.destroy(); return; }
    chunks.push(d);
  });
  sock.on('end', () => { if (!over) handle(Buffer.concat(chunks)); });
  sock.on('close', () => { if (over) { log('too big (' + size + ' bytes)'); notify('Not sent: too big. Print fewer pages.'); } });
  sock.on('error', () => {});
}).on('error', (e) => { log('listen error ' + e.message); process.exit(1); })
  .listen(PORT, '127.0.0.1', () => log('listening on 127.0.0.1:' + PORT));
