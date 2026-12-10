package com.printapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

/** Only the sticker printer's exact name may give an address, and never the Brother's. */
public class StickerFinderTest {
    @Test public void exactNameGivesItsAddress() {
        assertEquals("192.168.1.52", StickerFinder.choose("B17-D3CD", Collections.singletonList("192.168.1.52"), "B17-D3CD", "192.168.1.112"));
        assertEquals("192.168.1.52", StickerFinder.choose("b17-d3cd", Collections.singletonList("192.168.1.52"), "B17-D3CD", "192.168.1.112"));
    }

    @Test public void brotherNeverMatches() {
        assertNull(StickerFinder.choose("Brother HL-B2080DW series", Collections.singletonList("192.168.1.112"), "B17-D3CD", "192.168.1.112"));
        assertNull(StickerFinder.choose("B17-D3CD", Collections.singletonList("192.168.1.112"), "B17-D3CD", "192.168.1.112"));
    }

    @Test public void otherNamesNeverMatch() {
        assertNull(StickerFinder.choose("B17-AAAA", Collections.singletonList("192.168.1.60"), "B17-D3CD", "192.168.1.112"));
        assertNull(StickerFinder.choose("B17-D3CD-2", Collections.singletonList("192.168.1.60"), "B17-D3CD", "192.168.1.112"));
        assertNull(StickerFinder.choose("B17-D3CD", Collections.singletonList("192.168.1.60"), "", "192.168.1.112"));
        assertNull(StickerFinder.choose("B17-D3CD", Collections.singletonList("192.168.1.60"), null, "192.168.1.112"));
    }

    @Test public void onlyPrivateIpv4() {
        assertNull(StickerFinder.choose("B17-D3CD", Collections.singletonList("8.8.8.8"), "B17-D3CD", ""));
        assertNull(StickerFinder.choose("B17-D3CD", Collections.<String>emptyList(), "B17-D3CD", ""));
        assertNull(StickerFinder.choose("B17-D3CD", null, "B17-D3CD", ""));
        assertEquals("10.0.0.7", StickerFinder.choose("B17-D3CD", Arrays.asList("8.8.8.8", "10.0.0.7"), "B17-D3CD", ""));
        assertEquals("192.168.1.52", StickerFinder.choose("B17-D3CD", Arrays.asList("192.168.1.112", "192.168.1.52"), "B17-D3CD", "192.168.1.112"));
    }
}
