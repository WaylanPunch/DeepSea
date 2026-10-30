import { useEffect, useMemo, useRef, useState } from 'react'
import { loadJSON, saveJSON } from '../lib/data.js'
import TimePicker from '../components/TimePicker.jsx'

const CALENDAR_KEY = 'deepsea.calendar.v1'

const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日']
const DAY_FULL = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

/* 事件类型：类型决定代表色与配置方式（仅复用现有 CSS 变量，不引入新色） */
const TYPES = [
  { id: 'personal', label: '个人', color: 'accent' },
  { id: 'work', label: '工作', color: 'deep' },
  { id: 'birthday', label: '生日', color: 'calm' },
  { id: 'countdown', label: '倒计时', color: 'ink' },
  { id: 'anniversary', label: '纪念日', color: 'neutral' },
]

const TYPE_MAP = TYPES.reduce((map, t) => {
  map[t.id] = t
  return map
}, {})

const typeOf = (ev) => TYPE_MAP[ev.type] ?? TYPE_MAP.personal
const isYearly = (ev) => ev.type === 'birthday' || ev.type === 'anniversary'

const DATE_LABELS = {
  personal: '日期',
  work: '日期',
  birthday: '生日',
  countdown: '目标日期',
  anniversary: '起始日期',
}

const DEFAULT_SETTINGS = {
  weekStart: 1, // 1 = 周一
}

function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/* 旧数据只有颜色，没有类型：按原色映射到最接近的类型 */
const LEGACY_COLOR_TYPE = {
  accent: 'personal',
  calm: 'work',
  deep: 'work',
  ink: 'personal',
  neutral: 'personal',
}

function normalizeEvent(ev) {
  if (!ev || typeof ev !== 'object') return null
  const type = TYPE_MAP[ev.type] ? ev.type : LEGACY_COLOR_TYPE[ev.color] ?? 'personal'
  return { ...ev, type }
}

function normalize(parsed) {
  return {
    settings: { ...DEFAULT_SETTINGS, ...(parsed?.settings ?? {}) },
    events: Array.isArray(parsed?.events)
      ? parsed.events.map(normalizeEvent).filter(Boolean)
      : [],
  }
}

function defaultData() {
  return { settings: { ...DEFAULT_SETTINGS }, events: [] }
}

function fmtDate(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** 距目标日期的天数：正数为未来，0 为今天，负数为已过 */
function daysUntil(dateStr, base) {
  if (!dateStr) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate())
  const target = new Date(y, m - 1, d)
  if (Number.isNaN(target.getTime())) return null
  return Math.round((target - today) / 86400000)
}

