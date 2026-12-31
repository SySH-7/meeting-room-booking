# V1.0 数据库初始化与对接

V1.0 沿用数据库分支的八张 MySQL 表，补充会话版本和实际取消人。账号、会议室和预订是核心数据，日历、推荐和统计都可以从这些表查询。

## 初始化

在仓库根目录执行。脚本使用 MySQL 8.0.16 及以上版本，表引擎为 InnoDB，字符集为 `utf8mb4`。

```sh
mysql -u root -p -e 'CREATE DATABASE IF NOT EXISTS meeting_room_booking CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking < database/schema.sql
```

`schema.sql` 建表并初始化 `USER`、`ADMIN` 两个角色。V1.0 Spring Boot 使用 `DB_URL`、`DB_USER` 和 `DB_PASSWORD`，默认库名为 `meeting_room_booking`。

已使用数据库初版八表的队友，在启动 V1.0 前对原库执行 [增量脚本](migrations/v1.0.sql)。它增加 `sys_user.auth_version` 和 `booking.cancelled_by`，保留已有记录，可重复执行。已有的早期取消记录保留原日志，取消人字段允许为空。

```sh
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking < database/migrations/v1.0.sql
```

演示时单独建立测试库。

```sh
mysql -u root -p -e 'CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo < database/schema.sql
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo < database/demo.sql
```

演示库有 `demo_admin`、`demo_alice`、`demo_bob` 三个虚构账号，V1.5 公开演示口令已简化为 **`123456`**。V1.5 兼容带 `{bcrypt}` 前缀的哈希和后端早期使用的原始 BCrypt 哈希，并为 `demo_bob` 预置 1 条超时未签到违约流水（初始信用分 80 分）。正式库由管理人员准备账号及密码哈希。已有 V1.0–V1.4 库升级 V1.5 可重复安全执行 [migration-v1.5-credit.sql](migration-v1.5-credit.sql)。[Spring Security 密码存储格式](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html)

首次导入以北京时间生成昨天和明天的预订。明天 14:00–16:00 的 `DEMO-10` 已预订，适合与空闲的 `DEMO-30` 一起演示 8 人且需要投影仪时的换房结果。昨天的三笔记录分别为已取消、已释放和已结束。重复导入沿用原有演示记录及日期。

## 表和关系

| 表 | 主要字段与用途 | 功能 |
| --- | --- | --- |
| `sys_role`、`sys_user` | 用户通过 `role_id` 属于一个角色。`username` 唯一且大小写等价，`display_name` 用于显示，`enabled` 用于账号启停，`auth_version` 用于撤销旧会话，`credit_score`（V1.5 新增，0–100 默认 100）用于信用积分与低分限订。 | FR-01、02、08、V1.5 |
| `meeting_room` | `room_code` 是唯一房间编号，`name`、`location`、`capacity`、`enabled` 用于列表、详情和维护，`building` 和 `floor` 支持楼宇筛选和位置展示。 | FR-03、07、12、13 |
| `equipment`、`room_equipment` | 设备字典以 `code` 标识类型。关联表以 `(room_id, equipment_id)` 为主键，记录各房间的设备及数量。 | FR-03、07、13 |
| `booking` | `room_id`、`user_id` 关联房间和申请人。`id` 是预订编号，`request_key` 在同一用户下唯一。`subject`、`attendee_count`、计划起止时间和 `status` 用于查询和占用判断。签到窗口、实际签到、取消、释放时间、`cancelled_by` 和 `status_reason` 记录状态、操作者和原因。 | FR-04、05、06、09、12–16 |
| `booking_equipment` | 保存每笔预订要求的设备类型。用 `(booking_id, equipment_id)` 主键去重，供重试校验和维护设备时查询受影响的预订。 | FR-04、07、13、14 |
| `operation_log` | `actor_user_id` 关联操作者，空值表示系统任务。`target_type` 和 `target_id` 定位预订、房间等对象，另存动作、结果、原因和时间。 | FR-10 |
| `credit_log`（V1.5 新增） | 记录每次信用积分变动与违约流水：`user_id`、`booking_id`、`operator_user_id`、`change_type`（`NO_SHOW`、`LATE_CANCEL`、`CHECK_IN_REWARD`、`ADMIN_ADJUST`）、`delta`、`balance_after`、`reason`、`occurred_at`。 | V1.5 信用违约 |

