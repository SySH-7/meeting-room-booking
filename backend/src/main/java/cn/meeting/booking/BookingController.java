package cn.meeting.booking;

import java.time.LocalDate;
import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class BookingController {
    private final BookingService bookings;
    private final BookingQueries queries;

    BookingController(BookingService bookings, BookingQueries queries) {
        this.bookings = bookings;
        this.queries = queries;
    }

    @PostMapping("/bookings")
    @ResponseStatus(HttpStatus.CREATED)
    BookingQueries.Detail create(@RequestAttribute Actor actor,
                                 @RequestBody @Valid BookingService.Request input) {
        return bookings.create(actor, input);
    }

    @GetMapping("/bookings")
    List<BookingQueries.Detail> mine(@RequestAttribute Actor actor,
                                    @RequestParam(required=false) LocalDate date,
                                    @RequestParam(required=false) Rules.Status status) {
        return queries.mine(actor.id(), date, status);
    }

    @GetMapping("/bookings/{id}")
    BookingQueries.Detail detail(@RequestAttribute Actor actor, @PathVariable long id) {
        return queries.detail(actor.id(), id);
    }

    @PostMapping("/bookings/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(@RequestAttribute Actor actor, @PathVariable long id) {
        bookings.cancel(actor, id, false, "本人取消");
    }

    record CancelReason(@NotBlank @Size(max=255) String reason) {}

    @PostMapping("/admin/bookings/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void adminCancel(@RequestAttribute Actor actor, @PathVariable long id,
                     @RequestBody @Valid CancelReason input) {
        bookings.cancel(actor, id, true, input.reason().strip());
    }

    @PostMapping("/bookings/{id}/check-in")
    BookingQueries.Detail checkIn(@RequestAttribute Actor actor, @PathVariable long id) {
        return bookings.checkIn(actor, id);
    }
}
