package fr.kuuro.opeldash

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Ce que l'écran affiche pendant le guidage. */
data class NavState(
    val active: Boolean = false,
    val computing: Boolean = false,
    val error: String? = null,
    val destination: Place? = null,
    val route: List<GeoPoint> = emptyList(),
    val maneuverType: Int = 0,
    val instruction: String = "",
    val distanceToManeuverM: Double = 0.0,
    val thenType: Int? = null,
    val remainingM: Double = 0.0,
    val remainingS: Double = 0.0,
    val arrived: Boolean = false,
    /** Voiture « collée » à la route pendant le guidage (null si elle s'en écarte). */
    val snap: RouteSnap? = null,
    /** Indice du segment du tracé où se trouve la voiture : le tracé déjà parcouru n'est plus dessiné. */
    val routeIndex: Int = 0,
)

/** Position de la voiture projetée sur le tracé, avec la direction de la route à cet endroit. */
data class RouteSnap(val lat: Double, val lon: Double, val bearing: Float, val fixTimeMs: Long)

/**
 * Guidage virage par virage : calcule l'itinéraire, suit la voiture le long du tracé,
 * annonce les manœuvres à voix haute en français, recalcule si la voiture quitte l'itinéraire.
 * Toutes les méthodes publiques s'appellent depuis le fil principal.
 */
class Navigator(context: Context, private val scope: CoroutineScope) : TextToSpeech.OnInitListener {

    private val _state = MutableStateFlow(NavState())
    val state: StateFlow<NavState> = _state.asStateFlow()

    private val audio = context.getSystemService(AudioManager::class.java)
    private val speechAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
    private val tts = TextToSpeech(context.applicationContext, this)
    private var ttsReady = false
    private var focusRequest: AudioFocusRequest? = null

    /** Voix du guidage (activée par défaut). */
    var voiceEnabled = true

    /** Préférences d'itinéraire, prises en compte au prochain calcul. */
    var avoidTolls = false
    var avoidHighways = false

    private var route: Route? = null
    private var cumulative = DoubleArray(0)
    private var maneuverAt = DoubleArray(0)
    private var lastIndex = 0
    private var offRouteCount = 0
    private var lastRouteAt = 0L
    private val announced = mutableSetOf<String>()
    private var lastFix: GpsFix? = null
    private var job: Job? = null

