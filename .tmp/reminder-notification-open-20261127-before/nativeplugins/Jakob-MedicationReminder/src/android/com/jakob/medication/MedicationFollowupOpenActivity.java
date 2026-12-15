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
            if(MedicationFollowups.active(this,event)) {
                event.put("action","openMedication").put("id",UUID.randomUUID().toString()).put("at",System.currentTimeMillis());
                HealthReminderEngine.enqueue(this,event);
            }
        } catch(Exception ignored) { /* Expired, completed or stopped occurrence: only open the app. */ }
        Intent launch=getPackageManager().getLaunchIntentForPackage(getPackageName());
        if(launch!=null)startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP));
        finish();
    }
}
