package cn.meeting.booking;

import java.time.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import cn.meeting.booking.Rules.Status;

@Repository
public class BookingQueries {
    public record Detail(long id, long roomId, String roomName, String subject,
                         LocalDateTime start, LocalDateTime end, int attendees, Status status,
                         LocalDateTime checkInOpensAt, LocalDateTime checkInDeadlineAt,
                         LocalDateTime checkedInAt, LocalDateTime cancelledAt, LocalDateTime releasedAt,
                         String reason, boolean canCancel, boolean canCheckIn) {}

    private static final String SELECT = """
            SELECT b.*, r.name AS room_name FROM booking b JOIN meeting_room r ON b.room_id=r.id
            WHERE b.user_id=?
            """;
    private final JdbcTemplate db;
    private final Clock clock;

    BookingQueries(JdbcTemplate db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    private RowMapper<Detail> mapper(LocalDateTime now) {
        return (rs, n) -> {
            var start = local(rs, "start_at");
            var end = local(rs, "end_at");
            var opens = local(rs, "check_in_opens_at");
            var deadline = local(rs, "check_in_deadline_at");
            var status = Rules.display(Rules.storedStatus(rs.getString("status")), end, now);
            if (status == Status.BOOKED && deadline == null && !end.isAfter(now)) status = Status.ENDED;
            return new Detail(rs.getLong("id"), rs.getLong("room_id"), rs.getString("room_name"),
                    rs.getString("subject"), start, end, rs.getInt("attendee_count"), status, opens, deadline,
                    local(rs, "checked_in_at"), local(rs, "cancelled_at"), local(rs, "released_at"),
                    rs.getString("status_reason"), Rules.canCancel(status, start, now),
                    Rules.canCheckIn(status, opens, deadline, now));
        };
    }

    static LocalDateTime local(ResultSet row, String column) throws SQLException {
        return Rules.beijing(row.getObject(column, LocalDateTime.class));
    }

    Optional<Detail> byRequest(long userId, String requestId) {
        return db.query(SELECT + " AND b.request_key=?", mapper(LocalDateTime.now(clock)), userId, requestId)
                .stream().findFirst();
    }

    Set<String> requiredEquipment(long bookingId) {
        return Set.copyOf(db.queryForList("""
                SELECT e.name FROM booking_equipment be JOIN equipment e ON e.id=be.equipment_id
                WHERE be.booking_id=?
                """, String.class, bookingId));
    }

    Detail detail(long userId, long id) {
        return db.query(SELECT + " AND b.id=?", mapper(LocalDateTime.now(clock)), userId, id)
                .stream().findFirst().orElseThrow(() -> ApiError.missing("预订"));
    }

    List<Detail> mine(long userId, LocalDate date, Status status) {
        StringBuilder sql = new StringBuilder(SELECT);
        var params = new ArrayList<Object>();
        params.add(userId);
        if (date != null) {
            sql.append(" AND b.start_at>=? AND b.start_at<?");
            params.add(Rules.utc(date.atStartOfDay()));
            params.add(Rules.utc(date.plusDays(1).atStartOfDay()));
        }
        sql.append(" ORDER BY b.start_at DESC, b.id DESC");
        return db.query(sql.toString(), mapper(LocalDateTime.now(clock)), params.toArray()).stream()
                .filter(item -> status == null || status == item.status()).toList();
    }
}
