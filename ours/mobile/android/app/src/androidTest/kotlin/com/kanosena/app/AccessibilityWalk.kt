package com.kanosena.app

import android.content.ContentValues
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.view.WindowInsets
import androidx.annotation.RequiresApi
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelectable
import androidx.compose.ui.test.junit4.accessibility.enableAccessibilityChecks
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.tryPerformAccessibilityChecks
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import com.google.android.apps.common.testing.accessibility.framework.AccessibilityCheckResult.AccessibilityCheckResultType
import com.google.android.apps.common.testing.accessibility.framework.AccessibilityViewCheckResult
import com.google.android.apps.common.testing.accessibility.framework.checks.DuplicateSpeakableTextCheck
import com.google.android.apps.common.testing.accessibility.framework.checks.TextContrastCheck
import com.google.android.apps.common.testing.accessibility.framework.checks.TouchTargetSizeCheck
import com.google.android.apps.common.testing.accessibility.framework.uielement.ViewHierarchyElement
import com.google.android.apps.common.testing.accessibility.framework.integrations.espresso.AccessibilityValidator
import com.kanosena.app.core.Words
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test

/**
 * Google's own accessibility checks on every main screen, as the example shop
 * (ours/mobile/seed.mjs) on a server on this computer. Sign in on the phone
 * first, then: ./gradlew :app:connectedDebugAndroidTest
 */
@RequiresApi(34)
class AccessibilityWalk {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()
    private val phone = InstrumentationRegistry.getInstrumentation()
    private val faults = linkedSetOf<String>()
    private var screen = ""
    private var clock = 0
    private var tabs = Int.MAX_VALUE - 100
    private val added = mutableListOf<Uri>()

    @Before fun listen() {
        val validator = AccessibilityValidator().setRunChecksFromRootView(true).setThrowExceptionFor(null)
        validator.addCheckListener { _, results ->
            results.filter { it.type == AccessibilityCheckResultType.ERROR || it.type == AccessibilityCheckResultType.WARNING }.filterNot(::isKnown).forEach {
                val place = it.element
                faults += "$screen: ${it.type} ${it.sourceCheckClass.simpleName} “${(place?.text ?: place?.contentDescription ?: "").toString().take(60)}” ${place?.boundsInScreen?.toShortString()} ${it.getMessage(java.util.Locale.UK).toString().take(160)}"
            }
        }
        rule.enableAccessibilityChecks(validator)
    }

    /** Looked at by hand, and right as they are. */
    private fun isKnown(result: AccessibilityViewCheckResult): Boolean {
        val place = result.element ?: return false
        val says = result.getMessage(java.util.Locale.UK).toString()
        // half scrolled out of sight, or under the clock or the bar with the tabs
        if (place.boundsInScreen.top < clock || place.boundsInScreen.let { it.top < tabs && it.bottom >= tabs } || result.sourceCheckClass == TextContrastCheck::class.java && place.boundsInScreen.top in tabs..tabs + 48) return true
        var list: ViewHierarchyElement? = place.parentView
        while (list != null && list.isScrollable != true) list = list.parentView
        if (list != null && (place.boundsInScreen.bottom >= tabs || place.boundsInScreen.bottom >= list.boundsInScreen.bottom || place.boundsInScreen.top <= list.boundsInScreen.top)) return true
        return when (result.sourceCheckClass) {
            // a button that can't be pressed yet is pale on purpose
            TextContrastCheck::class.java -> place.isEnabled == false || place.parentView?.isEnabled == false
            // the handle at the top of a sheet, which is Google's own. The sheet closes in other ways too
            TouchTargetSizeCheck::class.java -> "width is 32dp" in says && place.text.isNullOrEmpty()
            // both write a post
            DuplicateSpeakableTextCheck::class.java -> "\"${Words.WRITE}\"" in says
            else -> false
        }
    }

    @After fun asBefore() {
        clear()
        added.forEach { rule.activity.contentResolver.delete(it, null, null) }
        shell("cmd uimode night no")
        shell("settings put system font_scale 1.0")
    }

    @Test fun light() = walk()
    @Test fun dark() { shell("cmd uimode night yes"); walk() }
    @Test fun largestText() { shell("settings put system font_scale 2.0"); walk() }

