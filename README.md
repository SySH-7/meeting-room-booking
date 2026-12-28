# 会序 · 基于 Spring Boot 的会议室预订系统

会序是软件系统设计综合设计课程实习小组项目。当前主干为 **V1.2**，将优化后的 HTML、CSS 和原生 JavaScript 用户端与 Spring Boot 3.5、MySQL 8 正式八表接通。用户登录后可以查找空闲会议室、查看日历、提交预订、在冲突时换房、取消和签到。服务端保存预订和操作日志，定时释放超时未签到的时段，并提供管理员代取消接口。每次三人更新记录见 [更新日志](CHANGELOG.md)。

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

如果已经完成演示库初始化，后续可以跳过初始化：

- Windows CMD：`start.bat -SkipInit`；PowerShell：`.\start.bat -SkipInit`
- macOS / Linux：`bash start.sh --skip-init`

浏览器打开 [会序](http://127.0.0.1:8080/)。页面和 API 由同一个 Spring Boot 进程提供，无需单独启动前端。停止服务使用 Ctrl+C。

### 3. 手动启动（可选）

如果脚本提示缺少依赖、数据库连接失败或端口被占用，请先检查 MySQL 服务、PATH、账号权限及 8080 端口。以下命令可用于逐步排查；在仓库根目录执行。

先初始化演示库（Windows PowerShell/CMD、macOS/Linux 均可执行，每条命令分别输入 MySQL 初始化账号密码）：

```sh
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e "source database/schema.sql"
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e "source database/demo.sql"
```

macOS / Linux:

```sh
export DB_URL='jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
printf 'MySQL 用户：'; read -r DB_USER
printf 'MySQL 密码：'; read -rs DB_PASSWORD; printf '\n'
export DB_USER DB_PASSWORD
mvn -f backend/pom.xml clean package
java -jar backend/target/booking-1.2.0.jar --server.address=127.0.0.1
```

Windows PowerShell 5.1 / 7:

```powershell
$env:DB_URL = 'jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
$env:DB_USER = Read-Host 'MySQL 用户'
$password = Read-Host 'MySQL 密码' -AsSecureString
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
$password.Dispose()
mvn -f backend/pom.xml clean package
java -jar backend/target/booking-1.2.0.jar --server.address=127.0.0.1
Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue
```

正式库初始化及已有数据库的升级方式见[数据库说明](database/README.md)，后端接口及自动化测试见[后端说明](backend/README.md)。

## 体验预订

1. 用 `demo_alice` 或 `demo_bob` 登录，演示口令均为 `mrb-demo-local`。管理员演示账号为 `demo_admin`，使用同一演示口令。
2. 切到明天，筛选 8 人和投影仪，查看空闲房间与推荐结果。明天 14:00–16:00 的 `DEMO-10` 已有预订，`DEMO-30` 可用于对照。选择空闲时段，填写主题并确认。
3. 在「我的预订」查看编号和状态。开始前可取消，签到窗口内可签到。要体验抢订和换房，用普通窗口与无痕窗口分别登录两个账号，先打开同一房间的空闲时段，再先后提交。

## 开发与验收

- [更新日志（三人变更记录）](CHANGELOG.md) · [V1.0 合并记录与验证](docs/v1.0-merge.md)
- [功能清单与验收标准](会议室预订系统-功能清单与验收标准.md) · [协作约定](AGENTS.md)
- [前端和独立演示](frontend/README.md) · [后端 API 与测试](backend/README.md)
- [数据库初始化与升级](database/README.md) · [后端与数据库协作约束](后端与数据库协作约束.md)
