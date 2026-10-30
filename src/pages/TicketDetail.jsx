import { useEffect, useState } from 'react'
import { authStore } from '../lib/auth.js'
import { useToast } from '../components/Toast.jsx'
import {
  fetchAdminContactMessages,
  fetchAdminFeedbackMessages,
  fetchMyContact,
  fetchMyFeedback,
  adminReplyContact,
  adminReplyFeedback,
  replyMyContact,
  replyMyFeedback,
  markContactRead,
  markFeedbackRead,
  updateAdminContactStatus,
  updateAdminFeedbackStatus,
  updateMyContactStatus,
  updateMyFeedbackStatus,
} from '../lib/message.js'

function getRouteParams() {
  const hash = window.location.hash || ''
  const [path, query] = hash.split('?')
  const params = new URLSearchParams(query || '')
  const user = authStore.getUser()
  const isAdmin = user?.role === 'admin'
  return {
    path,
    id: params.get('id'),
    kind: params.get('kind') || 'contact',
    view: params.get('view') || (isAdmin ? 'contacts' : 'my-tickets'),
  }
}

function fmtTs(ts) {
  if (!ts) return ''
  try {
    const d = new Date(Number(ts))
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  } catch {
    return String(ts)
  }
}

function fmtTsFull(ts) {
  if (!ts) return ''
  try {
    const d = new Date(Number(ts))
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  } catch {
    return String(ts)
  }
}

const HANDLE_STATUS = {
  0: { label: '待处理', cls: 'td-tag-pending' },
  1: { label: '处理中', cls: 'td-tag-progress' },
  2: { label: '已关闭', cls: 'td-tag-done' },
}

const STATUS_OPTIONS = [
  { value: 0, label: '待处理' },
  { value: 1, label: '处理中' },
  { value: 2, label: '已关闭' },
]

