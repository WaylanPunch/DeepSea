import { useCallback, useEffect, useRef, useState } from 'react'
import { loadJSON, saveJSON } from '../lib/data.js'
import { logActivity } from '../lib/activity.js'
import { createMessage } from '../lib/message.js'
import MusicPlayer from '../components/MusicPlayer.jsx'

const DURATIONS = {
  focus: 25 * 60,
  deep: 50 * 60,
  short: 5 * 60,
  long: 15 * 60,
}
const MODES = [
  { key: 'focus', label: '专注', en: 'FOCUS' },
  { key: 'deep', label: '深度', en: 'DEEP FOCUS' },
  { key: 'short', label: '短休息', en: 'SHORT BREAK' },
  { key: 'long', label: '长休息', en: 'LONG BREAK' },
]
const FOCUS_MODES = ['focus', 'deep']
const LONG_EVERY = 4
const STAT_KEY = 'task-index.pomodoro.v1'

function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

function emptyStats() {
  return { date: todayKey(), focusDone: 0, breaks: 0 }
}

function parseStats(raw) {
  const empty = emptyStats()
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!parsed) return empty
    // 跨天自动归零
    return parsed.date === empty.date
      ? { ...empty, ...parsed }
      : empty
  } catch {
    return empty
  }
}

function format(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/* 完成提示音：两声短促蜂鸣（WebAudio，无需音频文件） */
function playBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const now = ctx.currentTime
    ;[0, 0.35].forEach((offset) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.value = 880
      gain.gain.setValueAtTime(0.0001, now + offset)
      gain.gain.exponentialRampToValueAtTime(0.12, now + offset + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.22)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now + offset)
      osc.stop(now + offset + 0.25)
    })
    setTimeout(() => ctx.close(), 1200)
  } catch {
    /* 音频不可用时静默 */
  }
}

/* 翻页时钟卡片：整组数字变化时，按经典 Split-Flap 方式上下翻转 */
function FlipCard({ value }) {
  const prevRef = useRef(value)
  const [prev, setPrev] = useState(value)
  const [flipping, setFlipping] = useState(false)

  useEffect(() => {
    if (prevRef.current === value) return undefined
    setPrev(prevRef.current)
    prevRef.current = value
    setFlipping(true)
    const timer = setTimeout(() => setFlipping(false), 560)
    return () => clearTimeout(timer)
  }, [value])

  return (
    <div className={`fd${flipping ? ' flipping' : ''}`}>
      {/* 静态上半：先展示新值，被翻下来的旧上半遮住 */}
      <div className="fd-half fd-top" aria-hidden="true">
        <span>{value}</span>
      </div>
      {/* 静态下半：翻片落下前仍是旧值 */}
      <div className="fd-half fd-bottom" aria-hidden="true">
        <span>{flipping ? prev : value}</span>
      </div>
      {flipping && (
        <>
          <div className="fd-half fd-top fd-flip-top" aria-hidden="true">
            <span>{prev}</span>
          </div>
          <div className="fd-half fd-bottom fd-flip-bottom" aria-hidden="true">
            <span>{value}</span>
          </div>
        </>
      )}
    </div>
  )
}

function FlipClock({ remaining }) {
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0')
  const ss = String(remaining % 60).padStart(2, '0')
  return (
    <div
      className="flip-clock"
      role="timer"
      aria-label={`剩余 ${mm} 分 ${ss} 秒`}
    >
      <div className="fd-group">
        <FlipCard value={mm} />
        <span className="fd-label" aria-hidden="true">
          MIN
        </span>
      </div>
      <div className="fd-group">
        <FlipCard value={ss} />
        <span className="fd-label" aria-hidden="true">
          SEC
        </span>
      </div>
    </div>
  )
}

