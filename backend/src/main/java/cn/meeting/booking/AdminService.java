package cn.meeting.booking;

import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.function.LongSupplier;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class AdminService {
    record NewUser(@NotNull @Pattern(regexp="[A-Za-z0-9_.-]{1,64}") String username,
                   @NotBlank @Size(max=80) String displayName,
                   @NotBlank @Size(min=6,max=72) String password,
                   @NotNull @Pattern(regexp="USER|ADMIN") String role) {}
    record Access(@NotNull @Pattern(regexp="USER|ADMIN") String role, @NotNull Boolean enabled) {}
    record RoomInput(@NotNull @Pattern(regexp="[A-Za-z0-9_.-]{1,32}") String roomNo,
                     @NotBlank @Size(max=100) String name, @NotBlank @Size(max=160) String location,
                     @Size(max=80) String building, @Min(-32768) @Max(32767) Integer floor,
                     @Positive @Max(65535) int capacity, @NotNull Boolean enabled,
                     @NotNull Set<@NotNull @Positive Long> equipmentIds) {}

    private final JdbcTemplate db;
    private final RoomService rooms;
    private final AuditLog audit;
    private final Clock clock;
    private final BCryptPasswordEncoder encoder;
    private final TransactionTemplate tx;

    AdminService(JdbcTemplate db, RoomService rooms, AuditLog audit, Clock clock,
                 BCryptPasswordEncoder encoder, PlatformTransactionManager manager) {
        this.db = db;
        this.rooms = rooms;
        this.audit = audit;
        this.clock = clock;
        this.encoder = encoder;
        tx = new TransactionTemplate(manager);
        tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    private LocalDateTime now() {
        return Rules.utc(LocalDateTime.now(clock));
    }

    private static ApiError conflict(String code, String reason) {
        return new ApiError(HttpStatus.CONFLICT, code, reason);
    }

    private long write(Actor actor, String action, String type, Long id, String summary, LongSupplier save) {
        try {
            return tx.execute(transaction -> {
                // 所有账号变更先串行锁 ADMIN 角色，避免两名管理员同时降级后无人管理。
                if (type.equals("USER")) {
                    db.queryForObject("SELECT id FROM sys_role WHERE code='ADMIN' FOR UPDATE", Long.class);
                }
                var current = db.queryForList("""
                        SELECT id FROM sys_user WHERE id=? AND enabled=1 AND auth_version=?
                        AND role_id=(SELECT id FROM sys_role WHERE code='ADMIN') FOR UPDATE
                        """, Long.class, actor.id(), actor.authVersion());
                if (current.isEmpty()) throw Accounts.unauthorized();
                long target = save.getAsLong();
                audit.record(actor.id(), action, type, target, true, summary);
                return target;
            });
        } catch (DuplicateKeyException duplicate) {
            audit.record(actor.id(), action, type, id, false, "DUPLICATE");
            throw conflict("DUPLICATE", type.equals("ROOM") ? "会议室编号已存在" : "登录名已存在");
        } catch (ApiError rejected) {
            audit.record(actor.id(), action, type, id, false, rejected.code);
            throw rejected;
        }
    }

    long createUser(Actor actor, NewUser input) {
        if (input.password().getBytes(StandardCharsets.UTF_8).length > 72)
            throw ApiError.invalid("密码的 UTF-8 长度不能超过 72 字节");
        String hash = encoder.encode(input.password());
        return write(actor, "CREATE_USER", "USER", null, input.role(), () -> {
            db.update("""
                    INSERT INTO sys_user(username, display_name, password_hash, role_id)
                    VALUES(?,?,?,(SELECT id FROM sys_role WHERE code=?))
                    """, input.username(), input.displayName().strip(), hash, input.role());
            // 事务内使用同一连接的自增编号，避免按最大编号查到其他请求。
            return db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        });
    }

    void updateUser(Actor actor, long id, Access input) {
        String summary = input.role() + (input.enabled() ? " · 启用" : " · 停用");
        write(actor, "UPDATE_USER", "USER", id, summary, () -> {
            var old = db.query("""
                    SELECT r.code,u.enabled FROM sys_user u JOIN sys_role r ON r.id=u.role_id
                    WHERE u.id=? FOR UPDATE
                    """, (rs,i) -> new Access(rs.getString(1),rs.getBoolean(2)), id).stream()
                    .findFirst().orElseThrow(() -> ApiError.missing("账号"));
            if (old.equals(input)) return id;
            if (old.enabled() && old.role().equals("ADMIN")) {
                int count = db.queryForObject("""
                        SELECT COUNT(*) FROM sys_user WHERE enabled=1
                        AND role_id=(SELECT id FROM sys_role WHERE code='ADMIN')
                        """, Integer.class);
                if (count <= 1) throw conflict("LAST_ADMIN", "至少要保留一名可用管理员");
            }
            if (!input.enabled()) {
                checkAffected(db.queryForList("""
                        SELECT id FROM booking WHERE user_id=? AND status IN ('BOOKED','CHECKED_IN')
                        AND end_at>? ORDER BY id
                        """, Long.class, id, now()));
            }
            db.update("""
                    UPDATE sys_user SET role_id=(SELECT id FROM sys_role WHERE code=?),
                    enabled=?, auth_version=auth_version+1, updated_at=? WHERE id=?
                    """, input.role(), input.enabled(), now(), id);
            return id;
        });
    }

    long saveRoom(Actor actor, Long id, RoomInput input) {
        String summary = input.roomNo() + " · " + input.capacity() + " 座 · "
                + input.equipmentIds().size() + " 类设备 · " + (input.enabled() ? "启用" : "停用");
        return write(actor, id == null ? "CREATE_ROOM" : "UPDATE_ROOM", "ROOM", id, summary, () -> {
            long roomId;
            String building = input.building() == null ? null : input.building().strip();
            if (id == null) {
                db.update("""
                        INSERT INTO meeting_room(room_code,name,location,building,floor,capacity,enabled)
                        VALUES (?,?,?,?,?,?,?)
                        """, input.roomNo(), input.name().strip(), input.location().strip(), building,
                        input.floor(), input.capacity(), input.enabled());
                roomId = db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
            } else {
                roomId = id;
                rooms.lock(id);
                // 与创建预订共用房间锁。只拦截座位不足、缺必需设备或停用影响的预订。
                var affected = new LinkedHashSet<Long>();
                db.query("""
                        SELECT b.id,b.attendee_count,be.equipment_id FROM booking b
                        LEFT JOIN booking_equipment be ON be.booking_id=b.id
                        WHERE b.room_id=? AND b.status IN ('BOOKED','CHECKED_IN') AND b.end_at>? ORDER BY b.id
                        """, rs -> {
                    Long device = rs.getObject(3, Long.class);
                    if (!input.enabled() || rs.getInt(2) > input.capacity()
                            || (device != null && !input.equipmentIds().contains(device))) {
                        affected.add(rs.getLong(1));
                    }
                }, id, now());
                checkAffected(affected);
                db.update("""
                        UPDATE meeting_room SET room_code=?, name=?, location=?, building=?, floor=?,
                        capacity=?, enabled=?, updated_at=? WHERE id=?
                        """, input.roomNo(), input.name().strip(), input.location().strip(), building,
                        input.floor(), input.capacity(), input.enabled(), now(), id);
            }
            // 增量维护对应关系，保留已配设备的原始数量。
            var existing = db.queryForList("SELECT equipment_id FROM room_equipment WHERE room_id=?",
                    Long.class, roomId);
            for (long device : existing) {
                if (!input.equipmentIds().contains(device)) {
                    db.update("DELETE FROM room_equipment WHERE room_id=? AND equipment_id=?", roomId, device);
                }
            }
            for (long device : input.equipmentIds()) {
                if (!existing.contains(device) && db.update("""
                        INSERT INTO room_equipment(room_id,equipment_id) SELECT ?,id FROM equipment WHERE id=?
                        """, roomId, device) != 1) throw ApiError.invalid("所选设备不存在");
            }
            return roomId;
        });
    }

    private void checkAffected(Collection<Long> ids) {
        if (!ids.isEmpty()) throw conflict("ACTIVE_BOOKINGS", "请先处理受影响的有效预订，编号 " + ids);
    }
}
