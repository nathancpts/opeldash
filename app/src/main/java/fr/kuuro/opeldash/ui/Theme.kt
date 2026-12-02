package fr.kuuro.opeldash.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/**
 * Deux ambiances : jour (carte blanche façon Tesla, verre blanc) et nuit (ville sombre, verre bleuté).
 * `Dash.dark` bascule tout l'écran d'un coup ; il est piloté par le coucher du soleil (SunClock).
 */
object Dash {
    var dark by mutableStateOf(false)

    private fun pick(day: Long, night: Long) = Color(if (dark) night else day)

    val Ground get() = pick(0xFFEEF1F5, 0xFF04070C)
    val GroundTop get() = pick(0xFFF7F9FC, 0xFF101A2C)
    val MapGround get() = pick(0xFFE9EDF2, 0xFF070B12)
    // Panneaux posés sur la carte plein écran : assez opaques pour rester lisibles au-dessus des rues.
    val Glass get() = pick(0xE0FFFFFF, 0xD0121A28)
    val GlassA get() = pick(0xEBFFFFFF, 0xD91C2638)
    val GlassB get() = pick(0xC7F4F7FB, 0xC20C121C)
    val GlassC get() = pick(0xDDFFFFFF, 0xD0121A29)
    val GlassBorder get() = pick(0xF2FFFFFF, 0x40FFFFFF)
    val GlassShadow get() = pick(0x401C2E54, 0xB3000000)
    // Verre liquide : reflet en haut du panneau et liseré lumineux en haut, plus sombre en bas.
    val Sheen get() = pick(0x99FFFFFF, 0x26FFFFFF)
    val RimTop get() = pick(0xFFFFFFFF, 0x66FFFFFF)
    val RimBottom get() = pick(0x4DB8C4D6, 0x14FFFFFF)
    val Danger = Color(0xFFFF453A)
    val ButtonTop get() = pick(0xFAFFFFFF, 0x33FFFFFF)
    val ButtonBottom get() = pick(0xBFE8EEF6, 0x0DFFFFFF)
    val Raised get() = pick(0xF0FFFFFF, 0xD91E2632)
    val MapOverlay get() = pick(0xEBFFFFFF, 0xE6101620)
    val Track get() = pick(0x14182850, 0x1FFFFFFF)
    val Text get() = pick(0xFF0E1626, 0xFFFFFFFF)
    val TextSoft get() = pick(0xFF2A3546, 0xFFE2E9F2)
    val TextQuiet get() = pick(0xFF4A5668, 0xFFC8D3E0)
    val Accent get() = pick(0xFF2F6BFF, 0xFF5AC8FA)
    val Good get() = pick(0xFF0F7A55, 0xFF7DF0B2)
    val LimitRed = Color(0xFFF0333F)
    val MessagesGreen = Color(0xFF34C759)

    val background: Brush
        get() = Brush.radialGradient(colors = listOf(GroundTop, Ground), radius = 1600f)
}

@Composable
fun OpelDashTheme(content: @Composable () -> Unit) {
    val scheme = if (Dash.dark) {
        darkColorScheme(background = Dash.Ground, surface = Dash.Ground, primary = Dash.Accent, onBackground = Dash.Text, onSurface = Dash.Text)
    } else {
        lightColorScheme(background = Dash.Ground, surface = Dash.Ground, primary = Dash.Accent, onBackground = Dash.Text, onSurface = Dash.Text)
    }
    MaterialTheme(colorScheme = scheme, content = content)
}
