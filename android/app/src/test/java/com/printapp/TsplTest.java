package com.printapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** The phone's sticker bytes must equal the Mac relay's (tspl.js) bit for bit. */
public class TsplTest {
    private static JSONObject golden() throws Exception {
        try (InputStream in = TsplTest.class.getClassLoader().getResourceAsStream("tspl_golden.json")) {
            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
            return new JSONObject(new String(o.toByteArray(), StandardCharsets.UTF_8));
        }
    }

    private static Tspl.Gray grey(int w, int h, int seed0) {
        int seed = seed0;
        byte[] d = new byte[w * h];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            boolean dark = (x > 20 && x < w - 20 && (y % 37) < 9) || ((x * 7 + y * 3) % 101 < 30);
            d[y * w + x] = (byte) (dark ? seed % 200 : 150 + (seed % 106));
        }
        return new Tspl.Gray(w, h, d);
    }

    private static Tspl.Cfg cfg(JSONObject o) throws Exception {
        Tspl.Cfg c = new Tspl.Cfg();
        if (o.has("threshold")) c.threshold = o.getInt("threshold");
        if (o.has("blackBit")) c.blackBit = o.getInt("blackBit");
        if (o.has("density")) c.density = o.getInt("density");
        if (o.has("speed")) c.speed = o.getInt("speed");
        if (o.has("widthMm")) c.widthMm = o.getDouble("widthMm");
        if (o.has("heightMm")) c.heightMm = o.getDouble("heightMm");
        return c;
    }

    private static String sha(byte[] b) throws Exception {
        byte[] h = MessageDigest.getInstance("SHA-256").digest(b);
        StringBuilder s = new StringBuilder();
        for (byte x : h) s.append(String.format("%02x", x));
        return s.toString();
    }

    @Test public void jobsMatchMacRelayByteForByte() throws Exception {
        JSONObject g = golden();
        JSONArray cfgs = g.getJSONArray("cfgs"), cases = g.getJSONArray("cases");
        assertEquals(12, cases.length());
        for (int i = 0; i < cases.length(); i++) {
            JSONObject k = cases.getJSONObject(i);
            Tspl.Cfg c = cfg(cfgs.getJSONObject(k.getInt("ci")));
            int[] d = Tspl.dims(c);
            assertEquals("dims w " + i, k.getInt("dw"), d[0]);
            assertEquals("dims h " + i, k.getInt("dh"), d[1]);
            Tspl.Gray gr = grey(k.getInt("w"), k.getInt("h"), k.getInt("seed"));
            List<Tspl.Bitmap1> bms = new ArrayList<>();
            bms.add(Tspl.toBitmap(gr, d[0], d[1], c));
            bms.add(Tspl.toBitmap(Tspl.rotate90(gr), d[0], d[1], c));
            byte[] job = Tspl.job(bms, c, k.getInt("copies"));
            assertEquals("len " + i, k.getInt("len"), job.length);
            assertEquals("head " + i, k.getString("head"), new String(job, 0, 80, StandardCharsets.ISO_8859_1));
            assertEquals("sha " + i, k.getString("sha"), sha(job));
        }
    }

    @Test public void renderDpiAndTurnMatch() throws Exception {
        JSONArray pages = golden().getJSONArray("pages");
        int[] d = Tspl.dims(new Tspl.Cfg());
        for (int i = 0; i < pages.length(); i++) {
            JSONObject p = pages.getJSONObject(i);
            assertEquals("turn " + i, p.getBoolean("turn"), Tspl.turn(p.getDouble("pw"), p.getDouble("ph")));
            assertEquals("dpi " + i, p.getInt("r"), Tspl.renderDpi(p.getDouble("pw"), p.getDouble("ph"), d[0], d[1], 300));
        }
    }

    @Test public void statusMatches() throws Exception {
        JSONArray st = golden().getJSONArray("st");
        for (int i = 0; i < st.length(); i++) {
            JSONObject e = st.getJSONObject(i);
            byte[] b = Base64.getDecoder().decode(e.getString("s"));
            Tspl.Status s = Tspl.parseStatus(b, b.length);
            if (e.isNull("p")) { assertNull("status " + i, s); continue; }
            JSONObject p = e.getJSONObject("p");
            assertTrue("status " + i, s != null);
            assertEquals("raw " + i, p.getString("raw"), s.raw);
            assertEquals("busy " + i, p.getBoolean("busy"), s.busy);
            assertEquals("warn " + i, p.getBoolean("warn"), s.warn);
            JSONArray er = p.getJSONArray("errors");
            assertEquals("errors " + i, er.length(), s.errors.size());
            for (int j = 0; j < er.length(); j++) assertEquals("error " + i + "." + j, er.getString(j), s.errors.get(j));
        }
    }
}
