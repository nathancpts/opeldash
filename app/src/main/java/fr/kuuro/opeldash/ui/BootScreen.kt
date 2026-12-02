package fr.kuuro.opeldash.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import fr.kuuro.opeldash.DashboardState
import fr.kuuro.opeldash.R
import kotlinx.coroutines.delay
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

private val bootDate = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH)
private val Ink = Color(0xFF0E1626)
private val InkSoft = Color(0xFF4A5668)
private val Blue = Color(0xFF2F6BFF)
private val Cyan = Color(0xFF5AC8FA)
private val Violet = Color(0xFF7C5CFF)

/** Durée de l'animation de démarrage (l'accueil apparaît juste après). */
const val BOOT_DURATION_MS = 3_800L

/** Taille du logo à l'écran. Les positions ci-dessous sont des fractions de l'image (1254 px de côté). */
private val LOGO = 340.dp
private const val RING_CX = 0.484f
private const val RING_CY = 0.516f
private const val RING_R = 0.312f
private const val LIGHT_LX = 0.303f
private const val LIGHT_RX = 0.698f
private const val LIGHT_Y = 0.648f
private const val ARROW_X = 0.515f
private const val ARROW_Y = 0.360f
private const val CAR_BOTTOM = 0.84f

private class Particle(val x: Float, val y: Float, val speed: Float, val radius: Float, val alpha: Float)

/**
 * Démarrage sur fond blanc, façon showroom :
 * une ligne de lumière s'allume au sol, l'anneau du logo se trace en bleu, la voiture apparaît,
 * la flèche émet une onde GPS, les phares s'allument deux fois (comme au déverrouillage),
 * un reflet traverse la carrosserie, puis « Bonjour », la date et l'état des connexions.
 */
