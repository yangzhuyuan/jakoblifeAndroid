package com.jakob.medication;

import android.app.*;
import android.content.*;
import android.net.Uri;
import org.json.*;
import java.text.SimpleDateFormat;
import java.util.*;

/** BP alarms and notification actions are persisted natively; no JS timer is needed to snooze. */
public final class HealthReminderEngine {
    static final String ACTION = "com.jakob.medication.HEALTH";
    static final String DONE = "com.jakob.medication.DONE", LATER = "com.jakob.medication.LATER";
    static final int REQUEST = 841900;
    static SharedPreferences prefs(Context c) { return MedicationScheduler.prefs(c); }
    static String date(long at) { return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(at)); }
    static String time(long at) { return new SimpleDateFormat("HH:mm", Locale.US).format(new Date(at)); }
    static String kind(JSONObject row) { return row.optString("kind", "medication"); }
    static JSONObject object(Context c, String key) throws JSONException { return new JSONObject(prefs(c).getString(key, "{}")); }
    static void put(Context c, String key, Object value) {
        if (!prefs(c).edit().putString(key, value.toString()).commit()) throw new IllegalStateException("Reminder storage failed");
    }
    static void current(Context c, String scope) {
        if (scope == null || scope.isEmpty() || !scope.equals(prefs(c).getString("scope", ""))) throw new IllegalStateException("Session changed");
    }
    static String key(String kind, String id, String day, String time) { return kind + "|" + day + "|" + time + "|" + id; }
    static boolean completed(Context c, JSONObject row, long at) throws JSONException {
        return object(c, "health.checks").optBoolean(key(kind(row), row.getString("id"), date(at), time(at)));
    }
    static JSONObject event(JSONObject row, long at, String action) throws JSONException {
        return captureTime(new JSONObject().put("id", UUID.randomUUID().toString()).put("kind", kind(row))
            .put("date", date(at)).put("time", time(at)).put("scheduledAt", at).put("at", System.currentTimeMillis())
            .put("action", action).put("itemIds", new JSONArray().put(row.getString("id")))
            .put("label", row.optString("name")).put("dose", row.optString("dose")), System.currentTimeMillis());
    }
    static JSONObject captureTime(JSONObject value, long at) throws JSONException {
        TimeZone zone = TimeZone.getDefault();
        return value.put("at", at).put("recordedAt", at).put("recordedTimeZone", zone.getID())
            .put("recordedOffsetMinutes", zone.getOffset(at) / 60000);
    }
    static void captureActionTime(JSONObject value, long now) throws JSONException {
        long captured = value.optLong("recordedAt", 0);
        if (value.optBoolean("actionTimestampCaptured") && captured > 0 && captured <= now && value.has("recordedOffsetMinutes")) {
            value.put("at", captured);
        } else captureTime(value, now);
        // A later notification tap must take a new snapshot, including snoozes.
        value.remove("actionTimestampCaptured");
        if ("medication".equals(value.optString("kind")) && "completed".equals(value.optString("action")))
            value.put("confirmedAt", value.getLong("at"));
        else value.remove("confirmedAt");
    }
    static synchronized void enqueue(Context c, JSONObject event) throws JSONException {
        JSONArray old = new JSONArray(prefs(c).getString("health.events", "[]")), result = new JSONArray();
        for (int i = 0; i < old.length(); i++) result.put(old.getJSONObject(i));
        result.put(event); put(c, "health.events", result);
    }
    public static synchronized JSONArray events(Context c, String scope) throws JSONException {
        current(c, scope); return new JSONArray(prefs(c).getString("health.events", "[]"));
    }
    public static synchronized void acknowledge(Context c, String scope, JSONArray ids) throws JSONException {
        current(c, scope); Set<String> done = new HashSet<>(); for (int i=0;i<ids.length();i++) done.add(ids.getString(i));
        JSONArray old = events(c,scope), rest = new JSONArray();
        for (int i=0;i<old.length();i++) if (!done.contains(old.getJSONObject(i).getString("id"))) rest.put(old.getJSONObject(i));
        put(c,"health.events",rest);
    }
    static JSONArray rows(Context c, String kind) throws JSONException {
        return new JSONArray(prefs(c).getString("bp".equals(kind) ? "health.bp.rows" : "rows", "[]"));
    }
    static JSONObject find(Context c, String kind, String id) throws JSONException {
        JSONArray all=rows(c,kind); for(int i=0;i<all.length();i++) if(id.equals(all.getJSONObject(i).optString("id"))) return all.getJSONObject(i);
        return null;
    }
    static int notificationId(Context c, JSONObject row) throws JSONException {
        JSONArray all=rows(c,kind(row)); for(int i=0;i<all.length();i++) if(row.getString("id").equals(all.getJSONObject(i).optString("id"))) return ("bp".equals(kind(row))?1000:0)+i;
        return 1999;
    }
    static boolean valid(Context c, JSONObject event) throws JSONException {
        JSONArray ids=event.optJSONArray("itemIds"); if(ids==null || ids.length()==0) return false;
        for(int i=0;i<ids.length();i++) {
            JSONObject row=find(c,event.getString("kind"),ids.getString(i));
            if(row==null || !row.optBoolean("enabled")) return false;
            boolean found=false;JSONArray times=row.getJSONArray("times");
            for(int j=0;j<times.length();j++) if(times.getString(j).equals(event.optString("time"))) found=true;
            if(!found) return false;
        }
        return true;
    }
    static PendingIntent alarm(Context c) {
        return PendingIntent.getBroadcast(c, REQUEST, new Intent(c,MedicationReceiver.class).setAction(ACTION), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static void cancel(Context c) {
        MedicationScheduler.alarms(c).cancel(alarm(c));
        for(int i=0;i<20;i++) MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,1000+i);
    }
    public static synchronized void replaceBP(Context c,String scope,JSONArray values,String title,String channelLabels) throws JSONException {
        current(c,scope); MedicationScheduler.validate(values);
        for(int i=0;i<values.length();i++) values.getJSONObject(i).put("kind","bp");
        boolean changed=!values.toString().equals(prefs(c).getString("health.bp.rows",""));
        if(changed) {
            cancel(c); put(c,"health.bp.rows",values);
        }
        put(c,"health.bp.title",title);
        if(channelLabels != null) put(c,"health.bp.channelLabels",new JSONObject(channelLabels));
        MedicationScheduler.channels(c);
        long next=prefs(c).getLong("health.nextAt",0);
        if(changed || next==0 || next<System.currentTimeMillis()-300000) schedule(c);
    }
    static synchronized void schedule(Context c) throws JSONException {
        MedicationScheduler.alarms(c).cancel(alarm(c));
		prefs(c).edit().remove("health.nextAt").commit();
        if(prefs(c).getString("scope","").isEmpty() || !MedicationScheduler.exactAllowed(c)) return;
        long now=System.currentTimeMillis(),next=Long.MAX_VALUE;
        JSONArray bp=rows(c,"bp");
        for(int i=0;i<bp.length();i++) next=Math.min(next,MedicationScheduler.next(c,bp.getJSONObject(i),now));
        JSONObject snoozes=object(c,"health.snoozes"), retained=new JSONObject();
        Iterator<String> keys=snoozes.keys();
        while(keys.hasNext()) {
            String k=keys.next();JSONObject value=snoozes.getJSONObject(k);
            JSONObject row=find(c,value.getString("kind"),value.getJSONArray("itemIds").getString(0));
            if(!valid(c,value) || row==null || completed(c,row,value.getLong("scheduledAt")) || value.getLong("snoozeAt")<now-300000) continue;
            retained.put(k,value);next=Math.min(next,Math.max(now+1000,value.getLong("snoozeAt")));
        }
        put(c,"health.snoozes",retained);
        next=Math.min(next,MedicationFollowups.next(c,now));
        if(next!=Long.MAX_VALUE) {
            prefs(c).edit().putLong("health.nextAt",next).commit();
            MedicationScheduler.alarms(c).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,alarm(c));
        }
    }
    static PendingIntent actionIntent(Context c,JSONObject value,String action) throws JSONException {
        String key=value.getString("kind")+"/"+value.getJSONArray("itemIds").getString(0)+"/"+value.getString("date")+"/"+value.getString("time")+"/"+action;
        Intent intent=new Intent(c,MedicationReceiver.class).setAction(action).setData(Uri.parse("jakob-reminder://action/"+Uri.encode(key)))
            .putExtra("scope",prefs(c).getString("scope","")).putExtra("event",value.toString());
        return PendingIntent.getBroadcast(c,0,intent,PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static JSONObject addActions(Context c,Notification.Builder builder,JSONObject row,long at) throws JSONException {
        return addActions(c,builder,row,at,null);
    }
    static JSONObject addActions(Context c,Notification.Builder builder,JSONObject row,long at,JSONObject followup) throws JSONException {
        boolean bp="bp".equals(kind(row));
        ReminderText text=MedicationScheduler.reminderText();
        JSONObject value=event(row,at,"reminded");
        if(followup!=null) {
            value.put("itemIds",followup.getJSONArray("itemIds"));
            for(String name:new String[]{"followupIndex","followupStartedAt","followupUntil"})value.put(name,followup.get(name));
        }
        value.put("notificationToken", value.getString("id"));
        android.os.Bundle extras = new android.os.Bundle();
        extras.putString("jakob.reminder.scope", prefs(c).getString("scope", ""));
        extras.putString("jakob.reminder.token", value.getString("notificationToken"));
        builder.addExtras(extras);
        builder.addAction(new Notification.Action.Builder(null,followup!=null?followup.getString("followupTaken"):text.completed(bp),actionIntent(c,value,DONE)).build());
        if(followup==null)builder.addAction(new Notification.Action.Builder(null,text.later(),actionIntent(c,value,LATER)).build());
        enqueue(c,value);
        return value;
    }
    public static synchronized void dismiss(Context c, String scope, JSONObject event) throws JSONException {
        current(c, scope);
        String token = event.optString("notificationToken");
        if (token.isEmpty()) throw new IllegalArgumentException("Missing reminder notification token");
        // Cancel only this delivered alert. Do not edit checks, snoozes or scheduled alarms.
        for (android.service.notification.StatusBarNotification notification : MedicationScheduler.notifications(c).getActiveNotifications()) {
            android.os.Bundle extras = notification.getNotification().extras;
            if (MedicationScheduler.TAG.equals(notification.getTag()) && extras != null &&
                scope.equals(extras.getString("jakob.reminder.scope")) && token.equals(extras.getString("jakob.reminder.token"))) {
                MedicationScheduler.notifications(c).cancel(notification.getTag(), notification.getId());
            }
        }
    }
    public static synchronized void action(Context c,String scope,JSONObject value) throws JSONException {
        current(c,scope);String action=value.getString("action"),kind=value.getString("kind");
        if(!Arrays.asList("completed","undone","snoozed","measured").contains(action) || !Arrays.asList("bp","medication").contains(kind)) throw new IllegalArgumentException("Invalid action");
        if(!"measured".equals(action) && !valid(c,value)) throw new IllegalArgumentException("Reminder changed");
        value.put("id",UUID.randomUUID().toString());
        captureActionTime(value,System.currentTimeMillis());
        // Compatibility with older JS: a real measurement does not complete scheduled reminders.
        if("measured".equals(action)) { enqueue(c,value); return; }
        JSONArray ids=value.optJSONArray("itemIds");if(ids==null) ids=new JSONArray();
        JSONObject checks=object(c,"health.checks"),snoozes=object(c,"health.snoozes");
        for(int i=0;i<ids.length();i++) {
            String id=ids.getString(i),key=key(kind,id,value.getString("date"),value.getString("time"));
            JSONObject row=find(c,kind,id);
            if("snoozed".equals(action)) {
                if(row==null || completed(c,row,value.getLong("scheduledAt"))) throw new IllegalArgumentException("Already completed");
                JSONObject pending=new JSONObject(value.toString()).put("itemIds",new JSONArray().put(id)).put("snoozeAt",System.currentTimeMillis()+600000);
                snoozes.put(kind+"|"+id,pending);value.put("snoozeAt",pending.getLong("snoozeAt"));
            } else { checks.put(key,!"undone".equals(action)); snoozes.remove(kind+"|"+id); }
            if(row!=null) MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,notificationId(c,row));
        }
        put(c,"health.checks",checks);put(c,"health.snoozes",snoozes);
        MedicationFollowups.completed(c,value);
        enqueue(c,value);schedule(c);MedicationScheduler.schedule(c);
    }
    public static synchronized void syncChecks(Context c,String scope,JSONObject all) throws JSONException {
        current(c,scope);
        // A notification action may arrive while JS is reading the cloud snapshot.
        if(events(c,scope).length()>0)return;
        JSONObject checks=object(c,"health.checks");
        String before=checks.toString(), beforeDay=prefs(c).getString("health.measuredDay","");
        prefs(c).edit().remove("health.measuredDay").remove("health.measuredSource").commit();
        for(String kind:new String[]{"bp","medication"}) {
            JSONObject records=all.optJSONObject(kind);if(records==null)continue;Iterator<String> keys=records.keys();
            while(keys.hasNext()) {
                String key=keys.next();JSONObject record=records.optJSONObject(key);if(record==null)continue;
                if(!key.startsWith("day|")) {
                    String[] parts=key.split("\\|");if(parts.length<3)continue;
                    for(int i=2;i<parts.length;i++) checks.put(key(kind,parts[i],parts[0],parts[1]),record.optBoolean("completed"));
                }
            }
        }
        put(c,"health.checks",checks);
        if(!before.equals(checks.toString()) || !beforeDay.equals(prefs(c).getString("health.measuredDay",""))) { schedule(c);MedicationScheduler.schedule(c); }
    }
    static boolean handles(Intent intent) { return Arrays.asList(ACTION,DONE,LATER).contains(intent.getAction()); }
    static synchronized void receive(Context c,Intent intent) throws JSONException {
        if(DONE.equals(intent.getAction()) || LATER.equals(intent.getAction())) {
            JSONObject value=new JSONObject(intent.getStringExtra("event")).put("action",DONE.equals(intent.getAction())?"completed":"snoozed");
            action(c,intent.getStringExtra("scope"),value);return;
        }
        if(prefs(c).getString("scope","").isEmpty())return;
        long now=System.currentTimeMillis(),at=prefs(c).getLong("health.nextAt",0);
        try {
            if(at==0 || now<at || now-at>300000)return;
            boolean allowed=MedicationScheduler.notificationAllowed(c);
            JSONArray bp=rows(c,"bp");MedicationScheduler.channels(c);
            for(int i=0;i<bp.length();i++) {
                JSONObject row=bp.getJSONObject(i);
                if(allowed && MedicationScheduler.next(c,row,at-1)==at) MedicationScheduler.notify(c,1000+i,row,prefs(c).getString("health.bp.title","Blood pressure reminder"),at);
            }
            JSONObject snoozes=object(c,"health.snoozes");List<String> remove=new ArrayList<>();Iterator<String> keys=snoozes.keys();
            while(keys.hasNext()) {
                String key=keys.next();JSONObject value=snoozes.getJSONObject(key);long due=value.getLong("snoozeAt");
                if(due>now)continue;remove.add(key);
                JSONObject row=find(c,value.getString("kind"),value.getJSONArray("itemIds").getString(0));
                if(!allowed || now-due>300000 || row==null || !valid(c,value) || completed(c,row,value.getLong("scheduledAt")))continue;
                MedicationScheduler.notify(c,notificationId(c,row),row,prefs(c).getString("bp".equals(kind(row))?"health.bp.title":"title","Health reminder"),value.getLong("scheduledAt"));
            }
            for(String key:remove)snoozes.remove(key);put(c,"health.snoozes",snoozes);
            MedicationFollowups.deliver(c,now);
        } finally {schedule(c);}
    }
}
