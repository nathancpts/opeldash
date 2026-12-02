package fr.kuuro.opeldash.ui

import android.annotation.SuppressLint
import android.graphics.RectF
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import android.location.Location
import fr.kuuro.opeldash.GeoPoint
import fr.kuuro.opeldash.GpsFix
import kotlinx.coroutines.delay
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.location.LocationComponentActivationOptions
import org.maplibre.android.location.LocationComponentOptions
import org.maplibre.android.location.modes.CameraMode
import org.maplibre.android.location.modes.RenderMode
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.FillExtrusionLayer
import org.maplibre.android.style.layers.FillLayer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.android.style.sources.VectorSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point

/**
 * Cartes gratuites OpenFreeMap (données OpenStreetMap, schéma OpenMapTiles), sans clé ni compte :
 * « Positron » clair le jour, façon Tesla, « Dark » sombre la nuit.
 * Les deux contiennent les parcs, les lieux (monuments, musées…) et la hauteur des immeubles.
 */
private const val MAP_STYLE_DAY = "https://tiles.openfreemap.org/styles/positron"
private const val MAP_STYLE_NIGHT = "https://tiles.openfreemap.org/styles/dark"
private const val DRIVE_ZOOM = 16.5
private const val DRIVE_TILT = 60.0

private const val LAYER_BUILDINGS = "opeldash-buildings-3d"
private const val LAYER_POI_DOT = "opeldash-poi-dot"
private const val LAYER_POI_LABEL = "opeldash-poi-label"
private const val LAYER_PARK_LABEL = "opeldash-park-label"
private const val SOURCE_ROUTE = "opeldash-route"
private const val LAYER_ROUTE_GLOW = "opeldash-route-glow"
private const val LAYER_ROUTE_CASING = "opeldash-route-casing"
private const val LAYER_ROUTE = "opeldash-route-line"

/** Catégories de lieux affichées sur la carte, avec leur nom en français. */
private val PLACE_KINDS = linkedMapOf(
    "park" to "Parc",
    "garden" to "Jardin",
    "attraction" to "Site touristique",
    "museum" to "Musée",
    "monument" to "Monument",
    "memorial" to "Monument",
    "castle" to "Château",
    "place_of_worship" to "Lieu de culte",
    "town_hall" to "Mairie",
    "stadium" to "Stade",
    "theatre" to "Théâtre",
    "cinema" to "Cinéma",
    "zoo" to "Zoo",
    "viewpoint" to "Point de vue",
)

/** Lieu remarquable à côté de la voiture (parc, monument, musée…). */
data class NearbyPlace(val name: String, val kind: String, val classKey: String)

/**
 * Carte en direct : suit la voiture, inclinée, immeubles en 3D, noms des parcs et monuments.
 *
 * La caméra est pilotée ici à partir des positions déjà filtrées par l'appli (pas par le suivi
 * automatique de MapLibre) : zoom fixe, direction de la carte figée quand la voiture est arrêtée
 * ou roule très lentement, pour qu'elle ne tourne pas dans tous les sens à cause du bruit GPS.
 * Un geste sur la carte (glisser, pincer) met le suivi en pause ; « recentrer » le reprend.
 */
