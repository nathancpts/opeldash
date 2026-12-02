package fr.kuuro.opeldash.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import fr.kuuro.opeldash.DashboardState
import fr.kuuro.opeldash.R
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Prénom affiché au démarrage. */
const val DRIVER_NAME = "Nathan"

private val bootDate = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH)
private val BootWhite = Color(0xFFFFFFFF)
private val BootSoft = Color(0xFFC8D3E0)
private val BootAccent = Color(0xFF3B82F6)

/** Écran de démarrage sombre avec le logo qui flotte, puis bascule sur l'accueil clair. */
@Composable
fun BootScreen(state: DashboardState, modifier: Modifier = Modifier) {
    val loop = rememberInfiniteTransition(label = "boot")
    val float by loop.animateFloat(
        initialValue = 0f, targetValue = -8f,
        animationSpec = infiniteRepeatable(tween(2_500), RepeatMode.Reverse), label = "float",
    )
    val halo by loop.animateFloat(
        initialValue = 1f, targetValue = 1.12f,
        animationSpec = infiniteRepeatable(tween(2_000), RepeatMode.Reverse), label = "halo",
    )
    val enter = remember { Animatable(0f) }
    val progress = remember { Animatable(0.04f) }
    LaunchedEffect(Unit) { enter.animateTo(1f, tween(1_400, easing = FastOutSlowInEasing)) }
    LaunchedEffect(Unit) { progress.animateTo(1f, tween(2_600, easing = FastOutSlowInEasing)) }

    Box(
        modifier
            .fillMaxSize()
            .background(Brush.radialGradient(listOf(Color(0xFF0E1A33), Color(0xFF03050A)), radius = 1100f)),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(260.dp), contentAlignment = Alignment.Center) {
                Box(
                    Modifier
                        .size(260.dp)
                        .scale(halo)
                        .background(
                            Brush.radialGradient(listOf(Color(0x733C96FF), Color(0x26785AFF), Color.Transparent)),
                            RoundedCornerShape(130.dp)
                        )
                )
                Image(
                    painter = painterResource(R.drawable.app_logo),
                    contentDescription = "Logo de l’application",
                    modifier = Modifier
                        .size(200.dp)
                        .graphicsLayer {
                            translationY = float + (1f - enter.value) * 60f
                            rotationX = (1f - enter.value) * 50f
                            alpha = enter.value
                            scaleX = 0.6f + 0.4f * enter.value
                            scaleY = 0.6f + 0.4f * enter.value
                        }
                        .shadow(40.dp, RoundedCornerShape(48.dp), ambientColor = BootAccent, spotColor = BootAccent)
                        .clip(RoundedCornerShape(48.dp))
                )
            }
            Spacer(Modifier.height(40.dp))
            Text("Bonjour $DRIVER_NAME", fontSize = 46.sp, fontWeight = FontWeight.ExtraLight, color = BootWhite)
            Spacer(Modifier.height(10.dp))
            Text(
                state.now.format(bootDate).replaceFirstChar { it.uppercase() },
                fontSize = 18.sp,
                color = BootSoft
            )
            Spacer(Modifier.height(44.dp))
            Box(
                Modifier.width(360.dp).height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color(0x1AFFFFFF))
            ) {
                Box(
                    Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(progress.value)
                        .clip(RoundedCornerShape(3.dp))
                        .background(Brush.horizontalGradient(listOf(Color(0xFF22D3EE), BootAccent, Color(0xFF8B5CF6))))
                )
            }
            Spacer(Modifier.height(14.dp))
            Text(
                when {
                    !state.hasGpsFix -> "Recherche du signal GPS…"
                    !state.iphoneConnected -> "Connexion à l’iPhone…"
                    else -> "Prêt"
                },
                fontSize = 15.sp,
                color = BootSoft
            )
        }

        Row(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 40.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            StatusChip("GPS", state.hasGpsFix)
            StatusChip("Boîtier OBD2", state.obdConnected)
            StatusChip("iPhone", state.iphoneConnected)
        }
    }
}

@Composable
private fun StatusChip(label: String, ok: Boolean) {
    Row(
        Modifier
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
