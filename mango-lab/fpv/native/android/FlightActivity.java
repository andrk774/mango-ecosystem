package lab.mango.fpv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@SuppressWarnings("deprecation")
public final class FlightActivity extends Activity {
    private static final String GAME = "file:///android_asset/Mango-Studio.html";
    private static final int OPEN = 1, SAVE = 2;
    private static boolean isStudio(String url) {
        return GAME.equals(url) || (url != null && url.startsWith(GAME + "#"));
    }
    private WebView game;
    private WebMessagePort files;
    private ValueCallback<Uri[]> chooser;
    private final ExecutorService writes = Executors.newSingleThreadExecutor();
    private OutputStream destination;  // Only touched on the writer thread.
    private boolean saving;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        game = new WebView(this);
        game.setBackgroundColor(0xff0e282c);
        game.setKeepScreenOn(true);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setBlockNetworkLoads(true);
        // android_asset is available even with filesystem access disabled.
        settings.setAllowFileAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setAllowContentAccess(false);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() && "about:srcdoc".equals(request.getUrl().toString())) return false;
                return !isStudio(request.getUrl().toString());
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (isStudio(url) && files == null) connectFiles();
            }
        });
        game.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                       FileChooserParams params) {
                if (chooser != null) return false;
                chooser = result;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                if (!show(picker, OPEN)) {
                    chooser.onReceiveValue(null);
                    chooser = null;
                }
                return true;
            }
        });
        setContentView(game);
        game.loadUrl(GAME);
    }

    private void connectFiles() {
        String script;
        try (InputStream input = getAssets().open("files.js");
             ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int count;
            while ((count = input.read(buf)) != -1) data.write(buf, 0, count);
            script = data.toString("UTF-8");
        } catch (IOException e) {
            notifyUser("Экспорт недоступен");
            return;
        }
        // A message port to the packaged main document avoids exposing Java
        // objects to JavaScript. Only the system picker can select a destination.
        game.evaluateJavascript(script, ignored -> {
            if (isDestroyed() || !isStudio(game.getUrl())) return;
            if (files != null) files.close();
            WebMessagePort[] pair = game.createWebMessageChannel();
            files = pair[0];
            files.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    if (isStudio(game.getUrl())) receive(message.getData());
                }
            });
            game.postWebMessage(new WebMessage("mango-files", new WebMessagePort[] {pair[1]}), Uri.EMPTY);
        });
    }

    private boolean show(Intent intent, int code) {
        try {
            startActivityForResult(intent, code);
            return true;
        } catch (ActivityNotFoundException e) {
            notifyUser("Для работы с файлами нужен системный файловый менеджер");
            return false;
        }
    }

    private void reply(String status) {
        runOnUiThread(() -> {
            if (isDestroyed() || files == null) return;
            if (!"next".equals(status)) saving = false;
            files.postMessage(new WebMessage(status));
            if ("failed".equals(status)) notifyUser("Не удалось сохранить файл");
            if ("saved".equals(status)) notifyUser("Файл сохранён");
        });
    }

    private void receive(String message) {
        if (message == null) return;
        if (!saving && message.startsWith("open:")) {
            String name = message.substring(5);
            if (name.length() > 96 || !name.matches("[^/]+[.](json|csv|txt|png|webm|ino|stl|md|bin|hex)")) {
                reply("failed");
                return;
            }
            String mime;
            switch (name.substring(name.lastIndexOf('.') + 1)) {
                case "json": mime = "application/json"; break;
                case "csv": mime = "text/csv"; break;
                case "png": mime = "image/png"; break;
                case "webm": mime = "video/webm"; break;
                default: mime = "text/plain";
            }
            saving = true;
            Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, name);
            if (!show(picker, SAVE)) reply("cancel");
        } else if (saving) {
            // Request one chunk at a time, so a whole recording never needs
            // to cross the WebView boundary in a single message.
            writes.execute(() -> {
                if (destination == null) return;
                try {
                    if (message.equals("end")) {
                        destination.close();
                        destination = null;
                        reply("saved");
                    } else if (message.startsWith("data:") && message.length() <= 350000) {
                        destination.write(Base64.decode(message.substring(5), Base64.NO_WRAP));
                        reply("next");
                    } else {
                        throw new IOException();
                    }
                } catch (IOException | RuntimeException e) {
                    closeFile();
                    reply("failed");
                }
            });
        }
    }

    private void closeFile() {
        try {
            if (destination != null) destination.close();
        } catch (IOException ignored) {}
        destination = null;
    }

    @Override protected void onActivityResult(int code, int result, Intent intent) {
        super.onActivityResult(code, result, intent);
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == OPEN && chooser != null) {
            chooser.onReceiveValue(uri == null ? null : new Uri[] {uri});
            chooser = null;
        } else if (code == SAVE && saving) {
            if (uri == null) {
                reply("cancel");
                return;
            }
            Uri target = uri;
            writes.execute(() -> {
                try {
                    destination = getContentResolver().openOutputStream(target, "wt");
                    if (destination == null) throw new IOException();
                    reply("next");
                } catch (IOException | RuntimeException e) {
                    reply("failed");
                }
            });
        }
    }

    private void notifyUser(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION |
            View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    @Override public void onBackPressed() {
        game.evaluateJavascript("(() => { const d=document.querySelector('#flightFrame')?.contentDocument || document;" +
            "const b = d.querySelector('#sheet[open] #dismiss') || d.querySelector('#hud:not([hidden]) #pause:not([hidden])') || " +
            "d.querySelector('#hud:not([hidden]) [data-act=exit]') || document.querySelector('#modal[open] form button,#leaveFlight');" +
            "if (b) { b.click(); return true; } if(location.hash && location.hash!=='#Home'){location.hash='Home';return true;} return false; })()", handled -> {
                if (!"true".equals(handled)) finish();
            });
    }

    @Override protected void onPause() {
        game.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        game.onResume();
    }

    @Override protected void onDestroy() {
        if (chooser != null) chooser.onReceiveValue(null);
        if (files != null) files.close();
        writes.execute(this::closeFile);
        writes.shutdown();
        ((ViewGroup) game.getParent()).removeView(game);
        game.destroy();
        super.onDestroy();
    }
}
