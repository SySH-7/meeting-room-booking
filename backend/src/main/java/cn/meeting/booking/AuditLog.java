package cn.meeting.booking;

import java.time.Clock;
import java.time.LocalDateTime;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class AuditLog {
    private final JdbcTemplate db;
    private final Clock clock;

    AuditLog(JdbcTemplate db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    public void record(Long actorId, String action, String targetType, Long targetId,
                       boolean success, String reason) {
        db.update("""
                INSERT INTO operation_log(actor_user_id, action, target_type, target_id, result, reason, occurred_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, actorId, action, targetType, targetId, success ? "SUCCESS" : "FAILURE", reason,
                Rules.utc(LocalDateTime.now(clock)));
    }
}
