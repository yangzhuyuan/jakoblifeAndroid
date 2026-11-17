package com.jakob.medication;

public class ReminderSoundPolicyTest {
    private static void check(String expected, String sound, int importance, boolean channelSound,
                              boolean toneAvailable, int volume, boolean muted) {
        String actual = ReminderSoundPolicy.settingsTarget(sound, importance, channelSound, toneAvailable, volume, muted);
        if (!expected.equals(actual)) throw new AssertionError(expected + " != " + actual);
    }
    public static void main(String[] args) {
        check("", "alarm", 4, true, true, 5, false);
        check("channel", "alarm", 2, true, true, 5, false);
        check("channel", "alarm", 4, false, false, 5, false);
        check("audio", "alarm", 4, true, true, 0, false);
        check("audio", "alarm", 4, true, false, 5, false);
        check("audio", "system", 4, true, true, 5, true);
        check("", "silent", 2, false, false, 0, true);
        check("", "alarm", 0, false, false, 0, true);
        check("", "system", 3, true, true, 1, false);
        check("channel", "system", 1, true, true, 0, true);
        System.out.println("ReminderSoundPolicy: 10 cases passed");
    }
}
