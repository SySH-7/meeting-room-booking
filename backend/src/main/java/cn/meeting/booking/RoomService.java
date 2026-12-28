package cn.meeting.booking;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;

@Service
public class RoomService {
    public record Room(long id, String roomNo, String name, String location, int capacity,
                       List<String> equipment, boolean enabled) {}
    public record Choice(Room room, int spareSeats, String reason) {}
    record Slot(LocalDateTime start, LocalDateTime end, String state) {}
    record Day(Room room, List<Slot> slots) {}
    private record Occupied(long roomId, LocalDateTime start, LocalDateTime end) {}

    private final JdbcTemplate db;
    private final Clock clock;
    private final RowMapper<Room> mapper;

    RoomService(JdbcTemplate db, Clock clock, ObjectMapper json) {
        this.db = db;
        this.clock = clock;
        mapper = (rs, n) -> {
            try {
                List<String> devices = json.readValue(rs.getString("equipment"), new TypeReference<>() {});
                return new Room(rs.getLong("id"), rs.getString("room_no"), rs.getString("name"),
                        rs.getString("location"), rs.getInt("capacity"), devices, rs.getBoolean("enabled"));
            } catch (JsonProcessingException ex) {
                throw new IllegalStateException("会议室设备应为 JSON 字符串数组", ex);
            }
        };
    }

    Room find(long id, boolean lock) {
        String sql = "SELECT * FROM rooms WHERE id=?" + (lock ? " FOR UPDATE" : "");
        return db.query(sql, mapper, id).stream().findFirst().orElseThrow(() -> ApiError.missing("会议室"));
    }

    List<Choice> available(LocalDateTime start, LocalDateTime end, int attendees, Set<String> equipment,
                           boolean topThree) {
        var choices = db.query("""
                SELECT r.* FROM rooms r
                WHERE r.enabled=1 AND r.capacity>=? AND NOT EXISTS (
                    SELECT 1 FROM bookings b WHERE b.room_id=r.id
                      AND b.status IN ('BOOKED','CHECKED_IN') AND b.start_at<? AND b.end_at>?
                )
                ORDER BY r.capacity, r.room_no
                """, mapper, attendees, end, start).stream()
                .filter(room -> room.equipment().containsAll(equipment))
                .map(room -> new Choice(room, room.capacity() - attendees,
                        "可坐 " + room.capacity() + " 人，余 " + (room.capacity() - attendees) + " 座"
                        + (equipment.isEmpty() ? "" : "，配有" + String.join("、", equipment))));
        return (topThree ? choices.limit(3) : choices).toList();
    }

    List<Day> calendar(LocalDate date, Long roomId) {
        LocalDateTime now = LocalDateTime.now(clock);
        LocalDate day = date == null ? now.toLocalDate() : date;
        var rooms = roomId == null ? db.query("SELECT * FROM rooms ORDER BY room_no", mapper)
                : List.of(find(roomId, false));
        var occupied = db.query("""
                SELECT room_id, start_at, end_at FROM bookings
                WHERE status IN ('BOOKED','CHECKED_IN') AND start_at>=? AND start_at<?
                """, (rs, n) -> new Occupied(rs.getLong(1), rs.getObject(2, LocalDateTime.class),
                rs.getObject(3, LocalDateTime.class)), day.atStartOfDay(), day.plusDays(1).atStartOfDay());
        Map<Long, Set<LocalDateTime>> taken = new HashMap<>();
        for (var booking : occupied) {
            var slots = taken.computeIfAbsent(booking.roomId(), key -> new HashSet<>());
            for (var t = booking.start(); t.isBefore(booking.end()); t = t.plusMinutes(Rules.SLOT_MINUTES)) {
                slots.add(t);
            }
        }
        return rooms.stream().map(room -> {
            var slots = new ArrayList<Slot>();
            for (var t = day.atTime(Rules.OPEN); t.isBefore(day.atTime(Rules.CLOSE));
                    t = t.plusMinutes(Rules.SLOT_MINUTES)) {
                String state;
                if (!room.enabled()) state = "DISABLED";
                else if (taken.getOrDefault(room.id(), Set.of()).contains(t)) state = "OCCUPIED";
                else if (!t.isAfter(now)) state = "EXPIRED";
                else state = "FREE";
                slots.add(new Slot(t, t.plusMinutes(Rules.SLOT_MINUTES), state));
            }
            return new Day(room, slots);
        }).toList();
    }
}
