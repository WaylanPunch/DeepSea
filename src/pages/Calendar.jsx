import { useEffect, useMemo, useState } from 'react'
import { loadJSON, saveJSON } from '../lib/data.js'
import TimePicker from '../components/TimePicker.jsx'

const CALENDAR_KEY = 'deepsea.calendar.v1'

const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日']
const DAY_FULL = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

/* 事件颜色仅复用现有 CSS 变量 */
const COLORS = [
  { id: 'accent', label: '橙红' },
  { id: 'calm', label: '墨绿' },
  { id: 'deep', label: '靛蓝' },
  { id: 'ink', label: '石墨' },
  { id: 'neutral', label: '浅灰' },
]

const DEFAULT_SETTINGS = {
  weekStart: 1, // 1 = 周一
}

function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function normalize(parsed) {
  return {
    settings: { ...DEFAULT_SETTINGS, ...(parsed?.settings ?? {}) },
    events: Array.isArray(parsed?.events) ? parsed.events : [],
  }
}

function defaultData() {
  return { settings: { ...DEFAULT_SETTINGS }, events: [] }
}

function fmtDate(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/* 简化农历：仅映射常见节日，其余返回天干地支序号 */
const LUNAR_FESTIVALS = {
  '10-01': '国庆节',
  '10-02': '国庆节',
  '10-03': '国庆节',
  '10-04': '国庆节',
  '10-05': '国庆节',
  '10-06': '中秋节',
  '10-07': '国庆节',
  '10-08': '寒露',
  '10-23': '霜降',
  '01-01': '元旦',
  '05-01': '劳动节',
  '06-01': '儿童节',
}
const LUNAR_NUMS = ['初一','初二','初三','初四','初五','初六','初七','初八','初九','初十',
  '十一','十二','十三','十四','十五','十六','十七','十八','十九','二十',
  '廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十']

function lunarText(dateStr) {
  const mmdd = dateStr.slice(5)
  if (LUNAR_FESTIVALS[mmdd]) return LUNAR_FESTIVALS[mmdd]
  const day = Number(dateStr.slice(8))
  return LUNAR_NUMS[(day - 1) % 30] + '日'
}

/* ---------- 通用组件 ---------- */

function Field({ label, children }) {
  return (
    <label className="cl-field">
      <span className="cl-field-label">{label}</span>
      {children}
    </label>
  )
}

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="cl-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="cl-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cl-modal-head">
          <span className="cl-modal-title">{title}</span>
          <button className="cl-modal-close" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="cl-modal-body">{children}</div>
      </div>
    </div>
  )
}

/* ---------- 事件编辑弹窗 ---------- */

const EMPTY_EVENT = { title: '', date: '', startTime: '', endTime: '', color: 'accent', note: '' }

function EventModal({ event, onSave, onDelete, onClose }) {
  const [form, setForm] = useState(event ?? { ...EMPTY_EVENT })
  const isEdit = Boolean(event?.id)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  return (
    <Modal title={isEdit ? '编辑事件' : '新事件'} onClose={onClose}>
      <Field label="事件标题 *">
        <input className="cl-input" value={form.title} maxLength={50}
          onChange={(e) => set('title', e.target.value)} placeholder="如：团队会议" />
      </Field>
      <div className="cl-field-row">
        <Field label="日期">
          <input className="cl-input" type="date" value={form.date}
            onChange={(e) => set('date', e.target.value)} />
        </Field>
        <Field label="颜色">
          <div className="cl-color-row">
            {COLORS.map((c) => (
              <button key={c.id} type="button"
                className={`cl-swatch cl-color-${c.id}${form.color === c.id ? ' active' : ''}`}
                title={c.label} aria-label={`颜色：${c.label}`}
                onClick={() => set('color', c.id)} />
            ))}
          </div>
        </Field>
      </div>
      <div className="cl-field-row">
        <Field label="开始时间">
          <TimePicker value={form.startTime}
            onChange={(v) => set('startTime', v)} />
        </Field>
        <Field label="结束时间">
          <TimePicker value={form.endTime}
            onChange={(v) => set('endTime', v)} />
        </Field>
      </div>
      <Field label="备注">
        <input className="cl-input" value={form.note} maxLength={100}
          onChange={(e) => set('note', e.target.value)} placeholder="可选" />
      </Field>
      <div className="cl-modal-actions">
        {isEdit && (
          <button className="cl-btn cl-btn-danger" onClick={() => onDelete(event.id)}>删除</button>
        )}
        <button className="cl-btn" onClick={onClose}>取消</button>
        <button className="cl-btn cl-btn-primary" onClick={() => onSave(form)}
          disabled={!form.title.trim() || !form.date}>
          {isEdit ? '保存' : '创建'}
        </button>
      </div>
    </Modal>
  )
}

