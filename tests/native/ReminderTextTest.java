package com.jakob.medication;

public final class ReminderTextTest {
    private static void equal(String expected, String actual) {
        if (!expected.equals(actual)) throw new AssertionError("Expected " + expected + ", got " + actual);
    }
    public static void main(String[] args) {
        String[] sounds = {"system", "alarm", "silent"};
        for (String locale : new String[] {"ar", "ar-SA", "ar_EG", "AR-AE", "ar-CN-u-nu-arab", "es", "es-ES", "es-MX", "es_MX", "ES-US"}) {
            boolean ar = locale.toLowerCase(java.util.Locale.ROOT).startsWith("ar");
            ReminderText text = new ReminderText(locale, "en-US");
            equal(ar ? "تم القياس" : "Medido", text.completed(true));
            equal(ar ? "تم تناول الدواء" : "Tomado", text.completed(false));
            equal(ar ? "التذكير بعد 10 دقائق" : "Recordar en 10 minutos", text.later());
            String[] names = ar ? new String[] {"صوت إشعار النظام", "صوت المنبّه", "صامت"} :
                new String[] {"Sonido del sistema", "Sonido de alarma", "Silencio"};
            for (int i = 0; i < sounds.length; i++) {
                String med = (ar ? "تذكيرات تناول الدواء · " : "Recordatorios de medicamentos · ") + names[i];
                String bp = (ar ? "تذكيرات قياس ضغط الدم · " : "Recordatorios de presión arterial · ") + names[i];
                equal(med, text.medicationChannel(sounds[i]));
                equal(bp, text.bpChannel(sounds[i], "Old English name"));
                equal(med, new ReminderText("en-US", locale).medicationChannel(sounds[i]));
                equal(bp, new ReminderText(null, locale).bpChannel(sounds[i], "Old English name"));
            }
        }
        for (String locale : new String[] {"zh", "zh-CN", "zh-Hans", "zh-Hant", "en", "en-US", "en_GB", "fr", "arbitrary", "est", ""}) {
            boolean zh = locale.startsWith("zh");
            ReminderText text = new ReminderText(locale, "en-US");
            equal(zh ? "已测量" : "Measured", text.completed(true));
            equal(zh ? "已服药" : "Taken", text.completed(false));
            equal(zh ? "10分钟后提醒" : "Remind in 10 min", text.later());
            String[] names = {"系统提示音", "闹钟提示音", "静音"};
            for (int i = 0; i < sounds.length; i++) {
                equal(zh ? "吃药提醒 · " + names[i] : "Medication reminders · " + sounds[i], text.medicationChannel(sounds[i]));
                equal("Original BP label " + i, text.bpChannel(sounds[i], "Original BP label " + i));
            }
        }
        equal("已服药", new ReminderText("zh-CN", "ar-SA").completed(false));
        equal("تم تناول الدواء", new ReminderText("ar", "es-MX").completed(false));
        equal("Taken", new ReminderText("en-US", "zh-CN").completed(false));
        System.out.println("Reminder text: ar/es regional tags, 3 actions, 6 channel names, system fallback and unchanged zh/en passed.");
    }
}
