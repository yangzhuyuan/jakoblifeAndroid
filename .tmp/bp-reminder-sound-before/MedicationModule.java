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
            if (Build.VERSION.SDK_INT >= 26) value.put("bpBlocked", MedicationScheduler.notifications(c).getNotificationChannel("jakob_bp_v1").getImportance() == android.app.NotificationManager.IMPORTANCE_NONE);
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
            cb.invoke(value);
        } catch (Exception e) { reply(cb, e); }
    }
    @UniJSMethod(uiThread=true) public void replaceBP(JSONObject args, UniJSCallback cb) {
        try { HealthReminderEngine.replaceBP(context(), args.getString("scope"), new org.json.JSONArray(args.getString("reminders")), args.getString("title")); reply(cb,null); }
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void healthAction(JSONObject args, UniJSCallback cb) {
        try { HealthReminderEngine.action(context(),args.getString("scope"),new org.json.JSONObject(args.getString("event")));reply(cb,null); }
        catch(Exception e) {reply(cb,e);}
    }
    @UniJSMethod(uiThread=true) public void healthEvents(JSONObject args, UniJSCallback cb) {
        try {JSONObject value=new JSONObject();value.put("ok",true);value.put("events",HealthReminderEngine.events(context(),args.getString("scope")).toString());cb.invoke(value);}
        catch(Exception e) {reply(cb,e);}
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
                if ("exact".equals(kind) && Build.VERSION.SDK_INT >= 31) intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + c.getPackageName()));
                else if ("sound".equals(kind) && Build.VERSION.SDK_INT >= 26) intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, MedicationScheduler.channel(args.getString("sound")));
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
                if (playing != null) { playing.play(); new Handler(Looper.getMainLooper()).postDelayed(() -> playing.stop(), 3000); }
            }
            reply(cb, null);
        } catch (Exception e) { reply(cb, e); }
    }
    @Override public void onActivityDestroy() { if (preview != null) preview.stop(); super.onActivityDestroy(); }
}
