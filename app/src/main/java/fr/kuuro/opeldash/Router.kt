package fr.kuuro.opeldash

import org.json.JSONArray
import org.json.JSONObject

data class GeoPoint(val lat: Double, val lon: Double)

/** Une instruction du guidage (tourner à droite, rond-point…), telle que donnée par Valhalla. */
data class Maneuver(
    val type: Int,
    val instruction: String,
    val alert: String,
    val pre: String,
    val street: String?,
    val beginIndex: Int,
    val lengthKm: Double,
    val timeS: Double,
)

data class Route(
    val shape: List<GeoPoint>,
    val maneuvers: List<Maneuver>,
    val lengthKm: Double,
    val timeS: Double,
    val destination: Place,
)

/**
 * Calcul d'itinéraire en voiture avec Valhalla, serveur public de l'association FOSSGIS
 * (données OpenStreetMap, gratuit, sans clé). Instructions en français.
 */
object Router {
    private const val ENDPOINT = "https://valhalla1.openstreetmap.de/route"

    fun route(
        fromLat: Double,
        fromLon: Double,
        headingDeg: Float?,
        destination: Place,
        avoidTolls: Boolean = false,
        avoidHighways: Boolean = false,
    ): Route? {
        val origin = JSONObject().put("lat", fromLat).put("lon", fromLon)
        if (headingDeg != null) origin.put("heading", headingDeg.toInt()).put("heading_tolerance", 60)
        val body = JSONObject()
            .put("locations", JSONArray().put(origin).put(JSONObject().put("lat", destination.lat).put("lon", destination.lon)))
            .put("costing", "auto")
            .put(
                "costing_options",
                JSONObject().put(
                    "auto",
                    JSONObject()
                        .put("use_tolls", if (avoidTolls) 0.0 else 0.5)
                        .put("use_highways", if (avoidHighways) 0.0 else 1.0)
                )
            )
            .put("directions_options", JSONObject().put("units", "kilometers").put("language", "fr-FR"))
        val (code, text) = Http.postJson(ENDPOINT, body)
        if (code !in 200..299) return null
        val trip = JSONObject(text).optJSONObject("trip") ?: return null
        val leg = trip.optJSONArray("legs")?.optJSONObject(0) ?: return null
        val shape = decodePolyline6(leg.optString("shape"))
        val mans = leg.optJSONArray("maneuvers") ?: return null
        val maneuvers = (0 until mans.length()).map { i ->
            val m = mans.getJSONObject(i)
            val instruction = m.optString("instruction")
            Maneuver(
                type = m.optInt("type"),
                instruction = instruction,
                alert = m.optString("verbal_transition_alert_instruction", instruction).ifBlank { instruction },
                pre = m.optString("verbal_pre_transition_instruction", instruction).ifBlank { instruction },
                street = m.optJSONArray("street_names")?.optString(0)?.takeIf { it.isNotBlank() },
                beginIndex = m.optInt("begin_shape_index"),
                lengthKm = m.optDouble("length", 0.0),
                timeS = m.optDouble("time", 0.0),
            )
        }
        val summary = trip.optJSONObject("summary") ?: JSONObject()
        return Route(shape, maneuvers, summary.optDouble("length", 0.0), summary.optDouble("time", 0.0), destination)
    }

    /** Décode le tracé Valhalla (polyline à 6 décimales). */
    fun decodePolyline6(encoded: String): List<GeoPoint> {
        val out = ArrayList<GeoPoint>()
        var index = 0
        var lat = 0L
        var lon = 0L
        while (index < encoded.length) {
            var result = 0L
            var shift = 0
            var b: Int
            do {
                b = encoded[index++].code - 63
                result = result or ((b and 0x1f).toLong() shl shift)
                shift += 5
            } while (b >= 0x20 && index < encoded.length)
            lat += if ((result and 1L) != 0L) (result shr 1).inv() else (result shr 1)

            result = 0L
            shift = 0
            do {
                b = encoded[index++].code - 63
                result = result or ((b and 0x1f).toLong() shl shift)
                shift += 5
            } while (b >= 0x20 && index < encoded.length)
            lon += if ((result and 1L) != 0L) (result shr 1).inv() else (result shr 1)

            out.add(GeoPoint(lat / 1e6, lon / 1e6))
        }
        return out
    }
}
