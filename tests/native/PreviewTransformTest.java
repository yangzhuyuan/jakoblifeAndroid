package com.jakob.bpreader.live;

public final class PreviewTransformTest {
    private static void near(float actual, float expected) {
        if (Math.abs(actual - expected) > 0.002f) {
            throw new AssertionError(actual + " != " + expected);
        }
    }

    public static void main(String[] args) {
        int count = 0;
        for (int sensor : new int[] {0, 90, 180, 270}) {
            for (int display : new int[] {0, 90, 180, 270}) {
                for (int[] view : new int[][] {{1080, 1920}, {1080, 1680}, {1920, 1080}, {800, 1200}}) {
                    float[] t = PreviewTransform.calculate(view[0], view[1], 1280, 720, sensor, display);
                    // Sensor orientation must never be applied a second time.
                    near(t[2], -display);
                    float naturalWidth = sensor % 180 == 0 ? 1280 : 720;
                    float naturalHeight = sensor % 180 == 0 ? 720 : 1280;
                    float width = view[0] * t[0], height = view[1] * t[1];
                    near(width / naturalWidth, height / naturalHeight); // No aspect-ratio distortion.
                    float displayedWidth = display % 180 == 0 ? width : height;
                    float displayedHeight = display % 180 == 0 ? height : width;
                    if (displayedWidth + 0.002f < view[0] || displayedHeight + 0.002f < view[1]) {
                        throw new AssertionError("Preview does not fill the viewport");
                    }
                    if (Math.abs(displayedWidth - view[0]) > 0.002f && Math.abs(displayedHeight - view[1]) > 0.002f) {
                        throw new AssertionError("Preview is unnecessarily cropped on both axes");
                    }
                    count++;
                }
            }
        }
        float[] portrait = PreviewTransform.calculate(1080, 1920, 1280, 720, 90, 0);
        near(portrait[0], 1); near(portrait[1], 1); near(portrait[2], 0);
        System.out.println("Preview transform: " + count + " orientation/aspect-ratio combinations passed.");
    }
}
