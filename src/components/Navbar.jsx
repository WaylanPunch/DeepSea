import { useSyncExternalStore } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { authStore, logout } from '../lib/auth.js'

const NAV_ITEMS = [
  { hash: '#/', label: '首页' },
  { hash: '#/todos', label: '任务清单' },
  { hash: '#/goals', label: '目标管理' },
  { hash: '#/pomodoro', label: '番茄时钟' },
  { hash: '#/schedule', label: '课程表' },
  { hash: '#/calendar', label: '行程表' },
  { hash: '#/flashcards', label: '闪卡' },
  { hash: '#/profile', label: '个人中心', auth: true },
]

function Navbar({ route, hidden, onToggleHidden, theme, onToggleTheme }) {
  // 订阅登录态：登录后显示用户名 + 退出，未登录显示登录按钮
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)

  const handleLogout = async () => {
    await logout()
    location.hash = '#/'
    location.reload()
  }

  return (
    <>
      <div className={`nav-wrap${hidden ? ' hidden' : ''}`}>
        <header className="navbar">
          <a className="nav-brand" href="#/">
            <span className="brand-mark" />
            <span>深海工作区</span>
          </a>

          <nav className="nav-links" aria-label="主导航">
            {NAV_ITEMS.filter((item) => !item.auth || user).map((item) => (
              <a
                key={item.hash}
                href={item.hash}
                className={`nav-link${route === item.hash ? ' active' : ''}`}
                aria-current={route === item.hash ? 'page' : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="nav-right">
            {user ? (
              <>
                <a
                  className={`nav-user${route === '#/profile' ? ' active' : ''}`}
                  href="#/profile"
                  title={user.email || user.username}
                >
                  {user.avatar ? (
                    <img
                      className="nav-user-avatar"
                      src={user.avatar}
                      alt=""
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="nav-user-name">
                    {user.displayName || user.username}
                  </span>
                </a>
                <button
                  className="nav-auth"
                  onClick={handleLogout}
                  aria-label="退出登录"
                >
                  退出
                </button>
              </>
            ) : (
              <a
                className={`nav-auth${route === '#/login' ? ' active' : ''}`}
                href="#/login"
                aria-label="登录"
              >
                登录
              </a>
            )}
            <button
              className="theme-toggle"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              title={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <circle
                  cx="8"
                  cy="8"
                  r="6.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <path d="M8 1.8a6.2 6.2 0 0 1 0 12.4z" fill="currentColor" />
              </svg>
            </button>
            <button
              className="nav-collapse"
              onClick={onToggleHidden}
              aria-label="隐藏菜单栏"
              title="隐藏菜单栏"
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M3 10l5-5 5 5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
              </svg>
            </button>
          </div>
        </header>
      </div>

      <AnimatePresence>
        {hidden && (
          <motion.button
            key="nav-float"
            className="nav-float"
            onClick={onToggleHidden}
            aria-label="展开菜单栏"
            title="展开菜单栏"
            initial={{ opacity: 0, y: -16 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: {
                delay: 0.15,
                type: 'spring',
                stiffness: 400,
                damping: 28,
              },
            }}
            exit={{ opacity: 0, y: -16, transition: { duration: 0.15 } }}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3 6l5 5 5-5"
                stroke="currentColor"
                strokeWidth="1.8"
              />
            </svg>
          </motion.button>
        )}
      </AnimatePresence>
    </>
  )
}

export default Navbar
