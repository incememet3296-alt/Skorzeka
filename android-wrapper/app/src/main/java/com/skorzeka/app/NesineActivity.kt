package com.skorzeka.app

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.net.Uri
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

class NesineActivity : Activity() {
    private lateinit var webView: WebView
    private val captureHandler = Handler(Looper.getMainLooper())
    private var lastSnapshotHash: Int? = null
    private val captureLoop = object : Runnable {
        override fun run() {
            if (::webView.isInitialized && !isFinishing) captureVisiblePageText()
            captureHandler.postDelayed(this, 5_000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(8, 17, 31)
        window.navigationBarColor = Color.rgb(8, 17, 31)
        CookieManager.getInstance().setAcceptCookie(true)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadsImagesAutomatically = true
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(false)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    captureVisiblePageText()
                }

                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    return when (uri.scheme?.lowercase()) {
                        "https", "http" -> false
                        else -> {
                            Toast.makeText(this@NesineActivity, "Nesine bağlantısı uygulama içinde tutuldu.", Toast.LENGTH_SHORT).show()
                            true
                        }
                    }
                }
                @Deprecated("Deprecated for API compatibility")
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                    val uri = runCatching { Uri.parse(url ?: "") }.getOrNull() ?: return true
                    return uri.scheme?.lowercase() !in listOf("https", "http")
                }
            }
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(8, 17, 31))
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(6, 4, 6, 4)
        }
        val back = Button(this).apply {
            text = "Geri"
            setOnClickListener { if (webView.canGoBack()) webView.goBack() else finish() }
        }
        val title = TextView(this).apply {
            text = "Nesine"
            setTextColor(Color.WHITE)
            textSize = 17f
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        val capture = Button(this).apply {
            text = "Veriyi yakala"
            setOnClickListener { captureVisiblePageText(true) }
        }
        val close = Button(this).apply {
            text = "Kapat"
            setOnClickListener { finish() }
        }
        bar.addView(back)
        bar.addView(title)
        bar.addView(capture)
        bar.addView(close)

        root.addView(bar, LinearLayout.LayoutParams(-1, -2))
        root.addView(webView, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)

        if (savedInstanceState == null) {
            webView.loadUrl("https://www.nesine.com/")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    private fun captureVisiblePageText(showToast: Boolean = false, retry: Int = 0) {
        if (!::webView.isInitialized || isFinishing) return
        // Use a newline regex rather than an escaped "\\n" string. The old
        // split treated the entire page as one line; a single account-menu
        // word such as "bakiye" then caused the whole page to be discarded.
        val script = """
            (function() {
              const root = document.body || document.documentElement;
              const raw = String((root && (root.innerText || root.textContent)) || '');
              const lines = raw.replace(/\\r/g, '').split(/\\n+/);
              const safeLines = lines.filter(line =>
                !/^\\s*(bakiye|hesap bakiyesi|para yatırma|para çekme|ad soyad|e-posta|telefon|tc kimlik|üyelik no)\\s*[:：]/i.test(line)
              );
              const text = safeLines.join('\\n')
                .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, '[e-posta gizlendi]')
                .replace(/(?:\\+?90|0)?5\\d{9}/g, '[telefon gizlendi]')
                .trim().slice(0, 12000);
              return JSON.stringify({
                url: String(location.href || ''),
                title: String(document.title || ''),
                text: text,
                capturedAt: new Date().toISOString()
              });
            })();
        """.trimIndent()
        webView.evaluateJavascript(script) { encoded ->
            try {
                val decoded = JSONTokener(encoded ?: "null").nextValue() as? String
                if (decoded.isNullOrBlank()) {
                    if (retry < 4) {
                        captureHandler.postDelayed({ captureVisiblePageText(showToast, retry + 1) }, 700L)
                    } else if (showToast) {
                        Toast.makeText(this, "Sayfa henüz yükleniyor veya okunabilir metin sunmuyor. Birkaç saniye sonra tekrar dene.", Toast.LENGTH_LONG).show()
                    }
                    return@evaluateJavascript
                }
                val snapshot = JSONObject(decoded)
                val pageText = snapshot.optString("text").trim()
                if (pageText.isBlank()) {
                    if (retry < 4) {
                        captureHandler.postDelayed({ captureVisiblePageText(showToast, retry + 1) }, 700L)
                    } else if (showToast) {
                        Toast.makeText(this, "Sayfa açıldı ancak metin alanı boş. Sanal Futbol listesini ekranda açıp tekrar dene.", Toast.LENGTH_LONG).show()
                    }
                    return@evaluateJavascript
                }
                val signature = (snapshot.optString("url") + "|" + pageText).hashCode()
                if (signature == lastSnapshotHash) {
                    if (showToast) Toast.makeText(this, "Sayfa verisi zaten kayıtlı; yeni değişiklik yok.", Toast.LENGTH_SHORT).show()
                    return@evaluateJavascript
                }
                lastSnapshotHash = signature
                val prefs = getSharedPreferences("skorze_nesine_capture", MODE_PRIVATE)
                val history = runCatching { JSONArray(prefs.getString("snapshots", "[]") ?: "[]") }.getOrDefault(JSONArray())
                history.put(snapshot)
                while (history.length() > 40) history.remove(0)
                prefs.edit()
                    .putString("latest_snapshot", snapshot.toString())
                    .putString("snapshots", history.toString())
                    .putLong("last_capture_ms", System.currentTimeMillis())
                    .apply()
                if (showToast) Toast.makeText(this, "Sayfa metni yakalandı ve telefona kaydedildi.", Toast.LENGTH_LONG).show()
            } catch (_: Exception) {
                if (retry < 4) {
                    captureHandler.postDelayed({ captureVisiblePageText(showToast, retry + 1) }, 700L)
                } else if (showToast) {
                    Toast.makeText(this, "Sayfa metni çözümlenemedi. Sayfayı yenileyip tekrar dene.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        captureHandler.removeCallbacks(captureLoop)
        captureHandler.post(captureLoop)
    }

    override fun onPause() {
        captureHandler.removeCallbacks(captureLoop)
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Deprecated in Android 13; retained for back navigation compatibility")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else finish()
    }

    override fun onDestroy() {
        captureHandler.removeCallbacks(captureLoop)
        webView.destroy()
        super.onDestroy()
    }
}
