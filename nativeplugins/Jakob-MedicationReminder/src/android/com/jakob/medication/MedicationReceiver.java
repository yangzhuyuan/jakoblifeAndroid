package com.jakob.medication;
import android.content.*;
import android.util.Log;

public final class MedicationReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        try { MedicationScheduler.receive(context.getApplicationContext(), intent); }
        catch (Exception error) { Log.w("MedicationReminder", "Unable to schedule reminder", error); }
    }
}
