package fr.kuuro.opeldash

import android.content.Context
import android.net.Uri
import android.os.Build
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom

/** Élément affiché dans le panneau Spotify : titre, playlist, album ou artiste. */
data class SpotifyItem(
    val uri: String,
    val title: String,
    val subtitle: String,
    val imageUrl: String?,
    val kind: Kind,
    /** Playlist ou album d'où vient le titre : la lecture continue avec la suite. */
    val contextUri: String? = null,
) {
    enum class Kind { TRACK, PLAYLIST, ALBUM, ARTIST }
}

/** État du compte Spotify. */
data class SpotifyAccount(
    val configured: Boolean = false,
    val loggedIn: Boolean = false,
    val userName: String? = null,
    val userId: String? = null,
)

/** Réponse à une demande de lecture. */
sealed class PlayResult {
    data object Ok : PlayResult()
    data object NoDevice : PlayResult()
    data class Error(val message: String) : PlayResult()
}

/**
 * Compte Spotify de l'utilisateur via l'API Web officielle.
 * Connexion sécurisée « PKCE » : pas de mot de passe ni de secret dans l'appli, seulement un jeton
 * renouvelé automatiquement. Il faut une clé d'appli (Client ID) créée sur developer.spotify.com.
 * Les appels réseau se font hors du fil principal.
 */
class SpotifyClient(context: Context) {
    private val prefs = context.getSharedPreferences("opeldash_spotify", Context.MODE_PRIVATE)

    val clientId: String?
        get() = prefs.getString("client_id", null)?.trim()?.takeIf { it.isNotEmpty() }
            ?: BuildConfig.SPOTIFY_CLIENT_ID.takeIf { it.isNotBlank() }

    fun setClientId(id: String) {
        prefs.edit().putString("client_id", id.trim()).apply()
    }

    val isLoggedIn: Boolean get() = prefs.getString("refresh", null) != null

    fun account() = SpotifyAccount(
        configured = clientId != null,
        loggedIn = isLoggedIn,
        userName = prefs.getString("user_name", null),
        userId = prefs.getString("user_id", null),
    )

    // ---------- Connexion ----------

