package com.jakob.bpreader.live;

import java.nio.ByteBuffer;

public final class LiveScanConsensusTest {
    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) {
        LiveScanConsensus readings = new LiveScanConsensus();
        check(readings.record("120/80/72", true, 10000, 10000) == 1, "First clear frame needs confirmation");
        readings.expire(10180); // One failed recognition during a brief hand movement.
        check(readings.record("120/80/72", true, 10360, 10360) == 2, "Short misses must not discard clear matches");
        readings.reset();
        check(readings.record("120/80/72", false, 11000, 11000) == 0, "Blurred frames cannot seed a match");
        check(readings.record("120/80/72", true, 11180, 11180) == 1, "Only one clear observation so far");
        check(readings.record("120/80/72", false, 11360, 11360) == 1, "Blurred frames cannot increment matches");
        check(readings.record("120/80/72", true, 11540, 11540) == 2, "Two clear observations confirm");
        check(readings.record("130/80/72", true, 11720, 11720) == 1, "Different values restart confirmation");
        check(readings.record("130/80/72", false, 12800, 12800) == 1, "A blurry frame cannot refresh the clear-frame time");
        check(readings.record("130/80/72", true, 12921, 12921) == 1, "Expired clear frames cannot confirm a new reading");
        readings.reset();
        check(readings.record("120/80/72", true, 14000, 14000) == 1, "Reset removes previous session state");
        check(readings.record("120/80/72", true, 15200, 15200) == 2, "1200 ms boundary is accepted");
        check(readings.record("120/80/72", true, 15199, 15199) == 1, "Backwards timestamps restart confirmation");
        check(readings.record("130/80/72", false, 15300, 15300) == 0, "A conflicting blurry reading also invalidates the old candidate");
        check(readings.record("120/80/72", true, 15400, 15400) == 1, "Conflicting readings cannot be bridged");

        readings.reset();
        check(readings.record("109/74/57", true, 20000, 23000) == 1, "A slow clear frame still needs confirmation");
        check(readings.record("109/74/57", true, 23180, 26180) == 2,
                "Two matching clear frames must confirm even when each OCR call takes three seconds");
        readings.reset();
        check(readings.record("109/74/57", true, 30000, 33000) == 1, "Reset also clears slow recognition state");
        check(readings.record("109/74/57", true, 34201, 37201) == 1,
                "A real gap before the next frame still expires the old candidate");
        readings.reset();
        check(readings.record("109/74/57", true, 40000, 43000) == 1, "First slow clear candidate");
        check(readings.record("109/74/57", false, 43180, 46180) == 1,
                "Slow blurred recognition cannot count as confirmation");
        check(readings.record("109/74/57", true, 46360, 49360) == 1,
                "A slow blurred frame must not keep an old candidate alive");
        check(readings.record("109/74/57", true, 49540, 52540) == 2, "Fresh clear agreement still confirms");
        readings.reset();
        readings.record("109/74/57", true, 60000, 63000);
        check(readings.record("119/74/57", true, 63180, 66180) == 1,
                "Conflicting slow readings still restart confirmation");
        readings.expire(67500);
        check(readings.record("119/74/57", true, 67680, 70680) == 1,
                "Failed recognition beyond the gap still expires a clear candidate");

        // Use the actual bundled FrameQuality class, not a replacement of its movement or light checks.
        FrameQuality quality = new FrameQuality();
        ByteBuffer frame = ByteBuffer.allocate(320 * 240);
        for (int i = 0; i < frame.capacity(); i++) frame.put(i, (byte) 120);
        FrameQuality.Check first = quality.inspect(frame, 320, 240, 0, 20000, 1);
        check(!first.ready, "Original quality gate requires a settling period");
        check(LiveScanConsensus.canAnalyze(first.ready, first.message), "A bright settling frame may try OCR");
        for (int i = 0; i < frame.capacity(); i++) frame.put(i, (byte) 140);
        FrameQuality.Check moving = quality.inspect(frame, 320, 240, 0, 20180, 1);
        check(!moving.ready, "Frame change triggers the original movement gate");
        check(LiveScanConsensus.canAnalyze(moving.ready, moving.message), "Movement alone must not starve recognition");
        for (int i = 0; i < frame.capacity(); i++) frame.put(i, (byte) 10);
        FrameQuality.Check dark = quality.inspect(frame, 320, 240, 0, 20360, 1);
        check(!LiveScanConsensus.canAnalyze(dark.ready, dark.message), "Dark-frame rejection remains intact");
        check(!LiveScanConsensus.canAnalyze(false, null), "Unexpected rejection remains a rejection");
        check(LiveScanConsensus.canAnalyze(true, ""), "Stable-frame recognition remains available");
        System.out.println("Live recognition: slow OCR, brief movement, clear-only matches, conflicts, expiry, reset and original quality gate checks passed.");
    }
}
