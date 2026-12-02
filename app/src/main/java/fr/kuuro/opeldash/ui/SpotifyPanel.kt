package fr.kuuro.opeldash.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import fr.kuuro.opeldash.DashboardState
import fr.kuuro.opeldash.DashboardViewModel
import fr.kuuro.opeldash.SpotifyClient
import fr.kuuro.opeldash.SpotifyItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

private val SpotifyGreen = Color(0xFF1DB954)

/**
 * Spotify dans Opel Dash : écoutés récemment, playlists, titres likés, recherche.
 * Un toucher lance la lecture dans l'appli Spotify de la tablette, sans quitter le tableau de bord.
 */
@Composable
fun SpotifyPanel(state: DashboardState, viewModel: DashboardViewModel, onDismiss: () -> Unit) {
    val account by viewModel.spotifyAccount.collectAsStateWithLifecycle()
    val message by viewModel.spotifyMessage.collectAsStateWithLifecycle()

    LaunchedEffect(message) {
        if (message != null) {
            delay(4_000)
            viewModel.clearSpotifyMessage()
        }
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier
                .fillMaxWidth(0.94f)
                .fillMaxHeight(0.92f)
                .shadow(36.dp, RoundedCornerShape(36.dp))
                .clip(RoundedCornerShape(36.dp))
                .background(Brush.verticalGradient(listOf(Dash.Raised, Dash.Ground)))
                .border(1.dp, Dash.GlassBorder, RoundedCornerShape(36.dp))
        ) {
            Column(Modifier.fillMaxSize()) {
                // En-tête
                Row(
                    Modifier.fillMaxWidth().padding(start = 24.dp, end = 12.dp, top = 18.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Box(
                        Modifier.size(40.dp).clip(CircleShape).background(SpotifyGreen),
                        contentAlignment = Alignment.Center
                    ) { Icon(Icons.Rounded.GraphicEq, null, tint = Color.Black, modifier = Modifier.size(24.dp)) }
                    Column(Modifier.weight(1f)) {
                        Text("Spotify", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Dash.Text)
                        Text(
                            when {
                                account.loggedIn -> "Connecté · ${account.userName ?: "ton compte"}"
                                account.configured -> "Pas encore connecté"
                                else -> "À configurer (une seule fois)"
                            },
                            fontSize = 13.sp, color = Dash.TextQuiet
                        )
                    }
                    IconButton(onClick = onDismiss) { Icon(Icons.Rounded.Close, "Fermer", tint = Dash.TextQuiet) }
                }

                Box(Modifier.weight(1f).fillMaxWidth()) {
                    if (account.loggedIn) {
                        Library(viewModel)
                    } else {
                        Setup(account.configured, viewModel)
                    }
                }

                MiniPlayer(state, viewModel)
            }

            // Message (lecture lancée, erreur…)
            AnimatedVisibility(
                visible = message != null,
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 76.dp),
                enter = slideInVertically { -it } + fadeIn(),
                exit = slideOutVertically { -it } + fadeOut(),
            ) {
                var last by remember { mutableStateOf("") }
                LaunchedEffect(message) { message?.let { last = it } }
                Text(
                    message ?: last,
                    color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Medium,
                    modifier = Modifier
                        .shadow(16.dp, CircleShape)
                        .clip(CircleShape)
                        .background(Color(0xF2141A24))
                        .padding(horizontal = 20.dp, vertical = 10.dp)
                )
            }
        }
    }
}

// ---------- Bibliothèque ----------

