package com.printapp;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/**
 * The godam sticker printer serves one connection at a time (14-Dec-2026): a
 * second connection is accepted, never answered and closed. FakePrinter copies
 * that, so these tests prove a phone never writes a sticker into a connection
 * the printer is not serving, and that the frames are the setup tool's own.
 */
public class StickerLinkTest {

    static final class FakePrinter implements Runnable {
        final ServerSocket server;
        volatile Socket served;
        volatile int word = 0x00010000;
        volatile boolean restarted;
        final List<byte[]> servedBytes = Collections.synchronizedList(new ArrayList<byte[]>());
        final List<byte[]> ignoredBytes = Collections.synchronizedList(new ArrayList<byte[]>());

        FakePrinter() throws IOException {
            server = new ServerSocket(0, 10, InetAddress.getLoopbackAddress());
            Thread t = new Thread(this, "fake-printer");
            t.setDaemon(true);
            t.start();
        }

        int port() { return server.getLocalPort(); }

        @Override public void run() {
            while (!server.isClosed()) {
                try {
                    final Socket c = server.accept();
                    synchronized (this) {
                        if (served == null || served.isClosed()) { served = c; startServing(c); }
                        else startIgnoring(c);
                    }
                } catch (IOException e) { return; }
            }
        }

        private void startServing(final Socket c) {
            new Thread(() -> {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                try {
                    InputStream in = c.getInputStream();
                    OutputStream out = c.getOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        all.write(buf, 0, n);
                        byte[] a = all.toByteArray();
                        int esc = count(a, Tspl.STATUS_ASK), asked = countAnswered;
                        for (int i = asked; i < esc; i++) out.write(new byte[]{0x02, '@', '@', '@', '@', 0x03, '\r', '\n'});
                        countAnswered = esc;
                        if (count(a, StickerLink.FULL_STATUS_ASK) > fullAnswered) {
                            fullAnswered++;
                            int w = word;
                            out.write(new byte[]{0x1b, (byte) 0xff, (byte) 0xfe, 0x00, 0x03, 0x04,
                                (byte) w, (byte) (w >> 8), (byte) (w >> 16), (byte) (w >> 24), 0x1b, (byte) 0xfe, (byte) 0xff});
                        }
                        if (count(a, StickerLink.RESTART) > 0) { restarted = true; word = 0x00010000; c.close(); break; }
                        out.flush();
                    }
                } catch (IOException ignored) {
                } finally {
                    servedBytes.add(all.toByteArray());
                    countAnswered = 0;
                    fullAnswered = 0;
                    try { c.close(); } catch (IOException ignored) {}
                }
            }, "fake-served").start();
        }

        volatile int countAnswered = 0, fullAnswered = 0;

