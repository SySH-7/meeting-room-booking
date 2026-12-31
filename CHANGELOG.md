# 更新日志（CHANGELOG）

> **三人协作硬性约定（范宇航、游明伟、郑镇烜及各自编码助手必读）**
>
> 1. **每次有实质代码、数据库、接口、脚本或重要文档更新，以及每次版本合并，都必须同步在本文档顶部追加记录。**
> 2. **每条记录必须写清四要素**：① **更新人**（范宇航 / 游明伟 / 郑镇烜）；② **精确更新时间**（统一采用北京时间 `YYYY-MM-DD HH:mm`）；③ **具体更新内容**（修复/新增/调整了什么）；④ **分支或提交编号**。
> 3. **禁止只改代码不留记录**，方便三人互看进度、写个人实习日志、核对课程验收证据以及最后整合 5 分钟讲解视频。

## 记录模板（新增更新时复制使用）

```markdown
### [版本号或开发记录] - YYYY-MM-DD HH:mm（北京时间）
- **更新人**：姓名（负责模块）
- **分支 / 提交**：`分支名` / `commit短号`
- **更新内容**：
  - 新增：...
  - 修复：...
  - 调整：...
- **验证状态**：自动化测试 / 实机联调结果
```

---

## 团队成员分工与标识对照

| 成员 | Git 常见署名 | 负责范围 |
| --- | --- | --- |
| 范宇航 | `Vancy` | 数据库设计、后台管理、三端合流、系统测试与跨平台部署 |
| 游明伟 | `yuermark-hash` | Spring Boot 后端架构、认证鉴权、预订与并发冲突核心业务、项目联调 |
| 郑镇烜 | `zaczachary` / `Zachary1-1` / `Codex` | 用户端前端界面与交互、需求文档整合、PPT 与演示整合 |

---

## 版本更新历史（按时间倒序）

