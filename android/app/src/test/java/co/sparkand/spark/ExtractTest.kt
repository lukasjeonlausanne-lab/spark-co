package co.sparkand.spark

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExtractTest {
    @Test fun messagingStyleKeepsSenderTextAndTime() {
        val lines = listOf(
            Extract.StyleLine("Mina", "First", 100),
            Extract.StyleLine("Mina", "Second", 200),
            Extract.StyleLine(null, "Third", 0),
        )
        val out = Extract.fromStyle("KakaoTalk", "Team", lines, 999)
        assertEquals(listOf("First", "Second", "Third"), out.map { it.text })
        assertEquals("Mina", out[0].from)
        assertEquals("Team", out[2].from)
        assertEquals(999, out[2].at)
        assertEquals("Team", out[0].conv)
    }

    @Test fun onlyTheLastFewLinesOfALongConversation() {
        val lines = (1..10).map { Extract.StyleLine("A", "m$it", it.toLong()) }
        assertEquals(listOf("m8", "m9", "m10"), Extract.fromStyle("LINE", null, lines, 0).map { it.text })
    }

    @Test fun plainNotificationsPreferTheLongText() {
        val m = Extract.fromPlain("Messages", "Bank", "Your code is…", "Your code is 123456", null, 5)!!
        assertEquals("Your code is 123456", m.text)
        assertEquals("Bank", m.from)
    }

    @Test fun countersAreNotMessages() {
        assertTrue(Extract.isNoise("3 new messages"))
        assertTrue(Extract.isNoise("12 messages from 4 chats"))
        assertTrue(Extract.isNoise("새 메시지 5개"))
        assertNull(Extract.fromPlain("KakaoTalk", "KakaoTalk", "새 메시지 3개", null, null, 1))
        assertNull(Extract.fromPlain("WhatsApp", "Mina", "   ", null, null, 1))
    }
}
