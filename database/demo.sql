-- 仅用于演示库。帐号、房间和会议均为虚构，已有演示行按业务键保留。
SET NAMES utf8mb4;
START TRANSACTION;

SET @demo_user_role = (SELECT id FROM sys_role WHERE code = 'USER');
SET @demo_admin_role = (SELECT id FROM sys_role WHERE code = 'ADMIN');

-- 这些哈希仅对应说明文档中的公开演示口令（123456），分别使用不同的盐。
INSERT INTO sys_user (role_id, username, display_name, password_hash)
VALUES
    (@demo_admin_role, 'demo_admin', '演示管理员', '{bcrypt}$2a$10$SZIox0n7qT1Otla.InL4ReEEygcXxZcsEST4sphfiSARDYIckEXpq'),
    (@demo_user_role, 'demo_alice', '演示用户甲', '{bcrypt}$2a$10$dG/boRECUtdf.38eOuwVQ.uyaU6VbdIXItsQ1lXbFvu7UaDrTYp.e'),
    (@demo_user_role, 'demo_bob', '演示用户乙', '{bcrypt}$2a$10$V2/QEnXDx8Gxb4d7S762Gu6Qgo4S3sapACXQoAMbz82Ye2Z69YL8u')
ON DUPLICATE KEY UPDATE
    password_hash = VALUES(password_hash),
    auth_version = auth_version + 1;

INSERT INTO meeting_room (room_code, name, location, building, floor, capacity, enabled)
VALUES
    ('DEMO-06', '六人讨论室', '教学楼一层', '教学楼', 1, 6, TRUE),
    ('DEMO-10', '十人会议室', '教学楼一层', '教学楼', 1, 10, TRUE),
    ('DEMO-12', '十二人讨论室', '综合楼二层', '综合楼', 2, 12, TRUE),
    ('DEMO-30', '三十人会议室', '综合楼二层', '综合楼', 2, 30, TRUE),
    ('DEMO-99', '暂停开放会议室', '教学楼三层', '教学楼', 3, 20, FALSE)
ON DUPLICATE KEY UPDATE id = meeting_room.id;

INSERT INTO equipment (code, name)
VALUES ('DEMO-PROJECTOR', '投影仪'), ('DEMO-WHITEBOARD', '白板')
ON DUPLICATE KEY UPDATE id = equipment.id;

INSERT INTO room_equipment (room_id, equipment_id)
SELECT r.id, e.id
FROM meeting_room AS r
JOIN equipment AS e
    ON (e.code = 'DEMO-PROJECTOR' AND r.room_code IN ('DEMO-06', 'DEMO-10', 'DEMO-30', 'DEMO-99'))
    OR (e.code = 'DEMO-WHITEBOARD' AND r.room_code IN ('DEMO-10', 'DEMO-12', 'DEMO-30'))
ON DUPLICATE KEY UPDATE quantity = room_equipment.quantity;

SET @demo_alice = (SELECT id FROM sys_user WHERE username = 'demo_alice');
SET @demo_bob = (SELECT id FROM sys_user WHERE username = 'demo_bob');
SET @demo_room_10 = (SELECT id FROM meeting_room WHERE room_code = 'DEMO-10');
SET @demo_room_30 = (SELECT id FROM meeting_room WHERE room_code = 'DEMO-30');

-- 以首次导入时的北京时间取昨天和明天，北京时间 14:00 对应 UTC 06:00。
SET @demo_today = DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR);
SET @demo_past = TIMESTAMP(@demo_today - INTERVAL 1 DAY, '06:00:00');
SET @demo_future = TIMESTAMP(@demo_today + INTERVAL 1 DAY, '06:00:00');

