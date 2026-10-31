/**
 * 深海工作区 — 零依赖后端服务（node:http + node:sqlite）。
 *
 * 职责：
 *  1. 账户 API：注册 / 登录 / 登出 / 当前用户
 *  2. 个人数据 API：按登录用户读写任务清单、目标、番茄统计（JSON）
 *  3. 生产模式下托管 dist/ 构建产物（单端口部署，SPA 回退到 index.html）
 *
 * 开发模式：前端 Vite (5173) 通过 /api 代理到本服务 (3001)。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, stmts, purgeExpiredSessions } from './db.js'
import {
  createSession,
  hashPassword,
  publicUser,
  resolveSession,
  verifyPassword,
} from './auth.js'
const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST_DIR = join(__dirname, '..', 'dist')
const PORT = process.env.PORT ? Number(process.env.PORT) : 3001

/** 允许同步的个人数据键白名单，避免接口被当作任意 KV 存储 */
const DATA_KEYS = new Set([
  'task-index.todos.v1',
  'deepsea.goals.v1',
  'task-index.pomodoro.v1',
  'deepsea.schedule.v1',
  'deepsea.calendar.v1',
  'deepsea.activity.v1',
  'deepsea.cards.v1',
  'deepsea.notes.v1',
  'deepsea.resume.v1',
])

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/* ---------- 小工具 ---------- */

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

/** 读取并解析 JSON 请求体（限制 1MB） */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 1_000_000) {
        reject(Object.assign(new Error('payload too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** 从 Authorization 头解析 Bearer 令牌并返回会话用户 */
function authenticate(req) {
  const header = req.headers.authorization ?? ''
  const match = /^Bearer (.+)$/.exec(header)
  const session = resolveSession(match?.[1])
  if (!session) return null
  return {
    token: match[1],
    userId: session.user_id,
  }
}

/* ---------- 业务处理 ---------- */

async function handleRegister(req, res) {
  const body = await readJsonBody(req)
  const username = String(body.username ?? '').trim()
  const password = String(body.password ?? '')
  const email = String(body.email ?? '').trim()

  // 入参校验
  if (!USERNAME_RE.test(username)) {
    return sendJson(res, 400, { error: '账户名为 3–20 位字母、数字或下划线' })
  }
  if (password.length < 6 || password.length > 64) {
    return sendJson(res, 400, { error: '密码长度需为 6–64 位' })
  }
  if (email && !EMAIL_RE.test(email)) {
    return sendJson(res, 400, { error: '邮箱格式不正确' })
  }
  if (stmts.findByUsername.get(username)) {
    return sendJson(res, 409, { error: '该账户名已被注册' })
  }
  if (email && stmts.findByEmail.get(email)) {
    return sendJson(res, 409, { error: '该邮箱已被注册' })
  }

  const { salt, hash } = hashPassword(password)
  // 数据库中尚无管理员 → 注册的第一个用户自动提升为 admin（便于全新部署后直接管理后台）
  const adminCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n
  const isFirstAdmin = adminCount === 0
  const role = isFirstAdmin ? 'admin' : 'user'
  const info = stmts.insertUser.run(username, email || null, hash, salt, Date.now(), role)
  const userId = Number(info.lastInsertRowid)
  const { token } = createSession(userId)
  const user = stmts.findByUsername.get(username)

  return sendJson(res, 201, { token, user: publicUser(user) })
}

async function handleLogin(req, res) {
  const body = await readJsonBody(req)
  const account = String(body.account ?? '').trim()
  const password = String(body.password ?? '')

  if (!account || !password) {
    return sendJson(res, 400, { error: '请输入账户和密码' })
  }

  // 账户名或邮箱均可登录；邮箱大小写不敏感
  const user =
    stmts.findByAccount.get(account, account) ??
    stmts.findByAccount.get(account, account.toLowerCase())

  if (!user) {
    return sendJson(res, 404, { error: '账户不存在，请先注册' })
  }
  if (!verifyPassword(password, user)) {
    return sendJson(res, 401, { error: '密码错误，请重试' })
  }

  const { token } = createSession(user.id)
  return sendJson(res, 200, { token, user: publicUser(user) })
}

/** GET /api/users/check?username=xxx — 检查用户名是否可用（注册页实时校验） */
function handleCheckUsername(req, res) {
  const url = new URL(req.url, 'http://localhost')
  const username = (url.searchParams.get('username') || '').trim()
  if (!USERNAME_RE.test(username)) {
    return sendJson(res, 400, { error: '账户名为 3–20 位字母、数字或下划线' })
  }
  const exists = !!stmts.findByUsername.get(username)
  return sendJson(res, 200, { exists })
}

function handleLogout(req, res) {
  const auth = authenticate(req)
  if (auth) stmts.deleteSession.run(auth.token)
  return sendJson(res, 200, { ok: true })
}

/**
 * 忘记密码：凭「账户名 + 绑定邮箱」自助重置。
 * 无邮件服务，邮箱即身份凭证；成功后清除该账户全部会话，需用新密码重新登录。
 */
async function handleResetPassword(req, res) {
  const body = await readJsonBody(req)
  const account = String(body.account ?? '').trim()
  const email = String(body.email ?? '').trim()
  const newPassword = String(body.newPassword ?? '')

  if (!account || !email) {
    return sendJson(res, 400, { error: '请输入账户名和绑定的邮箱' })
  }
  if (newPassword.length < 6 || newPassword.length > 64) {
    return sendJson(res, 400, { error: '密码长度需为 6–64 位' })
  }

  const user =
    stmts.findByAccount.get(account, account) ??
    stmts.findByAccount.get(account, account.toLowerCase())
  if (!user) {
    return sendJson(res, 404, { error: '账户不存在' })
  }
  if (!user.email) {
    return sendJson(res, 400, { error: '该账户未绑定邮箱，无法自助找回，请联系管理员' })
  }
  if (String(user.email).toLowerCase() !== email.toLowerCase()) {
    return sendJson(res, 400, { error: '邮箱与账户不匹配' })
  }

  const { salt, hash } = hashPassword(newPassword)
  updateUserPassword.run(hash, salt, user.id)
  stmts.deleteUserSessions.run(user.id)
  return sendJson(res, 200, { ok: true })
}

/**
 * 意见反馈：需要登录才能提交。登录用户自动回填账户信息。
 * 校验：姓名必填、邮箱必填且格式合法；其余字段可选。
 */
async function handleFeedback(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '请先登录后再提交意见反馈' })
  const body = await readJsonBody(req)

  const name = String(body.name ?? '').trim()
  const email = String(body.email ?? '').trim()
  if (!name) return sendJson(res, 400, { error: '请填写您的称呼' })
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(res, 400, { error: '请填写正确的邮箱地址' })
  }

  const ageRaw = body.age === undefined || body.age === '' ? null : Number(body.age)
  if (ageRaw !== null && (!Number.isFinite(ageRaw) || ageRaw < 0 || ageRaw > 120)) {
    return sendJson(res, 400, { error: '年龄格式不正确' })
  }

  const now = Date.now()
  const info = stmts.insertFeedback.run(
    auth.userId,
    name,
    email,
    ageRaw,
    String(body.education ?? ''),
    String(body.major ?? ''),
    String(body.status ?? ''),
    String(body.likes ?? ''),
    String(body.dislikes ?? ''),
    String(body.suggestion ?? ''),
    now,
    now,
  )
  return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid) })
}