export default function TicketDetail() {
  const user = authStore.getUser()
  const isAdmin = user?.role === 'admin'
  const toast = useToast()
  const [{ id, kind, view }, setParams] = useState(getRouteParams())
  const [ticket, setTicket] = useState(null)
  const [thread, setThread] = useState([])
  const [loading, setLoading] = useState(true)
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)

  const isContact = kind === 'contact'
  const isFeedback = kind === 'feedback'
  const isClosed = (ticket?.handle_status ?? 0) === 2

  useEffect(() => {
    const onHash = () => setParams(getRouteParams())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    setParams(getRouteParams())
  }, [user])

  const reloadTicket = async () => {
    if (!id || !user) return
    try {
      let body
      if (isAdmin) {
        if (view === 'contacts') body = await fetchAdminContactMessages(id)
        else if (view === 'feedbacks') body = await fetchAdminFeedbackMessages(id)
      } else {
        if (kind === 'contact') body = await fetchMyContact(id)
        else if (kind === 'feedback') body = await fetchMyFeedback(id)
      }
      if (body) {
        setTicket(body.ticket || body.item || null)
        setThread(body.messages || [])
      }
    } catch {}
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!id) { setLoading(false); return }
      if (!user) {
        window.location.hash = '#/login'
        setLoading(false)
        return
      }
      setLoading(true)
      try {
        if (isAdmin) {
          if (view === 'contacts') {
            try {
              const body = await fetchAdminContactMessages(id)
              if (!cancelled) {
                setTicket(body.ticket || null)
                setThread(body.messages || [])
                if (body.ticket && body.ticket.is_read !== 1) {
                  try { await markContactRead(id) } catch {}
                }
              }
            } catch { if (!cancelled) { setTicket(null); setThread([]) } }
          } else if (view === 'feedbacks') {
            try {
              const body = await fetchAdminFeedbackMessages(id)
              if (!cancelled) {
                setTicket(body.ticket || null)
                setThread(body.messages || [])
                if (body.ticket && body.ticket.is_read !== 1) {
                  try { await markFeedbackRead(id) } catch {}
                }
              }
            } catch { if (!cancelled) { setTicket(null); setThread([]) } }
          }
        } else {
          if (kind === 'contact') {
            try {
              const body = await fetchMyContact(id)
              if (!cancelled) {
                setTicket(body.ticket || body.item || null)
                setThread(body.messages || [])
              }
            } catch { if (!cancelled) { setTicket(null); setThread([]) } }
          } else if (kind === 'feedback') {
            try {
              const body = await fetchMyFeedback(id)
              if (!cancelled) {
                setTicket(body.ticket || body.item || null)
                setThread(body.messages || [])
              }
            } catch { if (!cancelled) { setTicket(null); setThread([]) } }
          }
        }
      } catch (err) {
        if (!cancelled) toast.error(err.message || '加载失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [id, kind, view, isAdmin, toast, user])

  const sendReply = async () => {
    if (!id) return
    if (isClosed) {
      toast.error('工单已关闭，无法回复')
      return
    }
    const content = reply.trim()
    if (!content) { toast.error('请输入回复内容'); return }
    setSending(true)
    try {
      if (isAdmin) {
        if (view === 'contacts') await adminReplyContact(id, content)
        else if (view === 'feedbacks') await adminReplyFeedback(id, content)
        else throw new Error('未知工单类型')
      } else {
        if (kind === 'contact') await replyMyContact(id, content)
        else if (kind === 'feedback') await replyMyFeedback(id, content)
        else throw new Error('未知工单类型')
      }
      setReply('')
      await reloadTicket()
      toast.success('发送成功')
    } catch (err) {
      toast.error(err.message || '发送失败')
    } finally {
      setSending(false)
    }
  }

  const handleStatusChange = async (newStatus) => {
    if (!id) return
    if (updatingStatus) return
    setUpdatingStatus(true)
    try {
      if (isAdmin) {
        if (view === 'contacts') await updateAdminContactStatus(id, newStatus)
        else if (view === 'feedbacks') await updateAdminFeedbackStatus(id, newStatus)
      } else {
        if (kind === 'contact') await updateMyContactStatus(id, newStatus)
        else if (kind === 'feedback') await updateMyFeedbackStatus(id, newStatus)
      }
      setTicket((prev) => prev ? { ...prev, handle_status: newStatus, updated_at: Date.now() } : prev)
      if (newStatus === 2) {
        toast.success('工单已关闭')
      } else {
        toast.success(`工单状态已更新为「${HANDLE_STATUS[newStatus]?.label || newStatus}」`)
      }
    } catch (err) {
      toast.error(err.message || '状态更新失败')
    } finally {
      setUpdatingStatus(false)
    }
  }

  const goBack = () => {
    if (isAdmin) {
      if (view === 'contacts') window.location.hash = '#/message?view=contacts'
      else if (view === 'feedbacks') window.location.hash = '#/message?view=feedbacks'
      else window.location.hash = '#/message?view=contacts'
    } else {
      window.location.hash = '#/message?view=my-tickets'
    }
  }

  const hs = HANDLE_STATUS[ticket?.handle_status ?? 0] || HANDLE_STATUS[0]

  return (
    <main className="msg-page">
      {/* 头部 */}
      <header className="gm-head">
        <p className="gm-caption">
          TICKET DETAIL / {isContact ? 'CONTACT' : 'FEEDBACK'}
          {ticket && ` · #${ticket.id}`}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <h1 className="gm-title">
            {isContact ? '联系工单' : '反馈工单'}
            <span className="accent">。</span>
          </h1>
        </div>
      </header>

      {/* 返回按钮 */}
      <div style={{ marginBottom: '1.5rem' }}>
        <button className="msg-action" onClick={goBack}>← 返回消息中心</button>
      </div>

      {loading ? (
        <div className="td-loading">
          <div className="empty">
            <div className="empty-num">--</div>
            <div className="empty-text">加载中...</div>
            <div className="empty-hint">LOADING TICKET</div>
          </div>
        </div>
      ) : !ticket ? (
        <div className="empty">
          <div className="empty-num">404</div>
          <div className="empty-text">未找到工单</div>
          <div className="empty-hint">TICKET NOT FOUND</div>
        </div>
      ) : (
        <div className="td-grid">
          {/* 左栏：工单详情 */}
          <section className="td-col-main">
            {/* 原始工单信息 */}
            <div className="td-card">
              <div className="td-card-head">
                <span className="td-card-num">01</span>
                <span className="td-card-title">原始工单</span>
                <span className="td-card-meta">ORIGINAL</span>
              </div>
              <div className="td-card-body">
                {/* 标题行 */}
                <div className="td-ticket-title">
                  {isContact ? ticket.subject : ticket.name}
                </div>
                <div className="td-ticket-meta">
                  {ticket.name && <span>{ticket.name}</span>}
                  {ticket.email && <span>· {ticket.email}</span>}
                  {ticket.created_at && <span>· {fmtTs(ticket.created_at)}</span>}
                </div>

                {/* 内容主体 */}
                <div className="td-ticket-content">
                  {isContact ? ticket.content : ticket.suggestion}
                </div>

                {/* 详细字段 —— 联系工单 */}
                {isContact && (
                  <div className="td-fields">
                    {ticket.category && (
                      <div className="td-field">
                        <span className="td-field-label">类别</span>
                        <span className="td-field-value td-tag-pill">{ticket.category}</span>
                      </div>
                    )}
                    {ticket.phone && (
                      <div className="td-field">
                        <span className="td-field-label">电话</span>
                        <span className="td-field-value">{ticket.phone}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* 详细字段 —— 反馈工单 */}
                {isFeedback && (
                  <div className="td-fields">
                    {ticket.age != null && (
                      <div className="td-field">
                        <span className="td-field-label">年龄</span>
                        <span className="td-field-value">{ticket.age}</span>
                      </div>
                    )}
                    {ticket.education && (
                      <div className="td-field">
                        <span className="td-field-label">学历</span>
                        <span className="td-field-value td-tag-pill">{ticket.education}</span>
                      </div>
                    )}
                    {ticket.major && (
                      <div className="td-field">
                        <span className="td-field-label">专业</span>
                        <span className="td-field-value">{ticket.major}</span>
                      </div>
                    )}
                    {ticket.status && (
                      <div className="td-field">
                        <span className="td-field-label">当前状态</span>
                        <span className="td-field-value td-tag-pill">{ticket.status}</span>
                      </div>
                    )}
                    {ticket.likes && (
                      <div className="td-field td-field-block">
                        <span className="td-field-label">喜欢</span>
                        <span className="td-field-value">{ticket.likes}</span>
                      </div>
                    )}
                    {ticket.dislikes && (
                      <div className="td-field td-field-block">
                        <span className="td-field-label">不喜欢</span>
                        <span className="td-field-value">{ticket.dislikes}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* 对话记录 */}
            <div className="td-card">
              <div className="td-card-head">
                <span className="td-card-num">02</span>
                <span className="td-card-title">对话记录</span>
                <span className="td-card-meta">{thread.length} 条消息</span>
              </div>
              <div className="td-card-body">
                {thread.length === 0 ? (
                  <div className="td-empty-thread">暂无对话</div>
                ) : (
                  <div className="td-thread">
                    {thread.map((m, idx) => {
                      const sender = m.sender || m.sender_role
                      const isAdminMsg = sender === 'admin'
                      const isMine = isAdmin ? isAdminMsg : !isAdminMsg
                      return (
                        <div key={m.id || idx} className={`td-msg ${isMine ? 'mine' : 'other'}`}>
                          <div className="td-msg-head">
                            <span className="td-msg-sender">
                              {isAdminMsg ? '管理员' : ticket?.name || '用户'}
                            </span>
                            <span className="td-msg-time">{fmtTs(m.created_at)}</span>
                          </div>
                          <div className="td-msg-bubble">{m.content}</div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 回复框 */}
            <div className="td-card">
              <div className="td-card-head">
                <span className="td-card-num">03</span>
                <span className="td-card-title">
                  {isClosed ? '工单已关闭' : '发送回复'}
                </span>
                <span className="td-card-meta">{isClosed ? 'CLOSED' : 'REPLY'}</span>
              </div>
              <div className="td-card-body">
                {isClosed ? (
                  <div className="td-closed-hint">
                    <div className="td-closed-hint-num">×</div>
                    <div className="td-closed-hint-text">工单已关闭，无法继续回复</div>
                    <div className="td-closed-hint-sub">如需继续沟通，请先将工单状态改为「处理中」或「待处理」</div>
                  </div>
                ) : (
                  <>
                    <textarea
                      className="td-reply-textarea"
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      placeholder="输入回复内容..."
                      rows={4}
                    />
                    <div className="td-reply-actions">
                      <button
                        className="msg-action msg-action-primary"
                        onClick={sendReply}
                        disabled={sending}
                      >
                        {sending ? '发送中...' : '发送回复'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* 右栏：工单元信息 */}
          <aside className="td-col-side">
            <div className="td-card td-card-side">
              <div className="td-card-head">
                <span className="td-card-num">INFO</span>
                <span className="td-card-title">工单信息</span>
              </div>
              <div className="td-card-body">
                <dl className="td-meta-list">
                  <div className="td-meta-row">
                    <dt>工单 ID</dt>
                    <dd>{ticket.id}</dd>
                  </div>
                  <div className="td-meta-row">
                    <dt>类型</dt>
                    <dd>{isContact ? '联系消息' : '意见反馈'}</dd>
                  </div>
                  <div className="td-meta-row">
                    <dt>处理状态</dt>
                    <dd><span className={`td-tag ${hs.cls}`}>{hs.label}</span></dd>
                  </div>
                  {ticket.user_id != null && (
                    <div className="td-meta-row">
                      <dt>用户 ID</dt>
                      <dd>{ticket.user_id}</dd>
                    </div>
                  )}
                  <div className="td-meta-row">
                    <dt>创建时间</dt>
                    <dd>{fmtTsFull(ticket.created_at)}</dd>
                  </div>
                  {ticket.updated_at && ticket.updated_at !== ticket.created_at && (
                    <div className="td-meta-row">
                      <dt>更新时间</dt>
                      <dd>{fmtTsFull(ticket.updated_at)}</dd>
                    </div>
                  )}
                  <div className="td-meta-row">
                    <dt>已读状态</dt>
                    <dd>{ticket.is_read === 1 ? '已读' : '未读'}</dd>
                  </div>
                  <div className="td-meta-row">
                    <dt>对话条数</dt>
                    <dd>{thread.length}</dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* 状态切换面板 */}
            <div className="td-card td-card-side" style={{ marginTop: '1.5rem' }}>
              <div className="td-card-head">
                <span className="td-card-num">STATUS</span>
                <span className="td-card-title">处理状态</span>
              </div>
              <div className="td-card-body">
                <div className="td-status-group">
                  {STATUS_OPTIONS.map((opt) => {
                    const active = (ticket.handle_status ?? 0) === opt.value
                    return (
                      <button
                        key={opt.value}
                        className={`td-status-btn ${active ? 'on' : ''}`}
                        onClick={() => handleStatusChange(opt.value)}
                        disabled={updatingStatus || active}
                      >
                        {updatingStatus && !active ? '...' : opt.label}
                      </button>
                    )
                  })}
                </div>
                <div className="td-status-hint">
                  点击状态按钮快速切换。关闭后的工单无法回复。
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </main>
  )
}
