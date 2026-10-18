/**
 * 前端鉴权层。
 *
 * 设计要点：
 * - 登录态：token / user 存 localStorage（同源页面共享），请求带 Bearer 头
 * - 业务数据（任务/目标/番茄/课程表/行程/活动）不再使用 localStorage，
 *   统一由 lib/data.js 走服务端 API；未登录时不持久化
 */
import { cancelPendingSaves, invalidateCache } from './data.js'

const TOKEN_KEY = 'deepsea.token'
const USER_KEY = 'deepsea.user'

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

/** 忘记密码：凭账户名 + 绑定邮箱重置；不建立会话，需重新登录 */
export async function resetPassword({ account, email, newPassword }) {
  await api('/api/reset-password', {
    method: 'POST',
    body: JSON.stringify({ account, email, newPassword }),
  })
}

export async function logout() {
  // 无论登出接口成败都清空本地会话
  try {
    await api('/api/logout', { method: 'POST' })
  } catch {
    /* 忽略网络错误 */
  }
  // 数据层缓存作废，避免下一个登录账号读到旧数据
  invalidateCache()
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
 * 应用启动时校验已保存的 token：有效则保留登录态，失效则清除。
 * 业务数据由各页面按需从服务端拉取，不在此处统一加载。
 */
export async function boot() {
  if (!token) return
  try {
    const me = await api('/api/me')
    user = me.user
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    emit()
  } catch {
    invalidateCache()
    setSession(null, null)
  }
}

/**
 * 清除当前账户的全部个人数据（隐私选项，需二次确认后调用）：
 * 先取消防抖中的写入，再服务端 DELETE /api/data + 作废本地缓存。
 * 登录态与个人资料（token/user）保留不受影响。
 */
export async function clearAllData() {
  // 必须先取消挂起的防抖写入，否则 DELETE 后旧数据会被重新 PUT 回服务端
  cancelPendingSaves()
  await api('/api/data', { method: 'DELETE' })
  invalidateCache()
  emit()
}
