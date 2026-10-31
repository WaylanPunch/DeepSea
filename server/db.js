/**
 * SQLite 数据库初始化与访问层。
 * 使用 Node 22.5+ 内置的 node:sqlite（DatabaseSync），无需第三方依赖。
 * 数据库文件位于 server/data/deepsea.db。
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const __dirname = dirname(fileURLToPath(import.meta.url))
// const DATA_DIR = join(__dirname, 'data')
// const DB_PATH = join(DATA_DIR, 'deepsea.db')

// 优先读取环境变量 DB_PATH（以后挂载磁盘时用），没有则回退到当前目录的 data 文件夹
const DB_PATH = process.env.DB_PATH || join(__dirname, 'data', 'deepsea.db')

// 自动从 DB_PATH 中解析出所在的文件夹路径
const DATA_DIR = dirname(DB_PATH)

// 确保该文件夹存在
mkdirSync(DATA_DIR, { recursive: true })

export const db = new DatabaseSync(DB_PATH)

// 开启外键约束（让 sessions 的 ON DELETE CASCADE 生效）
db.exec('PRAGMA foreign_keys = ON')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE,          -- 账户名（登录用，唯一）
  email         TEXT    UNIQUE,                   -- 邮箱（可选项，填写后唯一，也可用于登录）
  password_hash TEXT   NOT NULL,                  -- scrypt 派生密钥（hex）
  salt          TEXT    NOT NULL,                 -- 每个用户独立的随机盐（hex）
  role          TEXT    NOT NULL DEFAULT 'user',  -- user 普通用户 / admin 管理员
  created_at    INTEGER NOT NULL                  -- 注册时间（毫秒时间戳）
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,                 -- 随机会话令牌
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL                     -- 过期时间（30 天）
);

CREATE TABLE IF NOT EXISTS app_data (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT    NOT NULL,                    -- 数据键（如任务清单、目标、番茄统计）
  value      TEXT    NOT NULL DEFAULT '',         -- 数据负载（JSON 字符串）
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- 结构化业务表：把 app_data 里的 JSON 同步投影为可查询的关系数据
CREATE TABLE IF NOT EXISTS todos (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,                    -- 前端生成的 UUID
  text       TEXT    NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  position   INTEGER NOT NULL DEFAULT 0,          -- 数组顺序，保持前端排序
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS goals (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  period     TEXT    NOT NULL,                    -- month / quarter / year
  title      TEXT    NOT NULL,
  created    INTEGER NOT NULL,                    -- 创建时间（毫秒时间戳）
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS goal_krs (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_id    TEXT    NOT NULL,
  id         TEXT    NOT NULL,
  text       TEXT    NOT NULL,
  mode       TEXT    NOT NULL DEFAULT 'tasks',    -- tasks（任务联动）/ manual（手动进度）
  value      INTEGER NOT NULL DEFAULT 0,          -- 手动模式下的进度 0–100
  position   INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, goal_id) REFERENCES goals(user_id, id) ON DELETE CASCADE
);

-- 关键结果与任务的联动关系（多对多）
CREATE TABLE IF NOT EXISTS kr_tasks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kr_id   TEXT    NOT NULL,
  todo_id TEXT    NOT NULL,
  PRIMARY KEY (user_id, kr_id, todo_id),
  FOREIGN KEY (user_id, kr_id) REFERENCES goal_krs(user_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pomodoro_days (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT    NOT NULL,                    -- YYYY-MM-DD
  focus_done INTEGER NOT NULL DEFAULT 0,
  breaks     INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

-- 课程表：课程库 + 课表格子 + 课表设置
CREATE TABLE IF NOT EXISTS courses (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  teacher    TEXT    NOT NULL DEFAULT '',
  location   TEXT    NOT NULL DEFAULT '',
  note       TEXT    NOT NULL DEFAULT '',
  color      TEXT    NOT NULL DEFAULT 'accent',
  position   INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS schedule_cells (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        INTEGER NOT NULL,                    -- 0=周一 … 6=周日
  period     INTEGER NOT NULL,                    -- 0=第 1 节…；-1=早自习；999=晚自习
  course_id  TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, period),
  FOREIGN KEY (user_id, course_id) REFERENCES courses(user_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS schedule_settings (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE PRIMARY KEY,
  title         TEXT    NOT NULL DEFAULT '我的课程表',
  subtitle      TEXT    NOT NULL DEFAULT '',
  days          INTEGER NOT NULL DEFAULT 5,
  periods       INTEGER NOT NULL DEFAULT 6,
  start_time    TEXT    NOT NULL DEFAULT '08:30',
  period_len    INTEGER NOT NULL DEFAULT 50,
  break_len     INTEGER NOT NULL DEFAULT 10,
  lunch_after   INTEGER NOT NULL DEFAULT 0,
  lunch_len     INTEGER NOT NULL DEFAULT 120,
  morning_study INTEGER NOT NULL DEFAULT 1,       -- 是否显示早自习行
  morning_time  TEXT    NOT NULL DEFAULT '07:00',
  morning_len   INTEGER NOT NULL DEFAULT 40,
  evening_study INTEGER NOT NULL DEFAULT 1,       -- 是否显示晚自习行
  evening_time  TEXT    NOT NULL DEFAULT '19:00',
  evening_len   INTEGER NOT NULL DEFAULT 90,
  updated_at    INTEGER NOT NULL
);

-- 行程表：日历事件
CREATE TABLE IF NOT EXISTS calendar_events (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  date       TEXT    NOT NULL,                    -- YYYY-MM-DD
  start_time TEXT    NOT NULL DEFAULT '',
  end_time   TEXT    NOT NULL DEFAULT '',
  color      TEXT    NOT NULL DEFAULT 'accent',
  note       TEXT    NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_goal_krs_goal ON goal_krs(user_id, goal_id);
CREATE INDEX IF NOT EXISTS idx_kr_tasks_todo ON kr_tasks(user_id, todo_id);
CREATE INDEX IF NOT EXISTS idx_calendar_events_date ON calendar_events(user_id, date);

-- 闪卡：卡组
CREATE TABLE IF NOT EXISTS flashcard_decks (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

-- 闪卡：卡片（删除卡组会级联删除卡片）；content 为按卡型区分的 JSON 负载
CREATE TABLE IF NOT EXISTS flashcard_cards (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  deck_id    TEXT    NOT NULL,
  type       TEXT    NOT NULL,                    -- flash | choice | word
  content    TEXT    NOT NULL DEFAULT '{}',
  ef         REAL    NOT NULL DEFAULT 2.5,        -- SM-2 难度因子
  interval   REAL    NOT NULL DEFAULT 0,          -- 复习间隔（天）
  reps       INTEGER NOT NULL DEFAULT 0,          -- 连续答对次数
  lapses     INTEGER NOT NULL DEFAULT 0,          -- 遗忘次数
  due        INTEGER NOT NULL DEFAULT 0,          -- 下次到期时间戳
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, deck_id) REFERENCES flashcard_decks(user_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_flashcard_cards_deck ON flashcard_cards(user_id, deck_id);
CREATE INDEX IF NOT EXISTS idx_flashcard_cards_due ON flashcard_cards(user_id, due);

-- 笔记速记：Markdown 笔记，tags 为字符串数组 JSON
CREATE TABLE IF NOT EXISTS notes (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  title      TEXT    NOT NULL DEFAULT '',
  content    TEXT    NOT NULL DEFAULT '',
  tags       TEXT    NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(user_id, updated_at);

-- 履历库：档案信息与当前选中的简历版本（每用户一条）
CREATE TABLE IF NOT EXISTS resume_profiles (
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE PRIMARY KEY,
  name             TEXT    NOT NULL DEFAULT '',
  role             TEXT    NOT NULL DEFAULT '',
  phone            TEXT    NOT NULL DEFAULT '',
  email            TEXT    NOT NULL DEFAULT '',
  city             TEXT    NOT NULL DEFAULT '',
  site             TEXT    NOT NULL DEFAULT '',
  active_resume_id TEXT    NOT NULL DEFAULT '',
  updated_at       INTEGER NOT NULL
);

-- 履历库：STAR 素材（情境 / 任务 / 行动 / 结果），tags 为字符串数组 JSON
CREATE TABLE IF NOT EXISTS resume_materials (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  title      TEXT    NOT NULL DEFAULT '',
  situation  TEXT    NOT NULL DEFAULT '',
  task       TEXT    NOT NULL DEFAULT '',
  action     TEXT    NOT NULL DEFAULT '',
  result     TEXT    NOT NULL DEFAULT '',
  tags       TEXT    NOT NULL DEFAULT '[]',
  position   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

-- 履历库：简历版本（template：plain / bold / accent）
CREATE TABLE IF NOT EXISTS resume_versions (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  name       TEXT    NOT NULL DEFAULT '',
  template   TEXT    NOT NULL DEFAULT 'plain',
  summary    TEXT    NOT NULL DEFAULT '',
  education  TEXT    NOT NULL DEFAULT '',
  skills     TEXT    NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

-- 履历库：简历版本引用的素材（多对多）
CREATE TABLE IF NOT EXISTS resume_version_materials (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resume_id   TEXT    NOT NULL,
  material_id TEXT    NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, resume_id, material_id),
  FOREIGN KEY (user_id, resume_id) REFERENCES resume_versions(user_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, material_id) REFERENCES resume_materials(user_id, id) ON DELETE CASCADE
);

-- 履历库：投递记录（status：saved / applied / interview / offer）
CREATE TABLE IF NOT EXISTS resume_applications (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT    NOT NULL,
  company    TEXT    NOT NULL DEFAULT '',
  role       TEXT    NOT NULL DEFAULT '',
  status     TEXT    NOT NULL DEFAULT 'saved',
  date       TEXT    NOT NULL DEFAULT '',
  note       TEXT    NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_resume_materials_updated ON resume_materials(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_resume_applications_status ON resume_applications(user_id, status);

-- 用户反馈：意见反馈表单收集，登录用户可回填账户信息，未登录也可提交
CREATE TABLE IF NOT EXISTS feedbacks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL DEFAULT '',
  email      TEXT    NOT NULL DEFAULT '',
  age        INTEGER,
  education  TEXT    NOT NULL DEFAULT '',
  major      TEXT    NOT NULL DEFAULT '',
  status     TEXT    NOT NULL DEFAULT '',
  likes      TEXT    NOT NULL DEFAULT '',
  dislikes   TEXT    NOT NULL DEFAULT '',
  suggestion TEXT    NOT NULL DEFAULT '',
  is_read    INTEGER NOT NULL DEFAULT 0,          -- 管理员侧：是否存在待处理的新内容（用户消息未读）
  handle_status INTEGER NOT NULL DEFAULT 0,       -- 0 待处理 / 1 已回复 / 2 已关闭
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0           -- 最后一条消息时间，用于最新活动排序
);

CREATE INDEX IF NOT EXISTS idx_feedbacks_user ON feedbacks(user_id);
CREATE INDEX IF NOT EXISTS idx_feedbacks_created ON feedbacks(created_at);

-- 联系我们：用户通过联系表单提交的消息，作为工单主表（默认未读）
CREATE TABLE IF NOT EXISTS contacts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL DEFAULT '',
  email      TEXT    NOT NULL DEFAULT '',
  subject    TEXT    NOT NULL DEFAULT '',
  category   TEXT    NOT NULL DEFAULT '',
  content    TEXT    NOT NULL DEFAULT '',
  is_read    INTEGER NOT NULL DEFAULT 0,          -- 管理员侧：是否存在待处理的新内容
  handle_status INTEGER NOT NULL DEFAULT 0,       -- 0 待处理 / 1 已回复 / 2 已关闭
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_contacts_user ON contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_contacts_created ON contacts(created_at);

-- 联系我们：对话记录（首条为 contacts.content，后续为双方回复）
CREATE TABLE IF NOT EXISTS contact_replies (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  sender     TEXT    NOT NULL,                    -- user / admin
  content    TEXT    NOT NULL DEFAULT '',
  is_read    INTEGER NOT NULL DEFAULT 0,          -- 0 未读 / 1 已读（对接收方而言）
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contact_replies_contact ON contact_replies(contact_id, created_at);

-- 意见反馈：对话记录（首条为 feedbacks.suggestion，后续为双方回复）
CREATE TABLE IF NOT EXISTS feedback_replies (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  feedback_id INTEGER NOT NULL REFERENCES feedbacks(id) ON DELETE CASCADE,
  sender     TEXT    NOT NULL,                    -- user / admin
  content    TEXT    NOT NULL DEFAULT '',
  is_read    INTEGER NOT NULL DEFAULT 0,          -- 0 未读 / 1 已读（对接收方而言）
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feedback_replies_feedback ON feedback_replies(feedback_id, created_at);

-- 系统消息：推送给用户的通知（系统提醒 / 任务成就 / 官方通知等）
CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT    NOT NULL,
  content    TEXT    NOT NULL DEFAULT '',
  type       TEXT    NOT NULL DEFAULT 'system',   -- system / task / achievement / official
  is_read    INTEGER NOT NULL DEFAULT 0,          -- 0 未读 / 1 已读
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(user_id, is_read);

-- 官方通知：面向所有用户的广播消息（不绑定 user_id）。
-- 用户只看到自己注册当天及之后发布的通知。
-- read_user_ids 存已读用户的 id，逗号分隔（如 "1,3,7"），空串表示无人已读。
-- delete_user_ids 存已删除该通知的用户 id，逗号分隔；用户的 id 在此列表中时不再显示给该用户。
CREATE TABLE IF NOT EXISTS notifications (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  title           TEXT    NOT NULL,
  content         TEXT    NOT NULL DEFAULT '',
  type            TEXT    NOT NULL DEFAULT 'official', -- 通知类型，默认 official
  read_user_ids   TEXT    NOT NULL DEFAULT '',         -- 已读用户 id 列表，逗号分隔
  delete_user_ids TEXT    NOT NULL DEFAULT '',         -- 已删除该通知的用户 id 列表，逗号分隔
  created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);
`)

/* ---------- 轻量迁移：为已存在的库补充新列（node:sqlite 不支持 ADD COLUMN IF NOT EXISTS） ---------- */

function ensureColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
}

// 昵称（展示名，缺省回退为账户名）；头像为压缩后的 data URL，可空
ensureColumn('users', 'display_name', 'display_name TEXT')
ensureColumn('users', 'avatar', 'avatar TEXT')
// 账户角色：user 普通用户 / admin 管理员（存量库迁移，默认 user）
ensureColumn('users', 'role', "role TEXT NOT NULL DEFAULT 'user'")

// 课程表：早/晚自习设置字段（存量库迁移）
ensureColumn('schedule_settings', 'morning_study', 'morning_study INTEGER NOT NULL DEFAULT 1')
ensureColumn('schedule_settings', 'morning_time', "morning_time TEXT NOT NULL DEFAULT '07:00'")
ensureColumn('schedule_settings', 'morning_len', 'morning_len INTEGER NOT NULL DEFAULT 40')
ensureColumn('schedule_settings', 'evening_study', 'evening_study INTEGER NOT NULL DEFAULT 1')
ensureColumn('schedule_settings', 'evening_time', "evening_time TEXT NOT NULL DEFAULT '19:00'")
ensureColumn('schedule_settings', 'evening_len', 'evening_len INTEGER NOT NULL DEFAULT 90')

// 反馈与联系消息的已读标记（0 未读 / 1 已读），存量库补充该列
ensureColumn('feedbacks', 'is_read', 'is_read INTEGER NOT NULL DEFAULT 0')
ensureColumn('contacts', 'is_read', 'is_read INTEGER NOT NULL DEFAULT 0')

