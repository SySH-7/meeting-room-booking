package cn.meeting.booking;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.http.HttpStatus;
import java.nio.charset.StandardCharsets;

@Service
class Accounts {
    record SessionUser(long id, long version) {}
    record Login(Actor actor, SessionUser session) {}
    private record Credential(Actor actor, String hash) {}

    private static final RowMapper<Actor> ACTOR = (rs, n) -> new Actor(rs.getLong("id"),
            rs.getString("username"), rs.getString("display_name"), rs.getString("code"),
            rs.getLong("auth_version"), rs.getInt("credit_score"));

    private final JdbcTemplate db;
    private final BCryptPasswordEncoder encoder;

    Accounts(JdbcTemplate db, BCryptPasswordEncoder encoder) {
        this.db = db;
        this.encoder = encoder;
    }

    Login login(String username, String password) {
        var user = db.query("""
                SELECT u.id, u.username, u.display_name, r.code, u.auth_version, u.credit_score, u.password_hash
                FROM sys_user u JOIN sys_role r ON r.id=u.role_id
                WHERE u.username=? AND u.enabled=1
                """, (rs, n) -> new Credential(ACTOR.mapRow(rs, n), rs.getString("password_hash")), username)
                .stream().findFirst();
        if (user.isEmpty() || password.getBytes(StandardCharsets.UTF_8).length > 72
                || !matches(password, user.get().hash())) {
            throw new ApiError(HttpStatus.UNAUTHORIZED, "LOGIN_FAILED", "账号或密码错误，或账号已停用");
        }
        Credential account = user.get();
        return new Login(account.actor(), new SessionUser(account.actor().id(), account.actor().authVersion()));
    }

    private boolean matches(String password, String hash) {
        // 支持数据库演示脚本的 {bcrypt} 标识，也可以读取后端早期生成的原始 BCrypt 哈希。
        String prefix = "{bcrypt}";
        return encoder.matches(password, hash.startsWith(prefix) ? hash.substring(prefix.length()) : hash);
    }

    Actor resolve(SessionUser user) {
        return db.query("""
                SELECT u.id, u.username, u.display_name, r.code, u.auth_version, u.credit_score
                FROM sys_user u JOIN sys_role r ON r.id=u.role_id
                WHERE u.id=? AND u.enabled=1 AND u.auth_version=?
                """, ACTOR,
                user.id(), user.version()).stream().findFirst().orElseThrow(Accounts::unauthorized);
    }

    static ApiError unauthorized() {
        return new ApiError(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "请重新登录");
    }
}
