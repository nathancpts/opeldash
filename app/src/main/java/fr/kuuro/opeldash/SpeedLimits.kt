package fr.kuuro.opeldash

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/** Route sous la voiture : limitation de vitesse (null si inconnue) et nom. */
data class RoadInfo(val limitKmh: Int?, val name: String?, val wayId: Long)

/**
 * Limitations de vitesse OpenStreetMap, lues sur le même serveur que les itinéraires (Valhalla FOSSGIS),
 * fonction « locate » : la route la plus proche de la voiture, dans son sens de circulation.
 * À appeler hors du fil principal.
 */
object SpeedLimitClient {
    private const val URL = "https://valhalla1.openstreetmap.de/locate"

    fun lookup(lat: Double, lon: Double, headingDeg: Float?): RoadInfo? {
        val location = JSONObject().put("lat", lat).put("lon", lon).put("radius", 30)
        if (headingDeg != null) {
            location.put("heading", headingDeg.roundToInt()).put("heading_tolerance", 50)
        }
        val body = JSONObject()
            .put("locations", JSONArray().put(location))
            .put("costing", "auto")
            .put("verbose", true)
        val (code, text) = Http.postJson(URL, body, timeoutMs = 8_000)
        if (code != 200) return null
        val edges = JSONArray(text).optJSONObject(0)?.optJSONArray("edges") ?: return null

        // Route la plus proche ; les voies de service (parkings, allées) passent après les vraies routes.
        var best: JSONObject? = null
        var bestScore = Double.MAX_VALUE
        for (i in 0 until edges.length()) {
            val e = edges.optJSONObject(i) ?: continue
            val use = e.optJSONObject("edge")?.optJSONObject("classification")?.optString("use").orEmpty()
            val penalty = when (use) {
                "road", "ramp", "turn_channel" -> 0.0
                "" -> 10.0
                else -> 25.0
            }
            val score = e.optDouble("distance", 999.0) + penalty
            if (score < bestScore) {
                bestScore = score
                best = e
            }
        }
        val edge = best ?: return null
        val info = edge.optJSONObject("edge_info") ?: return null
        val classification = edge.optJSONObject("edge")?.optJSONObject("classification")?.optString("classification").orEmpty()
        val raw = info.optInt("speed_limit", 0)
        val limit = when {
            raw in 5..200 -> raw
            raw == 0 && classification == "motorway" -> 130 // autoroute sans limite renseignée : 130 en France
            else -> null // inconnue (0) ou non limitée (255)
        }
        val name = info.optJSONArray("names")?.let { if (it.length() > 0) it.optString(0) else null }
        return RoadInfo(limitKmh = limit, name = name, wayId = info.optLong("way_id", 0L))
    }
}
