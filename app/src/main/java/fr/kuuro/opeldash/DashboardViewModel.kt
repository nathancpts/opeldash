package fr.kuuro.opeldash

import android.app.Application
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDateTime
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

enum class SpeedSource { NONE, GPS, OBD }

/** Tout ce que l'écran affiche, en un seul état. */
data class DashboardState(
    val now: LocalDateTime = LocalDateTime.now(),
    val speedKmh: Int = 0,
    val speedSource: SpeedSource = SpeedSource.NONE,
    val speedAccuracyKmh: Float? = null,
    val hasGpsFix: Boolean = false,
    val hasLocationPermission: Boolean = false,
    val tripKm: Double = 0.0,
    val tripMinutes: Long = 0,
    val isPowered: Boolean = true,
    val bootCount: Int = 0,
    val media: MediaInfo = MediaInfo(),
    val obd: ObdData = ObdData(),
    val obdConnected: Boolean = false,
    val iphoneConnected: Boolean = false,
    val notification: IosNotification? = null,
    val volumePercent: Int = 0,
    val isNight: Boolean = false,
    val lyrics: List<LyricLine>? = null,
    val lyricIndex: Int = -1,
    val tabletName: String? = null,
    val iphoneStatus: String = "Démarrage…",
    val fix: GpsFix? = null,
    val moving: Boolean = false,
    val voiceEnabled: Boolean = true,
    // Réglages
    val themeMode: ThemeMode = ThemeMode.AUTO,
    val avoidTolls: Boolean = false,
    val avoidHighways: Boolean = false,
    val buildings3d: Boolean = true,
    val placeLabels: Boolean = true,
    val lyricsEnabled: Boolean = true,
    val driverName: String = "Nathan",
    val homePlace: Place? = null,
    val workPlace: Place? = null,
) {
    /** Thème réellement affiché : forcé par l'utilisateur, ou selon le soleil. */
    val dark: Boolean
        get() = when (themeMode) {
            ThemeMode.AUTO -> isNight
            ThemeMode.LIGHT -> false
            ThemeMode.DARK -> true
        }
}

class DashboardViewModel(app: Application) : AndroidViewModel(app) {

    private val _state = MutableStateFlow(DashboardState())
    val state: StateFlow<DashboardState> = _state.asStateFlow()

    private val location = LocationSource(app)
    private val media = MediaSource(app)
    private val power = PowerReceiver(app)
    private val obd = ObdSource(app)
    private val ancs = AncsClient(app)
    private val audio = app.getSystemService(AudioManager::class.java)!!
    private val navigator = Navigator(app, viewModelScope)
    private val savedPlaces = SavedPlaces(app)
    private val settings = AppSettings(app)

    /** État du guidage (itinéraire, prochaine manœuvre, distance, arrivée). */
    val nav: StateFlow<NavState> = navigator.state

    private val _update = MutableStateFlow(UpdateState())
    /** Mise à jour disponible sur GitHub, téléchargement en cours… */
    val update: StateFlow<UpdateState> = _update.asStateFlow()

    private var bluetoothGranted = false
    private var lyricsKey: String? = null
    private val lyricsCache = HashMap<String, List<LyricLine>?>()

    private var locationJob: Job? = null
    private var smoothedGps: Float? = null
    private var moving = false
    private var lastFix: GpsFix? = null
    private var tripStartMs = System.currentTimeMillis()

