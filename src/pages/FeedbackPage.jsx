import { useSyncExternalStore, useState } from 'react'
import { authStore } from '../lib/auth.js'
import { INFO_DOCS } from '../lib/infoDocs.js'
import { useToast } from '../components/Toast.jsx'

const EDUCATION_OPTIONS = ['高中', '大专', '本科', '硕士', '博士', '其他']
const STATUS_OPTIONS = ['学生', '工作', '无业', '其他']

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function emptyForm(user) {
  return {
    name: user?.displayName || user?.username || '',
    email: user?.email || '',
    age: '',
    education: '',
    major: '',
    status: '',
    likes: '',
    dislikes: '',
    suggestion: '',
  }
}

export default function FeedbackPage() {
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
    if (form.age !== '') {
      const n = Number(form.age)
      if (!Number.isFinite(n) || n < 0 || n > 120) return '年龄格式不正确'
    }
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
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...form, age: form.age === '' ? null : Number(form.age) }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || '提交失败，请稍后再试')
      }
      setDone(true)
      setForm(emptyForm(user))
      toast.success('反馈已提交，感谢你的建议')
    } catch (err) {
      const text = err.message || '提交失败，请稍后再试'
      setError(text)
      toast.error(text)
    } finally {
      setPending(false)
    }
  }

  const fieldCls = (key) =>
    `auth-input fb-input${error && key === 'name' && !form.name ? ' fb-input-error' : ''}`

  if (done) {
    return (
      <main className="doc-page">
        <header className="gm-head">
          <p className="gm-caption">意见反馈 / FEEDBACK</p>
          <h1 className="gm-title">
            感谢反馈<span className="accent">。</span>
          </h1>
        </header>
        <div className="doc-body">
          <p>
            你的每一条建议我们都会认真阅读。感谢你抽出时间帮助深海工作区变得更好，期待与你一起成长。
          </p>
          <button className="doc-action" type="button" onClick={() => setDone(false)}>
            再提交一条<span className="doc-action-arrow">→</span>
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="doc-page">
      <header className="gm-head">
        <p className="gm-caption">意见反馈 / FEEDBACK</p>
        <h1 className="gm-title">
          意见反馈<span className="accent">。</span>
        </h1>
        <div className="gm-sub">
          {INFO_DOCS.feedback.paras.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      </header>

      <form className="fb-form" onSubmit={handleSubmit} noValidate>
        <div className="fb-row">
          <label className="fb-field">
            <span className="auth-label">称呼 *</span>
            <input
              className={fieldCls('name')}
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
              placeholder="用于回复你的反馈"
              autoComplete="email"
            />
          </label>
        </div>

        <div className="fb-row">
          <label className="fb-field">
            <span className="auth-label">年龄</span>
            <input
              className="auth-input fb-input"
              type="number"
              name="age"
              min="0"
              max="120"
              value={form.age}
              onChange={set('age')}
              placeholder="选填"
            />
          </label>

          <label className="fb-field">
            <span className="auth-label">学历</span>
            <select
              className="auth-input fb-input"
              name="education"
              value={form.education}
              onChange={set('education')}
            >
              <option value="">请选择</option>
              {EDUCATION_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="fb-row">
          <label className="fb-field">
            <span className="auth-label">专业</span>
            <input
              className="auth-input fb-input"
              type="text"
              name="major"
              value={form.major}
              onChange={set('major')}
              placeholder="所在或所学专业"
            />
          </label>

          <div className="fb-field">
            <span className="auth-label">目前状态</span>
            <div className="fb-radios">
              {STATUS_OPTIONS.map((o) => (
                <label key={o} className="fb-radio">
                  <input
                    type="radio"
                    name="status"
                    value={o}
                    checked={form.status === o}
                    onChange={set('status')}
                  />
                  <span>{o}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <label className="fb-field">
          <span className="auth-label">做得好的地方</span>
          <textarea
            className="auth-input fb-textarea"
            name="likes"
            rows="3"
            value={form.likes}
            onChange={set('likes')}
            placeholder="你觉得深海工作区哪些地方让你满意？"
          />
        </label>

        <label className="fb-field">
          <span className="auth-label">做得不好的地方</span>
          <textarea
            className="auth-input fb-textarea"
            name="dislikes"
            rows="3"
            value={form.dislikes}
            onChange={set('dislikes')}
            placeholder="哪些体验需要改进？"
          />
        </label>

        <label className="fb-field">
          <span className="auth-label">其他意见</span>
          <textarea
            className="auth-input fb-textarea"
            name="suggestion"
            rows="4"
            value={form.suggestion}
            onChange={set('suggestion')}
            placeholder="任何想对我们说的话……"
          />
        </label>

        {error && <p className="auth-error">{error}</p>}

        <button className="auth-submit" type="submit" disabled={pending}>
          {pending ? '提交中…' : '提交反馈'}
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