    fun position(): GpsFix? = lastFix

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        tts.language = Locale.FRANCE
        tts.setAudioAttributes(speechAttributes)
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) = releaseFocus()
            @Deprecated("Remplacée par onError(String, Int)")
            override fun onError(utteranceId: String?) = releaseFocus()
        })
        ttsReady = true
    }

    fun start(destination: Place) {
        val fix = lastFix
        if (fix == null) {
            _state.value = NavState(error = "Position GPS pas encore trouvée, réessaie dans un instant", destination = destination)
            return
        }
        computeRoute(fix, destination, announce = true)
    }

    fun stop() {
        job?.cancel()
        route = null
        announced.clear()
        _state.value = NavState()
    }

    fun release() {
        job?.cancel()
        tts.stop()
        tts.shutdown()
    }

    private fun computeRoute(fix: GpsFix, destination: Place, announce: Boolean) {
        job?.cancel()
        lastRouteAt = System.currentTimeMillis()
        _state.update { it.copy(computing = true, error = null, destination = destination) }
        job = scope.launch {
            val heading = if (fix.speedKmh > 8f) fix.bearing else null
            val r = withContext(Dispatchers.IO) {
                runCatching { Router.route(fix.lat, fix.lon, heading, destination, avoidTolls, avoidHighways) }.getOrNull()
            }
            if (r == null || r.shape.size < 2 || r.maneuvers.isEmpty()) {
                _state.update {
                    it.copy(computing = false, error = "Itinéraire introuvable. Vérifie la connexion Internet de la tablette.")
                }
                return@launch
            }
            setRoute(r)
            if (announce) speak("C'est parti. " + r.maneuvers.first().pre)
            lastFix?.let { onLocation(it) }
        }
    }

    private fun setRoute(r: Route) {
        route = r
        cumulative = DoubleArray(r.shape.size)
        for (i in 1 until r.shape.size) cumulative[i] = cumulative[i - 1] + distance(r.shape[i - 1], r.shape[i])
        maneuverAt = DoubleArray(r.maneuvers.size) { cumulative[r.maneuvers[it].beginIndex.coerceIn(0, cumulative.size - 1)] }
        lastIndex = 0
        offRouteCount = 0
        announced.clear()
        _state.update {
            it.copy(active = true, computing = false, error = null, route = r.shape, destination = r.destination, arrived = false)
        }
    }

    /** À appeler à chaque position GPS. */
    fun onLocation(fix: GpsFix) {
        lastFix = fix
        val r = route ?: return
        if (r.shape.size < 2) return

        // Segment du tracé le plus proche, cherché d'abord autour de la dernière position connue.
        var best = -1
        var bestDistance = Double.MAX_VALUE
        var bestT = 0.0
        fun scan(from: Int, to: Int) {
            for (i in from..to) {
                val (d, t) = distanceToSegment(fix, r.shape[i], r.shape[i + 1])
                if (d < bestDistance) {
                    bestDistance = d
                    best = i
                    bestT = t
                }
            }
        }
        val last = r.shape.size - 2
        scan((lastIndex - 3).coerceIn(0, last), (lastIndex + 80).coerceIn(0, last))
        if (bestDistance > 60) scan(0, last)
        if (best < 0) return

        // Sortie d'itinéraire : 3 positions fiables à plus de 50 m du tracé → recalcul.
        if (bestDistance > 50 && fix.accuracyM < 30f) {
            offRouteCount++
            if (offRouteCount >= 3 && System.currentTimeMillis() - lastRouteAt > 8_000) {
                speak("Recalcul de l'itinéraire")
                computeRoute(fix, r.destination, announce = false)
                return
            }
        } else {
            offRouteCount = 0
        }
        lastIndex = best

        val along = cumulative[best] + bestT * (cumulative[best + 1] - cumulative[best])
        val total = cumulative.last().coerceAtLeast(1.0)
        val remaining = (total - along).coerceAtLeast(0.0)

        if (remaining < 30) {
            speak("Vous êtes arrivé à destination")
            route = null
            _state.update { NavState(arrived = true, destination = it.destination) }
            return
        }

        // Accroche à la route : le GPS dérive de quelques mètres, la voiture reste dessinée sur la chaussée.
        val a = r.shape[best]
        val b = r.shape[best + 1]
        val snap = if (bestDistance < 25 && fix.accuracyM < 40f) {
            RouteSnap(
                lat = a.lat + bestT * (b.lat - a.lat),
                lon = a.lon + bestT * (b.lon - a.lon),
                bearing = bearingOf(a, b),
                fixTimeMs = fix.timeMs,
            )
        } else null

        val next = maneuverAt.indices.firstOrNull { maneuverAt[it] > along + 8 } ?: r.maneuvers.lastIndex
        val m = r.maneuvers[next]
        val toManeuver = (maneuverAt[next] - along).coerceAtLeast(0.0)
        val then = if (next + 1 <= r.maneuvers.lastIndex && maneuverAt[next + 1] - maneuverAt[next] < 150) {
            r.maneuvers[next + 1].type
        } else null

        _state.update {
            it.copy(
                active = true,
                computing = false,
                error = null,
                maneuverType = m.type,
                instruction = m.instruction,
                distanceToManeuverM = toManeuver,
                thenType = then,
                remainingM = remaining,
                remainingS = r.timeS * (remaining / total),
                snap = snap,
                routeIndex = best,
            )
        }

        // Annonces vocales : une à l'approche, une au moment de tourner.
        val speedMs = (fix.speedKmh / 3.6).coerceAtLeast(5.0)
        val farDistance = if (fix.speedKmh > 70f) 1_000.0 else 400.0
        val legLength = maneuverAt[next] - (if (next > 0) maneuverAt[next - 1] else 0.0)
        if ("far$next" !in announced && toManeuver in (farDistance * 0.6)..farDistance && legLength > farDistance) {
            announced += "far$next"
            speak("Dans ${spokenDistance(toManeuver)}, ${m.alert.replaceFirstChar { it.lowercase() }}")
        }
        if ("now$next" !in announced && toManeuver <= speedMs * 6 + 25) {
            announced += "now$next"
            announced += "far$next"
            speak(m.pre)
        }
    }

    private fun speak(text: String) {
        if (!voiceEnabled || !ttsReady || text.isBlank()) return
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(speechAttributes)
            .build()
        focusRequest = request
        audio?.requestAudioFocus(request)
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "nav-${System.nanoTime()}")
    }

    private fun releaseFocus() {
        val request = focusRequest ?: return
        audio?.abandonAudioFocusRequest(request)
    }

    private fun spokenDistance(m: Double): String = when {
        m >= 950 -> {
            val km = (m / 100).roundToInt() / 10.0
            if (km == 1.0) "1 kilomètre" else "${km.toString().replace('.', ',').removeSuffix(",0")} kilomètres"
        }
        else -> "${((m / 50).roundToInt() * 50).coerceAtLeast(50)} mètres"
    }

    companion object {
        /** Distance en mètres entre deux points proches (projection plane, largement assez précise en ville). */
        fun distance(a: GeoPoint, b: GeoPoint): Double {
            val k = cos(Math.toRadians((a.lat + b.lat) / 2)) * 111_320.0
            val dx = (b.lon - a.lon) * k
            val dy = (b.lat - a.lat) * 110_540.0
            return sqrt(dx * dx + dy * dy)
        }

        /** Cap en degrés (0 = nord, 90 = est) pour aller de a vers b. */
        fun bearingOf(a: GeoPoint, b: GeoPoint): Float {
            val k = cos(Math.toRadians((a.lat + b.lat) / 2))
            val dx = (b.lon - a.lon) * k
            val dy = b.lat - a.lat
            return ((Math.toDegrees(kotlin.math.atan2(dx, dy)) + 360.0) % 360.0).toFloat()
        }

        /** Distance de la voiture au segment [a, b] et position relative (0 = a, 1 = b) de son projeté. */
        fun distanceToSegment(p: GpsFix, a: GeoPoint, b: GeoPoint): Pair<Double, Double> {
            val k = cos(Math.toRadians(p.lat)) * 111_320.0
            val ax = (a.lon - p.lon) * k
            val ay = (a.lat - p.lat) * 110_540.0
            val bx = (b.lon - p.lon) * k
            val by = (b.lat - p.lat) * 110_540.0
            val dx = bx - ax
            val dy = by - ay
            val len2 = dx * dx + dy * dy
            val t = if (len2 == 0.0) 0.0 else ((-ax * dx - ay * dy) / len2).coerceIn(0.0, 1.0)
            val x = ax + t * dx
            val y = ay + t * dy
            return sqrt(x * x + y * y) to t
        }
    }
}
