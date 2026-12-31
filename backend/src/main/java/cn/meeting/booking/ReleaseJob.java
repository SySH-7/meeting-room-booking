package cn.meeting.booking;

import java.time.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class ReleaseJob {
    private record Due(long id, long roomId, long userId, boolean release) {}

    private final JdbcTemplate db;
    private final Clock clock;
    private final RoomService rooms;
    private final AuditLog audit;
    private final CreditService credit;
    private final TransactionTemplate tx;

    ReleaseJob(JdbcTemplate db, Clock clock, RoomService rooms, AuditLog audit,
               CreditService credit, TransactionTemplate tx) {
        this.db = db;
        this.clock = clock;
        this.rooms = rooms;
        this.audit = audit;
        this.credit = credit;
        this.tx = tx;
    }

    @Scheduled(fixedDelayString="${booking.release-delay-ms}", initialDelayString="${booking.release-delay-ms}")
    void releaseDue() {
        var cutoff = Rules.utc(LocalDateTime.now(clock));
        var due = db.query("""
                SELECT id, room_id, user_id, (status='BOOKED' AND check_in_deadline_at IS NOT NULL) AS release_due
                FROM booking
                WHERE (status='BOOKED' AND check_in_deadline_at<=?)
                    OR (end_at<=? AND (status='CHECKED_IN' OR (status='BOOKED' AND check_in_deadline_at IS NULL)))
                ORDER BY room_id, id
                """, (rs, n) -> new Due(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getBoolean(4)), cutoff, cutoff);
        for (var booking : due) {
            tx.executeWithoutResult(transaction -> {
                // 严格遵循 账号 -> 房间 -> 预订 的加锁顺序，与预订、取消和签到串行且避免死锁。
                if (booking.release()) {
                    db.queryForList("SELECT id FROM sys_user WHERE id=? FOR UPDATE", Long.class, booking.userId());
                }
                rooms.lock(booking.roomId());
                var now = Rules.utc(LocalDateTime.now(clock));
                if (booking.release()) release(booking.id(), booking.userId(), now);
                else complete(booking.id(), now);
            });
        }
    }

    private void release(long id, long userId, LocalDateTime now) {
        int changed = db.update("""
                UPDATE booking SET status='RELEASED', released_at=?, status_reason='超时未签到', updated_at=?
                WHERE id=? AND status='BOOKED' AND check_in_deadline_at<=?
                """, now, now, id, now);
        if (changed == 1) {
            audit.record(null, "RELEASE", "BOOKING", id, true, "超时未签到");
            credit.recordInTx(userId, id, null, "NO_SHOW", Rules.PENALTY_NO_SHOW,
                    "超时未签到自动释放（#" + id + "）", now);
        }
    }

    private void complete(long id, LocalDateTime now) {
        int changed = db.update("""
                UPDATE booking SET status='COMPLETED', updated_at=?
                WHERE id=? AND end_at<=? AND (status='CHECKED_IN' OR (status='BOOKED' AND check_in_deadline_at IS NULL))
                """, now, id, now);
        if (changed == 1) audit.record(null, "COMPLETE", "BOOKING", id, true, null);
    }
}
