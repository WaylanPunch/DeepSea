/**
 * 消息中心前端层。
 *
 * - 普通用户：收发自己的系统消息（番茄提醒 / 闪卡到期 / 目标达成 / 成就 / 官方通知）
 * - 管理员：额外可查看并管理用户提交的「联系我们」与「意见反馈」
 *
 * 未读数通过极简外部 store 暴露，导航栏红点订阅。
 */
import { authStore } from './auth.js'

/* ---------- 未读数 store ---------- */

let unread = 0
const listeners = new Set()
function emit() {
  for (const fn of listeners) fn()
}

export const messageStore = {
  getUnread: () => unread,
  subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  setUnread(n) {
    unread = Number(n) || 0
    emit()
  },
}

/* ---------- HTTP（带鉴权头，失败静默） ---------- */

async function api(path, options = {}) {
  const token = authStore.getToken()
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

/* ---------- 当前用户的消息 ---------- */

/** 拉取消息列表 + 未读数，同时刷新 store */
export async function fetchMessages({ limit = 50, offset = 0 } = {}) {
  const body = await api(`/api/messages?limit=${limit}&offset=${offset}`)
  try {
    const counts = await fetchUnreadCounts()
    messageStore.setUnread(counts.total ?? body.unread ?? 0)
  } catch {
    messageStore.setUnread(body.unread ?? 0)
  }
  return body
}

/** 写入一条消息（由各模块在事件触发时调用） */
export async function createMessage({ title, content = '', type = 'system' }) {
  if (!authStore.isLoggedIn()) return
  try {
    const body = await api('/api/messages', {
      method: 'POST',
      body: JSON.stringify({ title, content, type }),
    })
    // 新消息默认未读，未读数 +1
    messageStore.setUnread(messageStore.getUnread() + 1)
    return body
  } catch {
    /* 静默失败：消息不是核心功能 */
  }
  return null
}

/** 标记单条已读 */
export async function markRead(id) {
  await api(`/api/messages/${id}/read`, { method: 'POST' })
  try {
    const counts = await fetchUnreadCounts()
    messageStore.setUnread(counts.total ?? Math.max(0, messageStore.getUnread() - 1))
  } catch {
    messageStore.setUnread(Math.max(0, messageStore.getUnread() - 1))
  }
}

/** 全部标记已读 */
export async function markAllRead() {
  await api('/api/messages/read-all', { method: 'POST' })
  try {
    const counts = await fetchUnreadCounts()
    messageStore.setUnread(counts.total ?? 0)
  } catch {
    messageStore.setUnread(0)
  }
}

/** 删除一条自己的消息 */
export async function deleteMessage(id) {
  await api(`/api/messages/${id}`, { method: 'DELETE' })
}

/* ---------- 管理员：联系消息 / 用户反馈 ---------- */

export async function fetchAdminContacts({ limit = 50, offset = 0 } = {}) {
  return api(`/api/admin/contacts?limit=${limit}&offset=${offset}`)
}

export async function markContactRead(id) {
  return api(`/api/admin/contacts/${id}/read`, { method: 'POST' })
}

export async function deleteContact(id) {
  return api(`/api/admin/contacts/${id}`, { method: 'DELETE' })
}

export async function fetchAdminFeedbacks({ limit = 50, offset = 0 } = {}) {
  return api(`/api/admin/feedbacks?limit=${limit}&offset=${offset}`)
}

export async function markFeedbackRead(id) {
  return api(`/api/admin/feedbacks/${id}/read`, { method: 'POST' })
}

export async function deleteFeedback(id) {
  return api(`/api/admin/feedbacks/${id}`, { method: 'DELETE' })
}

/* ---------- 工单对话（管理员端） ---------- */

export async function fetchAdminContactMessages(id) {
  return api(`/api/admin/contacts/${id}/messages`)
}

export async function adminReplyContact(id, content) {
  return api(`/api/admin/contacts/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  })
}

export async function fetchAdminFeedbackMessages(id) {
  return api(`/api/admin/feedbacks/${id}/messages`)
}

export async function adminReplyFeedback(id, content) {
  return api(`/api/admin/feedbacks/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  })
}

/* ---------- 我的工单（用户端） ---------- */

export async function fetchMyContacts() {
  return api('/api/my/contacts')
}

export async function fetchMyContact(id) {
  return api(`/api/my/contacts/${id}`)
}

export async function replyMyContact(id, content) {
  return api(`/api/my/contacts/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  })
}

export async function fetchMyFeedbacks() {
  return api('/api/my/feedbacks')
}

export async function fetchMyFeedback(id) {
  return api(`/api/my/feedbacks/${id}`)
}

export async function replyMyFeedback(id, content) {
  return api(`/api/my/feedbacks/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  })
}

/* ---------- 工单状态更新 ---------- */

export async function updateAdminContactStatus(id, handleStatus) {
  return api(`/api/admin/contacts/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ handle_status: handleStatus }),
  })
}

export async function updateAdminFeedbackStatus(id, handleStatus) {
  return api(`/api/admin/feedbacks/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ handle_status: handleStatus }),
  })
}

export async function updateMyContactStatus(id, handleStatus) {
  return api(`/api/my/contacts/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ handle_status: handleStatus }),
  })
}

export async function updateMyFeedbackStatus(id, handleStatus) {
  return api(`/api/my/feedbacks/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ handle_status: handleStatus }),
  })
}

/* ---------- 未读数汇总（消息 + 通知 + 工单） ---------- */

export async function fetchUnreadCounts() {
  return api('/api/unread-counts')
}

/* ---------- 官方通知（广播，所有用户可见注册后的通知） ---------- */

export async function fetchNotifications({ limit = 50, offset = 0 } = {}) {
  return api(`/api/notifications?limit=${limit}&offset=${offset}`)
}

export async function createNotification({ title, content = '', type = 'official' }) {
  return api('/api/notifications', {
    method: 'POST',
    body: JSON.stringify({ title, content, type }),
  })
}

/** 标记单条官方通知为已读 */
export async function markNotificationRead(id) {
  await api(`/api/notifications/${id}/read`, { method: 'POST' })
  try {
    const counts = await fetchUnreadCounts()
    messageStore.setUnread(counts.total ?? 0)
  } catch {
    /* 静默 */
  }
}

export async function deleteNotification(id) {
  return api(`/api/notifications/${id}`, { method: 'DELETE' })
}

/** 公开：获取更新日志（type=updates），无需登录 */
export async function fetchUpdateLogs() {
  const res = await fetch('/api/notifications/updates')
  let body = null
  try {
    body = await res.json()
  } catch {
    /* 空响应 */
  }
  if (!res.ok) {
    throw new Error(body?.error || `请求失败（${res.status}）`)
  }
  return body
}
