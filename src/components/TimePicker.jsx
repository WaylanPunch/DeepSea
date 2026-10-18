import { useEffect, useRef, useState } from 'react'

/* 分钟粒度 5 分钟；面板配色完全由站点 CSS 变量控制 */
const MINUTE_STEP = 5
const HOURS = Array.from({ length: 24 }, (_, i) => i)
const MINUTES = Array.from(
  { length: 60 / MINUTE_STEP },
  (_, i) => i * MINUTE_STEP
)

/* 面板近似尺寸（px），用于定位时避免超出视口 */
const PANEL_W = 120
const PANEL_H = 240
const EDGE = 8

function pad(n) {
  return String(n).padStart(2, '0')
}

/**
 * 自定义时间选择器 — 替代原生 <input type="time">。
 *
 * 背景：Chromium 的时间弹层高亮色是浏览器硬编码的蓝色，无法通过
 * CSS 染色，与站点橙色主题冲突，因此用站点风格的面板替代。
 *
 * 定位：面板使用 position: fixed（按字段位置计算坐标），
 * 既不会撑大弹窗的滚动容器，也不会被弹窗边缘裁剪；
 * 下方空间不足时自动改为向上弹出。
 *
 * 交互：选「时」面板保持打开便于连续选择，选「分」后收起；
 * 点击面板外部、按 Esc 或滚动页面时收起。
 */
export default function TimePicker({ value, onChange, disabled = false }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const rootRef = useRef(null)
  const fieldRef = useRef(null)
  const activeHourRef = useRef(null)
  const activeMinuteRef = useRef(null)

  const [h, m] = String(value || '').split(':').map(Number)
  const hour = Number.isFinite(h) ? h : 8
  const minute = Number.isFinite(m) ? m : 0

  const openPanel = () => {
    const rect = fieldRef.current.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom
    const top =
      below >= PANEL_H ? rect.bottom + 4 : Math.max(EDGE, rect.top - PANEL_H - 4)
    const left = Math.max(
      EDGE,
      Math.min(rect.left, window.innerWidth - PANEL_W - EDGE)
    )
    setPos({ top, left })
    setOpen(true)
  }

  const toggle = () => {
    if (open) setOpen(false)
    else openPanel()
  }

  /* 面板打开期间滚动或改变窗口尺寸会使定位失效，直接收起。
     忽略来自面板内部列表的滚动（打开时定位选中项会触发） */
  useEffect(() => {
    if (!open) return
    const onScroll = (e) => {
      if (e.target instanceof Element && e.target.closest('.tp-list')) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  /* 打开面板时把选中项滚动到可视区 */
  useEffect(() => {
    if (!open) return
    activeHourRef.current?.scrollIntoView({ block: 'nearest' })
    activeMinuteRef.current?.scrollIntoView({ block: 'nearest' })
  }, [open])

  /* 点击组件外部或按 Esc 收起 */
  useEffect(() => {
    if (!open) return
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pickHour = (n) => onChange(`${pad(n)}:${pad(minute)}`)
  const pickMinute = (n) => {
    onChange(`${pad(hour)}:${pad(n)}`)
    setOpen(false)
  }

  return (
    <div className="tp" ref={rootRef}>
      <button
        type="button"
        ref={fieldRef}
        className={`tp-field${open ? ' is-open' : ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
      >
        <span className="tp-value">
          {pad(hour)}:{pad(minute)}
        </span>
        <svg
          className="tp-icon"
          viewBox="0 0 16 16"
          width="14"
          height="14"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r="6.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M8 4.5V8l2.5 1.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open ? (
        <div className="tp-panel" style={{ top: pos.top, left: pos.left }}>
          <div className="tp-col">
            <span className="tp-col-label">时</span>
            <div className="tp-list">
              {HOURS.map((n) => (
                <button
                  key={n}
                  type="button"
                  ref={n === hour ? activeHourRef : undefined}
                  className={`tp-item${n === hour ? ' is-active' : ''}`}
                  onClick={() => pickHour(n)}
                >
                  {pad(n)}
                </button>
              ))}
            </div>
          </div>
          <div className="tp-col">
            <span className="tp-col-label">分</span>
            <div className="tp-list">
              {MINUTES.map((n) => (
                <button
                  key={n}
                  type="button"
                  ref={n === minute ? activeMinuteRef : undefined}
                  className={`tp-item${n === minute ? ' is-active' : ''}`}
                  onClick={() => pickMinute(n)}
                >
                  {pad(n)}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