有符号 `BIGINT` 对应 Java `Long`，`SMALLINT UNSIGNED` 的容量和人数用 Java 整数，`enabled` 对应布尔值，预订状态用字符串枚举。登录名、房间编号和设备代码用 ASCII，显示名和主题支持中文。账号和房间可停用，外键保护预订引用。账号禁用、改密或变更角色时需在同一条更新中将 `auth_version` 加一。

所有时间列统一存 UTC 的 `DATETIME(3)`。Java 写入前明确转换为 UTC 的 `LocalDateTime`，读出按 UTC 解释。界面和统计日期按 `Asia/Shanghai` 展示和分组。比如 `2026-12-28T14:00:00+08:00` 入库为 `2026-12-28 06:00:00.000`。状态变更时由写操作同步更新 `updated_at`。

## 预约、并发与重复提交

我采用左闭右开的计划时段。09:00–10:00 和 10:00–11:00 可以相邻，09:30–10:30 会与前两段重叠。日历和推荐沿用以下查询的 `WHERE` 条件，提交事务再执行锁定读复核。

```sql
SELECT id
FROM booking
WHERE room_id = :roomId AND status IN ('BOOKED', 'CHECKED_IN')
    AND start_at < :requestedEndUtc AND end_at > :requestedStartUtc
LIMIT 1 FOR UPDATE;
```

创建预订使用 `READ COMMITTED`，以下步骤在同一连接和事务执行。

1. 锁定申请人的 `sys_user` 行，复核启用状态、角色和会话版本。涉及多类记录的写入按账号、房间、预订的顺序取锁。
2. 从登录身份取得 `user_id`，按 `(user_id, request_key)` 查重。前端用一次确认生成的 UUID，在双击和网络重试时沿用。若已存在且房间、主题、人数、起止时间和去重后的必需设备与规范化后的请求相同，返回原编号和当前状态。同键但内容不同，返回冲突。用户换房后重新确认时生成新键。
3. 新请求锁住 `meeting_room` 主键行，即使该时段还没有预订也能取锁。随后读服务端时钟，复核房间启用、容量、必需设备、起止时间和开放规则，再用上面的锁定读查重叠。冲突响应可附带其他候选房间。成功时写入预订、必需设备关联和成功日志，一起提交。

唯一键约束的是重复请求，重叠区间由房间行锁和事务内复核共同控制。取消、签到、自动释放和结束也使用房间行锁。客户端遇到可重试的服务异常时沿用原请求键。[MySQL InnoDB 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)

## 签到、释放与历史记录

`BOOKED` 表示已预订，可转为 `CHECKED_IN`、`CANCELLED` 或 `RELEASED`。`CHECKED_IN` 到期后转为 `COMPLETED`。基础流程可以把签到窗口两列都留空，会议到期后从 `BOOKED` 转为 `COMPLETED`。我用单笔记录保存签到窗口，便于规则调整后按各自的截止时间处理。

| 操作 | 持锁后复核和更新 |
| --- | --- |
| 取消 | 本人或管理员操作，`status = 'BOOKED'` 且当前时间早于 `start_at`。更新 `CANCELLED`、`cancelled_at` 和原因。管理员代取消需填写原因。 |
| 签到 | 只允许本人操作。`status = 'BOOKED'`，且当前时间在 `[check_in_opens_at, check_in_deadline_at)` 内。更新 `CHECKED_IN` 和 `checked_in_at`。 |
| 自动释放 | 定时任务扫描截止的 `BOOKED` 记录。逐笔取锁复查 `check_in_deadline_at <= 当前时间`，更新 `RELEASED`、`released_at` 和原因。日志操作者留空。 |
| 结束 | 会议达到 `end_at` 后，已签到的记录或无签到窗口的有效预订可更新为 `COMPLETED`。有签到窗口且逾期未签到的记录由释放任务处理。 |

