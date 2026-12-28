# 会议室预订后端

Spring Boot 3.5.16、Java 17 编译目标、Maven、Spring JDBC、MySQL 8。业务范围见 [功能清单](../会议室预订系统-功能清单与验收标准.md)，表结构、日志和管理端接入见 [B、C 协作约束](../后端与数据库协作约束.md)。

## 启动和验证

以下命令在 `backend/` 中执行。示例使用 PowerShell 7，口令仅在本机输入。

1. 安装 JDK 17 或 21 及 Maven 3.9，确认 `mvn -version` 使用选定的 JDK。此次验证环境使用 JDK 23、Maven 3.9.9。
2. 准备 MySQL 8.0.16 及以上版本的 `meeting_booking` 数据库和专用账号。优先使用 C 提供的初始化与演示数据。脚本交付前，可在空的开发库执行 [测试建表 SQL](src/test/resources/contract.sql)，再由 C 提供含 BCrypt 哈希的账号及房间。只建表还不能登录。无需等待演示账号即可运行下方自动化测试。
3. 设置环境变量并启动。若数据库不在本机 3306，另设 `DB_URL`，例如 `jdbc:mysql://localhost:3307/meeting_booking?connectionTimeZone=Asia/Shanghai&characterEncoding=UTF-8`。

```powershell
$env:DB_USER = Read-Host '数据库用户名'
$env:DB_PASSWORD = Read-Host '数据库密码' -MaskInput
mvn package
java -jar target/booking-0.1.0.jar
```

默认服务地址为 `http://localhost:8080`。未登录请求 `GET /api/auth/me` 应返回 401。页面和 API 走同一来源，可把静态页面放入 `src/main/resources/static/` 或让前端开发服务器代理 `/api`。生产 HTTPS 环境将 `COOKIE_SECURE` 设为 `true`。当前会话保存在单个应用进程内，空闲 30 分钟失效，重启后重新登录。

### 自动化测试

- `mvn test` 默认只运行 4 项时间和状态单元测试，跳过 MySQL 测试。
- 完整测试使用本机独立空库。库名必须匹配 `booking_test_[a-z0-9_]+`。先用 MySQL 创建该库并为测试用户授予该库建表、外键、读写权限，每轮换一个空库。测试自动建表、生成随机口令、写入 34 个测试账号及 5 间会议室。保留数据供核查，不执行删表或清库。
- 测试启动随机端口的 HTTP 服务，使用可控的北京时间，手动触发释放任务，无需等待真实会议开始。

```powershell
$env:BOOKING_TEST_DB = 'booking_test_run1'
$env:BOOKING_TEST_PORT = '3306'
$env:BOOKING_TEST_USER = Read-Host '独立测试库账号'
$env:BOOKING_TEST_PASSWORD = Read-Host '独立测试库密码' -MaskInput
mvn package
Remove-Item Env:BOOKING_TEST_DB
Remove-Item Env:BOOKING_TEST_PASSWORD
```

## API 速查

日期使用 `YYYY-MM-DD`，时间使用北京时间，如 `2030-05-21T09:00:00`。传给接口的日期应替换为实际可订日期。除登录外均需会话 Cookie。**所有写请求都传 `X-Requested-With: XMLHttpRequest`**，带 JSON 正文时另传 `Content-Type: application/json`。不要提交申请人、角色、状态等额外字段。