@SuppressLint("MissingPermission")
@Composable
fun LiveMap(
    hasLocationPermission: Boolean,
    fix: GpsFix?,
    moving: Boolean,
    recenterKey: Int,
    night: Boolean,
    route: List<GeoPoint>,
    cameraPadding: DoubleArray,
    buildings3d: Boolean,
    map3d: Boolean,
    placeLabels: Boolean,
    onNearbyPlace: (NearbyPlace?) -> Unit,
    onFollowChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val mapView = remember {
        MapLibre.getInstance(context)
        MapView(context).apply { onCreate(null) }
    }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    var follow by remember { mutableStateOf(true) }
    var cameraBearing by remember { mutableStateOf(0.0) }
    var firstFix by remember { mutableStateOf(true) }
    var lastFixAt by remember { mutableStateOf(0L) }
    val nearbyCallback by rememberUpdatedState(onNearbyPlace)
    val followCallback by rememberUpdatedState(onFollowChange)
    // 3D : carte inclinée ; 2D : vue de dessus
    val tilt = if (map3d) DRIVE_TILT else 0.0

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> mapView.onStart()
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_STOP -> mapView.onStop()
                Lifecycle.Event.ON_DESTROY -> mapView.onDestroy()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // Carte prête : réglages, et un geste de l'utilisateur met le suivi en pause.
    LaunchedEffect(Unit) {
        mapView.getMapAsync { m ->
            m.uiSettings.isLogoEnabled = false
            m.uiSettings.isCompassEnabled = false
            m.uiSettings.isAttributionEnabled = true
            m.uiSettings.isRotateGesturesEnabled = false
            m.addOnCameraMoveStartedListener { reason ->
                if (reason == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) {
                    follow = false
                    followCallback(false)
                }
            }
        }
    }

    // Charge le style du moment, et le recharge à chaque passage jour / nuit.
    LaunchedEffect(night) {
        mapView.getMapAsync { m ->
            m.setStyle(Style.Builder().fromUri(if (night) MAP_STYLE_NIGHT else MAP_STYLE_DAY)) { s ->
                addCityLayers(s, night)
                map = m
                style = s
            }
        }
    }

    // Pastille de la voiture : alimentée par nos positions, pas par un second GPS.
    // Flèche aux couleurs de l'appli, halo qui pulse doucement, cercle de précision presque invisible.
    LaunchedEffect(map, style, hasLocationPermission) {
        val m = map ?: return@LaunchedEffect
        val s = style ?: return@LaunchedEffect
        if (!hasLocationPermission) return@LaunchedEffect
        runCatching {
            val lc = m.locationComponent
            val options = puckOptions(context, night)
            if (!lc.isLocationComponentActivated) {
                lc.activateLocationComponent(
                    LocationComponentActivationOptions.builder(context, s)
                        .locationComponentOptions(options)
                        .useDefaultLocationEngine(false)
                        .build()
                )
            } else {
                lc.applyStyle(options)
            }
            lc.isLocationComponentEnabled = true
            lc.cameraMode = CameraMode.NONE
            lc.renderMode = RenderMode.GPS
        }
    }

    // À chaque position : déplace la pastille et, si le suivi est actif, la caméra.
    LaunchedEffect(map, fix) {
        val m = map ?: return@LaunchedEffect
        val f = fix ?: return@LaunchedEffect
        runCatching {
            val lc = m.locationComponent
            if (lc.isLocationComponentActivated) lc.forceLocationUpdate(f.toAndroidLocation(moving))
        }
        // La carte ne tourne que quand la voiture roule vraiment : sinon la direction GPS est du bruit.
        if (moving && f.speedKmh > 10f) cameraBearing = smoothAngle(cameraBearing, f.bearing.toDouble(), 0.55)
        val now = android.os.SystemClock.elapsedRealtime()
        val sinceLast = (now - lastFixAt).coerceIn(250L, 1_200L)
        lastFixAt = now
        if (!follow) return@LaunchedEffect
        // Zoom selon la vitesse : on voit plus loin sur voie rapide.
        val zoom = when {
            f.speedKmh > 100f -> DRIVE_ZOOM - 1.8
            f.speedKmh > 70f -> DRIVE_ZOOM - 1.2
            f.speedKmh > 45f -> DRIVE_ZOOM - 0.6
            else -> DRIVE_ZOOM
        }
        val position = CameraPosition.Builder()
            .target(LatLng(f.lat, f.lon))
            .zoom(zoom)
            .tilt(tilt)
            .bearing(cameraBearing)
            .padding(cameraPadding[0], cameraPadding[1], cameraPadding[2], cameraPadding[3])
            .build()
        if (firstFix) {
            m.moveCamera(CameraUpdateFactory.newCameraPosition(position))
            firstFix = false
        } else {
            // Glissement linéaire sur la durée entre deux positions : la carte avance en continu, sans à-coups.
            m.easeCamera(CameraUpdateFactory.newCameraPosition(position), (sinceLast + 80).toInt(), false)
        }
    }

    // Tracé de l'itinéraire : mis à jour à chaque nouveau calcul (et après chaque changement de style).
    LaunchedEffect(style, route) {
        val s = style ?: return@LaunchedEffect
        val source = s.getSourceAs<GeoJsonSource>(SOURCE_ROUTE) ?: return@LaunchedEffect
        if (route.size >= 2) {
            val line = LineString.fromLngLats(route.map { Point.fromLngLat(it.lon, it.lat) })
            source.setGeoJson(Feature.fromGeometry(line))
        } else {
            source.setGeoJson(FeatureCollection.fromFeatures(emptyList<Feature>()))
        }
    }

    // Réglages : immeubles 3D et noms des lieux affichés ou masqués.
    // Bascule 3D / 2D : la carte s'incline ou se met à plat tout de suite.
    LaunchedEffect(map3d) {
        val m = map ?: return@LaunchedEffect
        val current = m.cameraPosition
        m.animateCamera(
            CameraUpdateFactory.newCameraPosition(CameraPosition.Builder(current).tilt(tilt).build()),
            700
        )
    }

    LaunchedEffect(style, buildings3d, map3d, placeLabels) {
        val s = style ?: return@LaunchedEffect
        fun show(id: String, visible: Boolean) {
            s.getLayer(id)?.setProperties(PropertyFactory.visibility(if (visible) Property.VISIBLE else Property.NONE))
        }
        show(LAYER_BUILDINGS, buildings3d && map3d)
        show(LAYER_POI_DOT, placeLabels)
        show(LAYER_POI_LABEL, placeLabels)
        show(LAYER_PARK_LABEL, placeLabels)
    }

    // Bouton « recentrer » : reprend le suivi tout de suite.
    LaunchedEffect(recenterKey) {
        if (recenterKey == 0) return@LaunchedEffect
        follow = true
        followCallback(true)
        val m = map ?: return@LaunchedEffect
        val f = fix ?: return@LaunchedEffect
        m.animateCamera(
            CameraUpdateFactory.newCameraPosition(
                CameraPosition.Builder().target(LatLng(f.lat, f.lon)).zoom(DRIVE_ZOOM).tilt(tilt).bearing(cameraBearing)
                    .padding(cameraPadding[0], cameraPadding[1], cameraPadding[2], cameraPadding[3]).build()
            ),
            700
        )
    }

    // Toutes les 3 s : cherche un parc ou un monument affiché autour de la voiture.
    LaunchedEffect(map) {
        val m = map ?: return@LaunchedEffect
        while (true) {
            delay(3_000)
            nearbyCallback(findNearbyPlace(m))
        }
    }

    AndroidView(factory = { mapView }, modifier = modifier)
}

