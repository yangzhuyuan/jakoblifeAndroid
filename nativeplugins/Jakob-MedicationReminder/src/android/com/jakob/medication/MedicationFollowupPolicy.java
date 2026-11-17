package com.jakob.medication;

/** One ignored occurrence gets at most three fixed half-hour follow-ups. */
public final class MedicationFollowupPolicy {
    public static final long INTERVAL = 30 * 60 * 1000L;
    public static final int LIMIT = 3;
    public static long due(long startedAt, int index, long until) {
        if (index < 1 || index > LIMIT) return Long.MAX_VALUE;
        long value = startedAt + index * INTERVAL;
        return value < until ? value : Long.MAX_VALUE;
    }
}
