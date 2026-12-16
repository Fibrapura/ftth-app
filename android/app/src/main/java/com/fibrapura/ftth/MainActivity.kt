package com.fibrapura.ftth

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.text.TextUtils
import android.util.Base64
import android.util.LruCache
import android.util.Size
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.FrameLayout
import android.widget.GridView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

class MainActivity : AppCompatActivity() {

    private val APP_ORIGIN = "https://fibrapura.github.io"
    private val APP_URL = "$APP_ORIGIN/ftth-app/"
    private val SHARED_INBOX_DIR = "shared_inbox"
    private val SHARED_URL_PREFIX = "/__ftth_shared__/"
    private val SHARED_MAX_AGE_MS = 24L * 60L * 60L * 1000L

    private lateinit var webView: WebView
    private var webViewReady = false
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraFile: File? = null
    private var pendingCameraUri: Uri? = null
    private var pendingActionAfterPerm: (() -> Unit)? = null

    @Volatile
    private var loadedPhotosRefs: List<LoadedPhotoRef> = emptyList()

    private val pendingNotificationTarget = AtomicReference<String?>(null)
    private val pendingSharedBatchId = AtomicReference<String?>(null)
    private val sharedBatches = ConcurrentHashMap<String, SharedBatch>()

    private val ocrExecutor = Executors.newSingleThreadExecutor()
    private val sharedExecutor = Executors.newSingleThreadExecutor()
    private val textRecognizer by lazy {
        TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    }

    private val uploadListener = object : UploadForegroundService.UploadListener {
        override fun onProgress(stateJson: String) {
            enviarProgresoSubidaAWeb(stateJson)
        }

        override fun onCompleted(resultJson: String) {
            enviarSubidaCompletadaAWeb(resultJson)
        }
    }

    data class PhotoItem(
        val id: Long,
        val name: String,
        val dateMs: Long,
        val bucket: String
    )

    data class LoadedPhotoRef(
        val mediaId: Long,
        val fileNameNorm: String,
        val dateMs: Long,
        val inCaja: Boolean,
        val label: String,
        val toastMsg: String
    )

    private data class SharedUriMeta(
        val name: String,
        val lastModified: Long
    )

    private data class SharedFileEntry(
        val index: Int,
        val file: File,
        val name: String,
        val mimeType: String,
        val size: Long,
        val lastModified: Long
    )

