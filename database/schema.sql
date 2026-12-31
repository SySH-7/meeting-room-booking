-- 在已选中的项目库执行。建表和内置角色可重复初始化，已有结构变更另写迁移。
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS sys_role (
    id BIGINT NOT NULL AUTO_INCREMENT,
    code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '权限代码，如 USER、ADMIN',
    name VARCHAR(50) NOT NULL COMMENT '界面显示的角色名称',
    PRIMARY KEY (id),
    UNIQUE KEY uk_role_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='系统角色';

CREATE TABLE IF NOT EXISTS sys_user (
    id BIGINT NOT NULL AUTO_INCREMENT,
    role_id BIGINT NOT NULL COMMENT '首版每个账号分配一个角色',
    username VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL COMMENT '登录名，唯一且不区分大小写',
    display_name VARCHAR(80) NOT NULL COMMENT '界面显示名称',
    password_hash VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '应用生成的密码哈希',
    enabled BOOLEAN NOT NULL DEFAULT TRUE COMMENT '1 启用，0 禁用',
    auth_version BIGINT NOT NULL DEFAULT 0 COMMENT '禁用、改密或变更角色时递增，使旧会话失效',
    credit_score SMALLINT NOT NULL DEFAULT 100 COMMENT '用户信用积分（0-100），低于 60 禁止发起新预订',
    created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
    updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)) COMMENT '最后一次变更，由写操作更新',
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_username (username),
    KEY idx_user_role_enabled (role_id, enabled),
    CONSTRAINT fk_user_role FOREIGN KEY (role_id) REFERENCES sys_role (id),
    CONSTRAINT ck_user_login_fields CHECK (CHAR_LENGTH(TRIM(username)) > 0 AND CHAR_LENGTH(TRIM(password_hash)) > 0),
    CONSTRAINT ck_user_enabled CHECK (enabled IN (0, 1)),
    CONSTRAINT ck_user_credit_score CHECK (credit_score BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='用户账号';

CREATE TABLE IF NOT EXISTS meeting_room (
    id BIGINT NOT NULL AUTO_INCREMENT,
    room_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL COMMENT '唯一房间编号，不区分大小写',
    name VARCHAR(100) NOT NULL,
    location VARCHAR(160) NOT NULL COMMENT '可直接展示的房间位置',
    building VARCHAR(80) NULL COMMENT '楼宇名称，用于筛选',
    floor SMALLINT NULL COMMENT '楼层，负数表示地下楼层',
    capacity SMALLINT UNSIGNED NOT NULL COMMENT '最多容纳人数',
    enabled BOOLEAN NOT NULL DEFAULT TRUE COMMENT '0 表示停用，新预订由服务端拒绝',
    created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
    updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)) COMMENT '最后一次变更，由写操作更新',
    PRIMARY KEY (id),
    UNIQUE KEY uk_room_code (room_code),
    KEY idx_room_enabled_capacity (enabled, capacity, room_code),
    CONSTRAINT ck_room_code CHECK (CHAR_LENGTH(TRIM(room_code)) > 0),
    CONSTRAINT ck_room_capacity CHECK (capacity > 0),
    CONSTRAINT ck_room_enabled CHECK (enabled IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='会议室';

CREATE TABLE IF NOT EXISTS equipment (
    id BIGINT NOT NULL AUTO_INCREMENT,
    code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '设备类型代码，如 PROJECTOR',
    name VARCHAR(80) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_equipment_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='设备类型字典';

CREATE TABLE IF NOT EXISTS room_equipment (
    room_id BIGINT NOT NULL,
    equipment_id BIGINT NOT NULL,
    quantity SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    PRIMARY KEY (room_id, equipment_id),
    KEY idx_room_equipment_equipment (equipment_id, room_id),
    CONSTRAINT fk_room_equipment_room FOREIGN KEY (room_id) REFERENCES meeting_room (id),
    CONSTRAINT fk_room_equipment_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id),
    CONSTRAINT ck_room_equipment_quantity CHECK (quantity > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='会议室设备配备';

CREATE TABLE IF NOT EXISTS booking (
    id BIGINT NOT NULL AUTO_INCREMENT COMMENT '预订编号',
    room_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL COMMENT '提交时从登录身份取得',
    request_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '同一用户一次创建请求的重试标识',
    subject VARCHAR(160) NOT NULL COMMENT '会议主题，仅本人和管理员可查看',
    attendee_count SMALLINT UNSIGNED NOT NULL,
    start_at DATETIME(3) NOT NULL COMMENT 'UTC 计划开始时刻，包含',
    end_at DATETIME(3) NOT NULL COMMENT 'UTC 计划结束时刻，不包含',
    status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'BOOKED' COMMENT '已预订、已签到、已取消、已释放、已结束',
    check_in_opens_at DATETIME(3) NULL COMMENT 'UTC 签到开放时刻，包含',
    check_in_deadline_at DATETIME(3) NULL COMMENT 'UTC 签到截止时刻，不包含；窗口为空代表未启用签到',
    checked_in_at DATETIME(3) NULL COMMENT 'UTC 实际签到时刻',
    cancelled_at DATETIME(3) NULL COMMENT 'UTC 用户或管理员取消时刻',
    cancelled_by BIGINT NULL COMMENT '实际取消人，早期记录可能为空',
    released_at DATETIME(3) NULL COMMENT 'UTC 未签到实际释放时刻，统计使用此值',
    status_reason VARCHAR(255) NULL COMMENT '取消或自动释放的原因',
    created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
    updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)) COMMENT '最后一次变更，由写操作更新',
    PRIMARY KEY (id),
    UNIQUE KEY uk_booking_user_request (user_id, request_key),
    -- 房间内的日历及冲突查询按计划时间检索，个人记录和全局统计走各自的时间索引。
    KEY idx_booking_room_start (room_id, start_at, end_at, status),
    KEY idx_booking_user_start (user_id, start_at),
    KEY idx_booking_start_room (start_at, room_id),
    KEY idx_booking_status_deadline (status, check_in_deadline_at),
    KEY idx_booking_status_end (status, end_at),
    KEY idx_booking_cancelled_by (cancelled_by),
    CONSTRAINT fk_booking_room FOREIGN KEY (room_id) REFERENCES meeting_room (id),
    CONSTRAINT fk_booking_user FOREIGN KEY (user_id) REFERENCES sys_user (id),
    CONSTRAINT fk_booking_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES sys_user (id),
    CONSTRAINT ck_booking_interval CHECK (start_at < end_at),
    CONSTRAINT ck_booking_attendee_count CHECK (attendee_count > 0),
    CONSTRAINT ck_booking_text CHECK (
        CHAR_LENGTH(TRIM(subject)) > 0 AND CHAR_LENGTH(request_key) > 0
        AND CHAR_LENGTH(request_key) = CHAR_LENGTH(TRIM(request_key))
    ),
    -- 按完整字面值对应 Java 枚举，尾部空格也参与校验。
    CONSTRAINT ck_booking_status CHECK (CAST(status AS BINARY) IN ('BOOKED', 'CHECKED_IN', 'CANCELLED', 'RELEASED', 'COMPLETED')),
    -- 每笔预订保存自己的签到窗口，后续调整规则时可以保留原窗口。
    CONSTRAINT ck_booking_window CHECK (
        (check_in_opens_at IS NULL AND check_in_deadline_at IS NULL)
        OR (check_in_opens_at IS NOT NULL AND check_in_deadline_at IS NOT NULL
            AND check_in_opens_at <= start_at AND check_in_deadline_at >= start_at
            AND check_in_opens_at < check_in_deadline_at AND check_in_deadline_at <= end_at)
    ),
    CONSTRAINT ck_booking_check_in_time CHECK (
        checked_in_at IS NULL
        OR (check_in_opens_at IS NOT NULL AND check_in_deadline_at IS NOT NULL
            AND checked_in_at >= check_in_opens_at AND checked_in_at < check_in_deadline_at)
    ),
    CONSTRAINT ck_booking_check_in_status CHECK (
        (status = 'CHECKED_IN' AND checked_in_at IS NOT NULL)
        OR (status = 'COMPLETED' AND (checked_in_at IS NOT NULL OR check_in_deadline_at IS NULL))
        OR (status IN ('BOOKED', 'CANCELLED', 'RELEASED') AND checked_in_at IS NULL)
    ),
    CONSTRAINT ck_booking_cancelled CHECK (
        (status = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_at < start_at)
        OR (status <> 'CANCELLED' AND cancelled_at IS NULL)
    ),
    CONSTRAINT ck_booking_released CHECK (
        (status = 'RELEASED' AND released_at IS NOT NULL AND check_in_deadline_at IS NOT NULL
            AND released_at >= check_in_deadline_at)
        OR (status <> 'RELEASED' AND released_at IS NULL)
    ),
    CONSTRAINT ck_booking_status_reason CHECK (
        (status IN ('CANCELLED', 'RELEASED') AND status_reason IS NOT NULL AND CHAR_LENGTH(TRIM(status_reason)) > 0)
        OR (status NOT IN ('CANCELLED', 'RELEASED') AND status_reason IS NULL)
    )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='预订及签到、取消和释放记录';

CREATE TABLE IF NOT EXISTS booking_equipment (
    booking_id BIGINT NOT NULL,
    equipment_id BIGINT NOT NULL COMMENT '下单时要求的设备类型，由服务端复核房间配备',
    PRIMARY KEY (booking_id, equipment_id),
    KEY idx_booking_equipment_equipment (equipment_id, booking_id),
    CONSTRAINT fk_booking_equipment_booking FOREIGN KEY (booking_id) REFERENCES booking (id),
    CONSTRAINT fk_booking_equipment_equipment FOREIGN KEY (equipment_id) REFERENCES equipment (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='预订时选定的必需设备';

CREATE TABLE IF NOT EXISTS operation_log (
    id BIGINT NOT NULL AUTO_INCREMENT,
    actor_user_id BIGINT NULL COMMENT '操作者，系统任务留空',
    action VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '操作代码，如 CREATE_BOOKING、AUTO_RELEASE',
    target_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '对象类型，如 BOOKING、ROOM、USER',
    target_id BIGINT NULL COMMENT '对象编号，创建失败且无对象时可为空',
    result VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'SUCCESS 成功，FAILURE 失败',
    reason VARCHAR(255) NULL COMMENT '原因摘要，避免写入密码、令牌或完整请求',
    occurred_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)) COMMENT 'UTC 操作时间',
    PRIMARY KEY (id),
    KEY idx_log_occurred (occurred_at),
    KEY idx_log_action_time (action, occurred_at),
    KEY idx_log_target_time (target_type, target_id, occurred_at),
    CONSTRAINT fk_log_actor FOREIGN KEY (actor_user_id) REFERENCES sys_user (id),
    CONSTRAINT ck_log_result CHECK (CAST(result AS BINARY) IN ('SUCCESS', 'FAILURE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理和预订操作日志';

CREATE TABLE IF NOT EXISTS credit_log (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL COMMENT '所属用户',
    booking_id BIGINT NULL COMMENT '关联预订，管理员手动调整时可为空',
    operator_user_id BIGINT NULL COMMENT '手动调整的操作管理员，系统自动奖惩留空',
    change_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'NO_SHOW 超时未签到、LATE_CANCEL 临近取消、CHECK_IN_REWARD 按时签到奖励、ADMIN_ADJUST 管理员调整',
    delta SMALLINT NOT NULL COMMENT '本次实际分值变化',
    balance_after SMALLINT NOT NULL COMMENT '变更后的信用积分（0-100）',
    reason VARCHAR(255) NOT NULL COMMENT '变动原因说明',
    occurred_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)) COMMENT 'UTC 发生时间',
    PRIMARY KEY (id),
    KEY idx_credit_user_time (user_id, occurred_at),
    KEY idx_credit_type_time (change_type, occurred_at),
    KEY idx_credit_occurred (occurred_at),
    CONSTRAINT fk_credit_user FOREIGN KEY (user_id) REFERENCES sys_user (id),
    CONSTRAINT fk_credit_booking FOREIGN KEY (booking_id) REFERENCES booking (id),
    CONSTRAINT fk_credit_operator FOREIGN KEY (operator_user_id) REFERENCES sys_user (id),
    CONSTRAINT ck_credit_type CHECK (CAST(change_type AS BINARY) IN ('NO_SHOW', 'LATE_CANCEL', 'CHECK_IN_REWARD', 'ADMIN_ADJUST')),
    CONSTRAINT ck_credit_balance CHECK (balance_after BETWEEN 0 AND 100),
    CONSTRAINT ck_credit_reason CHECK (CHAR_LENGTH(TRIM(reason)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='用户信用积分与违约变动记录';

INSERT INTO sys_role (code, name)
VALUES ('USER', '普通用户'), ('ADMIN', '管理员')
ON DUPLICATE KEY UPDATE name = sys_role.name;
