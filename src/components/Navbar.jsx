import { useSyncExternalStore } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { authStore, logout } from '../lib/auth.js'
import { messageStore } from '../lib/message.js'
import Logo from './Logo';

const NAV_ITEMS = [
  { hash: '#/', label: '首页' },
  { hash: '#/goals', label: '目标管理' },
  { hash: '#/pomodoro', label: '番茄时钟' },
  { hash: '#/schedule', label: '课程表' },
  { hash: '#/calendar', label: '行程表' },
  { hash: '#/flashcards', label: '闪卡' },
  { hash: '#/notes', label: '笔记速记' },
]

/** 跳转到个人中心指定子模块（通过 sessionStorage 传递目标 section） */
function goProfileSection(section) {
  sessionStorage.setItem('deepsea.profile.section', section)
  location.hash = '#/profile'
}

const PROFILE_SUBMENU = [
  { key: 'dashboard', label: '个人中心', icon: 'home' },
  { key: 'message', label: '消息中心', icon: 'bell' },
]

/* 小图标：home 小房子 / bell 小铃铛 */
function SubmenuIcon({ name }) {
  if (name === 'home') {
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M2.5 8 8 3.5 13.5 8M4.5 7.2V13h7V7.2M7 13v-3.3h2V13"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="miter"
        />
      </svg>
    )
  }
  if (name === 'bell') {
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M4.5 6.2a3.5 3.5 0 0 1 7 0V9.5l.9 1.5H3.6L4.5 9.5V6.2zM6.5 13a1.5 1.5 0 0 0 3 0"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="miter"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  if (name === 'logout') {
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M6.5 13H3.5V3h3M10.5 11l3-3-3-3M13.5 8H6.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="miter"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  return null
}

/* 「更多功能」下拉：放置规划中的功能入口（soon = 敬请期待占位，暂不跳转） */
const MORE_MENU = [
  { label: '履历库', hash: '#/resume' },
]

