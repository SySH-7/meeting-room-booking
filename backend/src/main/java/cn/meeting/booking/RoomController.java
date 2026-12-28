package cn.meeting.booking;

import java.time.*;
import java.util.*;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/rooms")
class RoomController {
    private final RoomService rooms;
    private final Clock clock;

    RoomController(RoomService rooms, Clock clock) {
        this.rooms = rooms;
        this.clock = clock;
    }

    record Search(List<RoomService.Choice> items, String message) {}

    @GetMapping
    Search search(@RequestParam LocalDateTime start, @RequestParam LocalDateTime end,
                  @RequestParam int attendees, @RequestParam(required=false) Set<String> equipment,
                  @RequestParam(defaultValue="false") boolean recommend) {
        Rules.validate(start, end, attendees, LocalDateTime.now(clock));
        var items = rooms.available(start, end, attendees, equipment == null ? Set.of() : equipment, recommend);
        return new Search(items, items.isEmpty() ? "没有匹配的会议室，请调整时间、人数或设备要求" : "");
    }

    @GetMapping("/calendar")
    List<RoomService.Day> calendar(@RequestParam(required=false) LocalDate date, HttpServletResponse response) {
        response.setHeader("X-Booking-Time", clock.instant().toString());
        return rooms.calendar(date, null);
    }

    @GetMapping("/{id}")
    RoomService.Day detail(@PathVariable long id, @RequestParam(required=false) LocalDate date) {
        return rooms.calendar(date, id).get(0);
    }
}
