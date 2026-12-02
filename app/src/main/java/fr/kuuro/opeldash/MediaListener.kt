package fr.kuuro.opeldash

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Service vide : sa seule présence, une fois autorisé dans
 * Réglages > Notifications > Accès aux notifications, permet de lire les sessions média.
 */
class MediaListener : NotificationListenerService() {
    /**
     * Après une mise à jour de l'appli, Android oublie parfois de relancer ce service alors que l'accès
     * est toujours accordé : on lui demande de le relancer au lieu de devoir réautoriser à la main.
     */
    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        runCatching { requestRebind(ComponentName(this, MediaListener::class.java)) }
    }
}

/** L'accès aux notifications (musique, paroles) est-il accordé à Opel Dash ? */
fun hasNotificationAccess(context: Context): Boolean =
    androidx.core.app.NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

data class MediaInfo(
    val title: String? = null,
    val artist: String? = null,
    val album: String? = null,
    val art: Bitmap? = null,
    val isPlaying: Boolean = false,
    val sourceApp: String? = null,
    val durationMs: Long? = null,
    val positionMs: Long = 0L,
    val positionAt: Long = 0L,
    val speed: Float = 1f,
) {
    /** Position de lecture actuelle, extrapolée depuis la dernière mise à jour de l'appli de musique. */
    fun currentPositionMs(now: Long = SystemClock.elapsedRealtime()): Long =
        if (isPlaying) positionMs + ((now - positionAt) * speed).toLong() else positionMs
}

/** Suit la musique en cours sur la tablette (Spotify, Deezer, Autokit si elle publie une session). */
class MediaSource(private val context: Context) {

    private val manager = context.getSystemService(MediaSessionManager::class.java)!!
    private val listenerComponent = ComponentName(context, MediaListener::class.java)
    private var controller: MediaController? = null

    private val _current = MutableStateFlow(MediaInfo())
    val current: StateFlow<MediaInfo> = _current

    private val callback = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) = publish()
        override fun onPlaybackStateChanged(state: PlaybackState?) = publish()
        override fun onSessionDestroyed() = refresh()
    }

    private val sessionsListener =
        MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
            attach(controllers?.firstOrNull())
        }

    init {
        refresh()
    }

    /** À rappeler au retour sur l'appli : l'accès aux notifications a pu être accordé entre-temps. */
    fun refresh() {
        // Accès toujours accordé mais service décroché (typique juste après une mise à jour) : on le relance.
        if (hasNotificationAccess(context)) {
            runCatching { NotificationListenerService.requestRebind(listenerComponent) }
        }
        try {
            manager.removeOnActiveSessionsChangedListener(sessionsListener)
            manager.addOnActiveSessionsChangedListener(sessionsListener, listenerComponent)
            attach(manager.getActiveSessions(listenerComponent).firstOrNull())
        } catch (e: SecurityException) {
            // Accès aux notifications pas encore accordé.
            _current.value = MediaInfo()
        }
    }

    private fun attach(newController: MediaController?) {
        controller?.unregisterCallback(callback)
        controller = newController
        newController?.registerCallback(callback)
        publish()
    }

    private fun publish() {
        val c = controller
        val meta = c?.metadata
        val playback = c?.playbackState
        _current.value = MediaInfo(
            title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE),
            artist = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST),
            album = meta?.getString(MediaMetadata.METADATA_KEY_ALBUM),
            art = meta?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
                ?: meta?.getBitmap(MediaMetadata.METADATA_KEY_ART),
            isPlaying = playback?.state == PlaybackState.STATE_PLAYING,
            sourceApp = c?.packageName,
            durationMs = meta?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.takeIf { it > 0 },
            positionMs = playback?.position ?: 0L,
            positionAt = playback?.lastPositionUpdateTime ?: SystemClock.elapsedRealtime(),
            speed = playback?.playbackSpeed?.takeIf { it > 0f } ?: 1f,
        )
    }

    fun playPause() {
        val t = controller?.transportControls ?: return
        if (_current.value.isPlaying) t.pause() else t.play()
    }

    fun next() { controller?.transportControls?.skipToNext() }
    fun previous() { controller?.transportControls?.skipToPrevious() }

    fun release() {
        controller?.unregisterCallback(callback)
        try { manager.removeOnActiveSessionsChangedListener(sessionsListener) } catch (_: Exception) {}
    }
}
