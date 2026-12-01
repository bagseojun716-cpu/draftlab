package app.draftlab

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DraftGateTest {
    /** The left panel as the gate sees it: our cards in blue on top, their half in red below. */
    private fun panel(w: Int, h: Int, cards: Int = 0x1550FF, half: Int = 0xA01010) = DraftGate.isDraft(w, h) { x, y ->
        val k = 900.0 / h
        when {
            x * k > 700 -> 0x401515
            y * k < 615 -> cards
            else -> half
        }
    }

    @Test
    fun draftPanelPasses() {
        assertTrue(panel(1600, 720))
        assertTrue(panel(2400, 1080))
    }

    @Test
    fun otherScreensDoNot() {
        assertFalse(panel(720, 1600))
        assertFalse(panel(1600, 720, cards = 0x202020))
        assertFalse(panel(1600, 720, half = 0x2020A0))
        assertFalse(DraftGate.isDraft(1600, 720) { _, _ -> 0xFFFFFF })
        assertFalse(DraftGate.isDraft(0, 0) { _, _ -> 0 })
    }
}
