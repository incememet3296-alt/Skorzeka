package com.skorzeka.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import androidx.webkit.WebViewAssetLoader

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader

    inner class SkorzeBridge {
        @JavascriptInterface
        fun openNesine() {
            runOnUiThread {
                try {
                    startActivity(Intent(this@MainActivity, NesineActivity::class.java))
                } catch (error: Exception) {
                    android.widget.Toast.makeText(this@MainActivity, "Nesine açılamadı: " + (error.message ?: "Bilinmeyen hata"), android.widget.Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun openMatchSource(source: String) {
            runOnUiThread {
                try {
                    startActivity(Intent(this@MainActivity, MatchSourceActivity::class.java).putExtra("source", source))
                } catch (error: Exception) {
                    android.widget.Toast.makeText(this@MainActivity, "Kaynak açılamadı: " + (error.message ?: "Bilinmeyen hata"), android.widget.Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = android.graphics.Color.rgb(8, 17, 31)
        window.navigationBarColor = android.graphics.Color.rgb(8, 17, 31)

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(android.graphics.Color.rgb(8, 17, 31))
        }

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadsImagesAutomatically = true
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                private fun isLocalApp(url: android.net.Uri?): Boolean =
                    url?.scheme == "https" && url.host == "appassets.androidplatform.net"

                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?) =
                    request?.url?.let { assetLoader.shouldInterceptRequest(it) }

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    if (isLocalApp(android.net.Uri.parse(url))) view?.addJavascriptInterface(SkorzeBridge(), "SkorzeAndroid")
                    else view?.removeJavascriptInterface("SkorzeAndroid")
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    if (isLocalApp(android.net.Uri.parse(url))) view?.addJavascriptInterface(SkorzeBridge(), "SkorzeAndroid")
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    if (isLocalApp(uri)) return false
                    if (uri.scheme == "https" || uri.scheme == "http") {
                        try { startActivity(Intent(Intent.ACTION_VIEW, uri)) } catch (_: Exception) {}
                        return true
                    }
                    return true
                }
            }
        }

        webView.addJavascriptInterface(SkorzeBridge(), "SkorzeAndroid")
        root.addView(webView, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        if (savedInstanceState == null) {
            webView.loadUrl("https://appassets.androidplatform.net/assets/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onResume() {
        super.onResume()
        if (!::webView.isInitialized) return
        val prefs = getSharedPreferences("skorze_bridge", MODE_PRIVATE)
        val couponText = prefs.getString("pending_nesine_coupon_text", null)
        val sourcePage = prefs.getString("pending_external_match_page", null)
        if (couponText == null && sourcePage == null) return
        prefs.edit().remove("pending_nesine_coupon_text").remove("pending_external_match_page").apply()
        webView.post {
            if (couponText != null) {
                val quoted = org.json.JSONObject.quote(couponText)
                webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('skorze:nesine-coupon',{detail:$quoted}));", null)
            }
            if (sourcePage != null) {
                val quoted = org.json.JSONObject.quote(sourcePage)
                webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('skorze:external-match-page',{detail:$quoted}));", null)
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) { webView.saveState(outState); super.onSaveInstanceState(outState) }
    @Deprecated("Deprecated in Android 13; retained for back navigation compatibility")
    override fun onBackPressed() { if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed() }
    override fun onDestroy() { if (::webView.isInitialized) webView.destroy(); super.onDestroy() }
}