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
import android.provider.MediaStore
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
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

class MainActivity : AppCompatActivity() {

    private val APP_URL = "https://fibrapura.github.io/ftth-app/"

    private lateinit var webView: WebView
    private var webViewReady = false
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraFile: File? = null
    private var pendingCameraUri: Uri? = null
    private var pendingActionAfterPerm: (() -> Unit)? = null

    @Volatile
    private var loadedPhotosRefs: List<LoadedPhotoRef> = emptyList()

    private val pendingNotificationTarget = AtomicReference<String?>(null)

    private val ocrExecutor = Executors.newSingleThreadExecutor()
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
        val label: String,
        val inTarget: Boolean,
        val inCaja: Boolean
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
                    lista.add(
                        LoadedPhotoRef(
                            mediaId = it.optLong("mediaId", 0L),
                            fileNameNorm = normalizarNombreArchivo(it.optString("fileName", "")),
                            dateMs = it.optLong("dateMs", 0L),
                            label = it.optString("label", "").trim(),
                            inTarget = it.optBoolean("inTarget", false),
                            inCaja = it.optBoolean("inCaja", false)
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
                // Respaldo en arranque en frío si la web no ha consumido aún el destino de notificación
                if (pendingNotificationTarget.get() != null) {
                    webView.postDelayed({
                        val pendiente = pendingNotificationTarget.getAndSet(null)
                        if (!pendiente.isNullOrEmpty()) {
                            despacharNotificacionAWeb(pendiente)
                        }
                    }, 400L)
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

        procesarIntentNotificacion(intent)
        solicitarPermisosIniciales()
        webView.loadUrl(APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        procesarIntentNotificacion(intent)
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
            var dateMs = item.dateMs
            var orientation = ExifInterface.ORIENTATION_NORMAL
            try {
                val exif = ExifInterface(tmpFile.absolutePath)
                val ll = exif.latLong
                if (ll != null && ll.size == 2 && (abs(ll[0]) > 0.01 || abs(ll[1]) > 0.01)) {
                    lat = ll[0]
                    lng = ll[1]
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

    // ==================== GALERÍA NATIVA CON MARCAS "✓ En Caja" Y ANTI-DUPLICADOS ====================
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
                        textSize = 10f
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

                    if (loadedRef.inCaja) {
                        h.loadedBadge.text = "✓ En Caja"
                        h.loadedBadge.setTextColor(Color.parseColor("#d1fae5"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd047857"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parseColor("#6ee7b7"))
                        }
                    } else if (loadedRef.inTarget) {
                        h.loadedBadge.text = "✓ En esta caja"
                        h.loadedBadge.setTextColor(Color.parseColor("#d1fae5"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd047857"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parseColor("#6ee7b7"))
                        }
                    } else {
                        val cleanLbl = loadedRef.label.removePrefix("✓").trim()
                        h.loadedBadge.text = if (cleanLbl.isNotBlank()) "✓ $cleanLbl" else "✓ Cargada"
                        h.loadedBadge.setTextColor(Color.parseColor("#e0f2fe"))
                        h.loadedBadge.background = GradientDrawable().apply {
                            setColor(Color.parseColor("#dd18181f"))
                            cornerRadius = dp(10).toFloat()
                            setStroke(dp(1), Color.parseColor("#38bdf8"))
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
                val cleanLbl = yaCargada.label.removePrefix("✓").trim()
                val msg = when {
                    yaCargada.inCaja -> "Ya está añadida en la pestaña Caja"
                    yaCargada.inTarget -> "Ya está añadida en esta caja"
                    cleanLbl.isNotBlank() -> "Ya está cargada en $cleanLbl"
                    else -> "Esta foto ya está cargada"
                }
                Toast.makeText(this@MainActivity, msg, Toast.LENGTH_SHORT).show()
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
