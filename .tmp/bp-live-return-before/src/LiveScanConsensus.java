package com.jakob.bpreader.live;

/** Keeps clear readings across brief shaky frames, without counting blurred readings as matches. */
final class LiveScanConsensus {
    private static final long MAX_GAP_MS = 1200;
    private String key;
    private int matches;
    private long lastClearAt;

    static boolean canAnalyze(boolean frameReady, String notice) {
        // FrameQuality measures inter-frame movement, not whether this frame's digits are sharp.
        // Keep its dark-frame rejection; readingClear still checks all three digit rows after OCR.
        return frameReady || "请对准屏幕并保持稳定".equals(notice);
    }

    int record(String candidate, boolean clear, long now) {
        expire(now);
        if (!candidate.equals(key)) reset();
        if (!clear) return matches;
        key = candidate;
        matches++;
        lastClearAt = now;
        return matches;
    }

    void expire(long now) {
        if (now < lastClearAt || now - lastClearAt > MAX_GAP_MS) reset();
    }

    void reset() {
        key = null;
        matches = 0;
        lastClearAt = 0;
    }
}
