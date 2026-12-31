# 会序 · 基于 Spring Boot 的会议室预订系统

会序是三人协作开发的会议室预订系统。当前版本 **V1.5** 用 Spring Boot 3.5 同源提供用户端、管理后台和 API，数据保存在 MySQL 8 的九张业务表中（原八表 + V1.5 信用违约流水表 `credit_log`）。用户可以按人数和设备查房、查看日历、预订、冲突换房、签到并查看个人信用积分与违约明细。系统自动释放超时未签到的时段并执行信用积分奖惩与低分限订。管理员可以维护会议室和账号、代取消预订、管理用户信用与违约记录、追溯操作日志，并从统计看板查看对应明细。

[更新日志](CHANGELOG.md) · [V1.3 验收与回滚](docs/v1.3-admin.md)

## 本地启动

统一支持 Windows、macOS、Linux。启动脚本仅用于本机演示，不修改正式库或系统配置。

### 1. 准备环境

- JDK 17 或 21（含 `java`、`javac`），Maven 3.9 或以上，MySQL Community Server 8.0.16 或以上（推荐 8.4 LTS）。
- 将 JDK、Maven 和 MySQL 的 `bin` 目录加入 PATH；确保 MySQL 服务正在运行，默认监听本机 3306 端口。Windows 用户安装 JDK 和 Maven 后可新开 CMD 或 PowerShell，执行 `java -version`、`javac -version`、`mvn -v` 和 `mysql --version` 检查。
- 如在 Windows 已安装 MySQL 但提示找不到 `mysql`，将实际安装目录的 `bin` 加入 PATH（例如 `C:\Program Files\MySQL\MySQL Server 8.4\bin`），再重新打开终端。
- 如果尚未克隆仓库：`git clone https://github.com/SySH-7/meeting-room-booking.git`，然后进入 `meeting-room-booking` 文件夹。

### 2. 一键启动

| 操作系统 | 仓库根目录执行 |
| --- | --- |
| Windows CMD | `start.bat` |
| Windows PowerShell 5.1 / 7 | `.\start.bat` |
| macOS / Linux | `bash start.sh` |

Windows 也可在文件资源管理器双击 `start.bat`。该入口使用系统 PowerShell 运行 `start.ps1`，脚本执行策略仅对这次子进程生效。

脚本依次检测依赖、创建和导入独立演示库 `meeting_room_booking_demo`、Maven 打包、启动 Spring Boot。首次 Maven 下载依赖需要网络连接，请等待构建完成。

运行过程中按提示输入：

1. MySQL 初始化账号（默认 `root`）及其密码：需有创建演示库、建表及写入权限。
2. MySQL 应用账号及其密码：建议使用已授权访问演示库的专用账号；本机课程演示可使用已有的本地 `root` 账号。这里输入的是你的 MySQL 密码，不是网页演示密码。

密码不会写入仓库，也不会成为命令行参数。脚本重复初始化保留已有演示数据，不会删除库或历史预订。已有早期八表库若缺少 V1.0 字段，先按[数据库说明](database/README.md)执行增量迁移。

已有 V1.2–V1.4 演示库可直接执行 `start.bat` / `start.sh` 自动平滑升级（内置 `database/migration-v1.5-credit.sql` 增量迁移，并将三个演示账号口令统一简化为 `123456`）。维护过会议室编号或设备后，后续启动建议跳过初始化，以免重新补入演示脚本预设的房间或设备关系。

- Windows CMD：`start.bat -SkipInit`；PowerShell：`.\start.bat -SkipInit`
- macOS / Linux：`bash start.sh --skip-init`