    /** Adresse de la page de connexion Spotify (ouverte dans le navigateur). */
    fun authorizeUrl(): String? {
        val id = clientId ?: return null
        val random = SecureRandom()
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
        val verifier = (1..64).map { alphabet[random.nextInt(alphabet.length)] }.joinToString("")
        val state = (1..16).map { alphabet[random.nextInt(alphabet.length)] }.joinToString("")
        val challenge = Base64.encodeToString(
            MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)),
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
        )
        prefs.edit().putString("verifier", verifier).putString("state", state).apply()
        return Uri.parse("https://accounts.spotify.com/authorize").buildUpon()
            .appendQueryParameter("client_id", id)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("redirect_uri", REDIRECT_URI)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("state", state)
            .appendQueryParameter("scope", SCOPES)
            .build().toString()
    }

    /** Retour de la page de connexion (opeldash://spotify-callback?code=…). Renvoie un message d'erreur ou null. */
    fun handleRedirect(uri: Uri): String? {
        uri.getQueryParameter("error")?.let { return "Connexion Spotify refusée ($it)" }
        val code = uri.getQueryParameter("code") ?: return "Connexion Spotify incomplète"
        if (uri.getQueryParameter("state") != prefs.getString("state", null)) return "Connexion Spotify expirée, recommence"
        val id = clientId ?: return "Clé Spotify manquante"
        val verifier = prefs.getString("verifier", null) ?: return "Connexion Spotify expirée, recommence"
        val (status, body) = form(
            "https://accounts.spotify.com/api/token",
            mapOf(
                "grant_type" to "authorization_code",
                "code" to code,
                "redirect_uri" to REDIRECT_URI,
                "client_id" to id,
                "code_verifier" to verifier,
            )
        )
        if (status != 200) return "Spotify a refusé la connexion ($status). Vérifie l’adresse de retour dans ta clé."
        saveTokens(JSONObject(body))
        prefs.edit().remove("verifier").remove("state").apply()
        loadProfile()
        return null
    }

    fun logout() {
        prefs.edit().remove("access").remove("refresh").remove("expires").remove("user_name").remove("user_id").apply()
    }

    private fun saveTokens(json: JSONObject) {
        val e = prefs.edit()
            .putString("access", json.getString("access_token"))
            .putLong("expires", System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000 - 60_000)
        json.optString("refresh_token").takeIf { it.isNotBlank() }?.let { e.putString("refresh", it) }
        e.apply()
    }

    /** Jeton valide, renouvelé si besoin. */
    private fun token(): String? {
        val access = prefs.getString("access", null)
        if (access != null && System.currentTimeMillis() < prefs.getLong("expires", 0)) return access
        val refresh = prefs.getString("refresh", null) ?: return null
        val id = clientId ?: return null
        val (status, body) = form(
            "https://accounts.spotify.com/api/token",
            mapOf("grant_type" to "refresh_token", "refresh_token" to refresh, "client_id" to id)
        )
        if (status == 400 || status == 401) {
            logout() // accès retiré depuis le compte Spotify
            return null
        }
        if (status != 200) return null
        saveTokens(JSONObject(body))
        return prefs.getString("access", null)
    }

    private fun loadProfile() {
        val (status, body) = api("GET", "/me")
        if (status != 200) return
        val me = JSONObject(body)
        prefs.edit()
            .putString("user_name", me.optString("display_name").ifBlank { me.optString("id") })
            .putString("user_id", me.optString("id"))
            .apply()
    }

    // ---------- Bibliothèque ----------

    fun playlists(): List<SpotifyItem> {
        val (status, body) = api("GET", "/me/playlists?limit=50")
        if (status != 200) return emptyList()
        val items = JSONObject(body).optJSONArray("items") ?: return emptyList()
        val liked = SpotifyItem(
            uri = "liked", title = "Titres likés", subtitle = "Ta bibliothèque",
            imageUrl = null, kind = SpotifyItem.Kind.PLAYLIST,
        )
        return listOf(liked) + items.objects().map { p ->
            SpotifyItem(
                uri = p.optString("uri"),
                title = p.optString("name"),
                subtitle = "Playlist · " + (p.optJSONObject("owner")?.optString("display_name") ?: ""),
                imageUrl = pickImage(p.optJSONArray("images")),
                kind = SpotifyItem.Kind.PLAYLIST,
            )
        }
    }

    fun recentlyPlayed(): List<SpotifyItem> {
        val (status, body) = api("GET", "/me/player/recently-played?limit=40")
        if (status != 200) return emptyList()
        val seen = mutableSetOf<String>()
        return (JSONObject(body).optJSONArray("items") ?: JSONArray()).objects().mapNotNull { entry ->
            val t = entry.optJSONObject("track") ?: return@mapNotNull null
            val item = track(t, entry.optJSONObject("context")?.optString("uri")?.takeIf { it.isNotBlank() })
            if (seen.add(item.uri)) item else null
        }
    }

    fun likedTracks(): List<SpotifyItem> {
        val (status, body) = api("GET", "/me/tracks?limit=50")
        if (status != 200) return emptyList()
        val userId = prefs.getString("user_id", null)
        val context = userId?.let { "spotify:user:$it:collection" }
        return (JSONObject(body).optJSONArray("items") ?: JSONArray()).objects().mapNotNull { entry ->
            entry.optJSONObject("track")?.let { track(it, context) }
        }
    }

    fun search(query: String): List<SpotifyItem> {
        val q = URLEncoder.encode(query, "UTF-8")
        val (status, body) = api("GET", "/search?q=$q&type=track,playlist,artist,album&limit=10&market=from_token")
        if (status != 200) return emptyList()
        val json = JSONObject(body)
        val out = mutableListOf<SpotifyItem>()
        json.optJSONObject("artists")?.optJSONArray("items")?.objects()?.take(3)?.forEach { a ->
            out += SpotifyItem(a.optString("uri"), a.optString("name"), "Artiste", pickImage(a.optJSONArray("images")), SpotifyItem.Kind.ARTIST)
        }
        json.optJSONObject("tracks")?.optJSONArray("items")?.objects()?.forEach { out += track(it, null) }
        json.optJSONObject("albums")?.optJSONArray("items")?.objects()?.take(4)?.forEach { a ->
            out += SpotifyItem(a.optString("uri"), a.optString("name"), "Album · " + artists(a), pickImage(a.optJSONArray("images")), SpotifyItem.Kind.ALBUM)
        }
        json.optJSONObject("playlists")?.optJSONArray("items")?.objects()?.take(4)?.forEach { p ->
            out += SpotifyItem(p.optString("uri"), p.optString("name"), "Playlist", pickImage(p.optJSONArray("images")), SpotifyItem.Kind.PLAYLIST)
        }
        return out
    }

    // ---------- Lecture ----------

    /**
     * Lance la lecture sur la tablette (l'appli Spotify doit tourner, même en arrière-plan),
     * sinon sur l'appareil Spotify actif. Spotify Premium est obligatoire pour piloter la lecture.
     */
    fun play(item: SpotifyItem): PlayResult {
        val (ds, dbody) = api("GET", "/me/player/devices")
        if (ds == 401 || ds == -1) return PlayResult.Error("Connexion Spotify perdue, reconnecte-toi")
        val devices = if (ds == 200) (JSONObject(dbody).optJSONArray("devices") ?: JSONArray()).objects() else emptyList()
        val model = Build.MODEL.lowercase()
        val target = devices.firstOrNull { d ->
            val name = d.optString("name").lowercase()
            d.optString("type").equals("Tablet", true) || name.contains(model) || model.contains(name)
        } ?: devices.firstOrNull { it.optBoolean("is_active") } ?: devices.firstOrNull()
        if (target == null) return PlayResult.NoDevice

        val body = JSONObject()
        when {
            item.uri == "liked" -> {
                val userId = prefs.getString("user_id", null) ?: return PlayResult.Error("Profil Spotify introuvable")
                body.put("context_uri", "spotify:user:$userId:collection")
            }
            item.kind == SpotifyItem.Kind.TRACK && item.contextUri != null -> {
                body.put("context_uri", item.contextUri)
                body.put("offset", JSONObject().put("uri", item.uri))
            }
            item.kind == SpotifyItem.Kind.TRACK -> body.put("uris", JSONArray().put(item.uri))
            else -> body.put("context_uri", item.uri)
        }
        val id = Uri.encode(target.optString("id"))
        var (status, text) = api("PUT", "/me/player/play?device_id=$id", body.toString())
        // Le contexte « titres likés » n'est pas accepté partout : on rejoue le titre seul.
        if (status == 400 && item.kind == SpotifyItem.Kind.TRACK && item.contextUri != null) {
            val retry = api("PUT", "/me/player/play?device_id=$id", JSONObject().put("uris", JSONArray().put(item.uri)).toString())
            status = retry.first
            text = retry.second
        }
        return when (status) {
            200, 202, 204 -> PlayResult.Ok
            404 -> PlayResult.NoDevice
            403 -> PlayResult.Error("Spotify Premium est nécessaire pour lancer un titre depuis Opel Dash")
            else -> PlayResult.Error("Spotify n’a pas pu lancer la lecture ($status)" + errorReason(text))
        }
    }

    // ---------- Outils ----------

    private fun track(t: JSONObject, context: String?): SpotifyItem {
        val album = t.optJSONObject("album")
        return SpotifyItem(
            uri = t.optString("uri"),
            title = t.optString("name"),
            subtitle = artists(t),
            imageUrl = pickImage(album?.optJSONArray("images")),
            kind = SpotifyItem.Kind.TRACK,
            contextUri = context ?: album?.optString("uri")?.takeIf { it.isNotBlank() },
        )
    }

    private fun artists(o: JSONObject): String =
        (o.optJSONArray("artists") ?: JSONArray()).objects().joinToString(", ") { it.optString("name") }

    /** Image d'environ 300 px (la liste va de la plus grande à la plus petite). */
    private fun pickImage(images: JSONArray?): String? {
        val list = (images ?: return null).objects()
        if (list.isEmpty()) return null
        return (list.lastOrNull { it.optInt("width", 0) >= 200 } ?: list.first()).optString("url").takeIf { it.isNotBlank() }
    }

    private fun errorReason(text: String): String = runCatching {
        val msg = JSONObject(text).optJSONObject("error")?.optString("message")
        if (msg.isNullOrBlank()) "" else " : $msg"
    }.getOrDefault("")

    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }

    /** Appel de l'API Web avec le jeton. Renvoie (-1, "") sans connexion. */
    private fun api(method: String, path: String, json: String? = null): Pair<Int, String> {
        val t = token() ?: return -1 to ""
        return request("https://api.spotify.com/v1$path", method, json, "application/json", "Bearer $t")
    }

    private fun form(url: String, fields: Map<String, String>): Pair<Int, String> {
        val body = fields.entries.joinToString("&") { (k, v) -> "$k=" + URLEncoder.encode(v, "UTF-8") }
        return request(url, "POST", body, "application/x-www-form-urlencoded", null)
    }

    private fun request(url: String, method: String, body: String?, contentType: String, auth: String?): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        return try {
            c.requestMethod = method
            c.connectTimeout = 10_000
            c.readTimeout = 10_000
            c.setRequestProperty("Accept", "application/json")
            if (auth != null) c.setRequestProperty("Authorization", auth)
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", contentType)
                c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            } else if (method == "PUT") {
                c.doOutput = true
                c.setFixedLengthStreamingMode(0)
            }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            code to (stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: "")
        } catch (e: Exception) {
            -2 to ""
        } finally {
            c.disconnect()
        }
    }

    companion object {
        const val REDIRECT_URI = "opeldash://spotify-callback"
        private const val SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing " +
            "playlist-read-private playlist-read-collaborative user-library-read user-read-recently-played"
    }
}