/** Apparence de la pastille de la voiture. */
private fun puckOptions(context: android.content.Context, night: Boolean): LocationComponentOptions {
    val accent = android.graphics.Color.parseColor(if (night) "#5AC8FA" else "#2F6BFF")
    return LocationComponentOptions.builder(context)
        .foregroundTintColor(accent)
        .foregroundStaleTintColor(accent)
        .bearingTintColor(accent)
        .backgroundTintColor(android.graphics.Color.WHITE)
        .backgroundStaleTintColor(android.graphics.Color.WHITE)
        .accuracyColor(accent)
        .accuracyAlpha(0.08f)
        .enableStaleState(false)
        .pulseEnabled(true)
        .pulseColor(accent)
        .pulseMaxRadius(42f)
        .pulseFadeEnabled(true)
        .build()
}

/** Position de l'appli → format attendu par la pastille de MapLibre. */
private fun GpsFix.toAndroidLocation(moving: Boolean): Location = Location("opeldash").apply {
    latitude = lat
    longitude = lon
    accuracy = accuracyM
    time = System.currentTimeMillis()
    if (moving) {
        bearing = this@toAndroidLocation.bearing
        speed = speedKmh / 3.6f
    }
}

/** Rapproche un angle d'un autre par le plus court chemin (évite les tours complets à 359° → 0°). */
private fun smoothAngle(from: Double, to: Double, factor: Double): Double {
    var diff = (to - from) % 360.0
    if (diff > 180) diff -= 360.0
    if (diff < -180) diff += 360.0
    return (from + diff * factor + 360.0) % 360.0
}

