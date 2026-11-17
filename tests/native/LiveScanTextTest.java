package com.jakob.bpreader.live;

public final class LiveScanTextTest {
    public static void main(String[] args) {
        String[] messages = {
            "请将血压计屏幕完整放入绿色框内", "取消扫描", "正在对焦…", "光线偏暗，请补充光线",
            "请对准屏幕并保持稳定", "请重新对准血压计屏幕", "正在寻找清晰、稳定的读数…",
            "已读取：", "请保持稳定，正在复核：", "未找到后置相机", "相机已断开，请重试",
            "相机打开失败：", "相机预览配置失败", "需要相机权限才能实时扫描"
        };
        for (String appLocale : new String[] {"en", "en-US", "en_GB", "EN-us"}) {
            LiveScanText text = new LiveScanText(appLocale, "zh-CN");
            for (String message : messages) {
                String translated = text.text(message);
                if (translated.isEmpty() || translated.matches(".*[\\u4e00-\\u9fff].*")) {
                    throw new AssertionError(appLocale + ": untranslated notice: " + message);
                }
            }
        }
        for (String appLocale : new String[] {"zh", "zh-CN", "zh-Hans", "zh-Hant"}) {
            LiveScanText text = new LiveScanText(appLocale, "en-US");
            for (String message : messages) {
                if (!message.equals(text.text(message))) throw new AssertionError("App language was ignored");
            }
        }
        if (!"Focusing…".equals(new LiveScanText(null, "en-US").text("正在对焦…"))) {
            throw new AssertionError("Missing app locale must fall back to device language");
        }
        if (!"正在对焦…".equals(new LiveScanText("", "zh-CN").text("正在对焦…"))) {
            throw new AssertionError("Empty app locale must fall back to device language");
        }
        System.out.println("Live scan language: 14 messages, App locale precedence and device fallback passed.");
    }
}
