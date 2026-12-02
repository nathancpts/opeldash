package fr.kuuro.opeldash

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Où en est la mise à jour de l'appli. */
data class UpdateState(
    val checking: Boolean = false,
    val available: Boolean = false,
    val remoteVersion: Int? = null,
    val downloading: Boolean = false,
    val progress: Float = 0f,
    val message: String? = null,
)

/**
 * Mise à jour depuis GitHub : chaque compilation publie l'APK et son numéro de version
 * dans la dernière « release » du dépôt nathancpts/opeldash. L'appli compare ce numéro au sien,
 * télécharge le nouvel APK et ouvre l'installateur Android (« Mettre à jour »).
 * Le dépôt doit être public pour que la tablette puisse télécharger sans mot de passe.
 */
object Updater {
    private const val LATEST = "https://github.com/nathancpts/opeldash/releases/latest/download/"

    /** Numéro de version publié, ou null si introuvable (pas de connexion, dépôt privé…). */
    fun latestVersionCode(): Int? {
        val (code, body) = Http.get(LATEST + "version.txt")
        return if (code in 200..299) body.trim().toIntOrNull() else null
    }

    /** Télécharge le nouvel APK dans le cache de l'appli. */
    fun download(context: Context, onProgress: (Float) -> Unit): File? {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        val file = File(dir, "OpelDash.apk")
        val c = URL(LATEST + "OpelDash.apk").openConnection() as HttpURLConnection
        try {
            c.instanceFollowRedirects = true
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.setRequestProperty("User-Agent", "OpelDash-updater")
            if (c.responseCode !in 200..299) return null
            val total = c.contentLengthLong.takeIf { it > 0 }
            var done = 0L
            c.inputStream.use { input ->
                file.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        done += n
                        if (total != null) onProgress(done.toFloat() / total)
                    }
                }
            }
            return file
        } finally {
            c.disconnect()
        }
    }

    /** L'utilisateur a-t-il autorisé Opel Dash à installer des applis (une seule fois) ? */
    fun canInstall(context: Context): Boolean = context.packageManager.canRequestPackageInstalls()

    fun openInstallPermission(context: Context) {
        context.startActivity(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    /** Ouvre l'installateur Android sur l'APK téléchargé. */
    fun install(context: Context, file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", file)
        context.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }
}
