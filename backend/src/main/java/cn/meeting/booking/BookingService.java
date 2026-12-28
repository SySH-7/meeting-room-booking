package cn.meeting.booking;

import java.sql.Statement;
import java.time.*;
import java.util.Set;
import java.util.function.Supplier;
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
                          @Positive int attendees, @Size(max=32) Set<@NotBlank @Size(max=64) String> equipment) {
        Set<String> required() {
            return equipment == null ? Set.of() : equipment;
        }
    }
    private record Locked(long userId, LocalDateTime start, Status status) {}

    private final JdbcTemplate db;
    private final RoomService rooms;
    private final BookingQueries queries;
    private final AuditLog audit;
    private final Clock clock;
    private final TransactionTemplate tx;

    BookingService(JdbcTemplate db, RoomService rooms, BookingQueries queries, AuditLog audit,
                   Clock clock, PlatformTransactionManager manager) {
        this.db = db;
        this.rooms = rooms;
        this.queries = queries;
        this.audit = audit;
        this.clock = clock;
        this.tx = new TransactionTemplate(manager);
        this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    public Detail create(Actor actor, Request input) {
        return perform(actor, "CREATE", "ROOM", input.roomId(), () -> {
            // 即使该房间还没有预订，房间行也存在。先锁房间再读冲突，避免两个请求同时读到空集。
            var room = rooms.find(input.roomId(), true);
            var now = LocalDateTime.now(clock);
            Rules.validate(input.start(), input.end(), input.attendees(), now);
            if (!room.enabled() || room.capacity() < input.attendees()
                    || !room.equipment().containsAll(input.required())) {
                throw ApiError.invalid("会议室已停用、容量不足或设备不满足要求");
            }
            boolean occupied = !db.queryForList("""
                    SELECT id FROM bookings WHERE room_id=? AND status IN ('BOOKED','CHECKED_IN')
                    AND start_at<? AND end_at>? LIMIT 1
                    """, Long.class, room.id(), input.end(), input.start()).isEmpty();
            if (occupied) {
                var alternatives = rooms.available(input.start(), input.end(), input.attendees(),
                        input.required(), true).stream().filter(c -> c.room().id() != room.id()).toList();
                throw new ApiError(HttpStatus.CONFLICT, "TIME_CONFLICT",
                        alternatives.isEmpty() ? "时段已占用，暂无匹配房间，请调整条件" : "时段已占用，请重新确认其他房间",
                        alternatives);
            }
            var key = new GeneratedKeyHolder();
            db.update(connection -> {
                var stmt = connection.prepareStatement("""
                        INSERT INTO bookings(user_id, room_id, subject, start_at, end_at, attendees, status, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, 'BOOKED', ?)
                        """, Statement.RETURN_GENERATED_KEYS);
                stmt.setLong(1, actor.id());
                stmt.setLong(2, room.id());
                stmt.setString(3, input.subject().strip());
                stmt.setObject(4, input.start());
                stmt.setObject(5, input.end());
                stmt.setInt(6, input.attendees());
                stmt.setObject(7, now);
                return stmt;
            }, key);
            long id = key.getKey().longValue();
            audit.record(actor.id(), "CREATE", "BOOKING", id, true, null);
            return queries.detail(actor.id(), id);
        });
    }

    public void cancel(Actor actor, long id, boolean admin, String reason) {
        String action = admin ? "ADMIN_CANCEL" : "CANCEL";
        perform(actor, action, "BOOKING", id, () -> {
            if (admin && !actor.isAdmin()) throw ApiError.forbidden();
            if (reason == null || reason.isBlank() || reason.length() > 255) {
                throw ApiError.invalid("请填写取消原因，最多 255 字");
            }
            var booking = lock(id, actor, admin);
            var now = LocalDateTime.now(clock);
            if (!Rules.canCancel(booking.status(), booking.start(), now)) {
                throw new ApiError(HttpStatus.CONFLICT, "CANNOT_CANCEL", "只能在开始前取消未签到的有效预订");
            }
            db.update("""
                    UPDATE bookings SET status='CANCELLED', cancelled_at=?, cancelled_by=?, reason=? WHERE id=?
                    """, now, actor.id(), reason, id);
            audit.record(actor.id(), action, "BOOKING", id, true, reason);
            return null;
        });
    }

    public Detail checkIn(Actor actor, long id) {
        return perform(actor, "CHECK_IN", "BOOKING", id, () -> {
            var booking = lock(id, actor, false);
            var now = LocalDateTime.now(clock);
            if (!Rules.canCheckIn(booking.status(), booking.start(), now)) {
                throw new ApiError(HttpStatus.CONFLICT, "CANNOT_CHECK_IN", "当前状态或时间不允许签到");
            }
            db.update("UPDATE bookings SET status='CHECKED_IN', checked_in_at=? WHERE id=?", now, id);
            audit.record(actor.id(), "CHECK_IN", "BOOKING", id, true, null);
            return queries.detail(actor.id(), id);
        });
    }

    private Locked lock(long id, Actor actor, boolean admin) {
        var row = db.query("SELECT user_id, start_at, status FROM bookings WHERE id=? FOR UPDATE",
                (rs, n) -> new Locked(rs.getLong(1), rs.getObject(2, LocalDateTime.class),
                        Status.valueOf(rs.getString(3))), id).stream()
                .findFirst().orElseThrow(() -> ApiError.missing("预订"));
        if (!admin && row.userId() != actor.id()) throw ApiError.missing("预订");
        return row;
    }

    private <T> T perform(Actor actor, String action, String type, long target, Supplier<T> operation) {
        try {
            return tx.execute(transaction -> {
                // 与管理员禁用用户、修改角色互斥，锁顺序为账号 → 房间或预订。
                var roles = db.queryForList("SELECT role FROM users WHERE id=? AND enabled=1 FOR SHARE",
                        String.class, actor.id());
                if (roles.isEmpty() || !actor.role().equals(roles.get(0))) throw Accounts.unauthorized();
                return operation.get();
            });
        } catch (ApiError rejected) {
            // 被拒绝的业务事务已经回滚，失败日志单独落库。
            audit.record(actor.id(), action, type, target, false, rejected.code);
            throw rejected;
        }
    }
}
