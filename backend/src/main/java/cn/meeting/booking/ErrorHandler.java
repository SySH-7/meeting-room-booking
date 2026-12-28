package cn.meeting.booking;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.beans.TypeMismatchException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.dao.DataAccessException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.MethodArgumentNotValidException;

@RestControllerAdvice
class ErrorHandler {
    record Problem(String code, String message, List<RoomService.Choice> alternatives) {}
    private static final Logger log = LoggerFactory.getLogger(ErrorHandler.class);

    @ExceptionHandler(ApiError.class)
    ResponseEntity<Problem> business(ApiError ex) {
        return ResponseEntity.status(ex.status).body(new Problem(ex.code, ex.getMessage(), ex.alternatives));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, TypeMismatchException.class,
            MethodArgumentNotValidException.class, HandlerMethodValidationException.class,
            ServletRequestBindingException.class})
    ResponseEntity<Problem> invalid() {
        return business(ApiError.invalid("请检查必填字段、类型、长度和日期时间格式"));
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Problem> unexpected(Exception ex) {
        if (ex instanceof ErrorResponse error) {
            return ResponseEntity.status(error.getStatusCode())
                    .body(new Problem("HTTP_ERROR", "请检查路径、请求方式和内容类型", List.of()));
        }
        // 不将 SQL、密码、请求体或服务端堆栈回传给浏览器。
        log.error("Request failed: {}", ex.getClass().getName());
        if (ex instanceof DataAccessException) {
            return ResponseEntity.status(503).body(new Problem("DB_ERROR", "数据库操作失败", List.of()));
        }
        return ResponseEntity.internalServerError().body(new Problem("INTERNAL_ERROR", "系统异常", List.of()));
    }
}
