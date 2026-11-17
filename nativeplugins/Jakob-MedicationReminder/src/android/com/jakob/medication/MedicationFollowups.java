package com.jakob.medication;

import android.content.Context;
import org.json.*;
import java.util.*;

/** Persisted occurrence-scoped follow-ups, scheduled by the existing native alarm. */
final class MedicationFollowups {
    private static final String STORAGE = "health.medicationFollowups";
    static String key(JSONObject event) throws JSONException {
        List<String> ids = new ArrayList<>(); JSONArray values = event.getJSONArray("itemIds");
        for (int i=0;i<values.length();i++) ids.add(values.getString(i));
        Collections.sort(ids);
        return event.getString("date") + "|" + event.getString("time") + "|" + ids.toString();
    }
    static int notificationId(JSONObject event) throws JSONException { return 0x40000000 | (key(event).hashCode() & 0x0fffffff); }
    private static long until(Context c, JSONObject event) throws JSONException {
        long next = Long.MAX_VALUE, original = event.getLong("scheduledAt");
        JSONArray rows = HealthReminderEngine.rows(c,"medication");
        for (int i=0;i<rows.length();i++) next = Math.min(next,MedicationScheduler.next(rows.getJSONObject(i),original));
        return next;
    }
    private static boolean valid(Context c, JSONObject value, long now) throws JSONException {
        if (value.optBoolean("stopped") || !HealthReminderEngine.valid(c,value) || now >= value.getLong("followupUntil") || now >= until(c,value)) return false;
        JSONArray ids=value.getJSONArray("itemIds"); boolean remaining=false;
        Calendar day=Calendar.getInstance();day.setTimeInMillis(value.getLong("scheduledAt"));
        int weekday=(day.get(Calendar.DAY_OF_WEEK)+5)%7+1;
        for(int i=0;i<ids.length();i++) {
            JSONObject row=HealthReminderEngine.find(c,"medication",ids.getString(i));
            boolean matches=false;JSONArray days=row.getJSONArray("weekdays");
            for(int j=0;j<days.length();j++) if(days.getInt(j)==weekday)matches=true;
            if(!matches)return false;
            if(!HealthReminderEngine.completed(c,row,value.getLong("scheduledAt")))remaining=true;
        }
        return remaining;
    }
    static boolean active(Context c, JSONObject event) throws JSONException {
        JSONObject value=HealthReminderEngine.object(c,STORAGE).optJSONObject(key(event));
        return value!=null && valid(c,value,System.currentTimeMillis());
    }
    static void cancelAll(Context c) throws JSONException {
        JSONObject all=HealthReminderEngine.object(c,STORAGE);Iterator<String> keys=all.keys();
        while(keys.hasNext())MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,notificationId(all.getJSONObject(keys.next())));
    }
    static synchronized boolean update(Context c,String scope,JSONObject event,String operation,String title,String body,String taken) throws JSONException {
        HealthReminderEngine.current(c,scope);
        if(!"medication".equals(event.optString("kind")) || event.optLong("scheduledAt")<=0)throw new IllegalArgumentException("Invalid medication occurrence");
        if("status".equals(operation))return active(c,event);
        if(!Arrays.asList("start","stop").contains(operation))throw new IllegalArgumentException("Invalid follow-up operation");
        JSONObject all=HealthReminderEngine.object(c,STORAGE);String id=key(event);long now=System.currentTimeMillis();
        JSONObject value=all.optJSONObject(id);
        if("start".equals(operation)) {
            if(!HealthReminderEngine.valid(c,event) || until(c,event)<=now)throw new IllegalArgumentException("Reminder expired");
            if(!MedicationScheduler.notificationAllowed(c) || !MedicationScheduler.exactAllowed(c))throw new IllegalStateException("Reminder permission required");
            if(value==null) {
                value=new JSONObject(event.toString()).put("followupStartedAt",now).put("followupUntil",until(c,event)).put("delivered",0);
                value.put("followupTitle",title).put("followupBody",body).put("followupTaken",taken);
                all.put(id,value);
            }
        } else if(value!=null) {
            value.put("stopped",true);
            MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,notificationId(value));
        }
        HealthReminderEngine.put(c,STORAGE,all);HealthReminderEngine.schedule(c);
        return value!=null && valid(c,value,now);
    }
    static synchronized void completed(Context c,JSONObject event) throws JSONException {
        if(!"medication".equals(event.optString("kind")) || !"completed".equals(event.optString("action")))return;
        JSONObject all=HealthReminderEngine.object(c,STORAGE);Iterator<String> keys=all.keys();
        while(keys.hasNext()) {
            JSONObject value=all.getJSONObject(keys.next());
            if(!valid(c,value,System.currentTimeMillis())) {
                value.put("stopped",true);
                MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,notificationId(value));
            }
        }
        HealthReminderEngine.put(c,STORAGE,all);
    }
    static synchronized long next(Context c,long now) throws JSONException {
        JSONObject all=HealthReminderEngine.object(c,STORAGE),retained=new JSONObject();long next=Long.MAX_VALUE;
        Iterator<String> keys=all.keys();
        while(keys.hasNext()) {
            String id=keys.next();JSONObject value=all.getJSONObject(id);
            if(now>=value.getLong("followupUntil") || now>=until(c,value)) {
                MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,notificationId(value));continue;
            }
            retained.put(id,value);
            if(!valid(c,value,now)) {
                value.put("stopped",true);
                MedicationScheduler.notifications(c).cancel(MedicationScheduler.TAG,notificationId(value));continue;
            }
            int index=value.optInt("delivered")+1;
            long due=MedicationFollowupPolicy.due(value.getLong("followupStartedAt"),index,value.getLong("followupUntil"));
            while(index<=MedicationFollowupPolicy.LIMIT && due<now-300000) {
                value.put("delivered",index++);
                due=MedicationFollowupPolicy.due(value.getLong("followupStartedAt"),index,value.getLong("followupUntil"));
            }
            next=Math.min(next,due==Long.MAX_VALUE?due:Math.max(now+1000,due));
        }
        HealthReminderEngine.put(c,STORAGE,retained);return next;
    }
    static synchronized void deliver(Context c,long now) throws JSONException {
        JSONObject all=HealthReminderEngine.object(c,STORAGE);Iterator<String> keys=all.keys();
        while(keys.hasNext()) {
            JSONObject value=all.getJSONObject(keys.next());
            if(!valid(c,value,now))continue;
            int index=value.optInt("delivered")+1;
            long due=MedicationFollowupPolicy.due(value.getLong("followupStartedAt"),index,value.getLong("followupUntil"));
            if(due>now)continue;
            value.put("delivered",index);
            // Persist the count before posting: refresh/restart must never create a fourth delivery.
            HealthReminderEngine.put(c,STORAGE,all);
            if(now-due>300000 || !MedicationScheduler.notificationAllowed(c))continue;
            JSONObject row=HealthReminderEngine.find(c,"medication",value.getJSONArray("itemIds").getString(0));
            JSONObject delivered=new JSONObject(value.toString()).put("followupIndex",index);
            MedicationScheduler.notify(c,notificationId(value),row,value.getString("followupTitle"),value.getLong("scheduledAt"),delivered);
        }
    }
}
