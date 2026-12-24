package io.github.pwave;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * A thin shell around the P-Wave page in assets/web. The page does the codes, the reading and the
 * encryption, exactly as it does in a browser. This class serves it from inside the app and gives it
 * the camera, safe key storage, Downloads, and whatever another app shares.
 */
public final class MainActivity extends Activity {
    /** A name reserved by Google for pages that live inside an app. Nothing is ever fetched from it. */
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final int ASK_CAMERA = 1, PICK_FILE = 2;
    private static final String CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
            + "style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob:; "
            + "base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'";
    private static final Map<String, String> TYPES = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css", "woff2", "font/woff2");

    private LinearLayout root;
    private View top, bottom;
    private WebView web;
    private KeyVault vault;
    private Downloads downloads;
    private PermissionRequest cameraAsk;
    private ValueCallback<Uri[]> filePick;
    private boolean covered; // the code or the camera fills the screen

    private volatile Uri sharedUri;
    private volatile String sharedJson;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        vault = new KeyVault(this);
        downloads = new Downloads(getContentResolver());

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        top = new View(this);
        bottom = new View(this);
        root.addView(top, new LinearLayout.LayoutParams(-1, 0));
        web = makeWeb();
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(bottom, new LinearLayout.LayoutParams(-1, 0));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            root.setPadding(i.left, 0, i.right, 0);
            height(top, i.top);
            height(bottom, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        edgeToEdge();
        paintEdges();
        if (state == null) takeShare(getIntent()); // not again when Android rebuilds the screen
        web.loadUrl(HOME);
    }

    /** Newer Android always does this. Asking for it makes Android 12 to 14 look the same. */
    @SuppressWarnings("deprecation")
    private void edgeToEdge() {
        getWindow().setDecorFitsSystemWindows(false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
    }

    private static void height(View v, int h) {
        LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) v.getLayoutParams();
        if (p.height != h) {
            p.height = h;
            v.setLayoutParams(p);
        }
    }

