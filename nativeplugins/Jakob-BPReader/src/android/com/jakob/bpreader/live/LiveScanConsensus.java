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

    int record(String candidate, boolean clear, long frameAt, long analyzedAt) {
        // OCR is serial and can take longer than MAX_GAP_MS on slower phones.
        // Expire on the gap before this frame, not on time spent recognizing it.
        expire(frameAt);
        if (!candidate.equals(key)) reset();
        if (!clear) return matches;
        key = candidate;
        matches++;
        lastClearAt = analyzedAt;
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
