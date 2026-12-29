package com.example.anatomyapp

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native WebView bridge (`window.AnatomiaUpdater`) that checks GitHub Releases
 * for newer APK versions, streams the APK to app-scoped storage, and launches
 * Android's package installer via FileProvider.
 */
class AppUpdater(
    context: Context,
    webView: WebView
) {
    private val appContext = context.applicationContext
    private val webViewRef = WeakReference(webView)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()
    private val checking = AtomicBoolean(false)
    private val downloading = AtomicBoolean(false)

    @Volatile
    private var pendingApkFile: File? = null

    @Volatile
    private var destroyed = false

    companion object {
        private const val LATEST_RELEASE_API =
            "https://api.github.com/repos/Rynozz/Anatomia/releases/latest"
        private const val MAX_REDIRECTS = 6
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 30_000
        private const val PROGRESS_INTERVAL_MS = 120L

        private val ALLOWED_DOWNLOAD_HOSTS = setOf(
            "github.com",
            "api.github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com",
            "github-releases.githubusercontent.com"
        )
    }

    @JavascriptInterface
    fun getCurrentVersion(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun checkForUpdate() {
        if (destroyed || !checking.compareAndSet(false, true)) return
        executor.execute {
            try {
                val jsonText = fetchLatestReleaseJson()
                val obj = JSONObject(jsonText)
                val tagName = obj.optString("tag_name", "").trim()
                val body = obj.optString("body", "").trim()
                val assets = obj.optJSONArray("assets")

                var apkUrl = ""
                var apkName = ""
                var apkSize = 0L
                if (assets != null) {
                    for (i in 0 until assets.length()) {
                        val asset = assets.optJSONObject(i) ?: continue
                        val name = asset.optString("name", "")
                        if (name.endsWith(".apk", ignoreCase = true)) {
                            apkUrl = asset.optString("browser_download_url", "")
                            apkName = name
                            apkSize = asset.optLong("size", 0L)
                            break
                        }
                    }
                }

                val currentVersion = BuildConfig.VERSION_NAME
                val hasAsset = apkUrl.startsWith("https://") && apkName.isNotEmpty()
                val isNewer = hasAsset && compareVersions(tagName, currentVersion) > 0

                val payload = JSONObject().apply {
                    put("ok", true)
                    put("currentVersion", currentVersion)
                    put("latestVersion", tagName.ifEmpty { currentVersion })
                    put("updateAvailable", isNewer)
                    put("releaseNotes", body)
                    put("apkUrl", apkUrl)
                    put("apkName", apkName)
                    put("apkSize", apkSize)
                    put("htmlUrl", obj.optString("html_url", "https://github.com/Rynozz/Anatomia/releases/latest"))
                }
                dispatchJs("window.__onAnatomiaUpdateCheck", payload)
            } catch (e: Exception) {
                val payload = JSONObject().apply {
                    put("ok", false)
                    put("currentVersion", BuildConfig.VERSION_NAME)
                    put("updateAvailable", false)
                    put("error", e.message ?: "Unable to check for updates")
                }
                dispatchJs("window.__onAnatomiaUpdateCheck", payload)
            } finally {
                checking.set(false)
            }
        }
    }

    @JavascriptInterface
    fun downloadAndInstall(apkUrl: String, fileName: String) {
        if (destroyed) return
        val safeUrl = apkUrl.trim()
        if (!isAllowedDownloadUrl(safeUrl)) {
            emitProgress(0, 0L, 0L, "error", "Untrusted download URL")
            return
        }

        val safeName = sanitizeApkFileName(fileName)
        val updatesDir = getUpdatesDir()
        if (updatesDir == null) {
            emitProgress(0, 0L, 0L, "error", "Unable to access update storage")
            return
        }

        // If the exact APK already finished downloading (e.g., returning from Settings permission), install it directly.
        val existing = pendingApkFile
        if (existing != null && existing.name == safeName && existing.exists() && existing.length() > 0L) {
            launchInstallerOrRequestPermission(existing)
            return
        }

        if (!downloading.compareAndSet(false, true)) return

        executor.execute {
            var conn: HttpURLConnection? = null
            var tempFile: File? = null
            try {
                // Remove stale APK/temp files in updates/ before downloading a new build.
                updatesDir.listFiles()?.forEach { child ->
                    if (child.isFile && (child.name.endsWith(".apk", ignoreCase = true) || child.name.endsWith(".part"))) {
                        child.delete()
                    }
                }
                pendingApkFile = null

                emitProgress(0, 0L, 0L, "downloading")

                conn = openFollowingRedirects(safeUrl, accept = "application/octet-stream")
                val code = conn.responseCode
                if (code !in 200..299) {
                    emitProgress(0, 0L, 0L, "error", "Download failed (HTTP $code)")
                    return@execute
                }

                val totalBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    conn.contentLengthLong
                } else {
                    conn.contentLength.toLong()
                }.coerceAtLeast(0L)

                val targetFile = File(updatesDir, safeName)
                tempFile = File(updatesDir, "$safeName.part")

                var downloadedBytes = 0L
                var lastReportMs = 0L
                val buffer = ByteArray(64 * 1024)

                conn.inputStream.use { input ->
                    FileOutputStream(tempFile).use { output ->
                        while (true) {
                            if (destroyed) return@execute
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = SystemClock.elapsedRealtime()
                            if (now - lastReportMs >= PROGRESS_INTERVAL_MS) {
                                lastReportMs = now
                                val pct = if (totalBytes > 0L) {
                                    ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 99)
                                } else {
                                    0
                                }
                                emitProgress(pct, downloadedBytes, totalBytes, "downloading")
                            }
                        }
                        output.flush()
                    }
                }

                if (downloadedBytes <= 0L) {
                    tempFile.delete()
                    emitProgress(0, 0L, totalBytes, "error", "Downloaded file was empty")
                    return@execute
                }

                if (targetFile.exists()) targetFile.delete()
                if (!tempFile.renameTo(targetFile)) {
                    tempFile.copyTo(targetFile, overwrite = true)
                    tempFile.delete()
                }
                tempFile = null
                pendingApkFile = targetFile

                emitProgress(100, downloadedBytes, if (totalBytes > 0L) totalBytes else downloadedBytes, "ready")
                mainHandler.post { launchInstallerOrRequestPermission(targetFile) }
            } catch (e: Exception) {
                tempFile?.delete()
                emitProgress(0, 0L, 0L, "error", e.message ?: "Download failed")
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
                downloading.set(false)
            }
        }
    }

    @JavascriptInterface
    fun installPendingUpdate() {
        val file = pendingApkFile
        if (file == null || !file.exists() || file.length() <= 0L) {
            emitProgress(0, 0L, 0L, "error", "No downloaded update found")
            return
        }
        mainHandler.post { launchInstallerOrRequestPermission(file) }
    }

    fun shutdown() {
        destroyed = true
        executor.shutdownNow()
    }

    private fun getUpdatesDir(): File? {
        val base = appContext.getExternalFilesDir("updates")
            ?: File(appContext.cacheDir, "updates")
        return if (base.exists() || base.mkdirs()) base else null
    }

    private fun launchInstallerOrRequestPermission(apkFile: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !appContext.packageManager.canRequestPackageInstalls()
        ) {
            emitProgress(100, apkFile.length(), apkFile.length(), "permission_needed")
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${appContext.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                appContext.startActivity(settingsIntent)
            } catch (_: ActivityNotFoundException) {
                emitProgress(100, apkFile.length(), apkFile.length(), "error", "Enable Install Unknown Apps in Settings")
            }
            return
        }

        try {
            val uri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appContext.startActivity(installIntent)
            emitProgress(100, apkFile.length(), apkFile.length(), "ready")
        } catch (e: Exception) {
            emitProgress(100, apkFile.length(), apkFile.length(), "error", e.message ?: "Unable to launch installer")
        }
    }

    private fun fetchLatestReleaseJson(): String {
        val conn = openFollowingRedirects(LATEST_RELEASE_API, accept = "application/vnd.github+json")
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("GitHub API returned HTTP $code")
            }
            return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun openFollowingRedirects(initialUrl: String, accept: String): HttpURLConnection {
        var currentUrl = initialUrl
        repeat(MAX_REDIRECTS) {
            val parsed = URL(currentUrl)
            if (!parsed.protocol.equals("https", ignoreCase = true)) {
                throw SecurityException("Only HTTPS downloads are allowed")
            }
            val conn = (parsed.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                setRequestProperty("Accept", accept)
                setRequestProperty("User-Agent", "Anatomia-Android/${BuildConfig.VERSION_NAME}")
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                    ?: throw IllegalStateException("Redirect missing Location header")
                val resolved = URL(parsed, location).toString()
                conn.disconnect()
                if (!isAllowedDownloadUrl(resolved)) {
                    throw SecurityException("Blocked redirect to untrusted host")
                }
                currentUrl = resolved
            } else {
                return conn
            }
        }
        throw IllegalStateException("Too many redirects")
    }

    private fun isAllowedDownloadUrl(url: String): Boolean {
        return try {
            val parsed = URL(url)
            parsed.protocol.equals("https", ignoreCase = true) &&
                ALLOWED_DOWNLOAD_HOSTS.contains(parsed.host.lowercase())
        } catch (_: Exception) {
            false
        }
    }

    private fun sanitizeApkFileName(raw: String): String {
        val base = File(raw).name.ifBlank { "Anatomia-update.apk" }
        val cleaned = base.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return if (cleaned.endsWith(".apk", ignoreCase = true)) cleaned else "$cleaned.apk"
    }

    private fun compareVersions(candidateRaw: String, currentRaw: String): Int {
        fun parseParts(v: String): List<Int> {
            val stripped = v.trim()
                .removePrefix("v")
                .removePrefix("V")
                .substringBefore('-')
                .substringBefore('+')
            if (stripped.isEmpty()) return listOf(0)
            return stripped.split('.').map { seg -> seg.toIntOrNull() ?: 0 }
        }
        val a = parseParts(candidateRaw)
        val b = parseParts(currentRaw)
        val maxLen = maxOf(a.size, b.size)
        for (i in 0 until maxLen) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av != bv) return av.compareTo(bv)
        }
        return 0
    }

    private fun emitProgress(
        percent: Int,
        downloadedBytes: Long,
        totalBytes: Long,
        status: String,
        message: String? = null
    ) {
        val payload = JSONObject().apply {
            put("percent", percent)
            put("downloadedBytes", downloadedBytes)
            put("totalBytes", totalBytes)
            put("status", status)
            if (!message.isNullOrBlank()) put("message", message)
        }
        dispatchJs("window.__onAnatomiaUpdateProgress", payload)
    }

    private fun dispatchJs(callbackName: String, payload: JSONObject) {
        if (destroyed) return
        val js = "if (typeof $callbackName === 'function') { $callbackName(${payload.toString()}); }"
        mainHandler.post {
            if (destroyed) return@post
            val wv = webViewRef.get() ?: return@post
            try {
                wv.evaluateJavascript(js, null)
            } catch (_: Exception) {
            }
        }
    }
}
