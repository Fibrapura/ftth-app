package com.fibrapura.ftth

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.LruCache
import android.util.Size
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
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
import java.io.File
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val APP_URL = "https://fibrapura.github.io/ftth-app/"

    private lateinit var webView: WebView
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraFile: File? = null
    private var pendingCameraUri: Uri? = null
    private var pendingActionAfterPerm: (() -> Unit)? = null

    data class PhotoItem(
        val id: Long,
        val name: String,
        val dateMs: Long,
        val bucket: String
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
                    else -> conPermisos(permisosGaleria()) { abrirGaleriaNativaGps(isMultiple) }
                }
                return true
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    moveTaskToBack(true)
                }
            }
        })

        solicitarPermisosIniciales()
        webView.loadUrl(APP_URL)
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

    private fun solicitarPermisosIniciales() {
        val todos = mutableListOf(
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        todos.addAll(permisosGaleria())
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
        if (faltan.isEmpty()) {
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

    // ==================== GALERÍA NATIVA OSCURA CON GPS ORIGINAL INTACTO ====================
    private fun abrirGaleriaNativaGps(isMultiple: Boolean) {
        val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        var resuelto = false

        val bgExecutor = Executors.newFixedThreadPool(4)
        val thumbCache = object : LruCache<Long, Bitmap>(24 * 1024 * 1024) {
            override fun sizeOf(key: Long, value: Bitmap): Int = value.byteCount
        }

        val todasFotos = mutableListOf<PhotoItem>()
        val fotosVisibles = mutableListOf<PhotoItem>()
        val seleccionadas = LinkedHashSet<PhotoItem>()
        var soloCamara = false

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#09090b"))
        }

        // Cabecera
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#121216"))
            setPadding(dp(14), dp(12), dp(12), dp(12))
        }

        val titleTv = TextView(this).apply {
            text = if (isMultiple) "📸 Elegir fotos (GPS intacto)" else "📸 Elegir 1 foto (GPS intacto)"
            setTextColor(Color.WHITE)
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val btnFiltro = Button(this).apply {
            text = "Todas"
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

        // Mensaje de estado/carga
        val infoTv = TextView(this).apply {
            text = "Cargando fotos..."
            setTextColor(Color.parseColor("#a1a1aa"))
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(20), dp(16), dp(10))
        }
        root.addView(infoTv)

        // Cuadrícula de fotos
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

        // Botón inferior confirmar (modo múltiple)
        val btnConfirm = Button(this).apply {
            text = "Selecciona una o más fotos"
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
                setMargins(dp(12), dp(8), dp(12), dp(12))
            }
            visibility = if (isMultiple) View.VISIBLE else View.GONE
        }
        root.addView(btnConfirm)

        fun actualizarBotonConfirmar() {
            val n = seleccionadas.size
            btnConfirm.isEnabled = n > 0
            btnConfirm.alpha = if (n > 0) 1f else 0.45f
            btnConfirm.text = if (n > 0) "✅ Añadir $n foto(s) con GPS" else "Selecciona una o más fotos"
        }

        fun entregarSeleccionadas(lista: List<PhotoItem>) {
            if (resuelto) return
            resuelto = true
            btnConfirm.isEnabled = false
            btnConfirm.text = "Leyendo GPS original..."
            titleTv.text = "Preparando ${lista.size} foto(s)..."

            bgExecutor.execute {
                limpiarCacheAntigua()
                val outUris = mutableListOf<Uri>()
                for (item in lista) {
                    try {
                        val baseUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, item.id)
                        val origUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            try { MediaStore.setRequireOriginal(baseUri) } catch (_: Exception) { baseUri }
                        } else baseUri

                        val input = try {
                            contentResolver.openInputStream(origUri)
                        } catch (_: Exception) {
                            contentResolver.openInputStream(baseUri)
                        }

                        if (input != null) {
                            val ext = if (item.name.lowercase().endsWith(".png")) ".png" else ".jpg"
                            val outFile = File(cacheDir, "ftth_orig_${item.id}_${System.currentTimeMillis()}$ext")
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
                val img: ImageView
                val overlay: View
                val badge: TextView

                if (convertView == null) {
                    frame = FrameLayout(this@MainActivity).apply {
                        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, cellSize)
                        setBackgroundColor(Color.parseColor("#18181d"))
                    }
                    img = ImageView(this@MainActivity).apply {
                        scaleType = ImageView.ScaleType.CENTER_CROP
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    overlay = View(this@MainActivity).apply {
                        setBackgroundColor(Color.parseColor("#5538bdf8"))
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    badge = TextView(this@MainActivity).apply {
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
                    frame.addView(img)
                    frame.addView(overlay)
                    frame.addView(badge)
                    frame.tag = Triple(img, overlay, badge)
                } else {
                    frame = convertView as FrameLayout
                    @Suppress("UNCHECKED_CAST")
                    val triple = frame.tag as Triple<ImageView, View, TextView>
                    img = triple.first
                    overlay = triple.second
                    badge = triple.third
                }

                val item = fotosVisibles[position]
                val idxSel = seleccionadas.indexOf(item)
                if (idxSel >= 0) {
                    overlay.visibility = View.VISIBLE
                    badge.visibility = View.VISIBLE
                    badge.text = (idxSel + 1).toString()
                } else {
                    overlay.visibility = View.GONE
                    badge.visibility = View.GONE
                }

                img.tag = item.id
                val cached = thumbCache.get(item.id)
                if (cached != null) {
                    img.setImageBitmap(cached)
                } else {
                    img.setImageBitmap(null)
                    bgExecutor.execute {
                        val bmp = try {
                            val u = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, item.id)
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                contentResolver.loadThumbnail(u, Size(260, 260), null)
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
                                if (img.tag == item.id) img.setImageBitmap(bmp)
                            }
                        }
                    }
                }
                return frame
            }
        }

        grid.adapter = adapter

        fun aplicarFiltro() {
            fotosVisibles.clear()
            if (soloCamara) {
                fotosVisibles.addAll(todasFotos.filter {
                    val b = it.bucket.lowercase()
                    b.contains("camera") || b.contains("cámara") || b.contains("dcim")
                })
                btnFiltro.text = "Cámara"
            } else {
                fotosVisibles.addAll(todasFotos)
                btnFiltro.text = "Todas"
            }
            infoTv.visibility = if (fotosVisibles.isEmpty()) View.VISIBLE else View.GONE
            if (fotosVisibles.isEmpty()) infoTv.text = "Sin fotos en esta vista. Prueba «Todas» o 📁."
            adapter.notifyDataSetChanged()
        }

        grid.setOnItemClickListener { _, _, position, _ ->
            if (resuelto || position !in fotosVisibles.indices) return@setOnItemClickListener
            val item = fotosVisibles[position]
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
            aplicarFiltro()
        }

        btnOtros.setOnClickListener {
            if (resuelto) return@setOnClickListener
            resuelto = true
            bgExecutor.shutdownNow()
            dialog.dismiss()
            abrirSelectorSistema(isMultiple, "image/*")
        }

        btnCerrar.setOnClickListener {
            dialog.cancel()
        }

        btnConfirm.setOnClickListener {
            if (seleccionadas.isNotEmpty()) entregarSeleccionadas(seleccionadas.toList())
        }

        dialog.setOnCancelListener {
            if (!resuelto) {
                resuelto = true
                bgExecutor.shutdownNow()
                deliverFiles(null)
            }
        }

        dialog.setContentView(root)
        dialog.show()

        // Cargar lista de fotos desde MediaStore en segundo plano
        bgExecutor.execute {
            val cargadas = mutableListOf<PhotoItem>()
            val proj = arrayOf(
                MediaStore.Images.Media._ID,
                MediaStore.Images.Media.DISPLAY_NAME,
                MediaStore.Images.Media.DATE_TAKEN,
                MediaStore.Images.Media.DATE_MODIFIED,
                MediaStore.Images.Media.BUCKET_DISPLAY_NAME
            )
            try {
                contentResolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    proj,
                    null,
                    null,
                    "${MediaStore.Images.Media.DATE_ADDED} DESC"
                )?.use { cur ->
                    val idxId = cur.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
                    val idxName = cur.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
                    val idxTaken = cur.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN)
                    val idxMod = cur.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_MODIFIED)
                    val idxBucket = cur.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)

                    var count = 0
                    while (cur.moveToNext() && count < 300) {
                        val id = cur.getLong(idxId)
                        val name = cur.getString(idxName) ?: "foto.jpg"
                        val taken = cur.getLong(idxTaken)
                        val mod = cur.getLong(idxMod)
                        val bucket = cur.getString(idxBucket) ?: ""
                        val dateMs = if (taken > 0L) taken else mod * 1000L
                        cargadas.add(PhotoItem(id, name, dateMs, bucket))
                        count++
                    }
                }
            } catch (_: Exception) {}

            runOnUiThread {
                todasFotos.clear()
                todasFotos.addAll(cargadas)
                aplicarFiltro()
            }
        }
    }
}
