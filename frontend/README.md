# 会序 · 会议室预订用户端

用户端使用 HTML、CSS 和原生 JavaScript。默认由 Spring Boot 同源提供页面和 /api 接口。接口不可用时页面提示错误，不会切到模拟数据。[联调记录和表结构差异](../dev/联调记录.md)列出了本轮使用的分支及复现步骤。

## 运行与验证

准备好与后端兼容的 MySQL 数据库，按照 [backend 分支说明](https://github.com/SySH-7/meeting-room-booking/blob/9cdefcf51f461ab27f102eb0c77575f437acb7df/backend/README.md)设置 DB_USER、DB_PASSWORD 和 DB_URL。假设仓库根目录已有 frontend 和 backend 两个目录，在根目录执行以下 PowerShell 命令。也可以将 JAR 路径换成单独检出的后端路径，保持工作目录为前端仓库根目录。

```powershell
mvn -f backend/pom.xml package
& "$env:JAVA_HOME/bin/java.exe" -jar backend/target/booking-0.1.0.jar --server.address=127.0.0.1 '--spring.web.resources.static-locations=file:./frontend/'
```

打开 [本机服务](http://127.0.0.1:8080/)，使用管理员提供的测试账号登录。正式环境使用 HTTPS，按后端要求启用安全 Cookie。前端不存密码、令牌或真实预订数据，仅在浏览器保存收藏的房间编号。

- **登录和权限（FR-01、02）** 登录后显示用户名和角色。退出和会话失效时清空页面上的个人记录。管理员目前可以作为用户预订，管理页面由负责后台的组员提供。
- **查房和推荐（FR-03、12、13）** 根据返回的房间位置、设备和日历构建筛选项。带时段的查询向后端提交人数和全部必需设备，未填人数按 1 人查找。可在列表和日历间切换，使用 Tab、方向键和 Enter 选时段。
- **提交和冲突换房（FR-04、13、14）** 用两个独立浏览器会话登录不同用户，打开相同空闲时段的预订表单。提交冲突时保留原条件，仅列出服务端建议的备选房间，选择后再次确认。普通标签页共用会话 Cookie，请使用普通窗口和隐私窗口分别测试。
- **个人记录（FR-05、06、15）** 按日期和状态筛选，依据 canCancel、canCheckIn 显示操作，取消需二次确认。签到时间、取消及释放原因以服务端记录为准。页面可见时每 30 秒更新，切回标签页也会更新。

## 文件

| 路径 | 作用 |
| --- | --- |
| index.html、styles.css | 登录、页面结构、响应式布局和公共样式 |
| views.js、app.js | 日历、列表及记录渲染，表单和交互 |
| api-service.js | 同源请求、时间和状态转换、错误与冲突处理 |
| rules.js | 前端校验与离线演示规则 |
| demo-service.js | 仅显式开启离线模式时加载 |
| tests | 运行 `npm --prefix frontend test`，使用 Node.js 22 或更高版本，无需安装依赖 |

## 离线预览

没有可用后端时，在仓库根目录运行 `python -m http.server 5176 --bind 127.0.0.1 --directory frontend` 并使用[带演示参数的链接](http://127.0.0.1:5176/?demo=1)。点击登录弹窗中的虚构账号体验。演示数据保存在本浏览器，不会发送给后端。此模式不能验收真实权限、并发和自动任务。

房间图为 AI 生成的场景示意图，图标采用 Lucide，许可见 [lucide-LICENSE](assets/lucide-LICENSE)。页面由 AI 辅助开发，使用前请按课程要求审核。
