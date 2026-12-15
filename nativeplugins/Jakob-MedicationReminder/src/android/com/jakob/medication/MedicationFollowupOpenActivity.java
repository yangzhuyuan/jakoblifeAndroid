package com.jakob.medication;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import org.json.JSONObject;
import java.util.UUID;

public final class MedicationFollowupOpenActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            HealthReminderEngine.current(this,getIntent().getStringExtra("scope"));
            JSONObject event=new JSONObject(getIntent().getStringExtra("event"));
            boolean canOpen;
            if (event.optInt("followupIndex") > 0) {
                canOpen = MedicationFollowups.active(this,event);
            } else {
                // Ordinary notification taps reopen only today's unfinished occurrence, just like BP taps.
                JSONObject row = HealthReminderEngine.find(this, "medication", event.getJSONArray("itemIds").getString(0));
                canOpen = "medication".equals(event.optString("kind")) && HealthReminderEngine.valid(this,event) && row != null
                    && HealthReminderEngine.date(System.currentTimeMillis()).equals(event.optString("date"))
                    && !HealthReminderEngine.completed(this,row,event.getLong("scheduledAt"));
            }
            if(canOpen) {
                event.put("action","openMedication").put("id",UUID.randomUUID().toString()).put("at",System.currentTimeMillis());
                HealthReminderEngine.enqueue(this,event);
            }
        } catch(Exception ignored) { /* Expired, completed or stopped occurrence: only open the app. */ }
        Intent launch=getPackageManager().getLaunchIntentForPackage(getPackageName());
        if(launch!=null)startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP));
        finish();
    }
}
