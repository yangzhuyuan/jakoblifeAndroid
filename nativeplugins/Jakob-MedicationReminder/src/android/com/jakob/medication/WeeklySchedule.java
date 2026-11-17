package com.jakob.medication;

import java.util.Calendar;
import java.util.TimeZone;

public final class WeeklySchedule {
    private WeeklySchedule() {}
    public static long next(long after, int[] weekdays, String[] times, TimeZone zone) {
        long next = Long.MAX_VALUE;
        for (int offset = 0; offset <= 7; offset++) {
            Calendar day = Calendar.getInstance(zone);
            day.setTimeInMillis(after);
            day.add(Calendar.DATE, offset);
            int weekday = (day.get(Calendar.DAY_OF_WEEK) + 5) % 7 + 1;
            boolean selected = false;
            for (int value : weekdays) if (value == weekday) selected = true;
            if (!selected) continue;
            for (String time : times) {
                if (time == null || !time.matches("([01]\\d|2[0-3]):[0-5]\\d")) throw new IllegalArgumentException("time");
                int hour = Integer.parseInt(time.substring(0, 2)), minute = Integer.parseInt(time.substring(3));
                Calendar candidate = (Calendar) day.clone();
                candidate.set(Calendar.HOUR_OF_DAY, hour);
                candidate.set(Calendar.MINUTE, minute);
                candidate.set(Calendar.SECOND, 0);
                candidate.set(Calendar.MILLISECOND, 0);
                long at = candidate.getTimeInMillis();
                // 夏令时跳过的本地时间不擅自改成另一服药时间。
                if (candidate.get(Calendar.HOUR_OF_DAY) == hour && candidate.get(Calendar.MINUTE) == minute && at > after) {
                    next = Math.min(next, at);
                }
            }
        }
        return next;
    }
}
