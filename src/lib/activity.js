/**
 * 活动日志：个人中心「工作记录」与活跃热力图的唯一真实数据来源。
 *
 * 事件结构 { t: 毫秒时间戳, type, text }：
 * - task_done   完成任务（text: 任务文本）
 * - task_add    新建任务（text: 任务文本，默认不进明细，仅用于活跃度）
 * - pomodoro    完成一次专注（text: 专注 / 深度专注）
 * - goal_add    新建目标（text: 目标标题）
 * - card_review 完成一轮闪卡复习（text: 卡组名 · 张数）
 * - note_add    新建笔记（text: 笔记标题）
 *
 * 数据仅存服务端（登录态），本地以内存数组缓存；未登录时不记录。
 * 仅保留最近 800 条，避免无限增长。
 */
import { loadRaw, saveRaw } from './data.js'

export const ACTIVITY_KEY = 'deepsea.activity.v1'
const MAX_ITEMS = 800

export const ACTIVITY_LABELS = {
  task_done: '完成任务',
  task_add: '新建任务',
  pomodoro: '完成专注',
  goal_add: '新建目标',
  card_review: '复习闪卡',
  note_add: '新建笔记',
}

let list = []
let loaded = false
let loadPromise = null

/** 从服务端加载活动记录到内存（幂等，并发只请求一次） */
export async function loadActivityAsync() {
  if (loaded) return list
  if (loadPromise) return loadPromise
  loadPromise = (async () => {
    try {
      const raw = await loadRaw(ACTIVITY_KEY, '[]')
      try {
        const parsed = JSON.parse(raw)
        list = Array.isArray(parsed) ? parsed : []
      } catch {
        list = []
      }
      loaded = true
      return list
    } catch (err) {
      // 拉取失败时重置 Promise，避免后续记录被永久卡住
      loadPromise = null
      throw err
    }
  })()
  return loadPromise
}

/** 追加一条活动记录（未登录时静默跳过） */
export async function logActivity(type, text = '') {
  if (!loaded) {
    try {
      await loadActivityAsync()
    } catch {
      return
    }
  }
  list.push({ t: Date.now(), type, text: String(text).slice(0, 80) })
  // 超出上限只保留最新的部分
  list = list.slice(-MAX_ITEMS)
  saveRaw(ACTIVITY_KEY, JSON.stringify(list))
}

/** 同步返回内存中的活动记录（按时间倒序） */
export function loadActivity() {
  return [...list].sort((a, b) => b.t - a.t)
}

/* ---------- 个人中心使用的派生统计（全部基于真实数据） ---------- */

function dayKey(t) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

/** 按天聚合计数，返回 Map<dayKey, count> */
export function countByDay(list) {
  const map = new Map()
  for (const item of list) {
    const k = dayKey(item.t)
    map.set(k, (map.get(k) ?? 0) + 1)
  }
  return map
}

/** 过滤出近 n 天（含今天）的记录 */
export function withinDays(list, days) {
  const start = startOfToday() - (days - 1) * 86400000
  return list.filter((item) => item.t >= start)
}

export function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 生成近 weeks 周的热力图格子（对齐 GitHub 风格：列=周，行=周一到周日）。
 * 返回 [{ dateKey, count, inRange }]，从本周周一开始的格子到今天为止。
 */
export function buildHeatmap(list, weeks = 27) {
  const counts = countByDay(list)
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // 回到 weeks*7 天前所在周的周一
  const cursor = new Date(today)
  cursor.setDate(cursor.getDate() - (weeks - 1) * 7)
  const dow = (cursor.getDay() + 6) % 7 // 周一=0
  cursor.setDate(cursor.getDate() - dow)

  const cells = []
  const end = today.getTime()
  while (cursor.getTime() <= end) {
    const key = dayKey(cursor.getTime())
    cells.push({
      dateKey: key,
      count: counts.get(key) ?? 0,
      inRange: cursor.getTime() >= end - (weeks - 1) * 7 * 86400000 - 6 * 86400000,
    })
    cursor.setDate(cursor.getDate() + 1)
  }
  return cells
}

/** 按事件类型计数，返回 { task_done: n, ... } */
export function countByType(list) {
  const result = {}
  for (const item of list) {
    result[item.type] = (result[item.type] ?? 0) + 1
  }
  return result
}

/** 有活动记录的不同日期总数 */
export function activeDayCount(list) {
  return countByDay(list).size
}

/** 截至今天（或昨天）的连续活跃天数；今天尚无记录不断档 */
export function currentStreak(list) {
  const days = countByDay(list)
  if (days.size === 0) return 0
  const cursor = new Date()
  cursor.setHours(0, 0, 0, 0)
  // 今天还没有活动时，从昨天起算，避免清晨 streak 显示为 0
  if (!days.has(dayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1)
  }
  let streak = 0
  while (days.has(dayKey(cursor.getTime()))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}
