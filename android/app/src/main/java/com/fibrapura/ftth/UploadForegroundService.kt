package com.fibrapura.ftth

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.LinkedHashMap
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class UploadForegroundService : Service() {

    interface UploadListener {
        fun onProgress(stateJson: String)
        fun onCompleted(resultJson: String)
    }

    private data class BoxSummary(
        val pueblo: String,
        val codigo: String,
        val tipo: String,
        var count: Int
    )

    companion object {
        private const val CHANNEL_ID = "ftth_upload_channel"
        private const val NOTIF_ID_PROGRESS = 4001
        private const val NOTIF_ID_RESULT = 4002
        private const val QUEUE_DIR = "ftth_upload_queue"
        private const val UNIQUE_RETRY_WORK = "ftth_auto_retry_upload"

        const val EXTRA_NOTIF_PUEBLO = "extra_notif_pueblo"
        const val EXTRA_NOTIF_CODIGO = "extra_notif_codigo"
        const val EXTRA_NOTIF_TIPO = "extra_notif_tipo"

        private val queueLock = Any()
        private val isRunning = AtomicBoolean(false)
        private val completedBuffer = CopyOnWriteArrayList<String>()

        @Volatile
        private var listener: UploadListener? = null

        fun setListener(l: UploadListener?) {
            listener = l
        }

        fun drainCompletedBuffer(): List<String> {
            val copy = ArrayList<String>()
            while (completedBuffer.isNotEmpty()) {
                val item = completedBuffer.removeAt(0)
                copy.add(item)
            }
            return copy
        }

        private fun getQueueDir(context: Context): File {
            val dir = File(context.filesDir, QUEUE_DIR)
            if (!dir.exists()) dir.mkdirs()
            return dir
        }

        fun enqueueItem(context: Context, payloadJson: String): Boolean {
            return try {
                val obj = JSONObject(payloadJson)
                val uid = obj.optString("clientUploadId", "up_${System.currentTimeMillis()}")
                    .replace(Regex("[^a-zA-Z0-9_-]"), "")
                val fileName = "pending_${System.currentTimeMillis()}_${uid}.json"
                synchronized(queueLock) {
                    val f = File(getQueueDir(context), fileName)
                    f.writeText(payloadJson, Charsets.UTF_8)
                }
                if (!startServiceCompatSafe(context)) {
                    scheduleAutoRetry(context)
                }
                notifyProgress(context)
                true
            } catch (_: Exception) {
                false
            }
        }

        private fun requeueFailedFiles(context: Context): Int {
            var movidos = 0
            synchronized(queueLock) {
                val dir = getQueueDir(context)
                dir.listFiles()?.forEach { f ->
                    if (f.name.startsWith("failed_") && f.name.endsWith(".json")) {
                        val nuevoNombre = "pending_" + f.name.removePrefix("failed_")
                        if (f.renameTo(File(dir, nuevoNombre))) movidos++
                    }
                }
            }
            return movidos
        }

        fun retryFailed(context: Context) {
            val movidos = requeueFailedFiles(context)
            val pend = countPending(context)
            if (movidos > 0 || pend > 0) {
                if (!startServiceCompatSafe(context)) {
                    scheduleAutoRetry(context)
                }
            }
            notifyProgress(context)
        }

        fun getQueueStateJson(context: Context): String {
            var pend = 0
            var fail = 0
            synchronized(queueLock) {
                getQueueDir(context).listFiles()?.forEach { f ->
                    if (f.name.endsWith(".json")) {
                        if (f.name.startsWith("pending_")) pend++
                        else if (f.name.startsWith("failed_")) fail++
                    }
                }
            }
            return JSONObject().apply {
                put("pending", pend)
                put("failed", fail)
                put("running", isRunning.get())
            }.toString()
        }

        internal fun countPending(context: Context): Int {
            synchronized(queueLock) {
                return getQueueDir(context).listFiles()?.count {
                    it.name.startsWith("pending_") && it.name.endsWith(".json")
                } ?: 0
            }
        }

        private fun countFailed(context: Context): Int {
            synchronized(queueLock) {
                return getQueueDir(context).listFiles()?.count {
                    it.name.startsWith("failed_") && it.name.endsWith(".json")
                } ?: 0
            }
        }

        private fun notifyProgress(context: Context) {
            val st = getQueueStateJson(context)
            listener?.onProgress(st)
        }

        internal fun startServiceCompatSafe(context: Context): Boolean {
            return try {
                val intent = Intent(context.applicationContext, UploadForegroundService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.applicationContext.startForegroundService(intent)
                } else {
                    context.applicationContext.startService(intent)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        internal fun scheduleAutoRetry(context: Context) {
            try {
                val constraints = Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build()
                val req = OneTimeWorkRequestBuilder<UploadRetryWorker>()
                    .setConstraints(constraints)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                    .build()
                WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                    UNIQUE_RETRY_WORK,
                    ExistingWorkPolicy.REPLACE,
                    req
                )
            } catch (_: Exception) {}
        }

        internal fun cancelAutoRetry(context: Context) {
            try {
                WorkManager.getInstance(context.applicationContext).cancelUniqueWork(UNIQUE_RETRY_WORK)
            } catch (_: Exception) {}
        }

        internal fun runFromAutoRetryWorker(context: Context): Boolean {
            val appCtx = context.applicationContext
            requeueFailedFiles(appCtx)
            if (countPending(appCtx) == 0) {
                cancelAutoRetry(appCtx)
                notifyProgress(appCtx)
                return true
            }

            // Si Android permite arrancar ForegroundService, delegamos en él
            if (startServiceCompatSafe(appCtx)) {
                return true
            }

            // Fallback seguro Android 14/15 en segundo plano: procesar directo dentro del Worker
            if (!isRunning.compareAndSet(false, true)) {
                return true
            }
            crearCanalNotificaciones(appCtx)
            val fallidas = procesarColaInterna(appCtx, onProgressText = null)
            return fallidas == 0
        }

        private fun plural(n: Int, sing: String, plur: String): String {
            return "$n ${if (n == 1) sing else plur}"
        }

        private fun formatearCodigoVisible(tipo: String, codigo: String): String {
            val c = codigo.trim()
            if (c.isEmpty()) return ""
            val esCto = tipo.equals("CTO", ignoreCase = true) || Regex("^\\d{2}-\\d{2,3}$").matches(c)
            return if (esCto && !c.uppercase(Locale.ROOT).startsWith("CTO ")) "CTO $c" else c
        }

        private fun crearCanalNotificaciones(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Subidas FTTH",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Progreso y resumen de subidas de fotos FTTH"
                    setShowBadge(false)
                }
                nm.createNotificationChannel(channel)
            }
        }

        private fun mostrarNotificacionResultado(
            context: Context,
            titulo: String,
            textoResumen: String,
            lineasDetalle: List<String>,
            destino: BoxSummary?
        ) {
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                if (destino != null) {
                    putExtra(EXTRA_NOTIF_PUEBLO, destino.pueblo)
                    putExtra(EXTRA_NOTIF_CODIGO, destino.codigo)
                    putExtra(EXTRA_NOTIF_TIPO, destino.tipo)
                }
            }
            val pi = PendingIntent.getActivity(
                context,
                NOTIF_ID_RESULT,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val builder = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_upload_done)
                .setContentTitle(titulo)
                .setContentText(textoResumen)
                .setAutoCancel(true)
                .setContentIntent(pi)

            if (lineasDetalle.size > 1) {
                val inbox = NotificationCompat.InboxStyle().setBigContentTitle(titulo)
                lineasDetalle.take(7).forEach { inbox.addLine(it) }
                if (lineasDetalle.size > 7) {
                    inbox.setSummaryText("+${lineasDetalle.size - 7} más")
                }
                builder.setStyle(inbox)
            }

            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID_RESULT, builder.build())
        }

        private fun siguienteArchivoPendiente(context: Context): File? {
            synchronized(queueLock) {
                return getQueueDir(context)
                    .listFiles()
                    ?.filter { it.name.startsWith("pending_") && it.name.endsWith(".json") }
                    ?.sortedBy { it.name }
                    ?.firstOrNull()
            }
        }

        private fun marcarComoFallido(file: File) {
            synchronized(queueLock) {
                if (file.exists() && file.name.startsWith("pending_")) {
                    val nuevo = File(file.parentFile, "failed_" + file.name.removePrefix("pending_"))
                    file.renameTo(nuevo)
                }
            }
        }

        internal fun procesarColaInterna(
            context: Context,
            onProgressText: ((String) -> Unit)?
        ): Int {
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            val wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FTTHStudio::UploadWakeLock")
            try {
                wakeLock.acquire(10 * 60 * 1000L)
            } catch (_: Exception) {}

            var subidasOk = 0
            var fallidas = 0
            val cajasSubidas = LinkedHashMap<String, BoxSummary>()
            var ultimaCaja: BoxSummary? = null

            try {
                while (true) {
                    val file = siguienteArchivoPendiente(context) ?: break
                    val pendientesAhora = countPending(context)
                    notifyProgress(context)

                    val rawStr = try {
                        file.readText(Charsets.UTF_8)
                    } catch (_: Exception) {
                        file.delete()
                        continue
                    }

                    val item = try {
                        JSONObject(rawStr)
                    } catch (_: Exception) {
                        file.delete()
                        continue
                    }

                    val codigo = item.optString("codigo", "").trim()
                    val tipo = item.optString("tipo", "").trim()
                    val vista = item.optString("vista", "").trim()
                    val pueblo = item.optString("pueblo", "").trim()
                    val codVis = formatearCodigoVisible(tipo, codigo)

                    onProgressText?.invoke("$codVis · $vista (${plural(pendientesAhora, "restante", "restantes")})")

                    var exito = false
                    var respJson: JSONObject? = null

                    for (intento in 1..2) {
                        respJson = enviarFotoAppsScript(item)
                        if (respJson != null && respJson.optBoolean("ok", false)) {
                            exito = true
                            break
                        }
                        if (intento == 1) {
                            try { Thread.sleep(2500L) } catch (_: InterruptedException) { break }
                        }
                    }

                    if (exito && respJson != null) {
                        subidasOk++
                        synchronized(queueLock) { file.delete() }

                        val codigoFinal = respJson.optString("codigo", codigo).ifBlank { codigo }
                        val tipoFinal = respJson.optJSONObject("elementoActualizado")?.optString("tipo", tipo)?.ifBlank { tipo } ?: tipo
                        val boxKey = "$pueblo|$codigoFinal"
                        val summary = cajasSubidas[boxKey]
                        if (summary != null) {
                            summary.count++
                            ultimaCaja = summary
                        } else {
                            val nuevo = BoxSummary(pueblo, codigoFinal, tipoFinal, 1)
                            cajasSubidas[boxKey] = nuevo
                            ultimaCaja = nuevo
                        }

                        val evento = JSONObject().apply {
                            put("pueblo", pueblo)
                            put("codigo", codigoFinal)
                            if (!respJson.isNull("elementoActualizado")) {
                                put("elementoActualizado", respJson.get("elementoActualizado"))
                            }
                        }.toString()

                        val l = listener
                        if (l != null) {
                            l.onCompleted(evento)
                        } else {
                            completedBuffer.add(evento)
                        }
                    } else {
                        fallidas++
                        marcarComoFallido(file)
                    }

                    notifyProgress(context)
                }
            } finally {
                isRunning.set(false)
                notifyProgress(context)

                val listaCajas = cajasSubidas.values.toList()
                val totalFallidasEnCola = countFailed(context)

                if (totalFallidasEnCola > 0) {
                    scheduleAutoRetry(context)
                } else if (countPending(context) == 0) {
                    cancelAutoRetry(context)
                }

                if (fallidas > 0) {
                    val titulo = if (listaCajas.size == 1) {
                        val b = listaCajas[0]
                        "${formatearCodigoVisible(b.tipo, b.codigo)} · ${b.pueblo}"
                    } else {
                        "Subida pausada sin red"
                    }
                    val texto = "${plural(subidasOk, "foto subida", "fotos subidas")} · ${plural(fallidas, "pendiente", "pendientes")} (reintentará al volver 4G/5G)"
                    val detalles = listaCajas.map { b ->
                        "${formatearCodigoVisible(b.tipo, b.codigo)} · ${b.pueblo} (${plural(b.count, "foto", "fotos")})"
                    }
                    mostrarNotificacionResultado(context, titulo, texto, detalles, ultimaCaja)
                } else if (subidasOk > 0) {
                    if (listaCajas.size == 1) {
                        val b = listaCajas[0]
                        val titulo = "${formatearCodigoVisible(b.tipo, b.codigo)} · ${b.pueblo}"
                        val texto = plural(b.count, "foto subida", "fotos subidas")
                        mostrarNotificacionResultado(context, titulo, texto, emptyList(), b)
                    } else {
                        val titulo = plural(listaCajas.size, "caja subida", "cajas subidas")
                        val textoResumen = listaCajas.joinToString(", ") { b ->
                            "${formatearCodigoVisible(b.tipo, b.codigo)} (${b.pueblo})"
                        }
                        val detalles = listaCajas.map { b ->
                            "${formatearCodigoVisible(b.tipo, b.codigo)} · ${b.pueblo} (${plural(b.count, "foto", "fotos")})"
                        }
                        mostrarNotificacionResultado(context, titulo, textoResumen, detalles, ultimaCaja)
                    }
                }

                try {
                    if (wakeLock.isHeld) wakeLock.release()
                } catch (_: Exception) {}
            }

            return fallidas
        }

        private fun enviarFotoAppsScript(item: JSONObject): JSONObject? {
            val execUrl = item.optString("execUrl", "").trim()
            if (execUrl.isEmpty()) return null

            val bodyObj = JSONObject().apply {
                put("action", "subirFotoIndividual")
                put("pin", item.optString("pin", ""))
                put("clientUploadId", item.optString("clientUploadId", ""))
                put("provincia", item.optString("provincia", ""))
                put("pueblo", item.optString("pueblo", ""))
                put("codigo", item.optString("codigo", ""))
                put("vista", item.optString("vista", ""))
                put("usarParaPotencia", item.optBoolean("usarParaPotencia", false))
                put("modoDuplicado", item.optString("modoDuplicado", "sustituir"))
                put("base64", item.optString("base64", ""))
                if (!item.isNull("lat")) put("lat", item.get("lat"))
                if (!item.isNull("lng")) put("lng", item.get("lng"))
            }

            val postBytes = bodyObj.toString().toByteArray(Charsets.UTF_8)
            var conn: HttpURLConnection? = null
            var getConn: HttpURLConnection? = null

            return try {
                conn = (URL(execUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    doInput = true
                    instanceFollowRedirects = false
                    connectTimeout = 20000
                    readTimeout = 45000
                    setRequestProperty("Content-Type", "text/plain;charset=utf-8")
                    setFixedLengthStreamingMode(postBytes.size)
                }
                conn.outputStream.use { it.write(postBytes) }

                val code = conn.responseCode
                val responseText = if (code in listOf(301, 302, 303, 307, 308)) {
                    val location = conn.getHeaderField("Location") ?: return null
                    conn.disconnect()
                    getConn = (URL(location).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        instanceFollowRedirects = true
                        connectTimeout = 20000
                        readTimeout = 45000
                    }
                    leerRespuestaStream(getConn)
                } else {
                    leerRespuestaStream(conn)
                }

                val trimmed = responseText.trim()
                if (!trimmed.startsWith("{")) return null
                JSONObject(trimmed)
            } catch (_: Exception) {
                null
            } finally {
                try { conn?.disconnect() } catch (_: Exception) {}
                try { getConn?.disconnect() } catch (_: Exception) {}
            }
        }

        private fun leerRespuestaStream(conn: HttpURLConnection): String {
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            if (stream == null) return ""
            return BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        }
    }

    private val workerExecutor = Executors.newSingleThreadExecutor()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        crearCanalNotificaciones(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notif = construirNotificacionProgreso("Preparando subida...")
        iniciarEnPrimerPlano(notif)

        if (isRunning.compareAndSet(false, true)) {
            workerExecutor.execute {
                try {
                    procesarColaInterna(this@UploadForegroundService) { texto ->
                        actualizarNotificacionProgreso(texto)
                    }
                } finally {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                }
            }
        } else {
            notifyProgress(this)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        isRunning.set(false)
        workerExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun iniciarEnPrimerPlano(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID_PROGRESS, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID_PROGRESS, notification)
        }
    }

    private fun construirNotificacionProgreso(texto: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("FTTH Studio · Subiendo")
            .setContentText(texto)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pi)
            .build()
    }

    private fun actualizarNotificacionProgreso(texto: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID_PROGRESS, construirNotificacionProgreso(texto))
    }
}

class UploadRetryWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {

    override fun doWork(): Result {
        val ok = UploadForegroundService.runFromAutoRetryWorker(applicationContext)
        return if (ok) Result.success() else Result.retry()
    }
}