/* ---------- 联系我们：仅落库（默认未读），暂不发送邮件 ---------- */

const CONTACT_CATEGORIES = new Set(['互动交流', '问题求助', '产品建议'])

async function handleContact(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '请先登录后再发送联系消息' })
  const body = await readJsonBody(req)

  const name = String(body.name ?? '').trim()
  const email = String(body.email ?? '').trim()
  const subject = String(body.subject ?? '').trim()
  const category = String(body.category ?? '').trim()
  const content = String(body.content ?? '').trim()

  if (!name) return sendJson(res, 400, { error: '请填写您的称呼' })
  if (!email || !EMAIL_RE.test(email)) {
    return sendJson(res, 400, { error: '请填写正确的邮箱地址' })
  }
  if (!subject) return sendJson(res, 400, { error: '请填写主题' })
  if (category && !CONTACT_CATEGORIES.has(category)) {
    return sendJson(res, 400, { error: '邮件类别不合法' })
  }
  if (!content) return sendJson(res, 400, { error: '请填写邮件内容' })

  // 仅落库留存（is_read 默认 0 未读），作为工单主消息
  const now = Date.now()
  const info = stmts.insertContact.run(
    auth.userId,
    name,
    email,
    subject,
    category,
    content,
    now,
    now,
  )
  return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid) })
}

/* ---------- 管理员鉴权 ---------- */

function requireAdmin(req) {
  const auth = authenticate(req)
  if (!auth) return { auth: null, err: { status: 401, error: '未登录' } }
  const user = stmts.getUserById.get(auth.userId)
  if (!user || user.role !== 'admin') {
    return { auth: null, err: { status: 403, error: '需要管理员权限' } }
  }
  return { auth, err: null }
}

/* ---------- 系统消息 ---------- */

const MESSAGE_TYPES = new Set(['system', 'task', 'achievement', 'official'])

/** POST /api/messages — 由前端在事件触发时写入一条系统消息 */
async function handleCreateMessage(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const body = await readJsonBody(req)
  const title = String(body.title ?? '').trim()
  if (!title) return sendJson(res, 400, { error: '消息标题不能为空' })
  const type = MESSAGE_TYPES.has(body.type) ? body.type : 'system'
  const content = String(body.content ?? '').slice(0, 2000)
  const info = stmts.insertMessage.run(auth.userId, title, content, type, Date.now())
  return sendJson(res, 201, { id: Number(info.lastInsertRowid) })
}

/** GET /api/messages?limit=&offset= — 当前用户的消息列表 + 未读数 */
function handleGetMessages(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })
  const url = new URL(req.url, 'http://localhost')
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50))
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const rows = stmts.getMessagesByUser.all(auth.userId, limit, offset)
  const total = stmts.countMessagesByUser.get(auth.userId).total
  // 未读数 = 个人消息未读 + 该用户未删除的未读官方通知
  const msgUnread = stmts.countUnreadMessages.get(auth.userId).unread
  const uid = String(user.id)
  const notifUnread = stmts.countUnreadNotifications.get(uid, uid).unread
  const unread = msgUnread + notifUnread
  return sendJson(res, 200, { items: rows, total, unread })
}

/** POST /api/messages/:id/read — 标记单条已读 */
function handleReadMessage(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  stmts.markMessageRead.run(Number(id), auth.userId)
  return sendJson(res, 200, { ok: true })
}

/** POST /api/messages/read-all — 全部标记已读 */
function handleReadAllMessages(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  stmts.markAllMessagesRead.run(auth.userId)
  return sendJson(res, 200, { ok: true })
}

/** DELETE /api/messages/:id — 删除一条自己的消息 */
function handleDeleteMessage(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  stmts.deleteMessage.run(Number(id), auth.userId)
  return sendJson(res, 200, { ok: true })
}

/* ---------- 管理员：联系消息管理 ---------- */

function handleAdminContacts(req, res) {
  const { auth, err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const url = new URL(req.url, 'http://localhost')
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50))
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const items = stmts.getAllContacts.all(limit, offset)
  const total = stmts.countContacts.get().total
  return sendJson(res, 200, { items, total })
}

function handleAdminContactRead(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  stmts.markContactRead.run(Number(id))
  return sendJson(res, 200, { ok: true })
}

function handleAdminContactDelete(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  stmts.deleteContact.run(Number(id))
  return sendJson(res, 200, { ok: true })
}

/** GET /api/admin/contacts/:id/messages — 管理员查看某个联系工单的完整对话 */
function handleAdminContactMessages(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const cid = Number(id)
  const ticket = stmts.getContactById.get(cid)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const replies = stmts.getContactReplies.all(cid)
  // 首条为用户留言，后续为对话记录
  const first = {
    id: `c-${ticket.id}`,
    sender: 'user',
    content: ticket.content,
    is_read: 0,
    created_at: ticket.created_at,
  }
  // 管理员打开对话后，把用户发来的回复标记已读
  stmts.markContactRepliesReadByAdmin.run(cid)
  return sendJson(res, 200, { ticket, messages: [first, ...replies] })
}

/** POST /api/admin/contacts/:id/status — 更新联系工单处理状态 */
async function handleAdminContactStatus(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const body = await readJsonBody(req)
  const status = Number(body.handle_status)
  if (![0, 1, 2].includes(status)) {
    return sendJson(res, 400, { error: '处理状态值不合法' })
  }
  const cid = Number(id)
  const ticket = stmts.getContactById.get(cid)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const now = Date.now()
  stmts.touchContact.run(now, status, cid)
  return sendJson(res, 200, { ok: true, handle_status: status })
}