function Pomodoro() {
  const [mode, setMode] = useState('focus')
  const [remaining, setRemaining] = useState(DURATIONS.focus)
  const [running, setRunning] = useState(false)
  const [muted, setMuted] = useState(false)
  const [stats, setStats] = useState(emptyStats)

  // 挂载时从服务端拉取今日统计（未登录则为空）
  useEffect(() => {
    let cancelled = false
    loadJSON(STAT_KEY, null)
      .then((raw) => {
        if (!cancelled) setStats(parseStats(raw))
      })
      .catch(() => {})
    // 请求桌面通知权限（仅在未决定时询问）
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [])

  const endAtRef = useRef(0)
  const finishedRef = useRef(false)
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const statsRef = useRef(stats)
  statsRef.current = stats

  // 倒计时结束处理（用 ref 避免 interval 闭包过期）
  const finish = useCallback((finishedMode) => {
    setRunning(false)
    if (!mutedRef.current) playBeep()
    if (FOCUS_MODES.includes(finishedMode)) {
      const focusDone = statsRef.current.focusDone + 1
      const next = { ...statsRef.current, focusDone }
      statsRef.current = next
      setStats(next)
      saveJSON(STAT_KEY, next)
      logActivity('pomodoro', finishedMode === 'deep' ? '深度专注' : '专注')

      // 桌面通知 + 系统消息
      const minutes = DURATIONS[finishedMode] / 60
      const label = finishedMode === 'deep' ? '深度专注' : '专注'
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(`🍅 ${label}结束`, {
            body: `你完成了一个 ${minutes} 分钟的${label}，休息一下吧！`,
          })
        }
      } catch {
        /* 通知失败静默 */
      }
      createMessage({
        title: `🍅 ${label}结束`,
        content: `你完成了一个 ${minutes} 分钟的${label}，今天已完成 ${focusDone} 次专注。`,
        type: 'system',
      })

      // 每 4 个专注（含深度）后进入长休息
      const restMode = focusDone % LONG_EVERY === 0 ? 'long' : 'short'
      setMode(restMode)
      setRemaining(DURATIONS[restMode])
    } else {
      setMode('focus')
      setRemaining(DURATIONS.focus)
    }
  }, [])

  // 基于时间戳计时，切到后台标签页也不漂移
  useEffect(() => {
    if (!running) return undefined
    const timer = setInterval(() => {
      const left = Math.max(
        0,
        Math.round((endAtRef.current - Date.now()) / 1000),
      )
      setRemaining(left)
      if (left === 0 && !finishedRef.current) {
        finishedRef.current = true
        finish(mode)
      }
    }, 250)
    return () => clearInterval(timer)
  }, [running, mode, finish])

  // 卸载时恢复页面标题
  useEffect(() => {
    const baseTitle = '深海工作区 — 番茄时钟'
    document.title = running
      ? `${format(remaining)} · ${MODES.find((m) => m.key === mode).label} — 深海工作区 — 番茄时钟`
      : baseTitle
    return () => {
      document.title = baseTitle
    }
  }, [remaining, running, mode])

  const start = () => {
    finishedRef.current = false
    endAtRef.current = Date.now() + remaining * 1000
    setRunning(true)
  }

  const pause = () => setRunning(false)

  const reset = useCallback(() => {
    finishedRef.current = false
    setRunning(false)
    setRemaining(DURATIONS[mode])
  }, [mode])

  const switchMode = (key) => {
    finishedRef.current = false
    setRunning(false)
    setMode(key)
    setRemaining(DURATIONS[key])
  }

  const interrupt = () => {
    const next = { ...statsRef.current, breaks: statsRef.current.breaks + 1 }
    statsRef.current = next
    saveJSON(STAT_KEY, next)
    setStats(next)
    reset()
  }

  // 保存最新的开始 / 暂停函数，供空格键调用，避免键盘监听频繁重绑
  const actionsRef = useRef({ start: () => {}, pause: () => {} })
  useEffect(() => {
    actionsRef.current = { start, pause }
  })

  // 空格键开始 / 暂停（聚焦在按钮或输入框上时交给原生行为）
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'Space' || e.repeat) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return
      e.preventDefault()
      if (running) actionsRef.current.pause()
      else actionsRef.current.start()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running])

  const progress = 1 - remaining / DURATIONS[mode]
  const current = MODES.find((m) => m.key === mode)
  const isRest = !FOCUS_MODES.includes(mode)
  const nextIsLong = (stats.focusDone + 1) % LONG_EVERY === 0

  return (
    <main className="pomo" data-mode={mode}>
      <p className="pomo-caption">番茄时钟 / POMODORO — 25 / 50 / 5 / 15</p>
      <header className="gm-head">
        <h1 className="gm-title">
          番茄时钟<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
            经典番茄工作法：25 分钟专注 + 5 分钟休息，每 4 轮后享受 15 分钟长休息。
        </p>
        <p className="gm-sub">
            保持节奏，高效不疲劳。
        </p>
      </header>
      <div className="pomo-stage">
        <div className="pomo-main">
          <div className="pomo-tabs" role="tablist" aria-label="计时模式">
            {MODES.map((m) => (
              <button
                key={m.key}
                role="tab"
                aria-selected={mode === m.key}
                className={`pomo-tab${mode === m.key ? ' active' : ''}`}
                onClick={() => switchMode(m.key)}
              >
                {m.label}
                <span className="pomo-tab-min">{DURATIONS[m.key] / 60}m</span>
              </button>
            ))}
          </div>

          <div className="pomo-clock">
            <span className="pomo-mode-en">{current.en}</span>
            <div className="clock-stack">
              <FlipClock remaining={remaining} />
              <div className="pomo-progress" aria-hidden="true">
                <span style={{ width: `${progress * 100}%` }} />
              </div>
            </div>
            <span className="pomo-hint">
              {running
                ? isRest ? '休息中，放松一下' : '保持专注'
                : remaining === DURATIONS[mode]
                  ? '准备开始'
                  : '已暂停'}
            </span>
          </div>

          <div className="pomo-controls">
            {running && FOCUS_MODES.includes(mode) && (
              <button className="pomo-btn-ghost" onClick={interrupt}>
                中断
              </button>
            )}
            <button
              className={`pomo-btn-main${running ? ' pause' : ''}`}
              onClick={running ? pause : start}
              title={running ? '空格键暂停' : '空格键开始'}
              aria-keyshortcuts="Space"
            >
              {running ? '暂停' : remaining < DURATIONS[mode] ? '继续' : '开始'}
            </button>
            <button className="pomo-btn-ghost" onClick={reset}>
              重置
            </button>
          </div>

          <div className="pomo-utils">
            <button
              type="button"
              role="switch"
              aria-checked={!muted}
              className={`pomo-sound${muted ? ' off' : ''}`}
              onClick={() => setMuted((v) => !v)}
              title={muted ? '提示音已关闭' : '计时结束时播放提示音'}
            >
              <span>提示音</span>
              <span className="pomo-switch" aria-hidden="true">
                <span className="pomo-switch-thumb" />
              </span>
            </button>
            {FOCUS_MODES.includes(mode) && !running && (
              <span className="pomo-next">
                下一轮：{nextIsLong ? '长休息' : '短休息'}
              </span>
            )}
          </div>

          <dl className="pomo-stats">
            <div className="pomo-stat">
              <dt>今日番茄</dt>
              <dd>{stats.focusDone}</dd>
            </div>
            <div className="pomo-stat">
              <dt>中断次数</dt>
              <dd>{stats.breaks}</dd>
            </div>
            <div className="pomo-stat">
              <dt>当前阶段</dt>
              <dd
                className="pomo-stage-dd"
                title={`当前阶段 ${(stats.focusDone % LONG_EVERY) + 1} / ${LONG_EVERY}`}
              >
                {Array.from({ length: LONG_EVERY }).map((_, i) => (
                  <span
                    key={i}
                    className={`pomo-stage-block${
                      i < stats.focusDone % LONG_EVERY ? ' on' : ''
                    }`}
                  />
                ))}
              </dd>
            </div>
          </dl>
        </div>

        <div className="pomo-aside">
          <MusicPlayer />
        </div>
      </div>
    </main>
  )
}

export default Pomodoro