/** 事件块左侧的小标签：不同类型展示不同信息 */
function eventBadge(ev, occurrence, todayKey) {
  if (ev.type === 'countdown') {
    return occurrence === todayKey ? '今天' : '目标日'
  }
  if (ev.type === 'anniversary') {
    const years = Number(occurrence.slice(0, 4)) - Number(ev.date.slice(0, 4))
    return years > 0 ? `第 ${years} 周年` : '纪念日'
  }
  if (ev.type === 'birthday') {
    const baseYear = Number(ev.date.slice(0, 4))
    const age = Number(occurrence.slice(0, 4)) - baseYear
    return baseYear >= 1900 && age > 0 ? `${age} 岁` : '生日'
  }
  return ev.startTime || ''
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

/* 法定/传统节日（节气如寒露、霜降不算） */
function isHoliday(text) {
  return text.endsWith('节') || text === '元旦'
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

const EMPTY_EVENT = { title: '', date: '', startTime: '', endTime: '', type: 'personal', note: '' }

function EventModal({ event, onSave, onDelete, onClose }) {
  const [form, setForm] = useState(event ?? { ...EMPTY_EVENT })
  const [today] = useState(() => new Date())
  const isEdit = Boolean(event?.id)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const type = TYPE_MAP[form.type] ?? TYPE_MAP.personal
  const isTimed = type.id === 'personal' || type.id === 'work'
  const remaining = daysUntil(form.date, today)
  const baseYear = Number(form.date.slice(0, 4))
  const currentYear = today.getFullYear()
  const ageOrYears =
    form.date && baseYear >= 1900 && currentYear - baseYear > 0
      ? type.id === 'birthday'
        ? `今年 ${currentYear - baseYear} 岁`
        : `今年是第 ${currentYear - baseYear} 周年`
      : ''

  return (
    <Modal title={isEdit ? '编辑事件' : '新建事件'} onClose={onClose}>
      <Field label="类型">
        <div className="cl-type-row">
          {TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`cl-type${form.type === t.id ? ' active' : ''}`}
              onClick={() => set('type', t.id)}
            >
              <span className={`cl-type-dot cl-color-${t.color}`} />
              {t.label}
            </button>
          ))}
        </div>
      </Field>

      <Field label={type.id === 'birthday' ? '姓名 / 标题 *' : '事件标题 *'}>
        <input className="cl-input" value={form.title} maxLength={50}
          onChange={(e) => set('title', e.target.value)}
          placeholder={
            type.id === 'birthday'
              ? '如：妈妈的生日'
              : type.id === 'countdown'
                ? '如：考研初试'
                : type.id === 'anniversary'
                  ? '如：结婚纪念日'
                  : '如：团队会议'
          } />
      </Field>

      <Field label={DATE_LABELS[type.id]}>
        <input className="cl-input" type="date" value={form.date}
          onChange={(e) => set('date', e.target.value)} />
      </Field>

      {type.id === 'birthday' && (
        <p className="cl-hint">
          每年重复出现{ageOrYears ? ` · ${ageOrYears}` : ' · 填写出生年份可自动显示年龄'}
        </p>
      )}
      {type.id === 'anniversary' && (
        <p className="cl-hint">每年重复出现{ageOrYears ? ` · ${ageOrYears}` : ''}</p>
      )}
      {type.id === 'countdown' && (
        <p className="cl-hint">
          {remaining === null
            ? '设置目标日期后自动计算剩余天数'
            : remaining > 0
              ? `距今天还有 ${remaining} 天`
              : remaining === 0
                ? '目标日期就是今天'
                : `目标日期已过去 ${-remaining} 天`}
        </p>
      )}

      {isTimed && (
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
      )}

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
  const [loaded, setLoaded] = useState(false)
  const [modal, setModal] = useState(null) // null | { date } | { event }
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() }
  })
  const [now] = useState(() => new Date())
  // 类型筛选：空数组表示全部显示
  const [activeTypes, setActiveTypes] = useState([])
  // 小日历中选中并弹出当日列表的日期
  const [miniDay, setMiniDay] = useState(null)
  const miniCalRef = useRef(null)

  const typeOn = (id) => activeTypes.length === 0 || activeTypes.includes(id)
  const toggleType = (id) =>
    setActiveTypes((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id],
    )

  const todayKey = fmtDate(now.getFullYear(), now.getMonth(), now.getDate())

  // 挂载时从服务端拉取行程（未登录则用默认空数据）
  useEffect(() => {
    let cancelled = false
    loadJSON(CALENDAR_KEY, null)
      .then((raw) => {
        if (cancelled) return
        setData(raw ? normalize(raw) : defaultData())
        setLoaded(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const commit = (next) => {
    // 拉取完成前不提交：此时 data 还是默认空数据，写入会覆盖服务端已有行程
    if (!loaded) return
    setData(next)
    saveJSON(CALENDAR_KEY, next)
  }

  const { events } = data

  /* 普通事件按完整日期索引；生日/纪念日按「月-日」索引，供每年复用 */
  const eventMaps = useMemo(() => {
    const dated = new Map()
    const yearly = new Map()
    for (const ev of events) {
      const map = isYearly(ev) ? yearly : dated
      const key = isYearly(ev) ? ev.date.slice(5) : ev.date
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(ev)
    }
    return { dated, yearly }
  }, [events])

  /* 小日历选中日期的当日事件列表 */
  const miniDayEvents = useMemo(() => {
    if (!miniDay) return []
    return [
      ...(eventMaps.dated.get(miniDay) ?? []),
      ...(eventMaps.yearly.get(miniDay.slice(5)) ?? []),
    ]
      .filter((ev) => activeTypes.length === 0 || activeTypes.includes(ev.type))
      .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))
  }, [miniDay, eventMaps, activeTypes])

  const miniDayLabel = useMemo(() => {
    if (!miniDay) return ''
    const [y, m, d] = miniDay.split('-').map(Number)
    return `${m} 月 ${d} 日 · ${DAY_FULL[(new Date(y, m - 1, d).getDay() + 6) % 7]}`
  }, [miniDay])

  /* 点击小日历外部或按 Esc 关闭当日列表 */
  useEffect(() => {
    if (!miniDay) return undefined
    const onDown = (e) => {
      if (!miniCalRef.current?.contains(e.target)) setMiniDay(null)
    }
    const onKey = (e) => { if (e.key === 'Escape') setMiniDay(null) }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [miniDay])

  /* 月视图数据：按当月实际需要的周数生成（不硬留 6 周空行） */
  const monthGrid = useMemo(() => {
    const { year, month } = cursor
    const first = new Date(year, month, 1)
    const firstDay = (first.getDay() + 6) % 7 // 0=周一
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const weeks = Math.ceil((firstDay + daysInMonth) / 7)
    const start = new Date(year, month, 1 - firstDay)
    const visible = (ev) => activeTypes.length === 0 || activeTypes.includes(ev.type)
    const grid = []
    for (let i = 0; i < weeks * 7; i += 1) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      const dateStr = fmtDate(d.getFullYear(), d.getMonth(), d.getDate())
      const list = [
        ...(eventMaps.dated.get(dateStr) ?? []),
        ...(eventMaps.yearly.get(dateStr.slice(5)) ?? []),
      ]
        .filter(visible)
        .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))
      grid.push({
        date: d,
        dateStr,
        day: d.getDate(),
        month: d.getMonth(),
        year: d.getFullYear(),
        isCurrentMonth: d.getMonth() === month,
        isToday: dateStr === todayKey,
        events: list,
      })
    }
    return grid
  }, [cursor, eventMaps, todayKey, activeTypes])

  /* 未来倒计时，按剩余天数升序 */
  const countdowns = useMemo(
    () =>
      events
        .filter((ev) => ev.type === 'countdown')
        .map((ev) => ({ ev, days: daysUntil(ev.date, now) }))
        .filter(({ days }) => days !== null && days >= 0)
        .sort((a, b) => a.days - b.days)
        .slice(0, 5),
    [events, now],
  )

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
    const ev = {
      id: form.id ?? uid(),
      title: form.title.trim(),
      date: form.date,
      type: TYPE_MAP[form.type] ? form.type : 'personal',
      startTime: form.startTime || '',
      endTime: form.endTime || '',
      note: form.note || '',
    }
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
          记录每日行程与重要事件，按类型区分个人、工作、生日、倒计时与纪念日。
        </p>
        <p className="gm-sub">
          生日与纪念日每年自动出现，倒计时在左侧实时显示剩余天数。
        </p>
          <h1 className="cl-title">{monthLabel}</h1>
        </div>
        <div className="cl-toolbar">
          <button className="cl-btn cl-btn-primary" onClick={() => setModal({ date: todayKey })}>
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
          <div className="cl-mini-cal" ref={miniCalRef}>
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
                const isToday = dateStr === todayKey
                const hasEvent = [
                  ...(eventMaps.dated.get(dateStr) ?? []),
                  ...(eventMaps.yearly.get(dateStr.slice(5)) ?? []),
                ].some((ev) => typeOn(ev.type))
                return (
                  <button key={d}
                    className={`cl-mini-cell${isToday ? ' today' : ''}${hasEvent ? ' has-event' : ''}${miniDay === dateStr ? ' active' : ''}`}
                    aria-expanded={miniDay === dateStr}
                    onClick={() => setMiniDay((cur) => (cur === dateStr ? null : dateStr))}
                  >
                    {d}
                  </button>
                )
              })}
            </div>

            {miniDay && (
              <div className="cl-mini-pop" role="dialog" aria-label={`${miniDayLabel} 行程`}>
                <div className="cl-mini-pop-head">
                  <span>{miniDayLabel}</span>
                  <button type="button" className="cl-mini-pop-close"
                    onClick={() => setMiniDay(null)} aria-label="关闭">×</button>
                </div>
                {miniDayEvents.length > 0 ? (
                  <ul className="cl-mini-pop-list">
                    {miniDayEvents.map((ev) => {
                      const t = typeOf(ev)
                      return (
                        <li key={ev.id}>
                          <button type="button" className="cl-mini-pop-item"
                            title={`${t.label}${ev.note ? ` · ${ev.note}` : ''}`}
                            onClick={() => { setMiniDay(null); setModal({ event: ev }) }}
                          >
                            <span className={`cl-dot cl-color-${t.color}`} />
                            <span className="cl-mini-pop-name">{ev.title}</span>
                            <span className="cl-mini-pop-meta">
                              {eventBadge(ev, miniDay, todayKey) || t.label}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="cl-mini-pop-empty">当天暂无行程</p>
                )}
                <button type="button" className="cl-mini-pop-add"
                  onClick={() => { setMiniDay(null); setModal({ date: miniDay }) }}>
                  ＋ 新建当天事件
                </button>
              </div>
            )}
          </div>

          <div className="cl-side-section">
            <p className="cl-side-title">类型</p>
            <ul className="cl-side-list">
              {TYPES.map((t) => {
                const count = events.filter((e) => e.type === t.id).length
                const isOn = activeTypes.includes(t.id)
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      className={`cl-cat${typeOn(t.id) ? '' : ' off'}`}
                      aria-pressed={isOn}
                      onClick={() => toggleType(t.id)}
                      title={isOn ? `取消筛选：${t.label}` : `只看${t.label}`}
                    >
                      <span className={`cl-dot cl-color-${t.color}`} />
                      <span className="cl-side-name">{t.label}</span>
                      <span className="cl-side-count">{count}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          {countdowns.length > 0 && (
            <div className="cl-side-section">
              <p className="cl-side-title">倒计时</p>
              <ul className="cl-side-list">
                {countdowns.map(({ ev, days }) => (
                  <li key={ev.id}>
                    <button
                      type="button"
                      className="cl-count-row"
                      onClick={() => setModal({ event: ev })}
                      title={ev.note || ev.title}
                    >
                      <span className="cl-side-name">{ev.title}</span>
                      <span className="cl-count-days">
                        {days === 0 ? '今天' : `还有 ${days} 天`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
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
                  <span
                    className={`cl-cell-lunar${
                      isHoliday(lunarText(cell.dateStr)) ? ' holiday' : ''
                    }`}
                  >
                    {lunarText(cell.dateStr)}
                  </span>
                </div>
                <div className="cl-cell-events">
                  {cell.events.slice(0, 3).map((ev) => {
                    const t = typeOf(ev)
                    const badge = eventBadge(ev, cell.dateStr, todayKey)
                    return (
                      <button key={ev.id}
                        className={`cl-event cl-color-${t.color}`}
                        title={`${t.label}${ev.note ? ` · ${ev.note}` : ''}`}
                        onClick={(e) => { e.stopPropagation(); setModal({ event: ev }) }}
                      >
                        {badge && <span className="cl-event-time">{badge}</span>}
                        <span className="cl-event-title">{ev.title}</span>
                      </button>
                    )
                  })}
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