/** POST /api/admin/contacts/:id/reply — 管理员回复联系工单 */
async function handleAdminContactReply(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const body = await readJsonBody(req)
  const content = String(body.content ?? '').trim()
  if (!content) return sendJson(res, 400, { error: '回复内容不能为空' })
  const cid = Number(id)
  const ticket = stmts.getContactById.get(cid)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  if (ticket.handle_status === 2) {
    return sendJson(res, 409, { error: '工单已关闭，无法回复' })
  }
  const now = Date.now()
  stmts.insertContactReply.run(cid, 'admin', content, 0, now)
  // 更新工单状态为已回复，刷新 updated_at
  stmts.touchContact.run(now, 1, cid)
  return sendJson(res, 201, { ok: true })
}

/* ---------- 管理员：用户反馈管理 ---------- */

function handleAdminFeedbacks(req, res) {
  const { auth, err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const url = new URL(req.url, 'http://localhost')
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50))
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const items = stmts.getAllFeedbacks.all(limit, offset)
  const total = stmts.countFeedbacks.get().total
  return sendJson(res, 200, { items, total })
}

function handleAdminFeedbackRead(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  stmts.markFeedbackRead.run(Number(id))
  return sendJson(res, 200, { ok: true })
}

function handleAdminFeedbackDelete(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  stmts.deleteFeedback.run(Number(id))
  return sendJson(res, 200, { ok: true })
}

/** GET /api/admin/feedbacks/:id/messages — 管理员查看某个反馈工单的完整对话 */
function handleAdminFeedbackMessages(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const fid = Number(id)
  const ticket = stmts.getFeedbackById.get(fid)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const replies = stmts.getFeedbackReplies.all(fid)
  const first = {
    id: `f-${ticket.id}`,
    sender: 'user',
    content: ticket.suggestion,
    is_read: 0,
    created_at: ticket.created_at,
  }
  // 管理员打开对话后，把用户发来的回复标记已读
  stmts.markFeedbackRepliesReadByAdmin.run(fid)
  return sendJson(res, 200, { ticket, messages: [first, ...replies] })
}

/** POST /api/admin/feedbacks/:id/status — 更新反馈工单处理状态 */
async function handleAdminFeedbackStatus(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const body = await readJsonBody(req)
  const status = Number(body.handle_status)
  if (![0, 1, 2].includes(status)) {
    return sendJson(res, 400, { error: '处理状态值不合法' })
  }
  const fid = Number(id)
  const ticket = stmts.getFeedbackById.get(fid)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const now = Date.now()
  stmts.touchFeedback.run(now, status, fid)
  return sendJson(res, 200, { ok: true, handle_status: status })
}

/** POST /api/admin/feedbacks/:id/reply — 管理员回复反馈工单 */
async function handleAdminFeedbackReply(req, res, id) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const body = await readJsonBody(req)
  const content = String(body.content ?? '').trim()
  if (!content) return sendJson(res, 400, { error: '回复内容不能为空' })
  const fid = Number(id)
  const ticket = stmts.getFeedbackById.get(fid)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  if (ticket.handle_status === 2) {
    return sendJson(res, 409, { error: '工单已关闭，无法回复' })
  }
  const now = Date.now()
  stmts.insertFeedbackReply.run(fid, 'admin', content, 0, now)
  stmts.touchFeedback.run(now, 1, fid)
  return sendJson(res, 201, { ok: true })
}

/* ---------- 用户侧：我的工单（联系 / 反馈） ---------- */

/** GET /api/my/contacts — 当前用户的联系工单列表 */
function handleMyContacts(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const items = stmts.getMyContacts.all(auth.userId)
  return sendJson(res, 200, { items })
}

/** GET /api/my/contacts/:id — 查看某个联系工单的完整对话（仅本人） */
function handleMyContactMessages(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const cid = Number(id)
  const ticket = stmts.getMyContactById.get(cid, auth.userId)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const replies = stmts.getContactReplies.all(cid)
  const first = {
    id: `c-${ticket.id}`,
    sender: 'user',
    content: ticket.content,
    is_read: 1, // 用户自己的首条消息视为已读
    created_at: ticket.created_at,
  }
  // 用户打开对话后，把管理员发来的回复标记已读
  stmts.markContactRepliesReadByUser.run(cid)
  return sendJson(res, 200, { ticket, messages: [first, ...replies] })
}

/** POST /api/my/contacts/:id/status — 用户更新自己的联系工单状态（仅能关闭/重开） */
async function handleMyContactStatus(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const body = await readJsonBody(req)
  const status = Number(body.handle_status)
  if (![0, 1, 2].includes(status)) {
    return sendJson(res, 400, { error: '处理状态值不合法' })
  }
  const cid = Number(id)
  const ticket = stmts.getMyContactById.get(cid, auth.userId)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const now = Date.now()
  stmts.touchContact.run(now, status, cid)
  return sendJson(res, 200, { ok: true, handle_status: status })
}

/** POST /api/my/contacts/:id/reply — 用户追问我自己的联系工单 */
async function handleMyContactReply(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const body = await readJsonBody(req)
  const content = String(body.content ?? '').trim()
  if (!content) return sendJson(res, 400, { error: '回复内容不能为空' })
  const cid = Number(id)
  const ticket = stmts.getMyContactById.get(cid, auth.userId)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  if (ticket.handle_status === 2) {
    return sendJson(res, 409, { error: '工单已关闭，无法回复' })
  }
  const now = Date.now()
  stmts.insertContactReply.run(cid, 'user', content, 0, now)
  stmts.touchContact.run(now, 1, cid)
  return sendJson(res, 201, { ok: true })
}

/** GET /api/my/feedbacks — 当前用户的反馈工单列表 */
function handleMyFeedbacks(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const items = stmts.getMyFeedbacks.all(auth.userId)
  return sendJson(res, 200, { items })
}

/** GET /api/my/feedbacks/:id — 查看某个反馈工单的完整对话（仅本人） */
function handleMyFeedbackMessages(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const fid = Number(id)
  const ticket = stmts.getMyFeedbackById.get(fid, auth.userId)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const replies = stmts.getFeedbackReplies.all(fid)
  const first = {
    id: `f-${ticket.id}`,
    sender: 'user',
    content: ticket.suggestion,
    is_read: 1,
    created_at: ticket.created_at,
  }
  stmts.markFeedbackRepliesReadByUser.run(fid)
  return sendJson(res, 200, { ticket, messages: [first, ...replies] })
}

