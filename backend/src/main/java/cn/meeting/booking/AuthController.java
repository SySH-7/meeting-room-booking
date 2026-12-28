package cn.meeting.booking;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
class AuthController {
    private final Accounts accounts;

    AuthController(Accounts accounts) {
        this.accounts = accounts;
    }

    record Credentials(@NotBlank @Size(max=64) String username, @NotBlank @Size(max=72) String password) {}

    @PostMapping("/login")
    Actor login(@RequestBody @Valid Credentials input, HttpServletRequest request) {
        var result = accounts.login(input.username().strip(), input.password());
        HttpSession previous = request.getSession(false);
        if (previous != null) {
            previous.invalidate();
        }
        request.getSession(true).setAttribute("user", result.session());
        return result.actor();
    }

    @GetMapping("/me")
    Actor me(@RequestAttribute Actor actor) {
        return actor;
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(HttpSession session) {
        session.invalidate();
    }
}