/** Lieu remarquable le plus proche visible à l'écran autour de la voiture (rayon ~180 px), ou null. */
private fun findNearbyPlace(map: MapLibreMap): NearbyPlace? {
    return try {
        val lc = map.locationComponent
        if (!lc.isLocationComponentActivated) return null
        val loc = lc.lastKnownLocation ?: return null
        val p = map.projection.toScreenLocation(LatLng(loc.latitude, loc.longitude))
        val r = 180f
        val features = map.queryRenderedFeatures(
            RectF(p.x - r, p.y - r, p.x + r, p.y + r),
            LAYER_POI_LABEL, LAYER_PARK_LABEL,
        )
        features.firstNotNullOfOrNull { f ->
            val name = (if (f.hasProperty("name:fr")) f.getStringProperty("name:fr") else null)
                ?: (if (f.hasProperty("name")) f.getStringProperty("name") else null)
                ?: return@firstNotNullOfOrNull null
            val cls = if (f.hasProperty("class")) f.getStringProperty("class") else "park"
            val sub = if (f.hasProperty("subclass")) f.getStringProperty("subclass") else null
            val key = listOfNotNull(sub, cls).firstOrNull { it in PLACE_KINDS } ?: cls
            NearbyPlace(name = name, kind = PLACE_KINDS[key] ?: "Lieu", classKey = key)
        }
    } catch (_: Exception) {
        null
    }
}

/**
 * Ajoute au style : immeubles en relief (blancs le jour, bleu nuit la nuit) et noms des parcs,
 * monuments, musées… La forme des monuments vient de leur emprise au sol, montée à leur hauteur réelle.
 */
