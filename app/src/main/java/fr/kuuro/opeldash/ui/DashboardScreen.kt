package fr.kuuro.opeldash.ui

import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import fr.kuuro.opeldash.AppInfo
import fr.kuuro.opeldash.BuildConfig
import fr.kuuro.opeldash.DashboardState
import fr.kuuro.opeldash.DashboardViewModel
import fr.kuuro.opeldash.GeoPoint
import fr.kuuro.opeldash.IosNotification
import fr.kuuro.opeldash.LyricLine
import fr.kuuro.opeldash.NavState
import fr.kuuro.opeldash.Place
import fr.kuuro.opeldash.R
import fr.kuuro.opeldash.SpeedSource
import fr.kuuro.opeldash.ThemeMode
import fr.kuuro.opeldash.UpdateState
import fr.kuuro.opeldash.Weather
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

private val clock = DateTimeFormatter.ofPattern("HH:mm")
private val shortDate = DateTimeFormatter.ofPattern("EEE d MMM", Locale.FRENCH)

private const val WAZE = "com.waze"
private const val MAPS = "com.google.android.apps.maps"
private const val SPOTIFY = "com.spotify.music"
private const val AUTOKIT = "com.zjinnova.zlink" // À vérifier une fois l'APK Autokit installé

// Dimensions des panneaux (dp), utilisées aussi pour placer la voiture dans la zone visible de la carte.
private const val EDGE = 20
private const val GAP = 16
private const val SIDEBAR = 96
private const val TOP_BAR = 84
private const val RIGHT_COLUMN = 400
private const val MUSIC_HEIGHT = 184
private const val DOCK = 84
private const val NEARBY_CHIP = 70

/** Ressort commun à toutes les animations de l'écran : vif, sans rebond excessif. */
private fun <T> softSpring() = spring<T>(dampingRatio = 0.82f, stiffness = 380f)

/** Actions de la barre de navigation (latérale en paysage, en bas en portrait). */
private class DashActions(
    val home: () -> Unit,
    val navigation: () -> Unit,
    val music: () -> Unit,
    val carPlay: () -> Unit,
    val vehicle: () -> Unit,
    val settings: () -> Unit,
    val recenter: () -> Unit,
)

@Composable
fun DashboardScreen(viewModel: DashboardViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val nav by viewModel.nav.collectAsStateWithLifecycle()
    val update by viewModel.update.collectAsStateWithLifecycle()
    val apps by viewModel.apps.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val density = LocalDensity.current
    val configuration = LocalConfiguration.current
    val portrait = configuration.screenHeightDp > configuration.screenWidthDp

    // Recherche de destination : null = simple trajet, "home" / "work" = enregistre aussi l'adresse.
    var searchOpen by remember { mutableStateOf(false) }
    var searchSlot by remember { mutableStateOf<String?>(null) }
    fun openSearch(slot: String?) {
        searchSlot = slot
        searchOpen = true
    }
    var settingsOpen by remember { mutableStateOf(false) }
    var vehicleOpen by remember { mutableStateOf(false) }
    var spotifyOpen by remember { mutableStateOf(false) }
    var recenter by remember { mutableIntStateOf(0) }
    var following by remember { mutableStateOf(true) }
    var nearby by remember { mutableStateOf<NearbyPlace?>(null) }

    // Jour = clair, nuit = sombre : bascule au coucher et au lever du soleil.
    SideEffect { Dash.dark = state.dark }

    // Écran de démarrage : au lancement et à chaque remise du contact.
    var showBoot by remember { mutableStateOf(true) }
    LaunchedEffect(state.bootCount) {
        showBoot = true
        delay(BOOT_DURATION_MS)
        showBoot = false
    }

    // Notification iPhone : bulle en haut de l'écran pendant 9 s, puis elle s'efface.
    var bubble by remember { mutableStateOf<IosNotification?>(null) }
    LaunchedEffect(state.notification?.receivedAt) {
        val n = state.notification ?: return@LaunchedEffect
        if (System.currentTimeMillis() - n.receivedAt > 20_000) return@LaunchedEffect
        bubble = n
        delay(9_000)
        bubble = null
    }

    // Pendant le guidage, la voiture est dessinée sur la route (et la carte suit la direction de la route).
    val fix = state.fix
    val snap = nav.snap
    val shownFix = if (fix != null && nav.active && snap != null && snap.fixTimeMs == fix.timeMs) {
        fix.copy(lat = snap.lat, lon = snap.lon, bearing = snap.bearing)
    } else fix
    // Seule la partie du tracé encore à parcourir est dessinée.
    val shownRoute = remember(nav.active, nav.route, nav.routeIndex, snap) {
        val r = nav.route
        if (!nav.active || r.size < 2) emptyList()
        else {
            val i = nav.routeIndex.coerceIn(0, r.size - 2)
            val head = if (snap != null) GeoPoint(snap.lat, snap.lon) else r[i]
            listOf(head) + r.subList(i + 1, r.size)
        }
    }

    // Zone de la carte réellement visible entre les panneaux : la voiture y est placée.
    val cameraPadding = with(density) {
        if (portrait) doubleArrayOf(
            EDGE.dp.toPx().toDouble(),
            (EDGE + TOP_BAR + 12 + NEARBY_CHIP).dp.toPx().toDouble(),
            EDGE.dp.toPx().toDouble(),
            (EDGE + DOCK + 12 + MUSIC_HEIGHT + 12).dp.toPx().toDouble(),
        ) else doubleArrayOf(
            (EDGE + SIDEBAR + GAP).dp.toPx().toDouble(),
            (EDGE + TOP_BAR + GAP + NEARBY_CHIP).dp.toPx().toDouble(),
            (EDGE + RIGHT_COLUMN + GAP).dp.toPx().toDouble(),
            EDGE.dp.toPx().toDouble(),
        )
    }

    val actions = DashActions(
        home = {
            recenter++
            searchOpen = false
            settingsOpen = false
            vehicleOpen = false
        },
        navigation = { openSearch(null) },
        music = { spotifyOpen = true },
        carPlay = {
            if (!viewModel.launchApp(AUTOKIT)) {
                Toast.makeText(context, "Autokit n’est pas installé : il s’installe avec le boîtier CarPlay Carlinkit.", Toast.LENGTH_LONG).show()
            }
        },
        vehicle = { vehicleOpen = true },
        settings = { settingsOpen = true },
        recenter = { recenter++ },
    )

    Box(Modifier.fillMaxSize().background(Dash.MapGround)) {
        // Carte en fond, sur tout l'écran
        LiveMap(
            hasLocationPermission = state.hasLocationPermission,
            fix = shownFix,
            moving = state.moving,
            recenterKey = recenter,
            night = state.dark,
            route = shownRoute,
            cameraPadding = cameraPadding,
            buildings3d = state.buildings3d,
            map3d = state.map3d,
            placeLabels = state.placeLabels,
            onNearbyPlace = { nearby = it },
            onFollowChange = { following = it },
            modifier = Modifier.fillMaxSize()
        )
        // Fondus en haut et en bas pour que les panneaux se détachent de la carte
        Box(
            Modifier.fillMaxWidth().height(180.dp).align(Alignment.TopCenter)
                .background(Brush.verticalGradient(listOf(Dash.Ground.copy(alpha = 0.8f), Color.Transparent)))
        )
        Box(
            Modifier.fillMaxWidth().height(if (portrait) 380.dp else 200.dp).align(Alignment.BottomCenter)
                .background(Brush.verticalGradient(listOf(Color.Transparent, Dash.Ground.copy(alpha = 0.75f))))
        )

        if (portrait) {
            Column(
                Modifier.fillMaxSize().padding(EDGE.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                TopBar(state, nav, viewModel::stopNavigation)
                MapOverlay(
                    state = state, nearby = nearby, following = following, onRecenter = actions.recenter,
                    onToggle3d = { viewModel.setMap3d(!state.map3d) },
                    modifier = Modifier.weight(1f).fillMaxWidth()
                )
                MusicCard(state, viewModel, onOpenSpotify = actions.music, modifier = Modifier.fillMaxWidth().height(MUSIC_HEIGHT.dp))
                Dock(actions, state, update.available)
            }
        } else {
            Row(
                Modifier.fillMaxSize().padding(EDGE.dp),
                horizontalArrangement = Arrangement.spacedBy(GAP.dp)
            ) {
                Sidebar(actions, state, update.available)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(GAP.dp)) {
                    TopBar(state, nav, viewModel::stopNavigation)
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(GAP.dp)) {
                        MapOverlay(
                            state = state, nearby = nearby, following = following, onRecenter = actions.recenter,
                            onToggle3d = { viewModel.setMap3d(!state.map3d) },
                            modifier = Modifier.weight(1f).fillMaxHeight()
                        )
                        Column(
                            Modifier.width(RIGHT_COLUMN.dp).fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.Bottom)
                        ) {
                            MusicCard(state, viewModel, onOpenSpotify = actions.music, modifier = Modifier.fillMaxWidth().height(MUSIC_HEIGHT.dp))
                            VehicleCard(state, onClick = actions.vehicle)
                        }
                    }
                }
            }
        }

        // Bulle de notification et appel entrant, en haut au milieu, au-dessus de tout
        val popTop = if (portrait) (EDGE + TOP_BAR + 10).dp else (EDGE + 10).dp
        NotificationBubble(
            notification = bubble,
            apps = apps,
            onDismiss = { bubble = null },
            modifier = Modifier.align(Alignment.TopCenter).padding(top = popTop)
        )
        IncomingCallCard(
            call = state.incomingCall,
            apps = apps,
            onAnswer = viewModel::answerCall,
            onDecline = viewModel::declineCall,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = popTop)
        )

        AnimatedVisibility(
            visible = showBoot,
            enter = fadeIn(),
            exit = fadeOut(tween(700)) + scaleOut(tween(700), targetScale = 1.12f),
        ) {
            BootScreen(state)
        }
    }

    if (searchOpen) {
        SearchDialog(
            slot = searchSlot,
            navigating = nav.active || nav.computing,
            viewModel = viewModel,
            onDismiss = { searchOpen = false },
        )
    }
    if (settingsOpen) {
        SettingsDialog(
            state = state,
            update = update,
            viewModel = viewModel,
            onEditPlace = { slot ->
                settingsOpen = false
                openSearch(slot)
            },
            onDismiss = { settingsOpen = false },
        )
    }
    if (spotifyOpen) {
        SpotifyPanel(state = state, viewModel = viewModel, onDismiss = { spotifyOpen = false })
    }
    if (vehicleOpen) {
        VehicleDialog(state = state, onDismiss = { vehicleOpen = false })
    }
}

