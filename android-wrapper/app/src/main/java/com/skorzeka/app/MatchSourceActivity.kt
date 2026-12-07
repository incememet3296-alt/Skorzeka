package com.skorzeka.app

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

class MatchSourceActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var analyzeButton: Button
    private var sourceName: String = "Maç kaynağı"

    private fun isAllowedSourceHost(host: String?): Boolean {
        val value = (host ?: "").lowercase()
        return value == "sofascore.com" || value.endsWith(".sofascore.com") ||
            value == "fotmob.com" || value.endsWith(".fotmob.com") ||
            value == "flashscore.com" || value.endsWith(".flashscore.com") ||
            value == "flashscore.com.tr" || value.endsWith(".flashscore.com.tr")
    }

    private fun sourceUrl(source: String): String = when (source.lowercase()) {
        "sofascore" -> "https://www.sofascore.com/"
        "fotmob" -> "https://www.fotmob.com/"
        "flashscore" -> "https://www.flashscore.com.tr/"
        else -> "https://www.sofascore.com/"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        sourceName = intent.getStringExtra("source") ?: "Maç kaynağı"
        window.statusBarColor = Color.rgb(8, 17, 31)
        window.navigationBarColor = Color.rgb(8, 17, 31)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(8, 17, 31))
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(8, 4, 8, 4)
        }
        val back = Button(this).apply {
            text = "Geri"
            setOnClickListener { if (webView.canGoBack()) webView.goBack() else finish() }
        }
        val title = TextView(this).apply {
            text = sourceName
            setTextColor(Color.WHITE)
            textSize = 16f
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        val close = Button(this).apply { text = "Kapat"; setOnClickListener { finish() } }
        bar.addView(back)
        bar.addView(title)
        bar.addView(close)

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
                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    analyzeButton.visibility = android.view.View.GONE
                    if (!isAllowedSourceHost(android.net.Uri.parse(url ?: "").host)) {
                        view?.removeJavascriptInterface("SkorzePageBridge")
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (isAllowedSourceHost(android.net.Uri.parse(url ?: "").host)) {
                        view?.addJavascriptInterface(PageBridge(), "SkorzePageBridge")
                        analyzeButton.visibility = android.view.View.VISIBLE
                        analyzeButton.isEnabled = true
                        analyzeButton.text = "⚡ Bu maçı analiz et"
                    } else {
                        view?.removeJavascriptInterface("SkorzePageBridge")
                        analyzeButton.visibility = android.view.View.GONE
                    }
                }
            }
        }

        analyzeButton = Button(this).apply {
            text = "⚡ Bu maçı analiz et"
            isAllCaps = false
            textSize = 14f
            setTextColor(Color.WHITE)
            setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(0, 117, 111)))
            elevation = 14f
            visibility = android.view.View.GONE
            setOnClickListener { captureCurrentPage() }
        }

        val pageFrame = FrameLayout(this)
        pageFrame.addView(webView, FrameLayout.LayoutParams(-1, -1))
        val buttonParams = FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.END).apply {
            val margin = (16 * resources.displayMetrics.density).toInt()
            setMargins(margin, margin, margin, margin + (8 * resources.displayMetrics.density).toInt())
        }
        pageFrame.addView(analyzeButton, buttonParams)

        root.addView(bar, LinearLayout.LayoutParams(-1, -2))
        root.addView(pageFrame, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)

        if (savedInstanceState == null) webView.loadUrl(sourceUrl(sourceName)) else webView.restoreState(savedInstanceState)
    }

    private fun captureCurrentPage() {
        if (!::webView.isInitialized || !::analyzeButton.isInitialized) return
        analyzeButton.isEnabled = false
        analyzeButton.text = "Veriler okunuyor..."
        val script = """
            (function() {
              var payload = {
                source: ${org.json.JSONObject.quote(sourceName)},
                title: document.title || '',
                url: location.href,
                captured_at: new Date().toISOString(),
                headings: Array.from(document.querySelectorAll('h1,h2,[role="heading"]'))
                  .map(function(n){ return (n.innerText || n.textContent || '').trim(); })
                  .filter(Boolean).slice(0, 40),
                json_ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
                  .map(function(n){ return n.textContent || ''; }).slice(0, 12),
                text: ((document.body && (document.body.innerText || document.body.textContent)) || '')
                  .slice(0, 60000)
              };
              if (window.SkorzePageBridge && window.SkorzePageBridge.sendPage) {
                window.SkorzePageBridge.sendPage(JSON.stringify(payload));
                return 'sent';
              }
              return 'bridge_missing';
            })();
        """.trimIndent()
        webView.evaluateJavascript(script) { result ->
            if (result?.contains("bridge_missing") == true) {
                analyzeButton.isEnabled = true
                analyzeButton.text = "⚡ Bu maçı analiz et"
                Toast.makeText(this, "Sayfa henüz hazır değil. Birkaç saniye sonra tekrar dene.", Toast.LENGTH_LONG).show()
            }
        }
    }

    inner class PageBridge {
        @JavascriptInterface
        fun sendPage(payload: String) {
            runOnUiThread {
                try {
                    getSharedPreferences("skorze_bridge", MODE_PRIVATE).edit()
                        .putString("pending_external_match_page", payload.take(70000)).apply()
                    Toast.makeText(this@MatchSourceActivity, "Maç sayfası SKORZE AI'ye aktarılıyor.", Toast.LENGTH_SHORT).show()
                    finish()
                } catch (error: Exception) {
                    analyzeButton.isEnabled = true
                    analyzeButton.text = "⚡ Bu maçı analiz et"
                    Toast.makeText(this@MatchSourceActivity, "Aktarım başarısız: " + (error.message ?: "Hata"), Toast.LENGTH_LONG).show()
                }
            }
        }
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
        webView.destroy()
        super.onDestroy()
    }
}
