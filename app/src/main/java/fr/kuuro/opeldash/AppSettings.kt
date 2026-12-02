package fr.kuuro.opeldash

import android.content.Context

/** Thème de l'écran. AUTO suit le soleil ; CLAIR et SOMBRE sont forcés jusqu'au prochain démarrage. */
enum class ThemeMode { AUTO, LIGHT, DARK }

/** Réglages gardés sur la tablette d'un démarrage à l'autre. */
class AppSettings(context: Context) {
    private val prefs = context.getSharedPreferences("opeldash_settings", Context.MODE_PRIVATE)

    var voiceEnabled: Boolean
        get() = prefs.getBoolean("voice", true)
        set(v) = prefs.edit().putBoolean("voice", v).apply()

    var avoidTolls: Boolean
        get() = prefs.getBoolean("avoid_tolls", false)
        set(v) = prefs.edit().putBoolean("avoid_tolls", v).apply()

    var avoidHighways: Boolean
        get() = prefs.getBoolean("avoid_highways", false)
        set(v) = prefs.edit().putBoolean("avoid_highways", v).apply()

    var buildings3d: Boolean
        get() = prefs.getBoolean("buildings_3d", true)
        set(v) = prefs.edit().putBoolean("buildings_3d", v).apply()

    /** Carte inclinée en 3D (sinon vue de dessus, en 2D). */
    var map3d: Boolean
        get() = prefs.getBoolean("map_3d", true)
        set(v) = prefs.edit().putBoolean("map_3d", v).apply()

    var placeLabels: Boolean
        get() = prefs.getBoolean("place_labels", true)
        set(v) = prefs.edit().putBoolean("place_labels", v).apply()

    var lyricsEnabled: Boolean
        get() = prefs.getBoolean("lyrics", true)
        set(v) = prefs.edit().putBoolean("lyrics", v).apply()

    var driverName: String
        get() = prefs.getString("driver_name", "Nathan") ?: "Nathan"
        set(v) = prefs.edit().putString("driver_name", v).apply()
}
