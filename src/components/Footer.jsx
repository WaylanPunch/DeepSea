const NAV_ITEMS = [
  { hash: '#/', label: '首页' },
  { hash: '#/todos', label: '任务清单' },
  { hash: '#/goals', label: '目标管理' },
  { hash: '#/pomodoro', label: '番茄时钟' },
  { hash: '#/schedule', label: '课程表' },
  { hash: '#/calendar', label: '行程表' },
  { hash: '#/profile', label: '个人中心' },
]

function Footer({ route }) {
  const year = new Date().getFullYear()

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <span className="footer-brand">
          <span className="brand-mark" aria-hidden="true" />
          深海工作区 DEEPSEA WORKSPACE
        </span>

        <nav className="footer-nav" aria-label="页脚导航">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.hash}
              href={item.hash}
              className={route === item.hash ? 'active' : undefined}
              aria-current={route === item.hash ? 'page' : undefined}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <span className="footer-meta">
          © {year} · REACT + VITE
        </span>
      </div>
    </footer>
  )
}

export default Footer
