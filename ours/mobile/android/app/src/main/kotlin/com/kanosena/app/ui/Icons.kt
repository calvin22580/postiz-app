package com.kanosena.app.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** Our own line icons, drawn on a 24 by 24 grid. */
object Icons {
    private fun line(name: String, path: String, turns: Boolean = false) =
        ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f, autoMirror = turns).addPath(
            addPathNodes(path), stroke = SolidColor(Color.Black), strokeLineWidth = 1.9f,
            strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
        ).build()

    val Home = line("Home", "M4,11 L12,4 L20,11 V19 A1,1 0 0 1 19,20 H5 A1,1 0 0 1 4,19 Z M10,20 V14 H14 V20")
    val Calendar = line("Calendar", "M5,6 H19 A1,1 0 0 1 20,7 V19 A1,1 0 0 1 19,20 H5 A1,1 0 0 1 4,19 V7 A1,1 0 0 1 5,6 Z M4,10.5 H20 M8,3.5 V7 M16,3.5 V7")
    val Queue = line("Queue", "M4,6 H20 M4,12 H20 M4,18 H13", turns = true)
    val Results = line("Results", "M5,20 V13 M12,20 V5 M19,20 V9")
    val Plus = line("Plus", "M12,5 V19 M5,12 H19")
    val Back = line("Back", "M15,5 L8,12 L15,19", turns = true)
    val Next = line("Next", "M9,5 L16,12 L9,19", turns = true)
    val Close = line("Close", "M6,6 L18,18 M18,6 L6,18")
    val Check = line("Check", "M5,12.5 L10,17.5 L19,7")
    val Clock = line("Clock", "M12,4 A8,8 0 1 1 11.99,4 Z M12,8 V12.5 L15,14")
    val Alert = line("Alert", "M12,4 A8,8 0 1 1 11.99,4 Z M12,8 V12.5 M12,15.8 V16")
    val Draft = line("Draft", "M5,19 L5.8,15.2 L15.6,5.4 A1.6,1.6 0 0 1 18,5.4 L18.6,6 A1.6,1.6 0 0 1 18.6,8.4 L8.8,18.2 Z")
    val Photo = line("Photo", "M5,5 H19 A1,1 0 0 1 20,6 V18 A1,1 0 0 1 19,19 H5 A1,1 0 0 1 4,18 V6 A1,1 0 0 1 5,5 Z M4.5,16 L9,11.5 L16,18.5 M13.5,16 L16,13.5 L19.5,17 M15,8.7 A0.8,0.8 0 1 1 14.99,8.7 Z")
    val Camera = line("Camera", "M4,8 H7.5 L9,5.5 H15 L16.5,8 H20 V18.5 H4 Z M12,10 A3,3 0 1 1 11.99,10 Z")
    val Video = line("Video", "M4,7 H15 V17 H4 Z M15,11 L20,8 V16 L15,13 Z")
    val Bin = line("Bin", "M5,7 H19 M9.5,7 V4.5 H14.5 V7 M7,7 L7.8,19.5 H16.2 L17,7 M10.5,11 V16 M13.5,11 V16")
    val Bell = line("Bell", "M6.5,16.5 V11 A5.5,5.5 0 0 1 17.5,11 V16.5 L19,18 H5 Z M10.3,20.5 H13.7")
    val Out = line("Out", "M9,5 H5 V19 H19 V15 M13,5 H19 V11 M19,5 L11,13", turns = true)
    val Up = line("Up", "M6,18 L18,6 M9,6 H18 V15")
    val Down = line("Down", "M6,6 L18,18 M18,9 V18 H9")
    val Repeat = line("Repeat", "M5,11 A7,7 0 0 1 17.5,7 L19.5,9 M19.5,4.5 V9 H15 M19,13 A7,7 0 0 1 6.5,17 L4.5,15 M4.5,19.5 V15 H9")
    val Send = line("Send", "M4,12 L20,4.5 L15.5,20 L11.5,13 Z M11.5,13 L20,4.5", turns = true)
    val Filter = line("Filter", "M4,7 H20 M7,12 H17 M10,17 H14")
    val Play = ImageVector.Builder("Play", 24.dp, 24.dp, 24f, 24f).addPath(addPathNodes("M8,5.5 L18.5,12 L8,18.5 Z"), fill = SolidColor(Color.Black)).build()
    val Mark = ImageVector.Builder("Mark", 24.dp, 24.dp, 560f, 560f).addPath(
        addPathNodes("M60,46 h108 v191 l173,-191 h150 L292,261 l209,253 H353 L202,328 l-34,35 v151 H60 Z"), fill = SolidColor(Color.Black),
    ).build()
}
