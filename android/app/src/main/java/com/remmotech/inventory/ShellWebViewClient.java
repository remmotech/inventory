package com.remmotech.inventory;

import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.WebViewListener;

import java.util.List;

/**
 * When the website doesn't load, show the app's own friendly page (offline.html, built into
 * the app) instead of a dead end:
 *   - no connection                  → "No connection", retries by itself when it's back
 *   - the server answers 500 or more → "The server has a problem", Try again
 *   - the server sends the app to an address it can't open (e.g. "localhost" when the server's
 *     settings are broken)           → same friendly page
 * Smaller errors (404 and the like) keep the server's own page.
 */
public class ShellWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;

    public ShellWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    private String serverUrl() {
        String url = bridge.getServerUrl();
        return url != null ? url : "";
    }

    private void showProblem(WebView view, String reason, int code, String failedUrl) {
        String server = serverUrl();
        if (server.isEmpty()) {
            return;
        }
        // Retry the page that failed only if it's on our own server.
        String from = failedUrl != null && sameHost(failedUrl, server) ? failedUrl : server;
        String page = bridge.getLocalUrl() + "/offline.html"
                + "?reason=" + Uri.encode(reason)
                + "&code=" + code
                + "&server=" + Uri.encode(server)
                + "&from=" + Uri.encode(from);
        view.loadUrl(page);
    }

    private static boolean sameHost(String a, String b) {
        String ha = Uri.parse(a).getHost();
        String hb = Uri.parse(b).getHost();
        return ha != null && ha.equalsIgnoreCase(hb);
    }

    private boolean isOwnPage(Uri url) {
        String local = Uri.parse(bridge.getLocalUrl()).getHost();
        return local != null && local.equalsIgnoreCase(url.getHost());
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();

        // Sent to the app's own built-in address (or plain-http localhost) while it has a
        // server: the server's settings are broken. Don't land on an empty page.
        if (request.isForMainFrame() && !serverUrl().isEmpty()
                && ("localhost".equalsIgnoreCase(url.getHost()) || "127.0.0.1".equals(url.getHost()))
                && !(isOwnPage(url) && url.getPath() != null && url.getPath().endsWith("/offline.html"))) {
            showProblem(view, "redirect", 0, serverUrl());
            return true;
        }

        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        notifyListenersError(view);

        if (request.isForMainFrame()) {
            showProblem(view, "offline", error != null ? error.getErrorCode() : 0, request.getUrl().toString());
        }
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        List<WebViewListener> listeners = bridge.getWebViewListeners();
        if (listeners != null) {
            for (WebViewListener l : listeners) {
                l.onReceivedHttpError(view);
            }
        }

        int status = errorResponse != null ? errorResponse.getStatusCode() : 0;

        // Only real server failures; a 404 or 403 page from the server is fine to show.
        if (request.isForMainFrame() && status >= 500) {
            showProblem(view, "server", status, request.getUrl().toString());
        }
    }

    private void notifyListenersError(WebView view) {
        List<WebViewListener> listeners = bridge.getWebViewListeners();
        if (listeners != null) {
            for (WebViewListener l : listeners) {
                l.onReceivedError(view);
            }
        }
    }
}