浏览器打开 [会序](http://127.0.0.1:8080/)。页面和 API 由同一个 Spring Boot 进程提供，无需单独启动前端。停止服务使用 Ctrl+C。

### 3. 手动启动（可选）

如果脚本提示缺少依赖、数据库连接失败或端口被占用，请先检查 MySQL 服务、PATH、账号权限及 8080 端口。以下命令可用于逐步排查；在仓库根目录执行。

先初始化演示库（Windows PowerShell/CMD、macOS/Linux 均可执行，每条命令分别输入 MySQL 初始化账号密码）：

```sh
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e "source database/schema.sql"
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e "source database/migration-v1.5-credit.sql"
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e "source database/demo.sql"
```

macOS / Linux:

```sh
export DB_URL='jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
printf 'MySQL 用户：'; read -r DB_USER
printf 'MySQL 密码：'; read -rs DB_PASSWORD; printf '\n'
export DB_USER DB_PASSWORD
mvn -f backend/pom.xml clean package
java -jar backend/target/booking-1.5.0.jar --server.address=127.0.0.1
```

Windows PowerShell 5.1 / 7:

```powershell
$env:DB_URL = 'jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
$env:DB_USER = Read-Host 'MySQL 用户'
$password = Read-Host 'MySQL 密码' -AsSecureString
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
$password.Dispose()
mvn -f backend/pom.xml clean package
java -jar backend/target/booking-1.5.0.jar --server.address=127.0.0.1
Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
```

正式库初始化及已有数据库的升级方式见[数据库说明](database/README.md)，后端接口及自动化测试见[后端说明](backend/README.md)。

## 体验预订与信用积分

1. 用 `demo_alice` 或 `demo_bob` 登录，演示口令已统一简化为 **`123456`**。管理员演示账号为 `demo_admin`，使用同一演示口令 `123456`。
2. 登录后顶栏可直接看到当前信用积分徽章（`demo_alice` 100 分、`demo_bob` 80 分含 1 条超时未签到演示违约），点击可查看完整信用规则与个人违约流水：初始 100 分、超时未签到 -20 分、开会前 30 分钟内临近取消 -10 分、按时签到 +5 分、低于 60 分限制发起新预订。
3. 切到明天，筛选 8 人和投影仪，查看空闲房间与推荐结果。明天 14:00–16:00 的 `DEMO-10` 已有预订，`DEMO-30` 可用于对照。选择空闲时段，填写主题并确认。
4. 在「我的预订」查看编号和状态。开始前可取消（不足 30 分钟会弹出临近取消扣分预警），签到窗口内可签到。要体验抢订和换房，用普通窗口与无痕窗口分别登录两个账号，先打开同一房间的空闲时段，再先后提交。

## 体验管理后台

用 `demo_admin` 登录，演示口令为 **`123456`**。点击顶栏「管理后台」或同源打开 [管理后台](http://127.0.0.1:8080/admin.html)。普通用户和离线预览没有管理入口。

1. 在「统计看板」选日期和房间，点击「查询」。首次初始化后默认范围包含 4 笔预订、1 笔取消、1 笔未签到释放和 105 分钟释放时长。点击数字或图中的会议室查看明细。
2. 在「会议室管理」新增房间并勾选设备，在「用户管理」查看每个用户的信用分、违约次数并创建账号（密码最少 6 位）。点击「信用管理」或切换到「信用违约」标签，可筛选全站违约流水并一键恢复/调整用户积分（同步记入操作日志）。
3. 在「全部预订」按申请人查找刚才的记录，进入详情填写原因并确认代取消。回到用户端刷新「我的预订」，核对原因。在「操作日志」按操作日期和预订编号追溯。

## 开发与验收

- [更新日志（三人变更记录）](CHANGELOG.md) · [V1.0 合并记录与验证](docs/v1.0-merge.md)
- [功能清单与验收标准](会议室预订系统-功能清单与验收标准.md) · [协作约定](AGENTS.md)
- [前端和独立演示](frontend/README.md) · [后端 API 与测试](backend/README.md)
- [数据库初始化与升级](database/README.md) · [后端与数据库协作约束](后端与数据库协作约束.md)
