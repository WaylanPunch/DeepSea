import { useState } from 'react'
import { motion } from 'motion/react'
import { login, register } from '../lib/auth.js'

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * 登录 / 注册页。
 * 成功后：本地游客数据自动迁移 → 刷新页面回到来源路由（默认首页）。
 */
export default function Login() {
  const [mode, setMode] = useState('login') // 'login' | 'register'
  const [account, setAccount] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const switchMode = (next) => {
    setMode(next)
    setError('')
  }

  /** 提交前的本地校验；返回错误文案或空串 */
  function validate() {
    if (mode === 'login') {
      if (!account.trim() || !password) return '请输入账户和密码'
      return ''
    }
    if (!USERNAME_RE.test(username.trim())) return '账户名为 3–20 位字母、数字或下划线'
    if (password.length < 6 || password.length > 64) return '密码长度需为 6–64 位'
    if (password !== password2) return '两次输入的密码不一致'
    if (email.trim() && !EMAIL_RE.test(email.trim())) return '邮箱格式不正确'
    return ''
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const msg = validate()
    if (msg) return setError(msg)

    setPending(true)
    setError('')
    try {
      if (mode === 'login') {
        await login({ account: account.trim(), password })
      } else {
        await register({ username: username.trim(), password, email: email.trim() })
      }
      // 登录后 hydrate 已在 login/register 之后由 App 启动逻辑处理；
      // 这里直接跳转回来源页并整页刷新，让各页面以最新数据初始化
      const back = sessionStorage.getItem('deepsea.preHash') || '#/'
      sessionStorage.removeItem('deepsea.preHash')
      location.hash = back
      location.reload()
    } catch (err) {
      setError(err.message || '操作失败，请稍后再试')
      setPending(false)
    }
  }

  return (
    <div className="auth-page">
      <motion.div
        className="auth-card"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="auth-eyebrow">DEEPSEA WORKSPACE</p>
        <h1 className="auth-title">{mode === 'login' ? '登录' : '注册'}</h1>
        <p className="auth-sub">
          {mode === 'login'
            ? '登录后，任务清单、目标与番茄统计将同步到你的账户。'
            : '创建一个账户，把你的个人数据保存在本地数据库中。'}
        </p>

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

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {mode === 'login' ? (
            <label className="auth-field">
              <span className="auth-label">账户 / 邮箱</span>
              <input
                className="auth-input"
                type="text"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                placeholder="账户名或邮箱"
                autoComplete="username"
                autoFocus
              />
            </label>
          ) : (
            <label className="auth-field">
              <span className="auth-label">账户名</span>
              <input
                className="auth-input"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="3–20 位字母、数字或下划线"
                autoComplete="username"
                autoFocus
              />
            </label>
          )}

          <label className="auth-field">
            <span className="auth-label">密码</span>
            <input
              className="auth-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? '6–64 位' : '输入密码'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>

          {mode === 'register' && (
            <>
              <label className="auth-field">
                <span className="auth-label">确认密码</span>
                <input
                  className="auth-input"
                  type="password"
                  value={password2}
                  onChange={(e) => setPassword2(e.target.value)}
                  placeholder="再次输入密码"
                  autoComplete="new-password"
                />
              </label>
              <label className="auth-field">
                <span className="auth-label">邮箱（可选）</span>
                <input
                  className="auth-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </label>
            </>
          )}

          {error && <p className="auth-error">{error}</p>}

          <button className="auth-submit" type="submit" disabled={pending}>
            {pending ? '处理中…' : mode === 'login' ? '登 录' : '注册并登录'}
          </button>
        </form>

        <p className="auth-note">未登录也可继续使用，数据仅保存在本机浏览器中。</p>
      </motion.div>
    </div>
  )
}