function Navbar({
  route,
  hidden,
  onToggleHidden,
  theme,
  onToggleTheme,
  mobileOpen,
  onToggleMobile,
}) {
  // 订阅登录态：登录后显示用户名 + 退出，未登录显示登录按钮
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)
  // 订阅消息未读数：消息中心菜单项显示红点
  const unread = useSyncExternalStore(messageStore.subscribe, messageStore.getUnread)

  const handleLogout = async () => {
    await logout()
    location.hash = '#/'
    location.reload()
  }

  const visibleItems = NAV_ITEMS.filter((item) => !item.auth || user)

  return (
    <>
      <div className={`nav-wrap${hidden ? ' hidden' : ''}`}>
        <header className="navbar">
          <a className="nav-brand" href="#/">
            <Logo size={24} />
            <span>深海工作区</span>
          </a>

          <nav className="nav-links" aria-label="主导航">
            {visibleItems.map((item) => (
              <a
                key={item.hash}
                href={item.hash}
                className={`nav-link${route === item.hash ? ' active' : ''}`}
                aria-current={route === item.hash ? 'page' : undefined}
              >
                {item.label}
              </a>
            ))}

            {/* 更多功能：hover 下拉，收纳规划中的功能入口 */}
            <div className="nav-more-wrap">
              <button type="button" className="nav-more-trigger" aria-haspopup="menu">
                更多功能
                <svg className="nav-more-caret" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              </button>
              <div className="nav-more-dropdown" role="menu">
                {MORE_MENU.map((item) =>
                  item.soon ? (
                    <button
                      key={item.label}
                      type="button"
                      className="nav-more-item"
                      role="menuitem"
                      disabled
                    >
                      {item.label}
                      <span className="nav-more-tag">敬请期待</span>
                    </button>
                  ) : (
                    <a
                      key={item.label}
                      className="nav-more-item"
                      role="menuitem"
                      href={item.hash}
                    >
                      {item.label}
                    </a>
                  ),
                )}
              </div>
            </div>
          </nav>

          <div className="nav-right">
            {user ? (
              <div className="nav-user-wrap">
                <a
                  className={`nav-user${route === '#/profile' ? ' active' : ''}`}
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
                <div className="nav-user-dropdown" role="menu">
                  {PROFILE_SUBMENU.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="nav-user-dropdown-item"
                      role="menuitem"
                      onClick={() => {
                        if (item.key === 'message') {
                          location.hash = '#/message'
                        } else {
                          goProfileSection(item.key)
                        }
                      }}
                    >
                      {item.label}
                      <span className="nav-user-dropdown-icon">
                        <SubmenuIcon name={item.icon} />
                        {item.key === 'message' && unread > 0 && (
                          <span className="nav-user-dropdown-dot" aria-label={`${unread} 条未读`}>
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="nav-user-dropdown-item nav-user-dropdown-logout"
                    role="menuitem"
                    onClick={handleLogout}
                  >
                    退出登录
                    <span className="nav-user-dropdown-icon">
                      <SubmenuIcon name="logout" />
                    </span>
                  </button>
                </div>
              </div>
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
              data-theme={theme}
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              title={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            >
              <span className="theme-icon theme-icon-sun" aria-hidden="true">
                <svg viewBox="0 0 16 16">
                  <circle cx="8" cy="8" r="3.2" fill="currentColor" />
                  <g stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
                    <line x1="8" y1="1" x2="8" y2="2.6" />
                    <line x1="8" y1="13.4" x2="8" y2="15" />
                    <line x1="1" y1="8" x2="2.6" y2="8" />
                    <line x1="13.4" y1="8" x2="15" y2="8" />
                    <line x1="3.05" y1="3.05" x2="4.18" y2="4.18" />
                    <line x1="11.82" y1="11.82" x2="12.95" y2="12.95" />
                    <line x1="3.05" y1="12.95" x2="4.18" y2="11.82" />
                    <line x1="11.82" y1="4.18" x2="12.95" y2="3.05" />
                  </g>
                </svg>
              </span>
              <span className="theme-icon theme-icon-moon" aria-hidden="true">
                <svg viewBox="0 0 16 16">
                  <path d="M7 1.5a6.5 6.5 0 1 0 7 10.5A5 5 0 1 1 7 1.5z" fill="currentColor" />
                </svg>
              </span>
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
            {/* 平板 / 手机模式：汉堡按钮打开左侧抽屉菜单 */}
            <button
              className="nav-mobile-btn"
              onClick={onToggleMobile}
              aria-label="打开菜单"
              aria-expanded={mobileOpen}
              title="打开菜单"
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2 4h12M2 8h12M2 12h12"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </header>
      </div>

      {/* 平板 / 手机模式下的左侧抽屉菜单（可隐藏 / 展示） */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="nav-mobile-overlay"
            className="nav-overlay"
            onClick={onToggleMobile}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            aria-hidden="true"
          >
            <motion.aside
              className="nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="站点导航"
              onClick={(e) => e.stopPropagation()}
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            >
              <div className="nav-drawer-head">
                <span className="nav-drawer-brand">深海工作区</span>
                <button
                  className="nav-drawer-close"
                  onClick={onToggleMobile}
                  aria-label="关闭菜单"
                  title="关闭菜单"
                >
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M4 4l8 8M12 4l-8 8"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>

              <nav className="nav-drawer-links" aria-label="主导航">
                {visibleItems.map((item) => (
                  <a
                    key={item.hash}
                    href={item.hash}
                    className={`nav-drawer-link${
                      route === item.hash ? ' active' : ''
                    }`}
                    aria-current={route === item.hash ? 'page' : undefined}
                    onClick={onToggleMobile}
                  >
                    {item.label}
                  </a>
                ))}

                {/* 更多功能分组：与桌面 hover 下拉对应 */}
                <div className="nav-drawer-group">
                  <span className="nav-drawer-group-title">更多功能</span>
                  {MORE_MENU.map((item) =>
                    item.soon ? (
                      <span key={item.label} className="nav-drawer-link is-disabled">
                        {item.label}
                        <span className="nav-more-tag">敬请期待</span>
                      </span>
                    ) : (
                      <a
                        key={item.label}
                        href={item.hash}
                        className={`nav-drawer-link${
                          route === item.hash ? ' active' : ''
                        }`}
                        aria-current={route === item.hash ? 'page' : undefined}
                        onClick={onToggleMobile}
                      >
                        {item.label}
                      </a>
                    ),
                  )}
                </div>
              </nav>

              <div className="nav-drawer-foot">
                {user ? (
                  <>
                    <div className="nav-drawer-user">
                      <span className="nav-drawer-user-name">
                        {user.displayName || user.username}
                      </span>
                      {user.avatar ? (
                        <img
                          className="nav-drawer-user-avatar"
                          src={user.avatar}
                          alt=""
                          aria-hidden="true"
                        />
                      ) : null}                      
                    </div>
                    <div className="nav-drawer-submenu">
                      {PROFILE_SUBMENU.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className="nav-drawer-submenu-item"
                          onClick={() => {
                            if (item.key === 'message') {
                              location.hash = '#/message'
                            } else {
                              goProfileSection(item.key)
                            }
                            onToggleMobile()
                          }}
                        >
                          {item.label}
                          <span className="nav-user-dropdown-icon">
                            <SubmenuIcon name={item.icon} />
                            {item.key === 'message' && unread > 0 && (
                              <span className="nav-user-dropdown-dot" aria-label={`${unread} 条未读`}>
                                {unread > 99 ? '99+' : unread}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        className="nav-drawer-submenu-item nav-drawer-submenu-logout"
                        onClick={() => {
                          onToggleMobile()
                          handleLogout()
                        }}
                      >
                        退出登录
                        <span className="nav-user-dropdown-icon">
                          <SubmenuIcon name="logout" />
                        </span>
                      </button>
                    </div>
                  </>
                ) : (
                  <a
                    className="nav-drawer-action"
                    href="#/login"
                    onClick={onToggleMobile}
                  >
                    登录
                  </a>
                )}
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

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
