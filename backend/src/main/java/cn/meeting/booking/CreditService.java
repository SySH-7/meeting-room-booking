package cn.meeting.booking;

import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class CreditService {
    public record CreditRecord(long id, long userId, String username, String displayName, Long bookingId,
                               String operator, String changeType, int delta, int balanceAfter,
                               String reason, LocalDateTime occurredAt) {}
    public record UserCreditSummary(long userId, String username, String displayName, int creditScore,
                                    int threshold, boolean restricted, long violationCount,
                                    List<CreditRecord> records) {}
    public record AdjustInput(@NotNull @Min(0) @Max(100) Integer targetScore,
                              @NotBlank @Size(max=255) String reason) {}

    private static final RowMapper<CreditRecord> RECORD_MAPPER = (rs, n) -> new CreditRecord(
            rs.getLong("id"), rs.getLong("user_id"), rs.getString("username"), rs.getString("display_name"),
            rs.getObject("booking_id", Long.class), rs.getString("operator_name"),
            rs.getString("change_type"), rs.getInt("delta"), rs.getInt("balance_after"),
            rs.getString("reason"), BookingQueries.local(rs, "occurred_at"));

    private final JdbcTemplate db;
    private final AuditLog audit;
    private final Clock clock;
    private final TransactionTemplate tx;

    CreditService(JdbcTemplate db, AuditLog audit, Clock clock, PlatformTransactionManager manager) {
        this.db = db;
        this.audit = audit;
        this.clock = clock;
        this.tx = new TransactionTemplate(manager);
        this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    /**
     * 在调用方已持有目标用户行锁的事务内更新信用分并记录流水。
     * 违约类型（NO_SHOW / LATE_CANCEL）即使已跌至 0 分也保留违约记录；奖励类型在已满分时跳过冗余写入。
     */
    int recordInTx(long userId, Long bookingId, Long operatorId, String changeType,
                   int requestedDelta, String reason, LocalDateTime utcNow) {
        Integer current = db.queryForObject("SELECT credit_score FROM sys_user WHERE id=?", Integer.class, userId);
        int score = current == null ? Rules.CREDIT_INITIAL : current;
        int next = Rules.applyCredit(score, requestedDelta);
        int actualDelta = next - score;
        boolean violation = "NO_SHOW".equals(changeType) || "LATE_CANCEL".equals(changeType);
        if (actualDelta == 0 && !violation) {
            return score;
        }
        if (actualDelta != 0) {
            db.update("UPDATE sys_user SET credit_score=?, updated_at=? WHERE id=?", next, utcNow, userId);
        }
        db.update("""
                INSERT INTO credit_log(user_id, booking_id, operator_user_id, change_type, delta, balance_after, reason, occurred_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, userId, bookingId, operatorId, changeType, actualDelta, next, reason, utcNow);
        return next;
    }

    public UserCreditSummary summaryForUser(long userId) {
        var row = db.query("""
                SELECT u.id, u.username, u.display_name, u.credit_score,
                       (SELECT COUNT(*) FROM credit_log c
                        WHERE c.user_id=u.id AND c.change_type IN ('NO_SHOW','LATE_CANCEL')) AS violations
                FROM sys_user u WHERE u.id=?
                """, (rs, n) -> new Object[]{
                rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getLong(5)
        }, userId).stream().findFirst().orElseThrow(() -> ApiError.missing("账号"));
        int score = (int) row[3];
        var records = db.query("""
                SELECT c.*, u.username, u.display_name, op.username AS operator_name
                FROM credit_log c
                JOIN sys_user u ON u.id=c.user_id
                LEFT JOIN sys_user op ON op.id=c.operator_user_id
                WHERE c.user_id=?
                ORDER BY c.occurred_at DESC, c.id DESC
                LIMIT 100
                """, RECORD_MAPPER, userId);
        return new UserCreditSummary((long) row[0], (String) row[1], (String) row[2], score,
                Rules.CREDIT_THRESHOLD, !Rules.canBookWithCredit(score), (long) row[4], records);
    }

    public List<CreditRecord> listForAdmin(LocalDate from, LocalDate to, String keyword, String changeType) {
        if (from.isAfter(to) || from.getYear() < 1001 || to.getYear() > 9998) {
            throw ApiError.invalid("请选择有效日期范围，开始日不能晚于结束日");
        }
        LocalDateTime startUtc = Rules.utc(from.atStartOfDay());
        LocalDateTime endUtc = Rules.utc(to.plusDays(1).atStartOfDay());
        String term = keyword == null ? "" : keyword.strip();
        String type = changeType == null ? "" : changeType.strip();
        return db.query("""
                SELECT c.*, u.username, u.display_name, op.username AS operator_name
                FROM credit_log c
                JOIN sys_user u ON u.id=c.user_id
                LEFT JOIN sys_user op ON op.id=c.operator_user_id
                WHERE c.occurred_at>=? AND c.occurred_at<?
                  AND (?='' OR c.change_type=?)
                  AND (?='' OR LOCATE(?, CONVERT(u.username USING utf8mb4))>0 OR LOCATE(?, u.display_name)>0)
                ORDER BY c.occurred_at DESC, c.id DESC
                """, RECORD_MAPPER, startUtc, endUtc, type, type, term, term, term);
    }

    public UserCreditSummary adjustByAdmin(Actor actor, long targetUserId, AdjustInput input) {
        String reason = input.reason().strip();
        int target = input.targetScore();
        try {
            tx.executeWithoutResult(transaction -> {
                db.queryForObject("SELECT id FROM sys_role WHERE code='ADMIN' FOR UPDATE", Long.class);
                var currentAdmin = db.queryForList("""
                        SELECT id FROM sys_user WHERE id=? AND enabled=1 AND auth_version=?
                        AND role_id=(SELECT id FROM sys_role WHERE code='ADMIN') FOR UPDATE
                        """, Long.class, actor.id(), actor.authVersion());
                if (currentAdmin.isEmpty()) throw Accounts.unauthorized();

                var existing = db.queryForList("SELECT credit_score FROM sys_user WHERE id=? FOR UPDATE",
                        Integer.class, targetUserId).stream().findFirst()
                        .orElseThrow(() -> ApiError.missing("账号"));
                int delta = target - existing;
                if (delta == 0) {
                    throw ApiError.invalid("目标信用分与当前信用分一致，无需调整");
                }
                LocalDateTime utcNow = Rules.utc(LocalDateTime.now(clock));
                db.update("UPDATE sys_user SET credit_score=?, updated_at=? WHERE id=?", target, utcNow, targetUserId);
                db.update("""
                        INSERT INTO credit_log(user_id, booking_id, operator_user_id, change_type, delta, balance_after, reason, occurred_at)
                        VALUES (?, NULL, ?, 'ADMIN_ADJUST', ?, ?, ?, ?)
                        """, targetUserId, actor.id(), delta, target, reason, utcNow);
                String summary = String.format("%d -> %d (%s%d)：%s",
                        existing, target, delta > 0 ? "+" : "", delta, reason);
                if (summary.length() > 255) summary = summary.substring(0, 255);
                audit.record(actor.id(), "ADJUST_CREDIT", "USER", targetUserId, true, summary);
            });
        } catch (ApiError rejected) {
            audit.record(actor.id(), "ADJUST_CREDIT", "USER", targetUserId, false, rejected.code);
            throw rejected;
        }
        return summaryForUser(targetUserId);
    }
}
