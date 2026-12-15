package com.jakob.bpreader.live;

import java.util.Locale;

/** App locale takes precedence over the device language for each scan. */
final class LiveScanText {
    private final boolean chinese;

    LiveScanText(String appLocale, String deviceLocale) {
        String locale = appLocale == null || appLocale.trim().isEmpty() ? deviceLocale : appLocale;
        chinese = locale != null && locale.trim().toLowerCase(Locale.ROOT).startsWith("zh");
    }

    String text(String message) {
        if (chinese || message == null) return message;
        switch (message) {
            case "请将血压计屏幕完整放入绿色框内": return "Fit the monitor display inside the green frame";
            case "取消扫描": return "Cancel scan";
            case "正在对焦…": return "Focusing…";
            case "光线偏暗，请补充光线": return "Too dark. Add more light";
            case "请对准屏幕并保持稳定": return "Aim at the display and hold steady";
            case "请重新对准血压计屏幕": return "Realign the camera with the monitor display";
            case "正在寻找清晰、稳定的读数…": return "Looking for clear, steady readings…";
            case "已读取：": return "Readings: ";
            case "请保持稳定，正在复核：": return "Hold steady. Checking: ";
            case "未找到后置相机": return "No rear camera found";
            case "相机已断开，请重试": return "Camera disconnected. Please try again";
            case "相机打开失败：": return "Unable to open camera: ";
            case "相机预览配置失败": return "Unable to configure the camera preview";
            case "需要相机权限才能实时扫描": return "Camera permission is required for live scanning";
            default: return message;
        }
    }
}