@Composable
fun BootScreen(state: DashboardState, modifier: Modifier = Modifier) {
    val clock = remember { Animatable(0f) }
    val logoIn = remember { Animatable(0f) }
    LaunchedEffect(Unit) { clock.animateTo(1f, tween(BOOT_DURATION_MS.toInt(), easing = LinearEasing)) }
    LaunchedEffect(Unit) {
        delay(520)
        logoIn.animateTo(1f, spring(dampingRatio = 0.62f, stiffness = 70f))
    }
    val t = clock.value
    fun phase(from: Float, to: Float) = ((t - from) / (to - from)).coerceIn(0f, 1f)
    fun ease(x: Float) = FastOutSlowInEasing.transform(x)
    fun bump(from: Float, to: Float): Float {
        val p = phase(from, to)
        return if (p <= 0f || p >= 1f) 0f else sin(p * PI).toFloat()
    }

    val loop = rememberInfiniteTransition(label = "boot")
    val drift by loop.animateFloat(
        initialValue = 0f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(14_000, easing = LinearEasing)), label = "drift",
    )
    val float by loop.animateFloat(
        initialValue = 0f, targetValue = -6f,
        animationSpec = infiniteRepeatable(tween(2_600, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "float",
    )
    val particles = remember {
        val r = Random(7)
        List(60) { Particle(r.nextFloat(), r.nextFloat(), 0.3f + r.nextFloat(), 0.8f + r.nextFloat() * 1.6f, 0.15f + r.nextFloat() * 0.35f) }
    }
    // La nuit, fond un peu plus doux pour ne pas éblouir.
    val night = state.dark
    val bgCenter = if (night) Color(0xFFE9EDF2) else Color(0xFFFFFFFF)
    val bgEdge = if (night) Color(0xFF9CA6B4) else Color(0xFFDDE3EB)

    // Lumière des phares : deux flashs, puis allumés en veilleuse
    val lights = maxOf(bump(0.50f, 0.57f), bump(0.60f, 0.68f), 0.35f * phase(0.68f, 0.78f))
    val ringTrace = ease(phase(0.10f, 0.42f))
    val ringFade = 1f - phase(0.55f, 0.75f)
    val ping = phase(0.42f, 0.72f)
    val shimmer = phase(0.56f, 0.8f)

    Box(
        modifier
            .fillMaxSize()
            .background(Brush.radialGradient(listOf(bgCenter, bgCenter, bgEdge), radius = 1500f)),
        contentAlignment = Alignment.Center
    ) {
        // Fond : fines particules, ligne de lumière au sol
        Canvas(Modifier.fillMaxSize()) {
            val appear = phase(0f, 0.3f)
            particles.forEach { p ->
                val y = ((p.y - drift * p.speed) % 1f + 1f) % 1f
                drawCircle(
                    InkSoft.copy(alpha = p.alpha * appear * (0.2f + 0.8f * y)),
                    radius = p.radius.dp.toPx(),
                    center = Offset(p.x * size.width, y * size.height)
                )
            }
            val lineWidth = size.width * 0.8f * ease(phase(0f, 0.3f))
            val floor = size.height / 2f - 38.dp.toPx() + LOGO.toPx() * (CAR_BOTTOM - 0.5f)
            drawRect(
                Brush.horizontalGradient(
                    listOf(Color.Transparent, Cyan, Blue, Cyan, Color.Transparent),
                    startX = size.width / 2f - lineWidth / 2f, endX = size.width / 2f + lineWidth / 2f
                ),
                topLeft = Offset(size.width / 2f - lineWidth / 2f, floor),
                size = Size(lineWidth, 1.5.dp.toPx()),
                alpha = 0.9f - 0.5f * phase(0.6f, 0.9f)
            )
            drawRect(
                Brush.verticalGradient(
                    listOf(Color.Transparent, Blue.copy(alpha = 0.10f), Color.Transparent),
                    startY = floor - 50.dp.toPx(), endY = floor + 50.dp.toPx()
                ),
                topLeft = Offset(size.width / 2f - lineWidth / 2f, floor - 50.dp.toPx()),
                size = Size(lineWidth, 100.dp.toPx())
            )
        }

        Column(
            Modifier.offset(y = (-38).dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Logo + son reflet au sol
            Box(Modifier.width(LOGO).height(LOGO + 52.dp)) {
                Box(
                    Modifier
                        .size(LOGO)
                        .graphicsLayer {
                            val v = logoIn.value
                            alpha = v.coerceIn(0f, 1f)
                            translationY = float + (1f - v) * 70f
                            scaleX = 0.86f + 0.14f * v
                            scaleY = 0.86f + 0.14f * v
                        }
                ) {
                    Image(
                        painter = painterResource(R.drawable.boot_logo),
                        contentDescription = "Logo Opel Dash",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxSize()
                            .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
                            .drawWithContent {
                                drawContent()
                                // Reflet qui traverse la carrosserie (seulement sur le dessin, pas sur le fond)
                                if (shimmer in 0.001f..0.999f) {
                                    val x = -size.width * 0.6f + 1.9f * size.width * shimmer
                                    drawRect(
                                        Brush.linearGradient(
                                            listOf(Color.Transparent, Color.White.copy(alpha = 0.55f), Color.Transparent),
                                            start = Offset(x, 0f),
                                            end = Offset(x + size.width * 0.35f, size.height)
                                        ),
                                        blendMode = BlendMode.SrcAtop
                                    )
                                }
                            }
                    )
                    // Phares, onde de la flèche
                    Canvas(Modifier.fillMaxSize()) {
                        headlight(Offset(size.width * LIGHT_LX, size.height * LIGHT_Y), lights)
                        headlight(Offset(size.width * LIGHT_RX, size.height * LIGHT_Y), lights)
                        if (ping in 0.001f..0.999f) {
                            val c = Offset(size.width * ARROW_X, size.height * ARROW_Y)
                            for (k in 0 until 2) {
                                val p = (ping * 1.6f - k * 0.45f).coerceIn(0f, 1f)
                                if (p > 0f && p < 1f) {
                                    drawCircle(
                                        Blue.copy(alpha = 0.55f * (1f - p)),
                                        radius = 18.dp.toPx() + p * 70.dp.toPx(),
                                        center = c,
                                        style = Stroke(2.dp.toPx())
                                    )
                                }
                            }
                        }
                    }
                }
                // Anneau tracé en bleu par-dessus l'anneau du logo, qui s'efface ensuite
                Canvas(Modifier.size(LOGO)) {
                    if (ringTrace > 0f && ringFade > 0f) {
                        val r = size.width * RING_R
                        val c = Offset(size.width * RING_CX, size.height * RING_CY)
                        val topLeft = Offset(c.x - r, c.y - r)
                        val start = 168f
                        val sweep = 204f * ringTrace
                        drawArc(
                            Brush.sweepGradient(listOf(Violet, Blue, Cyan, Blue, Violet), center = c),
                            start, sweep, false, topLeft, Size(r * 2, r * 2),
                            style = Stroke(5.dp.toPx(), cap = StrokeCap.Round),
                            alpha = ringFade
                        )
                        // Tête lumineuse
                        val a = Math.toRadians((start + sweep).toDouble())
                        val head = Offset(c.x + (cos(a) * r).toFloat(), c.y + (sin(a) * r).toFloat())
                        drawCircle(Cyan.copy(alpha = 0.35f * ringFade), radius = 12.dp.toPx(), center = head)
                        drawCircle(Color.White.copy(alpha = ringFade), radius = 3.5.dp.toPx(), center = head)
                    }
                }
                // Reflet au sol (image retournée, qui s'efface en s'éloignant de la voiture)
                Box(
                    Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = LOGO * CAR_BOTTOM - 54.dp)
                        .width(LOGO)
                        .height(160.dp)
                        .clipToBounds()
                ) {
                    Image(
                        painter = painterResource(R.drawable.boot_logo),
                        contentDescription = null,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxWidth()
                            .wrapContentHeight(Alignment.Top, unbounded = true)
                            .height(LOGO)
                            .graphicsLayer {
                                scaleY = -1f
                                alpha = 0.16f * logoIn.value.coerceIn(0f, 1f)
                                compositingStrategy = CompositingStrategy.Offscreen
                            }
                            .drawWithContent {
                                drawContent()
                                drawRect(
                                    Brush.verticalGradient(
                                        listOf(Color.Transparent, Color.Black),
                                        startY = size.height * (CAR_BOTTOM - 0.3f),
                                        endY = size.height * CAR_BOTTOM
                                    ),
                                    blendMode = BlendMode.DstIn
                                )
                            }
                    )
                }
            }

            Spacer(Modifier.height(10.dp))
            val hello = ease(phase(0.52f, 0.7f))
            Text(
                if (state.driverName.isBlank()) "Bonjour" else "Bonjour ${state.driverName}",
                fontSize = 46.sp, fontWeight = FontWeight.Light, color = Ink,
                modifier = Modifier.graphicsLayer {
                    alpha = hello
                    translationY = (1f - hello) * 36f
                }
            )
            Spacer(Modifier.height(6.dp))
            val date = ease(phase(0.6f, 0.76f))
            Text(
                state.now.format(bootDate).replaceFirstChar { it.uppercase() },
                fontSize = 18.sp, color = InkSoft, letterSpacing = 0.4.sp,
                modifier = Modifier.graphicsLayer {
                    alpha = date
                    translationY = (1f - date) * 28f
                }
            )
        }

        // Barre d'allumage et état des connexions
        Column(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 36.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                listOf("GPS" to state.hasGpsFix, "Boîtier OBD2" to state.obdConnected, "iPhone" to state.iphoneConnected)
                    .forEachIndexed { i, (label, ok) ->
                        val p = ease(phase(0.64f + 0.06f * i, 0.8f + 0.06f * i))
                        StatusChip(label, ok, Modifier.graphicsLayer {
                            alpha = p
                            translationY = (1f - p) * 30f
                            scaleX = 0.88f + 0.12f * p
                            scaleY = 0.88f + 0.12f * p
                        })
                    }
            }
            Box(Modifier.width(220.dp).height(3.dp).clip(RoundedCornerShape(2.dp)).background(Ink.copy(alpha = 0.08f))) {
                Box(
                    Modifier.fillMaxHeight().fillMaxWidth(ease(phase(0.02f, 0.97f))).clip(RoundedCornerShape(2.dp))
                        .background(Brush.horizontalGradient(listOf(Cyan, Blue, Violet)))
                )
            }
        }
    }
}

