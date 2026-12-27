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
            addJavascriptInterface(PageBridge(), "SkorzePageBridge")
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    analyzeButton.visibility = android.view.View.GONE
                    // Keep bridge attached across SPA navigation; callback validates URL.
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (isAllowedSourceHost(android.net.Uri.parse(url ?: "").host)) {
                        analyzeButton.visibility = android.view.View.VISIBLE
                        analyzeButton.isEnabled = true
                        analyzeButton.text = "⚡ Bu maçı analiz et"
                        installAutoCapture()
                    } else {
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

    private fun installAutoCapture() {
        val sourceLiteral = org.json.JSONObject.quote(sourceName)
        val script = """
            (function() {
              if (window.__skorzeAutoCaptureInstalled) return 'already_installed';
              window.__skorzeAutoCaptureInstalled = true;
              var lastUrl = '';
              var timer = null;
              var lastObservedUrl = location.href;
              function isMatchDetail() {
                try {
                  var path = new URL(location.href).pathname;
                  return /\\/(mac|match|matches|game|event)\\//i.test(path);
                } catch (_) { return false; }
              }
              function captureVisibleMatch() {
                if (!isMatchDetail() || !document.body || !window.SkorzePageBridge) return;
                var url = location.href;
                if (lastUrl === url) return;
                var title = document.title || '';
                var headings = Array.from(document.querySelectorAll('h1,h2,h3,[role="heading"]'))
                  .map(function(n){ return (n.innerText || n.textContent || '').trim(); })
                  .filter(Boolean).slice(0, 50);
                var visibleText = (document.body.innerText || document.body.textContent || '').trim();
                if (visibleText.length < 80) return;
                var candidates = [title].concat(headings).concat(visibleText.split(/\\r?\\n/).slice(0, 30));
                var hasTeams = candidates.some(function(value) {
                  return /.{2,65}\\s+(?:vs?\\.?|versus|[-–—])\\s+.{2,65}/i.test(value || '');
                });
                if (!hasTeams) return;
                var payload = {
                  source: $sourceLiteral,
                  title: title,
                  url: url,
                  captured_at: new Date().toISOString(),
                  headings: headings,
                  stat_rows: Array.from(document.querySelectorAll('[role="row"],[data-testid*="stat"],[class*="stat"]'))
                    .map(function(n){ return (n.innerText || n.textContent || '').trim(); })
                    .filter(function(t){ return t.length > 2 && t.length < 500; }).slice(0, 120),
                  json_ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
                    .map(function(n){ return n.textContent || ''; }).slice(0, 12),
                  text: visibleText.slice(0, 60000)
                };
                lastUrl = url;
                window.SkorzePageBridge.sendPage(JSON.stringify(payload));
              }
              function scheduleCapture() {
                if (timer) clearTimeout(timer);
                timer = setTimeout(captureVisibleMatch, 1600);
              }
              try {
                new MutationObserver(scheduleCapture).observe(document.documentElement, {
                  childList: true, subtree: true, characterData: true
                });
              } catch (_) {}
              setInterval(function() {
                if (location.href !== lastObservedUrl) {
                  lastObservedUrl = location.href;
                  lastUrl = '';
                  scheduleCapture();
                }
              }, 700);
              scheduleCapture();
              return 'watching';
            })();
        """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    private fun captureCurrentPage() {
        if (!::webView.isInitialized || !::analyzeButton.isInitialized) return
        analyzeButton.isEnabled = false
        analyzeButton.text = "Veriler okunuyor..."
        val script = """
            (function() {
              if (document.readyState === 'loading' || !document.body) return 'page_not_ready';
              if (!/^https:\/\//i.test(location.href)) return 'unsupported_url';
              var visibleText = (document.body.innerText || document.body.textContent || '').trim();
              if (visibleText.length < 30) return 'content_not_ready';
              var payload = {
                source: ${org.json.JSONObject.quote(sourceName)},
                title: document.title || '',
                url: location.href,
                captured_at: new Date().toISOString(),
                headings: Array.from(document.querySelectorAll('h1,h2,h3,[role="heading"]'))
                  .map(function(n){ return (n.innerText || n.textContent || '').trim(); })
                  .filter(Boolean).slice(0, 50),
                stat_rows: Array.from(document.querySelectorAll('[role="row"],[data-testid*="stat"],[class*="stat"]'))
                  .map(function(n){ return (n.innerText || n.textContent || '').trim(); })
                  .filter(function(t){ return t.length > 2 && t.length < 500; }).slice(0, 120),
                json_ld: Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
                  .map(function(n){ return n.textContent || ''; }).slice(0, 12),
                text: visibleText.slice(0, 60000)
              };
              if (window.SkorzePageBridge && window.SkorzePageBridge.sendPage) {
                window.SkorzePageBridge.sendPage(JSON.stringify(payload));
                return 'sent';
              }
              return 'bridge_missing';
            })();
        """.trimIndent()
        webView.evaluateJavascript(script) { result ->
            val value = result?.trim('"')
            if (value != "sent") {
                analyzeButton.isEnabled = true
                analyzeButton.text = "⚡ Bu maçı analiz et"
                val message = when (value) {
                    "bridge_missing" -> "Aktarım bağlantısı kurulamadı. Sayfayı yenileyip tekrar dene."
                    "page_not_ready", "content_not_ready" -> "Maç verileri henüz yüklenmedi. Birkaç saniye sonra tekrar dene."
                    "unsupported_url" -> "Bu sayfa desteklenen güvenli kaynaklardan değil."
                    else -> "Sayfa verileri okunamadı. Sayfayı yenileyip tekrar dene."
                }
                Toast.makeText(this, message, Toast.LENGTH_LONG).show()
            }
        }
    }

    inner class PageBridge {
        @JavascriptInterface
        fun sendPage(payload: String) {
            if (!isAllowedSourceHost(android.net.Uri.parse(webView.url ?: "").host)) return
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
