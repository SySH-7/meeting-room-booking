# 数据库初版

我按功能清单的 FR-01 至 FR-16 建立 MySQL 表结构。账号、会议室和预约是核心数据，日历、推荐和统计可以从这些表查询。下文的事务步骤和规则建议供我与游明伟对接 Spring Boot 时核对。

## 初始化

在仓库根目录执行。脚本使用 MySQL 8.0.16 及以上版本，表引擎为 InnoDB，字符集为 `utf8mb4`。

```sh
mysql -u root -p -e 'CREATE DATABASE IF NOT EXISTS meeting_room_booking CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking < database/schema.sql
```

`schema.sql` 建表并初始化 `USER`、`ADMIN` 两个角色。重复执行会保留已有数据和表结构，后续对已使用的库修改字段时另写迁移。Spring Boot 使用独立的应用数据库账号，通过 `SPRING_DATASOURCE_URL`、`SPRING_DATASOURCE_USERNAME` 和 `SPRING_DATASOURCE_PASSWORD` 或本地配置读取连接信息。如果采用 JPA，将 `ddl-auto` 设为 `validate`。

演示时单独建立测试库。

```sh
mysql -u root -p -e 'CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo < database/schema.sql
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo < database/demo.sql
```

演示库有 `demo_admin`、`demo_alice`、`demo_bob` 三个虚构账号，公开演示口令为 `mrb-demo-local`。库内保存带 `{bcrypt}` 前缀的哈希，Spring Security 接入时可用 `PasswordEncoderFactories.createDelegatingPasswordEncoder()` 校验。正式库由应用初始化管理员和密码哈希。[Spring Security 密码存储格式](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html)

首次导入以北京时间生成昨天和明天的预订。明天 14:00–16:00 的 `DEMO-10` 已预订，适合与空闲的 `DEMO-30` 一起演示 8 人且需要投影仪时的换房结果。昨天的三笔记录分别为已取消、已释放和已结束。重复导入沿用原有演示记录及日期。

## 表和关系

| 表 | 主要字段与用途 | 功能 |
| --- | --- | --- |
| `sys_role`、`sys_user` | 用户通过 `role_id` 属于一个角色。`username` 唯一且大小写等价，`display_name` 用于显示，`enabled` 用于账号启停。 | FR-01、02、08 |
| `meeting_room` | `room_code` 是唯一房间编号，`name`、`location`、`capacity`、`enabled` 用于列表、详情和维护，`building` 和 `floor` 支持楼宇筛选和位置展示。 | FR-03、07、12、13 |
| `equipment`、`room_equipment` | 设备字典以 `code` 标识类型。关联表以 `(room_id, equipment_id)` 为主键，记录各房间的设备及数量。 | FR-03、07、13 |
| `booking` | `room_id`、`user_id` 关联房间和申请人。`id` 是预订编号，`request_key` 在同一用户下唯一。`subject`、`attendee_count`、计划起止时间和 `status` 用于查询和占用判断。签到窗口、实际签到、取消、释放时间和 `status_reason` 记录状态和原因。 | FR-04、05、06、09、12–16 |
| `booking_equipment` | 保存每笔预订要求的设备类型。用 `(booking_id, equipment_id)` 主键去重，供重试校验和维护设备时查询受影响的预订。 | FR-04、07、13、14 |
| `operation_log` | `actor_user_id` 关联操作者，空值表示系统任务。`target_type` 和 `target_id` 定位预订、房间等对象，另存动作、结果、原因和时间。 | FR-10 |

我用有符号 `BIGINT` 对应 Java `Long`，容量和人数用 `SMALLINT UNSIGNED` 对应 `Integer`，`enabled` 对应 `Boolean`，预订状态用字符串枚举。登录名、房间编号和设备代码用 ASCII，显示名和主题支持中文。Spring Security 若使用 `hasRole("ADMIN")`，在应用中把 `ADMIN` 转为 `ROLE_ADMIN`。账号和房间支持停用，外键保护预订引用。索引按房间查占用，按用户查个人记录，按计划开始时间查统计，按状态和截止时刻扫描签到超时记录。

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

我建议在创建预订的服务方法中使用 `@Transactional(isolation = Isolation.READ_COMMITTED)`，以下步骤在同一连接和事务执行。

1. 对目标 `meeting_room` 主键行执行 `SELECT ... FOR UPDATE`，然后锁定申请人的 `sys_user` 行并复核启用状态。房间行在时段尚无预订时也能锁住。涉及房间、账号和预订多类记录的写入统一按房间、账号、预订顺序取锁。
2. 从登录身份取得 `user_id`，按 `(user_id, request_key)` 查重。前端用一次确认生成的 UUID，在双击和网络重试时沿用。若已存在且房间、主题、人数、起止时间和去重后的必需设备与规范化后的请求相同，返回原编号和当前状态。同键但内容不同，返回冲突。用户换房后重新确认时生成新键。
3. 锁定后取 `UTC_TIMESTAMP(3)`，复核房间启用、容量、必需设备、起止时间和开放规则，再用上面的锁定读查重叠。冲突时将房间和时段交回推荐查询。成功时写入预订、必需设备关联和成功日志，一起提交。

