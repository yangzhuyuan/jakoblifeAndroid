package com.jakob.medication;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import org.json.*;
import java.util.*;

public final class MedicationScheduler {
    static final String ACTION = "com.jakob.medication.REMIND";
    static final String TAG = "jakob_medication";
    static final String[] SOUNDS = {"system", "alarm", "silent"};
    private static final int REQUEST = 841701;
    private MedicationScheduler() {}
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("jakob_medication_v1", Context.MODE_PRIVATE); }
    static NotificationManager notifications(Context c) { return (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE); }
    static AlarmManager alarms(Context c) { return (AlarmManager)c.getSystemService(Context.ALARM_SERVICE); }
    static ReminderText reminderText() {
        android.content.res.Configuration config = android.content.res.Resources.getSystem().getConfiguration();
        Locale system = Build.VERSION.SDK_INT >= 24 && !config.getLocales().isEmpty() ? config.getLocales().get(0) : config.locale;
        return new ReminderText(Locale.getDefault().toLanguageTag(), system == null ? "" : system.toLanguageTag());
    }
    static String channel(String sound) { return "jakob_medication_" + sound + "_v1"; }
    static String bpChannel(String sound) { return "system".equals(sound) ? "jakob_bp_v1" : "jakob_bp_" + sound + "_v1"; }
    static Uri soundUri(String sound) {
        return "silent".equals(sound) ? null : "alarm".equals(sound) ? Settings.System.DEFAULT_ALARM_ALERT_URI : Settings.System.DEFAULT_NOTIFICATION_URI;
    }
    static AudioAttributes soundAttributes(String sound) {
        return new AudioAttributes.Builder().setUsage("alarm".equals(sound) ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION_EVENT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    }
    static String soundSettingsTarget(Context c, String sound, String channelId) {
        if ("silent".equals(sound)) return "";
        Uri uri = soundUri(sound);
        int importance = NotificationManager.IMPORTANCE_HIGH;
        int usage = soundAttributes(sound).getUsage();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = notifications(c).getNotificationChannel(channelId);
            if (channel != null) {
                importance = channel.getImportance(); uri = channel.getSound();
                if (channel.getAudioAttributes() != null) usage = channel.getAudioAttributes().getUsage();
            }
        }
        AudioManager audio = (AudioManager)c.getSystemService(Context.AUDIO_SERVICE);
        int stream = usage == AudioAttributes.USAGE_ALARM ? AudioManager.STREAM_ALARM :
            usage == AudioAttributes.USAGE_NOTIFICATION_RINGTONE ? AudioManager.STREAM_RING : AudioManager.STREAM_NOTIFICATION;
        boolean toneAvailable = uri != null && (!RingtoneManager.isDefault(uri) ||
            RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.getDefaultType(uri)) != null);
        boolean muted = stream != AudioManager.STREAM_ALARM && audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL;
        return ReminderSoundPolicy.settingsTarget(sound, importance, uri != null, toneAvailable, audio.getStreamVolume(stream), muted);
    }
    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        boolean zh = Locale.getDefault().getLanguage().startsWith("zh");
        ReminderText text = reminderText();
        JSONObject bpLabels;
        try { bpLabels = new JSONObject(prefs(c).getString("health.bp.channelLabels", "{}")); }
        catch (JSONException ignored) { bpLabels = new JSONObject(); }
        for (String sound : SOUNDS) {
            String bpLabel = text.bpChannel(sound, bpLabels.optString(sound, prefs(c).getString("health.bp.title", zh ? "血压测量提醒" : "Blood pressure reminders")));
            NotificationChannel bp = new NotificationChannel(bpChannel(sound), bpLabel, NotificationManager.IMPORTANCE_HIGH);
            bp.setSound(soundUri(sound), soundAttributes(sound));
            bp.enableVibration(!"silent".equals(sound)); bp.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            notifications(c).createNotificationChannel(bp);
            String label = text.medicationChannel(sound);
            NotificationChannel ch = new NotificationChannel(channel(sound), label, NotificationManager.IMPORTANCE_HIGH);
            ch.setSound(soundUri(sound), soundAttributes(sound));
            ch.enableVibration(!"silent".equals(sound));
            ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            notifications(c).createNotificationChannel(ch);
        }
    }
    static boolean notificationAllowed(Context c) {
        return (Build.VERSION.SDK_INT < 33 || c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) &&
            (Build.VERSION.SDK_INT < 24 || notifications(c).areNotificationsEnabled());
    }
    static boolean exactAllowed(Context c) { return Build.VERSION.SDK_INT < 31 || alarms(c).canScheduleExactAlarms(); }
    static PendingIntent alarmIntent(Context c, String revision, long at) {
        Intent intent = new Intent(c, MedicationReceiver.class).setAction(ACTION);
        intent.putExtra("revision", revision).putExtra("at", at);
        return PendingIntent.getBroadcast(c, REQUEST, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static void cancel(Context c) {
        alarms(c).cancel(alarmIntent(c, "", 0));
        for (int i = 0; i < 20; i++) notifications(c).cancel(TAG, i);
    }
    public static synchronized void session(Context c, String scope) {
        if (scope.equals(prefs(c).getString("scope", ""))) return;
        try { MedicationFollowups.cancelAll(c); } catch (JSONException ignored) {}
        cancel(c);
        HealthReminderEngine.cancel(c);
        if (!prefs(c).edit().clear().putString("scope", scope).commit()) throw new IllegalStateException("Session storage failed");
    }
    static void validate(JSONArray rows) throws JSONException {
        if (rows.length() > 20) throw new IllegalArgumentException("Too many reminders");
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            String id = row.getString("id"), name = row.getString("name"), sound = row.optString("sound", "system");
            if (id.isEmpty() || !ids.add(id) || name.trim().isEmpty() || name.length() > 60 || !Arrays.asList(SOUNDS).contains(sound)) throw new IllegalArgumentException("Invalid reminder");
            row.getBoolean("enabled");
            JSONArray days = row.getJSONArray("weekdays"), times = row.getJSONArray("times");
            if (days.length() < 1 || days.length() > 7 || times.length() < 1 || times.length() > 8) throw new IllegalArgumentException("Invalid schedule");
            for (int d = 0; d < days.length(); d++) if (days.getInt(d) < 1 || days.getInt(d) > 7) throw new IllegalArgumentException("Invalid weekday");
            for (int t = 0; t < times.length(); t++) if (!times.getString(t).matches("([01]\\d|2[0-3]):[0-5]\\d")) throw new IllegalArgumentException("Invalid time");
        }
    }
    public static synchronized void replace(Context c, String scope, JSONArray rows, String title) throws JSONException {
        if (scope.isEmpty() || !scope.equals(prefs(c).getString("scope", ""))) throw new IllegalStateException("Session changed");
        validate(rows);
        if (rows.toString().equals(prefs(c).getString("rows", "")) && title.equals(prefs(c).getString("title", ""))) {
            // 普通前台同步保留即将/正在派发的闹钟，避免刚到点就被重新计算跳过。
            long nextAt = prefs(c).getLong("nextAt", 0);
            if (nextAt == 0 || nextAt < System.currentTimeMillis() - 5 * 60 * 1000) schedule(c);
            return;
        }
        cancel(c);
        if (!prefs(c).edit().putString("rows", rows.toString()).putString("title", title)
            .putString("revision", UUID.randomUUID().toString()).remove("nextAt").commit()) throw new IllegalStateException("Reminder storage failed");
        schedule(c);
        HealthReminderEngine.schedule(c);
    }
    static long next(Context c, JSONObject row, long after) throws JSONException {
        long candidate = next(row, after);
        for (int i = 0; i < 64 && candidate != Long.MAX_VALUE && HealthReminderEngine.completed(c, row, candidate); i++) candidate = next(row, candidate);
        return candidate;
    }
    static long next(JSONObject row, long after) throws JSONException {
        if (!row.getBoolean("enabled")) return Long.MAX_VALUE;
        JSONArray days = row.getJSONArray("weekdays"), times = row.getJSONArray("times");
        int[] weekdayValues = new int[days.length()]; String[] timeValues = new String[times.length()];
        for (int i = 0; i < days.length(); i++) weekdayValues[i] = days.getInt(i);
        for (int i = 0; i < times.length(); i++) timeValues[i] = times.getString(i);
        return WeeklySchedule.next(after, weekdayValues, timeValues, TimeZone.getDefault());
    }
    public static synchronized void schedule(Context c) throws JSONException {
        SharedPreferences p = prefs(c);
        alarms(c).cancel(alarmIntent(c, "", 0));
        p.edit().remove("nextAt").commit();
        if (p.getString("scope", "").isEmpty() || !exactAllowed(c)) return;
        JSONArray rows = new JSONArray(p.getString("rows", "[]"));
        long after = System.currentTimeMillis(), next = Long.MAX_VALUE;
        for (int i = 0; i < rows.length(); i++) next = Math.min(next, next(c, rows.getJSONObject(i), after));
        if (next == Long.MAX_VALUE) return;
        if (!p.edit().putLong("nextAt", next).commit()) throw new IllegalStateException("Alarm storage failed");
        alarms(c).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarmIntent(c, p.getString("revision", ""), next));
    }
    public static synchronized void receive(Context c, Intent intent) throws JSONException {
        if (HealthReminderEngine.handles(intent)) { HealthReminderEngine.receive(c, intent); return; }
        if (!ACTION.equals(intent.getAction())) { schedule(c); HealthReminderEngine.schedule(c); return; }
        SharedPreferences p = prefs(c);
        long at = intent.getLongExtra("at", 0), now = System.currentTimeMillis();
        if (p.getString("scope", "").isEmpty() || !p.getString("revision", "").equals(intent.getStringExtra("revision")) || at == 0 || at != p.getLong("nextAt", 0)) return;
        // 只提醒当前时间附近的服药安排，不在重启/长时间关机后补发过期提醒。
        try {
        if (now >= at && now - at <= 5 * 60 * 1000 && notificationAllowed(c)) {
            JSONArray rows = new JSONArray(p.getString("rows", "[]"));
            channels(c);
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                if (next(c, row, at - 1) == at) notify(c, i, row, p.getString("title", "Medication reminder"), at);
            }
        }
        } finally { schedule(c); }
    }
    static void notify(Context c, int id, JSONObject row, String title, long at) throws JSONException {
        notify(c,id,row,title,at,null);
    }
    static void notify(Context c, int id, JSONObject row, String title, long at, JSONObject followup) throws JSONException {
        String sound = row.optString("sound", "system");
        String text = row.getString("name");
        if (!row.optString("dose").isEmpty()) text += " · " + row.getString("dose");
        if (!row.optString("note").isEmpty()) text += "\n" + row.getString("note");
        boolean bp = "bp".equals(HealthReminderEngine.kind(row));
        if (bp && !row.optString("notificationBody").isEmpty()) text = row.getString("notificationBody");
        if (followup != null) text = followup.getString("followupBody");
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, bp ? bpChannel(sound) : channel(sound)) : new Notification.Builder(c);
        builder.setSmallIcon(c.getApplicationInfo().icon).setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setPriority(Notification.PRIORITY_HIGH);
        if (Build.VERSION.SDK_INT < 26) builder.setSound(soundUri(sound), soundAttributes(sound));
        JSONObject notificationEvent = HealthReminderEngine.addActions(c, builder, row, at, followup);
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (bp) launch = new Intent(c, BPReminderOpenActivity.class)
            .putExtra("scope", prefs(c).getString("scope", ""))
            .putExtra("event", notificationEvent.toString());
        if (followup != null) launch = new Intent(c, MedicationFollowupOpenActivity.class)
            .putExtra("scope", prefs(c).getString("scope", ""))
            .putExtra("event", notificationEvent.toString());
        if (launch != null) builder.setContentIntent(PendingIntent.getActivity(c, REQUEST + id + 1, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        notifications(c).notify(TAG, id, builder.build());
    }
}
