package cn.meeting.booking;

import java.sql.Statement;
import java.time.*;
import java.util.Set;
import java.util.UUID;
import java.util.function.IntFunction;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import cn.meeting.booking.Rules.Status;
import cn.meeting.booking.BookingQueries.Detail;

@Service
public class BookingService {
    public record Request(@Positive long roomId, @NotBlank @Size(max=120) String subject,
                          @NotNull LocalDateTime start, @NotNull LocalDateTime end,
                          @Positive int attendees, @Size(max=32) Set<@NotBlank @Size(max=64) String> equipment,
                          @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String requestId) {
        Set<String> required() {
            return equipment == null ? Set.of() : equipment;
        }
    }
    private record Locked(long userId, LocalDateTime start, Status status,
                          LocalDateTime checkInOpens, LocalDateTime checkInDeadline) {}

    private final JdbcTemplate db;
    private final RoomService rooms;
    private final BookingQueries queries;
    private final AuditLog audit;
    private final CreditService credit;
    private final Clock clock;
    private final TransactionTemplate tx;

    BookingService(JdbcTemplate db, RoomService rooms, BookingQueries queries, AuditLog audit,
                   CreditService credit, Clock clock, PlatformTransactionManager manager) {
        this.db = db;
        this.rooms = rooms;
        this.queries = queries;
        this.audit = audit;
        this.credit = credit;
        this.clock = clock;
        this.tx = new TransactionTemplate(manager);
        this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    public Detail create(Actor actor, Request input) {
        return perform(actor, "CREATE", "ROOM", input.roomId(), creditScore -> {
            String requestId = input.requestId() == null ? UUID.randomUUID().toString() : input.requestId();
            String subject = input.subject().strip();
            var original = queries.byRequest(actor.id(), requestId);
            if (original.isPresent()) {
                var booking = original.get();
                if (booking.roomId() == input.roomId() && booking.subject().equals(subject)
                        && booking.start().equals(input.start()) && booking.end().equals(input.end())
                        && booking.attendees() == input.attendees()
                        && queries.requiredEquipment(booking.id()).equals(input.required())) return booking;
                throw new ApiError(HttpStatus.CONFLICT, "REQUEST_CONFLICT", "请求编号已用于其他预订信息，请重新确认");
            }
            if (!Rules.canBookWithCredit(creditScore)) {
                throw new ApiError(HttpStatus.FORBIDDEN, "CREDIT_RESTRICTED",
                        "当前信用分 " + creditScore + " 分，低于 " + Rules.CREDIT_THRESHOLD + " 分暂限制发起新预订，请联系管理员恢复");
            }
            // 即使该房间还没有预订，房间行也存在。先锁房间再读冲突，避免两个请求同时读到空集。
            var room = rooms.find(input.roomId(), true);
            var now = LocalDateTime.now(clock);
            Rules.validate(input.start(), input.end(), input.attendees(), now);
            if (!room.enabled() || room.capacity() < input.attendees()
                    || !room.equipment().containsAll(input.required())) {
                throw ApiError.invalid("会议室已停用、容量不足或设备不满足要求");
            }
            boolean occupied = !db.queryForList("""
                    SELECT id FROM booking WHERE room_id=? AND status IN ('BOOKED','CHECKED_IN')
                    AND start_at<? AND end_at>? LIMIT 1 FOR UPDATE
                    """, Long.class, room.id(), Rules.utc(input.end()), Rules.utc(input.start())).isEmpty();
            if (occupied) {
                var alternatives = rooms.available(input.start(), input.end(), input.attendees(),
                        input.required(), true).stream().filter(c -> c.room().id() != room.id()).toList();
                throw new ApiError(HttpStatus.CONFLICT, "TIME_CONFLICT",
                        alternatives.isEmpty() ? "时段已占用，暂无匹配房间，请调整条件" : "时段已占用，请重新确认其他房间",
                        alternatives);
            }
            var key = new GeneratedKeyHolder();
            var storedNow = Rules.utc(now);
            db.update(connection -> {
                var stmt = connection.prepareStatement("""
                        INSERT INTO booking(user_id, room_id, request_key, subject, start_at, end_at, attendee_count,
                            check_in_opens_at, check_in_deadline_at, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """, Statement.RETURN_GENERATED_KEYS);
                stmt.setLong(1, actor.id());
                stmt.setLong(2, room.id());
                stmt.setString(3, requestId);
                stmt.setString(4, subject);
                stmt.setObject(5, Rules.utc(input.start()));
                stmt.setObject(6, Rules.utc(input.end()));
                stmt.setInt(7, input.attendees());
                stmt.setObject(8, Rules.utc(input.start().minusMinutes(Rules.EARLY_MINUTES)));
                stmt.setObject(9, Rules.utc(input.start().plusMinutes(Rules.GRACE_MINUTES)));
                stmt.setObject(10, storedNow);
                stmt.setObject(11, storedNow);
                return stmt;
            }, key);
            long id = key.getKey().longValue();
            for (long equipmentId : rooms.requiredEquipmentIds(room.id(), input.required())) {
                db.update("INSERT INTO booking_equipment(booking_id, equipment_id) VALUES (?,?)", id, equipmentId);
            }
            audit.record(actor.id(), "CREATE", "BOOKING", id, true, null);
            return queries.detail(actor.id(), id);
        });
    }

    public void cancel(Actor actor, long id, boolean admin, String reason) {
        String action = admin ? "ADMIN_CANCEL" : "CANCEL";
        perform(actor, action, "BOOKING", id, creditScore -> {
            if (admin && !actor.isAdmin()) throw ApiError.forbidden();
            if (reason == null || reason.isBlank() || reason.length() > 255) {
                throw ApiError.invalid("请填写取消原因，最多 255 字");
            }
            var booking = lock(id, actor, admin);
            var now = LocalDateTime.now(clock);
            if (!Rules.canCancel(booking.status(), booking.start(), now)) {
                throw new ApiError(HttpStatus.CONFLICT, "CANNOT_CANCEL", "只能在开始前取消未签到的有效预订");
            }
            LocalDateTime utcNow = Rules.utc(now);
            db.update("""
                    UPDATE booking SET status='CANCELLED', cancelled_at=?, cancelled_by=?, status_reason=?, updated_at=?
                    WHERE id=?
                    """, utcNow, actor.id(), reason, utcNow, id);
            if (!admin && Rules.isLateCancel(booking.start(), now)) {
                credit.recordInTx(booking.userId(), id, null, "LATE_CANCEL", Rules.PENALTY_LATE_CANCEL,
                        "距开会不足 30 分钟临近取消（#" + id + "）", utcNow);
            }
            audit.record(actor.id(), action, "BOOKING", id, true, reason);
            return null;
        });
    }

    public Detail checkIn(Actor actor, long id) {
        return perform(actor, "CHECK_IN", "BOOKING", id, creditScore -> {
            var booking = lock(id, actor, false);
            var now = LocalDateTime.now(clock);
            if (!Rules.canCheckIn(booking.status(), booking.checkInOpens(), booking.checkInDeadline(), now)) {
                throw new ApiError(HttpStatus.CONFLICT, "CANNOT_CHECK_IN", "当前状态或时间不允许签到");
            }
            LocalDateTime utcNow = Rules.utc(now);
            db.update("UPDATE booking SET status='CHECKED_IN', checked_in_at=?, updated_at=? WHERE id=?",
                    utcNow, utcNow, id);
            credit.recordInTx(booking.userId(), id, null, "CHECK_IN_REWARD", Rules.REWARD_CHECK_IN,
                    "按时签到奖励（#" + id + "）", utcNow);
            audit.record(actor.id(), "CHECK_IN", "BOOKING", id, true, null);
            return queries.detail(actor.id(), id);
        });
    }

    private Locked lock(long id, Actor actor, boolean admin) {
        var roomId = db.queryForList("SELECT room_id FROM booking WHERE id=? AND (? OR user_id=?)",
                Long.class, id, admin, actor.id()).stream().findFirst().orElseThrow(() -> ApiError.missing("预订"));
        rooms.lock(roomId);
        var row = db.query("""
                SELECT user_id, start_at, status, check_in_opens_at, check_in_deadline_at FROM booking WHERE id=? FOR UPDATE
                """, (rs, n) -> new Locked(rs.getLong("user_id"), BookingQueries.local(rs, "start_at"),
                        Rules.storedStatus(rs.getString("status")), BookingQueries.local(rs, "check_in_opens_at"),
                        BookingQueries.local(rs, "check_in_deadline_at")), id).stream()
                .findFirst().orElseThrow(() -> ApiError.missing("预订"));
        if (!admin && row.userId() != actor.id()) throw ApiError.missing("预订");
        return row;
    }

    private <T> T perform(Actor actor, String action, String type, long target, IntFunction<T> operation) {
        try {
            return tx.execute(transaction -> {
                // 同一账号的重试先串行，再按账号、房间、预订的顺序取锁。
                var scores = db.queryForList("""
                        SELECT credit_score FROM sys_user WHERE id=? AND enabled=1 AND auth_version=?
                        AND role_id=(SELECT id FROM sys_role WHERE code=?) FOR UPDATE
                        """, Integer.class, actor.id(), actor.authVersion(), actor.role());
                if (scores.isEmpty()) throw Accounts.unauthorized();
                return operation.apply(scores.get(0));
            });
        } catch (ApiError rejected) {
            // 被拒绝的业务事务已经回滚，失败日志单独落库。
            audit.record(actor.id(), action, type, target, false, rejected.code);
            throw rejected;
        }
    }
}