    init {
        // Réglages gardés ; le thème, lui, repart toujours en automatique au démarrage.
        navigator.voiceEnabled = settings.voiceEnabled
        navigator.avoidTolls = settings.avoidTolls
        navigator.avoidHighways = settings.avoidHighways
        _state.update {
            it.copy(
                voiceEnabled = settings.voiceEnabled,
                avoidTolls = settings.avoidTolls,
                avoidHighways = settings.avoidHighways,
                buildings3d = settings.buildings3d,
                placeLabels = settings.placeLabels,
                lyricsEnabled = settings.lyricsEnabled,
                driverName = settings.driverName,
                homePlace = savedPlaces.get("home"),
                workPlace = savedPlaces.get("work"),
            )
        }
        viewModelScope.launch {
            while (true) {
                val minutes = (System.currentTimeMillis() - tripStartMs) / 60_000
                val here = lastFix
                val night = SunClock.isNight(here?.lat ?: SunClock.DEFAULT_LAT, here?.lon ?: SunClock.DEFAULT_LON)
                _state.update { it.copy(now = LocalDateTime.now(), tripMinutes = minutes, volumePercent = volume(), isNight = night) }
                delay(1_000)
            }
        }
        // Contact remis = nouveau trajet + écran de démarrage.
        viewModelScope.launch {
            var wasPowered = power.isPowered.value
            power.isPowered.collect { powered ->
                if (powered && !wasPowered) {
                    tripStartMs = System.currentTimeMillis()
                    _state.update { it.copy(tripKm = 0.0, bootCount = it.bootCount + 1) }
                }
                wasPowered = powered
                _state.update { it.copy(isPowered = powered) }
            }
        }
        viewModelScope.launch {
            media.current.collect { m ->
                _state.update { it.copy(media = m) }
                loadLyrics(m)
            }
        }
        // Paroles : avance la ligne chantée 4 fois par seconde.
        viewModelScope.launch {
            while (true) {
                val lines = _state.value.lyrics
                if (lines != null) {
                    val idx = LyricsClient.indexAt(lines, _state.value.media.currentPositionMs(SystemClock.elapsedRealtime()))
                    if (idx != _state.value.lyricIndex) _state.update { it.copy(lyricIndex = idx) }
                }
                delay(250)
            }
        }
        // Notifications iPhone : relance l'écoute si le Bluetooth était éteint au démarrage.
        viewModelScope.launch {
            while (true) {
                if (bluetoothGranted) {
                    ancs.start()
                    ancs.connectBondedIphone()
                    _state.update { it.copy(tabletName = ancs.tabletName) }
                }
                delay(10_000)
            }
        }
        // Mises à jour : vérifie au démarrage puis toutes les 6 heures.
        viewModelScope.launch {
            while (true) {
                checkForUpdate()
                delay(6 * 60 * 60 * 1000L)
            }
        }
        viewModelScope.launch { obd.connected.collect { c -> _state.update { it.copy(obdConnected = c) } } }
        viewModelScope.launch {
            obd.data.collect { d ->
                _state.update { it.copy(obd = d) }
                if (isObdSpeedFresh(d)) {
                    _state.update { it.copy(speedKmh = d.speedKmh ?: 0, speedSource = SpeedSource.OBD, speedAccuracyKmh = null) }
                }
            }
        }
        viewModelScope.launch { ancs.connected.collect { c -> _state.update { it.copy(iphoneConnected = c) } } }
        viewModelScope.launch { ancs.status.collect { st -> _state.update { it.copy(iphoneStatus = st) } } }
        viewModelScope.launch { ancs.latest.collect { n -> if (n != null) _state.update { it.copy(notification = n) } } }
    }

    fun onPermissions(location: Boolean, bluetooth: Boolean) {
        _state.update { it.copy(hasLocationPermission = location) }
        if (location) startLocation()
        if (bluetooth) {
            bluetoothGranted = true
            obd.start(viewModelScope)
            ancs.start()
            _state.update { it.copy(tabletName = ancs.tabletName) }
        }
    }

    private fun startLocation() {
        if (locationJob != null) return
        locationJob = viewModelScope.launch {
            location.updates().collect { fix -> onGpsFix(fix) }
        }
    }

    /**
     * Vitesse : priorité au boîtier OBD2 (vitesse mesurée par la voiture, plusieurs fois par seconde).
     * Sans OBD2 : vitesse GPS lissée. Le GPS « bouge » de quelques km/h même à l'arrêt (surtout à
     * l'intérieur) : on n'affiche une vitesse qu'à partir de 7 km/h et on revient à 0 sous 4 km/h,
     * et on ignore les positions imprécises (plus de 25 m d'erreur).
     */
    private fun onGpsFix(fix: GpsFix) {
        navigator.onLocation(fix)
        val reliable = fix.accuracyM <= 25f
        val raw = if (reliable) fix.speedKmh else 0f
        val prev = smoothedGps
        val smoothed = if (prev == null) raw else prev + 0.5f * (raw - prev)
        smoothedGps = smoothed
        if (!moving && smoothed >= 7f) moving = true
        if (moving && smoothed < 4f) moving = false

        // Distance du trajet : seulement en roulant, avec une position fiable.
        val last = lastFix
        if (last != null && reliable && moving) {
            val km = haversineKm(last.lat, last.lon, fix.lat, fix.lon)
            if (km < 0.5) _state.update { it.copy(tripKm = it.tripKm + km) }
        }
        if (reliable) lastFix = fix

        _state.update {
            val base = it.copy(fix = fix, hasGpsFix = true, moving = moving || (it.obd.speedKmh ?: 0) > 3)
            if (isObdSpeedFresh(it.obd)) base
            else base.copy(
                speedKmh = if (moving) smoothed.roundToInt() else 0,
                speedSource = SpeedSource.GPS,
                speedAccuracyKmh = fix.speedAccuracyKmh,
            )
        }
    }

