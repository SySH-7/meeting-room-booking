# 会序 · 基于 Spring Boot 的会议室预订系统

会序是软件系统设计综合设计课程实习小组项目。V1.0 将 HTML、CSS 和原生 JavaScript 用户端与 Spring Boot 3.5、MySQL 接通。用户登录后可以查找空闲会议室、查看日历、提交预订、在冲突时换房、取消和签到。服务端保存预订和操作日志，定时释放超时未签到的时段，并提供管理员代取消接口。

## 本地启动

准备 JDK 17 或 21、Maven 3.9 及以上和 MySQL 8.0.16 及以上。在仓库根目录初始化独立的演示库。

```sh
mysql -u root -p -e 'CREATE DATABASE IF NOT EXISTS meeting_room_booking_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;'
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e 'source database/schema.sql'
mysql -u root -p --default-character-set=utf8mb4 meeting_room_booking_demo -e 'source database/demo.sql'
```

为应用账号授予该库的读写权限，然后在同一个终端设置连接信息。以下示例适用于 macOS 或 Linux，PowerShell 操作见[后端说明](backend/README.md)。

```sh
export DB_URL='jdbc:mysql://127.0.0.1:3306/meeting_room_booking_demo?connectionTimeZone=UTC&characterEncoding=UTF-8'
printf 'MySQL 用户：'; read -r DB_USER
printf 'MySQL 密码：'; read -rs DB_PASSWORD; printf '\n'
export DB_USER DB_PASSWORD
mvn -f backend/pom.xml clean package
java -jar backend/target/booking-1.0.0.jar --server.address=127.0.0.1
```

浏览器打开 [会序](http://127.0.0.1:8080/)。页面和 API 由同一个 Spring Boot 进程提供。正式库初始化及已有数据库的升级方式见[数据库说明](database/README.md)。

## 体验预订

1. 用 `demo_alice` 或 `demo_bob` 登录，演示口令均为 `mrb-demo-local`。管理员演示账号为 `demo_admin`，使用同一演示口令。
2. 切到明天，筛选 8 人和投影仪，查看空闲房间与推荐结果。明天 14:00–16:00 的 `DEMO-10` 已有预订，`DEMO-30` 可用于对照。选择空闲时段，填写主题并确认。
3. 在「我的预订」查看编号和状态。开始前可取消，签到窗口内可签到。要体验抢订和换房，用普通窗口与无痕窗口分别登录两个账号，先打开同一房间的空闲时段，再先后提交。

## 开发与验收

- [V1.0 合并记录与验证](docs/v1.0-merge.md)
- [功能清单与验收标准](会议室预订系统-功能清单与验收标准.md) · [协作约定](AGENTS.md)
- [前端和独立演示](frontend/README.md) · [后端 API 与测试](backend/README.md)
- [数据库初始化与升级](database/README.md) · [后端与数据库协作约束](后端与数据库协作约束.md)