        private void startIgnoring(final Socket c) {
            new Thread(() -> {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                try {
                    c.setSoTimeout(1500);
                    InputStream in = c.getInputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) all.write(buf, 0, n);
                } catch (IOException ignored) {
                } finally {
                    ignoredBytes.add(all.toByteArray());
                    try { c.close(); } catch (IOException ignored) {}
                }
            }, "fake-ignored").start();
        }

        void close() throws IOException { server.close(); }
    }

    static int count(byte[] hay, byte[] needle) {
        int c = 0;
        outer:
        for (int i = 0; i + needle.length <= hay.length; i++) {
            for (int j = 0; j < needle.length; j++) if (hay[i + j] != needle[j]) continue outer;
            c++;
        }
        return c;
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) { if (s.length() > 0) s.append(' '); s.append(String.format("%02x", x & 0xff)); }
        return s.toString();
    }

    FakePrinter fake;

    @Before public void up() throws IOException { fake = new FakePrinter(); }

    @After public void down() throws IOException { fake.close(); }

    @Test public void framesAreTheSetupToolsOwn() {
        assertEquals("1b ff fe 00 03 04 1b fe ff", hex(StickerLink.FULL_STATUS_ASK));
        assertEquals("1b ff fe 00 02 00 1b fe ff", hex(StickerLink.RESTART));
        // 05 = Printer initialization, 06 = print setup Set: never these.
        assertTrue(StickerLink.RESTART[4] != 5 && StickerLink.RESTART[4] != 6);
    }

    @Test public void parsesTheRealGodamReplies() {
        byte[] latched = {0x1b, (byte) 0xff, (byte) 0xfe, 0x00, 0x03, 0x04, 0x00, 0x10, 0x01, 0x00, 0x1b, (byte) 0xfe, (byte) 0xff};
        Integer w = StickerLink.parseFull(latched, latched.length);
        assertEquals(Integer.valueOf(0x00011000), w);
        assertTrue((w & StickerLink.INSTRUCTION_ERROR) != 0);
        assertTrue(StickerLink.words(w).contains("instruction error (red light)"));
        byte[] clean = {0x1b, (byte) 0xff, (byte) 0xfe, 0x00, 0x03, 0x04, 0x00, 0x00, 0x01, 0x00, 0x1b, (byte) 0xfe, (byte) 0xff};
        Integer c = StickerLink.parseFull(clean, clean.length);
        assertEquals(Integer.valueOf(0x00010000), c);
        assertEquals(0, c & StickerLink.INSTRUCTION_ERROR);
        assertTrue(StickerLink.words(c).isEmpty());
        assertNull(StickerLink.parseFull(clean, 9));
    }

    @Test public void sendsAfterTheHandshakeOnOneConnection() throws Exception {
        byte[] job = "SIZE 100 mm,150 mm\r\nCLS\r\nPRINT 1,1\r\n".getBytes(StandardCharsets.ISO_8859_1);
        StickerLink.Talk t = new StickerLink("127.0.0.1", fake.port()).send(job, 3000, 1000);
        assertTrue(t.connected);
        assertFalse(t.busy);
        assertTrue(t.sent);
        assertTrue(t.ok);
        assertNotNull(t.st);
        Thread.sleep(200);
        byte[] got = fake.servedBytes.get(0);
        byte[] want = new byte[Tspl.STATUS_ASK.length * 2 + job.length];
        System.arraycopy(Tspl.STATUS_ASK, 0, want, 0, Tspl.STATUS_ASK.length);
        System.arraycopy(job, 0, want, Tspl.STATUS_ASK.length, job.length);
        System.arraycopy(Tspl.STATUS_ASK, 0, want, Tspl.STATUS_ASK.length + job.length, Tspl.STATUS_ASK.length);
        assertArrayEquals(want, got);
    }

    @Test public void neverWritesTheStickerWhileAnotherPhoneHoldsThePrinter() throws Exception {
        Socket other = new Socket("127.0.0.1", fake.port());
        Thread.sleep(100);
        byte[] job = new byte[300000];
        java.util.Arrays.fill(job, (byte) 0xff);
        StickerLink.Talk t = new StickerLink("127.0.0.1", fake.port()).send(job, 3000, 800);
        assertTrue(t.connected);
        assertTrue(t.busy);
        assertFalse(t.sent);
        Thread.sleep(1800);
        assertEquals(1, fake.ignoredBytes.size());
        assertArrayEquals(Tspl.STATUS_ASK, fake.ignoredBytes.get(0));
        other.close();
        Thread.sleep(200);
        StickerLink.Talk again = new StickerLink("127.0.0.1", fake.port()).send(job, 5000, 1000);
        assertFalse(again.busy);
        assertTrue(again.ok);
    }

    @Test public void readsTheRedLightAndRestarts() throws Exception {
        fake.word = 0x00011000;
        StickerLink l = new StickerLink("127.0.0.1", fake.port());
        Integer w = l.fullStatus(2000);
        assertEquals(Integer.valueOf(0x00011000), w);
        Thread.sleep(100);
        assertTrue(l.restart(2000));
        Thread.sleep(300);
        assertTrue(fake.restarted);
        assertEquals(Integer.valueOf(0x00010000), l.fullStatus(2000));
        boolean sawRestart = false;
        synchronized (fake.servedBytes) {
            for (byte[] b : fake.servedBytes) if (count(b, StickerLink.RESTART) == 1 && b.length == StickerLink.RESTART.length) sawRestart = true;
        }
        assertTrue(sawRestart);
    }

    @Test public void fullStatusIsNullWhenNotServed() throws Exception {
        Socket other = new Socket("127.0.0.1", fake.port());
        Thread.sleep(100);
        assertNull(new StickerLink("127.0.0.1", fake.port()).fullStatus(800));
        other.close();
    }
}
