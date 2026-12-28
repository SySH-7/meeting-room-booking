package cn.meeting.booking;

import java.util.List;
import org.springframework.http.HttpStatus;

public class ApiError extends RuntimeException {
    final HttpStatus status;
    final String code;
    final List<RoomService.Choice> alternatives;

    public ApiError(HttpStatus status, String code, String message) {
        this(status, code, message, List.of());
    }

    ApiError(HttpStatus status, String code, String message, List<RoomService.Choice> alternatives) {
        super(message);
        this.status = status;
        this.code = code;
        this.alternatives = alternatives;
    }

    static ApiError invalid(String message) {
        return new ApiError(HttpStatus.BAD_REQUEST, "INVALID_INPUT", message);
    }

    static ApiError forbidden() {
        return new ApiError(HttpStatus.FORBIDDEN, "FORBIDDEN", "无权执行此操作");
    }

    static ApiError missing(String object) {
        return new ApiError(HttpStatus.NOT_FOUND, "NOT_FOUND", object + "不存在");
    }
}
