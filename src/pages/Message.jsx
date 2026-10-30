import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSyncExternalStore } from 'react'
import { authStore } from '../lib/auth.js'
import {
  fetchMessages,
  markRead,
  markAllRead,
  deleteMessage,
  fetchAdminContacts,
  deleteContact,
  markContactRead,
  fetchAdminContactMessages,
  adminReplyContact,
  fetchAdminFeedbacks,
  deleteFeedback,
  markFeedbackRead,
  fetchAdminFeedbackMessages,
  adminReplyFeedback,
  fetchMyContacts,
  fetchMyContact,
  replyMyContact,
  fetchMyFeedbacks,
  fetchMyFeedback,
  replyMyFeedback,
  fetchNotifications,
  createNotification,
  markNotificationRead,
  deleteNotification,
  fetchUnreadCounts,
  messageStore,
} from '../lib/message.js'
import { useToast } from '../components/Toast.jsx'

const TYPE_LABEL = {
  system: '系统提醒',
  task: '任务目标',
  achievement: '成就通知',
  official: '官方通知',
  updates: '更新日志',
  others: '其他消息',
}
const TYPE_ICON = {
  system: '🔔',
  task: '🎯',
  achievement: '🏆',
  official: '📢',
  updates: '📝',
  others: '💬',
}

const PUBLISH_TYPES = [
  { value: 'official', label: '官方通知' },
  { value: 'updates', label: '更新日志' },
  { value: 'others', label: '其他消息' },
]

const USER_TABS = [
  { key: 'all', label: '全部' },
  { key: 'system', label: '系统提醒' },
  { key: 'task', label: '任务目标' },
  { key: 'achievement', label: '成就' },
  { key: 'official', label: '官方' },
]

const PAGE_SIZE = 10