// ---------- Barre de navigation : latérale (paysage) ou en bas (portrait) ----------

@Composable
private fun Sidebar(actions: DashActions, state: DashboardState, updateAvailable: Boolean) {
    Column(
        Modifier
            .width(SIDEBAR.dp)
            .fillMaxHeight()
            .glass(34.dp)
            .padding(vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        SideButton(Icons.Rounded.Home, "Accueil, recentrer la carte", selected = true, onClick = actions.home)
        SideButton(Icons.Rounded.Navigation, "Où va-t-on ?", onClick = actions.navigation)
        SideButton(Icons.Rounded.MusicNote, "Spotify", onClick = actions.music)
        SideButton(Icons.Rounded.GridView, "CarPlay", onClick = actions.carPlay)
        SideButton(Icons.Rounded.DirectionsCar, "Véhicule", onClick = actions.vehicle)
        Spacer(Modifier.weight(1f))
        PhoneStatus(state, onClick = actions.settings)
        SettingsButton(updateAvailable, actions.settings)
    }
}

@Composable
private fun Dock(actions: DashActions, state: DashboardState, updateAvailable: Boolean) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(DOCK.dp)
            .glass(32.dp)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        SideButton(Icons.Rounded.Home, "Accueil, recentrer la carte", selected = true, onClick = actions.home)
        SideButton(Icons.Rounded.Navigation, "Où va-t-on ?", onClick = actions.navigation)
        SideButton(Icons.Rounded.MusicNote, "Spotify", onClick = actions.music)
        SideButton(Icons.Rounded.GridView, "CarPlay", onClick = actions.carPlay)
        SideButton(Icons.Rounded.DirectionsCar, "Véhicule", onClick = actions.vehicle)
        Spacer(Modifier.weight(1f))
        PhoneStatus(state, onClick = actions.settings)
        SettingsButton(updateAvailable, actions.settings)
    }
}

@Composable
private fun SideButton(icon: ImageVector, label: String, selected: Boolean = false, onClick: () -> Unit) {
    PressButton(
        onClick = onClick,
        size = 64.dp,
        shape = RoundedCornerShape(22.dp),
        background = if (selected) Brush.linearGradient(listOf(Color(0xFF7CC0FF), Dash.Accent, Color(0xFF3A5BFF)))
        else Brush.linearGradient(listOf(Dash.ButtonTop, Dash.ButtonBottom)),
        shadow = if (selected) 16.dp else 6.dp,
        shadowColor = if (selected) Dash.Accent else Dash.GlassShadow,
    ) {
        Icon(icon, label, tint = if (selected) Color.White else Dash.Text, modifier = Modifier.size(28.dp))
    }
}

@Composable
private fun SettingsButton(updateAvailable: Boolean, onClick: () -> Unit) {
    Box {
        SideButton(Icons.Rounded.Settings, "Réglages", onClick = onClick)
        if (updateAvailable) {
            Box(
                Modifier.align(Alignment.TopEnd).offset(x = 3.dp, y = (-3).dp).size(16.dp).clip(CircleShape)
                    .background(Dash.Danger).border(2.dp, Dash.GlassA, CircleShape)
            )
        }
    }
}

/** Petit téléphone au-dessus des réglages : vert avec une onde quand l'iPhone est connecté. */
@Composable
private fun PhoneStatus(state: DashboardState, onClick: () -> Unit) {
    val connected = state.iphoneConnected
    val good = Dash.Good
    val loop = rememberInfiniteTransition(label = "phone")
    val wave by loop.animateFloat(
        initialValue = 0f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2_400, easing = LinearEasing), RepeatMode.Restart),
        label = "wave",
    )
    Box(
        Modifier.size(56.dp).clip(CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        if (connected) {
            Canvas(Modifier.fillMaxSize()) {
                drawCircle(
                    good.copy(alpha = 0.32f * (1f - wave)),
                    radius = size.minDimension / 2f * (0.45f + 0.55f * wave)
                )
            }
        }
        Icon(
            Icons.Rounded.PhoneIphone,
            if (connected) "iPhone connecté" else "iPhone non connecté : ${state.iphoneStatus}",
            tint = if (connected) good else Dash.TextQuiet.copy(alpha = 0.55f),
            modifier = Modifier.size(28.dp)
        )
        Box(
            Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 12.dp).size(11.dp).clip(CircleShape)
                .background(if (connected) good else Dash.Danger)
                .border(2.dp, Dash.GlassA, CircleShape)
        )
    }
}

// ---------- Barre du haut : guidage ou trajet à gauche ; météo et heure à droite ----------

