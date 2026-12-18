package com.printapp;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.util.Log;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Finds the godam Brother by what it announces on the Wi-Fi (mDNS "_ipp._tcp",
 * e.g. "Brother DCP-L2605DW"), so a new printer or a new DHCP address never
 * leaves the phones asking a dead IP (18-Dec-2026: the replacement Brother came
 * up on .109 while every phone kept asking .112).
 */
final class PrinterFinder {
    private static final String TAG = "PrinterFinder";
    static final String TYPE = "_ipp._tcp";
    private static final String PRIVATE_IP =
            "^(192\\.168|10\\.\\d{1,3}|172\\.(1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}$";

    private PrinterFinder() {}

    static boolean isBrother(String name) {
        return name != null && name.trim().toLowerCase(Locale.ROOT).startsWith("brother");
    }

    /** First private IPv4 of a Brother service, else null. */
    static String choose(String foundName, List<String> addrs) {
        if (!isBrother(foundName) || addrs == null) return null;
        for (String a : addrs) {
            if (a == null) continue;
            String ip = a.trim();
            if (ip.matches(PRIVATE_IP)) return ip;
        }
        return null;
    }

    /** Blocks up to waitMs; null when no Brother is announced on this Wi-Fi. */
    static String find(Context ctx, long waitMs) throws InterruptedException {
        final NsdManager nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
        if (nsd == null) return null;
        final CountDownLatch done = new CountDownLatch(1);
        final AtomicReference<String> hit = new AtomicReference<>();
        final AtomicReference<Boolean> resolving = new AtomicReference<>(false);
        final NsdManager.DiscoveryListener dl = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String t, int code) { Log.w(TAG, "start failed " + code); done.countDown(); }
            @Override public void onStopDiscoveryFailed(String t, int code) {}
            @Override public void onDiscoveryStarted(String t) {}
            @Override public void onDiscoveryStopped(String t) {}
            @Override public void onServiceLost(NsdServiceInfo s) {}
            @Override public void onServiceFound(NsdServiceInfo s) {
                if (!isBrother(s.getServiceName())) return;
                synchronized (resolving) {
                    if (resolving.get()) return;
                    resolving.set(true);
                }
                try {
                    nsd.resolveService(s, new NsdManager.ResolveListener() {
                        @Override public void onResolveFailed(NsdServiceInfo r, int code) {
                            Log.w(TAG, "resolve failed " + code);
                            synchronized (resolving) { resolving.set(false); }
                        }
                        @Override public void onServiceResolved(NsdServiceInfo r) {
                            String ip = choose(r.getServiceName(), addrs(r));
                            if (ip != null) { hit.set(ip); done.countDown(); }
                            else synchronized (resolving) { resolving.set(false); }
                        }
                    });
                } catch (Throwable e) {
                    Log.w(TAG, "resolve threw", e);
                    synchronized (resolving) { resolving.set(false); }
                }
            }
        };
        try {
            nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, dl);
        } catch (Throwable e) {
            Log.w(TAG, "discover threw", e);
            return null;
        }
        try {
            done.await(waitMs, TimeUnit.MILLISECONDS);
        } finally {
            try { nsd.stopServiceDiscovery(dl); } catch (Throwable ignored) {}
        }
        return hit.get();
    }

    @SuppressWarnings("deprecation")
    private static List<String> addrs(NsdServiceInfo r) {
        List<String> out = new ArrayList<>();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                for (InetAddress a : r.getHostAddresses()) if (a instanceof Inet4Address) out.add(a.getHostAddress());
            }
        } catch (Throwable ignored) {}
        try {
            InetAddress h = r.getHost();
            if (h instanceof Inet4Address) out.add(h.getHostAddress());
        } catch (Throwable ignored) {}
        return out;
    }
}
