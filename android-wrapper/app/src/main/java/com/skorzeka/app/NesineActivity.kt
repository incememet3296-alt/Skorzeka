package com.skorzeka.app

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class NesineActivity : Activity() {
    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(8, 17, 31)
        window.navigationBarColor = Color.rgb(8, 17, 31)
        CookieManager.getInstance().setAcceptCookie(true)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.rgb(8, 17, 31)) }
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(8, 4, 8, 4) }
        val back = Button(this).apply { text = "Geri"; setOnClickListener { if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else finish() } }
        val title = TextView(this).apply { text = "Nesine"; setTextColor(Color.WHITE); textSize = 18f; gravity = Gravity.CENTER; layoutParams = LinearLayout.LayoutParams(0, -2, 1f) }
        val close = Button(this).apply { text = "Kapat"; setOnClickListener { finish() } }
        bar.addView(back)
        bar.addView(title)
        bar.addView(close)

        root.addView(bar, LinearLayout.LayoutParams(-1, -2))
        root.addView(webView, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        if (savedInstanceState == null) webView.loadUrl("https://www.nesine.com/") else webView.restoreState(savedInstanceState)
    }

    override fun onSaveInstanceState(outState: Bundle) { webView.saveState(outState); super.onSaveInstanceState(outState) }
    @Deprecated("Deprecated in Android 13; retained for back navigation compatibility")
    override fun onBackPressed() { if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else finish() }
    override fun onDestroy() { if (::webView.isInitialized) webView.destroy(); super.onDestroy() }
}