    private fun isObdSpeedFresh(d: ObdData) =
        d.speedKmh != null && System.currentTimeMillis() - d.speedTimeMs < 1_500

    // ---------- Guidage ----------

    /** Recherche d'adresses ou de lieux, en favorisant ceux proches de la voiture. */
    suspend fun searchPlaces(query: String): List<Place> {
        val here = navigator.position()
        return withContext(Dispatchers.IO) {
            runCatching {
                Geocoder.search(query, here?.lat ?: SunClock.DEFAULT_LAT, here?.lon ?: SunClock.DEFAULT_LON)
            }.getOrDefault(emptyList())
        }
    }

    fun startNavigation(place: Place) = navigator.start(place)
    fun stopNavigation() = navigator.stop()

    fun savedPlace(slot: String): Place? = savedPlaces.get(slot)
    fun savePlace(slot: String, place: Place) {
        savedPlaces.set(slot, place)
        _state.update { it.copy(homePlace = savedPlaces.get("home"), workPlace = savedPlaces.get("work")) }
    }

    /** Lance le guidage vers Maison ou Travail. Renvoie false si l'adresse n'est pas encore enregistrée. */
    fun navigateSaved(slot: String): Boolean {
        val place = savedPlaces.get(slot) ?: return false
        navigator.start(place)
        return true
    }

    /** Guidage vers la station-service la plus proche. */
    fun navigateToFuel() {
        viewModelScope.launch {
            val here = navigator.position()
            val stations = withContext(Dispatchers.IO) {
                runCatching {
                    Geocoder.search(
                        "station service",
                        here?.lat ?: SunClock.DEFAULT_LAT,
                        here?.lon ?: SunClock.DEFAULT_LON,
                        osmTag = "amenity:fuel",
                        limit = 5,
                    )
                }.getOrDefault(emptyList())
            }
            stations.firstOrNull()?.let { navigator.start(it) }
        }
    }

    // ---------- Musique ----------

    private fun loadLyrics(m: MediaInfo) {
        val title = m.title
        val artist = m.artist
        if (title.isNullOrBlank() || artist.isNullOrBlank()) {
            lyricsKey = null
            _state.update { it.copy(lyrics = null, lyricIndex = -1) }
            return
        }
        val key = "$artist|$title"
        if (key == lyricsKey) return
        lyricsKey = key
        _state.update { it.copy(lyrics = null, lyricIndex = -1) }
        if (lyricsCache.containsKey(key)) {
            _state.update { it.copy(lyrics = lyricsCache[key]) }
            return
        }
        viewModelScope.launch {
            val lines = withContext(Dispatchers.IO) {
                runCatching { LyricsClient.fetch(title, artist, m.album, m.durationMs) }.getOrNull()
            }
            if (lines != null) lyricsCache[key] = lines // un échec réseau sera retenté au prochain passage
            if (lyricsKey == key) _state.update { it.copy(lyrics = lines) }
        }
    }

    fun refreshMedia() = media.refresh()

    // ---------- Mise à jour ----------

    fun checkForUpdate() {
        if (_update.value.checking || _update.value.downloading) return
        viewModelScope.launch {
            _update.update { it.copy(checking = true, message = null) }
            val remote = withContext(Dispatchers.IO) { runCatching { Updater.latestVersionCode() }.getOrNull() }
            _update.update {
                when {
                    remote == null -> it.copy(checking = false, available = false, message = "Impossible de vérifier (connexion ou dépôt GitHub privé)")
                    remote > BuildConfig.VERSION_CODE -> it.copy(checking = false, available = true, remoteVersion = remote, message = null)
                    else -> it.copy(checking = false, available = false, remoteVersion = remote, message = "Tu as la dernière version")
                }
            }
        }
    }

