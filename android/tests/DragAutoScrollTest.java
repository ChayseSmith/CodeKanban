package com.battlemanson.codekanban;

public final class DragAutoScrollTest {
    public static void main(String[] args) {
        int top = 200, bottom = 1000;
        check(DragAutoScroll.speedFraction(320,top,bottom) == 0f, "Top edge of neutral zone");
        check(DragAutoScroll.speedFraction(600,top,bottom) == 0f, "Middle stays still");
        check(DragAutoScroll.speedFraction(880,top,bottom) == 0f, "Bottom edge of neutral zone");
        check(DragAutoScroll.speedFraction(260,top,bottom) == -.5f, "Scroll up at half speed");
        check(DragAutoScroll.speedFraction(940,top,bottom) == .5f, "Scroll down at half speed");
        check(DragAutoScroll.speedFraction(200,top,bottom) == -1f, "Fastest at the top");
        check(DragAutoScroll.speedFraction(1000,top,bottom) == 1f, "Fastest at the bottom");
        check(DragAutoScroll.speedFraction(1120,top,bottom) == 1f, "Speed stays bounded outside the viewport");
        check(DragAutoScroll.speedFraction(200,top,top) == 0f, "Hidden viewport cannot scroll");
    }

    private static void check(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }
}
