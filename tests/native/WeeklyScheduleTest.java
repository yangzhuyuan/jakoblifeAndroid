package com.jakob.medication;
import java.util.*;

public class WeeklyScheduleTest {
    static long at(String zone, int y, int m, int d, int hour, int minute) {
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone(zone)); c.clear(); c.set(y, m-1, d, hour, minute); return c.getTimeInMillis();
    }
    static void check(long actual, long expected) { if (actual != expected) throw new AssertionError(new Date(actual) + " != " + new Date(expected)); }
    public static void main(String[] args) {
        String zone = "Asia/Shanghai"; TimeZone tz = TimeZone.getTimeZone(zone);
        int[] daily = {1,2,3,4,5,6,7}; String[] times = {"08:00", "20:30"};
        check(WeeklySchedule.next(at(zone,2026,11,9,7,59),daily,times,tz),at(zone,2026,11,9,8,0));
        check(WeeklySchedule.next(at(zone,2026,11,9,8,0),daily,times,tz),at(zone,2026,11,9,20,30));
        check(WeeklySchedule.next(at(zone,2026,11,9,20,30),daily,times,tz),at(zone,2026,11,10,8,0));
        check(WeeklySchedule.next(at(zone,2026,11,9,8,0),new int[]{1},new String[]{"08:00"},tz),at(zone,2026,11,16,8,0));
        check(WeeklySchedule.next(at(zone,2026,11,14,23,59),new int[]{7},new String[]{"00:00"},tz),at(zone,2026,11,15,0,0));
        check(WeeklySchedule.next(at(zone,2026,12,31,23,59),daily,new String[]{"00:00"},tz),at(zone,2027,1,1,0,0));
        check(WeeklySchedule.next(at(zone,2028,2,28,23,59),daily,new String[]{"00:00"},tz),at(zone,2028,2,29,0,0));
        check(WeeklySchedule.next(at(zone,2026,11,9,0,0),new int[]{},times,tz),Long.MAX_VALUE);
        String us = "America/New_York";
        check(WeeklySchedule.next(at(us,2026,3,8,0,0),daily,new String[]{"02:30"},TimeZone.getTimeZone(us)),at(us,2026,3,9,2,30));
        check(WeeklySchedule.next(at(us,2026,11,1,3,0),daily,new String[]{"01:30"},TimeZone.getTimeZone(us)),at(us,2026,11,2,1,30));
        // A due event matches only its own timestamp, not every other time on that day.
        long due = at(zone,2026,11,9,8,0);
        check(WeeklySchedule.next(due-1,daily,times,tz),due);
        check(WeeklySchedule.next(due-1,daily,new String[]{"09:00"},tz),at(zone,2026,11,9,9,0));
        boolean invalid=false; try { WeeklySchedule.next(due,daily,new String[]{"24:00"},tz); } catch(IllegalArgumentException e) { invalid=true; }
        if (!invalid) throw new AssertionError("invalid time accepted");
        System.out.println("WeeklySchedule: 13 cases passed");
    }
}