/** POST /api/my/feedbacks/:id/status — 用户更新自己的反馈工单状态 */
async function handleMyFeedbackStatus(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const body = await readJsonBody(req)
  const status = Number(body.handle_status)
  if (![0, 1, 2].includes(status)) {
    return sendJson(res, 400, { error: '处理状态值不合法' })
  }
  const fid = Number(id)
  const ticket = stmts.getMyFeedbackById.get(fid, auth.userId)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  const now = Date.now()
  stmts.touchFeedback.run(now, status, fid)
  return sendJson(res, 200, { ok: true, handle_status: status })
}

/** POST /api/my/feedbacks/:id/reply — 用户追问我的反馈工单 */
async function handleMyFeedbackReply(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const body = await readJsonBody(req)
  const content = String(body.content ?? '').trim()
  if (!content) return sendJson(res, 400, { error: '回复内容不能为空' })
  const fid = Number(id)
  const ticket = stmts.getMyFeedbackById.get(fid, auth.userId)
  if (!ticket) return sendJson(res, 404, { error: '工单不存在' })
  if (ticket.handle_status === 2) {
    return sendJson(res, 409, { error: '工单已关闭，无法回复' })
  }
  const now = Date.now()
  stmts.insertFeedbackReply.run(fid, 'user', content, 0, now)
  stmts.touchFeedback.run(now, 1, fid)
  return sendJson(res, 201, { ok: true })
}

/* ---------- 未读红点统计 ---------- */

/** GET /api/unread-counts — 当前用户各类未读数（含工单回复）
 *  普通用户：消息未读 + 官方通知未读 + 工单中的管理员回复未读
 *  管理员：消息未读 + 官方通知未读 + 用户发来的新工单/追问未读
 */
function handleUnreadCounts(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })
  const uid = String(user.id)

  // 基础未读（消息 + 官方通知）
  const msgUnread = stmts.countUnreadMessages.get(auth.userId).unread
  const notifUnread = stmts.countUnreadNotifications.get(uid, uid).unread

  let contactUnread = 0
  let feedbackUnread = 0
  if (user.role === 'admin') {
    // 管理员：新工单（未读）+ 用户追问（未读回复）
    try {
      contactUnread = stmts.countContactsAdminUnread?.get().total ?? 0
    } catch {
      contactUnread = stmts.countContactsAdminUnreadReplies.get().total
    }
    try {
      feedbackUnread = stmts.countFeedbacksAdminUnread?.get().total ?? 0
    } catch {
      feedbackUnread = stmts.countFeedbacksAdminUnreadReplies.get().total
    }
  } else {
    // 普通用户：管理员的回复未读
    contactUnread = stmts.countContactsUserUnreadReplies.get(auth.userId).total
    feedbackUnread = stmts.countFeedbacksUserUnreadReplies.get(auth.userId).total
  }

  return sendJson(res, 200, {
    messages: msgUnread + notifUnread,
    contacts: contactUnread,
    feedbacks: feedbackUnread,
    total: msgUnread + notifUnread + contactUnread + feedbackUnread,
  })
}

/* ---------- 官方通知（广播） ---------- */

/** GET /api/notifications — 当前用户可见的官方通知（排除已删除） */
function handleGetNotifications(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })
  const url = new URL(req.url, 'http://localhost')
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50))
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const uid = String(user.id)
  // 返回所有该用户未删除的通知
  const rows = stmts.getNotifications.all(uid, limit, offset)
  const total = stmts.countNotifications.get(uid).total
  // 根据当前用户是否在 read_user_ids 中，计算 is_read
  const items = rows.map((r) => {
    const ids = String(r.read_user_ids || '')
    const isRead = ids.split(',').includes(uid)
    // 不暴露 read_user_ids 给前端
    const { read_user_ids: _drop, ...rest } = r
    return { ...rest, is_read: isRead ? 1 : 0 }
  })
  return sendJson(res, 200, { items, total })
}

/** POST /api/notifications — 管理员发布官方通知 */
async function handleCreateNotification(req, res) {
  const { err } = requireAdmin(req)
  if (err) return sendJson(res, err.status, { error: err.error })
  const body = await readJsonBody(req)
  const title = String(body.title ?? '').trim()
  if (!title) return sendJson(res, 400, { error: '通知标题不能为空' })
  const content = String(body.content ?? '').slice(0, 5000)
  const type = String(body.type ?? 'official').trim() || 'official'
  // 新通知 read_user_ids 为空（无人已读）
  const info = stmts.insertNotification.run(title, content, type, '', Date.now())
  return sendJson(res, 201, { id: Number(info.lastInsertRowid) })
}

/** POST /api/notifications/:id/read — 标记单条官方通知为已读（当前用户） */
function handleMarkNotificationRead(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })
  stmts.markNotificationRead.run(String(user.id), String(user.id), Number(id))
  return sendJson(res, 200, { ok: true })
}

/** DELETE /api/notifications/:id — 删除官方通知
 *  管理员与普通用户逻辑一致：把当前用户 id 加入 delete_user_ids，
 *  该通知不再显示给该用户，其他用户仍可见。
 */
function handleDeleteNotification(req, res, id) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })
  const uid = String(user.id)
  stmts.deleteNotificationForUser.run(uid, uid, Number(id))
  return sendJson(res, 200, { ok: true })
}

/** GET /api/notifications/updates — 公开的更新日志（type=updates），无需登录 */
function handleGetUpdateLogs(req, res) {
  const items = stmts.getUpdateLogs.all()
  return sendJson(res, 200, { items })
}

function handleMe(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })
  return sendJson(res, 200, { user: publicUser(user) })
}

// 邮箱唯一性检查（排除自身，用于换绑场景）
const findOtherByEmail = db.prepare('SELECT * FROM users WHERE email = ? AND id != ?')
const updateUserProfile = db.prepare(
  'UPDATE users SET display_name = ?, email = ?, avatar = ? WHERE id = ?',
)
const updateUserPassword = db.prepare(
  'UPDATE users SET password_hash = ?, salt = ? WHERE id = ?',
)

/**
 * PATCH /api/me — 更新个人资料。
 * 可选字段：displayName（昵称）、email（''解绑）、avatar（data URL）、
 * oldPassword + newPassword（修改密码，两者必须同时提供）。
 */
