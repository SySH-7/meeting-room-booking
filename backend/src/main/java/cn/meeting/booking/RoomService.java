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
                       List<String> equipment, boolean enabled, String building, Integer floor) {}
    public record Choice(Room room, int spareSeats, String reason) {}
    record Slot(LocalDateTime start, LocalDateTime end, String state) {}
    record Day(Room room, List<Slot> slots) {}
    private record Occupied(long roomId, LocalDateTime start, LocalDateTime end) {}

    private static final String ROOMS = """
            SELECT r.*, COALESCE((SELECT JSON_ARRAYAGG(e.name) FROM room_equipment re
                JOIN equipment e ON e.id=re.equipment_id WHERE re.room_id=r.id), JSON_ARRAY()) AS equipment
            FROM meeting_room r
            """;
    private final JdbcTemplate db;
    private final Clock clock;
    private final RowMapper<Room> mapper;

    RoomService(JdbcTemplate db, Clock clock, ObjectMapper json) {
        this.db = db;
        this.clock = clock;
        mapper = (rs, n) -> {
            try {
                List<String> devices = json.readValue(rs.getString("equipment"), new TypeReference<>() {});
                return new Room(rs.getLong("id"), rs.getString("room_code"), rs.getString("name"),
                        rs.getString("location"), rs.getInt("capacity"), devices, rs.getBoolean("enabled"),
                        rs.getString("building"), rs.getObject("floor", Integer.class));
            } catch (JsonProcessingException ex) {
                throw new IllegalStateException("会议室设备应为 JSON 字符串数组", ex);
            }
        };
    }

    Room find(long id, boolean lock) {
        if (lock) lock(id);
        String sql = ROOMS + " WHERE r.id=?";
        return db.query(sql, mapper, id).stream().findFirst().orElseThrow(() -> ApiError.missing("会议室"));
    }

    void lock(long id) {
        if (db.queryForList("SELECT id FROM meeting_room WHERE id=? FOR UPDATE", Long.class, id).isEmpty()) {
            throw ApiError.missing("会议室");
        }
    }

    List<Long> requiredEquipmentIds(long roomId, Set<String> required) {
        if (required.isEmpty()) return List.of();
        Map<String, Long> ids = new HashMap<>();
        db.query("""
                SELECT e.id, e.name FROM room_equipment re JOIN equipment e ON e.id=re.equipment_id
                WHERE re.room_id=? ORDER BY e.id
                """, rs -> { ids.putIfAbsent(rs.getString("name"), rs.getLong("id")); }, roomId);
        return required.stream().map(ids::get).toList();
    }

    List<Choice> available(LocalDateTime start, LocalDateTime end, int attendees, Set<String> equipment,
                           boolean topThree) {
        var choices = db.query(ROOMS + """
                WHERE r.enabled=1 AND r.capacity>=? AND NOT EXISTS (
                    SELECT 1 FROM booking b WHERE b.room_id=r.id
                      AND b.status IN ('BOOKED','CHECKED_IN') AND b.start_at<? AND b.end_at>?
                )
                ORDER BY r.capacity, r.room_code
                """, mapper, attendees, Rules.utc(end), Rules.utc(start)).stream()
                .filter(room -> room.equipment().containsAll(equipment))
                .map(room -> new Choice(room, room.capacity() - attendees,
                        "可坐 " + room.capacity() + " 人，余 " + (room.capacity() - attendees) + " 座"
                        + (equipment.isEmpty() ? "" : "，配有" + String.join("、", equipment))));
        return (topThree ? choices.limit(3) : choices).toList();
    }

    List<Room> all() {
        return db.query(ROOMS + " ORDER BY r.room_code", mapper);
    }

    List<Day> calendar(LocalDate date, Long roomId) {
        LocalDateTime now = LocalDateTime.now(clock);
        LocalDate day = date == null ? now.toLocalDate() : date;
        var rooms = roomId == null ? all()
                : List.of(find(roomId, false));
        var occupied = db.query("""
                SELECT room_id, start_at, end_at FROM booking
                WHERE status IN ('BOOKED','CHECKED_IN') AND end_at>? AND start_at<?
                """, (rs, n) -> new Occupied(rs.getLong(1), Rules.beijing(rs.getObject(2, LocalDateTime.class)),
                Rules.beijing(rs.getObject(3, LocalDateTime.class))), Rules.utc(day.atStartOfDay()),
                Rules.utc(day.plusDays(1).atStartOfDay()));
        Map<Long, List<Occupied>> taken = new HashMap<>();
        for (var booking : occupied) {
            taken.computeIfAbsent(booking.roomId(), key -> new ArrayList<>()).add(booking);
        }
        return rooms.stream().map(room -> {
            var slots = new ArrayList<Slot>();
            var reservations = taken.getOrDefault(room.id(), List.of());
            for (var t = day.atTime(Rules.OPEN); t.isBefore(day.atTime(Rules.CLOSE));
                    t = t.plusMinutes(Rules.SLOT_MINUTES)) {
                var start = t;
                var end = t.plusMinutes(Rules.SLOT_MINUTES);
                String state;
                if (!room.enabled()) state = "DISABLED";
                else if (reservations.stream().anyMatch(b -> b.start().isBefore(end) && b.end().isAfter(start))) {
                    state = "OCCUPIED";
                }
                else if (!t.isAfter(now)) state = "EXPIRED";
                else state = "FREE";
                slots.add(new Slot(start, end, state));
            }
            return new Day(room, slots);
        }).toList();
    }
}
