package com.sakr.iapplite;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Messages from Google Play services; the manifest lets nobody else send them. */
public class PushReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if ("com.google.android.c2dm.intent.REGISTRATION".equals(intent.getAction())) {
            Push.onRegistration(intent);
        } else if ("com.google.android.c2dm.intent.RECEIVE".equals(intent.getAction())
                && !"google.com/iid".equals(intent.getStringExtra("from"))) { // "from iid" = Google housekeeping, not an alert
            Push.show(context);
        }
    }
}
