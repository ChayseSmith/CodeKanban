package com.battlemanson.codekanban;

final class DragAutoScroll {
    private DragAutoScroll() {}

    /** Signed fraction of maximum speed at the pointer's position in the visible viewport. */
    static float speedFraction(float y, int top, int bottom) {
        double zone = (bottom - top) * 0.15;
        if (zone <= 0) return 0f;
        double up = (top + zone - y) / zone;
        double down = (y - (bottom - zone)) / zone;
        if (up > 0) return (float)-Math.min(up, 1);
        if (down > 0) return (float)Math.min(down, 1);
        return 0f;
    }
}
