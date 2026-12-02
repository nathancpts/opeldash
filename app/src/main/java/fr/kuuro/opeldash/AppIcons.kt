package fr.kuuro.opeldash

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Nom et vrai logo d'une appli iPhone. */
data class AppInfo(val name: String?, val icon: Bitmap?)

/**
 * Retrouve le logo des applis iPhone à partir de leur identifiant (ex. net.whatsapp.WhatsApp)
 * grâce à l'annuaire public de l'App Store. Gardé sur la tablette : une seule recherche par appli.
 * À appeler hors du fil principal.
 */
class AppIcons(context: Context) {
    private val dir = File(context.cacheDir, "appicons").apply { mkdirs() }
    private val prefs = context.getSharedPreferences("opeldash_appicons", Context.MODE_PRIVATE)

    fun load(bundleId: String): AppInfo? {
        if (bundleId.isBlank()) return null
        val file = File(dir, bundleId.replace(Regex("[^A-Za-z0-9._-]"), "_") + ".png")
        if (prefs.contains(bundleId)) {
            val icon = if (file.exists()) BitmapFactory.decodeFile(file.absolutePath) else null
            return AppInfo(prefs.getString(bundleId, null)?.ifBlank { null }, icon)
        }
        val (code, body) = Http.get("https://itunes.apple.com/lookup?bundleId=${Http.enc(bundleId)}&country=fr")
        if (code != 200) return null // réessayé à la prochaine notification
        val result = JSONObject(body).optJSONArray("results")?.optJSONObject(0)
        if (result == null) {
            prefs.edit().putString(bundleId, "").apply() // appli Apple ou absente de l'App Store
            return AppInfo(null, null)
        }
        val name = result.optString("trackName").let { shortName(it) }
        val artwork = result.optString("artworkUrl512").ifBlank { result.optString("artworkUrl100") }
            .replace(Regex("\\d+x\\d+bb"), "160x160bb")
        val icon = runCatching { download(artwork) }.getOrNull()
        if (icon != null) runCatching { file.outputStream().use { icon.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        prefs.edit().putString(bundleId, name).apply()
        return AppInfo(name, icon)
    }

    /** « WhatsApp Messenger » → « WhatsApp », « Gmail - Email by Google » → « Gmail ». */
    private fun shortName(full: String): String {
        val cut = full.split(" - ", " – ", ": ", " | ").first().trim()
        return when {
            cut.startsWith("WhatsApp") -> "WhatsApp"
            cut.length > 22 -> cut.take(22).trimEnd()
            else -> cut
        }
    }

    private fun download(url: String): Bitmap? {
        if (url.isBlank()) return null
        val c = URL(url).openConnection() as HttpURLConnection
        return try {
            c.connectTimeout = 8_000
            c.readTimeout = 8_000
            if (c.responseCode != 200) null else c.inputStream.use { BitmapFactory.decodeStream(it) }
        } finally {
            c.disconnect()
        }
    }
}
