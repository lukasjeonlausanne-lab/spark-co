package co.sparkand.spark

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class MessageStoreTest {
    private fun tmp(): File = Files.createTempDirectory("spark").toFile().resolve("messages.json")
    private val hour = 60L * 60 * 1000

    @Test fun keepsMessagesAndSurvivesReload() {
        val f = tmp()
        var now = 1_000_000_000_000L
        val s = MessageStore(f) { now }
        assertTrue(s.add(Msg("KakaoTalk", "엄마", "가족", "저녁 7시에 집에서 먹자", now)))
        val again = MessageStore(f) { now }
        assertEquals(1, again.since(0).size)
        assertEquals("저녁 7시에 집에서 먹자", again.since(0)[0].text)
    }

    @Test fun dropsDuplicatesFromRepostedNotifications() {
        var now = 1_000_000_000_000L
        val s = MessageStore(tmp()) { now }
        assertTrue(s.add(Msg("WhatsApp", "Mina", "", "Call me", now)))
        assertFalse(s.add(Msg("WhatsApp", "Mina", "", "Call me", now + 30_000)))
        assertTrue(s.add(Msg("WhatsApp", "Mina", "", "Call me", now + 3 * hour)))
        assertEquals(2, s.since(0).size)
    }

    @Test fun forgetsAfter48Hours() {
        var now = 1_000_000_000_000L
        val s = MessageStore(tmp()) { now }
        s.add(Msg("LINE", "A", "", "old", now))
        now += 49 * hour
        s.add(Msg("LINE", "B", "", "new", now))
        assertEquals(listOf("new"), s.since(0).map { it.text })
    }

    @Test fun ignoresEmptyTextAndCapsSize() {
        var now = 1_000_000_000_000L
        val s = MessageStore(tmp()) { now }
        assertFalse(s.add(Msg("SMS", "Bank", "", "   ", now)))
        repeat(MessageStore.MAX + 50) { i -> s.add(Msg("SMS", "P$i", "", "m$i", now + i)) }
        assertEquals(MessageStore.MAX, s.since(0).size)
        assertEquals("m${MessageStore.MAX + 49}", s.since(0).last().text)
    }

    @Test fun clearDeletesEverything() {
        val f = tmp()
        val s = MessageStore(f)
        s.add(Msg("SMS", "A", "", "x", System.currentTimeMillis()))
        s.clear()
        assertEquals(0, s.since(0).size)
        assertFalse(f.exists())
    }
}