唯一键约束的是重复请求，重叠区间由房间行锁和事务内复核共同控制。取消、自动释放、结束以及调整房间启停、容量和配备也沿用房间行锁。发生死锁或取得锁超时时，先回滚整个事务，再按同键重试。若收到 `uk_booking_user_request` 的唯一键错误，回滚后重新读取原记录，按请求内容决定返回原编号或冲突。[MySQL InnoDB 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)

## 签到、释放与历史记录

`BOOKED` 表示已预订，可转为 `CHECKED_IN`、`CANCELLED` 或 `RELEASED`。`CHECKED_IN` 到期后转为 `COMPLETED`。基础流程可以把签到窗口两列都留空，会议到期后从 `BOOKED` 转为 `COMPLETED`。我用单笔记录保存签到窗口，便于规则调整后按各自的截止时间处理。

| 操作 | 持锁后复核和更新 |
| --- | --- |
| 取消 | 本人或管理员操作，`status = 'BOOKED'` 且当前时间早于 `start_at`。更新 `CANCELLED`、`cancelled_at` 和原因。管理员代取消需填写原因。 |
| 签到 | 只允许本人操作。`status = 'BOOKED'`，且当前时间在 `[check_in_opens_at, check_in_deadline_at)` 内。更新 `CHECKED_IN` 和 `checked_in_at`。 |
| 自动释放 | 定时任务扫描截止的 `BOOKED` 记录。逐笔取锁复查 `check_in_deadline_at <= 当前时间`，更新 `RELEASED`、`released_at` 和原因。日志操作者留空。 |
| 结束 | 会议达到 `end_at` 后，已签到的记录或无签到窗口的有效预订可更新为 `COMPLETED`。有签到窗口且逾期未签到的记录由释放任务处理。 |

处理时先锁房间，再锁本次预订行，用取锁之后读取的数据库时间做判断。更新语句带原状态、预订编号和对应时间条件。影响 1 行才写成功日志，状态和日志同一事务提交。到达截止时刻以后由释放条件生效，重复请求或任务重跑可以通过影响行数判断结果。调度延迟时，日历和提交均以实际释放提交为准。`released_at` 记录实际处理时刻，原计划起止时间保留。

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

## 前端原型对接

我核对了 `frontend` 分支 `f47671f` 的 `reserve` 和 `snapshot`。原型已有 `requestId`，可映射为 `request_key`。`needs` 当前传设备名称，联调建议改用设备代码或 ID。原型的 `day`、`start`、`end` 以北京时间日期和当天分钟数表示，服务端转换为 UTC 起止时间。`title`、`size` 对应 `subject`、`attendee_count`。

`booked`、`checked`、`ended`、`cancelled`、`released` 分别对应 `BOOKED`、`CHECKED_IN`、`COMPLETED`、`CANCELLED`、`RELEASED`。建议接口将 `BIGINT` 编号作为字符串返回，房间编号单独用 `roomCode` 展示。签到及释放时间以服务端返回的 `checked_in_at`、`released_at` 为准。

## 我和游明伟需要确认的事项

| 事项 | 联调建议 |
| --- | --- |
| 开放和预约单位 | 北京时间 08:00–22:00，30 分钟一格，最短 30 分钟，当天内且开始于当前时刻之后。由后端校验。 |
| 签到和自动释放 | 开始前 10 分钟开放，开始后 15 分钟截止，截止后 1 分钟内完成释放。14:15 实际释放后，在仍有完整时段时最早可从 14:30 重新预订。签到入口和释放任务一起启用。 |
| 资源与账号变更 | 有未结束的有效预订时，先处理受影响记录再停用房间或账号，降低容量时复核影响。确认普通用户和管理员取消时的原因字段。 |
| API 和权限 | 确认编号、时间格式、主题长度、设备标识、创建请求键的传递方式、状态字面值和冲突响应。确认账号标识允许的字符、禁用后已有会话的处理和密码编码器。 |

## 验证记录

我在 macOS 26.7（Apple Silicon）用 MySQL Community Server 8.4.13 启动独立的本地实例，通过 `mysql` 客户端初始化，并分别用演示库和事务测试库检查。

- 从空库建成 8 张表。演示库导入 2 个角色、3 个账号、5 间房、4 笔预订和 7 条日志。重跑脚本后行数、编号和预订日期一致，三个演示账号的 bcrypt 哈希通过校验。
- 实测重复登录名、房间编号、请求键和设备关联会被拒绝。验证了外键、容量、人数、起止时间、状态及签到窗口约束。切换会话时区后，默认写入时间仍为 UTC。
- 按所述事务步骤开 30 个独立连接，用 30 个账号抢同一房间的同一时段，得到 1 笔成功、29 笔冲突、1 条有效记录和 1 条成功日志。另验证了区间相接、部分重叠、包含、不同房间、重复请求、设备条件变化和事务回滚。
- 验证了签到和释放的两种取锁先后、截止时刻、任务重跑、取消或释放后重订，以及推荐候选和统计明细。演示库昨天的统计为 3 笔预订、1 笔取消、1 笔未签到释放、105 分钟释放时长。空范围返回 0。

Spring Boot 接入后，我会按功能清单继续验收真实鉴权、管理员操作、HTTP 并发、定时任务、日历刷新、性能和换机部署。
