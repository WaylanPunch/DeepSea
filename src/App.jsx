import { useEffect, useState } from 'react'
import Navbar from './components/Navbar.jsx'
import Footer from './components/Footer.jsx'
import Home from './pages/Home.jsx'
import Todos from './pages/Todos.jsx'
import Goals from './pages/Goals.jsx'
import Pomodoro from './pages/Pomodoro.jsx'
import Schedule from './pages/Schedule.jsx'
import Calendar from './pages/Calendar.jsx'
import Flashcards from './pages/Flashcards.jsx'
import Profile from './pages/Profile.jsx'
import Login from './pages/Login.jsx'
import { boot } from './lib/auth.js'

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

/* 轻量哈希路由：#/ 首页 · #/todos 清单 */
function useHashRoute() {
  const [route, setRoute] = useState(() => window.location.hash || '#/')
  useEffect(() => {
    const onHashChange = () => setRoute(window.location.hash || '#/')
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  return route
}

function App() {
  const route = useHashRoute()
  const [theme, setTheme] = useState(getInitialTheme)
  const [navHidden, setNavHidden] = useState(getInitialNavHidden)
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

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route])

  // 各页面浏览器标题（番茄时钟页挂载后会自行覆盖为带倒计时的动态标题）
  useEffect(() => {
    const titles = {
      '#/todos': '深海工作区 — 任务清单',
      '#/goals': '深海工作区 — 目标管理',
      '#/pomodoro': '深海工作区 — 番茄时钟',
      '#/schedule': '深海工作区 — 课程表',
      '#/calendar': '深海工作区 — 行程表',
      '#/flashcards': '深海工作区 — 闪卡',
      '#/profile': '深海工作区 — 个人中心',
      '#/login': '深海工作区 — 登录',
    }
    document.title = titles[route] ?? '深海工作区 — 首页'
  }, [route])

  // 进入登录页前记住来源路由，登录成功后返回
  useEffect(() => {
    if (route !== '#/login') {
      sessionStorage.setItem('deepsea.preHash', route)
    }
  }, [route])

  const isTodos = route === '#/todos'
  const isGoals = route === '#/goals'
  const isPomodoro = route === '#/pomodoro'
  const isSchedule = route === '#/schedule'
  const isCalendar = route === '#/calendar'
  const isFlashcards = route === '#/flashcards'
  const isProfile = route === '#/profile'
  const isLogin = route === '#/login'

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
      />
      {isTodos ? (
        <Todos />
      ) : isGoals ? (
        <Goals />
      ) : isPomodoro ? (
        <Pomodoro />
      ) : isSchedule ? (
        <Schedule />
      ) : isCalendar ? (
        <Calendar />
      ) : isFlashcards ? (
        <Flashcards />
      ) : isProfile ? (
        <Profile />
      ) : isLogin ? (
        <Login />
      ) : (
        <Home />
      )}
      <Footer />
    </>
  )
}

export default App
