package com.jakob.bpreader.live;

import java.util.Locale;

/** App locale takes precedence over the device language for each scan. */
final class LiveScanText {
    private final boolean chinese;
    private final String language;

    LiveScanText(String appLocale, String deviceLocale) {
        String locale = appLocale == null || appLocale.trim().isEmpty() ? deviceLocale : appLocale;
        chinese = locale != null && locale.trim().toLowerCase(Locale.ROOT).startsWith("zh");
        language = locale == null ? "" : locale.trim().replace('_', '-').toLowerCase(Locale.ROOT).split("-", 2)[0];
    }

    String text(String message) {
        if (chinese || message == null) return message;
        if ("ar".equals(language)) {
            switch (message) {
                case "请将血压计屏幕完整放入绿色框内": return "ضع شاشة جهاز قياس ضغط الدم بالكامل داخل الإطار الأخضر";
                case "取消扫描": return "إلغاء المسح";
                case "正在对焦…": return "جارٍ ضبط التركيز…";
                case "光线偏暗，请补充光线": return "الإضاءة ضعيفة، يرجى زيادة الإضاءة";
                case "请对准屏幕并保持稳定": return "وجّه الكاميرا نحو الشاشة وثبّتها";
                case "请重新对准血压计屏幕": return "أعد توجيه الكاميرا نحو شاشة جهاز قياس ضغط الدم";
                case "正在寻找清晰、稳定的读数…": return "جارٍ البحث عن قراءات واضحة وثابتة…";
                case "已读取：": return "القراءات: ";
                case "请保持稳定，正在复核：": return "حافظ على الثبات، جارٍ التحقق: ";
                case "未找到后置相机": return "لم يتم العثور على كاميرا خلفية";
                case "相机已断开，请重试": return "انقطع اتصال الكاميرا، يرجى المحاولة مجددًا";
                case "相机打开失败：": return "تعذّر فتح الكاميرا: ";
                case "相机预览配置失败": return "تعذّر إعداد معاينة الكاميرا";
                case "需要相机权限才能实时扫描": return "يلزم منح إذن الكاميرا للمسح المباشر";
                case "Camera unavailable": return "الكاميرا غير متاحة";
                default: return message;
            }
        }
        if ("es".equals(language)) {
            switch (message) {
                case "请将血压计屏幕完整放入绿色框内": return "Coloque toda la pantalla del tensiómetro dentro del marco verde";
                case "取消扫描": return "Cancelar escaneo";
                case "正在对焦…": return "Enfocando…";
                case "光线偏暗，请补充光线": return "Hay poca luz. Aumente la iluminación";
                case "请对准屏幕并保持稳定": return "Apunte a la pantalla y mantenga la cámara estable";
                case "请重新对准血压计屏幕": return "Vuelva a apuntar a la pantalla del tensiómetro";
                case "正在寻找清晰、稳定的读数…": return "Buscando lecturas claras y estables…";
                case "已读取：": return "Lecturas: ";
                case "请保持稳定，正在复核：": return "Mantenga la cámara estable. Verificando: ";
                case "未找到后置相机": return "No se encontró una cámara trasera";
                case "相机已断开，请重试": return "La cámara se desconectó. Inténtelo de nuevo";
                case "相机打开失败：": return "No se pudo abrir la cámara: ";
                case "相机预览配置失败": return "No se pudo configurar la vista previa de la cámara";
                case "需要相机权限才能实时扫描": return "Se necesita permiso de cámara para el escaneo en directo";
                case "Camera unavailable": return "Cámara no disponible";
                default: return message;
            }
        }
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