    /** Colours behind the status and navigation bars, to match what the page shows. */
    private void paintEdges() {
        int page = getColor(R.color.page);
        root.setBackgroundColor(covered ? Color.BLACK : page);
        top.setBackgroundColor(covered ? Color.BLACK : getColor(R.color.band));
        bottom.setBackgroundColor(covered ? Color.BLACK : page);
        web.setBackgroundColor(page);
        boolean day = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) != Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) c.setSystemBarsAppearance(day ? WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS : 0,
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        paintEdges();
    }

    /* ---------- the page ---------- */

    private WebView makeWeb() {
        WebView w = new WebView(this);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // remembers the speed choice; keys go to KeyVault instead
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setTextZoom(100);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.addJavascriptInterface(new Bridge(), "PWaveApp");
        w.setWebViewClient(new Pages());
        w.setWebChromeClient(new Chrome());
        return w;
    }

    private final class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String scheme = u.getScheme();
            if ("blob".equals(scheme) || "data".equals(scheme)) return null;
            if (!HOST.equals(u.getHost())) return nothing(403, "Blocked");
            String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/", "");
            if (path.equals("shared")) return shared();
            String ext = path.substring(path.lastIndexOf('.') + 1);
            if (!path.matches("[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*") || !TYPES.containsKey(ext)) return nothing(404, "Not found");
            try {
                return reply(TYPES.get(ext), getAssets().open("web/" + path));
            } catch (IOException e) {
                return nothing(404, "Not found");
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !HOME.equals(r.getUrl().toString()); // the page never goes anywhere else
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            root.removeView(v); // Android stopped the page, usually for memory: start it again
            v.destroy();
            web = makeWeb();
            root.addView(web, 1, new LinearLayout.LayoutParams(-1, 0, 1));
            screen("off");
            web.loadUrl(HOME);
            return true;
        }
    }

    private static WebResourceResponse reply(String type, InputStream in) {
        boolean text = type.startsWith("text/");
        WebResourceResponse r = new WebResourceResponse(type, text ? "utf-8" : null, in);
        Map<String, String> h = new HashMap<>();
        h.put("Content-Security-Policy", CSP);
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Cache-Control", "no-store");
        r.setResponseHeaders(h);
        return r;
    }

    private static WebResourceResponse nothing(int code, String why) {
        return new WebResourceResponse("text/plain", "utf-8", code, why, new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest r) {
            boolean ours = HOST.equals(r.getOrigin().getHost()), camera = false;
            for (String x : r.getResources()) camera |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x);
            if (!ours || !camera) {
                r.deny();
            } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else {
                if (cameraAsk != null) cameraAsk.deny();
                cameraAsk = r;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, ASK_CAMERA);
            }
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest r) {
            if (cameraAsk == r) cameraAsk = null;
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (filePick != null) filePick.onReceiveValue(null);
            filePick = cb;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            String accept = String.join(",", p.getAcceptTypes()).trim();
            if (!accept.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, accept.split("\\s*,\\s*"));
            try {
                startActivityForResult(i, PICK_FILE);
            } catch (Exception e) {
                filePick = null;
                cb.onReceiveValue(null);
            }
            return true;
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        PermissionRequest r = cameraAsk;
        if (code != ASK_CAMERA || r == null) return;
        cameraAsk = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else r.deny();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK_FILE || filePick == null) return;
        Uri u = result == RESULT_OK && data != null ? data.getData() : null;
        filePick.onReceiveValue(u == null ? null : new Uri[]{u});
        filePick = null;
    }

    /* ---------- things shared from other apps ---------- */

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (takeShare(i)) web.evaluateJavascript("self.pwaveShared&&self.pwaveShared()", null);
    }

    @SuppressWarnings("deprecation") // the replacement needs Android 13
    private boolean takeShare(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return false;
        try {
            Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
            JSONObject o = new JSONObject();
            if (u != null) {
                if (!"content".equals(u.getScheme())) return false; // never a path another app made up
                String name = "file", type = getContentResolver().getType(u);
                long size = 0;
                try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        if (!c.isNull(0)) name = c.getString(0);
                        if (!c.isNull(1)) size = c.getLong(1);
                    }
                }
                o.put("name", name).put("type", type == null ? "" : type).put("size", size);
            } else {
                CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (t == null) return false;
                o.put("text", t.toString());
            }
            sharedUri = u;
            sharedJson = o.toString();
            return true;
        } catch (Exception e) {
            Log.e("P-Wave", "Could not read what was shared", e);
            return false;
        }
    }

    private WebResourceResponse shared() {
        Uri u = sharedUri;
        try {
            InputStream in = u == null ? null : getContentResolver().openInputStream(u);
            return in == null ? nothing(404, "Not found") : reply("application/octet-stream", in);
        } catch (Exception e) {
            Log.e("P-Wave", "Could not open what was shared", e);
            return nothing(404, "Not found");
        }
    }

    /* ---------- screen and Back ---------- */

    /** off: normal. show: a code is on screen. camera: lining up. receive: reading, so don't turn the view. */
    private void screen(String mode) {
        covered = !"off".equals(mode);
        WindowManager.LayoutParams p = getWindow().getAttributes();
        p.screenBrightness = "show".equals(mode) ? 1f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
        getWindow().setAttributes(p);
        if (covered) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setRequestedOrientation("receive".equals(mode) ? ActivityInfo.SCREEN_ORIENTATION_LOCKED
                : covered ? ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) {
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (covered) c.hide(WindowInsets.Type.systemBars());
            else c.show(WindowInsets.Type.systemBars());
        }
        paintEdges();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("!!(self.pwaveBack&&self.pwaveBack())", used -> {
            if (!"true".equals(used)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        downloads.end(false);
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /* ---------- what the page may ask for ---------- */

    private final class Bridge {
        @JavascriptInterface
        public String loadKeys() {
            return vault.load();
        }

        @JavascriptInterface
        public boolean saveKeys(String json) {
            return json != null && vault.save(json);
        }

        @JavascriptInterface
        public boolean saveStart(String name, String type) {
            return name != null && !name.isEmpty() && downloads.start(name, type);
        }

        @JavascriptInterface
        public boolean saveChunk(String b64) {
            return downloads.write(Base64.decode(b64, Base64.DEFAULT));
        }

        @JavascriptInterface
        public String saveEnd(boolean keep) {
            return downloads.end(keep);
        }

        /** Hands over what was shared, once. The file itself is then read from /shared. */
        @JavascriptInterface
        public String shared() {
            String s = sharedJson;
            sharedJson = null;
            return s == null ? "" : s;
        }

        @JavascriptInterface
        public void copy(String text, boolean secret) {
            runOnUiThread(() -> {
                ClipData d = ClipData.newPlainText("P-Wave", text);
                if (secret) { // keeps it out of the little preview Android shows
                    PersistableBundle b = new PersistableBundle();
                    b.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                    d.getDescription().setExtras(b);
                }
                getSystemService(ClipboardManager.class).setPrimaryClip(d);
            });
        }

        @JavascriptInterface
        public void buzz(int ms) {
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null) v.vibrate(VibrationEffect.createOneShot(Math.max(10, Math.min(ms, 500)), VibrationEffect.DEFAULT_AMPLITUDE));
        }

        @JavascriptInterface
        public void screen(String mode) {
            runOnUiThread(() -> MainActivity.this.screen(mode));
        }
    }
}