async function handlePatchMe(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })

  const user = stmts.getUserById.get(auth.userId)
  if (!user) return sendJson(res, 401, { error: '用户不存在' })

  const body = await readJsonBody(req)
  let { displayName = null, email = null, avatar = null } = body
  const { oldPassword = null, newPassword = null } = body

  const next = {
    displayName: user.display_name,
    email: user.email,
    avatar: user.avatar,
    salt: user.salt,
    hash: user.password_hash,
  }

  if (displayName !== null) {
    displayName = String(displayName).trim()
    if (!displayName || displayName.length > 20) {
      return sendJson(res, 400, { error: '昵称长度需为 1–20 个字符' })
    }
    next.displayName = displayName
  }

  if (email !== null) {
    email = String(email).trim()
    if (email) {
      if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: '邮箱格式不正确' })
      if (findOtherByEmail.get(email, user.id)) {
        return sendJson(res, 409, { error: '该邮箱已被其他账户绑定' })
      }
      next.email = email
    } else {
      next.email = null // 主动解绑
    }
  }

  if (avatar !== null) {
    avatar = String(avatar)
    if (avatar) {
      if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(avatar)) {
        return sendJson(res, 400, { error: '头像格式不支持' })
      }
      // 压缩后的头像体积很小；这里仅作兜底限制
      if (avatar.length > 600_000) {
        return sendJson(res, 413, { error: '头像过大，请使用更小的图片' })
      }
    }
    next.avatar = avatar || null
  }

  if (oldPassword !== null || newPassword !== null) {
    if (!oldPassword || !newPassword) {
      return sendJson(res, 400, { error: '修改密码需要提供原密码和新密码' })
    }
    if (!verifyPassword(String(oldPassword), user)) {
      return sendJson(res, 400, { error: '原密码不正确' })
    }
    if (String(newPassword).length < 6 || String(newPassword).length > 64) {
      return sendJson(res, 400, { error: '新密码长度需为 6–64 位' })
    }
    const { salt, hash } = hashPassword(String(newPassword))
    next.salt = salt
    next.hash = hash
  }

  updateUserProfile.run(next.displayName, next.email, next.avatar, user.id)
  if (next.salt !== user.salt) {
    updateUserPassword.run(next.hash, next.salt, user.id)
  }

  return sendJson(res, 200, { user: publicUser(stmts.getUserById.get(user.id)) })
}

/** GET /api/data — 拉取当前用户全部个人数据，返回 { key: value } */
function handleGetData(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const rows = stmts.getAllData.all(auth.userId)
  const result = {}
  for (const { key, value } of rows) {
    result[key] = value
  }
  return sendJson(res, 200, { data: result })
}

/** PUT /api/data — 写单个数据键，body: { key, value } */
async function handlePutData(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })
  const body = await readJsonBody(req)
  const key = String(body.key ?? '')
  const value = typeof body.value === 'string' ? body.value : JSON.stringify(body.value ?? '')

  if (!DATA_KEYS.has(key)) {
    return sendJson(res, 400, { error: '未知的数据键' })
  }
  if (value.length > 2_000_000) {
    return sendJson(res, 413, { error: '数据过大' })
  }

  stmts.upsertData.run(auth.userId, key, value, Date.now())
  projectToStructured(auth.userId, key, value)
  return sendJson(res, 200, { ok: true })
}

/**
 * DELETE /api/data — 清除当前用户的全部个人数据（隐私选项）。
 * 仅删除业务数据（任务/目标/番茄/课程表/行程/闪卡/笔记/履历/活动记录），
 * 保留 users 中的个人资料与登录会话。
 */