取消和签到在房间与预订行锁内读取服务端时钟并复核状态。调度任务每 30 秒扫描，按房间锁和条件更新处理到期记录，影响 1 行才写成功日志。调度延迟时，日历和提交均以实际释放提交为准。`released_at` 记录实际处理时刻，原计划起止时间保留。

成功日志记录操作代码、对象和必要原因。业务失败如需记录，在回滚后单独写失败日志。日志和日历接口按服务端权限控制字段，接受并记录结构化的原因摘要。日志内容限于业务追溯信息，日历对其他用户只返回占用时段。

## 查询与后台管理

- **日历和推荐**　按日期边界查重叠时段。推荐先筛选启用状态、人数、全程无占用和全部必需设备。对去重后的设备 ID 可用关联表的匹配数与所需数相等来检查齐全。首版建议按 `capacity`、`room_code` 排序，取前 3 个。
- **后台管理**　管理员用 `booking.id` 关联 `operation_log` 中 `target_type = 'BOOKING'` 的记录。受保护请求重新校验账号启用状态和权限。影响可用管理员数的操作建议先锁 `ADMIN` 角色行，再在事务内复查人数，至少留一个可用管理员。调整房间配备时，可用 `booking_equipment` 检查受影响的有效预订。
- **统计**　按计划开始日期划分范围，将北京时间起始日零点和结束日次日零点换成 UTC 边界。需要按房间查看时追加 `AND room_id = :roomId`，图表按房间分组。释放分钟累计实际释放至原计划结束的非负时长。

```sql
SELECT COUNT(*) AS booking_count,
       COUNT(CASE WHEN status = 'CANCELLED' THEN 1 END) AS cancelled_count,
       COUNT(CASE WHEN status = 'RELEASED' THEN 1 END) AS released_count,
       COALESCE(SUM(CASE WHEN status = 'RELEASED'
           THEN GREATEST(TIMESTAMPDIFF(MICROSECOND, released_at, end_at), 0)
           ELSE 0 END), 0) / 60000000.0 AS released_minutes
FROM booking
WHERE start_at >= :fromUtc AND start_at < :toUtc;
```

以后如果加入周视图、周期预约、候补或审批，可以增加对应规则和记录，并沿用现有预订的时间范围与房间锁。

## 初版数据库验证记录

我在 macOS 26.7（Apple Silicon）用 MySQL Community Server 8.4.13 启动独立的本地实例，通过 `mysql` 客户端初始化，并分别用演示库和事务测试库检查。

- 从空库建成 8 张表。演示库导入 2 个角色、3 个账号、5 间房、4 笔预订和 7 条日志。重跑脚本后行数、编号和预订日期一致，三个演示账号的 bcrypt 哈希通过校验。
- 实测重复登录名、房间编号、请求键和设备关联会被拒绝。验证了外键、容量、人数、起止时间、状态及签到窗口约束。切换会话时区后，默认写入时间仍为 UTC。
- 按所述事务步骤开 30 个独立连接，用 30 个账号抢同一房间的同一时段，得到 1 笔成功、29 笔冲突、1 条有效记录和 1 条成功日志。另验证了区间相接、部分重叠、包含、不同房间、重复请求、设备条件变化和事务回滚。
- 验证了签到和释放的两种取锁先后、截止时刻、任务重跑、取消或释放后重订，以及推荐候选和统计明细。演示库昨天的统计为 3 笔预订、1 笔取消、1 笔未签到释放、105 分钟释放时长。空范围返回 0。

V1.0 的 Spring Boot、浏览器和迁移验证见[合并记录](../docs/v1.0-merge.md)。