@Composable
private fun TopBar(state: DashboardState, nav: NavState, onStopNav: () -> Unit) {
    val guiding = nav.active || nav.computing || nav.error != null || nav.arrived
    Row(
        Modifier.fillMaxWidth().height(TOP_BAR.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        // Pendant un guidage, le prochain virage remplace le trajet (animation de bascule).
        AnimatedContent(
            targetState = guiding,
            modifier = Modifier.weight(1f, fill = false).fillMaxHeight().padding(end = GAP.dp),
            contentAlignment = Alignment.CenterStart,
            transitionSpec = {
                (slideInVertically(softSpring()) { -it } + fadeIn()) togetherWith (slideOutVertically { it } + fadeOut())
            },
            label = "topLeft"
        ) { g ->
            if (g) NavPill(nav, state, onStopNav, Modifier.fillMaxHeight())
            else TripCard(state, Modifier.fillMaxHeight())
        }
        ClockCard(state, Modifier.fillMaxHeight())
    }
}

@Composable
private fun TripCard(state: DashboardState, modifier: Modifier) {
    Row(
        modifier.glass(28.dp).padding(start = 16.dp, end = 24.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(22.dp)
    ) {
        Box(
            Modifier.size(52.dp).clip(RoundedCornerShape(16.dp))
                .background(Brush.linearGradient(listOf(Color(0xFF7CC0FF), Color(0xFF2F6BFF)))),
            contentAlignment = Alignment.Center
        ) { Icon(Icons.Rounded.Timeline, null, tint = Color.White, modifier = Modifier.size(26.dp)) }
        Metric("Trajet", "%.1f".format(Locale.FRANCE, state.tripKm), "km")
        Metric("Durée", "${state.tripMinutes}", "min")
        Metric(
            "Moyenne",
            if (state.tripMinutes > 0) "${(state.tripKm / (state.tripMinutes / 60.0)).toInt()}" else "--",
            "km/h"
        )
    }
}

@Composable
private fun Metric(label: String, value: String, unit: String) {
    Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(label.uppercase(), fontSize = 11.sp, letterSpacing = 0.6.sp, color = Dash.TextQuiet)
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            AnimatedContent(
                targetState = value,
                transitionSpec = { (slideInVertically { it / 2 } + fadeIn()) togetherWith (slideOutVertically { -it / 2 } + fadeOut()) },
                label = "metric"
            ) { v ->
                Text(v, fontSize = 24.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
            }
            Text(unit, fontSize = 12.sp, color = Dash.TextQuiet, modifier = Modifier.padding(bottom = 4.dp))
        }
    }
}

/** Prochain virage en haut à gauche : flèche, distance, rue, heure d'arrivée. */
@Composable
private fun NavPill(nav: NavState, state: DashboardState, onStop: () -> Unit, modifier: Modifier) {
    Row(
        modifier.glass(28.dp).padding(start = 12.dp, end = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        when {
            nav.computing -> {
                Box(Modifier.size(60.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(30.dp), color = Dash.Accent, strokeWidth = 3.dp)
                }
                Text("Calcul de l’itinéraire…", fontSize = 17.sp, fontWeight = FontWeight.Medium, color = Dash.Text)
            }
            nav.error != null -> {
                Box(
                    Modifier.size(60.dp).clip(RoundedCornerShape(18.dp)).background(Dash.Danger.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center
                ) { Icon(Icons.Rounded.Warning, null, tint = Dash.Danger, modifier = Modifier.size(30.dp)) }
                Text(
                    nav.error, fontSize = 14.sp, color = Dash.Text, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false).widthIn(max = 380.dp)
                )
            }
            nav.arrived -> {
                Box(
                    Modifier.size(60.dp).clip(RoundedCornerShape(18.dp)).background(Dash.Good.copy(alpha = 0.16f)),
                    contentAlignment = Alignment.Center
                ) { Icon(Icons.Rounded.Flag, null, tint = Dash.Good, modifier = Modifier.size(30.dp)) }
                Column(Modifier.weight(1f, fill = false)) {
                    Text("Vous êtes arrivé", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
                    Text(nav.destination?.name ?: "", fontSize = 13.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            else -> {
                Box(
                    Modifier.size(60.dp).shadow(14.dp, RoundedCornerShape(18.dp), spotColor = Dash.Accent)
                        .clip(RoundedCornerShape(18.dp))
                        .background(Brush.linearGradient(listOf(Color(0xFF7CC0FF), Color(0xFF2F6BFF)))),
                    contentAlignment = Alignment.Center
                ) {
                    AnimatedContent(
                        targetState = nav.maneuverType,
                        transitionSpec = { (scaleIn(softSpring()) + fadeIn()) togetherWith fadeOut() },
                        label = "arrow"
                    ) { t -> ManeuverArrow(t, Color.White, Modifier.size(38.dp)) }
                }
                Column(Modifier.weight(1f, fill = false).widthIn(max = 320.dp)) {
                    Text(
                        formatDistance(nav.distanceToManeuverM),
                        fontSize = 30.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, lineHeight = 32.sp
                    )
                    Text(nav.instruction, fontSize = 13.sp, color = Dash.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                val then = nav.thenType
                if (then != null) {
                    Column(
                        Modifier.clip(RoundedCornerShape(14.dp)).background(Dash.Track).padding(horizontal = 8.dp, vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("Puis", fontSize = 10.sp, color = Dash.TextQuiet)
                        ManeuverArrow(then, Dash.Text, Modifier.size(22.dp))
                    }
                }
                Box(Modifier.width(1.dp).height(44.dp).background(Dash.Track))
                Column {
                    val arrival = state.now.plusSeconds(nav.remainingS.toLong())
                    Text("Arrivée ${arrival.format(clock)}", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Dash.Good)
                    Text(
                        "${(nav.remainingS / 60).toInt().coerceAtLeast(1)} min · ${formatDistance(nav.remainingM)}",
                        fontSize = 12.sp, color = Dash.TextQuiet
                    )
                }
            }
        }
        IconButton(onClick = onStop, modifier = Modifier.size(40.dp)) {
            Icon(Icons.Rounded.Close, "Arrêter le guidage", tint = Dash.TextQuiet)
        }
    }
}

/** Météo (icône + température) et heure, côte à côte. */
@Composable
private fun ClockCard(state: DashboardState, modifier: Modifier) {
    Row(
        modifier.glass(28.dp).padding(horizontal = 22.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(18.dp)
    ) {
        val w = state.weather
        AnimatedVisibility(visible = w != null, enter = fadeIn() + expandHorizontally(), exit = fadeOut() + shrinkHorizontally()) {
            if (w != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(weatherIcon(w), w.label, tint = weatherTint(w), modifier = Modifier.size(34.dp))
                        Column {
                            Text("${w.temperatureC} °C", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, lineHeight = 24.sp)
                            Text(w.label, fontSize = 11.sp, color = Dash.TextQuiet, maxLines = 1)
                        }
                    }
                    Box(Modifier.width(1.dp).height(44.dp).background(Dash.Track))
                }
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            AnimatedContent(
                targetState = state.now.format(clock),
                transitionSpec = { (slideInVertically { it } + fadeIn()) togetherWith (slideOutVertically { -it } + fadeOut()) },
                label = "clock"
            ) { t ->
                Text(t, fontSize = 44.sp, fontWeight = FontWeight.Light, color = Dash.Text, lineHeight = 46.sp)
            }
            Text(state.now.format(shortDate), fontSize = 12.sp, color = Dash.TextQuiet)
        }
    }
}

private fun weatherIcon(w: Weather): ImageVector = when (w.code) {
    0 -> if (w.isDay) Icons.Rounded.WbSunny else Icons.Rounded.NightsStay
    1, 2 -> if (w.isDay) Icons.Rounded.WbCloudy else Icons.Rounded.Cloud
    3 -> Icons.Rounded.Cloud
    45, 48 -> Icons.Rounded.Dehaze
    in 51..67, in 80..82 -> Icons.Rounded.Umbrella
    in 71..77, 85, 86 -> Icons.Rounded.AcUnit
    in 95..99 -> Icons.Rounded.FlashOn
    else -> Icons.Rounded.Cloud
}

private fun weatherTint(w: Weather): Color = when {
    w.code in 0..2 && w.isDay -> Color(0xFFFFB020)
    w.code in 95..99 -> Color(0xFFFFC53D)
    w.code in 71..86 -> Color(0xFF8FD3FF)
    else -> Dash.Accent
}

// ---------- Bulle de notification et appel entrant ----------

/** Bulle sombre en haut au milieu, façon iPhone : vrai logo de l'appli, expéditeur · appli, message. */
@Composable
private fun NotificationBubble(
    notification: IosNotification?,
    apps: Map<String, AppInfo>,
    onDismiss: () -> Unit,
    modifier: Modifier,
) {
    // Garde le contenu pendant l'animation de sortie.
    var last by remember { mutableStateOf<IosNotification?>(null) }
    LaunchedEffect(notification) { if (notification != null) last = notification }
    val n = notification ?: last
    AnimatedVisibility(
        visible = notification != null,
        modifier = modifier,
        enter = slideInVertically(softSpring()) { -it * 2 } + fadeIn() + scaleIn(softSpring(), initialScale = 0.6f),
        exit = slideOutVertically(tween(350)) { -it * 2 } + fadeOut() + scaleOut(targetScale = 0.8f),
    ) {
        if (n == null) return@AnimatedVisibility
        val info = apps[n.appId]
        val appName = info?.name ?: n.app
        val sender = n.title.ifBlank { appName }
        val shape = RoundedCornerShape(36.dp)
        Row(
            Modifier
                .widthIn(min = 340.dp, max = 560.dp)
                .shadow(26.dp, shape, ambientColor = Color.Black, spotColor = Color.Black)
                .clip(shape)
                .background(Brush.verticalGradient(listOf(Color(0xF5232A36), Color(0xF50B0E14))))
                .border(1.dp, Brush.verticalGradient(listOf(Color(0x40FFFFFF), Color(0x0DFFFFFF))), shape)
                .clickable(onClick = onDismiss)
                .padding(start = 10.dp, end = 22.dp, top = 10.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            AppLogo(n, info, 48.dp)
            Column(Modifier.weight(1f, fill = false)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        sender, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Color.White,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false)
                    )
                    if (sender != appName) {
                        Text(" · $appName", fontSize = 14.sp, color = Color.White.copy(alpha = 0.6f), maxLines = 1)
                    }
                }
                if (n.message.isNotBlank()) {
                    Text(
                        n.message, fontSize = 14.sp, color = Color.White.copy(alpha = 0.88f),
                        maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 18.sp
                    )
                }
            }
        }
    }
}

/** Vrai logo de l'appli iPhone (App Store) ; à défaut, pastille de couleur avec un pictogramme. */
@Composable
private fun AppLogo(n: IosNotification, info: AppInfo?, size: Dp) {
    val shape = RoundedCornerShape(size * 0.26f)
    val icon = info?.icon
    if (icon != null) {
        Image(
            icon.asImageBitmap(), n.app,
            Modifier.size(size).clip(shape),
            contentScale = ContentScale.Crop
        )
    } else {
        val (vector, color) = appBadge(n.app)
        Box(
            Modifier.size(size).clip(shape).background(Brush.verticalGradient(listOf(color.copy(alpha = 0.8f), color))),
            contentAlignment = Alignment.Center
        ) { Icon(vector, null, tint = Color.White, modifier = Modifier.size(size * 0.55f)) }
    }
}

private fun appBadge(app: String): Pair<ImageVector, Color> = when (app) {
    "Messages" -> Icons.Rounded.ChatBubble to Color(0xFF34C759)
    "WhatsApp" -> Icons.Rounded.ChatBubble to Color(0xFF25D366)
    "Téléphone", "FaceTime" -> Icons.Rounded.Call to Color(0xFF34C759)
    "Mail" -> Icons.Rounded.Email to Color(0xFF1E88FF)
    "Calendrier" -> Icons.Rounded.Event to Color(0xFFFF3B30)
    "Instagram" -> Icons.Rounded.PhotoCamera to Color(0xFFE1306C)
    "Snapchat" -> Icons.Rounded.ChatBubble to Color(0xFFFFC400)
    "Telegram" -> Icons.Rounded.Send to Color(0xFF2AABEE)
    "Waze" -> Icons.Rounded.Navigation to Color(0xFF33CCFF)
    else -> Icons.Rounded.Notifications to Color(0xFF5E6AD2)
}

/** Appel entrant sur l'iPhone : nom de l'appelant, refuser, décrocher. */
@Composable
private fun IncomingCallCard(
    call: IosNotification?,
    apps: Map<String, AppInfo>,
    onAnswer: () -> Unit,
    onDecline: () -> Unit,
    modifier: Modifier,
) {
    var last by remember { mutableStateOf<IosNotification?>(null) }
    LaunchedEffect(call) { if (call != null) last = call }
    val c = call ?: last
    AnimatedVisibility(
        visible = call != null,
        modifier = modifier,
        enter = slideInVertically(softSpring()) { -it } + fadeIn() + scaleIn(softSpring(), initialScale = 0.7f),
        exit = slideOutVertically { -it } + fadeOut(),
    ) {
        if (c == null) return@AnimatedVisibility
        val loop = rememberInfiniteTransition(label = "ring")
        val ring by loop.animateFloat(
            initialValue = 0f, targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(1_600, easing = LinearEasing), RepeatMode.Restart),
            label = "ring",
        )
        val green = Color(0xFF34C759)
        val shape = RoundedCornerShape(40.dp)
        val appName = apps[c.appId]?.name ?: c.app
        Row(
            Modifier
                .widthIn(min = 520.dp, max = 640.dp)
                .shadow(28.dp, shape, ambientColor = Color.Black, spotColor = Color.Black)
                .clip(shape)
                .background(Brush.verticalGradient(listOf(Color(0xF5232A36), Color(0xF50B0E14))))
                .border(1.dp, Brush.verticalGradient(listOf(Color(0x40FFFFFF), Color(0x0DFFFFFF))), shape)
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Box(Modifier.size(68.dp), contentAlignment = Alignment.Center) {
                Canvas(Modifier.fillMaxSize()) {
                    drawCircle(green.copy(alpha = 0.45f * (1f - ring)), radius = size.minDimension / 2f * (0.72f + 0.28f * ring))
                }
                Box(
                    Modifier.size(52.dp).clip(CircleShape)
                        .background(Brush.verticalGradient(listOf(Color(0xFF9AA6BA), Color(0xFF5E6B80)))),
                    contentAlignment = Alignment.Center
                ) { Icon(Icons.Rounded.Person, null, tint = Color.White, modifier = Modifier.size(30.dp)) }
            }
            Column(Modifier.weight(1f)) {
                Text("Appel entrant · $appName", fontSize = 13.sp, color = green, fontWeight = FontWeight.Medium)
                Text(
                    c.title.ifBlank { "Numéro inconnu" },
                    fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Color.White,
                    maxLines = 1, overflow = TextOverflow.Ellipsis
                )
                if (c.message.isNotBlank()) {
                    Text(c.message, fontSize = 13.sp, color = Color.White.copy(alpha = 0.6f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            PressButton(
                onClick = onDecline, size = 60.dp,
                background = Brush.verticalGradient(listOf(Color(0xFFFF6B61), Color(0xFFE5332A))),
                shadowColor = Color(0xFFE5332A),
            ) { Icon(Icons.Rounded.CallEnd, "Refuser", tint = Color.White, modifier = Modifier.size(28.dp)) }
            PressButton(
                onClick = onAnswer, size = 60.dp,
                background = Brush.verticalGradient(listOf(Color(0xFF5BE07F), Color(0xFF28B14C))),
                shadowColor = Color(0xFF28B14C),
            ) { Icon(Icons.Rounded.Call, "Décrocher", tint = Color.White, modifier = Modifier.size(28.dp)) }
        }
    }
}

// ---------- Panneaux posés sur la carte ----------

@Composable
private fun MapOverlay(
    state: DashboardState,
    nearby: NearbyPlace?,
    following: Boolean,
    onRecenter: () -> Unit,
    onToggle3d: () -> Unit,
    modifier: Modifier,
) {
    Box(modifier) {
        // Bascule carte 3D / 2D, en bas à droite
        Column(
            Modifier.align(Alignment.BottomEnd),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            AnimatedVisibility(
                visible = !following,
                enter = scaleIn(softSpring()) + fadeIn(),
                exit = scaleOut() + fadeOut(),
            ) {
                PressButton(
                    onClick = onRecenter,
                    size = 64.dp,
                    background = Brush.linearGradient(listOf(Color(0xFF7CC0FF), Dash.Accent)),
                    shadowColor = Dash.Accent,
                ) { Icon(Icons.Rounded.Navigation, "Recentrer sur la voiture", tint = Color.White, modifier = Modifier.size(28.dp)) }
            }
            PressButton(
                onClick = onToggle3d,
                size = 64.dp,
                background = Brush.verticalGradient(listOf(Dash.GlassA, Dash.GlassB)),
                shadowColor = Dash.GlassShadow,
            ) {
                AnimatedContent(
                    targetState = state.map3d,
                    transitionSpec = { (scaleIn(softSpring()) + fadeIn()) togetherWith (scaleOut() + fadeOut()) },
                    label = "3d"
                ) { is3d ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(if (is3d) "3D" else "2D", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = Dash.Accent, lineHeight = 20.sp)
                        Text("carte", fontSize = 10.sp, color = Dash.TextQuiet, lineHeight = 11.sp)
                    }
                }
            }
        }

        // Lieu remarquable à côté de la voiture : parc, monument, musée…
        var lastPlace by remember { mutableStateOf<NearbyPlace?>(null) }
        LaunchedEffect(nearby) { if (nearby != null) lastPlace = nearby }
        AnimatedVisibility(
            visible = nearby != null,
            modifier = Modifier.align(Alignment.TopStart),
            enter = fadeIn() + slideInHorizontally(softSpring()) { -it / 3 },
            exit = fadeOut(),
        ) {
            (nearby ?: lastPlace)?.let { NearbyChip(it) }
        }

        SpeedCard(state, Modifier.align(Alignment.BottomStart))


        if (!state.hasLocationPermission) {
            Text(
                "Autorise la localisation pour afficher ta position",
                color = Dash.Text, fontSize = 15.sp,
                modifier = Modifier.align(Alignment.Center).glass(16.dp).padding(14.dp)
            )
        }
    }
}

// ---------- Vitesse et limitation ----------

/**
 * Bloc vitesse : cadran animé, vitesse en grand, panneau de limitation en haut à droite.
 * Au-delà de la limite : chiffres, cadran et contour du bloc passent au rouge et pulsent.
 */
@Composable
private fun SpeedCard(state: DashboardState, modifier: Modifier) {
    val limit = state.speedLimit
    val over = limit != null && state.speedKmh > limit
    val red = Color(0xFFFF3B30)
    val loop = rememberInfiniteTransition(label = "over")
    val beat by loop.animateFloat(
        initialValue = 0.35f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(650, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "beat",
    )
    val alarm by animateFloatAsState(if (over) 1f else 0f, tween(350), label = "alarm")
    val shape = RoundedCornerShape(34.dp)
    var lastLimit by remember { mutableIntStateOf(0) }
    LaunchedEffect(limit) { if (limit != null) lastLimit = limit }

    Box(
        modifier
            .size(width = 262.dp, height = 214.dp)
            .glass(34.dp, shadowColor = if (over) red else Dash.GlassShadow)
            .drawBehind {
                if (alarm > 0f) {
                    // Contour rouge qui pulse en cas d'excès de vitesse
                    drawRoundRect(
                        red.copy(alpha = alarm * (0.45f + 0.55f * beat)),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(34.dp.toPx()),
                        style = Stroke(4.dp.toPx())
                    )
                    drawRoundRect(
                        red.copy(alpha = alarm * 0.08f * beat),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(34.dp.toPx())
                    )
                }
            }
    ) {
        SpeedDial(state, over, Modifier.align(Alignment.CenterStart).padding(start = 12.dp).size(186.dp))
        AnimatedVisibility(
            visible = limit != null,
            modifier = Modifier.align(Alignment.TopEnd).padding(top = 12.dp, end = 12.dp),
            enter = scaleIn(softSpring(), initialScale = 0.3f) + fadeIn(),
            exit = scaleOut() + fadeOut(),
        ) {
            SpeedLimitSign(limit ?: lastLimit, over)
        }
        Text(
            when (state.speedSource) {
                SpeedSource.OBD -> "● OBD2"
                SpeedSource.GPS -> "● GPS"
                SpeedSource.NONE -> "○ GPS"
            },
            fontSize = 10.sp, letterSpacing = 0.6.sp,
            color = if (state.speedSource == SpeedSource.NONE) Dash.TextQuiet else Dash.Good,
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 14.dp)
        )
    }
}

@Composable
private fun SpeedDial(state: DashboardState, over: Boolean, modifier: Modifier) {
    val speed by animateFloatAsState(state.speedKmh.toFloat(), tween(500, easing = FastOutSlowInEasing), label = "speed")
    val shown = speed.roundToInt()
    val red = Color(0xFFFF3B30)
    val arcStart by animateColorAsState(if (over) Color(0xFFFF8A65) else Color(0xFF6C5CE7), tween(400), label = "arcStart")
    val arcEnd by animateColorAsState(if (over) red else Dash.Accent, tween(400), label = "arcEnd")
    val number by animateColorAsState(if (over) red else Dash.Text, tween(400), label = "number")
    val track = Dash.Track
    val tick = Dash.TextQuiet

    Box(modifier, contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = 10.dp.toPx()
            val arcSize = Size(size.width - stroke, size.height - stroke)
            val topLeft = Offset(stroke / 2, stroke / 2)
            val start = 135f
            val total = 270f
            drawArc(track, start, total, false, topLeft, arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
            // Graduations tous les 20 km/h
            val r = size.minDimension / 2f
            for (k in 0..8) {
                val a = Math.toRadians((start + total * k / 8f).toDouble())
                val outer = r - stroke * 1.7f
                val inner = outer - (if (k % 2 == 0) 8.dp.toPx() else 4.dp.toPx())
                drawLine(
                    tick.copy(alpha = 0.45f),
                    Offset(center.x + (cos(a) * inner).toFloat(), center.y + (sin(a) * inner).toFloat()),
                    Offset(center.x + (cos(a) * outer).toFloat(), center.y + (sin(a) * outer).toFloat()),
                    strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round
                )
            }
            val sweep = total * (speed / 160f).coerceIn(0f, 1f)
            if (sweep > 0.5f) {
                drawArc(
                    Brush.linearGradient(listOf(arcStart, arcEnd), start = Offset(0f, size.height), end = Offset(size.width, 0f)),
                    start, sweep, false, topLeft, arcSize, style = Stroke(stroke, cap = StrokeCap.Round)
                )
                // Point lumineux au bout de l'aiguille
                val a = Math.toRadians((start + sweep).toDouble())
                val rr = (size.minDimension - stroke) / 2f
                val tip = Offset(center.x + (cos(a) * rr).toFloat(), center.y + (sin(a) * rr).toFloat())
                drawCircle(arcEnd.copy(alpha = 0.3f), radius = stroke * 1.2f, center = tip)
                drawCircle(Color.White, radius = stroke * 0.32f, center = tip)
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "$shown",
                fontSize = if (shown >= 100) 60.sp else 68.sp,
                fontWeight = FontWeight.Normal,
                color = number,
                lineHeight = 68.sp,
                letterSpacing = (-2).sp,
            )
            Text(
                when (state.speedSource) {
                    SpeedSource.OBD -> "km/h · voiture"
                    else -> "km/h · GPS"
                },
                fontSize = 13.sp, color = Dash.TextQuiet
            )
        }
    }
}

/** Panneau de limitation de vitesse : disque blanc, couronne rouge, chiffres noirs ; il pulse en cas d'excès. */
@Composable
private fun SpeedLimitSign(limit: Int, over: Boolean) {
    val loop = rememberInfiniteTransition(label = "sign")
    val pulse by loop.animateFloat(
        initialValue = 1f, targetValue = 1.12f,
        animationSpec = infiniteRepeatable(tween(650, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "pulse",
    )
    Box(
        Modifier
            .scale(if (over) pulse else 1f)
            .size(60.dp)
            .shadow(if (over) 18.dp else 8.dp, CircleShape, spotColor = if (over) Color(0xFFFF3B30) else Color.Black)
            .clip(CircleShape)
            .background(Color.White)
            .border(6.dp, Color(0xFFE30613), CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Text(
            "$limit",
            fontSize = if (limit >= 100) 18.sp else 22.sp,
            fontWeight = FontWeight.Bold,
            color = Color(0xFF111111),
            textAlign = TextAlign.Center,
            letterSpacing = (-0.5).sp,
        )
    }
}

@Composable
private fun NearbyChip(place: NearbyPlace) {
    val icon = when (place.classKey) {
        "park", "garden" -> Icons.Rounded.Park
        "museum" -> Icons.Rounded.Museum
        else -> Icons.Rounded.AccountBalance
    }
    Row(
        Modifier
            .widthIn(max = 440.dp)
            .glass(24.dp)
            .padding(start = 10.dp, end = 18.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            Modifier.size(40.dp).clip(CircleShape).background(Dash.Accent.copy(alpha = 0.16f)),
            contentAlignment = Alignment.Center
        ) { Icon(icon, null, tint = Dash.Accent, modifier = Modifier.size(22.dp)) }
        Column {
            Text("À PROXIMITÉ · ${place.kind.uppercase()}", fontSize = 11.sp, color = Dash.TextQuiet, letterSpacing = 0.5.sp)
            Text(place.name, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * Flèche de manœuvre dessinée (types Valhalla) : tout droit, légèrement / à / fortement à droite ou à gauche,
 * demi-tour, rond-point, arrivée.
 */
@Composable
private fun ManeuverArrow(type: Int, color: Color, modifier: Modifier = Modifier) {
    if (type in 4..6) {
        Icon(Icons.Rounded.Flag, null, tint = color, modifier = modifier)
        return
    }
    val angle = when (type) {
        9, 18, 20, 23, 37 -> 45f        // légèrement à droite, bretelle, sortie, garder la droite
        10, 2 -> 90f                     // à droite
        11 -> 135f                       // fortement à droite
        16, 19, 21, 24, 38 -> -45f       // légèrement à gauche
        15, 3 -> -90f                    // à gauche
        14 -> -135f                      // fortement à gauche
        12, 13 -> 180f                   // demi-tour
        else -> 0f                       // tout droit, continuer, rond-point…
    }
    val roundabout = type in 26..27
    Canvas(modifier) {
        val w = size.width
        val h = size.height
        val stroke = w * 0.13f
        val base = Offset(w / 2, h * 0.95f)
        val pivot = Offset(w / 2, h * 0.5f)
        if (roundabout) {
            drawCircle(color, radius = w * 0.2f, center = Offset(w / 2, h * 0.42f), style = Stroke(stroke * 0.8f))
        }
        val rad = Math.toRadians(angle.toDouble())
        val len = h * 0.42f
        val tip = if (angle == 180f) {
            Offset(w * 0.25f, h * 0.65f)
        } else {
            Offset(pivot.x + (len * kotlin.math.sin(rad)).toFloat(), pivot.y - (len * kotlin.math.cos(rad)).toFloat())
        }
        val path = Path().apply {
            moveTo(base.x, base.y)
            lineTo(pivot.x, pivot.y)
            if (angle == 180f) {
                cubicTo(pivot.x, h * 0.1f, w * 0.25f, h * 0.1f, tip.x, tip.y)
            } else {
                lineTo(tip.x, tip.y)
            }
        }
        drawPath(path, color, style = Stroke(stroke, cap = StrokeCap.Round, join = StrokeJoin.Round))
        // Pointe de la flèche
        val dir = if (angle == 180f) Math.PI.toFloat() else rad.toFloat()
        val head = w * 0.22f
        fun corner(sign: Float): Offset {
            val a = dir + Math.PI.toFloat() + sign * 0.6f
            return Offset(tip.x + head * kotlin.math.sin(a), tip.y - head * kotlin.math.cos(a))
        }
        val headPath = Path().apply {
            moveTo(corner(1f).x, corner(1f).y)
            lineTo(tip.x, tip.y)
            lineTo(corner(-1f).x, corner(-1f).y)
        }
        drawPath(headPath, color, style = Stroke(stroke, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

private fun formatDistance(m: Double): String = when {
    m >= 1_000 -> "%.1f km".format(Locale.FRANCE, m / 1_000)
    m >= 100 -> "${(m / 10).toInt() * 10} m"
    else -> "${(m / 5).toInt() * 5} m"
}

@Composable
private fun SearchDialog(
    slot: String?,
    navigating: Boolean,
    viewModel: DashboardViewModel,
    onDismiss: () -> Unit,
) {
    var currentSlot by remember { mutableStateOf(slot) }
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Place>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var savedNote by remember { mutableStateOf<String?>(null) }
    val home = remember { viewModel.savedPlace("home") }
    val work = remember { viewModel.savedPlace("work") }

    LaunchedEffect(query) {
        if (query.trim().length < 3) {
            results = emptyList()
            loading = false
            return@LaunchedEffect
        }
        delay(400) // attend la fin de la frappe
        loading = true
        results = viewModel.searchPlaces(query.trim())
        loading = false
    }

    fun go(place: Place) {
        currentSlot?.let { viewModel.savePlace(it, place) }
        viewModel.startNavigation(place)
        onDismiss()
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier
                .width(680.dp)
                .heightIn(max = 600.dp)
                .shadow(30.dp, RoundedCornerShape(30.dp))
                .clip(RoundedCornerShape(30.dp))
                .background(Dash.Raised)
                .border(1.dp, Dash.GlassBorder, RoundedCornerShape(30.dp))
                .padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    when (currentSlot) {
                        "home" -> "Adresse de la maison"
                        "work" -> "Adresse du travail"
                        else -> "Où va-t-on ?"
                    },
                    fontSize = 24.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, modifier = Modifier.weight(1f)
                )
                IconButton(onClick = onDismiss) { Icon(Icons.Rounded.Close, "Fermer", tint = Dash.TextQuiet) }
            }
            if (currentSlot == null) {
                // Raccourcis : la première fois, Maison / Travail demandent l'adresse à enregistrer.
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    QuickButton("Maison", Icons.Rounded.Home, Modifier.weight(1f)) {
                        if (home != null) go(home) else currentSlot = "home"
                    }
                    QuickButton("Travail", Icons.Rounded.Work, Modifier.weight(1f)) {
                        if (work != null) go(work) else currentSlot = "work"
                    }
                    QuickButton("Station", Icons.Rounded.LocalGasStation, Modifier.weight(1f)) {
                        viewModel.navigateToFuel()
                        onDismiss()
                    }
                    if (navigating) {
                        QuickButton("Arrêter", Icons.Rounded.Close, Modifier.weight(1f), accent = true) {
                            viewModel.stopNavigation()
                            onDismiss()
                        }
                    }
                }
            }
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Adresse, lieu, ville…") },
                leadingIcon = { Icon(Icons.Rounded.Search, null) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                shape = RoundedCornerShape(18.dp),
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Dash.Text,
                    unfocusedTextColor = Dash.Text,
                    focusedBorderColor = Dash.Accent,
                    cursorColor = Dash.Accent,
                ),
            )
            if (loading) LinearProgressIndicator(Modifier.fillMaxWidth(), color = Dash.Accent)
            savedNote?.let { Text(it, fontSize = 13.sp, color = Dash.Good) }

            LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                items(results) { place ->
                    PlaceRow(
                        place,
                        Icons.Rounded.Place,
                        onClick = { go(place) },
                        onSaveHome = {
                            viewModel.savePlace("home", place)
                            savedNote = "Enregistré comme Maison : ${place.name}"
                        },
                        onSaveWork = {
                            viewModel.savePlace("work", place)
                            savedNote = "Enregistré comme Travail : ${place.name}"
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun QuickButton(
    label: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    accent: Boolean = false,
    onClick: () -> Unit,
) {
    Column(
        modifier
            .clip(RoundedCornerShape(20.dp))
            .background(if (accent) Dash.Accent else Dash.Track)
            .clickable(onClick = onClick)
            .padding(vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Icon(icon, null, tint = if (accent) Color.White else Dash.Accent, modifier = Modifier.size(28.dp))
        Text(label, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = if (accent) Color.White else Dash.Text)
    }
}

@Composable
private fun PlaceRow(
    place: Place,
    icon: ImageVector,
    onClick: () -> Unit,
    onSaveHome: (() -> Unit)? = null,
    onSaveWork: (() -> Unit)? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Box(
            Modifier.size(44.dp).clip(CircleShape).background(Dash.Accent.copy(alpha = 0.14f)),
            contentAlignment = Alignment.Center
        ) { Icon(icon, null, tint = Dash.Accent) }
        Column(Modifier.weight(1f)) {
            Text(place.name, fontSize = 17.sp, fontWeight = FontWeight.Medium, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (place.detail.isNotBlank()) {
                Text(place.detail, fontSize = 13.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (onSaveHome != null) {
            IconButton(onClick = onSaveHome) { Icon(Icons.Rounded.Home, "Enregistrer comme Maison", tint = Dash.TextQuiet) }
        }
        if (onSaveWork != null) {
            IconButton(onClick = onSaveWork) { Icon(Icons.Rounded.Work, "Enregistrer comme Travail", tint = Dash.TextQuiet) }
        }
    }
}


// ---------- Musique : lecteur, puis paroles en glissant vers la gauche ----------

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MusicCard(state: DashboardState, viewModel: DashboardViewModel, onOpenSpotify: () -> Unit, modifier: Modifier) {
    val pager = rememberPagerState(pageCount = { 2 })
    val scope = rememberCoroutineScope()

    // Volume affiché brièvement quand il change
    var volumeShown by remember { mutableStateOf(false) }
    var previousVolume by remember { mutableStateOf<Int?>(null) }
    LaunchedEffect(state.volumePercent) {
        val before = previousVolume
        previousVolume = state.volumePercent
        if (before == null || before == state.volumePercent) return@LaunchedEffect
        volumeShown = true
        delay(1_600)
        volumeShown = false
    }

    Box(modifier.glass(30.dp)) {
        HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
            if (page == 0) {
                PlayerPage(state, viewModel, onLyrics = { scope.launch { pager.animateScrollToPage(1) } }, onOpenSpotify = onOpenSpotify)
            } else {
                LyricsPage(state, onBack = { scope.launch { pager.animateScrollToPage(0) } })
            }
        }
        // Indicateur de page
        Row(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            repeat(2) { i ->
                val selected = pager.currentPage == i
                val w by animateDpAsState(if (selected) 18.dp else 6.dp, softSpring(), label = "dot")
                Box(
                    Modifier.height(6.dp).width(w).clip(CircleShape)
                        .background(if (selected) Dash.Accent else Dash.TextQuiet.copy(alpha = 0.35f))
                )
            }
        }
        AnimatedVisibility(
            visible = volumeShown,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = 10.dp),
            enter = fadeIn() + scaleIn(initialScale = 0.85f),
            exit = fadeOut(),
        ) {
            Row(
                Modifier.clip(CircleShape).background(Dash.Raised).border(1.dp, Dash.GlassBorder, CircleShape)
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(Icons.Rounded.VolumeUp, null, tint = Dash.Accent, modifier = Modifier.size(20.dp))
                val v by animateFloatAsState(state.volumePercent / 100f, softSpring(), label = "vol")
                Box(Modifier.width(140.dp).height(6.dp).clip(CircleShape).background(Dash.Track)) {
                    Box(Modifier.fillMaxHeight().fillMaxWidth(v).clip(CircleShape).background(Dash.Accent))
                }
                Text("${state.volumePercent} %", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
            }
        }
    }
}

@Composable
private fun PlayerPage(state: DashboardState, viewModel: DashboardViewModel, onLyrics: () -> Unit, onOpenSpotify: () -> Unit) {
    val context = LocalContext.current
    val media = state.media
    val hasLyrics = state.lyricsEnabled && !state.lyrics.isNullOrEmpty()
    Column(
        Modifier.fillMaxSize().padding(start = 18.dp, end = 18.dp, top = 14.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(
                Modifier.size(56.dp).shadow(12.dp, RoundedCornerShape(14.dp)).clip(RoundedCornerShape(14.dp))
                    .clickable(onClick = onOpenSpotify)
                    .background(Brush.linearGradient(listOf(Color(0xFF22C3B0), Color(0xFF4DA3FF), Color(0xFF8B6CF6)))),
                contentAlignment = Alignment.Center
            ) {
                val art = media.art
                Crossfade(targetState = art, label = "art") { a ->
                    if (a != null) {
                        Image(a.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                    } else {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Icon(Icons.Rounded.MusicNote, null, tint = Color.White, modifier = Modifier.size(26.dp))
                        }
                    }
                }
            }
            Column(Modifier.weight(1f)) {
                sourceLabel(media.sourceApp)?.let { src ->
                    Text("● $src", fontSize = 10.sp, letterSpacing = 0.8.sp, color = Color(0xFF1DB954), fontWeight = FontWeight.SemiBold)
                }
                Text(media.title ?: "Aucune lecture", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(media.artist ?: "Lance Spotify ou CarPlay", fontSize = 14.sp, color = Dash.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (hasLyrics) {
                Row(
                    Modifier.clip(CircleShape).background(Dash.Accent.copy(alpha = 0.14f)).clickable(onClick = onLyrics)
                        .padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text("Paroles", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Dash.Accent)
                    Icon(Icons.Rounded.ChevronRight, null, tint = Dash.Accent, modifier = Modifier.size(16.dp))
                }
            } else if (media.sourceApp == null && media.title == null) {
                TextButton(onClick = {
                    context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }) { Text("Autoriser", color = Dash.Accent) }
            }
        }
        // Avancement du morceau (relu chaque seconde avec l'heure)
        val duration = media.durationMs ?: 0L
        if (duration > 0) {
            @Suppress("UNUSED_VARIABLE") val tick = state.now
            val position = media.currentPositionMs().coerceIn(0L, duration)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(formatTime(position), fontSize = 11.sp, color = Dash.TextQuiet)
                Box(Modifier.weight(1f).height(4.dp).clip(CircleShape).background(Dash.Track)) {
                    Box(
                        Modifier.fillMaxHeight().fillMaxWidth(position.toFloat() / duration).clip(CircleShape)
                            .background(Brush.horizontalGradient(listOf(Color(0xFF7CC0FF), Dash.Accent)))
                    )
                }
                Text(formatTime(duration), fontSize = 11.sp, color = Dash.TextQuiet)
            }
        }
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            GlassIconButton(Icons.Rounded.VolumeDown, "Baisser le volume", viewModel::volumeDown)
            GlassIconButton(Icons.Rounded.SkipPrevious, "Morceau précédent", viewModel::previous)
            PressButton(
                onClick = viewModel::playPause,
                size = 58.dp,
                background = Brush.linearGradient(listOf(Color(0xFF7CC0FF), Dash.Accent, Color(0xFF3A5BFF))),
                shadow = 14.dp,
                shadowColor = Dash.Accent,
            ) {
                AnimatedContent(targetState = media.isPlaying, transitionSpec = { scaleIn() + fadeIn() togetherWith scaleOut() + fadeOut() }, label = "play") { playing ->
                    Icon(
                        if (playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                        if (playing) "Pause" else "Lecture",
                        tint = Color.White, modifier = Modifier.size(30.dp)
                    )
                }
            }
            GlassIconButton(Icons.Rounded.SkipNext, "Morceau suivant", viewModel::next)
            GlassIconButton(Icons.Rounded.VolumeUp, "Monter le volume", viewModel::volumeUp)
        }
    }
}

@Composable
private fun LyricsPage(state: DashboardState, onBack: () -> Unit) {
    val lines = state.lyrics?.takeIf { state.lyricsEnabled }
    Column(
        Modifier.fillMaxSize().padding(start = 18.dp, end = 10.dp, top = 10.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "PAROLES · ${(state.media.title ?: "").uppercase()}",
                fontSize = 11.sp, letterSpacing = 0.5.sp, color = Dash.TextQuiet,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f)
            )
            IconButton(onClick = onBack, modifier = Modifier.size(32.dp)) {
                Icon(Icons.Rounded.ChevronLeft, "Revenir au lecteur", tint = Dash.TextQuiet)
            }
        }
        if (lines.isNullOrEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    when {
                        !state.lyricsEnabled -> "Paroles désactivées dans les réglages"
                        state.media.title == null -> "Aucune musique en cours"
                        else -> "Paroles indisponibles pour ce titre"
                    },
                    fontSize = 14.sp, color = Dash.TextQuiet
                )
            }
        } else {
            LyricsView(lines, state.lyricIndex, Modifier.fillMaxSize())
        }
    }
}

@Composable
private fun LyricsView(lines: List<LyricLine>, index: Int, modifier: Modifier = Modifier) {
    Box(modifier, contentAlignment = Alignment.CenterStart) {
        AnimatedContent(
            targetState = index,
            transitionSpec = {
                (slideInVertically(softSpring()) { it / 2 } + fadeIn()) togetherWith (slideOutVertically { -it / 3 } + fadeOut())
            },
            label = "lyrics"
        ) { i ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                lines.getOrNull(i - 1)?.text?.let {
                    Text(it, fontSize = 14.sp, color = Dash.TextQuiet.copy(alpha = 0.7f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    lines.getOrNull(i)?.text?.ifBlank { "♪" } ?: "♪",
                    fontSize = 21.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text,
                    maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 25.sp
                )
                lines.getOrNull(i + 1)?.text?.let {
                    Text(it, fontSize = 14.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

private fun sourceLabel(pkg: String?): String? = when {
    pkg == null -> null
    pkg.contains("spotify") -> "SPOTIFY"
    pkg.contains("deezer") -> "DEEZER"
    pkg.contains("youtube") -> "YOUTUBE MUSIC"
    pkg.contains("zlink") || pkg.contains("autokit") -> "CARPLAY"
    else -> null
}

private fun formatTime(ms: Long): String {
    val s = ms / 1000
    return "%d:%02d".format(s / 60, s % 60)
}

@Composable
private fun GlassIconButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    PressButton(
        onClick = onClick,
        size = 48.dp,
        background = Brush.linearGradient(listOf(Dash.ButtonTop, Dash.ButtonBottom)),
        shadow = 6.dp,
    ) { Icon(icon, label, tint = Dash.Text, modifier = Modifier.size(24.dp)) }
}

// ---------- Véhicule (OBD2) : trois jauges circulaires ----------

@Composable
private fun VehicleCard(state: DashboardState, onClick: () -> Unit) {
    val obd = state.obd
    Column(
        Modifier
            .fillMaxWidth()
            .glass(28.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Véhicule", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
            Spacer(Modifier.weight(1f))
            Row(
                Modifier.clip(CircleShape)
                    .background((if (state.obdConnected) Dash.Good else Dash.TextQuiet).copy(alpha = 0.12f))
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                Icon(
                    if (state.obdConnected) Icons.Rounded.Check else Icons.Rounded.BluetoothSearching, null,
                    tint = if (state.obdConnected) Dash.Good else Dash.TextQuiet, modifier = Modifier.size(13.dp)
                )
                Text(
                    if (state.obdConnected) "OBD2 connecté" else "OBD2 non connecté",
                    fontSize = 11.sp, color = if (state.obdConnected) Dash.Good else Dash.TextQuiet
                )
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
            RingGauge(
                value = obd.rpm?.toFloat(), min = 0f, max = 6_000f,
                text = obd.rpm?.let { "%,d".format(Locale.FRANCE, it) } ?: "--", unit = "tr/min", label = "Régime",
                color = Dash.Accent,
            )
            RingGauge(
                value = obd.coolantC?.toFloat(), min = 40f, max = 120f,
                text = obd.coolantC?.toString() ?: "--", unit = "°C", label = "Moteur",
                color = if ((obd.coolantC ?: 0) > 105) Dash.Danger else Color(0xFF22C3B0),
            )
            RingGauge(
                value = obd.batteryV, min = 11f, max = 15f,
                text = obd.batteryV?.let { "%.1f".format(Locale.FRANCE, it) } ?: "--", unit = "V", label = "Batterie",
                color = if ((obd.batteryV ?: 13f) < 11.8f) Dash.Danger else Color(0xFF8B6CF6),
            )
        }
    }
}

@Composable
private fun RingGauge(value: Float?, min: Float, max: Float, text: String, unit: String, label: String, color: Color) {
    val target = value?.let { ((it - min) / (max - min)).coerceIn(0f, 1f) } ?: 0f
    val fraction by animateFloatAsState(target, tween(700, easing = FastOutSlowInEasing), label = "ring")
    val track = Dash.Track
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Box(Modifier.size(62.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) {
                val stroke = 5.dp.toPx()
                val arcSize = Size(size.width - stroke, size.height - stroke)
                val topLeft = Offset(stroke / 2, stroke / 2)
                drawArc(track, 135f, 270f, false, topLeft, arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
                if (fraction > 0.005f) {
                    drawArc(color, 135f, 270f * fraction, false, topLeft, arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(text, fontSize = if (text.length > 4) 13.sp else 16.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, lineHeight = 17.sp)
                Text(unit, fontSize = 9.sp, color = Dash.TextQuiet, lineHeight = 10.sp)
            }
        }
        Text(label, fontSize = 11.sp, color = Dash.TextQuiet)
    }
}

// ---------- Verre liquide et boutons ----------

/**
 * Verre liquide : verre translucide (blanc le jour, bleuté la nuit), reflet lumineux en haut,
 * trait de lumière en diagonale, liseré clair en haut qui s'éteint vers le bas, ombre douce.
 */
private fun Modifier.glass(radius: Dp, shadowColor: Color = Dash.GlassShadow): Modifier {
    val shape = RoundedCornerShape(radius)
    val a = Dash.GlassA
    val b = Dash.GlassB
    val sheen = Dash.Sheen
    val rim = Brush.verticalGradient(listOf(Dash.RimTop, Dash.RimBottom))
    return this
        .shadow(20.dp, shape, ambientColor = shadowColor, spotColor = shadowColor)
        .clip(shape)
        .background(Brush.verticalGradient(listOf(a, b)))
        .drawBehind {
            // Reflet sur le haut du panneau
            drawRect(
                Brush.verticalGradient(listOf(sheen, Color.Transparent), startY = 0f, endY = size.height * 0.5f),
                size = Size(size.width, size.height * 0.5f)
            )
            // Trait de lumière en diagonale
            drawRect(
                Brush.linearGradient(
                    0f to Color.Transparent,
                    0.42f to Color.Transparent,
                    0.5f to sheen.copy(alpha = sheen.alpha * 0.35f),
                    0.58f to Color.Transparent,
                    1f to Color.Transparent,
                    start = Offset.Zero,
                    end = Offset(size.width, size.height),
                )
            )
        }
        .border(1.dp, rim, shape)
}

/** Bouton qui s'enfonce légèrement au toucher, avec un ressort au relâchement. */
@Composable
private fun PressButton(
    onClick: () -> Unit,
    size: Dp,
    background: Brush,
    modifier: Modifier = Modifier,
    shape: Shape = CircleShape,
    shadow: Dp = 10.dp,
    shadowColor: Color = Color.Black,
    content: @Composable BoxScope.() -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        if (pressed) 0.88f else 1f,
        spring(dampingRatio = 0.45f, stiffness = 700f),
        label = "press"
    )
    Box(
        modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .size(size)
            .shadow(shadow, shape, ambientColor = shadowColor.copy(alpha = 0.5f), spotColor = shadowColor.copy(alpha = 0.6f))
            .clip(shape)
            .background(background)
            .border(1.dp, Brush.verticalGradient(listOf(Dash.RimTop, Dash.RimBottom)), shape)
            .clickable(interactionSource = interaction, indication = LocalIndication.current, onClick = onClick),
        contentAlignment = Alignment.Center,
        content = content
    )
}

// ---------- Réglages et véhicule ----------

@Composable
private fun PanelDialog(title: String, onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier
                .width(620.dp)
                .heightIn(max = 620.dp)
                .shadow(30.dp, RoundedCornerShape(30.dp))
                .clip(RoundedCornerShape(30.dp))
                .background(Dash.Raised)
                .border(1.dp, Dash.GlassBorder, RoundedCornerShape(30.dp))
                .verticalScroll(rememberScrollState())
                .padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, fontSize = 24.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, modifier = Modifier.weight(1f))
                IconButton(onClick = onDismiss) { Icon(Icons.Rounded.Close, "Fermer", tint = Dash.TextQuiet) }
            }
            content()
        }
    }
}

@Composable
private fun SettingRow(title: String, detail: String? = null, onClick: (() -> Unit)? = null, trailing: @Composable (() -> Unit)? = null) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Dash.Track)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 16.sp, fontWeight = FontWeight.Medium, color = Dash.Text)
            if (detail != null) Text(detail, fontSize = 13.sp, color = Dash.TextQuiet)
        }
        if (trailing != null) trailing()
        else if (onClick != null) Icon(Icons.Rounded.ChevronRight, null, tint = Dash.TextQuiet)
    }
}

@Composable
private fun SettingsSection(title: String) {
    Text(
        title.uppercase(),
        fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.8.sp, color = Dash.Accent,
        modifier = Modifier.padding(start = 6.dp, top = 8.dp)
    )
}

@Composable
private fun SettingSwitch(title: String, detail: String?, checked: Boolean, onChange: (Boolean) -> Unit) {
    SettingRow(title, detail, onClick = { onChange(!checked) }, trailing = {
        Switch(checked = checked, onCheckedChange = onChange, colors = SwitchDefaults.colors(checkedTrackColor = Dash.Accent))
    })
}

@Composable
private fun SettingsDialog(
    state: DashboardState,
    update: UpdateState,
    viewModel: DashboardViewModel,
    onEditPlace: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    PanelDialog("Réglages", onDismiss) {
        // ----- Mise à jour -----
        SettingRow(
            if (update.available) "Mise à jour disponible" else "Mise à jour",
            when {
                update.downloading -> "Téléchargement… ${(update.progress * 100).toInt()} %"
                update.checking -> "Vérification…"
                update.message != null -> update.message
                update.available -> "Version ${update.remoteVersion} prête à installer (tu as la ${BuildConfig.VERSION_CODE})"
                else -> "Version ${BuildConfig.VERSION_NAME}"
            },
            trailing = {
                Button(
                    onClick = { if (update.available) viewModel.installUpdate() else viewModel.checkForUpdate() },
                    enabled = !update.downloading && !update.checking,
                    colors = ButtonDefaults.buttonColors(containerColor = Dash.Accent),
                ) { Text(if (update.available) "Mettre à jour" else "Vérifier") }
            }
        )

        // ----- Affichage -----
        SettingsSection("Affichage")
        SettingRow(
            "Thème",
            when (state.themeMode) {
                ThemeMode.AUTO -> "Automatique : clair le jour, sombre la nuit"
                else -> "Forcé jusqu’au prochain démarrage, puis retour en automatique"
            },
        )
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            listOf(ThemeMode.AUTO to "Auto", ThemeMode.LIGHT to "Clair", ThemeMode.DARK to "Sombre").forEach { (mode, label) ->
                val selected = state.themeMode == mode
                Box(
                    Modifier
                        .weight(1f)
                        .height(52.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (selected) Dash.Accent else Dash.Track)
                        .clickable { viewModel.setThemeMode(mode) },
                    contentAlignment = Alignment.Center
                ) {
                    Text(label, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = if (selected) Color.White else Dash.Text)
                }
            }
        }
        SettingSwitch("Carte en 3D", "Carte inclinée ; sinon vue de dessus (aussi avec le bouton 3D / 2D)", state.map3d, viewModel::setMap3d)
        SettingSwitch("Immeubles en 3D", "Volumes des bâtiments sur la carte", state.buildings3d, viewModel::setBuildings3d)
        SettingSwitch("Noms des lieux", "Parcs, monuments, musées et étiquette « À proximité »", state.placeLabels, viewModel::setPlaceLabels)
        var name by remember { mutableStateOf(state.driverName) }
        OutlinedTextField(
            value = name,
            onValueChange = {
                name = it.take(20)
                viewModel.setDriverName(name)
            },
            label = { Text("Prénom affiché au démarrage") },
            singleLine = true,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(
                focusedTextColor = Dash.Text,
                unfocusedTextColor = Dash.Text,
                focusedBorderColor = Dash.Accent,
                cursorColor = Dash.Accent,
            ),
        )

        // ----- Guidage -----
        SettingsSection("Guidage")
        SettingSwitch(
            "Voix du guidage",
            if (state.voiceEnabled) "Les instructions sont annoncées à voix haute" else "Guidage silencieux",
            state.voiceEnabled, viewModel::setVoiceEnabled
        )
        SettingSwitch("Éviter les péages", "Pris en compte au prochain itinéraire", state.avoidTolls, viewModel::setAvoidTolls)
        SettingSwitch("Éviter les autoroutes", "Pris en compte au prochain itinéraire", state.avoidHighways, viewModel::setAvoidHighways)
        SettingRow("Maison", state.homePlace?.let { "${it.name} · ${it.detail}" } ?: "Pas encore enregistrée", onClick = { onEditPlace("home") })
        SettingRow("Travail", state.workPlace?.let { "${it.name} · ${it.detail}" } ?: "Pas encore enregistré", onClick = { onEditPlace("work") })
        SettingRow(
            "Voix française",
            "Synthèse vocale utilisée par le guidage",
            onClick = { viewModel.openSystem("com.android.settings.TTS_SETTINGS") }
        )

        // ----- Musique -----
        SettingsSection("Musique")
        val spotifyAccount by viewModel.spotifyAccount.collectAsStateWithLifecycle()
        SettingRow(
            "Compte Spotify",
            when {
                spotifyAccount.loggedIn -> "Connecté · ${spotifyAccount.userName ?: ""}"
                spotifyAccount.configured -> "Clé enregistrée, pas encore connecté (bouton Musique)"
                else -> "À relier depuis le bouton Musique"
            },
            trailing = {
                if (spotifyAccount.loggedIn) {
                    TextButton(onClick = viewModel::spotifyLogout) { Text("Déconnecter", color = Dash.Danger) }
                }
            }
        )
        SettingSwitch("Paroles", "Paroles synchronisées dans la carte musique", state.lyricsEnabled, viewModel::setLyricsEnabled)
        SettingRow(
            "Accès aux notifications",
            if (state.media.sourceApp != null) "Autorisé" else "À autoriser pour afficher Spotify et les paroles",
            onClick = { viewModel.openSystem(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS) }
        )

        // ----- Connexions -----
        SettingsSection("Connexions")
        SettingRow(
            "iPhone",
            "${state.iphoneStatus} · nom de la tablette : « ${state.tabletName ?: "?"} »",
            onClick = { viewModel.openSystem(Settings.ACTION_BLUETOOTH_SETTINGS) },
            trailing = {
                Button(
                    onClick = viewModel::reconnectIphone,
                    colors = ButtonDefaults.buttonColors(containerColor = Dash.Accent),
                ) { Text("Reconnecter") }
            }
        )
        SettingRow(
            "Rester connecté écran éteint",
            "Batterie : « Aucune restriction » et démarrage automatique activé pour Opel Dash",
            onClick = viewModel::openAppDetails
        )
        SettingRow(
            "Boîtier OBD2",
            if (state.obdConnected) "Connecté" else "Non connecté · à associer dans les réglages Bluetooth",
            onClick = { viewModel.openSystem(Settings.ACTION_BLUETOOTH_SETTINGS) }
        )
        SettingRow(
            "GPS",
            state.fix?.let { "Précision ±${it.accuracyM.toInt()} m" } ?: "Recherche du signal…",
            onClick = { viewModel.openSystem(Settings.ACTION_LOCATION_SOURCE_SETTINGS) }
        )

        // ----- Tablette -----
        SettingsSection("Tablette")
        SettingRow(
            "Écran d’accueil par défaut",
            "Choisir Opel Dash pour qu’il s’ouvre au démarrage",
            onClick = { viewModel.openSystem(Settings.ACTION_HOME_SETTINGS) }
        )
        SettingRow("Réglages Android", onClick = { viewModel.openSystem(Settings.ACTION_SETTINGS) })
        Text("Opel Dash ${BuildConfig.VERSION_NAME}", fontSize = 12.sp, color = Dash.TextQuiet, modifier = Modifier.padding(start = 6.dp))
    }
}

@Composable
private fun VehicleDialog(state: DashboardState, onDismiss: () -> Unit) {
    val obd = state.obd
    PanelDialog("Véhicule", onDismiss) {
        SettingRow(
            "Boîtier OBD2",
            if (state.obdConnected) "Connecté : données lues en direct dans la voiture"
            else "Non connecté. Branche le boîtier sous le volant, associe-le dans les réglages Bluetooth " +
                "de la tablette (nom avec OBD, Vgate, iCar, vLinker ou OBDLink), puis mets le contact."
        )
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f)) { SettingRow("Vitesse", "${obd.speedKmh?.toString() ?: "--"} km/h") }
            Box(Modifier.weight(1f)) { SettingRow("Régime", "${obd.rpm?.toString() ?: "--"} tr/min") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f)) { SettingRow("Température moteur", "${obd.coolantC?.toString() ?: "--"} °C") }
            Box(Modifier.weight(1f)) { SettingRow("Batterie", "${obd.batteryV?.let { "%.1f".format(it) } ?: "--"} V") }
        }
        SettingRow("Trajet en cours", "%.1f km · %d min".format(state.tripKm, state.tripMinutes))
    }
}