INSERT INTO booking (
    room_id, user_id, request_key, subject, attendee_count, start_at, end_at, status,
    check_in_opens_at, check_in_deadline_at, checked_in_at, cancelled_at, cancelled_by, released_at,
    status_reason, created_at, updated_at
)
VALUES
    (@demo_room_10, @demo_alice, 'demo-upcoming', '演示：待举行的讨论会', 8,
        @demo_future, @demo_future + INTERVAL 2 HOUR, 'BOOKED',
        @demo_future - INTERVAL 10 MINUTE, @demo_future + INTERVAL 15 MINUTE,
        NULL, NULL, NULL, NULL, NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)),
    (@demo_room_30, @demo_alice, 'demo-cancelled', '演示：已取消的讨论会', 12,
        @demo_past, @demo_past + INTERVAL 2 HOUR, 'CANCELLED',
        @demo_past - INTERVAL 10 MINUTE, @demo_past + INTERVAL 15 MINUTE,
        NULL, @demo_past - INTERVAL 1 HOUR, @demo_alice, NULL, '会议计划取消',
        @demo_past - INTERVAL 1 DAY, @demo_past - INTERVAL 1 HOUR),
    (@demo_room_10, @demo_bob, 'demo-released', '演示：超时未签到的讨论会', 8,
        @demo_past, @demo_past + INTERVAL 2 HOUR, 'RELEASED',
        @demo_past - INTERVAL 10 MINUTE, @demo_past + INTERVAL 15 MINUTE,
        NULL, NULL, NULL, @demo_past + INTERVAL 15 MINUTE, '未在签到截止前确认使用',
        @demo_past - INTERVAL 1 DAY, @demo_past + INTERVAL 15 MINUTE),
    (@demo_room_30, @demo_bob, 'demo-completed', '演示：签到后已结束的讨论会', 12,
        @demo_past, @demo_past + INTERVAL 2 HOUR, 'COMPLETED',
        @demo_past - INTERVAL 10 MINUTE, @demo_past + INTERVAL 15 MINUTE,
        @demo_past + INTERVAL 5 MINUTE, NULL, NULL, NULL, NULL,
        @demo_past - INTERVAL 1 DAY, @demo_past + INTERVAL 2 HOUR)
ON DUPLICATE KEY UPDATE id = booking.id;

INSERT INTO booking_equipment (booking_id, equipment_id)
SELECT b.id, e.id
FROM booking AS b
JOIN equipment AS e ON e.code = 'DEMO-PROJECTOR'
WHERE (b.user_id = @demo_alice AND b.request_key = 'demo-upcoming')
    OR (b.user_id = @demo_bob AND b.request_key = 'demo-released')
ON DUPLICATE KEY UPDATE booking_id = booking_equipment.booking_id;

-- 新数据沿用服务端日志代码。重跑时也识别初版已有的日志代码。
INSERT INTO operation_log (actor_user_id, action, target_type, target_id, result, reason, occurred_at)
WITH demo_bookings AS (
    SELECT id, user_id, status_reason, created_at, checked_in_at, cancelled_at, released_at
    FROM booking
    WHERE (user_id = @demo_alice AND request_key IN ('demo-upcoming', 'demo-cancelled'))
        OR (user_id = @demo_bob AND request_key IN ('demo-released', 'demo-completed'))
), demo_events AS (
    SELECT id, user_id AS actor, 'CREATE' AS action, 'CREATE_BOOKING' AS old_action,
        NULL AS reason, created_at AS occurred_at
    FROM demo_bookings
    UNION ALL
    SELECT id, user_id, 'CHECK_IN', 'CHECK_IN', NULL, checked_in_at FROM demo_bookings WHERE checked_in_at IS NOT NULL
    UNION ALL
    SELECT id, user_id, 'CANCEL', 'CANCEL_BOOKING', status_reason, cancelled_at FROM demo_bookings WHERE cancelled_at IS NOT NULL
    UNION ALL
    SELECT id, NULL, 'RELEASE', 'AUTO_RELEASE', status_reason, released_at FROM demo_bookings WHERE released_at IS NOT NULL
)
SELECT e.actor, e.action, 'BOOKING', e.id, 'SUCCESS', e.reason, e.occurred_at
FROM demo_events AS e
WHERE NOT EXISTS (
    SELECT 1
    FROM operation_log AS l
    WHERE l.target_type = 'BOOKING' AND l.target_id = e.id AND l.action IN (e.action, e.old_action) AND l.result = 'SUCCESS'
);

-- 为演示用户乙的超时未签到演示记录补齐对应违约扣分流水（幂等，仅首次导入写入）。
SET @demo_bob_released_id = (
    SELECT id FROM booking WHERE user_id = @demo_bob AND request_key = 'demo-released' LIMIT 1
);
SET @demo_bob_released_at = (
    SELECT released_at FROM booking WHERE id = @demo_bob_released_id
);

UPDATE sys_user
SET credit_score = 80
WHERE id = @demo_bob
  AND @demo_bob_released_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM credit_log WHERE user_id = @demo_bob);

INSERT INTO credit_log (user_id, booking_id, operator_user_id, change_type, delta, balance_after, reason, occurred_at)
SELECT @demo_bob, @demo_bob_released_id, NULL, 'NO_SHOW', -20, 80, '超时未签到自动释放（演示记录）', @demo_bob_released_at
FROM DUAL
WHERE @demo_bob_released_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM credit_log WHERE user_id = @demo_bob AND booking_id = @demo_bob_released_id AND change_type = 'NO_SHOW'
  );

COMMIT;
