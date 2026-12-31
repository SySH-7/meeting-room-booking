-- V1.5 增量迁移脚本：为已有 V1.0–V1.4 数据库补充用户信用积分字段与信用违约流水表（可重复安全执行）。
SET NAMES utf8mb4;

SET @has_credit_col = (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'sys_user'
      AND column_name = 'credit_score'
);

SET @ddl_add_credit = IF(
    @has_credit_col = 0,
    'ALTER TABLE sys_user ADD COLUMN credit_score SMALLINT NOT NULL DEFAULT 100 COMMENT ''用户信用积分（0-100），低于 60 禁止发起新预订'' AFTER auth_version, ADD CONSTRAINT ck_user_credit_score CHECK (credit_score BETWEEN 0 AND 100)',
    'SELECT 1'
);

PREPARE stmt_add_credit FROM @ddl_add_credit;
EXECUTE stmt_add_credit;
DEALLOCATE PREPARE stmt_add_credit;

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