@Composable
private fun Library(viewModel: DashboardViewModel) {
    var tab by remember { mutableStateOf("recent") }
    var query by remember { mutableStateOf("") }
    var items by remember { mutableStateOf<List<SpotifyItem>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    val keyboard = LocalSoftwareKeyboardController.current

    LaunchedEffect(tab, query) {
        loading = true
        items = if (tab == "search") {
            if (query.trim().length < 2) emptyList() else {
                delay(350)
                viewModel.spotifySearch(query.trim())
            }
        } else {
            viewModel.spotifyLibrary(tab)
        }
        loading = false
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                "recent" to "Récents",
                "playlists" to "Playlists",
                "liked" to "Titres likés",
                "search" to "Rechercher",
            ).forEach { (key, label) ->
                val selected = tab == key
                Text(
                    label,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (selected) Color.Black else Dash.Text,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(if (selected) SpotifyGreen else Dash.Track)
                        .clickable { tab = key }
                        .padding(horizontal = 18.dp, vertical = 10.dp)
                )
            }
            Spacer(Modifier.weight(1f))
            if (loading) CircularProgressIndicator(Modifier.size(22.dp), color = SpotifyGreen, strokeWidth = 2.5.dp)
        }
        if (tab == "search") {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Titre, artiste, album, playlist…") },
                leadingIcon = { Icon(Icons.Rounded.Search, null) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
                shape = RoundedCornerShape(18.dp),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Dash.Text,
                    unfocusedTextColor = Dash.Text,
                    focusedBorderColor = SpotifyGreen,
                    cursorColor = SpotifyGreen,
                ),
            )
        }
        if (!loading && items.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    when (tab) {
                        "search" -> if (query.isBlank()) "Tape un titre ou un artiste" else "Aucun résultat"
                        else -> "Rien à afficher pour l’instant"
                    },
                    fontSize = 15.sp, color = Dash.TextQuiet
                )
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(168.dp),
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                items(items) { item ->
                    ItemCard(item) {
                        keyboard?.hide()
                        viewModel.spotifyPlay(item)
                    }
                }
            }
        }
    }
}

