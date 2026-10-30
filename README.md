# 深海工作区

一体化个人工作空间：**目标与任务、番茄时钟、课程表、行程表、闪卡、笔记速记** 六大模块。
瑞士现代主义设计（暖米纸面、墨黑文字、单点橙红强调），全站无阴影无渐变，完整适配手机 / 平板 / 电脑三端。

## 功能模块

### 目标与任务 `#/goals`

- 月度 / 季度 / 年度三级目标，用关键结果 KR 拆解为可衡量进度
- 任务清单内嵌同页右栏，勾选完成即自动推进关联 KR
- KR 支持「任务联动 / 手动滑杆」两种进度模式，全部 KR 达成自动标记「已达成」

### 番茄时钟 `#/pomodoro`

- 专注 25 · 深度 50 · 短休 5 · 长休 15 四档时长
- 圆环倒计时，浏览器标签页同步显示剩余时间
- 完成一轮专注或主动中断才记录数据，按天统计

### 课程表 `#/schedule`

- 自定义每周上课天数、节次与作息时间，支持早 / 晚自习与午休配置
- 专属课程库一键排课，可导出 CSV

### 行程表 `#/calendar`

- 月视图记录每日行程与重要事件，支持颜色分类与时间标注
- 小月历快速跳转任意月份

### 闪卡 `#/flashcards`

- 抽认卡 / 选择题卡 / 单词卡三种卡型
- 内置 SM-2 间隔重复算法：按「忘了 / 困难 / 良好 / 简单」四档评分自动拉开复习间隔

### 笔记速记 `#/notes`

- 轻量 Markdown 编辑器（Cherry Markdown 本地 UMD 部署）
- 标签分类、全文搜索、日历视图按天回看记录

### 个人中心 `#/profile`（登录后可见）

- 仪表盘：活动热力图、类型统计、连续活跃天数、成就徽章
- 工作记录：完成任务、新建目标、每轮专注全部留痕（保留最近 800 条）
- 账号设置：昵称 / 头像 / 邮箱 / 密码修改，可一键清除全部个人数据

## 账号与登录

### 认证机制

- **密码**：采用 `scrypt` 哈希 + 每用户独立随机盐（16 字节），使用 `crypto.timingSafeEqual` 常量时间比较，防止计时侧信道攻击
- **登录方式**：账户名或邮箱均可登录，注册时账户名唯一、邮箱为可选，填写后唯一
- **会话**：登录后返回 Bearer token，有效期 **30 天**，存储于 `localStorage` 的 `deepsea.auth.v1`，过期后服务端自动清理并拒绝后续请求
- **密码重置**：凭账户名 + 绑定邮箱自助重置，重置成功后清除该用户全部会话

### 数据同步

- **已登录用户**：
  - 读取：首次打开从服务端 `GET /api/data` 全量拉取，缓存在内存，各页面按需取用
  - 写入：客户端按数据键（如 `deepsea.goals.v1`）防抖 **600ms** 后 `PUT /api/data` 同步到服务端；关闭页面前先 flush 挂起的写入，避免数据丢失
  - 服务端白名单管控 8 个业务键：目标与任务、番茄统计、课程表、行程表、活动记录、闪卡、笔记速记
  - 清除数据时先取消挂起写入，再执行服务端 `DELETE /api/data`，最后作废本地缓存，防止旧数据在删除后回写
- **未登录用户**：可正常使用全部工具，但读取返回空、写入静默跳过，不做任何持久化，也不进入本地存储

### 反馈与联系

- 「联系我们」与「意见反馈」表单提交的数据仅存入 SQLite 数据库，**不发送邮件**，默认以未读状态归档

## 后端架构

- **运行时**：Node 24，零第三方 HTTP 框架（纯 `node:http`）
- **数据库**：Node 22.5+ 内置 `node:sqlite`（`DatabaseSync`），单文件 `server/data/deepsea.db`
- **数据源**：`app_data` 表为云同步的真实 JSON 数据源；`todos`、`goals`、`goal_krs`、`sessions` 等结构化表是 JSON 的投影视图，方便查询与统计
- **外键约束**：已开启 `PRAGMA foreign_keys = ON`，用户删除时级联清理全部关联数据
- **端口**：默认 `3001`，可通过环境变量 `PORT` 覆盖

## 快速开始

### 环境要求

- **Node.js ≥ 22.5**（推荐 **Node 24**）：后端使用内置 `node:sqlite`，低版本会直接报错
- Windows / macOS / Linux 均可，无需安装数据库服务

首次运行先安装依赖：

```bash
npm install
```

### 方式一：生产模式（单端口，推荐）

一条命令完成构建 + 启动后台，前端页面由后台同端口托管：

```bash
npm start
```

该命令等价于依次执行：

```bash
npm run build    # 构建前端到 dist/
npm run server   # 启动后台服务
```

启动成功后终端会输出：

```
深海工作区服务已启动: http://localhost:3001
```

直接访问 **http://localhost:3001** 即可使用完整站点（页面与 API 同源，无跨域问题）。

### 方式二：开发模式（前后端分离，需两个终端）

适合改代码时热更新。**后台必须单独启动**，否则登录、注册、云同步全部不可用。

