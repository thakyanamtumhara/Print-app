package com.printapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;

import org.junit.Test;

public class PrinterFinderTest {
    @Test public void picksBrother() {
        assertEquals("192.168.1.109", PrinterFinder.choose("Brother DCP-L2605DW", Collections.singletonList("192.168.1.109")));
        assertEquals("192.168.1.112", PrinterFinder.choose("Brother HL-B2080DW series", Collections.singletonList("192.168.1.112")));
    }
    @Test public void notOtherPrinters() {
        assertNull(PrinterFinder.choose("B17-D3CD", Collections.singletonList("192.168.1.52")));
        assertNull(PrinterFinder.choose("HP LaserJet", Collections.singletonList("192.168.1.60")));
        assertNull(PrinterFinder.choose(null, Collections.singletonList("192.168.1.60")));
    }
    @Test public void privateIpv4Only() {
        assertNull(PrinterFinder.choose("Brother DCP-L2605DW", Collections.singletonList("8.8.8.8")));
        assertEquals("192.168.1.109", PrinterFinder.choose("Brother DCP-L2605DW", Arrays.asList("8.8.8.8", "192.168.1.109")));
        assertTrue(PrinterFinder.isBrother(" brother x"));
        assertFalse(PrinterFinder.isBrother(""));
    }
    @Test public void backPageTurn() {
        assertTrue(RasterPrintEngine.turnBack(true, "rotated"));
        assertTrue(RasterPrintEngine.turnBack(true, null));
        assertFalse(RasterPrintEngine.turnBack(true, "normal"));
        assertFalse(RasterPrintEngine.turnBack(false, "rotated"));
    }
}
