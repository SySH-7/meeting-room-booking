package cn.meeting.booking;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import cn.meeting.booking.Rules.Status;

@Repository
public class BookingQueries {
    public record Detail(long id, long roomId, String roomName, String subject,
                         LocalDateTime start, LocalDateTime end, int attendees, Status status,
                         LocalDateTime checkedInAt, LocalDateTime cancelledAt, LocalDateTime releasedAt,
                         String reason, boolean canCancel, boolean canCheckIn) {}

    private static final String SELECT = """
            SELECT b.*, r.name AS room_name FROM bookings b JOIN rooms r ON b.room_id=r.id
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
            var start = rs.getObject("start_at", LocalDateTime.class);
            var end = rs.getObject("end_at", LocalDateTime.class);
            var status = Rules.display(Status.valueOf(rs.getString("status")), end, now);
            return new Detail(rs.getLong("id"), rs.getLong("room_id"), rs.getString("room_name"),
                    rs.getString("subject"), start, end, rs.getInt("attendees"), status,
                    rs.getObject("checked_in_at", LocalDateTime.class),
                    rs.getObject("cancelled_at", LocalDateTime.class),
                    rs.getObject("released_at", LocalDateTime.class), rs.getString("reason"),
                    Rules.canCancel(status, start, now), Rules.canCheckIn(status, start, now));
        };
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
            params.add(date.atStartOfDay());
            params.add(date.plusDays(1).atStartOfDay());
        }
        sql.append(" ORDER BY b.start_at DESC, b.id DESC");
        return db.query(sql.toString(), mapper(LocalDateTime.now(clock)), params.toArray()).stream()
                .filter(item -> status == null || status == item.status()).toList();
    }
}
