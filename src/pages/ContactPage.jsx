import { useSyncExternalStore, useState } from 'react'
import { authStore } from '../lib/auth.js'
import { INFO_DOCS } from '../lib/infoDocs.js'
import { useToast } from '../components/Toast.jsx'

const CATEGORY_OPTIONS = ['互动交流', '问题求助', '产品建议']

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function emptyForm(user) {
  return {
    name: user?.displayName || user?.username || '',
    email: user?.email || '',
    subject: '',
    category: '',
    content: '',
  }
}

export default function ContactPage() {
  const toast = useToast()
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)
  const [form, setForm] = useState(() => emptyForm(user))
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  function validate() {
    if (!form.name.trim()) return '请填写您的称呼'
    if (!EMAIL_RE.test(form.email.trim())) return '请填写正确的邮箱地址'
    if (!form.subject.trim()) return '请填写主题'
    if (!form.content.trim()) return '请填写邮件内容'
    return ''
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const msg = validate()
    if (msg) {
      setError(msg)
      toast.error(msg)
      return
    }
    setError('')
    setPending(true)
    try {
      const token = authStore.getToken()
      const headers = { 'Content-Type': 'application/json' }
      if (token) headers.Authorization = `Bearer ${token}`
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers,
        body: JSON.stringify(form),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || '提交失败，请稍后再试')
      }
      setDone(true)
      setForm(emptyForm(user))
      toast.success('邮件已发送，我们会尽快回复你')
    } catch (err) {
      const text = err.message || '提交失败，请稍后再试'
      setError(text)
      toast.error(text)
    } finally {
      setPending(false)
    }
  }

  if (done) {
    return (
      <main className="doc-page">
        <header className="gm-head">
          <p className="gm-caption">联系我们 / CONTACT US</p>
          <h1 className="gm-title">
            已收到你的来信<span className="accent">。</span>
          </h1>
        </header>
        <div className="doc-body">
          <p>
            感谢你联系深海工作区。我们已收到你的消息，会尽快通过邮件回复你。
          </p>
          <button className="doc-action" type="button" onClick={() => setDone(false)}>
            再写一封<span className="doc-action-arrow">→</span>
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="doc-page">
      <header className="gm-head">
        <p className="gm-caption">联系我们 / CONTACT US</p>
        <h1 className="gm-title">
          联系我们<span className="accent">。</span>
        </h1>
        <div className="gm-sub">
          {INFO_DOCS.contact.paras.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      </header>

      <form className="fb-form" onSubmit={handleSubmit} noValidate>
        <div className="fb-row">
          <label className="fb-field">
            <span className="auth-label">称呼 *</span>
            <input
              className="auth-input fb-input"
              type="text"
              name="name"
              value={form.name}
              onChange={set('name')}
              placeholder="如何称呼你"
              autoComplete="name"
            />
          </label>

          <label className="fb-field">
            <span className="auth-label">邮箱 *</span>
            <input
              className="auth-input fb-input"
              type="email"
              name="email"
              value={form.email}
              onChange={set('email')}
              placeholder="用于回复你的邮件"
              autoComplete="email"
            />
          </label>
        </div>

        <div className="fb-row">
          <label className="fb-field">
            <span className="auth-label">主题 *</span>
            <input
              className="auth-input fb-input"
              type="text"
              name="subject"
              value={form.subject}
              onChange={set('subject')}
              placeholder="一句话概括你的来意"
            />
          </label>

          <label className="fb-field">
            <span className="auth-label">邮件类别</span>
            <select
              className="auth-input fb-input"
              name="category"
              value={form.category}
              onChange={set('category')}
            >
              <option value="">请选择</option>
              {CATEGORY_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="fb-field">
          <span className="auth-label">内容 *</span>
          <textarea
            className="auth-input fb-textarea"
            name="content"
            rows="8"
            value={form.content}
            onChange={set('content')}
            placeholder="请详细描述你想告诉我们的内容……"
          />
        </label>

        {error && <p className="auth-error">{error}</p>}

        <button className="auth-submit" type="submit" disabled={pending}>
          {pending ? '发送中…' : '发送邮件'}
        </button>

        {user && (
          <p className="fb-hint">
            已登录账户：{user.displayName || user.username}，称呼与邮箱已自动填充。
          </p>
        )}
      </form>
    </main>
  )
}