    fun installUpdate() {
        val ctx = getApplication<Application>()
        if (!Updater.canInstall(ctx)) {
            _update.update { it.copy(message = "Autorise Opel Dash à installer des applis, puis touche à nouveau Mettre à jour") }
            Updater.openInstallPermission(ctx)
            return
        }
        if (_update.value.downloading) return
        viewModelScope.launch {
            _update.update { it.copy(downloading = true, progress = 0f, message = null) }
            val file = withContext(Dispatchers.IO) {
                runCatching { Updater.download(ctx) { p -> _update.update { it.copy(progress = p) } } }.getOrNull()
            }
            if (file == null) {
                _update.update { it.copy(downloading = false, message = "Téléchargement impossible, réessaie") }
                return@launch
            }
            _update.update { it.copy(downloading = false, progress = 1f) }
            Updater.install(ctx, file)
        }
    }

    // ---------- Réglages ----------

    fun setVoiceEnabled(enabled: Boolean) {
        navigator.voiceEnabled = enabled
        settings.voiceEnabled = enabled
        _state.update { it.copy(voiceEnabled = enabled) }
    }

    /** Thème forcé pour cette session seulement : au prochain démarrage, retour en automatique. */
    fun setThemeMode(mode: ThemeMode) = _state.update { it.copy(themeMode = mode) }

    fun setAvoidTolls(v: Boolean) {
        navigator.avoidTolls = v
        settings.avoidTolls = v
        _state.update { it.copy(avoidTolls = v) }
    }

    fun setAvoidHighways(v: Boolean) {
        navigator.avoidHighways = v
        settings.avoidHighways = v
        _state.update { it.copy(avoidHighways = v) }
    }

    fun setBuildings3d(v: Boolean) {
        settings.buildings3d = v
        _state.update { it.copy(buildings3d = v) }
    }

    fun setPlaceLabels(v: Boolean) {
        settings.placeLabels = v
        _state.update { it.copy(placeLabels = v) }
    }

    fun setLyricsEnabled(v: Boolean) {
        settings.lyricsEnabled = v
        _state.update { it.copy(lyricsEnabled = v) }
    }

    fun setDriverName(name: String) {
        val clean = name.trim().take(20)
        settings.driverName = clean
        _state.update { it.copy(driverName = clean) }
    }

    /** Ouvre la fiche d'une appli dans le Play Store (pour installer Spotify, par exemple). */
    fun openStore(packageName: String) {
        val ctx = getApplication<Application>()
        try {
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$packageName")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
            openUri("https://play.google.com/store/apps/details?id=$packageName")
        }
    }

    /** Ouvre un écran des réglages Android (accès aux notifications, Bluetooth, voix…). */
    fun openSystem(action: String) = openIntent(Intent(action))
    fun playPause() = media.playPause()
    fun next() = media.next()
    fun previous() = media.previous()

    fun volumeUp() = audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, 0)
    fun volumeDown() = audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, 0)
    private fun volume(): Int {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        return audio.getStreamVolume(AudioManager.STREAM_MUSIC) * 100 / max
    }

    /** Ouvre une appli externe (Waze, Maps, Autokit…) si elle est installée. */
    fun launchApp(packageName: String): Boolean {
        val ctx = getApplication<Application>()
        val intent = ctx.packageManager.getLaunchIntentForPackage(packageName) ?: return false
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(intent)
        return true
    }

    fun openUri(uri: String) {
        val ctx = getApplication<Application>()
        try {
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
        }
    }

    fun openSettings() = openIntent(Intent(android.provider.Settings.ACTION_SETTINGS))

    private fun openIntent(intent: Intent) {
        try {
            getApplication<Application>().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
        }
    }

    override fun onCleared() {
        navigator.release()
        power.unregister()
        media.release()
        ancs.stop()
    }

    private fun haversineKm(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * r * atan2(sqrt(a), sqrt(1 - a))
    }
}