// 工单对话：handle_status（0 待处理 / 1 已回复 / 2 已关闭）与 updated_at（最后活动时间），存量库补充该列
ensureColumn('contacts', 'handle_status', 'handle_status INTEGER NOT NULL DEFAULT 0')
ensureColumn('contacts', 'updated_at', 'updated_at INTEGER NOT NULL DEFAULT 0')
ensureColumn('feedbacks', 'handle_status', 'handle_status INTEGER NOT NULL DEFAULT 0')
ensureColumn('feedbacks', 'updated_at', 'updated_at INTEGER NOT NULL DEFAULT 0')

// updated_at 列依赖 ensureColumn 迁移，故在迁移后创建相关索引
db.exec('CREATE INDEX IF NOT EXISTS idx_contacts_updated ON contacts(updated_at)')
db.exec('CREATE INDEX IF NOT EXISTS idx_feedbacks_updated ON feedbacks(updated_at)')

// 官方通知：type（默认 official）、read_user_ids / delete_user_ids（用户 id 列表，逗号分隔），存量库补充该列
ensureColumn('notifications', 'type', "type TEXT NOT NULL DEFAULT 'official'")
ensureColumn('notifications', 'read_user_ids', "read_user_ids TEXT NOT NULL DEFAULT ''")
ensureColumn('notifications', 'delete_user_ids', "delete_user_ids TEXT NOT NULL DEFAULT ''")

