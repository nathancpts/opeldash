package fr.kuuro.opeldash

import android.content.Context
import org.json.JSONObject

/** Une destination : adresse, lieu, station… */
data class Place(val name: String, val detail: String, val lat: Double, val lon: Double)

/**
 * Recherche d'adresses et de lieux avec Photon (photon.komoot.io, données OpenStreetMap, gratuit, sans clé).
 * Les résultats sont classés en favorisant ceux proches de la voiture.
 */
object Geocoder {
    fun search(query: String, nearLat: Double?, nearLon: Double?, osmTag: String? = null, limit: Int = 7): List<Place> {
        val url = StringBuilder("https://photon.komoot.io/api/?lang=fr&limit=").append(limit)
            .append("&q=").append(Http.enc(query))
        if (nearLat != null && nearLon != null) url.append("&lat=").append(nearLat).append("&lon=").append(nearLon)
        if (osmTag != null) url.append("&osm_tag=").append(Http.enc(osmTag))
        val (code, body) = Http.get(url.toString())
        if (code !in 200..299) return emptyList()
        val features = JSONObject(body).optJSONArray("features") ?: return emptyList()
        return (0 until features.length()).mapNotNull { i ->
            val f = features.getJSONObject(i)
            val coords = f.optJSONObject("geometry")?.optJSONArray("coordinates") ?: return@mapNotNull null
            val p = f.optJSONObject("properties") ?: JSONObject()
            val street = listOf(p.optString("housenumber"), p.optString("street"))
                .filter { it.isNotBlank() }.joinToString(" ")
            val ownName = p.optString("name")
            val name = ownName.ifBlank { street }.ifBlank { p.optString("city") }
            if (name.isBlank()) return@mapNotNull null
            val detail = listOf(if (ownName.isNotBlank()) street else "", p.optString("postcode"), p.optString("city"))
                .filter { it.isNotBlank() }.joinToString(" · ")
            Place(name, detail, coords.getDouble(1), coords.getDouble(0))
        }
    }
}

/** Destinations enregistrées (Maison, Travail), gardées sur la tablette. */
class SavedPlaces(context: Context) {
    private val prefs = context.getSharedPreferences("opeldash_places", Context.MODE_PRIVATE)

    fun get(slot: String): Place? {
        val raw = prefs.getString(slot, null) ?: return null
        return runCatching {
            val o = JSONObject(raw)
            Place(o.getString("name"), o.optString("detail"), o.getDouble("lat"), o.getDouble("lon"))
        }.getOrNull()
    }

    fun set(slot: String, place: Place) {
        val o = JSONObject()
            .put("name", place.name)
            .put("detail", place.detail)
            .put("lat", place.lat)
            .put("lon", place.lon)
        prefs.edit().putString(slot, o.toString()).apply()
    }
}