/* ---------- 主页面 ---------- */

function Calendar() {
  const [data, setData] = useState(defaultData)
  const [modal, setModal] = useState(null) // null | { date } | { event }
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() }
  })
  const [now] = useState(() => new Date())

  // 挂载时从服务端拉取行程（未登录则用默认空数据）
  useEffect(() => {
    let cancelled = false
    loadJSON(CALENDAR_KEY, null).then((raw) => {
      if (!cancelled) setData(raw ? normalize(raw) : defaultData())
    })
    return () => {
      cancelled = true
    }
  }, [])

  const commit = (next) => {
    setData(next)
    saveJSON(CALENDAR_KEY, next)
  }

  const { events } = data
  const eventMap = useMemo(() => {
    const map = new Map()
    for (const ev of events) {
      if (!map.has(ev.date)) map.set(ev.date, [])
      map.get(ev.date).push(ev)
    }
    return map
  }, [events])

  /* 月视图数据：42 格（6 周） */
  const monthGrid = useMemo(() => {
    const { year, month } = cursor
    const first = new Date(year, month, 1)
    const firstDay = (first.getDay() + 6) % 7 // 0=周一
    const start = new Date(year, month, 1 - firstDay)
    const grid = []
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      const dateStr = fmtDate(d.getFullYear(), d.getMonth(), d.getDate())
      grid.push({
        date: d,
        dateStr,
        day: d.getDate(),
        month: d.getMonth(),
        year: d.getFullYear(),
        isCurrentMonth: d.getMonth() === month,
        isToday: dateStr === fmtDate(now.getFullYear(), now.getMonth(), now.getDate()),
        events: eventMap.get(dateStr) ?? [],
      })
    }
    return grid
  }, [cursor, eventMap, now])

  const monthLabel = `${cursor.year} 年 ${cursor.month + 1} 月`

  const prevMonth = () => setCursor((c) => {
    const d = new Date(c.year, c.month - 1, 1)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  const nextMonth = () => setCursor((c) => {
    const d = new Date(c.year, c.month + 1, 1)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  const goToday = () => {
    const d = new Date()
    setCursor({ year: d.getFullYear(), month: d.getMonth() })
  }

  const saveEvent = (form) => {
    const ev = { ...form, id: form.id ?? uid() }
    const next = form.id
      ? events.map((e) => (e.id === form.id ? ev : e))
      : [...events, ev]
    commit({ ...data, events: next })
    setModal(null)
  }

  const deleteEvent = (id) => {
    commit({ ...data, events: events.filter((e) => e.id !== id) })
    setModal(null)
  }

  /* 小月历（左侧导航） */
  const miniGrid = useMemo(() => {
    const { year, month } = cursor
    const first = new Date(year, month, 1)
    const firstDay = (first.getDay() + 6) % 7
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < firstDay; i += 1) cells.push(null)
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d)
    return cells
  }, [cursor])

  return (
    <main className="page cl-page">
      {/* 工具栏 */}
      <header className="cl-head">
        <div className="cl-head-left">
          <p className="cl-caption">行程表 / CALENDAR</p>
          <h1 className="gm-title">
          行程表<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          记录每日行程与重要事件，支持颜色分类、时间标注，让你的日程安排清晰有序。
        </p>
        <p className="gm-sub">
          月视图一目了然，小月历快速跳转，助你从容规划每一个重要时刻。
        </p>
          <h1 className="cl-title">{monthLabel}</h1>
        </div>
        <div className="cl-toolbar">
          <button className="cl-btn cl-btn-primary" onClick={() => setModal({ date: fmtDate(now.getFullYear(), now.getMonth(), now.getDate()) })}>
            + 新事件
          </button>
          <button className="cl-btn" onClick={goToday}>今天</button>
          <div className="cl-nav-group">
            <button className="cl-btn cl-btn-icon" onClick={prevMonth} aria-label="上一月">‹</button>
            <button className="cl-btn cl-btn-icon" onClick={nextMonth} aria-label="下一月">›</button>
          </div>
        </div>
      </header>

      <div className="cl-body">
        {/* 左侧边栏 */}
        <aside className="cl-sidebar">
          <div className="cl-mini-cal">
            <div className="cl-mini-head">
              <span>{cursor.month + 1} 月</span>
              <span className="cl-mini-year">{cursor.year}</span>
            </div>
            <div className="cl-mini-grid">
              {DAY_NAMES.map((d) => (
                <span key={d} className="cl-mini-day-name">{d}</span>
              ))}
              {miniGrid.map((d, i) => {
                if (d === null) return <span key={`e${i}`} className="cl-mini-cell empty" />
                const dateStr = fmtDate(cursor.year, cursor.month, d)
                const isToday = dateStr === fmtDate(now.getFullYear(), now.getMonth(), now.getDate())
                const hasEvent = eventMap.has(dateStr)
                return (
                  <button key={d}
                    className={`cl-mini-cell${isToday ? ' today' : ''}${hasEvent ? ' has-event' : ''}`}
                    onClick={() => setModal({ date: dateStr })}
                  >
                    {d}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="cl-side-section">
            <p className="cl-side-title">分类</p>
            <ul className="cl-side-list">
              {COLORS.map((c) => {
                const count = events.filter((e) => e.color === c.id).length
                return (
                  <li key={c.id}>
                    <span className={`cl-dot cl-color-${c.id}`} />
                    <span className="cl-side-name">{c.label}</span>
                    <span className="cl-side-count">{count}</span>
                  </li>
                )
              })}
            </ul>
          </div>
        </aside>

        {/* 右侧月视图 */}
        <div className="cl-main">
          <div className="cl-grid-head">
            {DAY_FULL.map((d) => (
              <div key={d} className="cl-grid-head-cell">{d}</div>
            ))}
          </div>
          <div className="cl-grid">
            {monthGrid.map((cell) => (
              <div key={cell.dateStr}
                className={`cl-cell${cell.isCurrentMonth ? '' : ' dim'}${cell.isToday ? ' today' : ''}`}
                onClick={() => setModal({ date: cell.dateStr })}
              >
                <div className="cl-cell-head">
                  <span className="cl-cell-day">{cell.day}</span>
                  <span className="cl-cell-lunar">{lunarText(cell.dateStr)}</span>
                </div>
                <div className="cl-cell-events">
                  {cell.events.slice(0, 3).map((ev) => (
                    <button key={ev.id}
                      className={`cl-event cl-color-${ev.color}`}
                      onClick={(e) => { e.stopPropagation(); setModal({ event: ev }) }}
                    >
                      {ev.startTime && <span className="cl-event-time">{ev.startTime}</span>}
                      <span className="cl-event-title">{ev.title}</span>
                    </button>
                  ))}
                  {cell.events.length > 3 && (
                    <span className="cl-event-more">+{cell.events.length - 3}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {modal && (
        <EventModal
          event={modal.event ?? (modal.date ? { ...EMPTY_EVENT, date: modal.date } : null)}
          onSave={saveEvent}
          onDelete={deleteEvent}
          onClose={() => setModal(null)}
        />
      )}
    </main>
  )
}

export default Calendar
