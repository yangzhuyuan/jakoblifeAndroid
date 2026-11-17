package com.jakob.bpreader.live;

/** Scaling and display rotation after TextureView's automatic sensor rotation. */
public final class PreviewTransform {
    private PreviewTransform() {}

    public static float[] calculate(int viewWidth, int viewHeight, int bufferWidth, int bufferHeight,
                                    int sensorDegrees, int displayDegrees) {
        if (viewWidth <= 0 || viewHeight <= 0 || bufferWidth <= 0 || bufferHeight <= 0) {
            throw new IllegalArgumentException("Preview dimensions must be positive");
        }
        boolean sensorSwapped = sensorDegrees % 180 != 0;
        float naturalWidth = sensorSwapped ? bufferHeight : bufferWidth;
        float naturalHeight = sensorSwapped ? bufferWidth : bufferHeight;
        boolean displaySwapped = displayDegrees % 180 != 0;
        float displayedWidth = displaySwapped ? naturalHeight : naturalWidth;
        float displayedHeight = displaySwapped ? naturalWidth : naturalHeight;
        float scale = Math.max(viewWidth / displayedWidth, viewHeight / displayedHeight);
        return new float[] { naturalWidth * scale / viewWidth,
                             naturalHeight * scale / viewHeight, -displayDegrees };
    }
}