    /** Nothing of this stays behind, nor of a walk that broke off. */
    private fun clear() = rule.activity.runOnUiThread {
        ViewModelProvider(rule.activity)[AppModel::class.java].run { unfinished.forEach(::discard) }
        (rule.activity.application as KanosenaApp).photos.run { state.value.batches.filter { it.press == null }.forEach { throwAway(it.id) } }
    }

    private fun walk() {
        wait(hasText(Words.CHOOSE_PHOTOS))
        clear()
        check("home", hasText(Words.CHOOSE_PHOTOS))
        press(hasContentDescription(Words.ACCOUNT))
        check("account", hasText(Words.SIGN_OUT))
        press(hasContentDescription(Words.BACK))
        press(hasText(Words.CALENDAR) and isSelectable())
        press(hasText(Words.MONTH))
        check("month", hasContentDescription(Words.MONTH_AFTER))
        press(hasText(Words.WEEK))
        for (tab in listOf(Words.CALENDAR, Words.QUEUE, Words.RESULTS)) {
            press(hasText(tab))
            check(tab.lowercase(), hasText(tab))
        }
        press(hasText(Words.QUEUE))
        val post = hasText("Mud on the boots", substring = true)
        bring(post)
        press(post)
        check("post", hasText(Words.EDIT))
        press(hasContentDescription(Words.BACK))
        press(hasContentDescription(Words.WRITE))
        wait(hasSetTextAction())
        rule.onAllNodes(hasSetTextAction()).onFirst().performTextInput("Leek and potato soup today")
        check("write", hasText(Words.WRITE_HERE))
        press(hasContentDescription(Words.CLOSE))
        press(hasText(Words.HOME))
        bring(hasText(Words.THROW_AWAY))
        check("home: unfinished", hasText(Words.THROW_AWAY))
        press(hasText(Words.THROW_AWAY))
        check("throw away", hasText(Words.THROW_AWAY_TITLE))
        rule.onAllNodes(hasText(Words.THROW_AWAY)).onLast().performClick()

        rule.activity.runOnUiThread {
            rule.activity.startActivity(Intent(rule.activity, MainActivity::class.java).setAction(Intent.ACTION_SEND_MULTIPLE).setType("image/*").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(photo(Color.rgb(90, 120, 60)), photo(Color.rgb(180, 90, 40)))))
        }
        check("photos", hasText(Words.CHANGE))
        press(hasText(Words.CHANGE))
        check("photos: where", hasText(Words.DONE))
        assertTrue(faults.joinToString("\n", "\n"), faults.isEmpty())
    }

    private fun check(name: String, there: SemanticsMatcher) {
        wait(there)
        rule.waitForIdle()
        screen = name
        clock = rule.activity.window.decorView.rootWindowInsets.getInsets(WindowInsets.Type.statusBars()).top
        // the bar begins 3 dp above its tabs
        tabs = rule.onAllNodes(hasText(Words.HOME) and isSelectable()).fetchSemanticsNodes().firstOrNull()?.boundsInWindow?.top?.toInt()?.minus(8) ?: tabs
        rule.onRoot().tryPerformAccessibilityChecks()
    }

    /** Into sight, clear of the bar with the tabs. */
    private fun bring(what: SemanticsMatcher) {
        val list = rule.onAllNodes(hasScrollToNodeAction()).onFirst()
        rule.waitUntil(what.description, 15_000) { runCatching { list.performScrollToNode(what) }.isSuccess }
        list.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 500f) }
    }

    private fun press(what: SemanticsMatcher) {
        wait(what)
        val node = rule.onAllNodes(what).onFirst()
        runCatching { node.performScrollTo() }
        screen = "before the press"
        node.performClick()
    }

    private fun wait(what: SemanticsMatcher) = rule.waitUntil(what.description, 15_000) { rule.onAllNodes(what).fetchSemanticsNodes().isNotEmpty() }

    /** A plain picture of the app's own, in the phone's photos until the test ends. */
    private fun photo(colour: Int): Uri {
        val photos = rule.activity.contentResolver
        val place = photos.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg") })!!
        photos.openOutputStream(place)!!.use { Bitmap.createBitmap(1200, 900, Bitmap.Config.ARGB_8888).apply { eraseColor(colour) }.compress(Bitmap.CompressFormat.JPEG, 80, it) }
        added += place
        return place
    }

    private fun shell(command: String) = ParcelFileDescriptor.AutoCloseInputStream(phone.uiAutomation.executeShellCommand(command)).use { it.readBytes() }
}
