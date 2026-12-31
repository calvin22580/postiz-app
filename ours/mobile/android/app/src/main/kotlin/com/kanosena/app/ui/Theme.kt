package com.kanosena.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kanosena.app.R

/** Story Mode, the calm version: ours/design-language/tokens.css. */
@Immutable
data class Colours(
    val ground: Color,
    val card: Color,
    val ink: Color,
    val muted: Color,
    val line: Color,
    val violetText: Color,
    val violetSoft: Color,
    val success: Color,
    val problem: Color,
    val problemSoft: Color,
) {
    val violet = Color(0xFF6B3BFF)
    val butter = Color(0xFFFFE15A)
    val onButter = Color(0xFF121212)
}

private val Light = Colours(
    ground = Color(0xFFF4F2FF), card = Color.White, ink = Color(0xFF121212), muted = Color(0xFF5B5670),
    line = Color(0xFFE3DEF7), violetText = Color(0xFF4F23D9), violetSoft = Color(0xFFEBE5FF),
    success = Color(0xFF17763F), problem = Color(0xFFB3123A), problemSoft = Color(0xFFFCE8ED),
)
private val Dark = Colours(
    ground = Color(0xFF121212), card = Color(0xFF1E1B2B), ink = Color(0xFFF4F2FF), muted = Color(0xFFB4AECB),
    line = Color(0xFF353048), violetText = Color(0xFFA78BFF), violetSoft = Color(0xFF2D2548),
    success = Color(0xFF6FD79B), problem = Color(0xFFFF8FA9), problemSoft = Color(0xFF3A1C27),
)

val LocalColours = staticCompositionLocalOf { Light }
val colours @Composable get() = LocalColours.current

private val Display = FontFamily(Font(R.font.dela_gothic_one))

@OptIn(ExperimentalTextApi::class)
private fun sans(weight: FontWeight) =
    Font(R.font.instrument_sans, weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))
private val Sans = FontFamily(sans(FontWeight.Normal), sans(FontWeight.Medium), sans(FontWeight.SemiBold), sans(FontWeight.Bold))

private fun text(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) =
    TextStyle(fontFamily = Sans, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight)

private val Type = Typography(
    headlineLarge = TextStyle(fontFamily = Display, fontSize = 28.sp, lineHeight = 36.sp),
    headlineMedium = TextStyle(fontFamily = Display, fontSize = 22.sp, lineHeight = 30.sp),
    headlineSmall = text(22, 28, FontWeight.SemiBold),
    titleLarge = text(19, 26, FontWeight.SemiBold),
    titleMedium = text(16, 22, FontWeight.SemiBold),
    titleSmall = text(14, 20, FontWeight.SemiBold),
    bodyLarge = text(17, 25),
    bodyMedium = text(15, 22),
    bodySmall = text(13, 18),
    labelLarge = text(16, 22, FontWeight.SemiBold),
    labelMedium = text(13, 18, FontWeight.Medium),
    labelSmall = text(12, 16, FontWeight.Medium),
)

private fun Colours.scheme(dark: Boolean): ColorScheme = (if (dark) darkColorScheme() else lightColorScheme()).copy(
    primary = violetText, onPrimary = if (dark) onButter else Color.White, primaryContainer = violetSoft, onPrimaryContainer = violetText,
    secondary = violetText, onSecondary = card, secondaryContainer = violetSoft, onSecondaryContainer = violetText,
    background = ground, onBackground = ink, surface = ground, onSurface = ink, onSurfaceVariant = muted, surfaceVariant = violetSoft,
    surfaceContainerLowest = card, surfaceContainerLow = card, surfaceContainer = card, surfaceContainerHigh = card, surfaceContainerHighest = violetSoft,
    outline = muted, outlineVariant = line, error = problem, onError = card, errorContainer = problemSoft, onErrorContainer = problem,
)

@Composable
fun KanosenaTheme(look: String, content: @Composable () -> Unit) {
    val dark = when (look) {
        "light" -> false
        "dark" -> true
        else -> isSystemInDarkTheme()
    }
    val colours = if (dark) Dark else Light
    // words outside a card or a tab would be black, also in the dark
    CompositionLocalProvider(LocalColours provides colours, LocalContentColor provides colours.ink) {
        MaterialTheme(
            colorScheme = colours.scheme(dark),
            typography = Type,
            shapes = Shapes(small = RoundedCornerShape(12.dp), medium = RoundedCornerShape(18.dp), large = RoundedCornerShape(22.dp), extraLarge = RoundedCornerShape(28.dp)),
            content = content,
        )
    }
}

/**
 * For the few places with no room to grow, such as the tabs and the seven
 * days of a week: their words stop getting larger there instead of being cut
 * off. TalkBack says all of them in full.
 */
@Composable
fun TextAtMost(scale: Float, content: @Composable () -> Unit) {
    val now = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(now.density, minOf(now.fontScale, scale)), content = content)
}
