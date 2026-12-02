package fr.kuuro.opeldash.ui

import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import fr.kuuro.opeldash.BuildConfig
import fr.kuuro.opeldash.DashboardState
import fr.kuuro.opeldash.DashboardViewModel
import fr.kuuro.opeldash.NavState
import fr.kuuro.opeldash.Place
import fr.kuuro.opeldash.R
import fr.kuuro.opeldash.SpeedSource
import fr.kuuro.opeldash.ThemeMode
import fr.kuuro.opeldash.UpdateState
import kotlinx.coroutines.delay
import java.time.format.DateTimeFormatter
import java.util.Locale

private val clock = DateTimeFormatter.ofPattern("HH:mm")
private val shortDate = DateTimeFormatter.ofPattern("EEE d MMM", Locale.FRENCH)

private const val WAZE = "com.waze"
private const val MAPS = "com.google.android.apps.maps"
private const val SPOTIFY = "com.spotify.music"
private const val AUTOKIT = "com.zjinnova.zlink" // À vérifier une fois l'APK Autokit installé

@Composable
fun DashboardScreen(viewModel: DashboardViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val nav by viewModel.nav.collectAsStateWithLifecycle()
    val update by viewModel.update.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val density = LocalDensity.current

    // Recherche de destination : null = simple trajet, "home" / "work" = enregistre aussi l'adresse.
    var searchOpen by remember { mutableStateOf(false) }
    var searchSlot by remember { mutableStateOf<String?>(null) }
    fun openSearch(slot: String?) {
        searchSlot = slot
        searchOpen = true
    }
    var settingsOpen by remember { mutableStateOf(false) }
    var vehicleOpen by remember { mutableStateOf(false) }
    var recenter by remember { mutableIntStateOf(0) }
    var following by remember { mutableStateOf(true) }
    var nearby by remember { mutableStateOf<NearbyPlace?>(null) }

    // Jour = clair, nuit = sombre : bascule au coucher et au lever du soleil.
    SideEffect { Dash.dark = state.dark }

    // Écran de démarrage : au lancement et à chaque remise du contact.
    var showBoot by remember { mutableStateOf(true) }
    LaunchedEffect(state.bootCount) {
        showBoot = true
        delay(2_800)
        showBoot = false
    }

    // Zone de la carte réellement visible entre les panneaux : la voiture y est placée, en bas.
    val cameraPadding = with(density) {
        doubleArrayOf(
            (20 + 88 + 16).dp.toPx().toDouble(),
            (20 + 100 + 16 + 170).dp.toPx().toDouble(),
            (20 + 380 + 16).dp.toPx().toDouble(),
            20.dp.toPx().toDouble(),
        )
    }

    Box(Modifier.fillMaxSize().background(Dash.MapGround)) {
        // Carte en fond, sur tout l'écran
        LiveMap(
            hasLocationPermission = state.hasLocationPermission,
            fix = state.fix,
            moving = state.moving,
            recenterKey = recenter,
            night = state.dark,
            route = if (nav.active) nav.route else emptyList(),
            cameraPadding = cameraPadding,
            buildings3d = state.buildings3d,
            placeLabels = state.placeLabels,
            onNearbyPlace = { nearby = it },
            onFollowChange = { following = it },
            modifier = Modifier.fillMaxSize()
        )
        // Fondus en haut et en bas pour que les panneaux se détachent de la carte
        Box(
            Modifier.fillMaxWidth().height(170.dp).align(Alignment.TopCenter)
                .background(Brush.verticalGradient(listOf(Dash.Ground.copy(alpha = 0.85f), Color.Transparent)))
        )
        Box(
            Modifier.fillMaxWidth().height(150.dp).align(Alignment.BottomCenter)
                .background(Brush.verticalGradient(listOf(Color.Transparent, Dash.Ground.copy(alpha = 0.8f))))
        )

        Row(
            Modifier.fillMaxSize().padding(20.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Sidebar(
                onHome = {
                    recenter++
                    searchOpen = false
                    settingsOpen = false
                    vehicleOpen = false
                },
                onNavigation = { openSearch(null) },
                onMusic = { if (!viewModel.launchApp(SPOTIFY)) viewModel.openStore(SPOTIFY) },
                onCarPlay = {
                    if (!viewModel.launchApp(AUTOKIT)) {
                        Toast.makeText(context, "Autokit n’est pas installé : il s’installe avec le boîtier CarPlay Carlinkit.", Toast.LENGTH_LONG).show()
                    }
                },
                onVehicle = { vehicleOpen = true },
                onSettings = { settingsOpen = true },
                updateAvailable = update.available,
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                TopRow(state)
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    MapOverlay(
                        state = state,
                        nav = nav,
                        nearby = nearby,
                        following = following,
                        onRecenter = { recenter++ },
                        onStopNav = viewModel::stopNavigation,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                    Column(Modifier.width(380.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        MusicCard(
                            state = state,
                            onPlayPause = viewModel::playPause,
                            onNext = viewModel::next,
                            onPrevious = viewModel::previous,
                            onVolumeDown = viewModel::volumeDown,
                            onVolumeUp = viewModel::volumeUp,
                            modifier = Modifier.weight(1f),
                        )
                        VehicleCard(state, onClick = { vehicleOpen = true })
                    }
                }
            }
        }

        AnimatedVisibility(visible = showBoot, enter = fadeIn(), exit = fadeOut()) {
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
    if (vehicleOpen) {
        VehicleDialog(state = state, onDismiss = { vehicleOpen = false })
    }
}

// ---------- Barre latérale ----------

@Composable
private fun Sidebar(
    onHome: () -> Unit,
    onNavigation: () -> Unit,
    onMusic: () -> Unit,
    onCarPlay: () -> Unit,
    onVehicle: () -> Unit,
    onSettings: () -> Unit,
    updateAvailable: Boolean,
) {
    Column(
        Modifier
            .width(88.dp)
            .fillMaxHeight()
            .glass(28.dp)
            .padding(vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        SideButton(Icons.Rounded.Home, "Accueil, recentrer la carte", selected = true, onClick = onHome)
        SideButton(Icons.Rounded.Navigation, "Où va-t-on ?", onClick = onNavigation)
        SideButton(Icons.Rounded.MusicNote, "Spotify", onClick = onMusic)
        SideButton(Icons.Rounded.GridView, "CarPlay", onClick = onCarPlay)
        SideButton(Icons.Rounded.DirectionsCar, "Véhicule", onClick = onVehicle)
        Spacer(Modifier.weight(1f))
        Box {
            SideButton(Icons.Rounded.Settings, "Réglages", onClick = onSettings)
            if (updateAvailable) {
                Box(
                    Modifier.align(Alignment.TopEnd).size(14.dp).clip(CircleShape)
                        .background(Color(0xFFFF453A)).border(2.dp, Dash.GlassBorder, CircleShape)
                )
            }
        }
    }
}

@Composable
private fun SideButton(icon: ImageVector, label: String, selected: Boolean = false, onClick: () -> Unit) {
    IconButton(
        onClick = onClick,
        modifier = Modifier
            .size(60.dp)
            .clip(RoundedCornerShape(30.dp))
            .background(
                if (selected) Brush.linearGradient(listOf(Color(0xFF6FB6FF), Dash.Accent))
                else Brush.linearGradient(listOf(Dash.ButtonTop, Dash.ButtonBottom))
            )
    ) {
        Icon(icon, label, tint = if (selected) Color.White else Dash.Text, modifier = Modifier.size(26.dp))
    }
}

// ---------- Ligne du haut : notification iPhone, trajet, heure ----------

@Composable
private fun TopRow(state: DashboardState) {
    Row(Modifier.fillMaxWidth().height(100.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
        NotificationCard(state, Modifier.weight(0.46f).fillMaxHeight())
        TripCard(state, Modifier.weight(0.34f).fillMaxHeight())
        Column(
            Modifier.weight(0.2f).fillMaxHeight().padding(end = 6.dp),
            horizontalAlignment = Alignment.End,
            verticalArrangement = Arrangement.Center
        ) {
            Text(state.now.format(clock), fontSize = 54.sp, fontWeight = FontWeight.Light, color = Dash.Text, lineHeight = 54.sp)
            Text(state.now.format(shortDate), fontSize = 14.sp, color = Dash.TextQuiet)
        }
    }
}

@Composable
private fun NotificationCard(state: DashboardState, modifier: Modifier) {
    val n = state.notification
    // Une notification reste « mise en avant » 10 s, puis la carte se calme.
    var fresh by remember(n?.receivedAt) { mutableStateOf(n != null) }
    LaunchedEffect(n?.receivedAt) { if (n != null) { delay(10_000); fresh = false } }

    Box(
        modifier
            .clip(RoundedCornerShape(24.dp))
            .background(if (fresh) Dash.Raised else Dash.Glass)
            .border(1.dp, if (fresh) Dash.Accent.copy(alpha = 0.35f) else Dash.GlassBorder, RoundedCornerShape(24.dp))
            .padding(horizontal = 18.dp, vertical = 14.dp)
    ) {
        AnimatedContent(
            targetState = n,
            transitionSpec = { (slideInVertically { -it / 2 } + fadeIn()) togetherWith fadeOut() },
            label = "notif"
        ) { notif ->
            Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(
                    Modifier.size(52.dp).clip(RoundedCornerShape(14.dp))
                        .background(if (notif != null) Dash.MessagesGreen else Color(0xFF2A3546)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        if (notif != null) Icons.Rounded.ChatBubble else Icons.Rounded.PhoneIphone,
                        null, tint = Color.White, modifier = Modifier.size(26.dp)
                    )
                }
                Column(Modifier.weight(1f)) {
                    if (notif != null) {
                        Row {
                            Text("${notif.app.uppercase()} · IPHONE", fontSize = 12.sp, color = Dash.TextQuiet, letterSpacing = 0.4.sp)
                            Spacer(Modifier.weight(1f))
                            Text(ago(notif.receivedAt), fontSize = 12.sp, color = Dash.TextQuiet)
                        }
                        Text(notif.title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(notif.message, fontSize = 15.sp, color = Dash.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    } else {
                        Text(
                            if (state.iphoneConnected) "iPhone · notifications actives" else "iPhone · ${state.iphoneStatus}",
                            fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text,
                            maxLines = 1, overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            if (state.iphoneConnected) "Aucune nouvelle notification"
                            else "Sur l’iPhone : Réglages › Bluetooth › « ${state.tabletName ?: "la tablette"} »",
                            fontSize = 14.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TripCard(state: DashboardState, modifier: Modifier) {
    Row(
        modifier.glass(24.dp).padding(horizontal = 22.dp, vertical = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(28.dp)
    ) {
        Metric("Trajet", "%.1f".format(state.tripKm), "km")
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
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, fontSize = 13.sp, color = Dash.TextQuiet)
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(value, fontSize = 22.sp, fontWeight = FontWeight.Medium, color = Dash.Text)
            Text(unit, fontSize = 12.sp, color = Dash.TextQuiet, modifier = Modifier.padding(bottom = 3.dp))
        }
    }
}

// ---------- Panneaux posés sur la carte ----------

@Composable
private fun MapOverlay(
    state: DashboardState,
    nav: NavState,
    nearby: NearbyPlace?,
    following: Boolean,
    onRecenter: () -> Unit,
    onStopNav: () -> Unit,
    modifier: Modifier,
) {
    Box(modifier) {
        Column(
            Modifier.align(Alignment.TopStart),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Guidage : prochaine manœuvre, distance, heure d'arrivée
            AnimatedVisibility(
                visible = nav.active || nav.computing || nav.error != null || nav.arrived,
                enter = fadeIn() + slideInVertically { -it },
                exit = fadeOut(),
            ) {
                NavBanner(nav, state, onStopNav)
            }
            // Lieu remarquable à côté de la voiture : parc, monument, musée…
            AnimatedVisibility(
                visible = nearby != null,
                enter = fadeIn() + slideInVertically { -it },
                exit = fadeOut(),
            ) {
                if (nearby != null) NearbyChip(nearby)
            }
        }

        // Vitesse
        Row(
            Modifier
                .align(Alignment.BottomStart)
                .shadow(18.dp, RoundedCornerShape(26.dp))
                .clip(RoundedCornerShape(26.dp))
                .background(Brush.linearGradient(listOf(Dash.GlassA, Dash.GlassB, Dash.GlassC)))
                .border(1.dp, Dash.GlassBorder, RoundedCornerShape(26.dp))
                .padding(start = 22.dp, end = 22.dp, top = 10.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text("${state.speedKmh}", fontSize = 80.sp, fontWeight = FontWeight.ExtraLight, color = Dash.Text, lineHeight = 80.sp)
                Text(
                    when (state.speedSource) {
                        SpeedSource.OBD -> "km/h · voiture"
                        SpeedSource.GPS -> "km/h · GPS"
                        SpeedSource.NONE -> "km/h · recherche…"
                    },
                    fontSize = 14.sp, color = Dash.TextQuiet, modifier = Modifier.padding(start = 4.dp)
                )
            }
        }

        // Recentrer sur la voiture (bleu plein quand la carte ne suit plus la voiture)
        IconButton(
            onClick = onRecenter,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .size(56.dp)
                .shadow(12.dp, CircleShape)
                .clip(CircleShape)
                .background(if (following) Dash.MapOverlay else Dash.Accent)
        ) { Icon(Icons.Rounded.Navigation, "Recentrer sur la voiture", tint = if (following) Dash.Accent else Color.White) }

        if (!state.hasLocationPermission) {
            Text(
                "Autorise la localisation pour afficher ta position",
                color = Dash.Text, fontSize = 15.sp,
                modifier = Modifier.align(Alignment.Center)
                    .clip(RoundedCornerShape(16.dp)).background(Dash.MapOverlay).padding(14.dp)
            )
        }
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
            .shadow(14.dp, RoundedCornerShape(22.dp))
            .clip(RoundedCornerShape(22.dp))
            .background(Dash.MapOverlay)
            .border(1.dp, Dash.GlassBorder, RoundedCornerShape(22.dp))
            .padding(start = 10.dp, end = 18.dp, top = 10.dp, bottom = 10.dp)
            .widthIn(max = 420.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            Modifier.size(40.dp).clip(CircleShape).background(Dash.Accent.copy(alpha = 0.16f)),
            contentAlignment = Alignment.Center
        ) { Icon(icon, null, tint = Dash.Accent, modifier = Modifier.size(22.dp)) }
        Column {
            Text("À PROXIMITÉ · ${place.kind.uppercase()}", fontSize = 11.sp, color = Dash.TextQuiet, letterSpacing = 0.5.sp)
            Text(place.name, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

// ---------- Guidage ----------

@Composable
private fun NavBanner(nav: NavState, state: DashboardState, onStop: () -> Unit) {
    Column(
        Modifier
            .width(430.dp)
            .shadow(18.dp, RoundedCornerShape(24.dp))
            .clip(RoundedCornerShape(24.dp))
            .background(Dash.MapOverlay)
            .border(1.dp, Dash.GlassBorder, RoundedCornerShape(24.dp))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        when {
            nav.computing -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CircularProgressIndicator(Modifier.size(24.dp), color = Dash.Accent, strokeWidth = 3.dp)
                Text("Calcul de l’itinéraire…", fontSize = 16.sp, color = Dash.Text)
            }
            nav.error != null -> Row(verticalAlignment = Alignment.CenterVertically) {
                Text(nav.error, fontSize = 15.sp, color = Dash.Text, modifier = Modifier.weight(1f))
                IconButton(onClick = onStop) { Icon(Icons.Rounded.Close, "Fermer", tint = Dash.TextQuiet) }
            }
            nav.arrived -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Icons.Rounded.Flag, null, tint = Dash.Accent, modifier = Modifier.size(28.dp))
                Text("Arrivé · ${nav.destination?.name ?: ""}", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, modifier = Modifier.weight(1f))
                IconButton(onClick = onStop) { Icon(Icons.Rounded.Close, "Fermer", tint = Dash.TextQuiet) }
            }
            else -> {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Box(
                        Modifier.size(64.dp).clip(RoundedCornerShape(18.dp))
                            .background(Brush.linearGradient(listOf(Color(0xFF6FB6FF), Color(0xFF2F6BFF)))),
                        contentAlignment = Alignment.Center
                    ) { ManeuverArrow(nav.maneuverType, Color.White, Modifier.size(40.dp)) }
                    Column(Modifier.weight(1f)) {
                        Text(formatDistance(nav.distanceToManeuverM), fontSize = 30.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, lineHeight = 32.sp)
                        Text(nav.instruction, fontSize = 15.sp, color = Dash.TextSoft, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    val then = nav.thenType
                    if (then != null) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("Puis", fontSize = 11.sp, color = Dash.TextQuiet)
                            ManeuverArrow(then, Dash.Text, Modifier.size(26.dp))
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val arrival = state.now.plusSeconds(nav.remainingS.toLong())
                    Text("Arrivée ${arrival.format(clock)}", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
                    Spacer(Modifier.width(12.dp))
                    Text(
                        "${(nav.remainingS / 60).toInt().coerceAtLeast(1)} min · ${formatDistance(nav.remainingM)}",
                        fontSize = 14.sp, color = Dash.TextQuiet, modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = onStop, modifier = Modifier.size(40.dp)) {
                        Icon(Icons.Rounded.Close, "Arrêter le guidage", tint = Dash.TextQuiet)
                    }
                }
            }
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

// ---------- Paroles ----------

@Composable
private fun LyricsView(lines: List<fr.kuuro.opeldash.LyricLine>, index: Int, modifier: Modifier = Modifier) {
    Box(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .background(Dash.Track)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        contentAlignment = Alignment.CenterStart
    ) {
        AnimatedContent(
            targetState = index,
            transitionSpec = { (slideInVertically { it / 2 } + fadeIn()) togetherWith fadeOut() },
            label = "lyrics"
        ) { i ->
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                val current = lines.getOrNull(i)?.text?.ifBlank { "♪" } ?: "♪"
                lines.getOrNull(i - 1)?.text?.let {
                    Text(it, fontSize = 14.sp, color = Dash.TextQuiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(current, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 24.sp)
                for (k in 1..3) {
                    lines.getOrNull(i + k)?.text?.let {
                        Text(
                            it, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            color = Dash.TextQuiet.copy(alpha = 1f - 0.22f * (k - 1)),
                        )
                    }
                }
            }
        }
    }
}

// ---------- Musique ----------

@Composable
private fun MusicCard(
    state: DashboardState,
    onPlayPause: () -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    onVolumeDown: () -> Unit,
    onVolumeUp: () -> Unit,
    modifier: Modifier,
) {
    val context = LocalContext.current
    val media = state.media
    Column(
        modifier
            .fillMaxWidth()
            .glass(28.dp)
            .padding(horizontal = 18.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(
                Modifier.size(64.dp).shadow(14.dp, RoundedCornerShape(16.dp)).clip(RoundedCornerShape(16.dp))
                    .background(Brush.linearGradient(listOf(Color(0xFF22C3B0), Color(0xFF4DA3FF), Color(0xFF8B6CF6)))),
                contentAlignment = Alignment.Center
            ) {
                val art = media.art
                if (art != null) {
                    Image(art.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                } else {
                    Icon(Icons.Rounded.MusicNote, null, tint = Color.White, modifier = Modifier.size(28.dp))
                }
            }
            Column(Modifier.weight(1f)) {
                Text("EN LECTURE", fontSize = 11.sp, color = Dash.TextQuiet, letterSpacing = 0.4.sp)
                Text(media.title ?: "Aucune lecture", fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(media.artist ?: "Lance Spotify ou CarPlay", fontSize = 14.sp, color = Dash.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (media.sourceApp == null && media.title == null) {
            TextButton(onClick = {
                context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }) { Text("Autoriser l’affichage de la musique", color = Dash.Accent) }
        }
        val lyrics = state.lyrics?.takeIf { state.lyricsEnabled }
        if (lyrics != null) {
            LyricsView(lyrics, state.lyricIndex, Modifier.fillMaxWidth().weight(1f))
        } else {
            Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                if (media.title != null && state.lyricsEnabled) Text("Paroles indisponibles pour ce titre", fontSize = 13.sp, color = Dash.TextQuiet)
            }
        }
        // Volume et lecture sur une seule ligne
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            GlassIconButton(Icons.Rounded.VolumeDown, "Baisser le volume", onVolumeDown)
            GlassIconButton(Icons.Rounded.SkipPrevious, "Morceau précédent", onPrevious)
            FilledIconButton(
                onClick = onPlayPause,
                modifier = Modifier.size(60.dp).shadow(14.dp, CircleShape),
                shape = CircleShape,
                colors = IconButtonDefaults.filledIconButtonColors(containerColor = Dash.Accent, contentColor = Color.White)
            ) {
                Icon(if (media.isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (media.isPlaying) "Pause" else "Lecture")
            }
            GlassIconButton(Icons.Rounded.SkipNext, "Morceau suivant", onNext)
            GlassIconButton(Icons.Rounded.VolumeUp, "Monter le volume", onVolumeUp)
        }
        Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(Dash.Track)) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(state.volumePercent / 100f).clip(RoundedCornerShape(2.dp)).background(Dash.Accent))
        }
    }
}

@Composable
private fun GlassIconButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    IconButton(
        onClick = onClick,
        modifier = Modifier
            .size(52.dp)
            .shadow(8.dp, CircleShape)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(Dash.ButtonTop, Dash.ButtonBottom)))
    ) { Icon(icon, label, tint = Dash.Text) }
}

// ---------- Véhicule (OBD2), version compacte ----------

@Composable
private fun VehicleCard(state: DashboardState, onClick: () -> Unit) {
    val obd = state.obd
    Column(
        Modifier
            .fillMaxWidth()
            .glass(24.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Véhicule", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Dash.Text)
            Spacer(Modifier.weight(1f))
            Icon(
                if (state.obdConnected) Icons.Rounded.Check else Icons.Rounded.BluetoothSearching,
                null, tint = if (state.obdConnected) Dash.Good else Dash.TextQuiet, modifier = Modifier.size(14.dp)
            )
            Spacer(Modifier.width(4.dp))
            Text(
                if (state.obdConnected) "OBD2 connecté" else "OBD2 non connecté",
                fontSize = 12.sp, color = if (state.obdConnected) Dash.Good else Dash.TextQuiet
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f)) { Metric("Régime", obd.rpm?.toString() ?: "--", "tr/min") }
            Box(Modifier.weight(1f)) { Metric("Moteur", obd.coolantC?.toString() ?: "--", "°C") }
            Box(Modifier.weight(1f)) { Metric("Batterie", obd.batteryV?.let { "%.1f".format(it) } ?: "--", "V") }
        }
    }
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
            onClick = { viewModel.openSystem(Settings.ACTION_BLUETOOTH_SETTINGS) }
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

// ---------- Utilitaires ----------

/** Verre dépoli : blanc translucide le jour, verre bleuté la nuit, liseré clair, ombre douce. */
private fun Modifier.glass(radius: Dp) = this
    .shadow(18.dp, RoundedCornerShape(radius), ambientColor = Dash.GlassShadow, spotColor = Dash.GlassShadow)
    .clip(RoundedCornerShape(radius))
    .background(Brush.linearGradient(listOf(Dash.GlassA, Dash.GlassB, Dash.GlassC)))
    .border(1.dp, Dash.GlassBorder, RoundedCornerShape(radius))

private fun ago(at: Long): String {
    val s = (System.currentTimeMillis() - at) / 1000
    return when {
        s < 60 -> "maintenant"
        s < 3600 -> "il y a ${s / 60} min"
        else -> "il y a ${s / 3600} h"
    }
}
