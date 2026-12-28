package cn.meeting.booking;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.http.HttpStatus;
import java.nio.charset.StandardCharsets;

@Service
class Accounts {
    record SessionUser(long id, long version) {}
    record Login(Actor actor, SessionUser session) {}
    private record Credential(Actor actor, long version, String hash) {}

    private final JdbcTemplate db;
    private final BCryptPasswordEncoder encoder;

    Accounts(JdbcTemplate db, BCryptPasswordEncoder encoder) {
        this.db = db;
        this.encoder = encoder;
    }

    Login login(String username, String password) {
        var user = db.query("""
                SELECT id, username, role, auth_version, password_hash FROM users
                WHERE username=? AND enabled=1
                """, (rs, n) -> new Credential(
                new Actor(rs.getLong(1), rs.getString(2), rs.getString(3)),
                rs.getLong(4), rs.getString(5)), username).stream().findFirst();
        if (user.isEmpty() || password.getBytes(StandardCharsets.UTF_8).length > 72
                || !encoder.matches(password, user.get().hash())) {
            throw new ApiError(HttpStatus.UNAUTHORIZED, "LOGIN_FAILED", "账号或密码错误，或账号已停用");
        }
        Credential account = user.get();
        return new Login(account.actor(), new SessionUser(account.actor().id(), account.version()));
    }

    Actor resolve(SessionUser user) {
        return db.query("""
                SELECT id, username, role FROM users WHERE id=? AND enabled=1 AND auth_version=?
                """, (rs, n) -> new Actor(rs.getLong(1), rs.getString(2), rs.getString(3)),
                user.id(), user.version()).stream().findFirst().orElseThrow(Accounts::unauthorized);
    }

    static ApiError unauthorized() {
        return new ApiError(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "请重新登录");
    }
}
