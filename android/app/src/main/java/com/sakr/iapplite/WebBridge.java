package com.sakr.iapplite;

import android.webkit.JavascriptInterface;

/** What bridge.js can call. These run on a background thread, so everything is passed to the UI thread. */
final class WebBridge {
    private final WebActivity activity;

    WebBridge(WebActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void print(String html) {
        activity.runOnUiThread(() -> activity.printHtml(html));
    }

    @JavascriptInterface
    public void saveFile(String name, String mime, String base64) {
        activity.saveFile(name, mime, base64);
    }

    @JavascriptInterface
    public void saveFailed() {
        activity.toast(R.string.save_failed);
    }

    @JavascriptInterface
    public void download(String url, String name) {
        activity.runOnUiThread(() -> activity.download(url, name));
    }

    /** "granted", "denied" or "default", as in a browser. */
    @JavascriptInterface
    public String notificationPermission() {
        return activity.notificationPermission();
    }

    @JavascriptInterface
    public void requestNotifications() {
        activity.runOnUiThread(activity::requestNotifications);
    }

    @JavascriptInterface
    public String pushSubscription() {
        return Push.subscription(activity);
    }

    @JavascriptInterface
    public void pushSubscribe(String serverKey) {
        activity.runOnUiThread(() -> Push.subscribe(activity.getApplicationContext(), serverKey,
                problem -> activity.tellPage("subscribe", problem == null ? "ok" : problem)));
    }

    @JavascriptInterface
    public void pushUnsubscribe() {
        Push.unsubscribe(activity);
    }
}
