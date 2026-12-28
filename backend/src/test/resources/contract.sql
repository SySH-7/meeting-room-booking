-- B/C 联调样例，仅在空的独立测试库执行。正式初始化、迁移与管理扩展由 C 维护。
CREATE TABLE users (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(60) NOT NULL,
    role ENUM('USER','ADMIN') NOT NULL DEFAULT 'USER',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    auth_version BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE rooms (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    room_no VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    location VARCHAR(200) NOT NULL,
    capacity INT NOT NULL CHECK (capacity > 0),
    equipment JSON NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (JSON_TYPE(equipment) = 'ARRAY')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE bookings (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    room_id BIGINT NOT NULL,
    subject VARCHAR(120) NOT NULL,
    start_at DATETIME NOT NULL,
    end_at DATETIME NOT NULL,
    attendees INT NOT NULL CHECK (attendees > 0),
    status ENUM('BOOKED','CHECKED_IN','CANCELLED','RELEASED') NOT NULL,
    created_at DATETIME(6) NOT NULL,
    checked_in_at DATETIME(6),
    cancelled_at DATETIME(6),
    cancelled_by BIGINT,
    released_at DATETIME(6),
    reason VARCHAR(255),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (room_id) REFERENCES rooms(id),
    FOREIGN KEY (cancelled_by) REFERENCES users(id),
    CHECK (start_at < end_at AND DATE(start_at) = DATE(end_at)),
    CHECK (TIME(start_at) >= '08:00:00' AND TIME(end_at) <= '22:00:00'),
    CHECK (MINUTE(start_at) IN (0,30) AND MINUTE(end_at) IN (0,30)
           AND SECOND(start_at) = 0 AND SECOND(end_at) = 0),
    CHECK ((status = 'CHECKED_IN') = (checked_in_at IS NOT NULL)),
    CHECK ((status = 'RELEASED') = (released_at IS NOT NULL)),
    CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL)),
    CHECK ((status = 'CANCELLED') = (cancelled_by IS NOT NULL)),
    INDEX ix_room_period (room_id, status, start_at, end_at),
    INDEX ix_owner_date (user_id, start_at),
    INDEX ix_release (status, start_at),
    INDEX ix_calendar (start_at, room_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE operation_logs (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    actor_id BIGINT,
    action VARCHAR(32) NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_id BIGINT,
    success BOOLEAN NOT NULL,
    reason VARCHAR(255),
    created_at DATETIME(6) NOT NULL,
    FOREIGN KEY (actor_id) REFERENCES users(id),
    INDEX ix_log_target (target_type, target_id, created_at),
    INDEX ix_log_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
