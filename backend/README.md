# 会议室预订后端

V1.0 使用 Spring Boot 3.5.16、Java 17 编译目标、Maven、Spring JDBC 和 MySQL 8。业务范围见 [功能清单](../会议室预订系统-功能清单与验收标准.md)，表结构、日志和管理端接入见 [协作约束](../后端与数据库协作约束.md)。

## 启动和验证

按[根目录 README](../README.md)执行 MySQL 初始化，再在仓库根目录打包启动。PowerShell 7 可用下列命令设置演示库连接。应用的默认数据库名为 `meeting_room_booking`，示例用 `DB_URL` 指向独立的演示库。

```powershell
$env:DB_URL = 'jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
$env:DB_USER = Read-Host '数据库用户名'
$env:DB_PASSWORD = Read-Host '数据库密码' -MaskInput
mvn -f backend/pom.xml clean package
java -jar backend/target/booking-1.0.0.jar --server.address=127.0.0.1
```

服务地址为 `http://127.0.0.1:8080`。Maven 打包 `frontend/` 的运行文件，Spring Boot 同源提供页面和 API。生产 HTTPS 环境将 `COOKIE_SECURE` 设为 `true`。当前会话保存在单个应用进程内，空闲 30 分钟失效，重启后重新登录。

### 自动化测试

- `mvn -f backend/pom.xml test` 默认执行 4 项时间和状态单元测试。
- 完整测试使用本机独立空库。库名必须匹配 `booking_test_[a-z0-9_]+`。先创建该库并为测试用户授予该库建表、外键、读写权限，每轮换一个空库。测试加载[正式表结构](../database/schema.sql)，生成随机口令，写入 34 个测试账号及 5 间会议室。
- 测试启动随机端口的 HTTP 服务，使用可控的北京时间，手动触发释放任务，无需等待真实会议开始。

```powershell
$env:BOOKING_TEST_DB = 'booking_test_run1'
$env:BOOKING_TEST_PORT = '3306'
$env:BOOKING_TEST_USER = Read-Host '独立测试库账号'
$env:BOOKING_TEST_PASSWORD = Read-Host '独立测试库密码' -MaskInput
mvn -f backend/pom.xml test
Remove-Item Env:BOOKING_TEST_DB
Remove-Item Env:BOOKING_TEST_PASSWORD
```

## API 速查

日期使用 `YYYY-MM-DD`，接口时刻使用北京时间，如 `2030-05-21T09:00:00`，入库前转换为 UTC。除登录外均需会话 Cookie。**所有写请求都传 `X-Requested-With: XMLHttpRequest`**，带 JSON 正文时另传 `Content-Type: application/json`。申请人、角色和状态由服务端确定。

| 方法和路径 | 请求 | 成功 | 常见拒绝 |
|---|---|---|---|
| POST `/api/auth/login` | JSON 字段 username、password | 200，返回 id、username、displayName、role、admin 并设置 JSESSIONID | 401 LOGIN_FAILED |
| GET `/api/auth/me` | 无 | 200，当前用户 | 401 UNAUTHORIZED |
| POST `/api/auth/logout` | 空正文 | 204，会话作废 | 401 无有效会话 |
| GET `/api/rooms` | start、end、attendees 必填。可重复传 equipment，recommend=true 只取前三 | 200，items 和 message。每项含 room、spareSeats、reason | 400 非法时段。无匹配返回 200 和空数组 |
| GET `/api/rooms/calendar` | 可选 date，默认今天 | 200，按房间返回 room 和 slots 的数组，响应头 `X-Booking-Time` 提供服务器当前时刻 | 400 日期格式错误 |
| GET `/api/rooms/{id}` | 可选 date | 200，单间房和当天时段 | 404 未找到 |
| POST `/api/bookings` | 见下方示例 | 201，预订详情含 id，合法重试返回原记录 | 400 校验失败或 409 TIME_CONFLICT、REQUEST_CONFLICT |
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

提交示例中的 `roomId` 来自用户选中的 `item.room.id`，`equipment` 沿用查询时的设备名称，主题最多 120 字。页面一次确认生成一个 `requestId`，重试沿用同键。未传键的调用仍可提交，由服务端生成请求编号。

```json
{
  "roomId": 1,
  "subject": "需求讨论",
  "start": "2030-05-21T09:00",
  "end": "2030-05-21T10:00",
  "attendees": 8,
  "equipment": ["投影仪"],
  "requestId": "4a0fde47-9b13-4024-93d7-6c67cc761060"
}
```

- 成功详情含时段、签到窗口、签到和释放时间、状态、原因及 `canCancel`、`canCheckIn`。API 状态为 BOOKED、CHECKED_IN、CANCELLED、RELEASED 或 ENDED，库内已结束对应 COMPLETED。按钮依据两个 can 字段显示，服务端操作时再次校验。
- 日历时段含 start、end、state，取值 FREE、OCCUPIED、DISABLED、EXPIRED。只允许从 FREE 发起预订。提交、取消、释放和冲突后刷新相关日期。
- 错误结构示例为 `{"code":"TIME_CONFLICT","message":"时段已占用，暂无匹配房间，请调整条件","alternatives":[]}`。有替代房间时 alternatives 与查房 items 同结构。保留原表单，用户选中其他房间后再次确认。204 响应无正文，无需解析 JSON。

V1.0 实测环境和结果见[合并记录](../docs/v1.0-merge.md)，回归代码见 [MySqlApiTest](src/test/java/cn/meeting/booking/MySqlApiTest.java)。