终端 A —— 启动后台（端口 3001）：

```bash
npm run server
```

终端 B —— 启动前端开发服务器（端口 5173）：

```bash
npm run dev
```

开发服务器已将 `/api` 请求代理到 `http://localhost:3001`（见 `vite.config.js`），因此访问 **http://localhost:5173** 时接口可正常工作。

> 只启动 `npm run dev` 不启动后台，会出现「登录不上」「数据不同步」的现象——这是最常见的原因。

### 后台启动细节

| 项目       | 说明                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------- |
| 启动命令   | `npm run server`（即 `node --disable-warning=ExperimentalWarning server/index.js`）                          |
| 默认端口   | `3001`，被占用时用 `$env:PORT=3002; npm run server`（PowerShell）或 `PORT=3002 npm run server`（bash）覆盖 |
| 数据库文件 | `server/data/deepsea.db`，首次启动自动创建目录与表结构，无需手动初始化                                         |
| 静态托管   | 检测到 `dist/index.html` 时自动托管前端并做 SPA 回退；未构建时根路径返回接口信息提示                           |
| 会话清理   | 启动时清理一次过期 token，之后每 6 小时自动清理                                                                  |
| 数据投影   | 启动时把 `app_data` 中已存在的 JSON 一次性回填到结构化表                                                       |
| 健康检查   | 浏览器访问 `http://localhost:3001/` 返回站点页面；未构建 dist 时返回 `deepsea-workspace-api` 信息            |

后台对外提供的接口：

| 方法       | 路径                    | 用途                          |
| ---------- | ----------------------- | ----------------------------- |
| `POST`   | `/api/register`       | 注册（账户名必填，邮箱可选）  |
| `POST`   | `/api/login`          | 登录，返回 Bearer token       |
| `POST`   | `/api/logout`         | 退出登录，作废当前 token      |
| `POST`   | `/api/reset-password` | 凭账户名 + 绑定邮箱重置密码   |
| `GET`    | `/api/me`             | 读取当前账户资料              |
| `PATCH`  | `/api/me`             | 修改昵称 / 头像 / 邮箱 / 密码 |
| `GET`    | `/api/data`           | 全量拉取当前用户的业务数据    |
| `PUT`    | `/api/data`           | 按数据键写入业务数据          |
| `DELETE` | `/api/data`           | 清除当前用户全部业务数据      |
| `POST`   | `/api/feedback`       | 提交意见反馈                  |
| `POST`   | `/api/contact`        | 提交联系我们表单              |

### 其他命令

```bash
npm run build    # 仅生产构建，输出到 dist/
npm run preview  # 预览生产构建（不含后台，仅看页面）
npm run lint     # oxlint 代码检查
```

### 常见问题

- **登录不上 / 提示未登录**：先确认后台已启动（`npm run server`）；若后台在运行，尝试 `Ctrl + F5` 硬刷新，浏览器可能缓存了旧版前端
- **端口被占用**：`npm run server` 报 `EADDRINUSE` 时，用 `PORT` 环境变量换端口；前端开发模式还需同步修改 `vite.config.js` 中的代理地址
- **`node:sqlite` 报错**：Node 版本低于 22.5，请升级到 Node 24
- **想清空所有数据重来**：停止后台后删除 `server/data/deepsea.db`，下次启动会自动重建空库

## 技术栈

- 前端：[React 19](https://react.dev) + [Vite](https://vite.dev) + [Motion](https://motion.dev)，原生 CSS 变量双主题，无 UI 框架
- 后端：Node 24 内置 `node:http` + `node:sqlite`（零第三方依赖），数据库文件 `server/data/deepsea.db`
- 编辑器：[Cherry Markdown](https://github.com/Tencent/cherry-markdown) UMD 版，本地部署于 `public/vendor/cherry/`
- 深浅双主题，首次访问跟随系统偏好，手动切换后记住选择

## 项目结构

```
todo-app/
├── index.html                  # 入口 HTML（含深色模式防闪烁脚本）
├── server/                     # 后台（Node 内置模块，无第三方依赖）
│   ├── index.js                # HTTP 路由：鉴权 / 数据同步 / 反馈接口 / 静态托管（端口 3001）
│   ├── db.js                   # SQLite 建库建表、JSON 数据投影与回填
│   ├── auth.js                 # scrypt 密码哈希、token 会话校验
│   ├── mailer.js               # SMTP 邮件封装（尚未接入业务流程，当前不发送任何邮件）
│   └── data/deepsea.db         # SQLite 数据库文件（首次启动自动生成，勿提交）
├── public/
│   └── vendor/cherry/          # Cherry Markdown UMD 资源
└── src/
    ├── main.jsx                # 应用挂载
    ├── App.jsx                 # 路由与全局状态
    ├── index.css               # 全部样式（CSS 变量双主题、三档响应式断点）
    ├── components/             # Navbar / Footer / Composer / TaskItem / TimePicker
    ├── lib/                    # data.js（云同步）/ auth.js / activity.js / infoDocs.js
    └── pages/                  # Home / Goals / Pomodoro / Schedule / Calendar
                                # Flashcards / Notes / Profile / Login 及各信息页
```
