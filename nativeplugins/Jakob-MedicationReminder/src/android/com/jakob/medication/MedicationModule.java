package com.jakob.medication;
import android.app.Activity;
import android.content.*;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import com.alibaba.fastjson.JSONObject;
import io.dcloud.feature.uniapp.annotation.UniJSMethod;
import io.dcloud.feature.uniapp.bridge.UniJSCallback;
import io.dcloud.feature.uniapp.common.UniModule;

public final class MedicationModule extends UniModule {
    private Ringtone preview;
    private Context context() { return mUniSDKInstance.getContext(); }
    private void reply(UniJSCallback cb, Exception error) {
        JSONObject result = new JSONObject(); result.put("ok", error == null);
        if (error != null) result.put("error", error.getMessage());
        if (cb != null) cb.invoke(result);
    }
    private void soundStatus(Context c, JSONObject value, boolean bp) throws org.json.JSONException {
        String target = "", affectedSound = "";
        org.json.JSONArray rows = bp ? HealthReminderEngine.rows(c, "bp") :
            new org.json.JSONArray(MedicationScheduler.prefs(c).getString("rows", "[]"));
        for (int i = 0; i < rows.length(); i++) {
            org.json.JSONObject row = rows.getJSONObject(i);
            if (!row.optBoolean("enabled")) continue;
            String sound = row.optString("sound", "system");
            target = MedicationScheduler.soundSettingsTarget(c, sound, bp ? MedicationScheduler.bpChannel(sound) : MedicationScheduler.channel(sound));
            if (!target.isEmpty()) { affectedSound = sound; break; }
        }
        value.put(bp ? "bpSoundDisabled" : "soundDisabled", !target.isEmpty());
        value.put(bp ? "bpSoundDisabledSound" : "soundDisabledSound", affectedSound);
        value.put(bp ? "bpSoundSettingsKind" : "soundSettingsKind", "channel".equals(target) ? (bp ? "bpSound" : "sound") : target);
    }
    @UniJSMethod(uiThread=true) public void setSession(JSONObject args, UniJSCallback cb) {
        try { MedicationScheduler.session(context(), args.getString("scope")); reply(cb, null); }
        catch (Exception e) { reply(cb, e); }
    }
    @UniJSMethod(uiThread=true) public void replace(JSONObject args, UniJSCallback cb) {
        try { MedicationScheduler.replace(context(), args.getString("scope"), new org.json.JSONArray(args.getString("reminders")), args.getString("title")); reply(cb, null); }
        catch (Exception e) { reply(cb, e); }
    }
    @UniJSMethod(uiThread=true) public void status(JSONObject args, UniJSCallback cb) {
        try {
            Context c = context(); MedicationScheduler.channels(c);
            JSONObject value = new JSONObject(); value.put("ok", true); value.put("available", true);
            value.put("healthActions", true);
            value.put("bpSounds", true);
            String bpBlockedSound = "";
            if (Build.VERSION.SDK_INT >= 26) {
                org.json.JSONArray bpRows = HealthReminderEngine.rows(c,"bp");
                for (int i = 0; i < bpRows.length(); i++) {
                    org.json.JSONObject row = bpRows.getJSONObject(i);
                    String sound = row.optString("sound", "system");
                    android.app.NotificationChannel channel = MedicationScheduler.notifications(c).getNotificationChannel(MedicationScheduler.bpChannel(sound));
                    if (row.optBoolean("enabled") && channel != null && channel.getImportance() == android.app.NotificationManager.IMPORTANCE_NONE) bpBlockedSound = sound;
                }
            }
            value.put("bpBlocked", !bpBlockedSound.isEmpty()); value.put("bpBlockedSound", bpBlockedSound);
            value.put("notifications", MedicationScheduler.notificationAllowed(c)); value.put("exact", MedicationScheduler.exactAllowed(c));
            value.put("nextAt", MedicationScheduler.prefs(c).getLong("nextAt", 0));
            String blockedSound = "";
            if (Build.VERSION.SDK_INT >= 26) {
                org.json.JSONArray rows = new org.json.JSONArray(MedicationScheduler.prefs(c).getString("rows", "[]"));
                for (int i = 0; i < rows.length(); i++) {
                    org.json.JSONObject row = rows.getJSONObject(i);
                    String sound = row.optString("sound", "system");
                    android.app.NotificationChannel channel = MedicationScheduler.notifications(c).getNotificationChannel(MedicationScheduler.channel(sound));
                    if (row.optBoolean("enabled") && channel != null && channel.getImportance() == android.app.NotificationManager.IMPORTANCE_NONE) blockedSound = sound;
                }
            }
            value.put("blockedSound", blockedSound);
            soundStatus(c, value, false);
            soundStatus(c, value, true);
            cb.invoke(value);
        } catch (Exception e) { reply(cb, e); }
    }
    @UniJSMethod(uiThread=true) public void replaceBP(JSONObject args, UniJSCallback cb) {
        try { HealthReminderEngine.replaceBP(context(), args.getString("scope"), new org.json.JSONArray(args.getString("reminders")), args.getString("title"), args.getString("channelLabels")); reply(cb,null); }
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void healthAction(JSONObject args, UniJSCallback cb) {
        try { HealthReminderEngine.action(context(),args.getString("scope"),new org.json.JSONObject(args.getString("event")));reply(cb,null); }
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void medicationFollowup(JSONObject args, UniJSCallback cb) {
        try {
            boolean active=MedicationFollowups.update(context(),args.getString("scope"),new org.json.JSONObject(args.getString("event")),
                args.getString("operation"),args.getString("title"),args.getString("body"),args.getString("taken"));
            JSONObject value=new JSONObject();value.put("ok",true);value.put("active",active);cb.invoke(value);
        } catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void healthEvents(JSONObject args, UniJSCallback cb) {
        try {JSONObject value=new JSONObject();value.put("ok",true);value.put("events",HealthReminderEngine.events(context(),args.getString("scope")).toString());cb.invoke(value);}
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void dismissHealthReminder(JSONObject args, UniJSCallback cb) {
        try { HealthReminderEngine.dismiss(context(), args.getString("scope"), new org.json.JSONObject(args.getString("event"))); reply(cb, null); }
        catch(Exception e) { reply(cb, e); }
    }
    @UniJSMethod(uiThread=true) public void ackHealthEvents(JSONObject args, UniJSCallback cb) {
        try {HealthReminderEngine.acknowledge(context(),args.getString("scope"),new org.json.JSONArray(args.getString("ids")));reply(cb,null);}
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void syncHealthChecks(JSONObject args, UniJSCallback cb) {
        try {HealthReminderEngine.syncChecks(context(),args.getString("scope"),new org.json.JSONObject(args.getString("checks")));reply(cb,null);}
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void openSettings(JSONObject args, UniJSCallback cb) {
        try {
            Context c = context(); String kind = args.getString("kind"); Intent intent;
                if ("audio".equals(kind)) intent = new Intent(Settings.ACTION_SOUND_SETTINGS);
                else if ("exact".equals(kind) && Build.VERSION.SDK_INT >= 31) intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + c.getPackageName()));
                else if ("sound".equals(kind) && Build.VERSION.SDK_INT >= 26) intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, MedicationScheduler.channel(args.getString("sound")));
                else if ("bpSound".equals(kind) && Build.VERSION.SDK_INT >= 26) intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, MedicationScheduler.bpChannel(args.getString("sound")));
                else if ("notifications".equals(kind) && Build.VERSION.SDK_INT >= 26) intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
                else intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
                c.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            reply(cb, null);
        } catch (Exception e) { reply(cb, e); }
    }
    @UniJSMethod(uiThread=true) public void preview(JSONObject args, UniJSCallback cb) {
        try {
            if (preview != null) preview.stop();
            Uri uri = MedicationScheduler.soundUri(args.getString("sound"));
            if (uri != null) {
                preview = RingtoneManager.getRingtone(context(), uri);
                final Ringtone playing = preview;
                if (playing == null) throw new IllegalStateException("Reminder sound unavailable");
                playing.setAudioAttributes(MedicationScheduler.soundAttributes(args.getString("sound")));
                playing.play(); new Handler(Looper.getMainLooper()).postDelayed(() -> playing.stop(), 3000);
            }
            reply(cb, null);
        } catch (Exception e) { reply(cb, e); }
    }
    @Override public void onActivityDestroy() { if (preview != null) preview.stop(); super.onActivityDestroy(); }
}
