package fr.kuuro.opeldash

import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

/**
 * Jour ou nuit selon la vraie position du soleil là où se trouve la voiture.
 * Nuit = soleil sous l'horizon (-0,833°, le coucher officiel). Aucune connexion nécessaire.
 */
object SunClock {

    /** Position par défaut tant que le GPS n'a rien trouvé : Nanterre. */
    const val DEFAULT_LAT = 48.892
    const val DEFAULT_LON = 2.206

    private const val SUNSET_ALTITUDE = -0.833

    fun isNight(lat: Double, lon: Double, utcMillis: Long = System.currentTimeMillis()): Boolean =
        sunAltitude(lat, lon, utcMillis) < SUNSET_ALTITUDE

    /** Hauteur du soleil en degrés (formule simplifiée de l'almanach, précise à quelques minutes près). */
    fun sunAltitude(lat: Double, lon: Double, utcMillis: Long): Double {
        val n = utcMillis / 86_400_000.0 + 2_440_587.5 - 2_451_545.0
        val meanLong = (280.460 + 0.9856474 * n).mod(360.0)
        val anomaly = Math.toRadians((357.528 + 0.9856003 * n).mod(360.0))
        val eclLong = Math.toRadians(meanLong + 1.915 * sin(anomaly) + 0.020 * sin(2 * anomaly))
        val obliquity = Math.toRadians(23.439 - 0.0000004 * n)
        val ra = atan2(cos(obliquity) * sin(eclLong), cos(eclLong))
        val dec = asin(sin(obliquity) * sin(eclLong))
        val gmstHours = (18.697374558 + 24.06570982441908 * n).mod(24.0)
        val hourAngle = Math.toRadians(gmstHours * 15 + lon) - ra
        val latR = Math.toRadians(lat)
        val alt = asin(sin(latR) * sin(dec) + cos(latR) * cos(dec) * cos(hourAngle))
        return Math.toDegrees(alt)
    }
}
