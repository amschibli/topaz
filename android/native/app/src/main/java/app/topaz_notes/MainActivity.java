package app.topaz_notes;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;

/** The only window of the app. It shows the page of Topaz, whose server runs in the page itself (android/src). */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FilesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        final Disk disk;
        try {
            disk = new Disk(FilesPlugin.folder(this));
        } catch (IOException e) {
            throw new IllegalStateException("There is no place for the notes", e);
        }
        final Uri local = Uri.parse(bridge.getLocalUrl());
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"GET".equals(request.getMethod())
                    || !String.valueOf(local.getScheme()).equals(url.getScheme())
                    || !String.valueOf(local.getHost()).equals(url.getHost())
                    || local.getPort() != url.getPort()
                    || !"/api/attachment".equals(url.getPath())) return super.shouldInterceptRequest(view, request);
                String range = null;
                if (request.getRequestHeaders() != null) {
                    for (java.util.Map.Entry<String, String> e : request.getRequestHeaders().entrySet()) {
                        if ("range".equalsIgnoreCase(e.getKey())) { range = e.getValue(); break; }
                    }
                }
                Attachments.Answer a = Attachments.answer(disk, url.getQueryParameter("path"), range);
                return new WebResourceResponse(a.type, null, a.status, a.reason, a.headers, a.body);
            }
        });

        // Back goes to the page before, and at the first one to the start screen. The app stays open, so nothing has to load again.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView view = bridge.getWebView();
                if (view.canGoBack()) view.goBack();
                else moveTaskToBack(true);
            }
        });
    }
}
