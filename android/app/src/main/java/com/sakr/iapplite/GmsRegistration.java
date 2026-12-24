package com.sakr.iapplite;

import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;

/**
 * One request to Google Play services: "give this app a push address that the server with this public key may use".
 * It asks over a direct connection (a bound service, as Google's own libraries do). Only when that gets no answer does it
 * use the older broadcast, which current Play services versions often ignore. Everything runs on the main thread.
 */
final class GmsRegistration implements ServiceConnection {
    interface Result {
        /** Exactly one of the two is null. */
        void done(String token, String problem);
    }

    private static final String GMS = "com.google.android.gms";
    private static final int WHAT_REQUEST = 1;
    private static final int[] RETRY_AFTER_MS = {2000, 5000}; // Google answers SERVICE_NOT_AVAILABLE on a weak network

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Context context;
    private final String serverKey;
    private final Result result;

    private boolean bound;
    private boolean broadcasting;
    private boolean finished;
    private int retries;
    private final Runnable noAnswer = this::onNoAnswer;

    GmsRegistration(Context context, String serverKey, Result result) {
        this.context = context.getApplicationContext();
        this.serverKey = serverKey;
        this.result = result;
    }

    void start() {
        try {
            context.getPackageManager().getPackageInfo(GMS, 0);
        } catch (PackageManager.NameNotFoundException e) {
            finish(null, "no-play-services");
            return;
        }
        connect();
    }

    // ---- direct connection -----------------------------------------------------------------------

    private void connect() {
        broadcasting = false;
        waitFor(20000);
        try {
            bound = true; // Android wants unbindService() even after a bindService() that returned false
            Intent service = new Intent("com.google.android.c2dm.intent.REGISTER").setPackage(GMS);
            if (!context.bindService(service, this, Context.BIND_AUTO_CREATE)) broadcast();
        } catch (SecurityException e) {
            broadcast();
        }
    }

    @Override
    public void onServiceConnected(ComponentName name, IBinder binder) {
        if (finished || broadcasting) return;
        Bundle envelope = new Bundle();
        envelope.putBoolean("oneWay", false);
        envelope.putString("pkg", context.getPackageName());
        envelope.putBundle("data", request());
        Message m = Message.obtain();
        m.what = WHAT_REQUEST;
        m.arg1 = 1;
        m.replyTo = new Messenger(new Handler(Looper.getMainLooper(), answer -> {
            Bundle data = answer.getData();
            if (broadcasting || finished) return true;
            if (data == null || data.getBoolean("unsupported")) broadcast();
            else answered(data.getBundle("data"));
            return true;
        }));
        m.setData(envelope);
        try {
            new Messenger(binder).send(m);
        } catch (RemoteException e) {
            broadcast();
        }
    }

    @Override
    public void onServiceDisconnected(ComponentName name) {
        if (!finished && !broadcasting) broadcast();
    }

    @Override
    public void onNullBinding(ComponentName name) {
        if (!finished && !broadcasting) broadcast();
    }

    private Bundle request() {
        Bundle b = new Bundle();
        b.putString("scope", "GCM");
        b.putString("sender", serverKey);
        b.putString("subscription", serverKey);
        b.putString("X-subscription", serverKey);
        b.putString("subtype", Push.SUBTYPE);
        b.putString("X-subtype", Push.SUBTYPE);
        return b;
    }

    // ---- older way -------------------------------------------------------------------------------

    private void broadcast() {
        disconnect();
        broadcasting = true;
        waitFor(12000);
        Push.waitForBroadcast(this); // PushReceiver passes the answer to answered()
        context.sendBroadcast(new Intent("com.google.iid.TOKEN_REQUEST").setPackage(GMS)
                .putExtras(request())
                .putExtra("kid", "0:iapp")
                .putExtra("app", PendingIntent.getBroadcast(context, 0,
                        new Intent().setPackage(context.getPackageName()), PendingIntent.FLAG_IMMUTABLE)));
    }

    // ---- the answer ------------------------------------------------------------------------------

    void answered(Bundle data) {
        if (finished) return;
        String id = data == null ? null : data.getString("registration_id");
        if (id != null && !id.isEmpty()) {
            finish(id.startsWith("0:iapp:") ? id.substring("0:iapp:".length()) : id, null);
            return;
        }
        String error = data == null ? null : data.getString("error");
        if (error == null) error = "empty-answer";
        if (error.contains("SERVICE_NOT_AVAILABLE") && retries < RETRY_AFTER_MS.length) {
            disconnect();
            main.removeCallbacks(noAnswer);
            main.postDelayed(this::connect, RETRY_AFTER_MS[retries++]);
            return;
        }
        finish(null, error);
    }

    private void onNoAnswer() {
        if (broadcasting) finish(null, "no-answer");
        else broadcast();
    }

    private void waitFor(int ms) {
        main.removeCallbacks(noAnswer);
        main.postDelayed(noAnswer, ms);
    }

    private void disconnect() {
        if (!bound) return;
        bound = false;
        try {
            context.unbindService(this);
        } catch (IllegalArgumentException e) {
            // was never connected
        }
    }

    private void finish(String token, String problem) {
        if (finished) return;
        finished = true;
        main.removeCallbacks(noAnswer);
        disconnect();
        result.done(token, problem);
    }
}
