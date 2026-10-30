/**
 * 统一数据访问层：业务数据不再写入 localStorage。
 *
 * - 已登录：读写均走 /api/data（GET 全量 / PUT 单键）。
 * - 未登录：读取返回传入的 fallback，写入静默跳过（游客不持久化）。
 * - 拉取失败：读取抛错、页面保持未水合，写入跳过，避免用初始空值覆盖服务端数据。
 *
 * 模块内置一次全量拉取缓存，避免同一页面会话内重复请求；
 * 登录/登出均会整页刷新，缓存天然按会话隔离，不会跨账号串号。
 */
import { authStore } from './auth.js'

/* 一次性清理重构前遗留在 localStorage 的业务数据（含旧归属标记），
 * 避免与新的「仅服务端存储」模型混淆 */
const LEGACY_KEYS = [
  'task-index.todos.v1',
  'deepsea.goals.v1',
  'task-index.pomodoro.v1',
  'deepsea.schedule.v1',
  'deepsea.calendar.v1',
  'deepsea.activity.v1',
  'deepsea.dataOwner',
]
for (const key of LEGACY_KEYS) localStorage.removeItem(key)

async function api(path, options = {}) {
  const token = authStore.getToken()
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(path, { ...options, headers })
  if (!res.ok) throw new Error(`请求失败（${res.status}）`)
  let body = null
  try {
    body = await res.json()
  } catch {
    /* 空响应 */
  }
  return body
}

let cache = null // { key: rawString }
let cachePromise = null

async function fetchAll() {
  if (!authStore.isLoggedIn()) return {}
  if (cache) return cache
  if (cachePromise) return cachePromise
  cachePromise = (async () => {
    try {
      const { data = {} } = await api('/api/data')
      cache = data
      return data
    } catch (err) {
      // 拉取失败绝不能缓存空对象：否则整轮会话都会读到空数据，
      // 页面再回写时会清空服务端的真实数据。清掉 Promise 让下次可重试。
      cachePromise = null
      throw err
    }
  })()
  return cachePromise
}

/** 使缓存失效（清除数据、登出等场景后调用） */
export function invalidateCache() {
  cache = null
  cachePromise = null
}

/** 取消所有尚在防抖等待中的写入（清除数据前调用，防止旧数据被重新写回） */
export function cancelPendingSaves() {
  for (const timer of saveTimers.values()) clearTimeout(timer)
  saveTimers.clear()
}

/** 读取单个数据键的原始字符串；未登录或不存在返回 fallback */
export async function loadRaw(key, fallback = '') {
  if (!authStore.isLoggedIn()) return fallback
  const data = await fetchAll()
  return data[key] ?? fallback
}

/** 读取并 JSON.parse 单个数据键；解析失败或不存在返回 fallback */
export async function loadJSON(key, fallback) {
  const raw = await loadRaw(key, null)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

/* ---------- 保存（按 key 防抖 600ms） ---------- */

const saveTimers = new Map()

/** 保存单个数据键的原始字符串；未登录静默跳过 */
export function saveRaw(key, value) {
  if (!authStore.isLoggedIn()) return
  // 首次全量拉取成功前不写库：此时页面持有的是初始空值，写入会覆盖服务端已有数据
  if (!cache) return
  cache[key] = value
  const old = saveTimers.get(key)
  if (old) clearTimeout(old)
  saveTimers.set(
    key,
    setTimeout(() => {
      saveTimers.delete(key)
      api('/api/data', {
        method: 'PUT',
        body: JSON.stringify({ key, value }),
      }).catch(() => {
        /* 同步失败静默忽略；下次写入会重试 */
      })
    }, 600),
  )
}

/** 保存单个数据键（自动 JSON.stringify） */
export function saveJSON(key, value) {
  saveRaw(key, JSON.stringify(value))
}

/** 立即写入单个数据键（跳过 600ms 防抖），用于用户显式点击「保存」的场景 */
export function flushSave(key) {
  if (!authStore.isLoggedIn()) return
  const pending = saveTimers.get(key)
  if (pending) {
    clearTimeout(pending)
    saveTimers.delete(key)
  }
  const value = cache?.[key]
  if (value === undefined) return
  api('/api/data', {
    method: 'PUT',
    body: JSON.stringify({ key, value }),
  }).catch(() => {
    /* 同步失败静默忽略；后续写入会重试 */
  })
}
