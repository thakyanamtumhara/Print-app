package com.printapp;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 4x6 sticker printer (SEZNIK Rudra B17, TSPL, 300 dpi) byte builder: a
 * line-for-line port of the Mac relay's tspl.js (thermal-printer/tspl.js), so a
 * phone sends exactly what the Mac sends. Plain Java (no Android) so the JVM
 * unit test can compare it byte for byte with tspl.js output.
 *
 * Only SIZE, optional DENSITY / SPEED, CLS, BITMAP, PRINT: GAP / SET TEAR /
 * DIRECTION / REFERENCE / OFFSET shift labels by half a sticker on this printer
 * and unknown commands latch its red "Instruction error" light (5-Dec-2026).
 */
public final class Tspl {
    private Tspl() {}

    public static final class Cfg {
        public double widthMm = 100, heightMm = 150;
        public int dpi = 300, threshold = 160, blackBit = 0;
        public Integer density = null, speed = null;
    }

    public static final class Gray {
        public final int w, h;
        public final byte[] data;
        public Gray(int w, int h, byte[] data) { this.w = w; this.h = h; this.data = data; }
    }

    public static final class Bitmap1 {
        public final int bw, h;
        public final byte[] bits;
        Bitmap1(int bw, int h, byte[] bits) { this.bw = bw; this.h = h; this.bits = bits; }
    }

    public static final class Status {
        public String raw = "";
        public char state = '?';
        public boolean busy, warn;
        public final List<String> errors = new ArrayList<>();
    }

    /** Label size in dots; width rounded down to a whole byte (tspl dims()). */
    public static int[] dims(Cfg c) {
        int w = (int) Math.round(c.widthMm / 25.4 * c.dpi);
        int h = (int) Math.round(c.heightMm / 25.4 * c.dpi);
        return new int[]{w - (w % 8), h};
    }

    /** Wider than tall (5% margin) = turned a quarter, like the A4 grid. */
    public static boolean turn(double pw, double ph) { return pw > ph * 1.05; }

    /** Render resolution (dpi) for a page of pw x ph points: tspl.js renderPdf. */
    public static int renderDpi(double pw, double ph, int wDots, int hDots, int dpi) {
        boolean t = turn(pw, ph);
        int fw = t ? hDots : wDots, fh = t ? wDots : hDots;
        double scale = Math.min(fw / pw, fh / ph);
        return Math.max(50, Math.min(dpi * 2, (int) Math.floor(scale * 72)));
    }

    /** Quarter turn: out[x*h + (h-1-y)] = in[y*w + x] (tspl.js rotate90). */
    public static Gray rotate90(Gray g) {
        byte[] out = new byte[g.w * g.h];
        for (int y = 0; y < g.h; y++)
            for (int x = 0; x < g.w; x++)
                out[x * g.h + (g.h - 1 - y)] = g.data[y * g.w + x];
        return new Gray(g.h, g.w, out);
    }

    /** Grey picture -> TSPL BITMAP rows centred on the label (tspl.js toBitmap). */
    public static Bitmap1 toBitmap(Gray g, int wDots, int hDots, Cfg c) {
        int thr = c.threshold > 0 ? c.threshold : 160;
        int blackBit = c.blackBit == 1 ? 1 : 0;
        double scale = Math.min(1.0, Math.min((double) wDots / g.w, (double) hDots / g.h));
        int W = Math.max(1, (int) Math.floor(g.w * scale)), H = Math.max(1, (int) Math.floor(g.h * scale));
        int ox = (int) Math.floor((wDots - W) / 2.0), oy = (int) Math.floor((hDots - H) / 2.0);
        int bw = (int) Math.ceil(wDots / 8.0);
        byte[] bits = new byte[bw * hDots];
        java.util.Arrays.fill(bits, (byte) (blackBit == 1 ? 0x00 : 0xff));
        for (int y = 0; y < H; y++) {
            int sy = Math.min(g.h - 1, (int) Math.floor(y / scale));
            for (int x = 0; x < W; x++) {
                int sx = Math.min(g.w - 1, (int) Math.floor(x / scale));
                if ((g.data[sy * g.w + sx] & 0xff) < thr) {
                    int X = ox + x, Y = oy + y;
                    int i = Y * bw + (X >> 3), b = 0x80 >> (X & 7);
                    if (blackBit == 1) bits[i] |= b; else bits[i] &= ~b;
                }
            }
        }
        return new Bitmap1(bw, hDots, bits);
    }

    private static String fmtMm(double v) {
        return v == Math.floor(v) ? String.valueOf((long) v) : String.valueOf(v);
    }

    /** The whole job (tspl.js tsplJob). */
    public static byte[] job(List<Bitmap1> bms, Cfg c, int copies) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        StringBuilder head = new StringBuilder("SIZE " + fmtMm(c.widthMm) + " mm," + fmtMm(c.heightMm) + " mm");
        if (c.density != null) head.append("\r\nDENSITY ").append(c.density);
        if (c.speed != null) head.append("\r\nSPEED ").append(c.speed);
        head.append("\r\n");
        write(o, head.toString());
        int n = Math.max(1, Math.min(30, copies));
        for (Bitmap1 bm : bms) {
            write(o, "CLS\r\n");
            write(o, "BITMAP 0,0," + bm.bw + "," + bm.h + ",0,");
            o.write(bm.bits, 0, bm.bits.length);
            write(o, "\r\nPRINT 1," + n + "\r\n");
        }
        return o.toByteArray();
    }

    private static void write(ByteArrayOutputStream o, String s) {
        byte[] b = s.getBytes(StandardCharsets.ISO_8859_1);
        o.write(b, 0, b.length);
    }

    /** "<ESC>!S" answer: STX b1 b2 b3 b4 ETX (tspl.js parseStatus); null if none. */
    public static Status parseStatus(byte[] buf, int len) {
        int i = -1;
        for (int k = 0; k < len; k++) if (buf[k] == 0x02) { i = k; break; }
        if (i < 0 || len < i + 6 || buf[i + 5] != 0x03) return null;
        Status s = new Status();
        int b0 = buf[i + 1] & 0xff, b1 = buf[i + 2] & 0xff, b2 = buf[i + 3] & 0xff, b3 = buf[i + 4] & 0xff;
        s.state = (char) b0;
        if (s.state == 'D') s.errors.add("printer error");
        if (s.state == 'E') s.errors.add("paused");
        if (b2 != 0x40) s.errors.add("error flags " + Integer.toString(b2 - 0x40, 16));
        if (b3 != 0x40) s.errors.add("error flags2 " + Integer.toString(b3 - 0x40, 16));
        s.raw = "" + (char) b0 + (char) b1 + (char) b2 + (char) b3;
        s.busy = "WPFBC".indexOf(s.state) >= 0;
        s.warn = b1 != 0x40;
        return s;
    }

    public static final byte[] STATUS_ASK = {0x1b, '!', 'S', '\r', '\n'};
}
