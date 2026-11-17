package com.jakob.medication;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import org.json.JSONObject;
import java.util.UUID;

/** Direct notification Activity entry works for cold and warm starts, without a broadcast trampoline. */
public final class BPReminderOpenActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            HealthReminderEngine.current(this, getIntent().getStringExtra("scope"));
            JSONObject value = new JSONObject(getIntent().getStringExtra("event"));
            JSONObject row = HealthReminderEngine.find(this, "bp", value.getJSONArray("itemIds").getString(0));
            if ("bp".equals(value.optString("kind")) && HealthReminderEngine.valid(this, value) && row != null
                && HealthReminderEngine.date(System.currentTimeMillis()).equals(value.optString("date"))
                && !HealthReminderEngine.completed(this, row, value.getLong("scheduledAt"))) {
                value.put("action", "openBP").put("id", UUID.randomUUID().toString()).put("at", System.currentTimeMillis());
                HealthReminderEngine.enqueue(this, value);
            }
        } catch (Exception ignored) { /* Stale account, deleted plan or already completed: only open the app. */ }
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP));
        finish();
    }
}
