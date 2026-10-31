import { useCallback, useEffect, useState } from 'react'
import Navbar from './components/Navbar.jsx'
import Footer from './components/Footer.jsx'
import Home from './pages/Home.jsx'
import Goals from './pages/Goals.jsx'
import Pomodoro from './pages/Pomodoro.jsx'
import Schedule from './pages/Schedule.jsx'
import Calendar from './pages/Calendar.jsx'
import Profile from './pages/Profile.jsx'
import Login from './pages/Login.jsx'
import Flashcards from './pages/Flashcards.jsx'
import Notes from './pages/Notes.jsx'
import Resume from './pages/Resume.jsx'
import Message from './pages/Message.jsx'
import TicketDetail from './pages/TicketDetail.jsx'
import DocPage from './pages/DocPage.jsx'
import UpdateLog from './pages/UpdateLog.jsx'
import FeedbackPage from './pages/FeedbackPage.jsx'
import ContactPage from './pages/ContactPage.jsx'
import Donation from './pages/Donation.jsx'
import DonateButton from './components/DonateButton.jsx'
import { boot } from './lib/auth.js'

/* 站点信息页路由：不进入菜单栏，由页脚 / 登录页链接进入 */
const DOC_ROUTES = {
  '#/help-center': 'help',
  '#/terms-of-use': 'terms',
  '#/privacy-policy': 'privacy',
}

const THEME_KEY = 'task-index.theme'
const NAV_KEY = 'task-index.nav'

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    /* 忽略读取失败 */
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function getInitialNavHidden() {
  try {
    return localStorage.getItem(NAV_KEY) === 'hidden'
  } catch {
    return false
  }
}

