package com.jakob.bpreader.live;

public final class LiveScanTextTest {
    public static void main(String[] args) {
        String[] messages = {
            "请将血压计屏幕完整放入绿色框内", "取消扫描", "正在对焦…", "光线偏暗，请补充光线",
            "请对准屏幕并保持稳定", "请重新对准血压计屏幕", "正在寻找清晰、稳定的读数…",
            "已读取：", "请保持稳定，正在复核：", "未找到后置相机", "相机已断开，请重试",
            "相机打开失败：", "相机预览配置失败", "需要相机权限才能实时扫描"
        };
        String[] english = {"Fit the monitor display inside the green frame", "Cancel scan", "Focusing…",
            "Too dark. Add more light", "Aim at the display and hold steady", "Realign the camera with the monitor display",
            "Looking for clear, steady readings…", "Readings: ", "Hold steady. Checking: ", "No rear camera found",
            "Camera disconnected. Please try again", "Unable to open camera: ", "Unable to configure the camera preview",
            "Camera permission is required for live scanning"};
        String[] arabic = {"ضع شاشة جهاز قياس ضغط الدم بالكامل داخل الإطار الأخضر", "إلغاء المسح", "جارٍ ضبط التركيز…",
            "الإضاءة ضعيفة، يرجى زيادة الإضاءة", "وجّه الكاميرا نحو الشاشة وثبّتها", "أعد توجيه الكاميرا نحو شاشة جهاز قياس ضغط الدم",
            "جارٍ البحث عن قراءات واضحة وثابتة…", "القراءات: ", "حافظ على الثبات، جارٍ التحقق: ", "لم يتم العثور على كاميرا خلفية",
            "انقطع اتصال الكاميرا، يرجى المحاولة مجددًا", "تعذّر فتح الكاميرا: ", "تعذّر إعداد معاينة الكاميرا",
            "يلزم منح إذن الكاميرا للمسح المباشر"};
        String[] spanish = {"Coloque toda la pantalla del tensiómetro dentro del marco verde", "Cancelar escaneo", "Enfocando…",
            "Hay poca luz. Aumente la iluminación", "Apunte a la pantalla y mantenga la cámara estable", "Vuelva a apuntar a la pantalla del tensiómetro",
            "Buscando lecturas claras y estables…", "Lecturas: ", "Mantenga la cámara estable. Verificando: ", "No se encontró una cámara trasera",
            "La cámara se desconectó. Inténtelo de nuevo", "No se pudo abrir la cámara: ", "No se pudo configurar la vista previa de la cámara",
            "Se necesita permiso de cámara para el escaneo en directo"};
        for (String appLocale : new String[] {"en", "en-US", "en_GB", "EN-us"}) {
            LiveScanText text = new LiveScanText(appLocale, "zh-CN");
            for (String message : messages) {
                String translated = text.text(message);
                if (translated.isEmpty() || translated.matches(".*[\\u4e00-\\u9fff].*")) {
                    throw new AssertionError(appLocale + ": untranslated notice: " + message);
                }
            }
        }
        for (String locale : new String[] {"ar", "ar-SA", "ar_EG", "AR-AE", "ar-CN-u-nu-arab", "es", "es-ES", "es-MX", "es_MX", "ES-US"}) {
            String[] expected = locale.toLowerCase(java.util.Locale.ROOT).startsWith("ar") ? arabic : spanish;
            LiveScanText app = new LiveScanText(locale, "en-US");
            LiveScanText fallback = new LiveScanText(null, locale);
            for (int i = 0; i < messages.length; i++) {
                if (!expected[i].equals(app.text(messages[i])) || !expected[i].equals(fallback.text(messages[i])))
                    throw new AssertionError(locale + ": " + messages[i]);
            }
            if (app.text(null) != null || !"E_CAMERA_42".equals(app.text("E_CAMERA_42"))) throw new AssertionError("Unknown error changed");
            if ("Camera unavailable".equals(app.text("Camera unavailable"))) throw new AssertionError("Fallback not translated");
        }
        for (String locale : new String[] {"en", "en-US", "fr", "arbitrary", "est", ""}) {
            LiveScanText text = new LiveScanText(locale, "en-US");
            for (int i = 0; i < messages.length; i++) {
                if (!english[i].equals(text.text(messages[i]))) throw new AssertionError("English fallback changed: " + locale);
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
        System.out.println("Live scan language: 14 notices + camera fallback; ar/es regional tags, App locale precedence, device fallback and unchanged zh/en passed.");
    }
}
