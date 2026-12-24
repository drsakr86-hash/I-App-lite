package com.sakr.iapplite;

import android.os.Bundle;

/** The app itself: opens I-App Lite. */
public class MainActivity extends WebActivity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Push.refresh(this);
    }

    @Override
    protected String startUrl() {
        return getString(R.string.app_url);
    }

    @Override
    protected void leave() {
        moveTaskToBack(true); // like the Home button: coming back does not reload the page
    }
}