/* 轻量哈希路由：#/ 首页 · #/goals 目标与任务 */
function useHashRoute(onRouteChange) {
  const [route, setRoute] = useState(() => window.location.hash || '#/')
  useEffect(() => {
    const onHashChange = () => {
      const next = window.location.hash || '#/'
      setRoute(next)
      onRouteChange?.(next)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [onRouteChange])
  return route
}

function App() {
  const [theme, setTheme] = useState(getInitialTheme)
  const [navHidden, setNavHidden] = useState(getInitialNavHidden)
  // 平板 / 手机模式下的左侧抽屉菜单开关
  const [navMobileOpen, setNavMobileOpen] = useState(false)
  // 路由切换时自动收起移动端抽屉
  const handleRouteChange = useCallback(() => setNavMobileOpen(false), [])
  const route = useHashRoute(handleRouteChange)
  // 启动时校验已保存的 token 并拉取个人数据，完成后再渲染页面
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    boot()
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  /* 每日首次打开：检查今日到期闪卡数量，若有则生成一条系统消息 */
  useEffect(() => {
    if (!ready) return
    const today = new Date().toISOString().slice(0, 10)
    const flagKey = 'deepsea.cards.due-checked'
    if (sessionStorage.getItem(flagKey) === today) return
    sessionStorage.setItem(flagKey, today)

    let cancelled = false
    ;(async () => {
      try {
        const { loadJSON } = await import('./lib/data.js')
        const { createMessage } = await import('./lib/message.js')
        const store = await loadJSON('deepsea.cards.v1', null)
        if (!store || !Array.isArray(store.cards)) return
        const now = Date.now()
        const due = store.cards.filter((c) => (c.due ?? 0) <= now).length
        if (due > 0 && !cancelled) {
          await createMessage({
            title: `📚 今日有 ${due} 张闪卡等待复习`,
            content: '快去巩固记忆吧！坚持复习才能让记忆更牢固。',
            type: 'system',
          })
        }
      } catch {
        /* 闪卡消息非核心，失败静默 */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [ready])

  /* 启动时拉取消息未读数（导航栏红点），仅登录后才请求 */
  useEffect(() => {
    if (!ready) return
    ;(async () => {
      const { authStore } = await import('./lib/auth.js')
      if (!authStore.isLoggedIn()) return
      try {
        const { fetchMessages } = await import('./lib/message.js')
        await fetchMessages({ limit: 1 })
      } catch {
        /* 静默 */
      }
    })()
  }, [ready])

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark')
    } else {
      document.documentElement.removeAttribute('data-theme')
    }
    localStorage.setItem(THEME_KEY, theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.content = theme === 'dark' ? '#16130f' : '#f2efe6'
  }, [theme])

  useEffect(() => {
    localStorage.setItem(NAV_KEY, navHidden ? 'hidden' : 'shown')
    document.body.classList.toggle('nav-hidden', navHidden)
  }, [navHidden])

  // 抽屉打开时锁定页面滚动（html + body 双锁，避免视口滚动传播）
  useEffect(() => {
    const open = navMobileOpen
    document.documentElement.classList.toggle('nav-drawer-open', open)
    document.body.classList.toggle('nav-drawer-open', open)
  }, [navMobileOpen])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setNavMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route])

  // 各页面浏览器标题（番茄时钟页挂载后会自行覆盖为带倒计时的动态标题）
  useEffect(() => {
    const titles = {
      '#/goals': '深海工作区 — 目标管理',
      '#/pomodoro': '深海工作区 — 番茄时钟',
      '#/schedule': '深海工作区 — 课程表',
      '#/calendar': '深海工作区 — 行程表',
      '#/flashcards': '深海工作区 — 闪卡',
      '#/notes': '深海工作区 — 笔记速记',
      '#/resume': '深海工作区 — 履历库',
      '#/message': '深海工作区 — 消息中心',
      '#/ticket': '深海工作区 — 工单详情',
      '#/profile': '深海工作区 — 个人中心',
      '#/login': '深海工作区 — 登录',
      '#/help-center': '深海工作区 — 帮助中心',
      '#/terms-of-use': '深海工作区 — 使用条款',
      '#/privacy-policy': '深海工作区 — 隐私政策',
      '#/contact-us': '深海工作区 — 联系我们',
      '#/feedback': '深海工作区 — 意见反馈',
      '#/donation': '深海工作区 — 赞助我们',
      '#/update-log': '深海工作区 — 更新日志',
    }
    document.title = titles[route] ?? '深海工作区 — 首页'
  }, [route])

  // 进入登录页前记住来源路由，登录成功后返回
  useEffect(() => {
    if (route !== '#/login') {
      sessionStorage.setItem('deepsea.preHash', route)
    }
  }, [route])

  const isGoals = route === '#/goals'
  const isPomodoro = route === '#/pomodoro'
  const isSchedule = route === '#/schedule'
  const isCalendar = route === '#/calendar'
  const isFlashcards = route === '#/flashcards'
  const isNotes = route === '#/notes'
  const isResume = route === '#/resume'
  const isMessage = route.startsWith('#/message')
  const isTicket = route.startsWith('#/ticket')
  const isProfile = route === '#/profile'
  const isLogin = route === '#/login'
  const docKey = DOC_ROUTES[route]
  const isFeedback = route === '#/feedback'
  const isContact = route === '#/contact-us'
  const isUpdateLog = route === '#/update-log'
  const isDonation = route === '#/donation'

  // token 校验 + 数据拉取期间显示极简加载态，避免页面以旧数据闪烁
  if (!ready) {
    return <div className="boot-loading" aria-label="加载中" />
  }

  return (
    <>
      <Navbar
        route={route}
        hidden={navHidden}
        onToggleHidden={() => setNavHidden((v) => !v)}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        mobileOpen={navMobileOpen}
        onToggleMobile={() => setNavMobileOpen((v) => !v)}
      />
      {isGoals ? (
        <Goals />
      ) : isPomodoro ? (
        <Pomodoro />
      ) : isSchedule ? (
        <Schedule />
      ) : isCalendar ? (
        <Calendar />
      ) : isFlashcards ? (
        <Flashcards />
      ) : isNotes ? (
        <Notes />
      ) : isResume ? (
        <Resume />
      ) : isMessage ? (
        <Message />
      ) : isTicket ? (
        <TicketDetail />
      ) : isProfile ? (
        <Profile />
      ) : isLogin ? (
        <Login />
      ) : docKey ? (
        <DocPage docKey={docKey} />
      ) : isFeedback ? (
        <FeedbackPage />
      ) : isContact ? (
        <ContactPage />
      ) : isUpdateLog ? (
        <UpdateLog />
      ) : isDonation ? (
        <Donation />
      ) : (
        <Home />
      )}
      <Footer />
      <DonateButton />
    </>
  )
}

export default App
