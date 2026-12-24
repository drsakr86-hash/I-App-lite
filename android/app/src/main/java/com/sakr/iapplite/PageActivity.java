package com.sakr.iapplite;

import android.os.Bundle;
import android.view.WindowManager;

/** A page of the site opened in its own window (visual-acuity chart, waiting-room screen). */
public class PageActivity extends WebActivity {
    static final String EXTRA_URL = "url";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    protected String startUrl() {
        String url = getIntent().getStringExtra(EXTRA_URL);
        return url != null && isOwnPage(url) ? url : getString(R.string.app_url);
    }

    @Override
    protected void leave() {
        finish();
    }
}