| 方法和路径 | 请求 | 成功 | 常见拒绝 |
|---|---|---|---|
| POST `/api/auth/login` | JSON 字段 username、password | 200，返回 id、username、role、admin 并设置 JSESSIONID | 401 LOGIN_FAILED |
| GET `/api/auth/me` | 无 | 200，当前用户 | 401 UNAUTHORIZED |
| POST `/api/auth/logout` | 空正文 | 204，会话作废 | 401 无有效会话 |
| GET `/api/rooms` | start、end、attendees 必填。可重复传 equipment，recommend=true 只取前三 | 200，items 和 message。每项含 room、spareSeats、reason | 400 非法时段。无匹配返回 200 和空数组 |
| GET `/api/rooms/calendar` | 可选 date，默认今天 | 200，按房间返回 room 和 slots 的数组 | 400 日期格式错误 |
| GET `/api/rooms/{id}` | 可选 date | 200，单间房和当天时段 | 404 未找到 |
| POST `/api/bookings` | 见下方示例 | 201，预订详情含 id | 400 校验失败或 409 TIME_CONFLICT |
| GET `/api/bookings` | 可选 date、status | 200，本人记录数组，按计划开始倒序 | 400 无效状态 |
| GET `/api/bookings/{id}` | 无 | 200，本人详情 | 404 不存在或非本人 |
| POST `/api/bookings/{id}/cancel` | 前端二次确认后发空正文 | 204，立即释放 | 409 CANNOT_CANCEL |
| POST `/api/bookings/{id}/check-in` | 空正文 | 200，含 checkedInAt | 409 CANNOT_CHECK_IN |
| POST `/api/admin/bookings/{id}/cancel` | JSON 字段 reason，非空且至多 255 字 | 204，实际取消人和原因入库 | 403 非管理员、400 缺少原因或 409 不允许取消 |

用同源页面完成登录和查房。username 和 password 从登录表单读取，不写死在前端文件。

```js
const headers = {"Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest"};
const login = await fetch("/api/auth/login", {
  method: "POST", headers, body: JSON.stringify({username, password})
});
if (!login.ok) throw new Error((await login.json()).message);
const params = new URLSearchParams({
  start: "2030-05-21T09:00", end: "2030-05-21T10:00",
  attendees: "8", equipment: "投影仪", recommend: "true"
});
const result = await fetch("/api/rooms?" + params);
const {items, message} = await result.json();
```

提交示例中的 roomId 来自用户选中的 `item.room.id`，equipment 沿用查询时的必需设备，主题最多 120 字。

```json
{
  "roomId": 1,
  "subject": "需求讨论",
  "start": "2030-05-21T09:00",
  "end": "2030-05-21T10:00",
  "attendees": 8,
  "equipment": ["投影仪"]
}
```

- 成功详情含 id、roomId、roomName、subject、start、end、attendees、status、checkedInAt、cancelledAt、releasedAt、reason、canCancel、canCheckIn。状态为 BOOKED、CHECKED_IN、CANCELLED、RELEASED 或 ENDED。按钮依据两个 can 字段显示，服务端操作时再次校验。
- 日历时段含 start、end、state，取值 FREE、OCCUPIED、DISABLED、EXPIRED。只允许从 FREE 发起预订。提交、取消、释放和冲突后刷新相关日期。
- 错误结构示例为 `{"code":"TIME_CONFLICT","message":"时段已占用，暂无匹配房间，请调整条件","alternatives":[]}`。有替代房间时 alternatives 与查房 items 同结构。保留原表单，用户选中其他房间后再次确认。204 响应无正文，无需解析 JSON。

## 本轮测试记录

在 Windows、JDK 23.0.2、MySQL 8.0.36、本机回环 HTTP 下，4 项单元测试和 5 项集成测试通过。测试代码见 [MySqlApiTest](src/test/java/cn/meeting/booking/MySqlApiTest.java)。本轮结果覆盖后端，尚待 A 的真实页面和 C 的正式建库脚本共同联调。

| 项目 | 实测 |
|---|---|
| 会话和权限 | 退出和禁用后旧会话失效，越权查看、取消、签到和访问管理接口被拒绝 |
| 房间与预订 | 设备容量筛选、冲突换房、部分重叠、包含、相邻、取消重订和代取消原因通过 |
| 签到和释放 | 截止时刻并发签到与两次释放只生效一次，未误释放已签到记录。单房样例两笔记录中一笔释放，统计为 105 分钟 |
| 30 个账号抢订同一时段 | 1 次成功、29 次明确冲突，数据库 1 笔有效记录，日历显示占用 |
| 另测 30 个账号正常查房并分时预订 | 30 次查询、30 次创建全部成功，单轮最大耗时分别为 32.4 ms 和 165.8 ms。仅供小数据量本机联调参考 |