private fun addCityLayers(style: Style, night: Boolean) {
    val sourceId = style.sources.firstOrNull { it is VectorSource }?.id ?: return
    val font = style.layers.filterIsInstance<SymbolLayer>()
        .firstNotNullOfOrNull { layer -> runCatching { layer.textFont.value }.getOrNull()?.takeIf { it.isNotEmpty() } }
        ?: arrayOf("Noto Sans Regular")
    val labelColor = if (night) "#E6ECF3" else "#1F2A3A"
    val haloColor = if (night) "#0B1220" else "#FFFFFF"
    val accent = if (night) "#5AC8FA" else "#2F6BFF"
    val parkColor = if (night) "#7DF0B2" else "#2E7D4F"

    // Les bâtiments plats du style sont remplacés par nos immeubles en relief.
    style.layers.filterIsInstance<FillLayer>()
        .filter { runCatching { it.sourceLayer }.getOrNull() == "building" }
        .forEach { it.setProperties(PropertyFactory.visibility(Property.NONE)) }

    // Immeubles en 3D à leur hauteur réelle (10 m par défaut), discrets pour laisser lire les rues
    runCatching {
        val buildings = FillExtrusionLayer(LAYER_BUILDINGS, sourceId)
            .withSourceLayer("building")
            .withProperties(
                PropertyFactory.fillExtrusionColor(if (night) "#1C2840" else "#E4E9F0"),
                PropertyFactory.fillExtrusionOpacity(if (night) 0.75f else 0.85f),
                PropertyFactory.fillExtrusionHeight(
                    Expression.coalesce(Expression.get("render_height"), Expression.literal(10))
                ),
                PropertyFactory.fillExtrusionBase(
                    Expression.coalesce(Expression.get("render_min_height"), Expression.literal(0))
                ),
                PropertyFactory.fillExtrusionVerticalGradient(true),
            )
        buildings.minZoom = 14.5f
        style.addLayer(buildings)
    }

    // Tracé de l'itinéraire, au-dessus des immeubles : halo, liseré, ligne de couleur
    runCatching {
        style.addSource(GeoJsonSource(SOURCE_ROUTE))
        style.addLayer(
            LineLayer(LAYER_ROUTE_GLOW, SOURCE_ROUTE).withProperties(
                PropertyFactory.lineColor(accent),
                PropertyFactory.lineWidth(22f),
                PropertyFactory.lineOpacity(0.25f),
                PropertyFactory.lineBlur(8f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            )
        )
        style.addLayer(
            LineLayer(LAYER_ROUTE_CASING, SOURCE_ROUTE).withProperties(
                PropertyFactory.lineColor(if (night) "#0B1220" else "#FFFFFF"),
                PropertyFactory.lineWidth(13f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            )
        )
        style.addLayer(
            LineLayer(LAYER_ROUTE, SOURCE_ROUTE).withProperties(
                PropertyFactory.lineColor(accent),
                PropertyFactory.lineWidth(8f),
                PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND),
            )
        )
    }

    // Filtre : seulement les catégories de PLACE_KINDS (classe ou sous-classe)
    val kinds = PLACE_KINDS.keys.map { Expression.stop(it, true) }.toTypedArray()
    val poiFilter = Expression.any(
        Expression.match(Expression.get("class"), Expression.literal(false), *kinds),
        Expression.match(
            Expression.coalesce(Expression.get("subclass"), Expression.literal("")),
            Expression.literal(false),
            *kinds
        ),
    )
    val nameExpr = Expression.coalesce(Expression.get("name:fr"), Expression.get("name"))

    // Point coloré sous chaque lieu
    runCatching {
        val dots = CircleLayer(LAYER_POI_DOT, sourceId)
            .withSourceLayer("poi")
            .withFilter(poiFilter)
            .withProperties(
                PropertyFactory.circleRadius(5f),
                PropertyFactory.circleColor(accent),
                PropertyFactory.circleStrokeColor(haloColor),
                PropertyFactory.circleStrokeWidth(2f),
            )
        dots.minZoom = 14f
        style.addLayer(dots)
    }

    // Nom des monuments, musées, lieux…
    runCatching {
        val labels = SymbolLayer(LAYER_POI_LABEL, sourceId)
            .withSourceLayer("poi")
            .withFilter(poiFilter)
            .withProperties(
                PropertyFactory.textField(nameExpr),
                PropertyFactory.textFont(font),
                PropertyFactory.textSize(13f),
                PropertyFactory.textColor(labelColor),
                PropertyFactory.textHaloColor(haloColor),
                PropertyFactory.textHaloWidth(1.6f),
                PropertyFactory.textAnchor(Property.TEXT_ANCHOR_TOP),
                PropertyFactory.textOffset(arrayOf(0f, 0.7f)),
                PropertyFactory.textMaxWidth(9f),
                PropertyFactory.textPitchAlignment(Property.TEXT_PITCH_ALIGNMENT_VIEWPORT),
            )
        labels.minZoom = 14f
        style.addLayer(labels)
    }

    // Nom des parcs et jardins, au centre de leur surface
    runCatching {
        val parks = SymbolLayer(LAYER_PARK_LABEL, sourceId)
            .withSourceLayer("park")
            .withFilter(Expression.has("name"))
            .withProperties(
                PropertyFactory.textField(nameExpr),
                PropertyFactory.textFont(font),
                PropertyFactory.textSize(14f),
                PropertyFactory.textColor(parkColor),
                PropertyFactory.textHaloColor(haloColor),
                PropertyFactory.textHaloWidth(1.6f),
                PropertyFactory.textMaxWidth(9f),
                PropertyFactory.textPitchAlignment(Property.TEXT_PITCH_ALIGNMENT_VIEWPORT),
            )
        parks.minZoom = 13f
        style.addLayer(parks)
    }
}
