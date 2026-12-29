package com.example.anatomyapp

import android.annotation.SuppressLint
import android.graphics.Color
import android.content.Intent
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.webkit.JavascriptInterface
import java.util.Locale
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var appUpdater: AppUpdater? = null

    inner class TtsBridge {
        @JavascriptInterface
        fun speak(text: String) {
            val safe = text.take(400)
            runOnUiThread {
                tts?.stop()
                tts?.speak(safe, TextToSpeech.QUEUE_FLUSH, null, "atlas_tts")
            }
        }
    }

    private var customViewCleanup: (() -> Unit)? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.US
                tts?.setSpeechRate(0.92f)
            }
        }

        window.statusBarColor = Color.parseColor("#000000")
        window.navigationBarColor = Color.parseColor("#000000")
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
            val disp = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) display else @Suppress("DEPRECATION") windowManager.defaultDisplay
            disp?.supportedModes
                ?.filter { it.physicalWidth == disp.mode.physicalWidth && it.physicalHeight == disp.mode.physicalHeight }
                ?.maxByOrNull { it.refreshRate }
                ?.let { best -> window.attributes = window.attributes.apply { preferredDisplayModeId = best.modeId } }
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/") { rawPath ->
                val path = rawPath.trimStart('/').ifEmpty { "index.html" }
                if (path.split('/').any { it == ".." }) return@addPathHandler null
                try {
                    val (stream, mime) = if (path.endsWith(".gz")) {
                        val raw = assets.open("viewer/${path.removeSuffix(".gz")}").use { it.readBytes() }
                        val baos = ByteArrayOutputStream()
                        GZIPOutputStream(baos).use { it.write(raw) }
                        Pair(ByteArrayInputStream(baos.toByteArray()), "application/gzip")
                    } else {
                        val m = when {
                            path.endsWith(".html") -> "text/html"
                            path.endsWith(".js") || path.endsWith(".mjs") -> "application/javascript"
                            path.endsWith(".css") -> "text/css"
                            path.endsWith(".json") -> "application/json"
                            path.endsWith(".svg") -> "image/svg+xml"
                            path.endsWith(".png") -> "image/png"
                            path.endsWith(".jpg") || path.endsWith(".jpeg") -> "image/jpeg"
                            path.endsWith(".wasm") -> "application/wasm"
                            path.endsWith(".glb") -> "model/gltf-binary"
                            path.endsWith(".gltf") -> "model/gltf+json"
                            path.endsWith(".mp4") -> "video/mp4"
                            else -> "application/octet-stream"
                        }
                        Pair(assets.open("viewer/$path"), m)
                    }
                    val encoding = if (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg")) "UTF-8" else null
                    val headers = mutableMapOf("Access-Control-Allow-Origin" to "*")
                    if (mime == "video/mp4") { headers["Accept-Ranges"] = "bytes" }
                    WebResourceResponse(
                        mime,
                        encoding,
                        200,
                        "OK",
                        headers,
                        stream
                    )
                } catch (e: Exception) {
                    null
                }
            }
            .build()

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#000000"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val customViewContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }
        var customView: View? = null
        var customViewCallback: WebChromeClient.CustomViewCallback? = null

        val hideCustomFullscreen = {
            customView?.let { v ->
                customViewContainer.removeView(v)
                customView = null
            }
            customViewContainer.visibility = View.GONE
            webView.visibility = View.VISIBLE
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
            customViewCallback?.onCustomViewHidden()
            customViewCallback = null
        }
        customViewCleanup = hideCustomFullscreen

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#000000"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                mediaPlaybackRequiresUserGesture = false
                loadWithOverviewMode = true
                useWideViewPort = true
                builtInZoomControls = false
                displayZoomControls = false
                cacheMode = WebSettings.LOAD_DEFAULT
            }
            addJavascriptInterface(TtsBridge(), "AndroidTTS")
            appUpdater = AppUpdater(this@MainActivity, this)
            addJavascriptInterface(appUpdater!!, "AnatomiaUpdater")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    if (uri.scheme == "https" && uri.host == "github.com") {
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                        return true
                    }
                    return false
                }
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    if (view == null) return
                    if (customView != null) {
                        callback?.onCustomViewHidden()
                        return
                    }
                    customView = view
                    customViewCallback = callback
                    webView.visibility = View.GONE
                    customViewContainer.addView(
                        view,
                        FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    )
                    customViewContainer.visibility = View.VISIBLE
                    @Suppress("DEPRECATION")
                    window.decorView.systemUiVisibility = (
                        View.SYSTEM_UI_FLAG_FULLSCREEN or
                        View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    )
                }

                override fun onHideCustomView() {
                    hideCustomFullscreen()
                }
            }
        }

        root.addView(webView)
        root.addView(customViewContainer)
        setContentView(root)

        webView.loadUrl("https://appassets.androidplatform.net/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customView != null) {
                    hideCustomFullscreen()
                } else if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onResume() { super.onResume(); webView.onResume() }
    override fun onPause() { tts?.stop(); webView.onPause(); super.onPause() }
    override fun onDestroy() {
        appUpdater?.shutdown()
        appUpdater = null
        customViewCleanup?.invoke()
        customViewCleanup = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        webView.destroy()
        super.onDestroy()
    }
}