function fmtTime(ts) {
  if (!ts) return ''
  const d = new Date(Number(ts))
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function Message() {
  const toast = useToast()
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)
  const isAdmin = user?.role === 'admin'
  const unread = useSyncExternalStore(messageStore.subscribe, messageStore.getUnread)

  // 视图：messages / contacts / feedbacks（管理员）/ my-tickets（用户端我的工单）
  const [view, setView] = useState('messages')
  const [typeFilter, setTypeFilter] = useState('all')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [publishOpen, setPublishOpen] = useState(false)
  const [publishTitle, setPublishTitle] = useState('')
  const [publishContent, setPublishContent] = useState('')
  const [publishType, setPublishType] = useState('official')

  // 工单对话状态
  const [ticketKind, setTicketKind] = useState('contacts') // contacts / feedbacks
  const [openId, setOpenId] = useState(null)               // 当前打开的工单 id
  const [openTicket, setOpenTicket] = useState(null)       // 当前工单详情
  const [thread, setThread] = useState([])                 // 对话消息
  const [myTickets, setMyTickets] = useState([])           // 用户端我的工单列表
  const [replyDraft, setReplyDraft] = useState('')
  const [sending, setSending] = useState(false)
  const threadEndRef = useRef(null)
  // 工单未读数：普通用户=admin回复数，管理员=用户新工单/追问未读数
  const [contactUnread, setContactUnread] = useState(0)
  const [feedbackUnread, setFeedbackUnread] = useState(0)

  // 拉取未读统计（含工单）
  const refreshUnread = useCallback(async () => {
    if (!user) return
    try {
      const counts = await fetchUnreadCounts()
      setContactUnread(counts.contacts || 0)
      setFeedbackUnread(counts.feedbacks || 0)
      if (messageStore && typeof messageStore.setUnread === 'function') {
        messageStore.setUnread(counts.total ?? 0)
      }
    } catch {
      /* 静默 */
    }
  }, [user])

  const load = useCallback(async () => {
    // 未登录不请求消息接口，也不弹“未登录”提示
    if (!user) {
      setItems([])
      setMyTickets([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      if (view === 'messages') {
        // 个人消息 + 官方通知合并，按时间倒序
        const [msgBody, notifBody] = await Promise.all([
          fetchMessages({ limit: 200 }),
          fetchNotifications({ limit: 200 }),
        ])
        const personal = (msgBody.items || []).map((it) => ({ ...it, _kind: 'message' }))
        const official = (notifBody.items || []).map((it) => ({
          ...it,
          _kind: 'notification',
        }))
        const merged = [...personal, ...official].sort(
          (a, b) => Number(b.created_at) - Number(a.created_at),
        )
        setItems(merged)
        if (!openId) {
          setOpenTicket(null)
          setThread([])
        }
      } else if (view === 'contacts' && isAdmin) {
        const body = await fetchAdminContacts({ limit: 100 })
        setItems(body.items || [])
        if (openId && !openTicket) {
          // nothing
        }
      } else if (view === 'feedbacks' && isAdmin) {
        const body = await fetchAdminFeedbacks({ limit: 100 })
        setItems(body.items || [])
      } else if (view === 'my-tickets') {
        // 用户端我的工单：联系 + 反馈合并，按最新活动倒序
        const [c, f] = await Promise.all([fetchMyContacts(), fetchMyFeedbacks()])
        const cItems = (c.items || []).map((it) => ({ ...it, _kind: 'contact' }))
        const fItems = (f.items || []).map((it) => ({ ...it, _kind: 'feedback' }))
        const merged = [...cItems, ...fItems].sort(
          (a, b) => Number(b.updated_at || b.created_at) - Number(a.updated_at || a.created_at),
        )
        setMyTickets(merged)
        setItems([])
        if (!openId) {
          setOpenTicket(null)
          setThread([])
        } else {
          const stillOpen = merged.find((it) => String(it.id) === String(openId) && it._kind === ticketKind)
          if (stillOpen) setOpenTicket(stillOpen)
        }
      }
    } catch (err) {
      toast.error(err.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }, [view, isAdmin, user, toast, openId, ticketKind])

  useEffect(() => {
    load()
    refreshUnread()
  }, [load, refreshUnread])

  const filtered = useMemo(() => {
    if (view === 'my-tickets') return myTickets
    if (view !== 'messages' || typeFilter === 'all') return items
    if (typeFilter === 'official') return items.filter((it) => it._kind === 'notification')
    // 系统/任务/成就 tab 只看个人消息，排除官方通知
    return items.filter((it) => it._kind !== 'notification' && it.type === typeFilter)
  }, [items, view, typeFilter, myTickets])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const switchView = (v) => {
    setView(v)
    setPage(1)
  }
  const switchType = (k) => {
    setTypeFilter(k)
    setPage(1)
  }

  const onRead = async (item) => {
    if (item.is_read) return
    try {
      if (view === 'messages') {
        // 官方通知和个人消息走不同的已读接口
        if (item._kind === 'notification') {
          await markNotificationRead(item.id)
        } else {
          await markRead(item.id)
        }
        setItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, is_read: 1 } : it)),
        )
      }
    } catch (err) {
      toast.error(err.message || '操作失败')
    }
  }

  /** 打开管理员端工单对话 */
  const openAdminTicket = (item) => {
    if (!authStore.isLoggedIn()) {
      sessionStorage.setItem('deepsea.preHash', '#/message')
      window.location.hash = '#/login'
      return
    }
    if (view === 'contacts') {
      window.location.hash = `#/ticket?view=contacts&id=${encodeURIComponent(item.id)}&kind=contact`
    } else if (view === 'feedbacks') {
      window.location.hash = `#/ticket?view=feedbacks&id=${encodeURIComponent(item.id)}&kind=feedback`
    }
  }

  /** 打开用户端我的工单对话 */
  const openMyTicket = (item) => {
    if (!authStore.isLoggedIn()) {
      sessionStorage.setItem('deepsea.preHash', '#/message')
      window.location.hash = '#/login'
      return
    }
    window.location.hash = `#/ticket?view=my-tickets&id=${encodeURIComponent(item.id)}&kind=${encodeURIComponent(item._kind || 'contact')}`
  }

  const onDelete = async (item) => {
    try {
      if (view === 'messages') {
        if (item._kind === 'notification') await deleteNotification(item.id)
        else await deleteMessage(item.id)
      } else if (view === 'contacts') {
        await deleteContact(item.id)
        if (openId === item.id) { setOpenId(null); setThread([]) }
      } else if (view === 'feedbacks') {
        await deleteFeedback(item.id)
        if (openId === item.id) { setOpenId(null); setThread([]) }
      } else if (view === 'my-tickets') {
        // 删除自己工单的界面逻辑：直接刷新列表
        load()
      }
      setItems((prev) => prev.filter((it) => it.id !== item.id))
      toast.success('已删除')
    } catch (err) {
      toast.error(err.message || '删除失败')
    }
  }

  /** 发送回复（根据当前上下文区分管理员/用户） */
  const sendReply = async () => {
    const content = replyDraft.trim()
    if (!openId || sending) return
    if (!content) {
      toast.error('请输入回复内容')
      return
    }
    setSending(true)
    try {
      if (view === 'contacts' && isAdmin) {
        await adminReplyContact(openId, content)
      } else if (view === 'feedbacks' && isAdmin) {
        await adminReplyFeedback(openId, content)
      } else if (view === 'my-tickets' && ticketKind === 'contact') {
        await replyMyContact(openId, content)
      } else if (view === 'my-tickets' && ticketKind === 'feedback') {
        await replyMyFeedback(openId, content)
      } else {
        return
      }
      // 重新拉取对话
      let body
      if (view === 'contacts') body = await fetchAdminContactMessages(openId)
      else if (view === 'feedbacks') body = await fetchAdminFeedbackMessages(openId)
      else if (view === 'my-tickets' && ticketKind === 'contact') body = await fetchMyContact(openId)
      else if (view === 'my-tickets' && ticketKind === 'feedback') body = await fetchMyFeedback(openId)
      if (body) {
        setThread(body.messages || [])
        setReplyDraft('')
      }
      // 有新对话后刷新列表
      await load()
      await refreshUnread()
    } catch (err) {
      toast.error(err.message || '发送失败')
    } finally {
      setSending(false)
    }
  }

  // 对话滚动到底部
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [thread.length])

  const onReadAll = async () => {
    try {
      await markAllRead()
      // 把当前列表里未读的官方通知也逐个标记已读（广播通知无批量接口）
      const notifIds = items.filter((it) => it._kind === 'notification' && !it.is_read).map((it) => it.id)
      await Promise.all(notifIds.map((id) => markNotificationRead(id)))
      setItems((prev) => prev.map((it) => ({ ...it, is_read: 1 })))
      toast.success('全部已读')
    } catch (err) {
      toast.error(err.message || '操作失败')
    }
  }

  const onPublish = async () => {
    const title = publishTitle.trim()
    if (!title) {
      toast.error('请填写通知标题')
      return
    }
    try {
      await createNotification({ title, content: publishContent.trim(), type: publishType })
      toast.success('官方通知已发布')
      setPublishOpen(false)
      setPublishTitle('')
      setPublishContent('')
      setPublishType('official')
      load()
    } catch (err) {
      toast.error(err.message || '发布失败')
    }
  }

  return (
    <main className="msg-page">
      <header className="gm-head">
        <p className="gm-caption">消息中心 / MESSAGE</p>
        <h1 className="gm-title">
          消息中心<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          {isAdmin ? '管理员视图：可管理系统消息、用户联系与意见反馈。' : '集中查看系统提醒、目标达成、成就与官方通知。'}
        </p>
      </header>

      {/* 视图切换 */}
      <nav className="msg-views" role="tablist">
        <button
          className={`msg-view${view === 'messages' ? ' active' : ''}`}
          onClick={() => switchView('messages')}
        >
          我的消息
          {unread > 0 && <span className="msg-badge">{unread}</span>}
        </button>
        {!isAdmin && (
          <button
            className={`msg-view${view === 'my-tickets' ? ' active' : ''}`}
            onClick={() => switchView('my-tickets')}
          >
            我的工单
            {(contactUnread + feedbackUnread) > 0 && <span className="msg-badge">{contactUnread + feedbackUnread}</span>}
          </button>
        )}
        {isAdmin && (
          <>
            <button
              className={`msg-view${view === 'contacts' ? ' active' : ''}`}
              onClick={() => switchView('contacts')}
            >
              联系消息
              {contactUnread > 0 && <span className="msg-badge">{contactUnread}</span>}
            </button>
            <button
              className={`msg-view${view === 'feedbacks' ? ' active' : ''}`}
              onClick={() => switchView('feedbacks')}
            >
              意见反馈
              {feedbackUnread > 0 && <span className="msg-badge">{feedbackUnread}</span>}
            </button>
          </>
        )}
      </nav>

      {/* 消息类型过滤 + 全部已读（仅我的消息） */}
      {view === 'messages' && (
        <div className="msg-toolbar">
          <div className="msg-tabs">
            {USER_TABS.map((t) => (
              <button
                key={t.key}
                className={`msg-tab${typeFilter === t.key ? ' active' : ''}`}
                onClick={() => switchType(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div class="msg-tabs">
            {unread > 0 && (
              <button className="msg-action" onClick={onReadAll}>
                全部标为已读
              </button>
            )}
            {isAdmin && (
              <button className="msg-action" onClick={() => setPublishOpen(true)}>
                发布通知
              </button>
              )}
            </div>
        </div>
      )}

      {/* 列表 */}
      <div className="msg-list">
        {loading ? (
          <p className="msg-empty">加载中…</p>
        ) : view === 'my-tickets' ? (
          myTickets.length === 0 ? (
            <p className="msg-empty">暂无工单</p>
          ) : (
            <>
              <ul className="msg-ul">
                {pageItems.map((it) => (
                  <li
                    key={`${it._kind}-${it.id}`}
                    className={`msg-item${(it.unread_reply_count || 0) > 0 ? ' unread' : ''}`}
                    onClick={() => openMyTicket(it)}
                  >
                    <div className="msg-item-body">
                      <div className="msg-item-title">
                        {it.subject || (it._kind === 'contact' ? '联系' : '反馈')}
                        {(it.unread_reply_count || 0) > 0 && <span className="msg-dot" />}
                      </div>
                      <p className="msg-item-content">{it.content || it.suggestion}</p>
                      <div className="msg-item-meta">
                        <span className="msg-item-type">{it._kind === 'contact' ? '联系' : '反馈'}</span>
                        <span className="msg-item-time">{fmtTime(it.updated_at || it.created_at)}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {totalPages > 1 && (
                <div className="msg-pager">
                  <button type="button" className="msg-page-btn" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>上一页</button>
                  <span className="msg-page-info">{safePage} / {totalPages}</span>
                  <button type="button" className="msg-page-btn" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>下一页</button>
                </div>
              )}
            </>
          )
        ) : filtered.length === 0 ? (
          <p className="msg-empty">暂无消息</p>
        ) : (
          <>
            <ul className="msg-ul">
              {pageItems.map((it) => (
                <li
                  key={it.id}
                  className={`msg-item${(it.unread_reply_count || 0) > 0 || it.is_read === 0 ? ' unread' : ''}`}
                  onClick={() => {
                    if (view === 'messages') onRead(it)
                    else if (view === 'contacts') openAdminTicket(it)
                    else if (view === 'feedbacks') openAdminTicket(it)
                  }}
                >
                  {view === 'messages' ? (
                    <>
                      <span className="msg-item-icon" aria-hidden="true">
                        {TYPE_ICON[it.type] || '🔔'}
                      </span>
                      <div className="msg-item-body">
                        <div className="msg-item-title">
                          {it.title}
                          {!it.is_read && <span className="msg-dot" />}
                        </div>
                        {it.content && <p className="msg-item-content">{it.content}</p>}
                        <div className="msg-item-meta">
                          <span className="msg-item-type">{TYPE_LABEL[it.type] || it.type}</span>
                          <span className="msg-item-time">{fmtTime(it.created_at)}</span>
                        </div>
                      </div>
                    </>
                  ) : view === 'contacts' ? (
                    <div className="msg-item-body">
                      <div className="msg-item-title">
                        {it.subject || '(无主题)'}
                        {(it.unread_reply_count || 0) > 0 || it.is_read === 0 ? <span className="msg-dot" /> : null}
                      </div>
                      <p className="msg-item-content">{it.content}</p>
                      <div className="msg-item-meta">
                        <span>
                          {it.name}
                          {it.email ? ` · ${it.email}` : ''}
                        </span>
                        {it.category && <span className="msg-item-type">{it.category}</span>}
                        <span className="msg-item-time">{fmtTime(it.updated_at || it.created_at)}</span>
                      </div>
                    </div>
                  ) : view === 'feedbacks' ? (
                    <div className="msg-item-body">
                      <div className="msg-item-title">
                        {it.name || '匿名反馈'}
                        {(it.unread_reply_count || 0) > 0 || it.is_read === 0 ? <span className="msg-dot" /> : null}
                      </div>
                      {it.suggestion && <p className="msg-item-content">{it.suggestion}</p>}
                      <div className="msg-item-meta">
                        <span>
                          {it.email}
                          {it.education ? ` · ${it.education}` : ''}
                          {it.status ? ` · ${it.status}` : ''}
                        </span>
                        <span className="msg-item-time">{fmtTime(it.updated_at || it.created_at)}</span>
                      </div>
                    </div>
                  ) : view === 'my-tickets' ? (
                    <div className="msg-item-body">
                      <div className="msg-item-title">
                        {it.subject || (it._kind === 'contact' ? '联系' : '反馈')}
                        {(it.unread_reply_count || 0) > 0 ? <span className="msg-dot" /> : null}
                      </div>
                      <p className="msg-item-content">{it.content || it.suggestion}</p>
                      <div className="msg-item-meta">
                        <span className="msg-item-type">{it._kind === 'contact' ? '联系' : '反馈'}</span>
                        <span className="msg-item-time">{fmtTime(it.updated_at || it.created_at)}</span>
                      </div>
                    </div>
                  ) : null}
                  {(view === 'contacts' || view === 'feedbacks') && (
                    <button
                      type="button"
                      className="msg-del"
                      aria-label="删除"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDelete(it)
                      }}
                    >
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {totalPages > 1 && (
              <div className="msg-pager">
                <button
                  type="button"
                  className="msg-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  上一页
                </button>
                <span className="msg-page-info">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="msg-page-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* 管理员发布官方通知弹窗 */}
      {publishOpen && (
        <div className="msg-modal" onClick={() => setPublishOpen(false)}>
          <div className="msg-modal-box" onClick={(e) => e.stopPropagation()}>
            <h3 className="msg-modal-title">发布官方通知</h3>
            <label className="msg-modal-label">标题</label>
            <input
              className="msg-modal-input"
              value={publishTitle}
              onChange={(e) => setPublishTitle(e.target.value)}
              placeholder="通知标题"
              maxLength={100}
            />
            <label className="msg-modal-label">消息类型</label>
            <select
              className="msg-modal-input"
              value={publishType}
              onChange={(e) => setPublishType(e.target.value)}
            >
              {PUBLISH_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <label className="msg-modal-label">内容（可选）</label>
            <textarea
              className="msg-modal-textarea"
              value={publishContent}
              onChange={(e) => setPublishContent(e.target.value)}
              placeholder="通知正文"
              rows={4}
              maxLength={5000}
            />
            <div className="msg-modal-actions">
              <button className="msg-action msg-action-primary" onClick={onPublish}>
                发布
              </button>
              <button className="msg-action" onClick={() => setPublishOpen(false)}>
                取消
              </button>              
            </div>
          </div>
        </div>
      )}

      {/* 工单对话弹窗 */}
      {openId && (
        <div className="msg-modal" onClick={() => { setOpenId(null); setThread([]); load(); refreshUnread(); }}>
          <div className="msg-modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720, height: '82vh', display: 'flex', flexDirection: 'column' }}>
            <h3 className="msg-modal-title">
              {ticketKind === 'contacts' || ticketKind === 'contact' ? '联系工单' : '反馈工单'}
              {openTicket?.subject ? ` · ${openTicket.subject}` : ''}
            </h3>
            <div style={{ flex: 1, overflowY: 'auto', marginBottom: 14, border: '1px solid var(--border)', borderRadius: 10, padding: '14px 16px', background: 'rgba(255,255,255,0.01)' }}>
              {thread.map((m, idx) => {
                const senderIsAdmin = m.sender_role === 'admin' || m.sender === 'admin'
                const isMine = (view === 'my-tickets') ? !senderIsAdmin : (isAdmin ? senderIsAdmin : !senderIsAdmin)
                const senderName = senderIsAdmin
                  ? '管理员'
                  : ((view === 'my-tickets') ? (user?.display_name || '我') : (m.sender_name || (openTicket?.name || '用户')))
                return (
                  <div key={m.id || idx} style={{ marginBottom: 16, textAlign: isMine ? 'right' : 'left' }}>
                    <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>
                      {senderName}
                    </div>
                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: isMine ? 'flex-end' : 'flex-start', maxWidth: '78%' }}>
                      <div style={{ padding: '9px 14px', borderRadius: 16, borderTopRightRadius: isMine ? 6 : 16, borderTopLeftRadius: isMine ? 16 : 6, background: isMine ? 'linear-gradient(135deg, rgba(143, 167, 255, 0.28) 0%, rgba(167, 139, 250, 0.22) 100%)' : 'rgba(255,255,255,0.06)', textAlign: 'left', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.7, boxShadow: '0 10px 30px -18px rgba(167,139,250,0.9)' }}>
                        {m.content}
                      </div>
                      <div style={{ fontSize: 11, opacity: 0.5, marginTop: 4 }}>{fmtTime(m.created_at)}</div>
                    </div>
                  </div>
                )
              })}
              <div ref={threadEndRef} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
              <textarea
                className="msg-modal-textarea"
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder="输入回复内容，按 Enter 发送，Shift+Enter 换行..."
                rows={3}
                style={{ width: '100%', minHeight: 76 }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    sendReply()
                  }
                }}
              />
              <div className="msg-modal-actions" style={{ justifyContent: 'flex-end', gap: 8, width: '100%' }}>
                <button className="msg-action" onClick={() => { setOpenId(null); setThread([]); load(); refreshUnread(); }}>
                  关闭
                </button>
                <button className="msg-action msg-action-primary" onClick={sendReply} disabled={sending}>
                  {sending ? '发送中...' : '发送'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

export default Message