function handleClearData(req, res) {
  const auth = authenticate(req)
  if (!auth) return sendJson(res, 401, { error: '未登录' })

  db.exec('BEGIN')
  try {
    // app_data 是云同步的真实数据源，先清；
    // 其余为结构化投影（goals 级联删 krs/kr_tasks，courses 级联删 schedule_cells）
    stmts.clearUserData.run(auth.userId)
    stmts.deleteUserTodos.run(auth.userId)
    stmts.deleteUserGoals.run(auth.userId)
    stmts.deleteUserPomodoroDays.run(auth.userId)
    stmts.deleteUserCourses.run(auth.userId)
    stmts.deleteUserScheduleSettings.run(auth.userId)
    stmts.deleteUserCalendarEvents.run(auth.userId)
    stmts.deleteUserDecks.run(auth.userId)
    stmts.deleteUserNotes.run(auth.userId)
    // 履历库：先删版本（级联删版本-素材关联），再删素材、投递与档案
    stmts.deleteUserResumeVersions.run(auth.userId)
    stmts.deleteUserResumeMaterials.run(auth.userId)
    stmts.deleteUserResumeApplications.run(auth.userId)
    stmts.deleteUserResumeProfiles.run(auth.userId)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return sendJson(res, 200, { ok: true })
}

/* ---------- 结构化投影：把 JSON 负载写入关系表 ---------- */

function projectToStructured(userId, key, value) {
  try {
    const parsed = JSON.parse(value || 'null')
    const now = Date.now()

    if (key === 'task-index.todos.v1' && Array.isArray(parsed)) {
      db.exec('BEGIN')
      try {
        stmts.deleteUserTodos.run(userId)
        parsed.forEach((todo, index) => {
          if (!todo?.id) return
          stmts.insertTodo.run(
            userId,
            String(todo.id),
            String(todo.text ?? ''),
            todo.done ? 1 : 0,
            index,
            now,
          )
        })
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return
    }

    if (key === 'deepsea.goals.v1' && Array.isArray(parsed)) {
      db.exec('BEGIN')
      try {
        // 删除 goals 会因外键级联自动清理 goal_krs 与 kr_tasks
        stmts.deleteUserGoals.run(userId)
        for (const goal of parsed) {
          if (!goal?.id) continue
          stmts.insertGoal.run(
            userId,
            String(goal.id),
            String(goal.period ?? 'month'),
            String(goal.title ?? ''),
            Number(goal.created) || now,
            now,
          )
          const krs = Array.isArray(goal.krs) ? goal.krs : []
          krs.forEach((kr, index) => {
            if (!kr?.id) return
            stmts.insertGoalKr.run(
              userId,
              String(goal.id),
              String(kr.id),
              String(kr.text ?? ''),
              kr.mode === 'manual' ? 'manual' : 'tasks',
              Number(kr.value) || 0,
              index,
              now,
            )
            const taskIds = Array.isArray(kr.taskIds) ? kr.taskIds : []
            for (const todoId of taskIds) {
              if (!todoId) continue
              stmts.insertKrTask.run(userId, String(kr.id), String(todoId))
            }
          })
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      return
    }

    if (key === 'task-index.pomodoro.v1' && parsed && typeof parsed === 'object') {
      const day = typeof parsed.date === 'string' ? parsed.date : new Date(now).toISOString().slice(0, 10)
      stmts.upsertPomodoroDay.run(
        userId,
        day,
        Number(parsed.focusDone) || 0,
        Number(parsed.breaks) || 0,
        now,
      )
    }

    if (key === 'deepsea.schedule.v1' && parsed && typeof parsed === 'object') {
      db.exec('BEGIN')
      try {
        const courses = Array.isArray(parsed.courses) ? parsed.courses : []
        const cells = parsed.cells && typeof parsed.cells === 'object' ? parsed.cells : {}
        const settings = { title: '我的课程表', subtitle: '', days: 5, periods: 6, startTime: '08:30', periodLen: 50, breakLen: 10, lunchAfter: 0, lunchLen: 120, morningStudy: true, morningTime: '07:00', morningLen: 40, eveningStudy: true, eveningTime: '19:00', eveningLen: 90, ...(parsed.settings || {}) }
        stmts.deleteUserCourses.run(userId)
        const validCourseIds = new Set()
        for (let i = 0; i < courses.length; i += 1) {
          const c = courses[i]
          if (!c?.id || !c?.name) continue
          const cid = String(c.id)
          validCourseIds.add(cid)
          stmts.insertCourse.run(
            userId,
            cid,
            String(c.name),
            String(c.teacher || ''),
            String(c.location || ''),
            String(c.note || ''),
            String(c.color || 'accent'),
            i,
            now,
          )
        }
        for (const [keyStr, cidRaw] of Object.entries(cells)) {
          const cid = String(cidRaw)
          // 格子引用的课程必须存在，否则违反外键约束
          if (!validCourseIds.has(cid)) continue
          const [dayStr, periodStr] = String(keyStr).split('-')
          const day = Number(dayStr)
          // period：'m'=早自习 → -1；'e'=晚自习 → 999；普通节次为数字
          const period = periodStr === 'm' ? -1 : periodStr === 'e' ? 999 : Number(periodStr)
          if (!Number.isInteger(day) || !Number.isInteger(period)) continue
          stmts.insertScheduleCell.run(userId, day, period, cid, now)
        }
        stmts.upsertScheduleSettings.run(
          userId,
          String(settings.title || ''),
          String(settings.subtitle || ''),
          Number(settings.days) || 5,
          Number(settings.periods) || 6,
          String(settings.startTime || '08:30'),
          Number(settings.periodLen) || 50,
          Number(settings.breakLen) || 10,
          Number(settings.lunchAfter) || 0,
          Number(settings.lunchLen) || 120,
          settings.morningStudy === false ? 0 : 1,
          String(settings.morningTime || '07:00'),
          Number(settings.morningLen) || 40,
          settings.eveningStudy === false ? 0 : 1,
          String(settings.eveningTime || '19:00'),
          Number(settings.eveningLen) || 90,
          now,
        )
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }

    if (key === 'deepsea.calendar.v1' && parsed && typeof parsed === 'object') {
      db.exec('BEGIN')
      try {
        const events = Array.isArray(parsed.events) ? parsed.events : []
        stmts.deleteUserCalendarEvents.run(userId)
        events.forEach((ev, index) => {
          if (!ev?.id || !ev?.title || !ev?.date) return
          stmts.insertCalendarEvent.run(
            userId,
            String(ev.id),
            String(ev.title),
            String(ev.date),
            String(ev.startTime || ''),
            String(ev.endTime || ''),
            String(ev.color || 'accent'),
            String(ev.note || ''),
            index,
            now,
          )
        })
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }

    if (key === 'deepsea.cards.v1' && parsed && typeof parsed === 'object') {
      db.exec('BEGIN')
      try {
        const decks = Array.isArray(parsed.decks) ? parsed.decks : []
        const cards = Array.isArray(parsed.cards) ? parsed.cards : []
        // 删除 decks 会级联清空 cards，随后整体重建
        stmts.deleteUserDecks.run(userId)
        const validDeckIds = new Set()
        decks.forEach((d, index) => {
          if (!d?.id || !d?.name) return
          const did = String(d.id)
          validDeckIds.add(did)
          stmts.insertDeck.run(
            userId,
            did,
            String(d.name),
            String(d.note || ''),
            index,
            Number(d.createdAt) || 0,
            now,
          )
        })
        for (const c of cards) {
          if (!c?.id || !validDeckIds.has(String(c.deckId))) continue
          const type = ['flash', 'choice', 'word'].includes(c.type) ? c.type : 'flash'
          // 按卡型提取内容字段，整体存为 JSON；调度字段平铺便于按到期时间查询
          let content = {}
          if (type === 'flash') {
            content = { q: String(c.q || ''), a: String(c.a || ''), source: String(c.source || '') }
          } else if (type === 'choice') {
            content = {
              q: String(c.q || ''),
              options: Array.isArray(c.options)
                ? c.options.map((o) => ({ key: String(o?.key || ''), text: String(o?.text || '') }))
                : [],
              answer: String(c.answer || ''),
              explain: String(c.explain || ''),
            }
          } else {
            content = {
              word: String(c.word || ''),
              phonetic: String(c.phonetic || ''),
              pos: String(c.pos || ''),
              meaning: String(c.meaning || ''),
              example: String(c.example || ''),
            }
          }
          stmts.insertCard.run(
            userId,
            String(c.id),
            String(c.deckId),
            type,
            JSON.stringify(content),
            Number(c.ef) || 2.5,
            Number(c.interval) || 0,
            Number(c.reps) || 0,
            Number(c.lapses) || 0,
            Number(c.due) || 0,
            Number(c.createdAt) || 0,
            now,
          )
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }

    if (key === 'deepsea.notes.v1' && parsed && typeof parsed === 'object') {
      db.exec('BEGIN')
      try {
        const notes = Array.isArray(parsed.notes) ? parsed.notes : []
        stmts.deleteUserNotes.run(userId)
        notes.forEach((n) => {
          if (!n?.id) return
          stmts.insertNote.run(
            userId,
            String(n.id),
            String(n.title || ''),
            String(n.content || ''),
            JSON.stringify(Array.isArray(n.tags) ? n.tags.map(String).slice(0, 10) : []),
            Number(n.createdAt) || 0,
            Number(n.updatedAt) || 0,
          )
        })
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }

    if (key === 'deepsea.resume.v1' && parsed && typeof parsed === 'object') {
      db.exec('BEGIN')
      try {
        const profile = parsed.profile && typeof parsed.profile === 'object' ? parsed.profile : {}
        const materials = Array.isArray(parsed.materials) ? parsed.materials : []
        const resumes = Array.isArray(parsed.resumes) ? parsed.resumes : []
        const applications = Array.isArray(parsed.applications) ? parsed.applications : []
        // 先删版本（级联清理版本-素材关联），再删素材与应用记录
        stmts.deleteUserResumeVersions.run(userId)
        stmts.deleteUserResumeMaterials.run(userId)
        stmts.deleteUserResumeApplications.run(userId)

        stmts.upsertResumeProfile.run(
          userId,
          String(profile.name || ''),
          String(profile.role || ''),
          String(profile.phone || ''),
          String(profile.email || ''),
          String(profile.city || ''),
          String(profile.site || ''),
          String(parsed.activeId || ''),
          now,
        )

        const validMaterialIds = new Set()
        materials.forEach((m, index) => {
          if (!m?.id) return
          const mid = String(m.id)
          validMaterialIds.add(mid)
          stmts.insertResumeMaterial.run(
            userId,
            mid,
            String(m.title || ''),
            String(m.situation || ''),
            String(m.task || ''),
            String(m.action || ''),
            String(m.result || ''),
            JSON.stringify(Array.isArray(m.tags) ? m.tags.map(String).slice(0, 10) : []),
            index,
            Number(m.createdAt) || 0,
            now,
          )
        })

        resumes.forEach((r, index) => {
          if (!r?.id) return
          const rid = String(r.id)
          // 模板白名单：兼容旧版 plain/bold/accent，未知值回退 slate
          const legacyTemplate = { plain: 'masthead', bold: 'topline', accent: 'index' }
          const allowedTemplates = [
            'slate', 'masthead', 'topline', 'mirror', 'index',
            'deep', 'diagonal', 'framed', 'bandcard', 'datecol',
          ]
          const template = legacyTemplate[r.template] ?? (allowedTemplates.includes(r.template) ? r.template : 'slate')
          stmts.insertResumeVersion.run(
            userId,
            rid,
            String(r.name || ''),
            template,
            String(r.summary || ''),
            String(r.education || ''),
            String(r.skills || ''),
            index,
            now,
          )
          const ids = Array.isArray(r.materialIds) ? r.materialIds : []
          // 版本引用的素材必须存在，否则违反外键约束
          ids.forEach((midRaw, i) => {
            const mid = String(midRaw)
            if (!validMaterialIds.has(mid)) return
            stmts.insertResumeVersionMaterial.run(userId, rid, mid, i)
          })
        })

        applications.forEach((a, index) => {
          if (!a?.id) return
          stmts.insertResumeApplication.run(
            userId,
            String(a.id),
            String(a.company || ''),
            String(a.role || ''),
            ['saved', 'applied', 'interview', 'offer'].includes(a.status) ? a.status : 'saved',
            String(a.date || ''),
            String(a.note || ''),
            index,
            now,
          )
        })
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }

    // 活动记录：派生活跃天数，达到 7 / 30 天时插入成就消息（去重）
    if (key === 'deepsea.activity.v1' && Array.isArray(parsed)) {
      const days = new Set()
      for (const item of parsed) {
        if (!item?.t) continue
        const d = new Date(item.t)
        days.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
      }
      const activeDays = days.size
      const thresholds = [
        { days: 7, title: '🎉 连续活跃 7 天，获得成就徽章', content: '太棒了！你已经连续使用深海工作区 7 天，保持这份节奏，继续加油！' },
        { days: 30, title: '🏆 连续活跃 30 天，获得坚持成就', content: '了不起！你已经连续活跃 30 天，这份坚持弥足珍贵，深海工作区为你喝彩！' },
      ]
      for (const t of thresholds) {
        if (activeDays >= t.days) {
          const exists = db.prepare(
            `SELECT 1 FROM messages WHERE user_id = ? AND type = 'achievement' AND title = ? LIMIT 1`,
          ).get(userId, t.title)
          if (!exists) {
            stmts.insertMessage.run(userId, t.title, t.content, 'achievement', Date.now())
          }
        }
      }
    }
  } catch (err) {
    // 投影失败不影响主同步：JSON 仍保存在 app_data，仅记录日志
    console.error(`结构化投影失败 user=${userId} key=${key}:`, err.message)
  }
}

/** 启动时把存量 app_data 全部投影到结构化表 */
function backfillStructured() {
  const rows = db.prepare('SELECT user_id, key, value FROM app_data').all()
  for (const { user_id, key, value } of rows) {
    projectToStructured(user_id, key, value)
  }
  console.log(`结构化数据回填完成：处理 ${rows.length} 条 app_data 记录`)
}

/* ---------- 静态资源（生产模式） ---------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

async function serveStatic(req, res, pathname) {
  // 防目录穿越：规范化后必须仍位于 dist 内
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, '')
  let filePath = join(DIST_DIR, safePath)
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403)
    return res.end('Forbidden')
  }
  if (!existsSync(filePath)) {
    // SPA 回退：非文件路径一律交给前端哈希路由
    filePath = join(DIST_DIR, 'index.html')
  }
  try {
    const content = await readFile(filePath)
    const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
    res.writeHead(200, { 'Content-Type': type })
    res.end(content)
  } catch {
    res.writeHead(404)
    res.end('Not Found')
  }
}

/* ---------- 路由与启动 ---------- */

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const { pathname } = url
  const method = req.method

  // 仅同源开发代理会访问；生产同源。简单放行所有来源（本地单用户工具）
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization')
  if (method === 'OPTIONS') {
    res.writeHead(204)
    return res.end()
  }

  try {
    if (pathname === '/api/register' && method === 'POST') return await handleRegister(req, res)
    if (pathname === '/api/login' && method === 'POST') return await handleLogin(req, res)
    if (pathname === '/api/users/check' && method === 'GET') return handleCheckUsername(req, res)
    if (pathname === '/api/reset-password' && method === 'POST') return await handleResetPassword(req, res)
    if (pathname === '/api/feedback' && method === 'POST') return await handleFeedback(req, res)
    if (pathname === '/api/contact' && method === 'POST') return await handleContact(req, res)
    if (pathname === '/api/logout' && method === 'POST') return handleLogout(req, res)
    if (pathname === '/api/me' && method === 'GET') return handleMe(req, res)
    if (pathname === '/api/me' && method === 'PATCH') return await handlePatchMe(req, res)
    if (pathname === '/api/data' && method === 'GET') return handleGetData(req, res)
    if (pathname === '/api/data' && method === 'PUT') return await handlePutData(req, res)
    if (pathname === '/api/data' && method === 'DELETE') return handleClearData(req, res)

    // 系统消息
    if (pathname === '/api/messages' && method === 'POST') return await handleCreateMessage(req, res)
    if (pathname === '/api/messages' && method === 'GET') return handleGetMessages(req, res)
    if (pathname === '/api/messages/read-all' && method === 'POST') return handleReadAllMessages(req, res)
    {
      const m = /^\/api\/messages\/(\d+)\/read$/.exec(pathname)
      if (m && method === 'POST') return handleReadMessage(req, res, m[1])
    }
    {
      const m = /^\/api\/messages\/(\d+)$/.exec(pathname)
      if (m && method === 'DELETE') return handleDeleteMessage(req, res, m[1])
    }

    // 管理员：联系消息 / 用户反馈
    if (pathname === '/api/admin/contacts' && method === 'GET') return handleAdminContacts(req, res)
    if (pathname === '/api/admin/feedbacks' && method === 'GET') return handleAdminFeedbacks(req, res)
    {
      const m = /^\/api\/admin\/contacts\/(\d+)\/read$/.exec(pathname)
      if (m && method === 'POST') return handleAdminContactRead(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/contacts\/(\d+)\/messages$/.exec(pathname)
      if (m && method === 'GET') return handleAdminContactMessages(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/contacts\/(\d+)\/status$/.exec(pathname)
      if (m && method === 'POST') return await handleAdminContactStatus(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/contacts\/(\d+)\/reply$/.exec(pathname)
      if (m && method === 'POST') return await handleAdminContactReply(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/contacts\/(\d+)$/.exec(pathname)
      if (m && method === 'DELETE') return handleAdminContactDelete(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/feedbacks\/(\d+)\/read$/.exec(pathname)
      if (m && method === 'POST') return handleAdminFeedbackRead(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/feedbacks\/(\d+)\/messages$/.exec(pathname)
      if (m && method === 'GET') return handleAdminFeedbackMessages(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/feedbacks\/(\d+)\/status$/.exec(pathname)
      if (m && method === 'POST') return await handleAdminFeedbackStatus(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/feedbacks\/(\d+)\/reply$/.exec(pathname)
      if (m && method === 'POST') return await handleAdminFeedbackReply(req, res, m[1])
    }
    {
      const m = /^\/api\/admin\/feedbacks\/(\d+)$/.exec(pathname)
      if (m && method === 'DELETE') return handleAdminFeedbackDelete(req, res, m[1])
    }

    // 用户侧：我的工单（联系 / 反馈）
    if (pathname === '/api/unread-counts' && method === 'GET') return handleUnreadCounts(req, res)
    if (pathname === '/api/my/contacts' && method === 'GET') return handleMyContacts(req, res)
    if (pathname === '/api/my/feedbacks' && method === 'GET') return handleMyFeedbacks(req, res)
    {
      const m = /^\/api\/my\/contacts\/(\d+)\/status$/.exec(pathname)
      if (m && method === 'POST') return await handleMyContactStatus(req, res, m[1])
    }
    {
      const m = /^\/api\/my\/contacts\/(\d+)\/reply$/.exec(pathname)
      if (m && method === 'POST') return await handleMyContactReply(req, res, m[1])
    }
    {
      const m = /^\/api\/my\/feedbacks\/(\d+)\/status$/.exec(pathname)
      if (m && method === 'POST') return await handleMyFeedbackStatus(req, res, m[1])
    }
    {
      const m = /^\/api\/my\/feedbacks\/(\d+)\/reply$/.exec(pathname)
      if (m && method === 'POST') return await handleMyFeedbackReply(req, res, m[1])
    }
    {
      const m = /^\/api\/my\/contacts\/(\d+)$/.exec(pathname)
      if (m && method === 'GET') return handleMyContactMessages(req, res, m[1])
    }
    {
      const m = /^\/api\/my\/feedbacks\/(\d+)$/.exec(pathname)
      if (m && method === 'GET') return handleMyFeedbackMessages(req, res, m[1])
    }

    // 官方通知
    if (pathname === '/api/notifications' && method === 'GET') return handleGetNotifications(req, res)
    if (pathname === '/api/notifications' && method === 'POST') return await handleCreateNotification(req, res)
    // 更新日志（公开），需放在 /:id 路由之前
    if (pathname === '/api/notifications/updates' && method === 'GET') return handleGetUpdateLogs(req, res)
    {
      const m = /^\/api\/notifications\/(\d+)\/read$/.exec(pathname)
      if (m && method === 'POST') return handleMarkNotificationRead(req, res, m[1])
    }
    {
      const m = /^\/api\/notifications\/(\d+)$/.exec(pathname)
      if (m && method === 'DELETE') return handleDeleteNotification(req, res, m[1])
    }

    if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' })

    // 生产模式托管前端；开发模式未构建 dist 时给出提示
    if (existsSync(join(DIST_DIR, 'index.html'))) {
      return await serveStatic(req, res, pathname === '/' ? 'index.html' : pathname.slice(1))
    }
    return sendJson(res, 200, {
      name: 'deepsea-workspace-api',
      hint: '前端开发服务器运行在 5173；或先执行 npm run build 后由本服务托管页面',
    })
  } catch (err) {
    const status = err.status ?? 500
    if (status >= 500) console.error(err)
    return sendJson(res, status, { error: err.message ?? '服务器错误' })
  }
})

purgeExpiredSessions()
setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref()

// 启动时把 app_data 中已存在的 JSON 数据一次性投影到结构化表
backfillStructured()

server.listen(PORT, () => {
  console.log(`深海工作区服务已启动: http://localhost:${PORT}`)
})
