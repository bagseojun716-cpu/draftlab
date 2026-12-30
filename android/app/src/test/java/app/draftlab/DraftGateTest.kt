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

    /** An emote over two of the cards must not keep the advice away for the whole draft. */
    @Test
    fun partlyCoveredPanelPasses() {
        assertTrue(DraftGate.isDraft(1600, 720) { x, y ->
            val k = 900.0 / 720
            when {
                x * k > 700 -> 0x401515
                x * k in 460.0..500.0 && y * k < 615 -> 0xFFD020
                y * k < 615 -> 0x1550FF
                else -> 0xA01010
            }
        })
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
