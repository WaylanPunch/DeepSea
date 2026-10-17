/**
 * 前端鉴权与个人数据同步层。
 *
 * 设计要点：
 * - 登录态：token / user 存 localStorage（同源页面共享），请求带 Bearer 头
 * - 数据模型：四个数据键（任务清单 / 目标 / 番茄统计 / 活动记录）原本读写
 *   localStorage，登录后由 hydrate() 把服务端数据灌回 localStorage，页面逻辑零改动；
 *   页面写入时调 scheduleSync() 防抖 PUT 回服务端
 * - 游客模式：未登录时所有同步调用静默跳过，应用完全可离线使用
 */
import { mergeActivity, ACTIVITY_KEY } from './activity.js'

const TOKEN_KEY = 'deepsea.token'
const USER_KEY = 'deepsea.user'

/** 需要与服务端同步的个人数据键（与后端白名单一致） */
export const DATA_KEYS = [
  'task-index.todos.v1',
  'deepsea.goals.v1',
  'task-index.pomodoro.v1',
  'deepsea.schedule.v1',
  'deepsea.calendar.v1',
  ACTIVITY_KEY,
]

/* ---------- 极简外部 store（供 useSyncExternalStore 订阅） ---------- */

let token = localStorage.getItem(TOKEN_KEY)
let user = null
try {
  user = JSON.parse(localStorage.getItem(USER_KEY) || 'null')
} catch {
  user = null
}

const listeners = new Set()
function emit() {
  for (const fn of listeners) fn()
}

export const authStore = {
  getToken: () => token,
  getUser: () => user,
  isLoggedIn: () => Boolean(token),
  subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

function setSession(nextToken, nextUser) {
  token = nextToken
  user = nextUser
  if (nextToken) {
    localStorage.setItem(TOKEN_KEY, nextToken)
    localStorage.setItem(USER_KEY, JSON.stringify(nextUser))
  } else {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  }
  emit()
}

/* ---------- HTTP ---------- */

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(path, { ...options, headers })
  let body = null
  try {
    body = await res.json()
  } catch {
    /* 空响应 */
  }
  if (!res.ok) {
    throw Object.assign(new Error(body?.error || `请求失败（${res.status}）`), {
      status: res.status,
    })
  }
  return body
}

/* ---------- 账户动作 ---------- */

export async function register({ username, password, email }) {
  const body = await api('/api/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, email }),
  })
  setSession(body.token, body.user)
}

export async function login({ account, password }) {
  const body = await api('/api/login', {
    method: 'POST',
    body: JSON.stringify({ account, password }),
  })
  setSession(body.token, body.user)
}

export async function logout() {
  // 无论接口成败都清空本地会话
  try {
    await api('/api/logout', { method: 'POST' })
  } catch {
    /* 忽略网络错误 */
  }
  setSession(null, null)
}

/**
 * 更新当前账户资料（昵称 / 邮箱 / 头像 / 密码）。
 * 成功后用服务端返回的最新 user 更新本地 store。
 */
export async function updateMe(patch) {
  const body = await api('/api/me', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
  user = body.user
  localStorage.setItem(USER_KEY, JSON.stringify(user))
  emit()
  return body.user
}

/**
 * 应用启动时校验已保存的 token：
 * 有效则拉取个人数据；失效则清除登录态。
 */
export async function boot() {
  if (!token) return
  try {
    const me = await api('/api/me')
    user = me.user
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    await hydrate()
    emit()
  } catch {
    setSession(null, null)
  }
}

/* ---------- 个人数据同步 ---------- */

/**
 * 从服务端拉取全部个人数据写回 localStorage。
 * 首次登录迁移：服务端没有但本地已有的数据，自动上传合并。
 */
export async function hydrate() {
  if (!token) return
  const { data = {} } = await api('/api/data')

  for (const key of DATA_KEYS) {
    if (key in data) {
      if (key === ACTIVITY_KEY) {
        // 活动记录按时间戳去重合并，避免多端之间互相覆盖
        mergeActivity(data[key])
      } else {
        localStorage.setItem(key, data[key])
      }
    } else if (localStorage.getItem(key) !== null) {
      // 新登录账号：本地游客数据迁移到账户
      // 直接 await，保证刷新前上传完成
      // eslint-disable-next-line no-await-in-loop
      await api('/api/data', {
        method: 'PUT',
        body: JSON.stringify({ key, value: localStorage.getItem(key) }),
      })
    }
  }
}

// 按 key 独立防抖，避免连续输入时频繁请求
const timers = new Map()

export function scheduleSync(key, value) {
  if (!token || !DATA_KEYS.includes(key)) return
  const old = timers.get(key)
  if (old) clearTimeout(old)
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      api('/api/data', {
        method: 'PUT',
        body: JSON.stringify({ key, value }),
      }).catch(() => {
        /* 同步失败静默忽略，本地数据不丢；下次写入会重试 */
      })
    }, 600),
  )
}