/** Phare qui s'allume : point blanc, halo bleuté, trait de lumière horizontal. */
private fun DrawScope.headlight(center: Offset, power: Float) {
    if (power <= 0.01f) return
    val w = size.width * 0.17f
    drawOval(
        Brush.radialGradient(listOf(Color.White.copy(alpha = power), Color.Transparent), center = center, radius = w * 0.55f),
        topLeft = Offset(center.x - w * 0.55f, center.y - w * 0.22f),
        size = Size(w * 1.1f, w * 0.44f)
    )
    drawCircle(
        Brush.radialGradient(listOf(Color(0xFFCFE6FF).copy(alpha = 0.7f * power), Color.Transparent), center = center, radius = w * 0.9f),
        radius = w * 0.9f, center = center
    )
    val streak = size.width * 0.55f * power
    drawRect(
        Brush.horizontalGradient(
            listOf(Color.Transparent, Cyan.copy(alpha = 0.9f * power), Color.White.copy(alpha = power), Cyan.copy(alpha = 0.9f * power), Color.Transparent),
            startX = center.x - streak / 2f, endX = center.x + streak / 2f
        ),
        topLeft = Offset(center.x - streak / 2f, center.y - 1.dp.toPx()),
        size = Size(streak, 2.dp.toPx())
    )
}

@Composable
private fun StatusChip(label: String, ok: Boolean, modifier: Modifier = Modifier) {
    Row(
        modifier
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.verticalGradient(listOf(Color(0xE6FFFFFF), Color(0xB3F2F5F9))))
            .border(1.dp, Color(0xFFDCE2EA), RoundedCornerShape(18.dp))
            .padding(horizontal = 16.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(
            if (ok) Icons.Rounded.Check else Icons.Rounded.MoreHoriz,
            null,
            tint = if (ok) Color(0xFF0F7A55) else InkSoft,
            modifier = Modifier.size(16.dp)
        )
        Text(label, fontSize = 13.sp, color = Ink)
    }
}
