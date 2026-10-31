import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { login, register, resetPassword } from '../lib/auth.js'
import { queueToast, useToast } from '../components/Toast.jsx'

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** debounce util */
function useDebounced(value, delay = 400) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

/* 眼睛图标：密码可见 / 隐藏 */
function EyeIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path
        d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path
        d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 13.5l11-11"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** 密码输入框，右侧带可见性切换 */
function PasswordField({ label, value, onChange, placeholder, autoComplete }) {
  const [show, setShow] = useState(false)
  return (
    <label className="auth-field">
      <span className="auth-label">{label}</span>
      <div className="auth-pw-wrap">
        <input
          className="auth-input"
          type={show ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="auth-pw-toggle"
          aria-label={show ? '隐藏密码' : '显示密码'}
          aria-pressed={show}
          onClick={() => setShow((s) => !s)}
        >
          {show ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
    </label>
  )
}

/**
 * 登录 / 注册 / 找回密码页。
 * 登录与注册需先勾选「已阅读并同意用户协议与隐私政策」；
 * 登录成功后刷新页面回到来源路由（默认首页），各页面从服务端拉取最新数据。
 */
export default function Login() {
  const toast = useToast()
  const [mode, setMode] = useState('login') // 'login' | 'register' | 'reset'
  const [account, setAccount] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [email, setEmail] = useState('')
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)

  // 注册页：实时检查用户名是否可用
  const debouncedUsername = useDebounced(username.trim(), 500)
  const [usernameCheck, setUsernameCheck] = useState({ state: 'idle', msg: '' }) // idle | checking | ok | taken | invalid
  const usernameCheckedRef = useRef('')

  useEffect(() => {
    // 切模式或清空输入时重置
    if (mode !== 'register' || !username.trim()) {
      setUsernameCheck({ state: 'idle', msg: '' })
      usernameCheckedRef.current = ''
      return
    }
    if (!USERNAME_RE.test(username.trim())) {
      setUsernameCheck({ state: 'invalid', msg: '账户名为 3–20 位字母、数字或下划线' })
      usernameCheckedRef.current = ''
      return
    }
    // 相同值不重复请求
    if (usernameCheckedRef.current === username.trim()) return
    usernameCheckedRef.current = username.trim()

    let cancelled = false
    setUsernameCheck({ state: 'checking', msg: '检查中...' })
    fetch(`/api/users/check?username=${encodeURIComponent(username.trim())}`)
      .then((r) => r.json().catch(() => ({})).then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (cancelled) return
        if (ok && body.exists) {
          setUsernameCheck({ state: 'taken', msg: '该账户名已被注册，请换一个' })
        } else if (ok && !body.exists) {
          setUsernameCheck({ state: 'ok', msg: '账户名可用' })
        } else {
          setUsernameCheck({ state: 'idle', msg: '' })
          usernameCheckedRef.current = ''
        }
      })
      .catch(() => {
        if (cancelled) return
        setUsernameCheck({ state: 'idle', msg: '' })
        usernameCheckedRef.current = ''
      })
    return () => { cancelled = true }
  }, [debouncedUsername, mode])

  const switchMode = (next) => {
    setMode(next)
    setError('')
    setNotice('')
    setAgree(false)
  }

  /** 提交前的本地校验；返回错误文案或空串 */
  function validate() {
    if (mode === 'login') {
      if (!account.trim() || !password) return '请输入账户和密码'
      if (!agree) return '请先阅读并同意用户协议与隐私政策'
      return ''
    }
    if (mode === 'register') {
      if (!USERNAME_RE.test(username.trim())) return '账户名为 3–20 位字母、数字或下划线'
      if (usernameCheck.state === 'taken') return usernameCheck.msg
      if (usernameCheck.state === 'checking') return '正在检查账户名，请稍候'
      if (password.length < 6 || password.length > 64) return '密码长度需为 6–64 位'
      if (password !== password2) return '两次输入的密码不一致'
      if (email.trim() && !EMAIL_RE.test(email.trim())) return '邮箱格式不正确'
      if (!agree) return '请先阅读并同意用户协议与隐私政策'
      return ''
    }
    // reset
    if (!account.trim()) return '请输入账户名'
    if (!EMAIL_RE.test(email.trim())) return '请输入正确的绑定邮箱'
    if (password.length < 6 || password.length > 64) return '新密码长度需为 6–64 位'
    if (password !== password2) return '两次输入的密码不一致'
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

    setPending(true)
    setError('')
    try {
      if (mode === 'login') {
        await login({ account: account.trim(), password })
      } else if (mode === 'register') {
        await register({ username: username.trim(), password, email: email.trim() })
      } else {
        await resetPassword({ account: account.trim(), email: email.trim(), newPassword: password })
        setPassword('')
        setPassword2('')
        setNotice('密码已重置，请使用新密码登录')
        setMode('login')
        setPending(false)
        toast.success('密码已重置，请使用新密码登录')
        return
      }
      // 登录后整页刷新，各页面会按需从服务端拉取最新数据
      const back = sessionStorage.getItem('deepsea.preHash') || '#/'
      sessionStorage.removeItem('deepsea.preHash')
      queueToast(mode === 'login' ? '登录成功，正在进入工作区' : '注册成功，正在进入工作区')
      location.hash = back
      location.reload()
    } catch (err) {
      const text = err.message || '操作失败，请稍后再试'
      setError(text)
      toast.error(text)
      setPending(false)
      // 登录时账号不存在 → 引导去注册
      if (mode === 'login' && err.status === 404) {
        setNotice('') // 清掉密码错误的提示
      }
    }
  }

  const titles = { login: '登录', register: '注册', reset: '找回密码' }
  const subs = {
    login: '登录后，目标、任务、番茄统计、闪卡与笔记将同步到你的账户。',
    register: '创建一个账户，把你的工作区数据安全地同步到每一台设备。',
    reset: '输入账户名与注册时绑定的邮箱，即可设置新密码。',
  }

  /* 同意条款复选框（登录 / 注册共用） */
  const agreeRow = (
    <label className="auth-agree">
      <input
        type="checkbox"
        checked={agree}
        onChange={(e) => setAgree(e.target.checked)}
      />
      <span>
        {mode === 'register' ? '注册' : '登录'}即代表已阅读并同意我们的
        <a className="auth-doc-link" href="#/terms-of-use">
          用户协议
        </a>
        与
        <a className="auth-doc-link" href="#/privacy-policy">
          隐私政策
        </a>
      </span>
    </label>
  )

  return (
    <div className="auth-page">
      <motion.div
        className="auth-card"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="auth-eyebrow">DEEPSEA WORKSPACE</p>
        <h1 className="auth-title">{titles[mode]}</h1>
        <p className="auth-sub">{subs[mode]}</p>

        {mode !== 'reset' ? (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab${mode === 'login' ? ' active' : ''}`}
              onClick={() => switchMode('login')}
            >
              登录
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab${mode === 'register' ? ' active' : ''}`}
              onClick={() => switchMode('register')}
            >
              注册
            </button>
          </div>
        ) : (
          <button type="button" className="auth-back" onClick={() => switchMode('login')}>
            ← 返回登录
          </button>
        )}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {mode === 'register' ? (
            <label className="auth-field">
              <span className="auth-label">账户名</span>
              <input
                className={`auth-input${usernameCheck.state === 'taken' ? ' auth-input-error' : usernameCheck.state === 'ok' ? ' auth-input-ok' : ''}`}
                type="text"
                value={username}
                onChange={(e) => { setUsername(e.target.value); usernameCheckedRef.current = '' }}
                placeholder="3–20 位字母、数字或下划线"
                autoComplete="username"
                autoFocus
              />
              {usernameCheck.msg && (
                <span className={`auth-field-hint auth-field-hint-${usernameCheck.state}`}>
                  {usernameCheck.msg}
                </span>
              )}
            </label>
          ) : (
            <label className="auth-field">
              <span className="auth-label">{mode === 'reset' ? '账户名' : '账户 / 邮箱'}</span>
              <input
                className="auth-input"
                type="text"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                placeholder={mode === 'reset' ? '输入账户名' : '账户名或邮箱'}
                autoComplete="username"
                autoFocus
              />
            </label>
          )}

          {mode === 'reset' && (
            <label className="auth-field">
              <span className="auth-label">绑定邮箱</span>
              <input
                className="auth-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="注册时填写的邮箱"
                autoComplete="email"
              />
            </label>
          )}

          <PasswordField
            label={mode === 'reset' ? '新密码' : '密码'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'login' ? '输入密码' : '6–64 位'}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />

          {mode !== 'login' && (
            <PasswordField
              label="确认密码"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              placeholder="再次输入密码"
              autoComplete="new-password"
            />
          )}

          {mode === 'register' && (
            <label className="auth-field">
              <span className="auth-label">邮箱（可选，用于找回密码）</span>
              <input
                className="auth-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </label>
          )}

          {mode === 'login' && (
            <div className="auth-aux">
              <button type="button" className="auth-doc-link" onClick={() => switchMode('reset')}>
                忘记密码？
              </button>
            </div>
          )}

          {mode !== 'reset' && agreeRow}

          {error && <p className="auth-error">{error}</p>}
          {notice && <p className="auth-notice">{notice}</p>}

          <button className="auth-submit" type="submit" disabled={pending}>
            {pending
              ? '处理中…'
              : mode === 'login'
                ? '登 录'
                : mode === 'register'
                  ? '注册并登录'
                  : '重置密码'}
          </button>
        </form>

        <p className="auth-note">未登录也可继续使用，但数据不会保存，登录后可持久化并多端同步。</p>
      </motion.div>
    </div>
  )
}
