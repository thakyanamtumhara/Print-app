package com.printapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 4x6 sticker printer relay on a godam phone, so stickers no longer need the
 * Mac on the godam Wi-Fi (Ketu, 7-Dec-2026: "I do not want the Mac to be
 * required for the thermal printer"). A port of the Mac relay
 * (thermal-printer/thermal_relay.js): same queue (/api/print/next?dev=thermal),
 * same TSPL bytes (Tspl), same ack rules (never requeue once a byte reached the
 * printer; a per-phone ledger stops a re-claim printing twice).
 *
 * Off unless thermal.json (GitHub Pages, read every 5 min) says on AND lists
 * this phone's relay name: staff phones go home to other 192.168.1.x networks.
 * Talks ONLY to the configured sticker address, or to the address the printer
 * announces under its exact thermal.json "name" (StickerFinder), never to the Brother's, and
 * polls the queue ONLY while the sticker printer answers its own status
 * question: a silent relay lets the dashboard send labels straight to the
 * Brother instead of waiting 3 min for a sticker that cannot print.
 */
final class ThermalRelay implements Runnable {
    static final String CFG_URL = "https://thakyanamtumhara.github.io/Print-app/thermal.json";
    private static final String TAG = "thermal";
    private static final String LEDGER = "thermal_ledger";
    private static final long CFG_EVERY_MS = 5 * 60 * 1000;
    private static final long CLAIM_MAX_AGE_MS = 5 * 60 * 1000;
    private static final int IDLE_MS = 4000, DOWN_MS = 15000, OFF_MS = 60000;
    private static final long FIND_EVERY_MS = 60000, FIND_WAIT_MS = 8000;
    private static final long HEALTH_EVERY_MS = 60000, HEAL_GAP_MS = 10 * 60 * 1000;
    private static final int RESTART_WAIT_MS = 20000, HANDSHAKE_MS = 2500, BUSY_TRIES = 6;

    static volatile String state = "";

    private final Context ctx;
    private volatile boolean running = true;
    private JSONObject cfg;
    private long cfgAt = 0;
    private String ip;
    private int port;
    private volatile String found;
    private long findAt = 0;
    private long healthAt = 0, healAt = 0;

    ThermalRelay(Context ctx) { this.ctx = ctx.getApplicationContext(); }

    void stop() { running = false; }

    /** Short line for the queue notification, empty while this phone is not a sticker relay. */
    static String suffix() {
        String s = state;
        return s == null || s.isEmpty() ? "" : " · 🏷 " + s;
    }

    static String agentName(SharedPreferences p) {
        String raw = p.getString("deviceName", "");
        String s = raw.toLowerCase().replaceAll("[^a-z0-9_-]+", "-").replaceAll("^-+|-+$", "");
        String agent = s.isEmpty() ? "phone" : ("phone-" + s);
        if (agent.length() > 24) agent = agent.substring(0, 24).replaceAll("-+$", "");
        return agent;
    }

    private SharedPreferences prefs() {
        return ctx.getSharedPreferences(PrintQueueService.PREFS, Context.MODE_PRIVATE);
    }

    @Override public void run() {
        while (running) {
            long sleep;
            try { sleep = cycle(); }
            catch (InterruptedException e) { return; }
            catch (Throwable t) { state = "error: " + msg(t); Log.w(TAG, "cycle", t); sleep = DOWN_MS; }
            try { Thread.sleep(sleep); } catch (InterruptedException e) { return; }
        }
    }

    private long cycle() throws Exception {
        SharedPreferences p = prefs();
        JSONObject c = config(p);
        String base = trimSlash(p.getString("wodUrl", ""));
        String token = p.getString("token", "");
        String agent = agentName(p);
        String why = notEligible(c, p, agent, base, token);
        if (why != null) { state = ""; Log.d(TAG, "idle: " + why); return OFF_MS; }
        String cfgIp = c.optString("ip", "").trim();
        port = c.optInt("port", 9100);
        String brother = p.getString("printerIp", "").trim();
        String name = c.optString("name", "").trim();
        boolean up = false;
        // 1. where the printer was last found by its own name (DHCP can move it off thermal.json's address)
        if (found != null && !found.equals(brother)) { ip = found; up = answers(); if (!up) found = null; }
        // 2. thermal.json's address
        if (!up) { ip = cfgIp; up = answers(); }
        // 3. ask the Wi-Fi for the printer's exact name, at most once a minute while it is missing
        if (!up && !name.isEmpty() && System.currentTimeMillis() - findAt >= FIND_EVERY_MS) {
            findAt = System.currentTimeMillis();
            String hit = StickerFinder.find(ctx, name, brother, FIND_WAIT_MS);
            if (hit != null && !hit.equals(cfgIp)) {
                ip = hit;
                up = answers();
                if (up) { found = hit; Log.i(TAG, "sticker printer " + name + " found at " + hit); }
            }
        }
        if (!up) {
            // Silent on purpose: no queue poll, so the dashboard sees no sticker relay
            // and prints on the Brother at once.
            state = "sticker printer not answering";
            return DOWN_MS;
        }
        if (System.currentTimeMillis() - healthAt >= HEALTH_EVERY_MS) {
            healthAt = System.currentTimeMillis();
            Integer w = link().fullStatus(3000);
            if (w != null && (w & StickerLink.INSTRUCTION_ERROR) != 0) heal(base, token, "found while idle", w);
        }
        HttpRes r = http("GET", base + "/api/print/next?agent=" + URLEncoder.encode(agent, "UTF-8")
                + "&dev=thermal&pstate=ok", token, null, 12000);
        if (r.code == 401 || r.code == 403) { state = "bad token"; return DOWN_MS; }
        if (r.code == 200 && r.body.length > 0) {
            JSONObject j = new JSONObject(new String(r.body, StandardCharsets.UTF_8));
            if (j.optString("id", "").length() > 0) {
                handle(j, c, base, token);
                return 300;
            }
        }
        state = found != null ? "ready (" + found + ")" : "ready";
        return IDLE_MS;
    }

    /** The printer's Wi-Fi sometimes misses one status check: ask once more before calling it gone. */
    private boolean answers() throws InterruptedException {
        StickerLink.Talk probe = link().ask(3000);
        if (!(probe.ok && probe.st != null)) { Thread.sleep(1500); probe = link().ask(4000); }
        return probe.ok && probe.st != null;
    }

    /** null when this phone should act as the sticker relay, else the reason it does not. */
    private static String notEligible(JSONObject c, SharedPreferences p, String agent, String base, String token) {
        if (c == null) return "no sticker config";
        if (!c.optBoolean("on", false)) return "sticker relay off";
        JSONArray a = c.optJSONArray("agents");
        boolean listed = false;
        if (a != null) for (int i = 0; i < a.length(); i++) if (agent.equals(a.optString(i))) listed = true;
        if (!listed) return "not this phone (" + agent + ")";
        String ip = c.optString("ip", "").trim();
        if (!ip.matches("^(192\\.168|10\\.\\d{1,3}|172\\.(1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}$")) return "bad sticker ip";
        if (ip.equals(p.getString("printerIp", "").trim())) return "sticker ip is the Brother's: refused";
        if (base.isEmpty() || token.isEmpty()) return "print queue not set up";
        return null;
    }

    private JSONObject config(SharedPreferences p) {
        long now = System.currentTimeMillis();
        if (cfg == null) {
            try { String s = p.getString("thermalCfg", ""); if (!s.isEmpty()) cfg = new JSONObject(s); } catch (Exception ignored) {}
        }
        if (now - cfgAt < CFG_EVERY_MS) return cfg;
        String url = CFG_URL;
        if (BuildConfig.DEBUG) url = p.getString("thermalCfgUrl", CFG_URL);
        try {
            HttpRes r = http("GET", url + "?t=" + (now / 60000), null, null, 15000);
            if (r.code == 200) {
                cfg = new JSONObject(new String(r.body, StandardCharsets.UTF_8));
                p.edit().putString("thermalCfg", cfg.toString()).apply();
                cfgAt = now;
            } else {
                cfgAt = now - CFG_EVERY_MS + 60000;
            }
        } catch (Exception e) {
            cfgAt = now - CFG_EVERY_MS + 60000; // keep the last good one, try again in a minute
        }
        return cfg;
    }

    private static Tspl.Cfg tcfg(JSONObject c) {
        Tspl.Cfg t = new Tspl.Cfg();
        t.widthMm = c.optDouble("widthMm", 100);
        t.heightMm = c.optDouble("heightMm", 150);
        t.dpi = c.optInt("dpi", 300);
        t.threshold = c.optInt("threshold", 160);
        t.blackBit = c.optInt("blackBit", 0);
        if (c.has("density")) t.density = c.optInt("density");
        if (c.has("speed")) t.speed = c.optInt("speed");
        return t;
    }

    private void handle(JSONObject j, JSONObject c, String base, String token) throws InterruptedException {
        String id = j.optString("id", "");
        long claimedAt = j.optLong("claimedAt", 0);
        String odid = j.optString("odid", "");
        if (ledgerHas(id)) { ack(base, token, id, claimedAt, true, "already printed (ledger)", false, false); return; }
        if (System.currentTimeMillis() - claimedAt > CLAIM_MAX_AGE_MS) { ack(base, token, id, claimedAt, false, "claim too old", true, true); return; }
        state = "printing #" + odid;
        byte[] pdf;
        try { pdf = getDoc(j, base, token); }
        catch (Exception e) { ack(base, token, id, claimedAt, false, "download failed: " + msg(e), true, false); return; }
        if (!(pdf.length > 4 && pdf[0] == '%' && pdf[1] == 'P' && pdf[2] == 'D' && pdf[3] == 'F')) {
            ack(base, token, id, claimedAt, false, "not a PDF (thermal takes PDF only)", false, false);
            return;
        }
        Tspl.Cfg tc = tcfg(c);
        int[] d = Tspl.dims(tc);
        byte[] job;
        try {
            List<Tspl.Gray> pages = render(pdf, d[0], d[1], tc.dpi);
            if (pages.isEmpty()) throw new IOException("no pages");
            if (pages.size() > 40) throw new IOException(pages.size() + " pages: too many for stickers");
            List<Tspl.Bitmap1> bms = new ArrayList<>();
            for (Tspl.Gray g : pages) bms.add(Tspl.toBitmap(g, d[0], d[1], tc));
            job = Tspl.job(bms, tc, Math.max(1, j.optInt("copies", 1)));
            Log.i(TAG, "render " + id + " odid=" + odid + " pages=" + pages.size() + " bytes=" + job.length);
        } catch (Throwable e) {
            ack(base, token, id, claimedAt, false, "render failed: " + msg(e), false, false);
            return;
        }
        StickerLink.Talk pre = link().ask(5000);
        if (!pre.ok || pre.st == null) {
            ack(base, token, id, claimedAt, false, "printer not answering: " + (pre.why != null ? pre.why : "no status reply"), true, true);
            return;
        }
        if (!pre.st.errors.isEmpty()) {
            report(base, token, pre.st.errors);
            ack(base, token, id, claimedAt, false, "printer: " + join(pre.st.errors), true, true);
            return;
        }
        Integer full = link().fullStatus(3000);
        if (full != null && (full & StickerLink.INSTRUCTION_ERROR) != 0) {
            heal(base, token, "found before #" + odid, full);
            if (!answers()) {
                ack(base, token, id, claimedAt, false, "printer restarting (red light): not sent, tried again", true, true);
                return;
            }
        }
        int waitMs = 20000 + (int) Math.ceil(job.length / 100000.0) * 5000;
        StickerLink.Talk out = null;
        for (int i = 0; i < BUSY_TRIES; i++) {
            out = link().send(job, waitMs, HANDSHAKE_MS);
            if (!out.busy) break;
            state = "waiting: printer busy with another phone";
            Thread.sleep(1500L + 500L * i);
        }
        if (out.busy) {
            // Only a status question reached a connection the printer did not serve: nothing printed.
            ack(base, token, id, claimedAt, false, "printer busy with another phone: not sent, tried again", true, true);
            return;
        }
        if (!out.connected) {
            // Never connected, so not one byte reached the printer: safe to try again.
            ack(base, token, id, claimedAt, false, "send failed: " + out.why, true, false);
            return;
        }
        if (!out.sent) {
            // Connected, then broke during the send: some stickers may have printed.
            // Never requeue (it would print them twice); a person checks and reprints.
            // The half sticker left in the printer would turn the next bytes into a wrong
            // command (red light), so restart it.
            ledgerAdd(id);
            List<String> w = new ArrayList<>();
            w.add("connection broke during a print");
            report(base, token, w);
            heal(base, token, "connection broke during #" + odid, null);
            ack(base, token, id, claimedAt, false, "connection broke while sending: check the stickers, reprint what is missing", false, false);
            return;
        }
        // Every byte went out: never requeue from here.
        ledgerAdd(id);
        if (!out.ok) {
            heal(base, token, "connection broke after #" + odid, null);
            ack(base, token, id, claimedAt, false, "sent, but the printer connection broke: check the stickers, reprint from PrnQ if missing", false, false);
            return;
        }
        Tspl.Status st = out.st;
        for (int i = 0; i < 90 && st != null && st.busy; i++) {
            Thread.sleep(1000);
            StickerLink.Talk q = link().ask(3000);
            st = q.ok ? q.st : null;
        }
        List<String> words = st != null ? st.errors : new ArrayList<String>();
        report(base, token, words);
        Log.i(TAG, "PRINTED " + id + " odid=" + odid + " status=" + (st != null ? st.raw : "no answer"));
        state = "printed #" + odid;
        ack(base, token, id, claimedAt, true, words.isEmpty() ? "printed on thermal" : "sent; printer says " + join(words), false, false);
    }

    private byte[] getDoc(JSONObject j, String base, String token) throws IOException {
        String b64 = j.optString("dataB64", "");
        if (!b64.isEmpty() && !"null".equals(b64)) return Base64.decode(b64, Base64.DEFAULT);
        HttpRes r = http("GET", base + "/api/print/fetch/" + URLEncoder.encode(j.optString("id", ""), "UTF-8"), token, null, 45000);
        if (r.code != 200) throw new IOException("fetch " + r.code);
        return r.body;
    }

    /** Each PDF page as an 8-bit grey picture that fits the label (turned when landscape), like pdftoppm on the Mac. */
    private List<Tspl.Gray> render(byte[] pdf, int wDots, int hDots, int dpi) throws IOException {
        List<Tspl.Gray> out = new ArrayList<>();
        File f = File.createTempFile("sticker", ".pdf", ctx.getCacheDir());
        ParcelFileDescriptor pfd = null;
        PdfRenderer r = null;
        try {
            FileOutputStream fo = new FileOutputStream(f);
            fo.write(pdf);
            fo.close();
            pfd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
            r = new PdfRenderer(pfd);
            int n = r.getPageCount();
            if (n > 40) throw new IOException(n + " pages: too many for stickers");
            for (int i = 0; i < n; i++) {
                PdfRenderer.Page pg = r.openPage(i);
                try {
                    double pw = pg.getWidth(), ph = pg.getHeight();
                    int rd = Tspl.renderDpi(pw, ph, wDots, hDots, dpi);
                    int gw = Math.max(1, (int) Math.ceil(pw * rd / 72.0)), gh = Math.max(1, (int) Math.ceil(ph * rd / 72.0));
                    Bitmap bmp = Bitmap.createBitmap(gw, gh, Bitmap.Config.ARGB_8888);
                    bmp.eraseColor(Color.WHITE);
                    Matrix m = new Matrix();
                    m.setScale(rd / 72f, rd / 72f);
                    pg.render(bmp, null, m, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
                    byte[] g = new byte[gw * gh];
                    int[] row = new int[gw];
                    for (int y = 0; y < gh; y++) {
                        bmp.getPixels(row, 0, gw, 0, y, gw, 1);
                        for (int x = 0; x < gw; x++) {
                            int px = row[x], a = px >>> 24;
                            int rr = (((px >> 16) & 0xff) * a + 255 * (255 - a)) / 255;
                            int gg = (((px >> 8) & 0xff) * a + 255 * (255 - a)) / 255;
                            int bb = ((px & 0xff) * a + 255 * (255 - a)) / 255;
                            g[y * gw + x] = (byte) ((rr * 299 + gg * 587 + bb * 114) / 1000);
                        }
                    }
                    bmp.recycle();
                    Tspl.Gray gray = new Tspl.Gray(gw, gh, g);
                    out.add(Tspl.turn(pw, ph) ? Tspl.rotate90(gray) : gray);
                } finally { pg.close(); }
            }
            return out;
        } finally {
            if (r != null) try { r.close(); } catch (Exception ignored) {}
            if (pfd != null) try { pfd.close(); } catch (Exception ignored) {}
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private StickerLink link() { return new StickerLink(ip, port); }

    /**
     * Clears the printer's latched "Instruction error" (red ERROR light) with the
     * setup tool's own Restart. seen = the full status word that showed it, or
     * null after a broken send (restart anyway: the half sticker in the printer
     * would make the next one a wrong command). Never while it prints, at most
     * once in 10 min per phone, and every restart is reported to the dashboard.
     */
    private void heal(String base, String token, String why, Integer seen) throws InterruptedException {
        StickerLink l = link();
        Integer w = seen;
        if (w == null) w = l.fullStatus(3000);
        for (int i = 0; i < 20 && w != null && (w & StickerLink.PRINTING) != 0; i++) {
            Thread.sleep(1000);
            Integer x = l.fullStatus(3000);
            if (x != null) w = x;
        }
        List<String> r = new ArrayList<>();
        if (w == null) {
            // Status unreadable = this phone is not the one the printer is serving (or it is
            // gone): a restart now could cut another phone's sticker mid-print. Never blind.
            r.add("not restarted (" + why + "): printer status could not be read");
            report(base, token, r);
            return;
        }
        boolean red = (w & StickerLink.INSTRUCTION_ERROR) != 0;
        if ((w & StickerLink.PRINTING) != 0) {
            if (red) { r.add("instruction error (red light): not restarted, still printing"); report(base, token, r); }
            return;
        }
        long now = System.currentTimeMillis();
        if (now - healAt < HEAL_GAP_MS) {
            if (red) { r.add("instruction error (red light): not restarted, already restarted in the last 10 min"); report(base, token, r); }
            return;
        }
        healAt = now;
        state = "restarting the sticker printer";
        boolean sent = l.restart(3000);
        Log.w(TAG, "restart " + (sent ? "sent" : "NOT sent") + " (" + why + (red ? ", red light" : "") + ")");
        if (!sent) { r.add("restart could not be sent (" + why + ")"); report(base, token, r); return; }
        Thread.sleep(RESTART_WAIT_MS);
        boolean back = false;
        for (int i = 0; i < 10 && !back; i++) { back = answers(); if (!back) Thread.sleep(3000); }
        Integer after = back ? l.fullStatus(3000) : null;
        String how = after == null ? "no full status after it"
                : (after & StickerLink.INSTRUCTION_ERROR) != 0 ? "red light STILL on" : "OK";
        Log.w(TAG, "restart done: back=" + back + " " + how);
        if (back && after != null && (after & StickerLink.INSTRUCTION_ERROR) == 0) {
            r.add("restarted by itself (" + why + (red ? ", red light" : "") + "): OK");
            report(base, token, 3, r);
        } else {
            r.add("restarted by itself (" + why + "): " + (back ? how : "printer not back yet"));
            report(base, token, r);
        }
    }

    private void ack(String base, String token, String id, long claimedAt, boolean ok, String message, boolean requeue, boolean noAttempt) throws InterruptedException {
        JSONObject b = new JSONObject();
        try {
            b.put("id", id);
            b.put("ok", ok);
            b.put("message", message.length() > 300 ? message.substring(0, 300) : message);
            b.put("claimedAt", claimedAt);
            if (requeue) { b.put("requeue", true); if (noAttempt) b.put("noAttempt", true); }
        } catch (Exception ignored) {}
        for (int i = 0; i < 4; i++) {
            try {
                HttpRes r = http("POST", base + "/api/print/ack", token, b.toString().getBytes(StandardCharsets.UTF_8), 12000);
                if (r.code == 200) return;
            } catch (Exception ignored) {}
            Thread.sleep(2000L * (i + 1));
        }
    }

    private void report(String base, String token, List<String> reasons) {
        report(base, token, reasons.isEmpty() ? 3 : 5, reasons);
    }

    private void report(String base, String token, int pstate, List<String> reasons) {
        try {
            JSONObject b = new JSONObject();
            b.put("dev", "thermal");
            b.put("state", pstate);
            JSONArray a = new JSONArray();
            for (String x : reasons) a.put(x);
            b.put("reasons", a);
            http("POST", base + "/api/print/agent-report", token, b.toString().getBytes(StandardCharsets.UTF_8), 12000);
        } catch (Exception ignored) {}
    }

    private SharedPreferences ledger() { return ctx.getSharedPreferences(LEDGER, Context.MODE_PRIVATE); }

    private boolean ledgerHas(String id) { return ledger().contains(id); }

    private void ledgerAdd(String id) {
        SharedPreferences l = ledger();
        SharedPreferences.Editor e = l.edit();
        long cut = System.currentTimeMillis() - 48L * 3600 * 1000;
        for (Map.Entry<String, ?> x : l.getAll().entrySet()) {
            Object v = x.getValue();
            if (v instanceof Long && (Long) v < cut) e.remove(x.getKey());
        }
        e.putLong(id, System.currentTimeMillis());
        e.commit();
    }

    static final class HttpRes { int code; byte[] body = new byte[0]; }

    private static HttpRes http(String method, String url, String token, byte[] body, int timeoutMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(timeoutMs);
        c.setRequestMethod(method);
        if (token != null) c.setRequestProperty("x-print-token", token);
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            OutputStream o = c.getOutputStream();
            o.write(body);
            o.close();
        }
        HttpRes r = new HttpRes();
        r.code = c.getResponseCode();
        InputStream in = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
        if (in != null) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            r.body = out.toByteArray();
        }
        c.disconnect();
        return r;
    }

    private static String join(List<String> a) {
        StringBuilder s = new StringBuilder();
        for (String x : a) { if (s.length() > 0) s.append(", "); s.append(x); }
        return s.toString();
    }

    private static String trimSlash(String s) { return s != null && s.endsWith("/") ? s.substring(0, s.length() - 1) : s; }

    private static String msg(Throwable t) { return t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName(); }
}
