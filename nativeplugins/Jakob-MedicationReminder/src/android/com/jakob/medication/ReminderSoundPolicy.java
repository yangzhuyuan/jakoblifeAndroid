package com.jakob.medication;

/** Chooses a settings destination without overriding the user's sound preferences. */
final class ReminderSoundPolicy {
    private ReminderSoundPolicy() {}

    static String settingsTarget(String sound, int importance, boolean channelSound,
                                 boolean toneAvailable, int volume, boolean muted) {
        // IMPORTANCE_NONE is reported separately as a blocked notification category.
        if ("silent".equals(sound) || importance == 0) return "";
        // Android IMPORTANCE_DEFAULT (3) is the minimum importance that plays sound.
        if (importance < 3 || !channelSound) return "channel";
        if (!toneAvailable || volume == 0 || muted) return "audio";
        return "";
    }
}
