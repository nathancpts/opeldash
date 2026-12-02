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
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import fr.kuuro.opeldash.DashboardState
import fr.kuuro.opeldash.R
import kotlinx.coroutines.delay
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.random.Random

private val bootDate = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH)
private val BootWhite = Color(0xFFFFFFFF)
private val BootSoft = Color(0xFFC8D3E0)
private val BootAccent = Color(0xFF3B82F6)
private val BootCyan = Color(0xFF22D3EE)
private val BootViolet = Color(0xFF8B5CF6)

/** Durée de l'animation de démarrage (l'accueil apparaît juste après). */
const val BOOT_DURATION_MS = 3_600L

private class Particle(val x: Float, val y: Float, val speed: Float, val radius: Float, val alpha: Float)

/**
 * Démarrage façon contact mis : une ligne de lumière s'allume sur l'horizon, des particules montent,
 * le logo arrive en se retournant, un reflet le traverse, l'anneau d'allumage se remplit autour,
 * puis « Bonjour », la date et l'état des connexions apparaissent l'un après l'autre.
 */
@Composable
fun BootScreen(state: DashboardState, modifier: Modifier = Modifier) {
    val clock = remember { Animatable(0f) }
    val logoIn = remember { Animatable(0f) }
    LaunchedEffect(Unit) { clock.animateTo(1f, tween(BOOT_DURATION_MS.toInt(), easing = LinearEasing)) }
    LaunchedEffect(Unit) {
        delay(380)
        logoIn.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = 90f))
    }
    val t = clock.value
    fun phase(from: Float, to: Float) = ((t - from) / (to - from)).coerceIn(0f, 1f)
    fun ease(x: Float) = FastOutSlowInEasing.transform(x)

    val loop = rememberInfiniteTransition(label = "boot")
    val spin by loop.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(5_000, easing = LinearEasing)), label = "spin",
    )
    val wave by loop.animateFloat(
        initialValue = 0f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2_400, easing = LinearEasing)), label = "wave",
    )
    val drift by loop.animateFloat(
        initialValue = 0f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(12_000, easing = LinearEasing)), label = "drift",
    )
    val float by loop.animateFloat(
        initialValue = 0f, targetValue = -8f,
        animationSpec = infiniteRepeatable(tween(2_400, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "float",
    )
    val particles = remember {
        val r = Random(42)
        List(80) { Particle(r.nextFloat(), r.nextFloat(), 0.3f + r.nextFloat(), 0.6f + r.nextFloat() * 1.8f, 0.2f + r.nextFloat() * 0.6f) }
    }

    Box(
        modifier
            .fillMaxSize()
            .background(Brush.radialGradient(listOf(Color(0xFF0F1D3A), Color(0xFF050811), Color(0xFF020306)), radius = 1400f)),
        contentAlignment = Alignment.Center
    ) {
        // Fond : particules, ligne d'horizon, ondes qui partent du logo
        Canvas(Modifier.fillMaxSize()) {
            val appear = phase(0f, 0.3f)
            particles.forEach { p ->
                val y = ((p.y - drift * p.speed) % 1f + 1f) % 1f
                drawCircle(
                    BootSoft.copy(alpha = p.alpha * appear * (0.3f + 0.7f * y)),
                    radius = p.radius.dp.toPx(),
                    center = Offset(p.x * size.width, y * size.height)
                )
            }
            // Ligne de lumière sur l'horizon, qui s'étire depuis le centre
            val lineWidth = size.width * ease(phase(0f, 0.28f))
            val horizon = size.height / 2f + 175.dp.toPx()
            val lineAlpha = 1f - 0.6f * phase(0.55f, 0.85f)
            drawRect(
                Brush.horizontalGradient(
                    listOf(Color.Transparent, BootCyan.copy(alpha = lineAlpha), BootAccent.copy(alpha = lineAlpha), Color.Transparent),
                    startX = size.width / 2f - lineWidth / 2f, endX = size.width / 2f + lineWidth / 2f
                ),
                topLeft = Offset(size.width / 2f - lineWidth / 2f, horizon - 1.dp.toPx()),
                size = Size(lineWidth, 2.dp.toPx())
            )
            drawRect(
                Brush.verticalGradient(
                    listOf(Color.Transparent, BootAccent.copy(alpha = 0.18f * lineAlpha), Color.Transparent),
                    startY = horizon - 60.dp.toPx(), endY = horizon + 60.dp.toPx()
                ),
                topLeft = Offset(size.width / 2f - lineWidth / 2f, horizon - 60.dp.toPx()),
                size = Size(lineWidth, 120.dp.toPx())
            )
            // Ondes concentriques
            val rings = phase(0.15f, 0.4f)
            val logoCenter = Offset(size.width / 2f, size.height / 2f - 110.dp.toPx())
            for (k in 0 until 3) {
                val f = (wave + k / 3f) % 1f
                drawCircle(
                    BootAccent.copy(alpha = 0.22f * (1f - f) * rings),
                    radius = 140.dp.toPx() + f * 320.dp.toPx(),
                    center = logoCenter,
                    style = Stroke(1.5.dp.toPx())
                )
            }
        }

        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(300.dp), contentAlignment = Alignment.Center) {
                // Anneau d'allumage qui se remplit, et halo tournant
                Canvas(Modifier.fillMaxSize()) {
                    val ringAlpha = phase(0.2f, 0.4f)
                    val stroke = 4.dp.toPx()
                    val d = 262.dp.toPx()
                    val topLeft = Offset((size.width - d) / 2f, (size.height - d) / 2f)
                    drawCircle(
                        Brush.radialGradient(listOf(BootAccent.copy(alpha = 0.35f * ringAlpha), BootViolet.copy(alpha = 0.1f * ringAlpha), Color.Transparent)),
                        radius = size.minDimension / 2f
                    )
                    drawArc(
                        Color.White.copy(alpha = 0.08f * ringAlpha), 0f, 360f, false, topLeft, Size(d, d),
                        style = Stroke(stroke)
                    )
                    val fill = ease(phase(0.25f, 0.95f))
                    if (fill > 0f) {
                        drawArc(
                            Brush.sweepGradient(listOf(BootCyan, BootAccent, BootViolet, BootCyan)),
                            -90f, 360f * fill, false, topLeft, Size(d, d),
                            style = Stroke(stroke, cap = StrokeCap.Round)
                        )
                    }
                    rotate(spin) {
                        drawArc(
                            Brush.sweepGradient(listOf(Color.Transparent, BootCyan.copy(alpha = 0.7f * ringAlpha), Color.Transparent)),
                            0f, 90f, false,
                            Offset(topLeft.x - 12.dp.toPx(), topLeft.y - 12.dp.toPx()),
                            Size(d + 24.dp.toPx(), d + 24.dp.toPx()),
                            style = Stroke(2.dp.toPx(), cap = StrokeCap.Round)
                        )
                    }
                }
                // Logo : arrive en se retournant, puis flotte ; un reflet le traverse
                val shimmer = phase(0.42f, 0.68f)
                Image(
                    painter = painterResource(R.drawable.app_logo),
                    contentDescription = "Logo de l’application",
                    modifier = Modifier
                        .size(196.dp)
                        .graphicsLayer {
                            val v = logoIn.value
                            translationY = float + (1f - v) * 80f
                            rotationY = (1f - v) * -70f
                            alpha = v.coerceIn(0f, 1f)
                            scaleX = 0.4f + 0.6f * v
                            scaleY = 0.4f + 0.6f * v
                            cameraDistance = 14f * density
                        }
                        .shadow(44.dp, RoundedCornerShape(48.dp), ambientColor = BootAccent, spotColor = BootAccent)
                        .clip(RoundedCornerShape(48.dp))
                        .drawWithContent {
                            drawContent()
                            if (shimmer in 0.001f..0.999f) {
                                val x = -size.width + 2.4f * size.width * shimmer
                                drawRect(
                                    Brush.linearGradient(
                                        listOf(Color.Transparent, Color.White.copy(alpha = 0.5f), Color.Transparent),
                                        start = Offset(x, 0f),
                                        end = Offset(x + size.width * 0.5f, size.height)
                                    )
                                )
                            }
                        }
                )
            }
            Spacer(Modifier.height(30.dp))
            val hello = ease(phase(0.42f, 0.62f))
            Text(
                if (state.driverName.isBlank()) "Bonjour" else "Bonjour ${state.driverName}",
                fontSize = 48.sp, fontWeight = FontWeight.ExtraLight, color = BootWhite,
                modifier = Modifier.graphicsLayer {
                    alpha = hello
                    translationY = (1f - hello) * 40f
                }
            )
            Spacer(Modifier.height(8.dp))
            val date = ease(phase(0.52f, 0.7f))
            Text(
                state.now.format(bootDate).replaceFirstChar { it.uppercase() },
                fontSize = 18.sp,
                color = BootSoft,
                letterSpacing = 0.4.sp,
                modifier = Modifier.graphicsLayer {
                    alpha = date
                    translationY = (1f - date) * 30f
                }
            )
            Spacer(Modifier.height(18.dp))
            val status = phase(0.6f, 0.75f)
            Text(
                when {
                    t < 0.95f -> "Démarrage des systèmes…"
                    !state.hasGpsFix -> "Recherche du signal GPS…"
                    !state.iphoneConnected -> "Connexion à l’iPhone…"
                    else -> "Prêt"
                },
                fontSize = 14.sp,
                color = BootSoft.copy(alpha = 0.8f),
                modifier = Modifier.graphicsLayer { alpha = status }
            )
        }

        Row(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 40.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            listOf("GPS" to state.hasGpsFix, "Boîtier OBD2" to state.obdConnected, "iPhone" to state.iphoneConnected)
                .forEachIndexed { i, (label, ok) ->
                    val p = ease(phase(0.62f + 0.07f * i, 0.78f + 0.07f * i))
                    StatusChip(label, ok, Modifier.graphicsLayer {
                        alpha = p
                        translationY = (1f - p) * 36f
                        scaleX = 0.85f + 0.15f * p
                        scaleY = 0.85f + 0.15f * p
                    })
                }
        }
    }
}

@Composable
private fun StatusChip(label: String, ok: Boolean, modifier: Modifier = Modifier) {
    Row(
        modifier
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.linearGradient(listOf(Color(0x29FFFFFF), Color(0x0DFFFFFF))))
            .border(1.dp, Color(0x2EFFFFFF), RoundedCornerShape(18.dp))
            .padding(horizontal = 16.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(
            if (ok) Icons.Rounded.Check else Icons.Rounded.MoreHoriz,
            null,
            tint = if (ok) Color(0xFF7DF0B2) else BootSoft,
            modifier = Modifier.size(16.dp)
        )
        Text(label, fontSize = 13.sp, color = Color(0xFFE6ECF3))
    }
}
