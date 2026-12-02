package fr.kuuro.opeldash

import org.json.JSONObject
import kotlin.math.roundToInt

/** Météo du moment à la position de la voiture. */
data class Weather(
    val temperatureC: Int,
    /** Code météo WMO (0 = ciel clair, 61 = pluie…). */
    val code: Int,
    val isDay: Boolean,
) {
    val label: String
        get() = when (code) {
            0 -> if (isDay) "Ensoleillé" else "Ciel clair"
            1, 2 -> "Éclaircies"
            3 -> "Couvert"
            45, 48 -> "Brouillard"
            in 51..57 -> "Bruine"
            in 61..67, in 80..82 -> "Pluie"
            in 71..77, 85, 86 -> "Neige"
            in 95..99 -> "Orage"
            else -> "Météo"
        }
}

/** Open-Meteo : gratuit, sans clé ni compte. À appeler hors du fil principal. */
object WeatherClient {
    fun fetch(lat: Double, lon: Double): Weather? {
        val url = "https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f&current=temperature_2m,weather_code,is_day"
            .format(java.util.Locale.US, lat, lon)
        val (code, body) = Http.get(url)
        if (code != 200) return null
        val current = JSONObject(body).optJSONObject("current") ?: return null
        if (!current.has("temperature_2m")) return null
        return Weather(
            temperatureC = current.getDouble("temperature_2m").roundToInt(),
            code = current.optInt("weather_code", 0),
            isDay = current.optInt("is_day", 1) == 1,
        )
    }
}
