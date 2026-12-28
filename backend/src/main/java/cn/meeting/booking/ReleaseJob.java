package cn.meeting.booking;

import java.time.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class ReleaseJob {
    private final JdbcTemplate db;
    private final Clock clock;
    private final AuditLog audit;
    private final TransactionTemplate tx;

    ReleaseJob(JdbcTemplate db, Clock clock, AuditLog audit, TransactionTemplate tx) {
        this.db = db;
        this.clock = clock;
        this.audit = audit;
        this.tx = tx;
    }

    @Scheduled(fixedDelayString="${booking.release-delay-ms}", initialDelayString="${booking.release-delay-ms}")
    void releaseDue() {
        var cutoff = LocalDateTime.now(clock).minusMinutes(Rules.GRACE_MINUTES);
        var ids = db.queryForList("""
                SELECT id FROM bookings WHERE status='BOOKED' AND start_at<=? ORDER BY start_at, id
                """, Long.class, cutoff);
        for (long id : ids) {
            tx.executeWithoutResult(transaction -> {
                // 条件更新与签到的行锁互斥。任务重跑或多实例同时执行只记一次。
                var now = LocalDateTime.now(clock);
                int changed = db.update("""
                        UPDATE bookings SET status='RELEASED', released_at=?, reason='超时未签到'
                        WHERE id=? AND status='BOOKED' AND start_at<=?
                        """, now, id, now.minusMinutes(Rules.GRACE_MINUTES));
                if (changed == 1) audit.record(null, "RELEASE", "BOOKING", id, true, "超时未签到");
            });
        }
    }
}
