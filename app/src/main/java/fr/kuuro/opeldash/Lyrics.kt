package fr.kuuro.opeldash

import org.json.JSONArray
import org.json.JSONObject

data class LyricLine(val timeMs: Long, val text: String)

/**
 * Paroles synchronisées via LRCLIB (lrclib.net), base de paroles communautaire, gratuite et sans clé.
 * Toutes les chansons n'y sont pas : sans résultat, la carte musique n'affiche simplement pas de paroles.
 */
object LyricsClient {

    fun fetch(title: String, artist: String, album: String?, durationMs: Long?): List<LyricLine>? {
        val url = StringBuilder("https://lrclib.net/api/get?track_name=").append(Http.enc(title))
            .append("&artist_name=").append(Http.enc(artist))
        if (!album.isNullOrBlank()) url.append("&album_name=").append(Http.enc(album))
        if (durationMs != null && durationMs > 0) url.append("&duration=").append(durationMs / 1000)

        var synced: String? = null
        val (code, body) = Http.get(url.toString())
        if (code in 200..299) synced = JSONObject(body).syncedOrNull()

        if (synced == null) {
            val (code2, body2) = Http.get(
                "https://lrclib.net/api/search?track_name=${Http.enc(title)}&artist_name=${Http.enc(artist)}"
            )
            if (code2 in 200..299) {
                val results = JSONArray(body2)
                for (i in 0 until results.length()) {
                    synced = results.getJSONObject(i).syncedOrNull()
                    if (synced != null) break
                }
            }
        }
        return synced?.let { parse(it) }?.takeIf { it.isNotEmpty() }
    }

    private fun JSONObject.syncedOrNull(): String? {
        if (isNull("syncedLyrics")) return null
        return optString("syncedLyrics").takeIf { it.isNotBlank() }
    }

    private val stamp = Regex("""\[(\d{1,2}):(\d{1,2}(?:[.:]\d{1,3})?)]""")

    /** Lit le format LRC : « [01:23.45] texte ». Une ligne peut porter plusieurs horodatages. */
    fun parse(lrc: String): List<LyricLine> {
        val out = ArrayList<LyricLine>()
        for (line in lrc.lines()) {
            val stamps = stamp.findAll(line).toList()
            if (stamps.isEmpty()) continue
            val text = line.substring(stamps.last().range.last + 1).trim()
            for (s in stamps) {
                val minutes = s.groupValues[1].toLongOrNull() ?: continue
                val seconds = s.groupValues[2].replace(':', '.').toDoubleOrNull() ?: continue
                out.add(LyricLine(minutes * 60_000 + (seconds * 1000).toLong(), text))
            }
        }
        return out.sortedBy { it.timeMs }
    }

    /** Index de la ligne chantée à `positionMs`, ou -1 avant la première. */
    fun indexAt(lines: List<LyricLine>, positionMs: Long): Int {
        var lo = 0
        var hi = lines.lastIndex
        var found = -1
        while (lo <= hi) {
            val mid = (lo + hi) / 2
            if (lines[mid].timeMs <= positionMs) {
                found = mid
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        return found
    }
}