### [V1.5] - 2026-12-31 10:40（北京时间）
- **更新人**：郑镇烜（全栈新增信用积分与违约管理、演示口令简化与 V1.5 发布）
- **分支 / 提交**：`main`，发布标签 [v1.5](https://github.com/SySH-7/meeting-room-booking/tree/v1.5)（保留 `v1.4` 回滚点 `7d0400e`）
- **更新内容**：
  - **新增：用户信用积分与违约管理（全栈闭环）**
    - **数据库（九表）**：`sys_user` 新增 `credit_score`（0–100，默认 100），新增 `credit_log` 信用违约流水表；补充幂等升级脚本 [database/migration-v1.5-credit.sql](database/migration-v1.5-credit.sql)，`start.ps1` / `start.sh` 自动兼容 V1.4 老库平滑升级。
    - **后端规则与接口**：在 `Rules.java`、`CreditService.java`、`CreditController.java`、`BookingService.java`、`ReleaseJob.java` 中落地完整规则——初始 100 分（0–100 区间），超时未签到自动释放 `-20` 分（`NO_SHOW`），开会前 30 分钟内本人取消 `-10` 分（`LATE_CANCEL`，管理员代取消不扣分），按时签到 `+5` 分（`CHECK_IN_REWARD`）；信用分低于 `60` 分服务端返回 HTTP `403 CREDIT_RESTRICTED` 拦截新预订；新增 `GET /api/credit/me`、`GET /api/admin/credits`、`GET /api/admin/users/{id}/credits`、`POST /api/admin/users/{id}/credit`（调分同时记入 `credit_log` 与 `operation_log` 的 `ADJUST_CREDIT`）。严格沿用 `账号 -> 房间 -> 预订` 加锁顺序防死锁。
    - **用户端前端**：顶栏新增彩色信用积分徽章，点击弹窗展示信用分卡片、受限提醒、积分规则与个人变动/违约明细；预订表单低分预警；开会前 30 分钟内取消弹窗新增临近取消扣分提示；离线 `?demo=1` 同步支持信用积分逻辑。
    - **管理后台前端**：新增「信用违约」独立导航页（按日期/用户/类型筛选全站违约记录并展示汇总卡片）；「用户管理」新增信用分徽章、违约次数、信用状态筛选及「信用管理」弹窗（支持一键恢复满分 100、解封至 60、±10 分快捷按钮、目标分与原因必填校验及个人历史流水）。
  - **优化：简化预置演示账号密码**
    - 将 `demo_admin`、`demo_alice`、`demo_bob` 三个预置演示账号口令统一简化为 `123456`（三个独立盐值 BCrypt 哈希，重跑 `demo.sql` 自动升级旧库口令）；同步将后台新建账号最短密码长度从 8 位放宽至 6 位（`AdminService.NewUser` 与 `admin-views.js`）。
    - 为 `demo_bob` 预置 1 条对应昨天超时未签到记录的违约流水（初始信用 80 分），方便答辩直接演示违约记录与恢复流程。
  - **打包与文档同步**：版本升至 `1.5.0`（`booking-1.5.0.jar`），同步更新 `pom.xml`、`start.ps1`、`start.sh`、`README.md`、`backend/README.md`、`frontend/README.md`、`database/README.md`。
- **验证状态**：前端 `npm --prefix frontend test` **22/22** 全部通过（新增信用分级/临近取消与后台信用违约渲染测试）；后端 `mvn -f backend/pom.xml package` 构建 `booking-1.5.0.jar` 成功，单元测试 **7/7** 全部通过（新增 `RulesTest` 信用边界测试与 `MySqlApiTest.creditScoringViolationsAndAdminAdjust` 全链路集成测试）。

---

### [V1.4] - 2026-12-28 15:40（北京时间）
- **更新人**：游明伟（后端会话修复）、郑镇烜（补丁合入、全量回归验证与 V1.4 发布）
- **分支 / 提交**：`main` 合并 `fix/session-revocation`（`e560479`、`8019bba`），发布标签 [v1.4](https://github.com/SySH-7/meeting-room-booking/tree/v1.4)
- **更新内容**：
  - 合入 `SessionConfig.java` 并行失效会话异常修复及 `SessionConfigTest.java` 两项回归测试，杜绝管理员降权等并发失效场景偶发 `IllegalStateException` 导致 HTTP 500 的问题，统一返回 HTTP 401（`UNAUTHORIZED`）。
  - 统一升级打包版本与跨平台一键启动脚本至 `booking-1.4.0.jar`（同步 `backend/pom.xml`、`start.ps1`、`start.sh`、`README.md`、`backend/README.md`、`frontend/README.md`）。
  - 保留 `v1.3`（`37f0e53`）与 `v1.2`（`7939b3c`）作为回滚标签，数据库结构不变、无需迁移。
- **验证状态**：前端 `npm --prefix frontend test` 20/20 通过；后端独立 MySQL 8 测试库 `mvn -f backend/pom.xml clean package` 16/16 全部通过（含 10 项 HTTP 集成测试，0 跳过），成功构建 `booking-1.4.0.jar`。

---

### [V1.3 / 会话失效修复（P1）] - 2026-12-28 14:52（北京时间）
- **更新人**：游明伟（后端、认证鉴权）
- **分支 / 提交**：`fix/session-revocation`（基于 `main` / `37f0e53`）
- **更新内容**：修复管理员降权等场景下，并行请求读取或清理同一失效会话时偶发返回 HTTP 500 的问题。受保护接口对失效会话返回 HTTP 401（`UNAUTHORIZED`），沿用现有鉴权规则、接口响应结构和数据库结构。
- **验证状态**：两项新增测试在原版均因 `IllegalStateException` 失败。修复后在 Windows、JDK 21 和 MySQL 8.0.36 独立测试库运行 Maven 打包，后端 16 项测试全部通过，含 10 项 HTTP 集成测试。

---

### [V1.3] - 2026-12-28 14:19（北京时间）
- **更新人**：范宇航（管理后台、系统测试与部署）
- **分支 / 提交**：`main` 合并 `feat/admin-v1.3` / `22657e9`，发布标签 [v1.3](https://github.com/SySH-7/meeting-room-booking/tree/v1.3)
- **更新内容**：保留 V1.2 用户端，合入 `/admin.html`、管理接口、权限校验及回归测试，打包产物统一为 `booking-1.3.0.jar`。保留 `v1.2`（`7939b3c`）作为回滚点，数据库无需迁移。
- **验证状态**：前端 20/20、后端 14/14。已验证 JAR 页面访问、管理操作、30 人抢订与 V1.2 回滚。

---

### [V1.3 / 管理后台开发] - 2026-12-28 14:19（北京时间）
- **更新人**：范宇航（后台管理、系统测试与部署）
- **分支 / 提交**：`feat/admin-v1.3` / `22657e9`，基于 `main` / `7939b3c`
- **更新内容**：
  - 接入同源管理后台和管理员顶栏入口，补齐房间与设备维护、账号角色和启停、全部预订筛选和代取消、日志追溯、统计看板和明细查询。
  - 复用原八表、登录会话和取消规则，增加最后一名管理员和有效预订保护。统一打包版本和启动脚本，记录[设计取舍、实测及回滚方法](docs/v1.3-admin.md)。
- **验证状态**：前端 20 项、后端 14 项通过。Chrome 实测管理操作和统计明细，已用旧版 JAR 回退验证。

---

### [V1.2] - 2026-12-28 13:52（北京时间）
- **更新人**：郑镇烜（前端、用户交互与版本整合）
- **分支 / 提交**：`main`（合并 `frontend` `316c0a3`，发布标签 `v1.2`）
- **更新内容**：
  - **版本合流与规范建设**：将已实机验证通过的最新用户端优化合入 `main` 主干，应用版本统一升级为 `1.2.0`（同步 `backend/pom.xml`、`start.ps1`、`start.sh`、`README.md`）；新增本文档 [CHANGELOG.md](CHANGELOG.md) 并在 [AGENTS.md](AGENTS.md) 中明确三人每次更新必须登记“更新人、更新时间、更新内容”。
  - **修复（P0）**：
    - 修复日历视图桌面端左侧房间文字溢出压住绿色时间条的问题（首列加宽至 `196px`，允许换行与溢出保护，表头与时间轨统一留白）。
    - 修复会议室示意图与容量不匹配的问题，在 `frontend/api-service.js` 中新增按容量分档配图 `pickPhoto(room)`。
    - 修复冲突换房抽屉丢失后端 `item.reason` 且主按钮仍可误点重提的问题：新增红色冲突告警卡、富信息替代房卡片，冲突未解决前锁定主按钮并提示先选房或改时。
    - 修复“我的预订”及详情页在房间缺失时可能报错崩溃的风险（新增 `safeRoom` 兜底）；当天已过时段在筛选和预订下拉框中禁用并标注`（已过）`。
    - 修复预订抽屉 `<select>` 下拉箭头在 Chromium 下折行、日历占用块内 `已占用` 文本被隐藏的样式细节。
  - **新增与体验升级（P1）**：
    - 登录页独立裁切 `frontend/assets/login-hero.webp` 杜绝雪碧图露边，增加左侧渐变标语与特性胶囊、右侧副标题、密码显示/隐藏切换按钮及“登录中… / 提交中…”状态文案。
    - 列表时间条新增小时分组节奏与橙色实时当前时间指示线；日历新增整点网格参考线，并以暖橙色块隐私友好地高亮“我的预订”（点击直达详情），他人占用保持灰蓝匿名并展示时段。
    - 智能推荐升级为 `推荐 1/2/3` 胶囊徽章与首推卡片暖橙左侧强调边；结果上方新增可逐项移除的已选筛选条件标签栏，未提交的左侧筛选变更提供按钮圆点提示。
    - 预订抽屉新增 `30 分钟 / 1 小时 / 1.5 小时 / 2 小时` 快捷时长胶囊；顶栏“我的预订”增加 `待签到 N` 徽标；“我的预订”页升级为带计数的状态分段 Tab 与实时签到倒计时徽章。
- **验证状态**：`npm --prefix frontend test` 16/16 通过；`mvn -f backend/pom.xml clean package` 构建 `booking-1.2.0.jar` 通过；已完成 Spring Boot V1.0 + MySQL 8 正式 8 表全链路实机浏览器回归（含真实 409 冲突换房与实时签到，0 条 JS 报错）。

---

### [V1.1 / 一键启动补齐] - 2026-12-28 12:27（北京时间，原提交时区 13:27 +0900）
- **更新人**：范宇航（数据库与部署）
- **分支 / 提交**：`main` / `6e3755d`
- **更新内容**：
  - 新增 Windows（`start.bat`、`start.ps1`）与 macOS / Linux（`start.sh`）跨平台一键启动脚本，自动完成工具链检查、演示库初始化、Maven 打包和 Spring Boot 启动。
  - 新增 `.gitattributes` 统一跨平台换行符，并完善根目录 `README.md` 环境准备与启动排障说明。
- **验证状态**：保留既有业务与数据库结构不变，脚本逻辑核对通过。

---

### [V1.0] - 2026-12-28 11:30–11:55（北京时间）
- **更新人**：范宇航（主导合并与 8 表适配）、游明伟（后端核心实现）、郑镇烜（前端联调适配）
- **分支 / 提交**：`main` / `7bfa721` → `0a2baf6` → `fc80374`（整合 `feat/database-init` `2c185e7`、`backend` `9cdefcf`、`frontend` `f47671f`、`5a77be2`）
- **更新内容**：
  - **范宇航（11:30 / 11:49 / 11:55）**：
    - 完成前端、后端与正式 8 表数据库三端合流，彻底统一“4 表 vs 8 表”差异；新增增量升级脚本 `database/migrations/v1.0.sql`（补充 `sys_user.auth_version` 与 `booking.cancelled_by`）。
    - 后端统一改写为直接读写 8 张正式表，兼容 `{bcrypt}` 前缀哈希、UTC 存储与北京时间 API 转换、`COMPLETED`→`ENDED` 状态映射、`request_key` 幂等键及“账号 → 会议室 → 预订”锁序。
    - 补充前端对 `requestId`、`X-Booking-Time` 时钟头、`displayName`、`building`/`location` 与 `checkInOpensAt`/`checkInDeadlineAt` 的对齐，输出 [docs/v1.0-merge.md](docs/v1.0-merge.md) 与 [后端与数据库协作约束.md](后端与数据库协作约束.md)。
  - **郑镇烜（11:38，`frontend` `5a77be2`）**：
    - 新增真实同源 API 层 `frontend/api-service.js`、独立登录页与会话失效清理，接入后端查房、冲突推荐、取消与签到接口，补充 15 项前端自动化测试及合并前 [dev/联调记录.md](dev/联调记录.md)。
  - **游明伟（11:23，`backend` `9cdefcf`）**：
    - 上传 Spring Boot 3.5 核心后端（`AuthController`、`RoomController`、`BookingController`、`BookingService`、`RoomService`、`ReleaseJob`、`AuditLog`、`Rules` 等 15 个源文件），实现会话鉴权、并发防重占、冲突替代推荐、网页签到、定时释放与管理员代取消，并附 `RulesTest` 与 `MySqlApiTest`（含 30 账号并发抢订测试）。
  - **范宇航（10:59，`feat/database-init` `2c185e7`）**：
    - 提交正式 MySQL 8 建表脚本 `database/schema.sql`（8 表、约束、索引）、演示数据 `database/demo.sql` 与 `database/README.md`。
- **验证状态**：后端 4 项单测 + 6 项独立 MySQL 8 集成测试全过（30 人并发抢订 1 成功 / 29 冲突，30 人并发正常查房/预订最大耗时 33ms / 53ms）；前端 15 项测试全过；Chrome 双会话实测全流程通过。

---

### [V0.1 奠基与原型阶段] - 2026-12-28 09:22–10:47（北京时间）
- **09:22（范宇航，`79551bd`）**：初始化 GitHub 仓库与基础 `README.md`。
- **10:01（范宇航，`7c753cd`）**：新增小组协作约定 `AGENTS.md`，明确三人分工与协作规范。
- **10:13–10:17（郑镇烜，`32c60d9`、`78cd4c9`、`22ea19a`）**：确认项目全称《基于 Spring Boot 的会议室预订系统》，将后端技术栈统一为 Spring Boot，提交 16 项 [会议室预订系统-功能清单与验收标准.md](会议室预订系统-功能清单与验收标准.md)。
- **10:25（郑镇烜，`0aa6435`）**：补充数据库初步设计与协作说明。
- **10:47（郑镇烜，`frontend` `f47671f`）**：完成「会序」会议室预订用户端初版（HTML/CSS/原生 JS 列表与日历双视图、智能推荐、冲突换房、我的预订、离线演示 `?demo=1` 与单元测试）。
