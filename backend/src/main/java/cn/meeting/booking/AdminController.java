package cn.meeting.booking;

import java.time.*;
import java.util.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

// SessionConfig 统一保护 /api/admin/**。代取消继续使用 BookingController 的原接口。
@RestController
@RequestMapping("/api/admin")
class AdminController {
    private final JdbcTemplate db;
    private final Clock clock;
    private final BookingQueries queries;
    private final RoomService rooms;
    private final AdminService service;

    AdminController(JdbcTemplate db, Clock clock, BookingQueries queries, RoomService rooms, AdminService service) {
        this.db = db;
        this.clock = clock;
        this.queries = queries;
        this.rooms = rooms;
        this.service = service;
    }

    record User(long id, String username, String displayName, String role, boolean enabled,
                int creditScore, long violationCount) {}
    record Device(long id, String name) {}
    record Catalog(List<RoomService.Room> rooms, List<Device> devices, Map<Long, List<Long>> assignments) {}
    record Entry(BookingQueries.Detail booking, String username, String displayName, String cancelledBy) {}
    record Event(LocalDateTime time, String actor, String action, String targetType, Long targetId,
                 String result, String reason) {}
    record Counts(long roomId, long total, long cancelled, long released, long releasedMillis) {}

    @GetMapping("/users")
    List<User> users() {
        return db.query("""
                SELECT u.id, u.username, u.display_name, r.code, u.enabled, u.credit_score,
                       (SELECT COUNT(*) FROM credit_log c
                        WHERE c.user_id=u.id AND c.change_type IN ('NO_SHOW','LATE_CANCEL')) AS violations
                FROM sys_user u JOIN sys_role r ON r.id=u.role_id ORDER BY u.id
                """, (rs, i) -> new User(rs.getLong(1), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getBoolean(5), rs.getInt(6), rs.getLong(7)));
    }

    @PostMapping("/users")
    @ResponseStatus(HttpStatus.CREATED)
    long createUser(@RequestAttribute Actor actor, @Valid @RequestBody AdminService.NewUser input) {
        return service.createUser(actor, input);
    }

    @PutMapping("/users/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void updateUser(@RequestAttribute Actor actor, @PathVariable long id,
                    @Valid @RequestBody AdminService.Access input) {
        service.updateUser(actor, id, input);
    }

    @GetMapping("/rooms")
    Catalog catalog() {
        var devices = db.query("SELECT id, name FROM equipment ORDER BY id",
                (rs, i) -> new Device(rs.getLong(1), rs.getString(2)));
        var assignments = new HashMap<Long, List<Long>>();
        db.query("SELECT room_id, equipment_id FROM room_equipment", rs -> {
            assignments.computeIfAbsent(rs.getLong(1), key -> new ArrayList<>()).add(rs.getLong(2));
        });
        return new Catalog(rooms.all(), devices, assignments);
    }

    @PostMapping("/rooms")
    @ResponseStatus(HttpStatus.CREATED)
    long createRoom(@RequestAttribute Actor actor, @Valid @RequestBody AdminService.RoomInput input) {
        return service.saveRoom(actor, null, input);
    }

    @PutMapping("/rooms/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void updateRoom(@RequestAttribute Actor actor, @PathVariable long id,
                    @Valid @RequestBody AdminService.RoomInput input) {
        service.saveRoom(actor, id, input);
    }

    // 北京日期包含首尾两天。明细和看板都按计划开始时刻筛选。
    private record Range(LocalDateTime start, LocalDateTime end) {
        static Range of(LocalDate from, LocalDate to) {
            if (from.isAfter(to) || from.getYear() < 1001 || to.getYear() > 9998)
                throw ApiError.invalid("请选择有效日期范围，开始日不能晚于结束日");
            return new Range(Rules.utc(from.atStartOfDay()), Rules.utc(to.plusDays(1).atStartOfDay()));
        }
    }

    @GetMapping("/bookings")
    List<Entry> bookings(@RequestParam LocalDate from, @RequestParam LocalDate to,
                         @RequestParam(required=false) Long roomId,
                         @RequestParam(defaultValue="") String applicant,
                         @RequestParam(required=false) Rules.Status status) {
        var range = Range.of(from, to);
        var mapper = queries.mapper(LocalDateTime.now(clock));
        String term = applicant.strip();
        return db.query("""
                SELECT b.*, r.name AS room_name, u.username, u.display_name, c.username AS cancelled_by_name
                FROM booking b JOIN meeting_room r ON r.id=b.room_id JOIN sys_user u ON u.id=b.user_id
                LEFT JOIN sys_user c ON c.id=b.cancelled_by
                WHERE b.start_at>=? AND b.start_at<? AND (? IS NULL OR b.room_id=?)
                  AND (?='' OR LOCATE(?,CONVERT(u.username USING utf8mb4))>0 OR LOCATE(?,u.display_name)>0)
                ORDER BY b.start_at DESC, b.id DESC
                """, (rs, i) -> new Entry(mapper.mapRow(rs, i), rs.getString("username"),
                rs.getString("display_name"), rs.getString("cancelled_by_name")),
                range.start(), range.end(), roomId, roomId, term, term, term).stream()
                .filter(row -> status == null || row.booking().status() == status).toList();
    }

    @GetMapping("/stats")
    List<Counts> stats(@RequestParam LocalDate from, @RequestParam LocalDate to,
                       @RequestParam(required=false) Long roomId) {
        var range = Range.of(from, to);
        // LEFT JOIN 保留零预订房间。先累加毫秒，展示时再统一换算分钟。
        return db.query("""
                SELECT r.id, COUNT(b.id), COUNT(CASE WHEN b.status='CANCELLED' THEN 1 END),
                       COUNT(CASE WHEN b.status='RELEASED' THEN 1 END),
                       SUM(CASE WHEN b.status='RELEASED'
                           THEN GREATEST(TIMESTAMPDIFF(MICROSECOND,b.released_at,b.end_at),0) DIV 1000
                           ELSE 0 END)
                FROM meeting_room r LEFT JOIN booking b ON b.room_id=r.id AND b.start_at>=? AND b.start_at<?
                WHERE (? IS NULL OR r.id=?) GROUP BY r.id ORDER BY COUNT(b.id) DESC, r.room_code
                """, (rs, i) -> new Counts(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getLong(4), rs.getLong(5)),
                range.start(), range.end(), roomId, roomId);
    }

    @GetMapping("/logs")
    List<Event> logs(@RequestParam LocalDate from, @RequestParam LocalDate to,
                     @RequestParam(defaultValue="") String action, @RequestParam(required=false) Long bookingId) {
        var range = Range.of(from, to);
        return db.query("""
                SELECT l.*, u.username FROM operation_log l LEFT JOIN sys_user u ON u.id=l.actor_user_id
                WHERE l.occurred_at>=? AND l.occurred_at<? AND (?='' OR l.action=?)
                  AND (? IS NULL OR (l.target_type='BOOKING' AND l.target_id=?))
                ORDER BY l.occurred_at DESC, l.id DESC
                """, (rs, i) -> new Event(BookingQueries.local(rs,"occurred_at"), rs.getString("username"),
                rs.getString("action"), rs.getString("target_type"), rs.getObject("target_id", Long.class),
                rs.getString("result"), rs.getString("reason")),
                range.start(), range.end(), action, action, bookingId, bookingId);
    }
}
