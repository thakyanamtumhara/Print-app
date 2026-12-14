package com.printapp;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.List;
import java.util.Timer;
import java.util.TimerTask;

/**
 * Raw TCP talk with the 4x6 sticker printer (no Android classes, so the JVM
 * tests can run it against a fake printer).
 *
 * The printer serves ONE connection at a time: a second one is accepted, never
 * answered and closed a few seconds later (measured 14-Dec-2026 on the godam
 * printer). Two phones sending at once therefore broke the second sticker
 * halfway, and the half sticker left in the printer read the next bytes as a
 * wrong command: red ERROR light, "Instruction error" (10-Dec 16:26, 14-Dec
 * 12:59 and 13:08). So a sticker is written only after the printer answered a
 * status question on that same connection.
 *
 * FULL_STATUS_ASK / RESTART are the frames of Seznik's own setup tool
 * ("Barcode Print Setting Tool" 1.0.9, GetPrinterStatusInfo code 3/4 and the
 * Restart button, SetPrinterStatusButton code 2), which it also sends over
 * Wi-Fi. "<ESC>!S" cannot see the instruction error; the full status can (bit
 * 12). Codes 05 (Printer initialization) and 06 (print setup Set) in the same
 * frame must never be sent.
 */
final class StickerLink {
    static final byte[] FULL_STATUS_ASK = {0x1b, (byte) 0xff, (byte) 0xfe, 0x00, 0x03, 0x04, 0x1b, (byte) 0xfe, (byte) 0xff};
    static final byte[] RESTART = {0x1b, (byte) 0xff, (byte) 0xfe, 0x00, 0x02, 0x00, 0x1b, (byte) 0xfe, (byte) 0xff};
    static final int PRINTING = 1, INSTRUCTION_ERROR = 1 << 12;
    private static final String[] NAMES = {
        "printing", "paper out", "paper nearly out", "paper stuck", "ribbon nearly out", "no ribbon",
        "head too hot", "lid open", "gap sensor error", "cutter error", "updating", "update failed",
        "instruction error (red light)", "paused", "deleted"
    };

    private static final Timer DOG = new Timer("sticker-dog", true);

    final String ip;
    final int port;

    StickerLink(String ip, int port) { this.ip = ip; this.port = port; }

    static final class Talk { boolean ok, connected, sent, busy; Tspl.Status st; String why; }

    /** Status question only ("<ESC>!S"). ok + st = the printer answered on this connection. */
    Talk ask(int waitMs) { return run(null, waitMs, 0); }

    /**
     * One sticker job on ONE connection: ask the status first and write the job
     * only when the printer answered on this connection. busy = it did not
     * answer (another phone holds it): not one job byte went out, safe to try again.
     */
    Talk send(byte[] job, int waitMs, int handshakeMs) { return run(job, waitMs, handshakeMs); }

    private Talk run(byte[] job, int waitMs, int handshakeMs) {
        final Talk t = new Talk();
        final Socket s = new Socket();
        TimerTask dog = new TimerTask() { @Override public void run() { try { s.close(); } catch (IOException ignored) {} } };
        DOG.schedule(dog, waitMs + Math.max(0, handshakeMs) + 500L);
        boolean handshaking = job != null;
        try {
            s.connect(new InetSocketAddress(ip, port), Math.min(waitMs, 5000));
            t.connected = true;
            OutputStream o = s.getOutputStream();
            InputStream in = s.getInputStream();
            if (job != null) {
                s.setSoTimeout(handshakeMs);
                o.write(Tspl.STATUS_ASK);
                o.flush();
                Tspl.Status hello = readStatus(in);
                if (hello == null) { t.busy = true; t.why = "printer busy with another phone"; return t; }
                handshaking = false;
                s.setSoTimeout(waitMs);
                o.write(job);
                o.flush();
                t.sent = true;
            } else {
                t.sent = true;
                s.setSoTimeout(waitMs);
            }
            o.write(Tspl.STATUS_ASK);
            o.flush();
            t.st = readStatus(in);
            t.ok = true;
            return t;
        } catch (SocketTimeoutException e) {
            if (handshaking && t.connected) { t.busy = true; t.why = "printer busy with another phone"; return t; }
            if (t.connected && t.sent) { t.ok = true; return t; }
            t.why = "timeout";
            return t;
        } catch (IOException e) {
            if (handshaking && t.connected) { t.busy = true; t.why = "printer busy with another phone"; return t; }
            t.ok = false;
            t.why = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            return t;
        } finally {
            dog.cancel();
            try { s.close(); } catch (IOException ignored) {}
        }
    }

    /** Reads until one "<ESC>!S" answer is complete; null on end of stream. Timeouts are thrown. */
    private static Tspl.Status readStatus(InputStream in) throws IOException {
        byte[] buf = new byte[256];
        int len = 0;
        while (len < buf.length) {
            int n = in.read(buf, len, buf.length - len);
            if (n < 0) return null;
            len += n;
            Tspl.Status st = Tspl.parseStatus(buf, len);
            if (st != null) return st;
        }
        return Tspl.parseStatus(buf, len);
    }

    /** The full status word (bit 12 = instruction error), or null when the printer did not answer this connection. */
    Integer fullStatus(int waitMs) {
        final Socket s = new Socket();
        TimerTask dog = new TimerTask() { @Override public void run() { try { s.close(); } catch (IOException ignored) {} } };
        DOG.schedule(dog, waitMs + 500L);
        try {
            s.connect(new InetSocketAddress(ip, port), Math.min(waitMs, 5000));
            s.setSoTimeout(waitMs);
            OutputStream o = s.getOutputStream();
            o.write(FULL_STATUS_ASK);
            o.flush();
            InputStream in = s.getInputStream();
            byte[] buf = new byte[64];
            int len = 0;
            while (len < buf.length) {
                int n = in.read(buf, len, buf.length - len);
                if (n < 0) break;
                len += n;
                Integer w = parseFull(buf, len);
                if (w != null) return w;
            }
            return parseFull(buf, len);
        } catch (IOException e) {
            return null;
        } finally {
            dog.cancel();
            try { s.close(); } catch (IOException ignored) {}
        }
    }

    /** Sends the setup tool's Restart. true = the frame was written. */
    boolean restart(int waitMs) {
        final Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(ip, port), Math.min(waitMs, 5000));
            s.setSoTimeout(waitMs);
            OutputStream o = s.getOutputStream();
            o.write(RESTART);
            o.flush();
            return true;
        } catch (IOException e) {
            return false;
        } finally {
            try { s.close(); } catch (IOException ignored) {}
        }
    }

    /** Answer to FULL_STATUS_ASK: 1B FF FE 00 03 04 w0 w1 w2 w3 ... (word little-endian); null if incomplete. */
    static Integer parseFull(byte[] b, int len) {
        for (int i = 0; i + 10 <= len; i++) {
            if ((b[i] & 0xff) == 0x1b && (b[i + 1] & 0xff) == 0xff && (b[i + 2] & 0xff) == 0xfe
                    && b[i + 3] == 0x00 && b[i + 4] == 0x03 && b[i + 5] == 0x04) {
                return (b[i + 6] & 0xff) | (b[i + 7] & 0xff) << 8 | (b[i + 8] & 0xff) << 16 | (b[i + 9] & 0xff) << 24;
            }
        }
        return null;
    }

    static List<String> words(int w) {
        List<String> out = new ArrayList<>();
        for (int i = 1; i < NAMES.length; i++) if ((w >> i & 1) != 0) out.add(NAMES[i]);
        return out;
    }
}