    private data class SharedBatch(
        val batchId: String,
        val dir: File,
        val files: List<SharedFileEntry>
    )

    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val action = pendingActionAfterPerm
        pendingActionAfterPerm = null
        action?.invoke()
    }

    private val cameraLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val file = pendingCameraFile
        val uri = pendingCameraUri
        pendingCameraFile = null
        pendingCameraUri = null
        if (res.resultCode == Activity.RESULT_OK && file != null && uri != null && file.exists() && file.length() > 0L) {
            deliverFiles(arrayOf(uri))
        } else {
            deliverFiles(null)
        }
    }

    private val systemPickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        if (res.resultCode != Activity.RESULT_OK || res.data == null) {
            deliverFiles(null)
            return@registerForActivityResult
        }
        val data = res.data!!
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        if (uris.isEmpty()) deliverFiles(null) else deliverFiles(uris.toTypedArray())
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun ocrBase64(base64: String, cbId: String) {
            ocrExecutor.execute {
                try {
                    val bytes = Base64.decode(base64, Base64.DEFAULT)
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bmp == null) {
                        devolverResultadoOcr(cbId, "")
                        return@execute
                    }
                    val input = InputImage.fromBitmap(bmp, 0)
                    textRecognizer.process(input)
                        .addOnSuccessListener { result ->
                            devolverResultadoOcr(cbId, result.text ?: "")
                        }
                        .addOnFailureListener {
                            devolverResultadoOcr(cbId, "")
                        }
                        .addOnCompleteListener {
                            if (!bmp.isRecycled) bmp.recycle()
                        }
                } catch (_: Exception) {
                    devolverResultadoOcr(cbId, "")
                }
            }
        }

        @JavascriptInterface
        fun setLoadedPhotosContext(contextJson: String) {
            try {
                val obj = JSONObject(contextJson)
                val arr: JSONArray = obj.optJSONArray("items") ?: JSONArray()
                val lista = ArrayList<LoadedPhotoRef>(arr.length())
                for (i in 0 until arr.length()) {
                    val it = arr.optJSONObject(i) ?: continue
                    val inCaja = it.optBoolean("inCaja", false)
                    val rawLabel = it.optString("label", "").trim()
                    val rawToast = it.optString("toastMsg", "").trim()
                    val labelFinal = when {
                        rawLabel.isNotEmpty() -> rawLabel
                        inCaja -> "✓ En Una caja"
                        else -> "✓ En Varias cajas"
                    }
                    val toastFinal = when {
                        rawToast.isNotEmpty() -> rawToast
                        inCaja -> "Ya está añadida en la pestaña Una caja"
                        else -> "Ya está añadida en la pestaña Varias cajas"
                    }
                    lista.add(
                        LoadedPhotoRef(
                            mediaId = it.optLong("mediaId", 0L),
                            fileNameNorm = normalizarNombreArchivo(it.optString("fileName", "")),
                            dateMs = it.optLong("dateMs", 0L),
                            inCaja = inCaja,
                            label = labelFinal,
                            toastMsg = toastFinal
                        )
                    )
                }
                loadedPhotosRefs = lista
            } catch (_: Exception) {
                loadedPhotosRefs = emptyList()
            }
        }

        @JavascriptInterface
        fun openGallerySingle(vista: String) {
            runOnUiThread {
                conPermisos(permisosGaleria()) {
                    abrirGaleriaNativaGps(isMultiple = false, vistaDirecta = vista)
                }
            }
        }

        @JavascriptInterface
        fun enqueueUpload(payloadJson: String): Boolean {
            return UploadForegroundService.enqueueItem(this@MainActivity, payloadJson)
        }

        @JavascriptInterface
        fun retryPendingUploads() {
            UploadForegroundService.retryFailed(this@MainActivity)
        }

        @JavascriptInterface
        fun getUploadQueueState(): String {
            return UploadForegroundService.getQueueStateJson(this@MainActivity)
        }

        @JavascriptInterface
        fun consumePendingNotificationTarget(): String {
            return pendingNotificationTarget.getAndSet(null) ?: ""
        }

        @JavascriptInterface
        fun consumePendingSharedBatch(): String? {
            val batchId = pendingSharedBatchId.getAndSet(null) ?: return null
            val batch = sharedBatches[batchId] ?: return null
            if (batch.files.isEmpty()) {
                clearSharedBatchInternal(batchId)
                return null
            }
            return try {
                val filesArr = JSONArray()
                for (entry in batch.files) {
                    val obj = JSONObject().apply {
                        put("url", "$APP_ORIGIN$SHARED_URL_PREFIX${batch.batchId}/${entry.index}")
                        put("name", entry.name)
                        put("type", entry.mimeType)
                        put("size", entry.size)
                        put("lastModified", entry.lastModified)
                    }
                    filesArr.put(obj)
                }
                JSONObject().apply {
                    put("batchId", batch.batchId)
                    put("files", filesArr)
                }.toString()
            } catch (_: Exception) {
                clearSharedBatchInternal(batchId)
                null
            }
        }

        @JavascriptInterface
        fun clearSharedBatch(batchId: String?) {
            val clean = batchId?.trim() ?: return
            if (!esBatchIdValido(clean)) return
            sharedExecutor.execute {
                clearSharedBatchInternal(clean)
            }
        }
    }

    private fun esBatchIdValido(batchId: String): Boolean {
        return batchId.matches(Regex("^[a-zA-Z0-9_-]{4,64}$"))
    }

    private fun obtenerRaizSharedInbox(): File {
        val dir = File(cacheDir, SHARED_INBOX_DIR)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun purgarSharedInboxAntiguo() {
        sharedExecutor.execute {
            try {
                val root = File(cacheDir, SHARED_INBOX_DIR)
                if (!root.exists() || !root.isDirectory) return@execute
                val limite = System.currentTimeMillis() - SHARED_MAX_AGE_MS
                root.listFiles()?.forEach { child ->
                    try {
                        val batchId = child.name
                        if (!sharedBatches.containsKey(batchId) && child.lastModified() < limite) {
                            child.deleteRecursively()
                        }
                    } catch (_: Exception) {}
                }
            } catch (_: Exception) {}
        }
    }

    private fun clearSharedBatchInternal(batchId: String) {
        try {
            pendingSharedBatchId.compareAndSet(batchId, null)
            val removed = sharedBatches.remove(batchId)
            val targetDir = removed?.dir ?: File(obtenerRaizSharedInbox(), batchId)
            val rootCanonical = obtenerRaizSharedInbox().canonicalFile
            val targetCanonical = targetDir.canonicalFile
            if (targetCanonical.path.startsWith(rootCanonical.path + File.separator)) {
                targetCanonical.deleteRecursively()
            }
        } catch (_: Exception) {}
    }

    private fun extraerUrisDeIntentCompartir(intent: Intent): List<Uri> {
        val result = LinkedHashSet<Uri>()
        when (intent.action) {
            Intent.ACTION_SEND -> {
                val streamUri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                if (streamUri != null) result.add(streamUri)
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val streamUris: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                }
                streamUris?.filterNotNull()?.forEach { result.add(it) }
            }
        }
        val clip = intent.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { result.add(it) }
            }
        }
        return result.toList()
    }

    private fun abrirStreamUriCompartida(uri: Uri): InputStream? {
        val esMediaStore = uri.authority == MediaStore.AUTHORITY ||
            uri.toString().startsWith("content://media/", ignoreCase = true)
        if (esMediaStore && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val tienePermMediaLoc = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_MEDIA_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
            if (tienePermMediaLoc) {
                try {
                    val origUri = MediaStore.setRequireOriginal(uri)
                    val origStream = contentResolver.openInputStream(origUri)
                    if (origStream != null) return origStream
                } catch (_: Exception) {
                }
            }
        }
        return try {
            contentResolver.openInputStream(uri)
        } catch (_: Exception) {
            null
        }
    }

    private fun leerMetaUriCompartida(uri: Uri, fallbackIdx: Int): SharedUriMeta {
        var name = ""
        var lastMod = 0L

        try {
            contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cur ->
                if (cur.moveToFirst()) {
                    val idxName = cur.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idxName >= 0 && !cur.isNull(idxName)) {
                        name = cur.getString(idxName)?.trim() ?: ""
                    }
                }
            }
        } catch (_: Exception) {}

        if (name.isEmpty()) {
            name = try {
                uri.lastPathSegment?.substringAfterLast('/')?.trim() ?: ""
            } catch (_: Exception) { "" }
        }
        if (name.isEmpty()) {
            name = "foto_compartida_${String.format(Locale.US, "%03d", fallbackIdx + 1)}.jpg"
        }

        try {
            contentResolver.query(
                uri,
                arrayOf(
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                    MediaStore.Images.Media.DATE_TAKEN,
                    MediaStore.Images.Media.DATE_MODIFIED
                ),
                null,
                null,
                null
            )?.use { cur ->
                if (cur.moveToFirst()) {
                    val idxDoc = cur.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                    if (idxDoc >= 0 && !cur.isNull(idxDoc)) {
                        val v = cur.getLong(idxDoc)
                        if (v > 0L) lastMod = v
                    }
                    if (lastMod <= 0L) {
                        val idxTaken = cur.getColumnIndex(MediaStore.Images.Media.DATE_TAKEN)
                        if (idxTaken >= 0 && !cur.isNull(idxTaken)) {
                            val v = cur.getLong(idxTaken)
                            if (v > 0L) lastMod = v
                        }
                    }
                    if (lastMod <= 0L) {
                        val idxMod = cur.getColumnIndex(MediaStore.Images.Media.DATE_MODIFIED)
                        if (idxMod >= 0 && !cur.isNull(idxMod)) {
                            val v = cur.getLong(idxMod)
                            if (v > 0L) lastMod = if (v < 10_000_000_000L) v * 1000L else v
                        }
                    }
                }
            }
        } catch (_: Exception) {
            try {
                contentResolver.query(
                    uri,
                    arrayOf(DocumentsContract.Document.COLUMN_LAST_MODIFIED),
                    null,
                    null,
                    null
                )?.use { cur ->
                    if (cur.moveToFirst()) {
                        val idx = cur.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                        if (idx >= 0 && !cur.isNull(idx)) {
                            val v = cur.getLong(idx)
                            if (v > 0L) lastMod = v
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        if (lastMod <= 0L) {
            lastMod = System.currentTimeMillis()
        }

        return SharedUriMeta(name, lastMod)
    }

    private fun detectarMimePorMagicBytes(file: File): String? {
        val header = ByteArray(16)
        val read = try {
            FileInputStream(file).use { it.read(header) }
        } catch (_: Exception) {
            return null
        }
        if (read < 3) return null

        if (header[0] == 0xFF.toByte() && header[1] == 0xD8.toByte() && header[2] == 0xFF.toByte()) {
            return "image/jpeg"
        }
        if (read >= 8 &&
            header[0] == 0x89.toByte() && header[1] == 0x50.toByte() &&
            header[2] == 0x4E.toByte() && header[3] == 0x47.toByte()
        ) {
            return "image/png"
        }
        if (read >= 6 &&
            header[0] == 'G'.code.toByte() && header[1] == 'I'.code.toByte() &&
            header[2] == 'F'.code.toByte() && header[3] == '8'.code.toByte()
        ) {
            return "image/gif"
        }
        if (read >= 12 &&
            header[0] == 'R'.code.toByte() && header[1] == 'I'.code.toByte() &&
            header[2] == 'F'.code.toByte() && header[3] == 'F'.code.toByte() &&
            header[8] == 'W'.code.toByte() && header[9] == 'E'.code.toByte() &&
            header[10] == 'B'.code.toByte() && header[11] == 'P'.code.toByte()
        ) {
            return "image/webp"
        }
        if (header[0] == 'B'.code.toByte() && header[1] == 'M'.code.toByte()) {
            return "image/bmp"
        }
        if (read >= 12 &&
            header[4] == 'f'.code.toByte() && header[5] == 't'.code.toByte() &&
            header[6] == 'y'.code.toByte() && header[7] == 'p'.code.toByte()
        ) {
            val brand = String(header, 8, 4, Charsets.US_ASCII).lowercase(Locale.ROOT)
            if (brand in setOf("heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1")) {
                return "image/heic"
            }
            if (brand == "avif" || brand == "avis") {
                return "image/avif"
            }
        }
        return null
    }

    private fun detectarMimePorExtension(fileName: String): String? {
        val lower = fileName.lowercase(Locale.ROOT)
        return when {
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".jpe") -> "image/jpeg"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".heic") -> "image/heic"
            lower.endsWith(".heif") -> "image/heif"
            lower.endsWith(".avif") -> "image/avif"
            lower.endsWith(".gif") -> "image/gif"
            lower.endsWith(".bmp") -> "image/bmp"
            else -> null
        }
    }

    private fun asegurarExtensionNombre(rawName: String, mimeType: String): String {
        val base = rawName.replace(Regex("[\\r\\n/\\\\]"), "_").trim()
        if (base.contains('.')) return base
        val ext = when (mimeType.lowercase(Locale.ROOT)) {
            "image/png" -> ".png"
            "image/webp" -> ".webp"
            "image/heic" -> ".heic"
            "image/heif" -> ".heif"
            "image/avif" -> ".avif"
            "image/gif" -> ".gif"
            "image/bmp" -> ".bmp"
            else -> ".jpg"
        }
        return "$base$ext"
    }

    private fun notificarFotosCompartidasAWeb() {
        if (!webViewReady) return
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidSharedPhotosReady && window.onAndroidSharedPhotosReady();",
                null
            )
        }
    }

    private fun procesarIntentCompartir(intent: Intent?) {
        if (intent == null) return
        val action = intent.action
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

        val uris = extraerUrisDeIntentCompartir(intent)
        intent.removeExtra(Intent.EXTRA_STREAM)
        intent.clipData = null
        intent.action = Intent.ACTION_MAIN

        if (uris.isEmpty()) return

        sharedExecutor.execute {
            val batchId = "sh_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}"
            val batchDir = File(obtenerRaizSharedInbox(), batchId)
            if (!batchDir.exists()) batchDir.mkdirs()

            val entries = mutableListOf<SharedFileEntry>()

            for ((rawIdx, uri) in uris.withIndex()) {
                try {
                    val rawMime = try {
                        contentResolver.getType(uri)?.lowercase(Locale.ROOT)?.trim()
                    } catch (_: Exception) { null }

                    if (!rawMime.isNullOrEmpty() &&
                        !rawMime.startsWith("image/") &&
                        rawMime != "application/octet-stream" &&
                        rawMime != "*/*"
                    ) {
                        continue
                    }

                    val meta = leerMetaUriCompartida(uri, rawIdx)
                    val outFile = File(batchDir, "img_${entries.size}.bin")
                    val input = abrirStreamUriCompartida(uri) ?: continue

                    input.use { ins ->
                        outFile.outputStream().use { outs ->
                            ins.copyTo(outs, 16384)
                        }
                    }

                    val size = outFile.length()
                    if (size <= 0L) {
                        try { outFile.delete() } catch (_: Exception) {}
                        continue
                    }

                    val magicMime = detectarMimePorMagicBytes(outFile)
                    val extMime = detectarMimePorExtension(meta.name)
                    val concreteRawMime = if (!rawMime.isNullOrEmpty() && rawMime.startsWith("image/") && rawMime != "image/*") {
                        rawMime
                    } else {
                        null
                    }

                    val resolvedMime = magicMime ?: concreteRawMime ?: extMime
                    if (resolvedMime == null) {
                        try { outFile.delete() } catch (_: Exception) {}
                        continue
                    }

                    val finalName = asegurarExtensionNombre(meta.name, resolvedMime)
                    entries.add(
                        SharedFileEntry(
                            index = entries.size,
                            file = outFile,
                            name = finalName,
                            mimeType = resolvedMime,
                            size = size,
                            lastModified = meta.lastModified
                        )
                    )
                } catch (_: Exception) {
                }
            }

            if (entries.isEmpty()) {
                try { batchDir.deleteRecursively() } catch (_: Exception) {}
                return@execute
            }

            val batch = SharedBatch(batchId, batchDir, entries)
            sharedBatches[batchId] = batch

            val prevUnconsumed = pendingSharedBatchId.getAndSet(batchId)
            if (prevUnconsumed != null && prevUnconsumed != batchId) {
                clearSharedBatchInternal(prevUnconsumed)
            }

            notificarFotosCompartidasAWeb()
        }
    }

    private fun servirRecursoCompartido(url: Uri): WebResourceResponse {
        val noStoreHeaders = hashMapOf(
            "Cache-Control" to "no-store, no-cache, must-revalidate",
            "Pragma" to "no-cache",
            "Expires" to "0",
            "Access-Control-Allow-Origin" to APP_ORIGIN
        )
        fun notFound(): WebResourceResponse = WebResourceResponse(
            "text/plain",
            "UTF-8",
            404,
            "Not Found",
            noStoreHeaders,
            ByteArrayInputStream(ByteArray(0))
        )

        try {
            val path = url.path ?: return notFound()
            if (!path.startsWith(SHARED_URL_PREFIX)) return notFound()
            val rel = path.removePrefix(SHARED_URL_PREFIX)
            val parts = rel.split("/")
            if (parts.size != 2) return notFound()

            val batchId = parts[0]
            val idx = parts[1].toIntOrNull() ?: return notFound()
            if (!esBatchIdValido(batchId) || idx < 0) return notFound()

            val batch = sharedBatches[batchId] ?: return notFound()
            val entry = batch.files.firstOrNull { it.index == idx } ?: return notFound()

            val rootCanonical = obtenerRaizSharedInbox().canonicalFile
            val fileCanonical = entry.file.canonicalFile
            if (!fileCanonical.path.startsWith(rootCanonical.path + File.separator)) return notFound()
            if (!fileCanonical.exists() || !fileCanonical.isFile) return notFound()

            val headers = hashMapOf(
                "Cache-Control" to "no-store, no-cache, must-revalidate",
                "Pragma" to "no-cache",
                "Expires" to "0",
                "Content-Length" to fileCanonical.length().toString(),
                "Access-Control-Allow-Origin" to APP_ORIGIN
            )

            return WebResourceResponse(
                entry.mimeType,
                null,
                200,
                "OK",
                headers,
                FileInputStream(fileCanonical)
            )
        } catch (_: Exception) {
            return notFound()
        }
    }

    private fun normalizarNombreArchivo(raw: String): String {
        if (raw.isBlank()) return ""
        val sinPref = raw.replace(Regex("^ftth_mid_\\d+__"), "")
        val nfd = Normalizer.normalize(sinPref.trim().lowercase(Locale.ROOT), Normalizer.Form.NFD)
        return nfd
            .replace(Regex("[\\p{InCombiningDiacriticalMarks}]"), "")
            .replace(Regex("[^a-z0-9.]"), "")
    }

    private fun buscarFotoYaCargada(item: PhotoItem, refs: List<LoadedPhotoRef>): LoadedPhotoRef? {
        if (refs.isEmpty()) return null
        // 1) Cruce exacto por MediaStore ID
        for (r in refs) {
            if (r.mediaId > 0L && r.mediaId == item.id) return r
        }
        // 2) Cruce por nombre normalizado + fecha cercana
        val itemNorm = normalizarNombreArchivo(item.name)
        if (itemNorm.isEmpty()) return null
        for (r in refs) {
            if (r.fileNameNorm.isNotEmpty() && r.fileNameNorm == itemNorm) {
                if (r.dateMs <= 0L || item.dateMs <= 0L || abs(r.dateMs - item.dateMs) <= 6000L) {
                    return r
                }
            }
        }
        return null
    }

    private fun despacharNotificacionAWeb(jsonStr: String) {
        val safe = JSONObject.quote(jsonStr)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.abrirElementoDesdeNotificacion && window.abrirElementoDesdeNotificacion($safe);",
                null
            )
        }
    }

    private fun procesarIntentNotificacion(intent: Intent?) {
        if (intent == null) return
        val pueblo = intent.getStringExtra(UploadForegroundService.EXTRA_NOTIF_PUEBLO)?.trim()
        val codigo = intent.getStringExtra(UploadForegroundService.EXTRA_NOTIF_CODIGO)?.trim()
        val tipo = intent.getStringExtra(UploadForegroundService.EXTRA_NOTIF_TIPO)?.trim() ?: ""

        if (pueblo.isNullOrEmpty() || codigo.isNullOrEmpty()) return

        intent.removeExtra(UploadForegroundService.EXTRA_NOTIF_PUEBLO)
        intent.removeExtra(UploadForegroundService.EXTRA_NOTIF_CODIGO)
        intent.removeExtra(UploadForegroundService.EXTRA_NOTIF_TIPO)

        val jsonStr = JSONObject().apply {
            put("pueblo", pueblo)
            put("codigo", codigo)
            put("tipo", tipo)
        }.toString()

        if (webViewReady) {
            pendingNotificationTarget.set(null)
            despacharNotificacionAWeb(jsonStr)
        } else {
            pendingNotificationTarget.set(jsonStr)
        }
    }

    private fun devolverResultadoOcr(cbId: String, rawText: String) {
        val safeId = JSONObject.quote(cbId)
        val safeTxt = JSONObject.quote(rawText)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidOcrResult && window.onAndroidOcrResult($safeId, $safeTxt);",
                null
            )
        }
    }

    private fun enviarProgresoSubidaAWeb(stateJson: String) {
        if (!webViewReady) return
        val safe = JSONObject.quote(stateJson)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidUploadProgress && window.onAndroidUploadProgress($safe);",
                null
            )
        }
    }

    private fun enviarSubidaCompletadaAWeb(resultJson: String) {
        if (!webViewReady) return
        val safe = JSONObject.quote(resultJson)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidUploadComplete && window.onAndroidUploadComplete($safe);",
                null
            )
        }
    }

    private fun activarListenerYSincronizarSubidas() {
        UploadForegroundService.setListener(uploadListener)
        val pendientes = UploadForegroundService.drainCompletedBuffer()
        for (ev in pendientes) {
            enviarSubidaCompletadaAWeb(ev)
        }
        enviarProgresoSubidaAWeb(UploadForegroundService.getQueueStateJson(this))
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#09090b")
        window.navigationBarColor = Color.parseColor("#09090b")

        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#09090b"))
        setContentView(webView)

        val ws = webView.settings
        ws.javaScriptEnabled = true
        ws.domStorageEnabled = true
        ws.databaseEnabled = true
        ws.allowFileAccess = true
        ws.allowContentAccess = true
        ws.setGeolocationEnabled(true)
        ws.mediaPlaybackRequiresUserGesture = false
        ws.useWideViewPort = true
        ws.loadWithOverviewMode = true
        ws.javaScriptCanOpenWindowsAutomatically = true
        ws.setSupportMultipleWindows(false)
        ws.cacheMode = WebSettings.LOAD_DEFAULT

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(AndroidBridge(), "AndroidFTTH")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val uri = request?.url ?: return super.shouldInterceptRequest(view, request)
                val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: ""
                val host = uri.host?.lowercase(Locale.ROOT) ?: ""
                val path = uri.path ?: ""
                if (scheme == "https" && host == "fibrapura.github.io" && path.startsWith(SHARED_URL_PREFIX)) {
                    return servirRecursoCompartido(uri)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val host = uri.host?.lowercase() ?: ""
                if (host == "fibrapura.github.io") return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } catch (_: Exception) {
                    false
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                webViewReady = true
                activarListenerYSincronizarSubidas()
                if (pendingNotificationTarget.get() != null) {
                    webView.postDelayed({
                        val pendiente = pendingNotificationTarget.getAndSet(null)
                        if (!pendiente.isNullOrEmpty()) {
                            despacharNotificacionAWeb(pendiente)
                        }
                    }, 400L)
                }
                if (pendingSharedBatchId.get() != null) {
                    webView.postDelayed({
                        if (pendingSharedBatchId.get() != null) {
                            notificarFotosCompartidasAWeb()
                        }
                    }, 450L)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                callback?.invoke(origin, true, false)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.grant(request.resources)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                deliverFiles(null)
                pendingFileCallback = filePathCallback

                val accept = fileChooserParams?.acceptTypes?.joinToString(",")?.lowercase() ?: ""
                val isMultiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val isCapture = fileChooserParams?.isCaptureEnabled == true

                when {
                    accept.contains("dxf") -> abrirSelectorSistema(isMultiple, "*/*")
                    isCapture -> conPermisos(arrayOf(Manifest.permission.CAMERA)) { abrirCamaraNativa() }
                    else -> conPermisos(permisosGaleria()) { abrirGaleriaNativaGps(isMultiple, null) }
                }
                return true
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(typeof window.handleAndroidBack==='function'?window.handleAndroidBack():'EXIT')"
                ) { res ->
                    val clean = res?.replace("\"", "")?.trim() ?: "EXIT"
                    if (clean != "HANDLED") {
                        runOnUiThread { moveTaskToBack(true) }
                    }
                }
            }
        })

        purgarSharedInboxAntiguo()
        procesarIntentNotificacion(intent)
        procesarIntentCompartir(intent)
        solicitarPermisosIniciales()
        webView.loadUrl(APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        procesarIntentNotificacion(intent)
        procesarIntentCompartir(intent)
    }

    override fun onResume() {
        super.onResume()
        if (webViewReady) activarListenerYSincronizarSubidas()
    }

    override fun onPause() {
        UploadForegroundService.setListener(null)
        super.onPause()
    }

    override fun onDestroy() {
        UploadForegroundService.setListener(null)
        ocrExecutor.shutdownNow()
        sharedExecutor.shutdownNow()
        try { textRecognizer.close() } catch (_: Exception) {}
        super.onDestroy()
    }

    private fun deliverFiles(uris: Array<Uri>?) {
        val cb = pendingFileCallback
        pendingFileCallback = null
        cb?.onReceiveValue(uris)
    }

    private fun permisosGaleria(): Array<String> {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.ACCESS_MEDIA_LOCATION
            )
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> arrayOf(
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.ACCESS_MEDIA_LOCATION
            )
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun esAccesoParcialAndroid14(): Boolean {
        if (Build.VERSION.SDK_INT < 34) return false
        val full = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
        val partial = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED
        return !full && partial
    }

    private fun solicitarPermisosIniciales() {
        val todos = mutableListOf(
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        todos.addAll(permisosGaleria())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            todos.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val faltan = todos.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (faltan.isNotEmpty()) {
            permLauncher.launch(faltan.toTypedArray())
        }
    }

    private fun conPermisos(perms: Array<String>, onOk: () -> Unit) {
        val faltan = perms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (faltan.isEmpty() || esAccesoParcialAndroid14()) {
            onOk()
        } else {
            pendingActionAfterPerm = onOk
            permLauncher.launch(faltan.toTypedArray())
        }
    }

    private fun abrirCamaraNativa() {
        try {
            limpiarCacheAntigua()
            val file = File(cacheDir, "ftth_cam_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", file)
            pendingCameraFile = file
            pendingCameraUri = uri

            val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            cameraLauncher.launch(intent)
        } catch (e: Exception) {
            Toast.makeText(this, "Error abriendo cámara: ${e.message}", Toast.LENGTH_SHORT).show()
            deliverFiles(null)
        }
    }

    private fun abrirSelectorSistema(isMultiple: Boolean, mime: String) {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mime
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, isMultiple)
            }
            systemPickerLauncher.launch(intent)
        } catch (_: Exception) {
            deliverFiles(null)
        }
    }

    private fun limpiarCacheAntigua() {
        try {
            val limite = System.currentTimeMillis() - 3600_000L
            cacheDir.listFiles()?.forEach { f ->
                if (f.name.startsWith("ftth_") && f.lastModified() < limite) {
                    f.delete()
                }
            }
        } catch (_: Exception) {}
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun abrirStreamOriginal(photoId: Long) = try {
        val baseUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, photoId)
        val origUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try { MediaStore.setRequireOriginal(baseUri) } catch (_: Exception) { baseUri }
        } else baseUri
        try {
            contentResolver.openInputStream(origUri)
        } catch (_: Exception) {
            contentResolver.openInputStream(baseUri)
        }
    } catch (_: Exception) { null }

    private fun parsearFechaExifMs(raw: String?, fallbackMs: Long): Long {
        if (raw.isNullOrBlank()) return fallbackMs
        return try {
            val sdf = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US)
            sdf.parse(raw.trim())?.time ?: fallbackMs
        } catch (_: Exception) { fallbackMs }
    }

    private fun procesarFotoOriginalParaBridge(item: PhotoItem, vista: String): JSONObject? {
        val tmpFile = File(cacheDir, "ftth_bridge_${item.id}_${System.currentTimeMillis()}.jpg")
        try {
            val input = abrirStreamOriginal(item.id) ?: return null
            input.use { ins -> tmpFile.outputStream().use { outs -> ins.copyTo(outs) } }

            var lat: Double? = null
            var lng: Double? = null
            var gpsAcc: Double? = null
            var dateMs = item.dateMs
            var orientation = ExifInterface.ORIENTATION_NORMAL
            try {
                val exif = ExifInterface(tmpFile.absolutePath)
                val ll = exif.latLong
                if (ll != null && ll.size == 2 && (abs(ll[0]) > 0.01 || abs(ll[1]) > 0.01)) {
                    lat = ll[0]
                    lng = ll[1]
                }
                val accRaw = exif.getAttributeDouble(ExifInterface.TAG_GPS_H_POSITIONING_ERROR, -1.0)
                if (accRaw > 0.0) {
                    gpsAcc = accRaw
                }
                dateMs = parsearFechaExifMs(exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL), item.dateMs)
                orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            } catch (_: Exception) {}

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(tmpFile.absolutePath, bounds)
            var sample = 1
            val maxSrc = maxOf(bounds.outWidth, bounds.outHeight)
            while (maxSrc / sample > 2200) sample *= 2

            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            var bmp = BitmapFactory.decodeFile(tmpFile.absolutePath, opts) ?: return null

            val rotDeg = when (orientation) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
            val maxDim = 1600f
            val scale = minOf(1f, maxDim / maxOf(bmp.width, bmp.height).toFloat())
            if (rotDeg != 0f || scale < 0.99f) {
                val mtx = Matrix().apply {
                    if (scale < 0.99f) postScale(scale, scale)
                    if (rotDeg != 0f) postRotate(rotDeg)
                }
                val transformed = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, mtx, true)
                if (transformed != bmp) bmp.recycle()
                bmp = transformed
            }

            val baos = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 84, baos)
            bmp.recycle()

            val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            return JSONObject().apply {
                put("base64", b64)
                put("fileName", item.name)
                put("vista", vista)
                put("dateMs", dateMs)
                put("mediaId", item.id)
                if (lat != null && lng != null) {
                    put("lat", lat)
                    put("lng", lng)
                }
                if (gpsAcc != null) {
                    put("gpsAcc", gpsAcc)
                }
            }
        } catch (_: Exception) {
            return null
        } finally {
            try { tmpFile.delete() } catch (_: Exception) {}
        }
    }

    private data class CellHolder(
        val img: ImageView,
        val selOverlay: View,
        val selBadge: TextView,
        val loadedDim: View,
        val loadedBadge: TextView
    )

    // ==================== GALERÍA NATIVA DINÁMICA ("✓ En Una caja" VERDE · "✓ En Varias cajas" AZUL) ====================
    private fun abrirGaleriaNativaGps(isMultiple: Boolean, vistaDirecta: String?) {
        val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        var resuelto = false
        val snapshotLoadedRefs = loadedPhotosRefs

        val bgExecutor = Executors.newFixedThreadPool(4)
        val thumbCache = object : LruCache<Long, Bitmap>(24 * 1024 * 1024) {
            override fun sizeOf(key: Long, value: Bitmap): Int = value.byteCount
        }

        val fotosVisibles = mutableListOf<PhotoItem>()
        val seleccionadas = LinkedHashSet<PhotoItem>()
        var soloCamara = true
        var offsetActual = 0
        var hayMasFotos = false
        val pageSize = 120

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#09090b"))
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#121216"))
            setPadding(dp(14), dp(12), dp(12), dp(12))
        }

        val titleTv = TextView(this).apply {
            text = when {
                vistaDirecta != null -> "🖼️ $vistaDirecta"
                isMultiple -> "🖼️ Elegir fotos"
                else -> "🖼️ Elegir foto"
            }
            setTextColor(Color.WHITE)
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val btnFiltro = Button(this).apply {
            text = "Cámara"
            textSize = 11.5f
            setTextColor(Color.parseColor("#38bdf8"))
            isAllCaps = false
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1c1c24"))
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Color.parseColor("#3338bdf8"))
            }
            setPadding(dp(10), dp(4), dp(10), dp(4))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(34)).apply {
                marginEnd = dp(6)
            }
        }

        val btnOtros = Button(this).apply {
            text = "📁"
            textSize = 14f
            setTextColor(Color.WHITE)
            visibility = if (vistaDirecta == null) View.VISIBLE else View.GONE
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1c1c24"))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(34)).apply {
                marginEnd = dp(6)
            }
        }

        val btnCerrar = Button(this).apply {
            text = "✕"
            textSize = 14f
            setTextColor(Color.parseColor("#f87171"))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#271619"))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(34))
        }

        header.addView(titleTv)
        header.addView(btnFiltro)
        header.addView(btnOtros)
        header.addView(btnCerrar)
        root.addView(header)

        if (esAccesoParcialAndroid14()) {
            val warnBar = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.parseColor("#3b2606"))
                setPadding(dp(12), dp(8), dp(10), dp(8))
            }
            val warnTv = TextView(this).apply {
                text = "⚠️ Acceso parcial a fotos"
                setTextColor(Color.parseColor("#fde68a"))
                textSize = 11.5f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            val btnPerm = Button(this).apply {
                text = "Permitir todo"
                textSize = 11f
                isAllCaps = false
                setTextColor(Color.parseColor("#09090b"))
                setTypeface(null, Typeface.BOLD)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#fbbf24"))
                    cornerRadius = dp(10).toFloat()
                }
                setPadding(dp(10), dp(4), dp(10), dp(4))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(30))
                setOnClickListener {
                    try {
                        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                            data = Uri.fromParts("package", packageName, null)
                        }
                        startActivity(intent)
                    } catch (_: Exception) {}
                }
            }
            warnBar.addView(warnTv)
            warnBar.addView(btnPerm)
            root.addView(warnBar)
        }

        val infoTv = TextView(this).apply {
            text = "Cargando fotos..."
            setTextColor(Color.parseColor("#a1a1aa"))
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(18), dp(16), dp(10))
        }
        root.addView(infoTv)

        val cellSize = (resources.displayMetrics.widthPixels - dp(16)) / 3
        val grid = GridView(this).apply {
            numColumns = 3
            horizontalSpacing = dp(3)
            verticalSpacing = dp(3)
            setPadding(dp(4), dp(4), dp(4), dp(4))
            clipToPadding = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        root.addView(grid)

        val btnMas = Button(this).apply {
            text = "⬇️ Cargar más"
            textSize = 12.5f
            isAllCaps = false
            setTextColor(Color.parseColor("#7dd3fc"))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#181822"))
                cornerRadius = dp(12).toFloat()
                setStroke(dp(1), Color.parseColor("#3338bdf8"))
            }
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(40)).apply {
                setMargins(dp(12), dp(6), dp(12), dp(4))
            }
            visibility = View.GONE
        }
        root.addView(btnMas)

        val btnConfirm = Button(this).apply {
            text = "Selecciona fotos"
            textSize = 14f
            isAllCaps = false
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            isEnabled = false
            alpha = 0.45f
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#059669"))
                cornerRadius = dp(14).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50)).apply {
                setMargins(dp(12), dp(6), dp(12), dp(12))
            }
            visibility = if (isMultiple) View.VISIBLE else View.GONE
        }
        root.addView(btnConfirm)

        fun actualizarBotonConfirmar() {
            val n = seleccionadas.size
            btnConfirm.isEnabled = n > 0
            btnConfirm.alpha = if (n > 0) 1f else 0.45f
            btnConfirm.text = if (n > 0) {
                "✅ Añadir $n ${if (n == 1) "foto" else "fotos"}"
            } else {
                "Selecciona fotos"
            }
        }

        fun entregarSeleccionadas(lista: List<PhotoItem>) {
            if (resuelto) return
            resuelto = true
            btnConfirm.isEnabled = false
            btnConfirm.text = "Preparando..."
            titleTv.text = "Preparando ${lista.size} ${if (lista.size == 1) "foto" else "fotos"}..."

            bgExecutor.execute {
                limpiarCacheAntigua()

                if (vistaDirecta != null && lista.isNotEmpty()) {
                    val json = procesarFotoOriginalParaBridge(lista[0], vistaDirecta)
                    runOnUiThread {
                        bgExecutor.shutdownNow()
                        if (dialog.isShowing) dialog.dismiss()
                        if (json != null) {
                            val safe = JSONObject.quote(json.toString())
                            webView.evaluateJavascript("window.onAndroidNativePhoto && window.onAndroidNativePhoto($safe);", null)
                        }
                    }
                    return@execute
                }

                val outUris = mutableListOf<Uri>()
                for (item in lista) {
                    try {
                        val input = abrirStreamOriginal(item.id)
                        if (input != null) {
                            val cleanBase = item.name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                            val safeName = if (cleanBase.contains('.')) cleanBase else "$cleanBase.jpg"
                            val outFile = File(cacheDir, "ftth_mid_${item.id}__$safeName")
                            input.use { ins -> outFile.outputStream().use { outs -> ins.copyTo(outs) } }
                            if (item.dateMs > 0L) outFile.setLastModified(item.dateMs)
                            val fpUri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", outFile)
                            outUris.add(fpUri)
                        }
                    } catch (_: Exception) {}
                }

                runOnUiThread {
                    bgExecutor.shutdownNow()
                    if (dialog.isShowing) dialog.dismiss()
                    if (outUris.isEmpty()) deliverFiles(null) else deliverFiles(outUris.toTypedArray())
                }
            }
        }

        val adapter = object : BaseAdapter() {
            override fun getCount(): Int = fotosVisibles.size
            override fun getItem(position: Int): PhotoItem = fotosVisibles[position]
            override fun getItemId(position: Int): Long = fotosVisibles[position].id

            override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
                val frame: FrameLayout
                val h: CellHolder

                if (convertView == null) {
                    frame = FrameLayout(this@MainActivity).apply {
                        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, cellSize)
                        setBackgroundColor(Color.parseColor("#18181d"))
                    }
                    val img = ImageView(this@MainActivity).apply {
                        scaleType = ImageView.ScaleType.CENTER_CROP
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    val selOverlay = View(this@MainActivity).apply {
                        setBackgroundColor(Color.parseColor("#5538bdf8"))
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    val selBadge = TextView(this@MainActivity).apply {
                        setTextColor(Color.WHITE)
                        textSize = 12f
                        setTypeface(null, Typeface.BOLD)
                        gravity = Gravity.CENTER
                        background = GradientDrawable().apply {
                            setColor(Color.parseColor("#0284c7"))
                            cornerRadius = dp(13).toFloat()
                            setStroke(dp(2), Color.WHITE)
                        }
                        layoutParams = FrameLayout.LayoutParams(dp(26), dp(26), Gravity.TOP or Gravity.END).apply {
                            setMargins(0, dp(6), dp(6), 0)
                        }
                    }
                    val loadedDim = View(this@MainActivity).apply {
                        setBackgroundColor(Color.parseColor("#6609090b"))
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    val loadedBadge = TextView(this@MainActivity).apply {
                        setTextColor(Color.WHITE)
                        textSize = 9.5f
                        setTypeface(null, Typeface.BOLD)
                        gravity = Gravity.CENTER
                        maxLines = 1
                        ellipsize = TextUtils.TruncateAt.END
                        setPadding(dp(6), dp(3), dp(6), dp(3))
                        layoutParams = FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                        ).apply {
                            setMargins(dp(4), 0, dp(4), dp(6))
                        }
                    }

                    frame.addView(img)
                    frame.addView(selOverlay)
                    frame.addView(selBadge)
                    frame.addView(loadedDim)
                    frame.addView(loadedBadge)

                    h = CellHolder(img, selOverlay, selBadge, loadedDim, loadedBadge)
                    frame.tag = h
                } else {
                    frame = convertView as FrameLayout
                    h = frame.tag as CellHolder
                }

                val item = fotosVisibles[position]
                val loadedRef = buscarFotoYaCargada(item, snapshotLoadedRefs)

                if (loadedRef != null) {
                    h.selOverlay.visibility = View.GONE
                    h.selBadge.visibility = View.GONE
                    h.loadedDim.visibility = View.VISIBLE
                    h.loadedBadge.visibility = View.VISIBLE
                    h.loadedBadge.text = loadedRef.label

                    if (loadedRef.inCaja) {
                        h.loadedBadge.setTextColor(Color.parseColor("#d1fae5"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd047857"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parseColor("#6ee7b7"))
                        }
                    } else {
                        h.loadedBadge.setTextColor(Color.parseColor("#e0f2fe"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd0369a1"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parse### Bloque 2 de 7 — `MainActivity.kt` (íntegro)

**Modificaciones aplicadas:**
* Recepción de `ACTION_SEND` y `ACTION_SEND_MULTIPLE` en `onCreate` y `onNewIntent` (con `EXTRA_STREAM` + fallback `clipData` y soporte API 33+), conservando intacto `setIntent(intent)` y el salto desde notificación de subida al Mapa.
* Copia binaria sin Base64 en `sharedExecutor` a `cacheDir/shared_inbox/<batchId>/` preservando nombre original (`OpenableColumns`), EXIF GPS (`MediaStore.setRequireOriginal` en Android 10+ con `ACCESS_MEDIA_LOCATION` y fallback limpio), detección robusta de MIME por cabecera/extensión/magic bytes para no perder fotos reales y filtrar archivos no imagen en lotes mixtos, y lectura segura de `lastModified` con `try/catch`.
* `shouldInterceptRequest` sobre `https://fibrapura.github.io/__ftth_shared__/<batchId>/<index>` (fuera del scope `/ftth-app/` del Service Worker) con validación anti-*path traversal* y `WebResourceResponse` de 6 argumentos (`encoding = null`, `Cache-Control: no-store`).
* Puentes `consumePendingSharedBatch()` y `clearSharedBatch(batchId)` en `window.AndroidFTTH`, aviso en caliente `window.onAndroidSharedPhotosReady()`, y purga automática de carpetas huérfanas >24 h al arrancar[cite: 6].

```kotlin
package com.fibrapura.ftth

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.text.TextUtils
import android.util.Base64
import android.util.LruCache
import android.util.Size
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.FrameLayout
import android.widget.GridView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

class MainActivity : AppCompatActivity() {

    private val APP_URL = "[https://fibrapura.github.io/ftth-app/](https://fibrapura.github.io/ftth-app/)"
    private val APP_ORIGIN = "[https://fibrapura.github.io](https://fibrapura.github.io)"
    private val APP_HOST = "fibrapura.github.io"
    private val SHARED_PATH_PREFIX = "/__ftth_shared__/"
    private val SHARED_INBOX_DIR = "shared_inbox"
    private val SHARED_TTL_MS = 24L * 60L * 60L * 1000L
    private val EXTRA_SHARE_CONSUMED = "ftth_share_consumed"
    private val BATCH_ID_REGEX = Regex("^[a-zA-Z0-9_-]{4,64}$")

    private lateinit var webView: WebView
    private var webViewReady = false
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraFile: File? = null
    private var pendingCameraUri: Uri? = null
    private var pendingActionAfterPerm: (() -> Unit)? = null

    @Volatile
    private var loadedPhotosRefs: List<LoadedPhotoRef> = emptyList()

    private val pendingNotificationTarget = AtomicReference<String?>(null)
    private val pendingSharedBatchJson = AtomicReference<String?>(null)
    private val sharedBatches = ConcurrentHashMap<String, List<SharedFileEntry>>()

    private val ocrExecutor = Executors.newSingleThreadExecutor()
    private val sharedExecutor = Executors.newSingleThreadExecutor()
    private val textRecognizer by lazy {
        TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    }

    private val uploadListener = object : UploadForegroundService.UploadListener {
        override fun onProgress(stateJson: String) {
            enviarProgresoSubidaAWeb(stateJson)
        }

        override fun onCompleted(resultJson: String) {
            enviarSubidaCompletadaAWeb(resultJson)
        }
    }

    data class PhotoItem(
        val id: Long,
        val name: String,
        val dateMs: Long,
        val bucket: String
    )

    data class LoadedPhotoRef(
        val mediaId: Long,
        val fileNameNorm: String,
        val dateMs: Long,
        val inCaja: Boolean,
        val label: String,
        val toastMsg: String
    )

    data class SharedFileEntry(
        val file: File,
        val originalName: String,
        val mimeType: String,
        val size: Long,
        val lastModified: Long
    )

    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val action = pendingActionAfterPerm
        pendingActionAfterPerm = null
        action?.invoke()
    }

    private val cameraLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val file = pendingCameraFile
        val uri = pendingCameraUri
        pendingCameraFile = null
        pendingCameraUri = null
        if (res.resultCode == Activity.RESULT_OK && file != null && uri != null && file.exists() && file.length() > 0L) {
            deliverFiles(arrayOf(uri))
        } else {
            deliverFiles(null)
        }
    }

    private val systemPickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        if (res.resultCode != Activity.RESULT_OK || res.data == null) {
            deliverFiles(null)
            return@registerForActivityResult
        }
        val data = res.data!!
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        if (uris.isEmpty()) deliverFiles(null) else deliverFiles(uris.toTypedArray())
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun ocrBase64(base64: String, cbId: String) {
            ocrExecutor.execute {
                try {
                    val bytes = Base64.decode(base64, Base64.DEFAULT)
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bmp == null) {
                        devolverResultadoOcr(cbId, "")
                        return@execute
                    }
                    val input = InputImage.fromBitmap(bmp, 0)
                    textRecognizer.process(input)
                        .addOnSuccessListener { result ->
                            devolverResultadoOcr(cbId, result.text ?: "")
                        }
                        .addOnFailureListener {
                            devolverResultadoOcr(cbId, "")
                        }
                        .addOnCompleteListener {
                            if (!bmp.isRecycled) bmp.recycle()
                        }
                } catch (_: Exception) {
                    devolverResultadoOcr(cbId, "")
                }
            }
        }

        @JavascriptInterface
        fun setLoadedPhotosContext(contextJson: String) {
            try {
                val obj = JSONObject(contextJson)
                val arr: JSONArray = obj.optJSONArray("items") ?: JSONArray()
                val lista = ArrayList<LoadedPhotoRef>(arr.length())
                for (i in 0 until arr.length()) {
                    val it = arr.optJSONObject(i) ?: continue
                    val inCaja = it.optBoolean("inCaja", false)
                    val rawLabel = it.optString("label", "").trim()
                    val rawToast = it.optString("toastMsg", "").trim()
                    val labelFinal = when {
                        rawLabel.isNotEmpty() -> rawLabel
                        inCaja -> "✓ En Una caja"
                        else -> "✓ En Varias cajas"
                    }
                    val toastFinal = when {
                        rawToast.isNotEmpty() -> rawToast
                        inCaja -> "Ya está añadida en la pestaña Una caja"
                        else -> "Ya está añadida en la pestaña Varias cajas"
                    }
                    lista.add(
                        LoadedPhotoRef(
                            mediaId = it.optLong("mediaId", 0L),
                            fileNameNorm = normalizarNombreArchivo(it.optString("fileName", "")),
                            dateMs = it.optLong("dateMs", 0L),
                            inCaja = inCaja,
                            label = labelFinal,
                            toastMsg = toastFinal
                        )
                    )
                }
                loadedPhotosRefs = lista
            } catch (_: Exception) {
                loadedPhotosRefs = emptyList()
            }
        }

        @JavascriptInterface
        fun openGallerySingle(vista: String) {
            runOnUiThread {
                conPermisos(permisosGaleria()) {
                    abrirGaleriaNativaGps(isMultiple = false, vistaDirecta = vista)
                }
            }
        }

        @JavascriptInterface
        fun enqueueUpload(payloadJson: String): Boolean {
            return UploadForegroundService.enqueueItem(this@MainActivity, payloadJson)
        }

        @JavascriptInterface
        fun retryPendingUploads() {
            UploadForegroundService.retryFailed(this@MainActivity)
        }

        @JavascriptInterface
        fun getUploadQueueState(): String {
            return UploadForegroundService.getQueueStateJson(this@MainActivity)
        }

        @JavascriptInterface
        fun consumePendingNotificationTarget(): String {
            return pendingNotificationTarget.getAndSet(null) ?: ""
        }

        @JavascriptInterface
        fun consumePendingSharedBatch(): String? {
            return pendingSharedBatchJson.getAndSet(null)
        }

        @JavascriptInterface
        fun clearSharedBatch(batchId: String) {
            limpiarLoteCompartido(batchId)
        }
    }

    private fun sharedInboxRoot(): File {
        val dir = File(cacheDir, SHARED_INBOX_DIR)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun purgarSharedInboxAntiguo() {
        sharedExecutor.execute {
            try {
                val root = sharedInboxRoot()
                val limite = System.currentTimeMillis() - SHARED_TTL_MS
                root.listFiles()?.forEach { child ->
                    if (!sharedBatches.containsKey(child.name) && child.lastModified() < limite) {
                        child.deleteRecursively()
                    }
                }
            } catch (_: Exception) {}
        }
    }

    private fun limpiarLoteCompartido(batchId: String?) {
        val cleanId = batchId?.trim() ?: return
        if (!BATCH_ID_REGEX.matches(cleanId)) return
        sharedBatches.remove(cleanId)
        pendingSharedBatchJson.updateAndGet { current ->
            if (current != null && current.contains("\"$cleanId\"")) null else current
        }
        sharedExecutor.execute {
            try {
                val root = sharedInboxRoot()
                val target = File(root, cleanId)
                val rootCanon = root.canonicalPath
                val targetCanon = target.canonicalPath
                if (targetCanon.startsWith(rootCanon + File.separator) && target.exists()) {
                    target.deleteRecursively()
                }
            } catch (_: Exception) {}
        }
    }

    private fun notificarFotosCompartidasAWeb() {
        if (!webViewReady) return
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidSharedPhotosReady && window.onAndroidSharedPhotosReady();",
                null
            )
        }
    }

    private fun extraerUrisCompartidas(intent: Intent?): List<Uri> {
        if (intent == null) return emptyList()
        if (intent.getBooleanExtra(EXTRA_SHARE_CONSUMED, false)) return emptyList()
        val action = intent.action ?: return emptyList()
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return emptyList()

        val uris = LinkedHashSet<Uri>()

        if (action == Intent.ACTION_SEND) {
            val streamUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            }
            if (streamUri != null) uris.add(streamUri)
        } else {
            val streamList = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            }
            streamList?.forEach { uri -> if (uri != null) uris.add(uri) }
        }

        if (uris.isEmpty()) {
            val clip = intent.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) {
                    clip.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            }
        }

        if (uris.isNotEmpty()) {
            intent.putExtra(EXTRA_SHARE_CONSUMED, true)
        }
        return uris.toList()
    }

    private fun abrirStreamUriCompartida(uri: Uri): InputStream? {
        return try {
            if ("file".equals(uri.scheme, ignoreCase = true)) {
                val p = uri.path ?: return null
                FileInputStream(File(p))
            } else {
                val esMediaStore = "content".equals(uri.scheme, ignoreCase = true) &&
                    MediaStore.AUTHORITY.equals(uri.authority, ignoreCase = true)
                val tienePermLoc = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.ACCESS_MEDIA_LOCATION
                ) == PackageManager.PERMISSION_GRANTED

                if (esMediaStore && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && tienePermLoc) {
                    val origUri = try {
                        MediaStore.setRequireOriginal(uri)
                    } catch (_: Exception) {
                        uri
                    }
                    try {
                        contentResolver.openInputStream(origUri)
                    } catch (_: Exception) {
                        contentResolver.openInputStream(uri)
                    }
                } else {
                    contentResolver.openInputStream(uri)
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun leerNombreOriginalUri(uri: Uri): String? {
        try {
            if ("content".equals(uri.scheme, ignoreCase = true)) {
                contentResolver.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME),
                    null,
                    null,
                    null
                )?.use { cur ->
                    if (cur.moveToFirst()) {
                        val idx = cur.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (idx >= 0) {
                            val name = cur.getString(idx)?.trim()
                            if (!name.isNullOrEmpty()) return name
                        }
                    }
                }
            }
        } catch (_: Exception) {}

        return try {
            val seg = uri.lastPathSegment?.substringAfterLast('/')?.trim()
            if (!seg.isNullOrEmpty()) seg else null
        } catch (_: Exception) {
            null
        }
    }

    private fun leerLastModifiedSeguro(uri: Uri): Long {
        val fallback = System.currentTimeMillis()
        try {
            if ("file".equals(uri.scheme, ignoreCase = true)) {
                val p = uri.path
                if (!p.isNullOrBlank()) {
                    val lm = File(p).lastModified()
                    if (lm > 0L) return lm
                }
                return fallback
            }
            if (!"content".equals(uri.scheme, ignoreCase = true)) return fallback

            if (MediaStore.AUTHORITY.equals(uri.authority, ignoreCase = true)) {
                try {
                    contentResolver.query(
                        uri,
                        arrayOf(MediaStore.Images.Media.DATE_TAKEN, MediaStore.Images.Media.DATE_MODIFIED),
                        null,
                        null,
                        null
                    )?.use { cur ->
                        if (cur.moveToFirst()) {
                            val idxTaken = cur.getColumnIndex(MediaStore.Images.Media.DATE_TAKEN)
                            if (idxTaken >= 0 && !cur.isNull(idxTaken)) {
                                val taken = cur.getLong(idxTaken)
                                if (taken > 0L) return taken
                            }
                            val idxMod = cur.getColumnIndex(MediaStore.Images.Media.DATE_MODIFIED)
                            if (idxMod >= 0 && !cur.isNull(idxMod)) {
                                val modSec = cur.getLong(idxMod)
                                if (modSec > 0L) return modSec * 1000L
                            }
                        }
                    }
                } catch (_: Exception) {}
            }

            try {
                contentResolver.query(
                    uri,
                    arrayOf(DocumentsContract.Document.COLUMN_LAST_MODIFIED),
                    null,
                    null,
                    null
                )?.use { cur ->
                    if (cur.moveToFirst()) {
                        val idx = cur.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                        if (idx >= 0 && !cur.isNull(idx)) {
                            val lm = cur.getLong(idx)
                            if (lm > 0L) return lm
                        }
                    }
                }
            } catch (_: Exception) {}
        } catch (_: Exception) {}
        return fallback
    }

    private fun mimeDesdeExtension(name: String?): String? {
        val lower = name?.lowercase(Locale.ROOT)?.trim() ?: return null
        val dot = lower.lastIndexOf('.')
        if (dot < 0 || dot == lower.length - 1) return null
        return when (lower.substring(dot + 1)) {
            "jpg", "jpeg", "jpe" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "heic" -> "image/heic"
            "heif" -> "image/heif"
            "gif" -> "image/gif"
            "bmp" -> "image/bmp"
            "avif" -> "image/avif"
            else -> null
        }
    }

    private fun extensionDesdeMime(mime: String): String {
        return when (mime.lowercase(Locale.ROOT)) {
            "image/png" -> "png"
            "image/webp" -> "webp"
            "image/heic" -> "heic"
            "image/heif" -> "heif"
            "image/gif" -> "gif"
            "image/bmp" -> "bmp"
            "image/avif" -> "avif"
            else -> "jpg"
        }
    }

    private fun detectarMimePorMagicBytes(file: File): String? {
        return try {
            val head = ByteArray(16)
            val read = FileInputStream(file).use { it.read(head) }
            if (read < 4) return null

            if ((head[0].toInt() and 0xFF) == 0xFF &&
                (head[1].toInt() and 0xFF) == 0xD8 &&
                (head[2].toInt() and 0xFF) == 0xFF
            ) {
                return "image/jpeg"
            }
            if (read >= 8 &&
                (head[0].toInt() and 0xFF) == 0x89 &&
                head[1].toInt() == 0x50 &&
                head[2].toInt() == 0x4E &&
                head[3].toInt() == 0x47 &&
                head[4].toInt() == 0x0D &&
                head[5].toInt() == 0x0A &&
                head[6].toInt() == 0x1A &&
                head[7].toInt() == 0x0A
            ) {
                return "image/png"
            }
            if (head[0].toInt() == 0x47 && head[1].toInt() == 0x49 && head[2].toInt() == 0x46 && head[3].toInt() == 0x38) {
                return "image/gif"
            }
            if (read >= 12 &&
                head[0].toInt() == 0x52 && head[1].toInt() == 0x49 && head[2].toInt() == 0x46 && head[3].toInt() == 0x46 &&
                head[8].toInt() == 0x57 && head[9].toInt() == 0x45 && head[10].toInt() == 0x42 && head[11].toInt() == 0x50
            ) {
                return "image/webp"
            }
            if (head[0].toInt() == 0x42 && head[1].toInt() == 0x4D) {
                return "image/bmp"
            }
            if (read >= 12 &&
                head[4].toInt() == 0x66 && head[5].toInt() == 0x74 && head[6].toInt() == 0x79 && head[7].toInt() == 0x70
            ) {
                val brand = String(head, 8, 4, Charsets.US_ASCII).lowercase(Locale.ROOT)
                when (brand) {
                    "heic", "heix", "hevc", "hevx" -> return "image/heic"
                    "mif1", "msf1", "heif" -> return "image/heif"
                    "avif", "avis" -> return "image/avif"
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    private fun procesarIntentCompartido(intent: Intent?) {
        val uris = extraerUrisCompartidas(intent)
        if (uris.isEmpty()) return

        sharedExecutor.execute {
            val batchId = "sh_${System.currentTimeMillis()}_${UUID.randomUUID().toString().substring(0, 6)}"
            val batchDir = File(sharedInboxRoot(), batchId)
            if (!batchDir.exists()) batchDir.mkdirs()

            val entries = ArrayList<SharedFileEntry>(uris.size)
            val filesJson = JSONArray()

            for ((idx, uri) in uris.withIndex()) {
                try {
                    val rawMime = try {
                        contentResolver.getType(uri)?.lowercase(Locale.ROOT)?.trim()
                    } catch (_: Exception) {
                        null
                    }
                    val rawName = leerNombreOriginalUri(uri)
                    val extMime = mimeDesdeExtension(rawName)

                    val esNoImagenExplicita = !rawMime.isNullOrEmpty() &&
                        rawMime != "image/*" &&
                        rawMime != "*/*" &&
                        rawMime != "application/octet-stream" &&
                        !rawMime.startsWith("image/") &&
                        extMime == null
                    if (esNoImagenExplicita) continue

                    val input = abrirStreamUriCompartida(uri) ?: continue
                    val destFile = File(batchDir, "item_$idx.bin")
                    input.use { ins ->
                        destFile.outputStream().use { outs ->
                            ins.copyTo(outs)
                        }
                    }

                    val size = destFile.length()
                    if (size <= 0L) {
                        destFile.delete()
                        continue
                    }

                    val magicMime = detectarMimePorMagicBytes(destFile)
                    val mimeConcretoResolver = if (!rawMime.isNullOrEmpty() && rawMime.startsWith("image/") && rawMime != "image/*") {
                        rawMime
                    } else {
                        null
                    }
                    val mimeFinal = magicMime ?: mimeConcretoResolver ?: extMime
                    if (mimeFinal == null) {
                        destFile.delete()
                        continue
                    }

                    val baseName = (rawName ?: "")
                        .substringAfterLast('/')
                        .substringAfterLast('\\')
                        .replace(Regex("[\\r\\n\\t]"), " ")
                        .trim()
                    val ext = extensionDesdeMime(mimeFinal)
                    val originalName = when {
                        baseName.isEmpty() -> "shared_${idx + 1}.$ext"
                        baseName.contains('.') -> baseName
                        else -> "$baseName.$ext"
                    }

                    val lastMod = leerLastModifiedSeguro(uri)
                    val entryIndex = entries.size
                    entries.add(
                        SharedFileEntry(
                            file = destFile,
                            originalName = originalName,
                            mimeType = mimeFinal,
                            size = size,
                            lastModified = lastMod
                        )
                    )

                    filesJson.put(
                        JSONObject().apply {
                            put("url", "$APP_ORIGIN$SHARED_PATH_PREFIX$batchId/$entryIndex")
                            put("name", originalName)
                            put("type", mimeFinal)
                            put("size", size)
                            put("lastModified", lastMod)
                        }
                    )
                } catch (_: Exception) {}
            }

            if (entries.isEmpty()) {
                try { batchDir.deleteRecursively() } catch (_: Exception) {}
                return@execute
            }

            val payload = JSONObject().apply {
                put("batchId", batchId)
                put("files", filesJson)
            }.toString()

            sharedBatches[batchId] = entries
            val anteriorJson = pendingSharedBatchJson.getAndSet(payload)
            if (!anteriorJson.isNullOrEmpty()) {
                try {
                    val prevId = JSONObject(anteriorJson).optString("batchId", "")
                    if (prevId.isNotEmpty() && prevId != batchId) {
                        limpiarLoteCompartido(prevId)
                    }
                } catch (_: Exception) {}
            }

            notificarFotosCompartidasAWeb()
        }
    }

    private fun interceptarPeticionCompartida(request: WebResourceRequest?): WebResourceResponse? {
        val uri = request?.url ?: return null
        if (!"https".equals(uri.scheme, ignoreCase = true)) return null
        if (!APP_HOST.equals(uri.host, ignoreCase = true)) return null
        val path = uri.path ?: return null
        if (!path.startsWith(SHARED_PATH_PREFIX)) return null

        val noStoreHeaders = mapOf(
            "Cache-Control" to "no-store",
            "Pragma" to "no-cache"
        )

        val parts = path.removePrefix(SHARED_PATH_PREFIX).split('/')
        if (parts.size != 2) {
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", noStoreHeaders, ByteArrayInputStream(ByteArray(0)))
        }
        val batchId = parts[0]
        val index = parts[1].toIntOrNull()
        if (!BATCH_ID_REGEX.matches(batchId) || index == null || index < 0) {
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", noStoreHeaders, ByteArrayInputStream(ByteArray(0)))
        }

        val entry = sharedBatches[batchId]?.getOrNull(index)
        if (entry == null || !entry.file.exists() || !entry.file.isFile) {
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", noStoreHeaders, ByteArrayInputStream(ByteArray(0)))
        }

        return try {
            val rootCanon = sharedInboxRoot().canonicalPath
            val fileCanon = entry.file.canonicalPath
            if (!fileCanon.startsWith(rootCanon + File.separator)) {
                return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", noStoreHeaders, ByteArrayInputStream(ByteArray(0)))
            }
            WebResourceResponse(
                entry.mimeType,
                null,
                200,
                "OK",
                noStoreHeaders,
                FileInputStream(entry.file)
            )
        } catch (_: Exception) {
            WebResourceResponse("text/plain", "utf-8", 500, "Error", noStoreHeaders, ByteArrayInputStream(ByteArray(0)))
        }
    }

    private fun normalizarNombreArchivo(raw: String): String {
        if (raw.isBlank()) return ""
        val sinPref = raw.replace(Regex("^ftth_mid_\\d+__"), "")
        val nfd = Normalizer.normalize(sinPref.trim().lowercase(Locale.ROOT), Normalizer.Form.NFD)
        return nfd
            .replace(Regex("[\\p{InCombiningDiacriticalMarks}]"), "")
            .replace(Regex("[^a-z0-9.]"), "")
    }

    private fun buscarFotoYaCargada(item: PhotoItem, refs: List<LoadedPhotoRef>): LoadedPhotoRef? {
        if (refs.isEmpty()) return null
        // 1) Cruce exacto por MediaStore ID
        for (r in refs) {
            if (r.mediaId > 0L && r.mediaId == item.id) return r
        }
        // 2) Cruce por nombre normalizado + fecha cercana
        val itemNorm = normalizarNombreArchivo(item.name)
        if (itemNorm.isEmpty()) return null
        for (r in refs) {
            if (r.fileNameNorm.isNotEmpty() && r.fileNameNorm == itemNorm) {
                if (r.dateMs <= 0L || item.dateMs <= 0L || abs(r.dateMs - item.dateMs) <= 6000L) {
                    return r
                }
            }
        }
        return null
    }

    private fun despacharNotificacionAWeb(jsonStr: String) {
        val safe = JSONObject.quote(jsonStr)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.abrirElementoDesdeNotificacion && window.abrirElementoDesdeNotificacion($safe);",
                null
            )
        }
    }

    private fun procesarIntentNotificacion(intent: Intent?) {
        if (intent == null) return
        val pueblo = intent.getStringExtra(UploadForegroundService.EXTRA_NOTIF_PUEBLO)?.trim()
        val codigo = intent.getStringExtra(UploadForegroundService.EXTRA_NOTIF_CODIGO)?.trim()
        val tipo = intent.getStringExtra(UploadForegroundService.EXTRA_NOTIF_TIPO)?.trim() ?: ""

        if (pueblo.isNullOrEmpty() || codigo.isNullOrEmpty()) return

        intent.removeExtra(UploadForegroundService.EXTRA_NOTIF_PUEBLO)
        intent.removeExtra(UploadForegroundService.EXTRA_NOTIF_CODIGO)
        intent.removeExtra(UploadForegroundService.EXTRA_NOTIF_TIPO)

        val jsonStr = JSONObject().apply {
            put("pueblo", pueblo)
            put("codigo", codigo)
            put("tipo", tipo)
        }.toString()

        if (webViewReady) {
            pendingNotificationTarget.set(null)
            despacharNotificacionAWeb(jsonStr)
        } else {
            pendingNotificationTarget.set(jsonStr)
        }
    }

    private fun devolverResultadoOcr(cbId: String, rawText: String) {
        val safeId = JSONObject.quote(cbId)
        val safeTxt = JSONObject.quote(rawText)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidOcrResult && window.onAndroidOcrResult($safeId, $safeTxt);",
                null
            )
        }
    }

    private fun enviarProgresoSubidaAWeb(stateJson: String) {
        if (!webViewReady) return
        val safe = JSONObject.quote(stateJson)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidUploadProgress && window.onAndroidUploadProgress($safe);",
                null
            )
        }
    }

    private fun enviarSubidaCompletadaAWeb(resultJson: String) {
        if (!webViewReady) return
        val safe = JSONObject.quote(resultJson)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.onAndroidUploadComplete && window.onAndroidUploadComplete($safe);",
                null
            )
        }
    }

    private fun activarListenerYSincronizarSubidas() {
        UploadForegroundService.setListener(uploadListener)
        val pendientes = UploadForegroundService.drainCompletedBuffer()
        for (ev in pendientes) {
            enviarSubidaCompletadaAWeb(ev)
        }
        enviarProgresoSubidaAWeb(UploadForegroundService.getQueueStateJson(this))
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#09090b")
        window.navigationBarColor = Color.parseColor("#09090b")

        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#09090b"))
        setContentView(webView)

        val ws = webView.settings
        ws.javaScriptEnabled = true
        ws.domStorageEnabled = true
        ws.databaseEnabled = true
        ws.allowFileAccess = true
        ws.allowContentAccess = true
        ws.setGeolocationEnabled(true)
        ws.mediaPlaybackRequiresUserGesture = false
        ws.useWideViewPort = true
        ws.loadWithOverviewMode = true
        ws.javaScriptCanOpenWindowsAutomatically = true
        ws.setSupportMultipleWindows(false)
        ws.cacheMode = WebSettings.LOAD_DEFAULT

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(AndroidBridge(), "AndroidFTTH")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val intercepted = interceptarPeticionCompartida(request)
                if (intercepted != null) return intercepted
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val host = uri.host?.lowercase() ?: ""
                if (host == APP_HOST) return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } catch (_: Exception) {
                    false
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                webViewReady = true
                activarListenerYSincronizarSubidas()
                if (pendingNotificationTarget.get() != null) {
                    webView.postDelayed({
                        val pendiente = pendingNotificationTarget.getAndSet(null)
                        if (!pendiente.isNullOrEmpty()) {
                            despacharNotificacionAWeb(pendiente)
                        }
                    }, 400L)
                }
                if (pendingSharedBatchJson.get() != null) {
                    webView.postDelayed({
                        if (pendingSharedBatchJson.get() != null) {
                            notificarFotosCompartidasAWeb()
                        }
                    }, 350L)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                callback?.invoke(origin, true, false)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.grant(request.resources)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                deliverFiles(null)
                pendingFileCallback = filePathCallback

                val accept = fileChooserParams?.acceptTypes?.joinToString(",")?.lowercase() ?: ""
                val isMultiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val isCapture = fileChooserParams?.isCaptureEnabled == true

                when {
                    accept.contains("dxf") -> abrirSelectorSistema(isMultiple, "*/*")
                    isCapture -> conPermisos(arrayOf(Manifest.permission.CAMERA)) { abrirCamaraNativa() }
                    else -> conPermisos(permisosGaleria()) { abrirGaleriaNativaGps(isMultiple, null) }
                }
                return true
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(typeof window.handleAndroidBack==='function'?window.handleAndroidBack():'EXIT')"
                ) { res ->
                    val clean = res?.replace("\"", "")?.trim() ?: "EXIT"
                    if (clean != "HANDLED") {
                        runOnUiThread { moveTaskToBack(true) }
                    }
                }
            }
        })

        purgarSharedInboxAntiguo()
        procesarIntentNotificacion(intent)
        procesarIntentCompartido(intent)
        solicitarPermisosIniciales()
        webView.loadUrl(APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        procesarIntentNotificacion(intent)
        procesarIntentCompartido(intent)
    }

    override fun onResume() {
        super.onResume()
        if (webViewReady) activarListenerYSincronizarSubidas()
    }

    override fun onPause() {
        UploadForegroundService.setListener(null)
        super.onPause()
    }

    override fun onDestroy() {
        UploadForegroundService.setListener(null)
        ocrExecutor.shutdownNow()
        sharedExecutor.shutdownNow()
        try { textRecognizer.close() } catch (_: Exception) {}
        super.onDestroy()
    }

    private fun deliverFiles(uris: Array<Uri>?) {
        val cb = pendingFileCallback
        pendingFileCallback = null
        cb?.onReceiveValue(uris)
    }

    private fun permisosGaleria(): Array<String> {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.ACCESS_MEDIA_LOCATION
            )
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> arrayOf(
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.ACCESS_MEDIA_LOCATION
            )
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun esAccesoParcialAndroid14(): Boolean {
        if (Build.VERSION.SDK_INT < 34) return false
        val full = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
        val partial = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED
        return !full && partial
    }

    private fun solicitarPermisosIniciales() {
        val todos = mutableListOf(
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        todos.addAll(permisosGaleria())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            todos.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val faltan = todos.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (faltan.isNotEmpty()) {
            permLauncher.launch(faltan.toTypedArray())
        }
    }

    private fun conPermisos(perms: Array<String>, onOk: () -> Unit) {
        val faltan = perms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (faltan.isEmpty() || esAccesoParcialAndroid14()) {
            onOk()
        } else {
            pendingActionAfterPerm = onOk
            permLauncher.launch(faltan.toTypedArray())
        }
    }

    private fun abrirCamaraNativa() {
        try {
            limpiarCacheAntigua()
            val file = File(cacheDir, "ftth_cam_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", file)
            pendingCameraFile = file
            pendingCameraUri = uri

            val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            cameraLauncher.launch(intent)
        } catch (e: Exception) {
            Toast.makeText(this, "Error abriendo cámara: ${e.message}", Toast.LENGTH_SHORT).show()
            deliverFiles(null)
        }
    }

    private fun abrirSelectorSistema(isMultiple: Boolean, mime: String) {
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mime
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, isMultiple)
            }
            systemPickerLauncher.launch(intent)
        } catch (_: Exception) {
            deliverFiles(null)
        }
    }

    private fun limpiarCacheAntigua() {
        try {
            val limite = System.currentTimeMillis() - 3600_000L
            cacheDir.listFiles()?.forEach { f ->
                if (f.name.startsWith("ftth_") && f.lastModified() < limite) {
                    f.delete()
                }
            }
        } catch (_: Exception) {}
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun abrirStreamOriginal(photoId: Long) = try {
        val baseUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, photoId)
        val origUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try { MediaStore.setRequireOriginal(baseUri) } catch (_: Exception) { baseUri }
        } else baseUri
        try {
            contentResolver.openInputStream(origUri)
        } catch (_: Exception) {
            contentResolver.openInputStream(baseUri)
        }
    } catch (_: Exception) { null }

    private fun parsearFechaExifMs(raw: String?, fallbackMs: Long): Long {
        if (raw.isNullOrBlank()) return fallbackMs
        return try {
            val sdf = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US)
            sdf.parse(raw.trim())?.time ?: fallbackMs
        } catch (_: Exception) { fallbackMs }
    }

    private fun procesarFotoOriginalParaBridge(item: PhotoItem, vista: String): JSONObject? {
        val tmpFile = File(cacheDir, "ftth_bridge_${item.id}_${System.currentTimeMillis()}.jpg")
        try {
            val input = abrirStreamOriginal(item.id) ?: return null
            input.use { ins -> tmpFile.outputStream().use { outs -> ins.copyTo(outs) } }

            var lat: Double? = null
            var lng: Double? = null
            var gpsAcc: Double? = null
            var dateMs = item.dateMs
            var orientation = ExifInterface.ORIENTATION_NORMAL
            try {
                val exif = ExifInterface(tmpFile.absolutePath)
                val ll = exif.latLong
                if (ll != null && ll.size == 2 && (abs(ll[0]) > 0.01 || abs(ll[1]) > 0.01)) {
                    lat = ll[0]
                    lng = ll[1]
                }
                val accRaw = exif.getAttributeDouble(ExifInterface.TAG_GPS_H_POSITIONING_ERROR, -1.0)
                if (accRaw > 0.0) {
                    gpsAcc = accRaw
                }
                dateMs = parsearFechaExifMs(exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL), item.dateMs)
                orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            } catch (_: Exception) {}

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(tmpFile.absolutePath, bounds)
            var sample = 1
            val maxSrc = maxOf(bounds.outWidth, bounds.outHeight)
            while (maxSrc / sample > 2200) sample *= 2

            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            var bmp = BitmapFactory.decodeFile(tmpFile.absolutePath, opts) ?: return null

            val rotDeg = when (orientation) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
            val maxDim = 1600f
            val scale = minOf(1f, maxDim / maxOf(bmp.width, bmp.height).toFloat())
            if (rotDeg != 0f || scale < 0.99f) {
                val mtx = Matrix().apply {
                    if (scale < 0.99f) postScale(scale, scale)
                    if (rotDeg != 0f) postRotate(rotDeg)
                }
                val transformed = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, mtx, true)
                if (transformed != bmp) bmp.recycle()
                bmp = transformed
            }

            val baos = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 84, baos)
            bmp.recycle()

            val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            return JSONObject().apply {
                put("base64", b64)
                put("fileName", item.name)
                put("vista", vista)
                put("dateMs", dateMs)
                put("mediaId", item.id)
                if (lat != null && lng != null) {
                    put("lat", lat)
                    put("lng", lng)
                }
                if (gpsAcc != null) {
                    put("gpsAcc", gpsAcc)
                }
            }
        } catch (_: Exception) {
            return null
        } finally {
            try { tmpFile.delete() } catch (_: Exception) {}
        }
    }

    private data class CellHolder(
        val img: ImageView,
        val selOverlay: View,
        val selBadge: TextView,
        val loadedDim: View,
        val loadedBadge: TextView
    )

    // ==================== GALERÍA NATIVA DINÁMICA ("✓ En Una caja" VERDE · "✓ En Varias cajas" AZUL) ====================
    private fun abrirGaleriaNativaGps(isMultiple: Boolean, vistaDirecta: String?) {
        val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        var resuelto = false
        val snapshotLoadedRefs = loadedPhotosRefs

        val bgExecutor = Executors.newFixedThreadPool(4)
        val thumbCache = object : LruCache<Long, Bitmap>(24 * 1024 * 1024) {
            override fun sizeOf(key: Long, value: Bitmap): Int = value.byteCount
        }

        val fotosVisibles = mutableListOf<PhotoItem>()
        val seleccionadas = LinkedHashSet<PhotoItem>()
        var soloCamara = true
        var offsetActual = 0
        var hayMasFotos = false
        val pageSize = 120

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#09090b"))
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#121216"))
            setPadding(dp(14), dp(12), dp(12), dp(12))
        }

        val titleTv = TextView(this).apply {
            text = when {
                vistaDirecta != null -> "🖼️ $vistaDirecta"
                isMultiple -> "🖼️ Elegir fotos"
                else -> "🖼️ Elegir foto"
            }
            setTextColor(Color.WHITE)
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val btnFiltro = Button(this).apply {
            text = "Cámara"
            textSize = 11.5f
            setTextColor(Color.parseColor("#38bdf8"))
            isAllCaps = false
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1c1c24"))
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Color.parseColor("#3338bdf8"))
            }
            setPadding(dp(10), dp(4), dp(10), dp(4))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(34)).apply {
                marginEnd = dp(6)
            }
        }

        val btnOtros = Button(this).apply {
            text = "📁"
            textSize = 14f
            setTextColor(Color.WHITE)
            visibility = if (vistaDirecta == null) View.VISIBLE else View.GONE
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1c1c24"))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(34)).apply {
                marginEnd = dp(6)
            }
        }

        val btnCerrar = Button(this).apply {
            text = "✕"
            textSize = 14f
            setTextColor(Color.parseColor("#f87171"))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#271619"))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(34))
        }

        header.addView(titleTv)
        header.addView(btnFiltro)
        header.addView(btnOtros)
        header.addView(btnCerrar)
        root.addView(header)

        if (esAccesoParcialAndroid14()) {
            val warnBar = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.parseColor("#3b2606"))
                setPadding(dp(12), dp(8), dp(10), dp(8))
            }
            val warnTv = TextView(this).apply {
                text = "⚠️ Acceso parcial a fotos"
                setTextColor(Color.parseColor("#fde68a"))
                textSize = 11.5f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            val btnPerm = Button(this).apply {
                text = "Permitir todo"
                textSize = 11f
                isAllCaps = false
                setTextColor(Color.parseColor("#09090b"))
                setTypeface(null, Typeface.BOLD)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#fbbf24"))
                    cornerRadius = dp(10).toFloat()
                }
                setPadding(dp(10), dp(4), dp(10), dp(4))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(30))
                setOnClickListener {
                    try {
                        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                            data = Uri.fromParts("package", packageName, null)
                        }
                        startActivity(intent)
                    } catch (_: Exception) {}
                }
            }
            warnBar.addView(warnTv)
            warnBar.addView(btnPerm)
            root.addView(warnBar)
        }

        val infoTv = TextView(this).apply {
            text = "Cargando fotos..."
            setTextColor(Color.parseColor("#a1a1aa"))
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(18), dp(16), dp(10))
        }
        root.addView(infoTv)

        val cellSize = (resources.displayMetrics.widthPixels - dp(16)) / 3
        val grid = GridView(this).apply {
            numColumns = 3
            horizontalSpacing = dp(3)
            verticalSpacing = dp(3)
            setPadding(dp(4), dp(4), dp(4), dp(4))
            clipToPadding = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        root.addView(grid)

        val btnMas = Button(this).apply {
            text = "⬇️ Cargar más"
            textSize = 12.5f
            isAllCaps = false
            setTextColor(Color.parseColor("#7dd3fc"))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#181822"))
                cornerRadius = dp(12).toFloat()
                setStroke(dp(1), Color.parseColor("#3338bdf8"))
            }
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(40)).apply {
                setMargins(dp(12), dp(6), dp(12), dp(4))
            }
            visibility = View.GONE
        }
        root.addView(btnMas)

        val btnConfirm = Button(this).apply {
            text = "Selecciona fotos"
            textSize = 14f
            isAllCaps = false
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            isEnabled = false
            alpha = 0.45f
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#059669"))
                cornerRadius = dp(14).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50)).apply {
                setMargins(dp(12), dp(6), dp(12), dp(12))
            }
            visibility = if (isMultiple) View.VISIBLE else View.GONE
        }
        root.addView(btnConfirm)

        fun actualizarBotonConfirmar() {
            val n = seleccionadas.size
            btnConfirm.isEnabled = n > 0
            btnConfirm.alpha = if (n > 0) 1f else 0.45f
            btnConfirm.text = if (n > 0) {
                "✅ Añadir $n ${if (n == 1) "foto" else "fotos"}"
            } else {
                "Selecciona fotos"
            }
        }

        fun entregarSeleccionadas(lista: List<PhotoItem>) {
            if (resuelto) return
            resuelto = true
            btnConfirm.isEnabled = false
            btnConfirm.text = "Preparando..."
            titleTv.text = "Preparando ${lista.size} ${if (lista.size == 1) "foto" else "fotos"}..."

            bgExecutor.execute {
                limpiarCacheAntigua()

                if (vistaDirecta != null && lista.isNotEmpty()) {
                    val json = procesarFotoOriginalParaBridge(lista[0], vistaDirecta)
                    runOnUiThread {
                        bgExecutor.shutdownNow()
                        if (dialog.isShowing) dialog.dismiss()
                        if (json != null) {
                            val safe = JSONObject.quote(json.toString())
                            webView.evaluateJavascript("window.onAndroidNativePhoto && window.onAndroidNativePhoto($safe);", null)
                        }
                    }
                    return@execute
                }

                val outUris = mutableListOf<Uri>()
                for (item in lista) {
                    try {
                        val input = abrirStreamOriginal(item.id)
                        if (input != null) {
                            val cleanBase = item.name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                            val safeName = if (cleanBase.contains('.')) cleanBase else "$cleanBase.jpg"
                            val outFile = File(cacheDir, "ftth_mid_${item.id}__$safeName")
                            input.use { ins -> outFile.outputStream().use { outs -> ins.copyTo(outs) } }
                            if (item.dateMs > 0L) outFile.setLastModified(item.dateMs)
                            val fpUri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", outFile)
                            outUris.add(fpUri)
                        }
                    } catch (_: Exception) {}
                }

                runOnUiThread {
                    bgExecutor.shutdownNow()
                    if (dialog.isShowing) dialog.dismiss()
                    if (outUris.isEmpty()) deliverFiles(null) else deliverFiles(outUris.toTypedArray())
                }
            }
        }

        val adapter = object : BaseAdapter() {
            override fun getCount(): Int = fotosVisibles.size
            override fun getItem(position: Int): PhotoItem = fotosVisibles[position]
            override fun getItemId(position: Int): Long = fotosVisibles[position].id

            override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
                val frame: FrameLayout
                val h: CellHolder

                if (convertView == null) {
                    frame = FrameLayout(this@MainActivity).apply {
                        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, cellSize)
                        setBackgroundColor(Color.parseColor("#18181d"))
                    }
                    val img = ImageView(this@MainActivity).apply {
                        scaleType = ImageView.ScaleType.CENTER_CROP
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    val selOverlay = View(this@MainActivity).apply {
                        setBackgroundColor(Color.parseColor("#5538bdf8"))
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    val selBadge = TextView(this@MainActivity).apply {
                        setTextColor(Color.WHITE)
                        textSize = 12f
                        setTypeface(null, Typeface.BOLD)
                        gravity = Gravity.CENTER
                        background = GradientDrawable().apply {
                            setColor(Color.parseColor("#0284c7"))
                            cornerRadius = dp(13).toFloat()
                            setStroke(dp(2), Color.WHITE)
                        }
                        layoutParams = FrameLayout.LayoutParams(dp(26), dp(26), Gravity.TOP or Gravity.END).apply {
                            setMargins(0, dp(6), dp(6), 0)
                        }
                    }
                    val loadedDim = View(this@MainActivity).apply {
                        setBackgroundColor(Color.parseColor("#6609090b"))
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    val loadedBadge = TextView(this@MainActivity).apply {
                        setTextColor(Color.WHITE)
                        textSize = 9.5f
                        setTypeface(null, Typeface.BOLD)
                        gravity = Gravity.CENTER
                        maxLines = 1
                        ellipsize = TextUtils.TruncateAt.END
                        setPadding(dp(6), dp(3), dp(6), dp(3))
                        layoutParams = FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                        ).apply {
                            setMargins(dp(4), 0, dp(4), dp(6))
                        }
                    }

                    frame.addView(img)
                    frame.addView(selOverlay)
                    frame.addView(selBadge)
                    frame.addView(loadedDim)
                    frame.addView(loadedBadge)

                    h = CellHolder(img, selOverlay, selBadge, loadedDim, loadedBadge)
                    frame.tag = h
                } else {
                    frame = convertView as FrameLayout
                    h = frame.tag as CellHolder
                }

                val item = fotosVisibles[position]
                val loadedRef = buscarFotoYaCargada(item, snapshotLoadedRefs)

                if (loadedRef != null) {
                    h.selOverlay.visibility = View.GONE
                    h.selBadge.visibility = View.GONE
                    h.loadedDim.visibility = View.VISIBLE
                    h.loadedBadge.visibility = View.VISIBLE
                    h.loadedBadge.text = loadedRef.label

                    if (loadedRef.inCaja) {
                        h.loadedBadge.setTextColor(Color.parseColor("#d1fae5"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd047857"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parseColor("#6ee7b7"))
                        }
                    } else {
                        h.loadedBadge.setTextColor(Color.parseColor("#e0f2fe"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd0369a1"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parseColor("#7dd3fc"))
                        }
                    }
                } else {
                    h.loadedDim.visibility = View.GONE
                    h.loadedBadge.visibility = View.GONE
                    val idxSel = seleccionadas.indexOf(item)
                    if (idxSel >= 0) {
                        h.selOverlay.visibility = View.VISIBLE
                        h.selBadge.visibility = View.VISIBLE
                        h.selBadge.text = (idxSel + 1).toString()
                    } else {
                        h.selOverlay.visibility = View.GONE
                        h.selBadge.visibility = View.GONE
                    }
                }

                h.img.tag = item.id
                val cached = thumbCache.get(item.id)
                if (cached != null) {
                    h.img.setImageBitmap(cached)
                } else {
                    h.img.setImageBitmap(null)
                    bgExecutor.execute {
                        val bmp = try {
                            val u = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, item.id)
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                contentResolver.loadThumbnail(u, Size(240, 240), null)
                            } else {
                                @Suppress("DEPRECATION")
                                MediaStore.Images.Thumbnails.getThumbnail(
                                    contentResolver, item.id, MediaStore.Images.Thumbnails.MINI_KIND, null
                                )
                            }
                        } catch (_: Exception) { null }

                        if (bmp != null) {
                            thumbCache.put(item.id, bmp)
                            runOnUiThread {
                                if (h.img.tag == item.id) h.img.setImageBitmap(bmp)
                            }
                        }
                    }
                }
                return frame
            }
        }

        grid.adapter = adapter

        fun cargarPaginaFotos(reiniciar: Boolean) {
            if (reiniciar) {
                offsetActual = 0
                fotosVisibles.clear()
                adapter.notifyDataSetChanged()
                infoTv.visibility = View.VISIBLE
                infoTv.text = "Cargando fotos..."
                btnMas.visibility = View.GONE
            } else {
                btnMas.isEnabled = false
                btnMas.text = "Cargando..."
            }

            val filtroCam = soloCamara
            val offsetReq = offsetActual

            bgExecutor.execute {
                val cargadas = mutableListOf<PhotoItem>()
                var quedanMas = false

                val proj = arrayOf(
                    MediaStore.Images.Media._ID,
                    MediaStore.Images.Media.DISPLAY_NAME,
                    MediaStore.Images.Media.DATE_TAKEN,
                    MediaStore.Images.Media.DATE_MODIFIED,
                    MediaStore.Images.Media.BUCKET_DISPLAY_NAME
                )

                val selection = if (filtroCam) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        "${MediaStore.Images.Media.RELATIVE_PATH} LIKE ? OR LOWER(${MediaStore.Images.Media.BUCKET_DISPLAY_NAME}) LIKE ?"
                    } else {
                        "LOWER(${MediaStore.Images.Media.BUCKET_DISPLAY_NAME}) LIKE ? OR LOWER(${MediaStore.Images.Media.BUCKET_DISPLAY_NAME}) LIKE ?"
                    }
                } else null

                val selectionArgs = if (filtroCam) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        arrayOf("DCIM/%", "%camera%")
                    } else {
                        arrayOf("%camera%", "%dcim%")
                    }
                } else null

                try {
                    contentResolver.query(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        proj,
                        selection,
                        selectionArgs,
                        "${MediaStore.Images.Media.DATE_ADDED} DESC"
                    )?.use { cur ->
                        val idxId = cur.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
                        val idxName = cur.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
                        val idxTaken = cur.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN)
                        val idxMod = cur.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_MODIFIED)
                        val idxBucket = cur.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)

                        if (cur.moveToPosition(offsetReq)) {
                            var count = 0
                            do {
                                if (count >= pageSize) {
                                    quedanMas = true
                                    break
                                }
                                val id = cur.getLong(idxId)
                                val name = cur.getString(idxName) ?: "foto.jpg"
                                val taken = cur.getLong(idxTaken)
                                val mod = cur.getLong(idxMod)
                                val bucket = cur.getString(idxBucket) ?: ""
                                val dateMs = if (taken > 0L) taken else mod * 1000L
                                cargadas.add(PhotoItem(id, name, dateMs, bucket))
                                count++
                            } while (cur.moveToNext())
                        }
                    }
                } catch (_: Exception) {}

                runOnUiThread {
                    if (resuelto) return@runOnUiThread
                    fotosVisibles.addAll(cargadas)
                    offsetActual += cargadas.size
                    hayMasFotos = quedanMas

                    btnFiltro.text = if (soloCamara) "Cámara" else "Todas"
                    infoTv.visibility = if (fotosVisibles.isEmpty()) View.VISIBLE else View.GONE
                    if (fotosVisibles.isEmpty()) {
                        infoTv.text = "Sin fotos en Cámara. Prueba «Todas»."
                    }
                    btnMas.visibility = if (hayMasFotos) View.VISIBLE else View.GONE
                    btnMas.isEnabled = true
                    btnMas.text = "⬇️ Cargar más (${fotosVisibles.size})"
                    adapter.notifyDataSetChanged()
                }
            }
        }

        grid.setOnItemClickListener { _, _, position, _ ->
            if (resuelto || position !in fotosVisibles.indices) return@setOnItemClickListener
            val item = fotosVisibles[position]

            val yaCargada = buscarFotoYaCargada(item, snapshotLoadedRefs)
            if (yaCargada != null) {
                Toast.makeText(this@MainActivity, yaCargada.toastMsg, Toast.LENGTH_SHORT).show()
                return@setOnItemClickListener
            }

            if (!isMultiple) {
                entregarSeleccionadas(listOf(item))
            } else {
                if (seleccionadas.contains(item)) seleccionadas.remove(item)
                else seleccionadas.add(item)
                actualizarBotonConfirmar()
                adapter.notifyDataSetChanged()
            }
        }

        btnFiltro.setOnClickListener {
            soloCamara = !soloCamara
            cargarPaginaFotos(true)
        }

        btnMas.setOnClickListener {
            if (hayMasFotos) cargarPaginaFotos(false)
        }

        btnOtros.setOnClickListener {
            if (resuelto) return@setOnClickListener
            resuelto = true
            bgExecutor.shutdownNow()
            dialog.dismiss()
            abrirSelectorSistema(isMultiple, "image/*")
        }

        btnCerrar.setOnClickListener { dialog.cancel() }

        btnConfirm.setOnClickListener {
            if (seleccionadas.isNotEmpty()) entregarSeleccionadas(seleccionadas.toList())
        }

        dialog.setOnCancelListener {
            if (!resuelto) {
                resuelto = true
                bgExecutor.shutdownNow()
                if (vistaDirecta == null) deliverFiles(null)
            }
        }

        dialog.setContentView(root)
        dialog.show()
        cargarPaginaFotos(true)
    }
}
