package cn.meeting.booking;

import java.time.LocalDateTime;
import java.time.LocalTime;

public final class Rules {
    private Rules() {}

    public static final LocalTime OPEN = LocalTime.of(8, 0);
    public static final LocalTime CLOSE = LocalTime.of(22, 0);
    public static final int SLOT_MINUTES = 30;
    public static final int EARLY_MINUTES = 10;
    public static final int GRACE_MINUTES = 15;

    public enum Status { BOOKED, CHECKED_IN, CANCELLED, RELEASED, ENDED }

    static void validate(LocalDateTime start, LocalDateTime end, int attendees, LocalDateTime now) {
        if (attendees < 1) {
            throw ApiError.invalid("参会人数必须为正整数");
        }
        if (start == null || end == null || !start.isBefore(end)
                || !start.toLocalDate().equals(end.toLocalDate())
                || start.toLocalTime().isBefore(OPEN) || end.toLocalTime().isAfter(CLOSE)
                || !aligned(start) || !aligned(end)) {
            throw ApiError.invalid("请选择同一天 08:00–22:00 内的完整半小时时段");
        }
        if (!start.isAfter(now)) {
            throw ApiError.invalid("不能预订已经开始的时段");
        }
    }

    private static boolean aligned(LocalDateTime time) {
        return time.getMinute() % SLOT_MINUTES == 0 && time.getSecond() == 0 && time.getNano() == 0;
    }

    public static Status display(Status stored, LocalDateTime end, LocalDateTime now) {
        if (stored == Status.CHECKED_IN && !end.isAfter(now)) {
            return Status.ENDED;
        }
        return stored;
    }

    public static boolean canCancel(Status status, LocalDateTime start, LocalDateTime now) {
        return status == Status.BOOKED && now.isBefore(start);
    }

    public static boolean canCheckIn(Status status, LocalDateTime start, LocalDateTime now) {
        return status == Status.BOOKED && !now.isBefore(start.minusMinutes(EARLY_MINUTES))
                && now.isBefore(start.plusMinutes(GRACE_MINUTES));
    }
}
