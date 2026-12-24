package com.sakr.iapplite;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigInteger;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;

/**
 * "A WhatsApp chat is waiting" alerts while the app is closed.
 *
 * The clinic's server already sends standard Web Push (signed with its VAPID key) and Google's push service delivers
 * Web Push to Android apps too. So the phone registers with Google Play services using the server's PUBLIC key and
 * hands the resulting address to the web app, which stores it exactly like a browser subscription.
 * No Firebase project and no secret is needed, and the push itself carries no patient data.
 */
final class Push {
    interface Callback {
        /** @param problem null when it worked, otherwise a short code for the error line in the inbox */
        void done(String problem);
    }

    static final String SUBTYPE = "wp:iapp";
    private static final String CHANNEL = "wa_waiting";

    private static GmsRegistration byBroadcast; // the request that is waiting for PushReceiver

    private Push() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("push", Context.MODE_PRIVATE);
    }

    // ---- subscription (main thread) --------------------------------------------------------------

    static void subscribe(Context c, String serverKey, Callback cb) {
        if (serverKey == null || !serverKey.matches("[A-Za-z0-9_-]{80,100}")) {
            cb.done("bad-server-key");
            return;
        }
        if (!createKeys(c)) {
            cb.done("no-keys");
            return;
        }
        new GmsRegistration(c, serverKey, (token, problem) -> {
            if (token != null) {
                prefs(c).edit().putString("serverKey", serverKey).putString("endpoint", endpoint(token)).apply();
            }
            cb.done(token != null ? null : problem);
        }).start();
    }

    /** At app start: asks Google whether the address is still the same. */
    static void refresh(Context c) {
        SharedPreferences p = prefs(c);
        String key = p.getString("serverKey", null);
        if (key == null || !p.contains("endpoint")) return;
        new GmsRegistration(c, key, (token, problem) -> {
            // The address changed: the server still has the old one, so show "off" and let staff switch it on again.
            if (token != null && p.contains("endpoint") && !endpoint(token).equals(p.getString("endpoint", null))) {
                p.edit().remove("endpoint").apply();
            }
        }).start();
    }

    private static String endpoint(String token) {
        return "https://fcm.googleapis.com/fcm/send/" + token;
    }

    /** The subscription as the web app expects it, or "" when there is none. */
    static String subscription(Context c) {
        SharedPreferences p = prefs(c);
        String endpoint = p.getString("endpoint", null);
        if (endpoint == null) return "";
        try {
            return new JSONObject().put("endpoint", endpoint).put("keys", new JSONObject()
                    .put("p256dh", p.getString("p256dh", "")).put("auth", p.getString("auth", ""))).toString();
        } catch (JSONException e) {
            return "";
        }
    }

    static void unsubscribe(Context c) {
        prefs(c).edit().clear().apply();
        c.getSystemService(NotificationManager.class).cancelAll();
    }

    static void waitForBroadcast(GmsRegistration request) {
        byBroadcast = request;
    }

    /** Google's answer to the older, broadcast way of asking. */
    static void onRegistration(Intent answer) {
        GmsRegistration request = byBroadcast;
        byBroadcast = null;
        if (request != null) request.answered(answer.getExtras());
    }

    /** Part of every Web Push subscription. The server sends empty pushes, so nothing is ever decrypted with them. */
    private static boolean createKeys(Context c) {
        if (prefs(c).contains("p256dh")) return true;
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
            g.initialize(new ECGenParameterSpec("secp256r1"));
            ECPublicKey k = (ECPublicKey) g.generateKeyPair().getPublic();
            byte[] raw = new byte[65];
            raw[0] = 4;
            copy(k.getW().getAffineX(), raw, 1);
            copy(k.getW().getAffineY(), raw, 33);
            byte[] auth = new byte[16];
            new SecureRandom().nextBytes(auth);
            prefs(c).edit().putString("p256dh", b64(raw)).putString("auth", b64(auth)).apply();
            return true;
        } catch (GeneralSecurityException e) {
            return false;
        }
    }

    /** Writes a coordinate as exactly 32 bytes. */
    static void copy(BigInteger n, byte[] out, int at) {
        byte[] b = n.toByteArray();
        int len = Math.min(32, b.length);
        System.arraycopy(b, b.length - len, out, at + 32 - len, len);
    }

    private static String b64(byte[] b) {
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    // ---- the notice ------------------------------------------------------------------------------

    static void show(Context c) {
        if (!prefs(c).contains("endpoint")) return; // switched off on this phone
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.push_channel),
                NotificationManager.IMPORTANCE_HIGH);
        ch.enableVibration(true);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); // fixed text, no patient data
        nm.createNotificationChannel(ch);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class)
                .setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(1, new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(0xFF0F766E)
                .setContentTitle(c.getString(R.string.push_title))
                .setContentText(c.getString(R.string.push_text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
    }
}
