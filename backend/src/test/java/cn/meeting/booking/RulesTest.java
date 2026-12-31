package cn.meeting.booking;

import static org.junit.jupiter.api.Assertions.*;
import java.time.LocalDateTime;
import org.junit.jupiter.api.Test;
import cn.meeting.booking.Rules.Status;

class RulesTest {
    private final LocalDateTime start = LocalDateTime.of(2030, 5, 20, 8, 0);

    @Test
    void validSlots() {
        assertDoesNotThrow(() -> Rules.validate(start, start.plusMinutes(30), 1, start.minusSeconds(1)));
        assertDoesNotThrow(() -> Rules.validate(start, start.withHour(22), 2, start.minusHours(1)));
    }

    @Test
    void rejectsInvalidTimesAndCapacity() {
        var before = start.minusDays(1);
        for (var end : new LocalDateTime[]{start, start.minusHours(1), start.plusMinutes(15),
                start.plusMinutes(31), start.plusHours(1).plusSeconds(1), start.plusDays(1), start.withHour(23)}) {
            assertThrows(ApiError.class, () -> Rules.validate(start, end, 1, before));
        }
        assertThrows(ApiError.class, () -> Rules.validate(start, start.plusHours(1), 0, before));
        assertThrows(ApiError.class, () -> Rules.validate(start, start.plusHours(1), 1, start));
        assertThrows(ApiError.class, () -> Rules.validate(start.minusMinutes(30), start, 1, before));
    }

    @Test
    void checkInWindowIsHalfOpen() {
        assertFalse(Rules.canCheckIn(Status.BOOKED, start, start.minusMinutes(11)));
        assertTrue(Rules.canCheckIn(Status.BOOKED, start, start.minusMinutes(10)));
        assertTrue(Rules.canCheckIn(Status.BOOKED, start, start.plusMinutes(15).minusNanos(1)));
        assertFalse(Rules.canCheckIn(Status.BOOKED, start, start.plusMinutes(15)));
        assertFalse(Rules.canCancel(Status.BOOKED, start, start));
        for (Status state : Status.values()) {
            if (state != Status.BOOKED) {
                assertFalse(Rules.canCheckIn(state, start, start));
                assertFalse(Rules.canCancel(state, start, start.minusMinutes(1)));
            }
        }
    }

    @Test
    void onlyCompletedCheckInsDisplayAsEnded() {
        for (Status state : Status.values()) {
            assertEquals(state == Status.CHECKED_IN ? Status.ENDED : state, Rules.display(state, start, start));
        }
    }

    @Test
    void creditScoringBoundariesAndLateCancelWindow() {
        assertFalse(Rules.isLateCancel(start, start.minusMinutes(31)));
        assertTrue(Rules.isLateCancel(start, start.minusMinutes(30)));
        assertTrue(Rules.isLateCancel(start, start.minusSeconds(1)));
        assertFalse(Rules.isLateCancel(start, start));
        assertFalse(Rules.canBookWithCredit(59));
        assertTrue(Rules.canBookWithCredit(60));
        assertTrue(Rules.canBookWithCredit(100));
        assertEquals(80, Rules.applyCredit(100, Rules.PENALTY_NO_SHOW));
        assertEquals(0, Rules.applyCredit(10, Rules.PENALTY_NO_SHOW));
        assertEquals(100, Rules.applyCredit(98, Rules.REWARD_CHECK_IN));
    }
}
