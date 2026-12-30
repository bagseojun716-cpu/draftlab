package app.draftlab

/**
 * Cheap first look at a frame: could this be the ranked draft screen? Only frames that pass are handed
 * to the page, which checks again properly, so nothing is done while a battle or another app is showing.
 * Coordinates are pixels at a screen height of 900, measured from the left edge (see draftScreen.ts).
 */
object DraftGate {
    private val BLUE = arrayOf(540 to 120, 540 to 290, 540 to 465, 480 to 262, 480 to 432)
    private val RED = arrayOf(100 to 760, 285 to 760, 455 to 760, 100 to 880, 285 to 880, 450 to 880, 605 to 870)

    /** How many of the places looked at have the draft screen's colours. */
    class Look(val blue: Int, val red: Int) {
        /** A few places may be covered (an emote, a glowing card): the page looks again and decides. */
        val ok get() = blue >= 3 && red >= 5
        /** Neither one nor the other: worth a line in the journal. */
        val near get() = !ok && blue >= 2 && red >= 3
    }

    fun isDraft(width: Int, height: Int, rgb: (x: Int, y: Int) -> Int): Boolean = look(width, height, rgb).ok

    /** rgb returns the colour at a pixel as 0xRRGGBB. */
    fun look(width: Int, height: Int, rgb: (x: Int, y: Int) -> Int): Look {
        if (height < 300 || width < height * 1.3) return Look(0, 0)
        val k = height / 900.0
        fun mean(p: Pair<Int, Int>): IntArray {
            val cx = (p.first * k).toInt()
            val cy = (p.second * k).toInt()
            val sum = IntArray(3)
            for (dy in -1..1) for (dx in -1..1) {
                val c = rgb((cx + dx * 2).coerceIn(0, width - 1), (cy + dy * 2).coerceIn(0, height - 1))
                sum[0] += c shr 16 and 255
                sum[1] += c shr 8 and 255
                sum[2] += c and 255
            }
            return IntArray(3) { sum[it] / 9 }
        }
        val blue = BLUE.count { p -> mean(p).let { (r, g, b) -> b > 215 && r < 130 && g < 180 && b - g > 70 } }
        if (blue < 2) return Look(blue, 0)
        return Look(blue, RED.count { p -> mean(p).let { (r, g, b) -> r > 115 && r < 200 && g < 50 && b < 50 } })
    }
}
