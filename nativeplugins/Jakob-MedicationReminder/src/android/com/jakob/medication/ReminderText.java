package com.jakob.medication;

import java.util.Locale;

/** Display text only. Does not change channel IDs, sounds, schedules or actions. */
final class ReminderText {
    private final String language;

    ReminderText(String defaultLocale, String systemLocale) {
        String current = language(defaultLocale), system = language(systemLocale);
        // Match the app's Android fallback when the runtime reports English on an ar/es phone.
        if ((current.isEmpty() || "en".equals(current)) && ("ar".equals(system) || "es".equals(system))) current = system;
        language = current;
    }

    private static String language(String locale) {
        return locale == null ? "" : locale.trim().replace('_', '-').toLowerCase(Locale.ROOT).split("-", 2)[0];
    }

    private String choose(String chinese, String english, String arabic, String spanish) {
        if ("ar".equals(language)) return arabic;
        if ("es".equals(language)) return spanish;
        return language.startsWith("zh") ? chinese : english;
    }

    String completed(boolean bp) {
        return bp ? choose("已测量", "Measured", "تم القياس", "Medido") :
            choose("已服药", "Taken", "تم تناول الدواء", "Tomado");
    }

    String later() {
        return choose("10分钟后提醒", "Remind in 10 min", "التذكير بعد 10 دقائق", "Recordar en 10 minutos");
    }

    String medicationChannel(String sound) {
        String chinese = "吃药提醒 · " + ("alarm".equals(sound) ? "闹钟提示音" : "silent".equals(sound) ? "静音" : "系统提示音");
        return choose(chinese, "Medication reminders · " + sound,
            "تذكيرات تناول الدواء · " + soundName(sound), "Recordatorios de medicamentos · " + soundName(sound));
    }

    String bpChannel(String sound, String legacyLabel) {
        if ("ar".equals(language)) return "تذكيرات قياس ضغط الدم · " + soundName(sound);
        if ("es".equals(language)) return "Recordatorios de presión arterial · " + soundName(sound);
        return legacyLabel;
    }

    private String soundName(String sound) {
        if ("alarm".equals(sound)) return choose("闹钟提示音", "alarm", "صوت المنبّه", "Sonido de alarma");
        if ("silent".equals(sound)) return choose("静音", "silent", "صامت", "Silencio");
        return choose("系统提示音", "system", "صوت إشعار النظام", "Sonido del sistema");
    }
}
