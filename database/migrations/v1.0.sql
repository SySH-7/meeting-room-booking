-- 在数据库初版的八表库中执行。新增会话版本和取消人，保留原有账号与预订。
SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'sys_user' AND column_name = 'auth_version'),
    'DO 0',
    'ALTER TABLE sys_user ADD COLUMN auth_version BIGINT NOT NULL DEFAULT 0 COMMENT ''禁用、改密或变更角色时递增，使旧会话失效'' AFTER enabled'
);
PREPARE migrate_column FROM @migration_sql;
EXECUTE migrate_column;
DEALLOCATE PREPARE migrate_column;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'booking' AND column_name = 'cancelled_by'),
    'DO 0',
    'ALTER TABLE booking ADD COLUMN cancelled_by BIGINT NULL COMMENT ''实际取消人，早期记录可能为空'' AFTER cancelled_at,
         ADD KEY idx_booking_cancelled_by (cancelled_by),
         ADD CONSTRAINT fk_booking_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES sys_user (id)'
);
PREPARE migrate_column FROM @migration_sql;
EXECUTE migrate_column;
DEALLOCATE PREPARE migrate_column;