/* ---------- 首个账户自动提升为管理员 ---------- */
// 注册时间最早的账户默认设为 admin，便于部署后第一时间管理后台；
// 若需更多管理员，可直接在数据库 UPDATE users SET role='admin' WHERE id=?
try {
  const first = db.prepare(
    `SELECT id FROM users ORDER BY created_at ASC LIMIT 1`,
  ).get()
  if (first) {
    db.prepare(`UPDATE users SET role = 'admin' WHERE id = ? AND (role IS NULL OR role = 'user')`).run(first.id)
  }
} catch (err) {
  console.error('管理员初始化失败：', err.message)
}

/* ---------- 预编译语句 ---------- */

export const stmts = {
  insertUser: db.prepare(
    `INSERT INTO users (username, email, password_hash, salt, created_at, role)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ),
  // 按用户名或邮箱查找账户（登录入口两者皆可）
  findByAccount: db.prepare(
    `SELECT * FROM users WHERE username = ? OR email = ?`,
  ),
  findByUsername: db.prepare(`SELECT * FROM users WHERE username = ?`),
  findByEmail: db.prepare(`SELECT * FROM users WHERE email = ?`),

  insertSession: db.prepare(
    `INSERT INTO sessions (token, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`,
  ),
  findSession: db.prepare(`SELECT * FROM sessions WHERE token = ?`),
  deleteSession: db.prepare(`DELETE FROM sessions WHERE token = ?`),
  deleteUserSessions: db.prepare(`DELETE FROM sessions WHERE user_id = ?`),
  deleteExpiredSessions: db.prepare(`DELETE FROM sessions WHERE expires_at < ?`),

  getData: db.prepare(`SELECT value FROM app_data WHERE user_id = ? AND key = ?`),
  getAllData: db.prepare(`SELECT key, value FROM app_data WHERE user_id = ?`),
  clearUserData: db.prepare(`DELETE FROM app_data WHERE user_id = ?`),
  upsertData: db.prepare(
    `INSERT INTO app_data (user_id, key, value, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value,
                                              updated_at = excluded.updated_at`,
  ),

  /* 结构化投影：任务 */
  deleteUserTodos: db.prepare(`DELETE FROM todos WHERE user_id = ?`),
  insertTodo: db.prepare(
    `INSERT INTO todos (user_id, id, text, done, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ),

  /* 结构化投影：目标 + 关键结果 + 任务联动（删除 goals 会级联删除 krs 与 kr_tasks） */
  deleteUserGoals: db.prepare(`DELETE FROM goals WHERE user_id = ?`),
  insertGoal: db.prepare(
    `INSERT INTO goals (user_id, id, period, title, created, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ),
  insertGoalKr: db.prepare(
    `INSERT INTO goal_krs (user_id, goal_id, id, text, mode, value, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertKrTask: db.prepare(
    `INSERT INTO kr_tasks (user_id, kr_id, todo_id)
     VALUES (?, ?, ?)`,
  ),

  /* 结构化投影：番茄钟（按天累计） */
  upsertPomodoroDay: db.prepare(
    `INSERT INTO pomodoro_days (user_id, day, focus_done, breaks, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, day) DO UPDATE SET focus_done = excluded.focus_done,
                                             breaks = excluded.breaks,
                                             updated_at = excluded.updated_at`,
  ),
  deleteUserPomodoroDays: db.prepare(`DELETE FROM pomodoro_days WHERE user_id = ?`),

  /* 结构化投影：课程表（删除 courses 会级联删除 schedule_cells） */
  deleteUserCourses: db.prepare(`DELETE FROM courses WHERE user_id = ?`),
  insertCourse: db.prepare(
    `INSERT INTO courses (user_id, id, name, teacher, location, note, color, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertScheduleCell: db.prepare(
    `INSERT INTO schedule_cells (user_id, day, period, course_id, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ),
  upsertScheduleSettings: db.prepare(
    `INSERT INTO schedule_settings
       (user_id, title, subtitle, days, periods, start_time, period_len, break_len, lunch_after, lunch_len,
        morning_study, morning_time, morning_len, evening_study, evening_time, evening_len, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       title = excluded.title,
       subtitle = excluded.subtitle,
       days = excluded.days,
       periods = excluded.periods,
       start_time = excluded.start_time,
       period_len = excluded.period_len,
       break_len = excluded.break_len,
       lunch_after = excluded.lunch_after,
       lunch_len = excluded.lunch_len,
       morning_study = excluded.morning_study,
       morning_time = excluded.morning_time,
       morning_len = excluded.morning_len,
       evening_study = excluded.evening_study,
       evening_time = excluded.evening_time,
       evening_len = excluded.evening_len,
       updated_at = excluded.updated_at`,
  ),
  deleteUserScheduleSettings: db.prepare(`DELETE FROM schedule_settings WHERE user_id = ?`),

  /* 结构化投影：行程表（日历事件） */
  deleteUserCalendarEvents: db.prepare(`DELETE FROM calendar_events WHERE user_id = ?`),
  insertCalendarEvent: db.prepare(
    `INSERT INTO calendar_events (user_id, id, title, date, start_time, end_time, color, note, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),

  /* 结构化投影：闪卡（删除 decks 会级联删除 cards） */
  deleteUserDecks: db.prepare(`DELETE FROM flashcard_decks WHERE user_id = ?`),
  insertDeck: db.prepare(
    `INSERT INTO flashcard_decks (user_id, id, name, note, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertCard: db.prepare(
    `INSERT INTO flashcard_cards (user_id, id, deck_id, type, content, ef, interval, reps, lapses, due, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),

  /* 结构化投影：笔记速记 */
  deleteUserNotes: db.prepare(`DELETE FROM notes WHERE user_id = ?`),
  insertNote: db.prepare(
    `INSERT INTO notes (user_id, id, title, content, tags, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ),

  /* 结构化投影：履历库（删除 versions 会级联删除 version_materials） */
  deleteUserResumeProfiles: db.prepare(`DELETE FROM resume_profiles WHERE user_id = ?`),
  deleteUserResumeMaterials: db.prepare(`DELETE FROM resume_materials WHERE user_id = ?`),
  deleteUserResumeVersions: db.prepare(`DELETE FROM resume_versions WHERE user_id = ?`),
  deleteUserResumeApplications: db.prepare(`DELETE FROM resume_applications WHERE user_id = ?`),
  upsertResumeProfile: db.prepare(
    `INSERT INTO resume_profiles (user_id, name, role, phone, email, city, site, active_resume_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       name = excluded.name,
       role = excluded.role,
       phone = excluded.phone,
       email = excluded.email,
       city = excluded.city,
       site = excluded.site,
       active_resume_id = excluded.active_resume_id,
       updated_at = excluded.updated_at`,
  ),
  insertResumeMaterial: db.prepare(
    `INSERT INTO resume_materials (user_id, id, title, situation, task, action, result, tags, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertResumeVersion: db.prepare(
    `INSERT INTO resume_versions (user_id, id, name, template, summary, education, skills, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertResumeVersionMaterial: db.prepare(
    `INSERT INTO resume_version_materials (user_id, resume_id, material_id, position)
     VALUES (?, ?, ?, ?)`,
  ),
  insertResumeApplication: db.prepare(
    `INSERT INTO resume_applications (user_id, id, company, role, status, date, note, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),

  /* 用户反馈（工单主消息） */
  insertFeedback: db.prepare(
    `INSERT INTO feedbacks (user_id, name, email, age, education, major, status, likes, dislikes, suggestion, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),

  /* 联系表单（工单主消息） */
  insertContact: db.prepare(
    `INSERT INTO contacts (user_id, name, email, subject, category, content, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ),

  /* 系统消息 */
  insertMessage: db.prepare(
    `INSERT INTO messages (user_id, title, content, type, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ),
  getMessagesByUser: db.prepare(
    `SELECT id, title, content, type, is_read, created_at
     FROM messages WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
  ),
  countMessagesByUser: db.prepare(
    `SELECT COUNT(*) AS total FROM messages WHERE user_id = ?`,
  ),
  countUnreadMessages: db.prepare(
    `SELECT COUNT(*) AS unread FROM messages WHERE user_id = ? AND is_read = 0`,
  ),
  markMessageRead: db.prepare(
    `UPDATE messages SET is_read = 1 WHERE id = ? AND user_id = ?`,
  ),
  markAllMessagesRead: db.prepare(
    `UPDATE messages SET is_read = 1 WHERE user_id = ?`,
  ),
  deleteMessage: db.prepare(
    `DELETE FROM messages WHERE id = ? AND user_id = ?`,
  ),

  /* 官方通知（广播，所有用户可见注册时间之后的通知） */
  insertNotification: db.prepare(
    `INSERT INTO notifications (title, content, type, read_user_ids, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ),
  // 查询某用户可见的通知：排除该用户已删除的（delete_user_ids 不含其 id）。
  // 参数顺序：userId, limit, offset
  getNotifications: db.prepare(
    `SELECT id, title, content, type, read_user_ids, created_at
     FROM notifications
     WHERE NOT (',' || delete_user_ids || ',' LIKE '%,' || ? || ',%')
     ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
  ),
  // 统计某用户可见的通知总数（排除已删除）
  countNotifications: db.prepare(
    `SELECT COUNT(*) AS total FROM notifications
     WHERE NOT (',' || delete_user_ids || ',' LIKE '%,' || ? || ',%')`,
  ),
  // 统计某用户未读通知数：read_user_ids 不包含该用户 id 即未读，且未被该用户删除。
  // 用前后加逗号的 LIKE 精确匹配，避免 "1" 误匹配 "11"。
  countUnreadNotifications: db.prepare(
    `SELECT COUNT(*) AS unread FROM notifications
     WHERE NOT (',' || read_user_ids || ',' LIKE '%,' || ? || ',%')
       AND NOT (',' || delete_user_ids || ',' LIKE '%,' || ? || ',%')`,
  ),
  // 标记已读：把用户 id 追加到 read_user_ids（若尚未存在）。
  // 用 CASE WHEN 避免重复追加。
  markNotificationRead: db.prepare(
    `UPDATE notifications
     SET read_user_ids = CASE
       WHEN ',' || read_user_ids || ',' LIKE '%,' || ? || ',%' THEN read_user_ids
       ELSE TRIM(read_user_ids || ',' || ?, ',')
     END
     WHERE id = ?`,
  ),
  // 用户端删除：把用户 id 追加到 delete_user_ids（若尚未存在），该通知不再显示给该用户。
  deleteNotificationForUser: db.prepare(
    `UPDATE notifications
     SET delete_user_ids = CASE
       WHEN ',' || delete_user_ids || ',' LIKE '%,' || ? || ',%' THEN delete_user_ids
       ELSE TRIM(delete_user_ids || ',' || ?, ',')
     END
     WHERE id = ?`,
  ),
  // 管理员端删除：彻底删除该通知
  deleteNotification: db.prepare(`DELETE FROM notifications WHERE id = ?`),
  // 公开：更新日志（type=updates），所有访客可见
  getUpdateLogs: db.prepare(
    `SELECT id, title, content, created_at
     FROM notifications WHERE type = 'updates'
     ORDER BY created_at DESC, id DESC`,
  ),

  /* 管理员：联系消息管理 */
  getAllContacts: db.prepare(
    `SELECT c.id, c.user_id, c.name, c.email, c.subject, c.category, c.content, c.is_read, c.handle_status, c.created_at, c.updated_at,
            (SELECT COUNT(*) FROM contact_replies r WHERE r.contact_id = c.id AND r.sender = 'user' AND r.is_read = 0) AS unread_reply_count
     FROM contacts c ORDER BY c.updated_at DESC, c.id DESC LIMIT ? OFFSET ?`,
  ),
  countContacts: db.prepare(`SELECT COUNT(*) AS total FROM contacts`),
  getContactById: db.prepare(
    `SELECT id, user_id, name, email, subject, category, content, is_read, handle_status, created_at, updated_at
     FROM contacts WHERE id = ?`,
  ),
  markContactRead: db.prepare(`UPDATE contacts SET is_read = 1 WHERE id = ?`),
  deleteContact: db.prepare(`DELETE FROM contacts WHERE id = ?`),

  /* 联系消息：对话记录 */
  getContactReplies: db.prepare(
    `SELECT id, contact_id, sender, content, is_read, created_at
     FROM contact_replies WHERE contact_id = ? ORDER BY created_at ASC, id ASC`,
  ),
  insertContactReply: db.prepare(
    `INSERT INTO contact_replies (contact_id, sender, content, is_read, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ),
  touchContact: db.prepare(
    `UPDATE contacts SET updated_at = ?, handle_status = ? WHERE id = ?`,
  ),
  // 管理员统计：发给管理员（sender=user）且未读的回复数 = 待处理新工单/追问
  countContactsAdminUnreadReplies: db.prepare(
    `SELECT COUNT(*) AS total FROM contact_replies
     WHERE sender = 'user' AND is_read = 0`,
  ),
  // 管理员统计：未读工单（ticket 未读）+ 未读用户回复
  countContactsAdminUnread: db.prepare(
    `SELECT COUNT(DISTINCT c.id) AS total
     FROM contacts c
     LEFT JOIN contact_replies r ON r.contact_id = c.id AND r.sender = 'user' AND r.is_read = 0
     WHERE c.is_read = 0 OR r.id IS NOT NULL`,
  ),
  // 管理员统计：有未读用户回复的工单数（用于列表红点展示）
  markContactRepliesReadByAdmin: db.prepare(
    `UPDATE contact_replies SET is_read = 1 WHERE contact_id = ? AND sender = 'user'`,
  ),

  /* 管理员：用户反馈管理 */
  getAllFeedbacks: db.prepare(
    `SELECT f.id, f.user_id, f.name, f.email, f.age, f.education, f.major, f.status, f.likes, f.dislikes, f.suggestion, f.is_read, f.handle_status, f.created_at, f.updated_at,
            (SELECT COUNT(*) FROM feedback_replies r WHERE r.feedback_id = f.id AND r.sender = 'user' AND r.is_read = 0) AS unread_reply_count
     FROM feedbacks f ORDER BY f.updated_at DESC, f.id DESC LIMIT ? OFFSET ?`,
  ),
  countFeedbacks: db.prepare(`SELECT COUNT(*) AS total FROM feedbacks`),
  getFeedbackById: db.prepare(
    `SELECT id, user_id, name, email, age, education, major, status, likes, dislikes, suggestion, is_read, handle_status, created_at, updated_at
     FROM feedbacks WHERE id = ?`,
  ),
  markFeedbackRead: db.prepare(`UPDATE feedbacks SET is_read = 1 WHERE id = ?`),
  deleteFeedback: db.prepare(`DELETE FROM feedbacks WHERE id = ?`),

  /* 反馈消息：对话记录 */
  getFeedbackReplies: db.prepare(
    `SELECT id, feedback_id, sender, content, is_read, created_at
     FROM feedback_replies WHERE feedback_id = ? ORDER BY created_at ASC, id ASC`,
  ),
  insertFeedbackReply: db.prepare(
    `INSERT INTO feedback_replies (feedback_id, sender, content, is_read, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ),
  touchFeedback: db.prepare(
    `UPDATE feedbacks SET updated_at = ?, handle_status = ? WHERE id = ?`,
  ),
  countFeedbacksAdminUnreadReplies: db.prepare(
    `SELECT COUNT(*) AS total FROM feedback_replies
     WHERE sender = 'user' AND is_read = 0`,
  ),
  countFeedbacksAdminUnread: db.prepare(
    `SELECT COUNT(DISTINCT f.id) AS total
     FROM feedbacks f
     LEFT JOIN feedback_replies r ON r.feedback_id = f.id AND r.sender = 'user' AND r.is_read = 0
     WHERE f.is_read = 0 OR r.id IS NOT NULL`,
  ),
  markFeedbackRepliesReadByAdmin: db.prepare(
    `UPDATE feedback_replies SET is_read = 1 WHERE feedback_id = ? AND sender = 'user'`,
  ),

  /* 用户侧：我的联系工单 */
  getMyContacts: db.prepare(
    `SELECT c.id, c.user_id, c.name, c.email, c.subject, c.category, c.content, c.is_read, c.handle_status, c.created_at, c.updated_at,
            (SELECT COUNT(*) FROM contact_replies r WHERE r.contact_id = c.id AND r.sender = 'admin' AND r.is_read = 0) AS unread_reply_count
     FROM contacts c WHERE c.user_id = ? ORDER BY c.updated_at DESC, c.id DESC`,
  ),
  getMyContactById: db.prepare(
    `SELECT id, user_id, name, email, subject, category, content, is_read, handle_status, created_at, updated_at
     FROM contacts WHERE id = ? AND user_id = ?`,
  ),
  markContactRepliesReadByUser: db.prepare(
    `UPDATE contact_replies SET is_read = 1 WHERE contact_id = ? AND sender = 'admin'`,
  ),
  countContactsUserUnreadReplies: db.prepare(
    `SELECT COUNT(*) AS total FROM contact_replies
     WHERE sender = 'admin' AND is_read = 0
       AND contact_id IN (SELECT id FROM contacts WHERE user_id = ?)`,
  ),

  /* 用户侧：我的反馈工单 */
  getMyFeedbacks: db.prepare(
    `SELECT f.id, f.user_id, f.name, f.email, f.age, f.education, f.major, f.status, f.likes, f.dislikes, f.suggestion, f.is_read, f.handle_status, f.created_at, f.updated_at,
            (SELECT COUNT(*) FROM feedback_replies r WHERE r.feedback_id = f.id AND r.sender = 'admin' AND r.is_read = 0) AS unread_reply_count
     FROM feedbacks f WHERE f.user_id = ? ORDER BY f.updated_at DESC, f.id DESC`,
  ),
  getMyFeedbackById: db.prepare(
    `SELECT id, user_id, name, email, age, education, major, status, likes, dislikes, suggestion, is_read, handle_status, created_at, updated_at
     FROM feedbacks WHERE id = ? AND user_id = ?`,
  ),
  markFeedbackRepliesReadByUser: db.prepare(
    `UPDATE feedback_replies SET is_read = 1 WHERE feedback_id = ? AND sender = 'admin'`,
  ),
  countFeedbacksUserUnreadReplies: db.prepare(
    `SELECT COUNT(*) AS total FROM feedback_replies
     WHERE sender = 'admin' AND is_read = 0
       AND feedback_id IN (SELECT id FROM feedbacks WHERE user_id = ?)`,
  ),

  /* 管理员：按 id 查用户 */
  getUserById: db.prepare(`SELECT id, username, email, display_name, avatar, role, created_at FROM users WHERE id = ?`),
}

/** 清理过期会话（服务启动与定时调用） */
export function purgeExpiredSessions() {
  stmts.deleteExpiredSessions.run(Date.now())
}