@Composable
private fun ItemCard(item: SpotifyItem, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.94f else 1f, spring(dampingRatio = 0.5f, stiffness = 600f), label = "press")
    Column(
        Modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clip(RoundedCornerShape(20.dp))
            .clickable(interactionSource = interaction, indication = null, onClick = onClick)
            .padding(4.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        val shape: Shape = if (item.kind == SpotifyItem.Kind.ARTIST) CircleShape else RoundedCornerShape(16.dp)
        Box {
            if (item.uri == "liked") {
                Box(
                    Modifier.fillMaxWidth().aspectRatio(1f).shadow(10.dp, shape).clip(shape)
                        .background(Brush.linearGradient(listOf(Color(0xFF4A2BD6), Color(0xFF8FB3FF)))),
                    contentAlignment = Alignment.Center
                ) { Icon(Icons.Rounded.Favorite, null, tint = Color.White, modifier = Modifier.size(56.dp)) }
            } else {
                NetImage(item.imageUrl, Modifier.fillMaxWidth().aspectRatio(1f).shadow(10.dp, shape), shape)
            }
            Box(
                Modifier.align(Alignment.BottomEnd).padding(8.dp).size(42.dp).shadow(8.dp, CircleShape)
                    .clip(CircleShape).background(SpotifyGreen),
                contentAlignment = Alignment.Center
            ) { Icon(Icons.Rounded.PlayArrow, "Lire", tint = Color.Black, modifier = Modifier.size(26.dp)) }
        }
        Text(item.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(item.subtitle, fontSize = 12.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ---------- Mini-lecteur en bas du panneau ----------

@Composable
private fun MiniPlayer(state: DashboardState, viewModel: DashboardViewModel) {
    val media = state.media
    Row(
        Modifier
            .fillMaxWidth()
            .background(Dash.Track)
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Box(Modifier.size(52.dp).clip(RoundedCornerShape(12.dp)).background(Dash.Track), contentAlignment = Alignment.Center) {
            val art = media.art
            if (art != null) Image(art.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            else Icon(Icons.Rounded.MusicNote, null, tint = Dash.TextQuiet)
        }
        Column(Modifier.weight(1f)) {
            Text(media.title ?: "Aucune lecture", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(media.artist ?: "Choisis un titre ou une playlist", fontSize = 13.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconButton(onClick = viewModel::previous) { Icon(Icons.Rounded.SkipPrevious, "Précédent", tint = Dash.Text) }
        Box(
            Modifier.size(52.dp).clip(CircleShape).background(SpotifyGreen).clickable(onClick = viewModel::playPause),
            contentAlignment = Alignment.Center
        ) {
            AnimatedContent(targetState = media.isPlaying, transitionSpec = { scaleIn() + fadeIn() togetherWith fadeOut() }, label = "pp") { playing ->
                Icon(if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (playing) "Pause" else "Lecture", tint = Color.Black, modifier = Modifier.size(30.dp))
            }
        }
        IconButton(onClick = viewModel::next) { Icon(Icons.Rounded.SkipNext, "Suivant", tint = Dash.Text) }
    }
}

// ---------- Première configuration ----------

@Composable
private fun Setup(configured: Boolean, viewModel: DashboardViewModel) {
    var clientId by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 28.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        if (!configured) {
            Text("Relier ton compte Spotify (une seule fois)", fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
            Step(1, "Sur developer.spotify.com/dashboard, connecte-toi avec ton compte Spotify et touche « Create app ».")
            Step(2, "Nom : Opel Dash. Redirect URI : ${SpotifyClient.REDIRECT_URI}  (touche Add). Coche « Web API », accepte, Save.")
            Step(3, "Dans Settings, copie le « Client ID » et colle-le ci-dessous.")
            OutlinedTextField(
                value = clientId,
                onValueChange = { clientId = it.trim() },
                label = { Text("Client ID Spotify") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Dash.Text,
                    unfocusedTextColor = Dash.Text,
                    focusedBorderColor = SpotifyGreen,
                    cursorColor = SpotifyGreen,
                ),
            )
            Button(
                onClick = { viewModel.spotifySetClientId(clientId) },
                enabled = clientId.length >= 20,
                colors = ButtonDefaults.buttonColors(containerColor = SpotifyGreen, contentColor = Color.Black),
                shape = CircleShape,
            ) { Text("Enregistrer la clé", fontWeight = FontWeight.SemiBold) }
        } else {
            Spacer(Modifier.height(30.dp))
            Text("Connecte-toi à Spotify", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
            Text(
                "La page de connexion s’ouvre dans le navigateur ; une fois accepté, tu reviens ici automatiquement. " +
                    "Spotify Premium est nécessaire pour lancer les titres depuis Opel Dash.",
                fontSize = 15.sp, color = Dash.TextSoft
            )
            Button(
                onClick = viewModel::spotifyLogin,
                colors = ButtonDefaults.buttonColors(containerColor = SpotifyGreen, contentColor = Color.Black),
                shape = CircleShape,
                contentPadding = PaddingValues(horizontal = 28.dp, vertical = 14.dp),
            ) { Text("Se connecter à Spotify", fontSize = 16.sp, fontWeight = FontWeight.Bold) }
            TextButton(onClick = { viewModel.spotifySetClientId("") }) { Text("Changer de clé", color = Dash.TextQuiet) }
        }
    }
}

@Composable
private fun Step(n: Int, text: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.size(28.dp).clip(CircleShape).background(SpotifyGreen), contentAlignment = Alignment.Center) {
            Text("$n", fontWeight = FontWeight.Bold, color = Color.Black, fontSize = 14.sp)
        }
        Text(text, fontSize = 15.sp, color = Dash.TextSoft, modifier = Modifier.weight(1f))
    }
}

// ---------- Images (pochettes) ----------

private object CoverCache {
    private val cache = LruCache<String, Bitmap>(120)

    suspend fun load(url: String): Bitmap? {
        cache.get(url)?.let { return it }
        return withContext(Dispatchers.IO) {
            runCatching {
                val c = URL(url).openConnection() as HttpURLConnection
                try {
                    c.connectTimeout = 8_000
                    c.readTimeout = 8_000
                    c.inputStream.use { BitmapFactory.decodeStream(it) }
                } finally {
                    c.disconnect()
                }
            }.getOrNull()?.also { cache.put(url, it) }
        }
    }
}

@Composable
private fun NetImage(url: String?, modifier: Modifier, shape: Shape) {
    val bitmap by produceState<Bitmap?>(initialValue = null, url) {
        value = url?.let { CoverCache.load(it) }
    }
    Box(
        modifier.clip(shape).background(Brush.linearGradient(listOf(Color(0xFF2A3546), Color(0xFF151C28)))),
        contentAlignment = Alignment.Center
    ) {
        val b = bitmap
        if (b != null) {
            Image(b.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        } else {
            Icon(Icons.Rounded.MusicNote, null, tint = Color.White.copy(alpha = 0.5f), modifier = Modifier.size(40.dp))
        }
    }
}
