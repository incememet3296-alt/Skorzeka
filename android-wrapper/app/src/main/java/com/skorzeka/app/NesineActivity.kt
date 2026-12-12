package com.skorzeka.app

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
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

class NesineActivity : Activity() {
    private lateinit var webView: WebView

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
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    // Keep Nesine navigation inside this WebView; never launch external app schemes.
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
        val transfer = Button(this).apply {
            text = "Kuponu aktar"
            setOnClickListener { captureVisiblePageText() }
        }
        val close = Button(this).apply {
            text = "Kapat"
            setOnClickListener { finish() }
        }
        bar.addView(back)
        bar.addView(title)
        bar.addView(transfer)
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

    private fun captureVisiblePageText() {
        webView.evaluateJavascript(
            """
            (function() {
              const visible = (el) => {
                const style = window.getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return style.display !== 'none' && style.visibility !== 'hidden' &&
                  rect.width > 0 && rect.height > 0;
              };
              const selectors = [
                '[class*="kupon" i]', '[id*="kupon" i]',
                '[class*="coupon" i]', '[id*="coupon" i]',
                '[class*="betslip" i]', '[id*="betslip" i]',
                '[class*="bet-slip" i]', '[id*="bet-slip" i]',
                '[aria-label*="kupon" i]', '[data-testid*="coupon" i]',
                '[data-testid*="bet-slip" i]'
              ].join(',');
              const candidates = Array.from(document.querySelectorAll(selectors))
                .filter(visible)
                .map(el => (el.innerText || '').trim())
                .filter(text => text.length > 40 && text.length < 30000 &&
                  /(oran|mac sonucu|gol|kupon|misli)/i.test(text))
                .sort((a, b) => b.length - a.length);
              if (candidates.length) return candidates[0];
              return document.body ? document.body.innerText : '';
            })()
            """.trimIndent()
        ) { raw ->
            val text = try {
                org.json.JSONTokener(raw ?: "\"\"").nextValue() as? String ?: ""
            } catch (_: Exception) {
                ""
            }
            if (text.isBlank()) {
                Toast.makeText(this, "Sayfada aktarılabilir metin bulunamadı.", Toast.LENGTH_LONG).show()
                return@evaluateJavascript
            }
            getSharedPreferences("skorze_bridge", MODE_PRIVATE)
                .edit()
                .putString("pending_nesine_coupon_text", text.take(80000))
                .apply()
            Toast.makeText(this, "Kupon içeriği SKORZE AI'ye aktarıldı.", Toast.LENGTH_SHORT).show()
            finish()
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
