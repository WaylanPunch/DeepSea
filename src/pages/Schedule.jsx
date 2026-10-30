import { useEffect, useMemo, useState } from 'react'
import { loadJSON, saveJSON } from '../lib/data.js'
import TimePicker from '../components/TimePicker.jsx'

const SCHEDULE_KEY = 'deepsea.schedule.v1'

const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

/* 课程颜色仅复用现有 CSS 变量，保证与全站风格一致 */
const COLORS = [
  { id: 'accent', label: '橙红' },
  { id: 'calm', label: '墨绿' },
  { id: 'deep', label: '靛蓝' },
  { id: 'ink', label: '石墨' },
  { id: 'neutral', label: '浅灰' },
]

const DEFAULT_SETTINGS = {
  title: '我的课程表',
  subtitle: '',
  days: 5,
  periods: 6,
  startTime: '08:30',
  periodLen: 50,
  breakLen: 10,
  lunchAfter: 0,
  lunchLen: 120,
  morningStudy: true,
  morningTime: '07:00',
  morningLen: 40,
  eveningStudy: true,
  eveningTime: '19:00',
  eveningLen: 90,
}

/* 自习时段的格子键：period 用 'm'（早自习）/ 'e'（晚自习） */
const STUDY_ROWS = {
  m: { label: '早自习', timeKey: 'morningTime', lenKey: 'morningLen', enableKey: 'morningStudy' },
  e: { label: '晚自习', timeKey: 'eveningTime', lenKey: 'eveningLen', enableKey: 'eveningStudy' },
}

function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function normalize(parsed) {
  return {
    settings: { ...DEFAULT_SETTINGS, ...(parsed?.settings ?? {}) },
    courses: Array.isArray(parsed?.courses) ? parsed.courses : [],
    cells:
      parsed?.cells && typeof parsed.cells === 'object' ? parsed.cells : {},
  }
}

function defaultData() {
  return { settings: { ...DEFAULT_SETTINGS }, courses: [], cells: {} }
}

function cellKey(day, period) {
  return `${day}-${period}`
}

/* 计算每节课的起止时间（分钟制），含午休偏移 */
function periodTimes(settings) {
  const [h, m] = String(settings.startTime).split(':').map(Number)
  let cursor = (Number.isFinite(h) ? h : 8) * 60 + (Number.isFinite(m) ? m : 30)
  const list = []
  for (let i = 0; i < settings.periods; i += 1) {
    if (settings.lunchAfter > 0 && i === settings.lunchAfter) {
      cursor += settings.lunchLen
    }
    list.push({ start: cursor, end: cursor + settings.periodLen })
    cursor += settings.periodLen + settings.breakLen
  }
  return list
}

/* 早/晚自习的起止时间（分钟制）；时间非法时回退到默认 */
function studyTime(settings, kind) {
  const meta = STUDY_ROWS[kind]
  const fallback = kind === 'm' ? '07:00' : '19:00'
  const [h, m] = String(settings[meta.timeKey] || fallback).split(':').map(Number)
  const start = (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
  return { start, end: start + (Number(settings[meta.lenKey]) || (kind === 'm' ? 40 : 90)) }
}

function fmtMin(min) {
  const h = String(Math.floor(min / 60)).padStart(2, '0')
  const m = String(min % 60).padStart(2, '0')
  return `${h}:${m}`
}

function courseText(course) {
  if (!course) return ''
  const parts = [course.name]
  if (course.teacher) parts.push(course.teacher)
  if (course.location) parts.push(course.location)
  return parts.join(' / ')
}

/* ---------- 通用小组件 ---------- */

function Field({ label, children }) {
  return (
    <label className="sc-field">
      <span className="sc-field-label">{label}</span>
      {children}
    </label>
  )
}

function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="sc-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`sc-modal${wide ? ' sc-modal-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sc-modal-head">
          <span className="sc-modal-title">{title}</span>
          <button className="sc-modal-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <div className="sc-modal-body">{children}</div>
      </div>
    </div>
  )
}

/* ---------- 课程设置弹窗 ---------- */

function SettingsModal({ settings, onSave, onClose }) {
  const [form, setForm] = useState(settings)
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  return (
    <Modal title="课表设置" onClose={onClose}>
      <Field label="课表标题">
        <input
          className="sc-input"
          value={form.title}
          maxLength={20}
          onChange={(e) => set('title', e.target.value)}
        />
      </Field>
      <Field label="副标题">
        <input
          className="sc-input"
          value={form.subtitle}
          maxLength={30}
          placeholder="可选，如班级 / 学期"
          onChange={(e) => set('subtitle', e.target.value)}
        />
      </Field>
      <div className="sc-field-row">
        <Field label="每周上课天数">
          <select
            className="sc-input"
            value={form.days}
            onChange={(e) => set('days', Number(e.target.value))}
          >
            {[5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n} 天
              </option>
            ))}
          </select>
        </Field>
        <Field label="每日节次数量">
          <input
            className="sc-input"
            type="number"
            min={1}
            max={14}
            value={form.periods}
            onChange={(e) =>
              set('periods', Math.min(14, Math.max(1, Number(e.target.value) || 1)))
            }
          />
        </Field>
      </div>
      <div className="sc-field-row">
        <Field label="第一节开始时间">
          <TimePicker
            value={form.startTime}
            onChange={(v) => set('startTime', v)}
          />
        </Field>
        <Field label="单节时长（分钟）">
          <input
            className="sc-input"
            type="number"
            min={10}
            max={180}
            value={form.periodLen}
            onChange={(e) =>
              set('periodLen', Math.min(180, Math.max(10, Number(e.target.value) || 45)))
            }
          />
        </Field>
        <Field label="课间时长（分钟）">
          <input
            className="sc-input"
            type="number"
            min={0}
            max={60}
            value={form.breakLen}
            onChange={(e) =>
              set('breakLen', Math.min(60, Math.max(0, Number(e.target.value) || 0)))
            }
          />
        </Field>
      </div>
      <div className="sc-field-row">
        <Field label="午休插入位置">
          <select
            className="sc-input"
            value={form.lunchAfter}
            onChange={(e) => set('lunchAfter', Number(e.target.value))}
          >
            <option value={0}>不插入</option>
            {Array.from({ length: form.periods - 1 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                第 {i + 1} 节后
              </option>
            ))}
          </select>
        </Field>
        <Field label="午休时长（分钟）">
          <input
            className="sc-input"
            type="number"
            min={0}
            max={300}
            value={form.lunchLen}
            onChange={(e) =>
              set('lunchLen', Math.min(300, Math.max(0, Number(e.target.value) || 0)))
            }
          />
        </Field>
      </div>
      <div className="sc-field-row">
        <Field label="早自习">
          <select
            className="sc-input"
            value={form.morningStudy ? '1' : '0'}
            onChange={(e) => set('morningStudy', e.target.value === '1')}
          >
            <option value="0">不显示</option>
            <option value="1">显示</option>
          </select>
        </Field>
        <Field label="早自习开始时间">
          <TimePicker
            value={form.morningTime}
            disabled={!form.morningStudy}
            onChange={(v) => set('morningTime', v)}
          />
        </Field>
        <Field label="早自习时长（分钟）">
          <input
            className="sc-input"
            type="number"
            min={10}
            max={120}
            value={form.morningLen}
            disabled={!form.morningStudy}
            onChange={(e) =>
              set('morningLen', Math.min(120, Math.max(10, Number(e.target.value) || 40)))
            }
          />
        </Field>
      </div>
      <div className="sc-field-row">
        <Field label="晚自习">
          <select
            className="sc-input"
            value={form.eveningStudy ? '1' : '0'}
            onChange={(e) => set('eveningStudy', e.target.value === '1')}
          >
            <option value="0">不显示</option>
            <option value="1">显示</option>
          </select>
        </Field>
        <Field label="晚自习开始时间">
          <TimePicker
            value={form.eveningTime}
            disabled={!form.eveningStudy}
            onChange={(v) => set('eveningTime', v)}
          />
        </Field>
        <Field label="晚自习时长（分钟）">
          <input
            className="sc-input"
            type="number"
            min={10}
            max={180}
            value={form.eveningLen}
            disabled={!form.eveningStudy}
            onChange={(e) =>
              set('eveningLen', Math.min(180, Math.max(10, Number(e.target.value) || 90)))
            }
          />
        </Field>
      </div>
      <div className="sc-modal-actions">
        <button className="sc-btn" onClick={onClose}>
          取消
        </button>
        <button
          className="sc-btn sc-btn-primary"
          onClick={() => onSave(form)}
          disabled={!form.title.trim()}
        >
          保存设置
        </button>
      </div>
    </Modal>
  )
}

/* ---------- 课程库弹窗 ---------- */

const EMPTY_COURSE = {
  name: '',
  teacher: '',
  location: '',
  note: '',
  color: 'accent',
}

function LibraryModal({ courses, onChange, onClose }) {
  const [selectedId, setSelectedId] = useState(courses[0]?.id ?? null)
  const [keyword, setKeyword] = useState('')
  const [draft, setDraft] = useState(() =>
    courses[0] ? { ...courses[0] } : { ...EMPTY_COURSE },
  )

  const filtered = courses.filter(
    (c) =>
      !keyword ||
      c.name.includes(keyword) ||
      (c.teacher ?? '').includes(keyword) ||
      (c.location ?? '').includes(keyword),
  )
  const selected = courses.find((c) => c.id === selectedId) ?? null

  const pickCourse = (course) => {
    setSelectedId(course.id)
    setDraft({ ...course })
  }

  const newCourse = () => {
    setSelectedId(null)
    setDraft({ ...EMPTY_COURSE })
  }

  const saveCourse = () => {
    const name = draft.name.trim()
    if (!name) return
    if (selected) {
      onChange(
        courses.map((c) => (c.id === selected.id ? { ...draft, id: selected.id, name } : c)),
      )
    } else {
      const course = { ...draft, id: uid(), name }
      onChange([...courses, course])
      setSelectedId(course.id)
    }
  }

  const removeCourse = () => {
    if (!selected) return
    if (!window.confirm(`确定删除课程「${selected.name}」？课表中已排入的该课程会一并清除。`))
      return
    onChange(courses.filter((c) => c.id !== selected.id), selected.id)
    setSelectedId(null)
    setDraft({ ...EMPTY_COURSE })
  }

  return (
    <Modal title="课程库" onClose={onClose} wide>
      <div className="sc-library">
        <div className="sc-lib-list">
          <input
            className="sc-input"
            placeholder="搜索课程 / 教师 / 教室"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <ul className="sc-lib-items">
            {filtered.map((c) => (
              <li key={c.id}>
                <button
                  className={`sc-lib-item${c.id === selectedId ? ' active' : ''}`}
                  onClick={() => pickCourse(c)}
                >
                  <span className={`sc-dot sc-color-${c.color}`} />
                  <span className="sc-lib-name">{c.name}</span>
                  {c.teacher ? (
                    <span className="sc-lib-teacher">{c.teacher}</span>
                  ) : null}
                </button>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="sc-lib-empty">
                {courses.length === 0 ? '还没有课程，先在右侧添加' : '没有匹配的课程'}
              </li>
            )}
          </ul>
          <button className="sc-btn sc-btn-block" onClick={newCourse}>
            + 新增课程
          </button>
        </div>

        <div className="sc-lib-editor">
          <Field label="课程名称 *">
            <input
              className="sc-input"
              value={draft.name}
              maxLength={30}
              placeholder="如：高等数学"
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            />
          </Field>
          <div className="sc-field-row">
            <Field label="任课教师">
              <input
                className="sc-input"
                value={draft.teacher}
                maxLength={20}
                onChange={(e) => setDraft((d) => ({ ...d, teacher: e.target.value }))}
              />
            </Field>
            <Field label="上课地点">
              <input
                className="sc-input"
                value={draft.location}
                maxLength={30}
                placeholder="如：教学楼 A201"
                onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
              />
            </Field>
          </div>
          <Field label="备注">
            <input
              className="sc-input"
              value={draft.note}
              maxLength={60}
              placeholder="可选"
              onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
            />
          </Field>
          <div className="sc-field">
            <span className="sc-field-label">课程颜色</span>
            <div className="sc-color-row">
              {COLORS.map((c) => (
                <button
                  key={c.id}
                  className={`sc-swatch sc-color-${c.id}${draft.color === c.id ? ' active' : ''}`}
                  title={c.label}
                  aria-label={`颜色：${c.label}`}
                  onClick={() => setDraft((d) => ({ ...d, color: c.id }))}
                />
              ))}
            </div>
          </div>
          <div className="sc-modal-actions">
            {selected && (
              <button className="sc-btn sc-btn-danger" onClick={removeCourse}>
                删除课程
              </button>
            )}
            <button
              className="sc-btn sc-btn-primary"
              onClick={saveCourse}
              disabled={!draft.name.trim()}
            >
              {selected ? '保存修改' : '添加课程'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* ---------- 格子排课弹窗 ---------- */

function CellPickerModal({ courses, currentId, onPick, onClear, onClose }) {
  return (
    <Modal title="安排课程" onClose={onClose}>
      {courses.length === 0 ? (
        <p className="sc-hint">课程库为空，请先在「课程库」中添加课程。</p>
      ) : (
        <ul className="sc-picker-list">
          {courses.map((c) => (
            <li key={c.id}>
              <button
                className={`sc-picker-item${c.id === currentId ? ' active' : ''}`}
                onClick={() => onPick(c.id)}
              >
                <span className={`sc-dot sc-color-${c.color}`} />
                <span className="sc-picker-name">{c.name}</span>
                <span className="sc-picker-meta">
                  {[c.teacher, c.location].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="sc-modal-actions">
        {currentId && (
          <button className="sc-btn sc-btn-danger" onClick={onClear}>
            清空此格
          </button>
        )}
        <button className="sc-btn" onClick={onClose}>
          关闭
        </button>
      </div>
    </Modal>
  )
}

/* ---------- 主页面 ---------- */

function Schedule() {
  const [data, setData] = useState(defaultData)
  const [loaded, setLoaded] = useState(false)
  const [modal, setModal] = useState(null) // 'settings' | 'library' | { day, period }
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // 挂载时从服务端拉取课表（未登录则用默认空数据）
  useEffect(() => {
    let cancelled = false
    loadJSON(SCHEDULE_KEY, null)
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
    // 拉取完成前不提交：此时 data 还是默认空课表，写入会覆盖服务端已有数据
    if (!loaded) return
    setData(next)
    saveJSON(SCHEDULE_KEY, next)
  }

  const { settings, courses, cells } = data
  const times = useMemo(() => periodTimes(settings), [settings])
  const courseMap = useMemo(
    () => new Map(courses.map((c) => [c.id, c])),
    [courses],
  )

  /* 网格行模型：早自习行 + 各节课（含午休）+ 晚自习行 */
  const gridRows = useMemo(() => {
    const rows = []
    const buildCells = (period) =>
      Array.from({ length: settings.days }, (_, d) => {
        const id = cells[cellKey(d, period)]
        return { day: d, course: id ? courseMap.get(id) : null }
      })

    if (settings.morningStudy) {
      rows.push({ type: 'study', period: 'm', time: studyTime(settings, 'm'), cellsInRow: buildCells('m') })
    }
    times.forEach((t, p) => {
      if (settings.lunchAfter > 0 && p === settings.lunchAfter) {
        rows.push({ type: 'lunch', period: p, time: t })
      }
      rows.push({ type: 'period', period: p, time: t, cellsInRow: buildCells(p) })
    })
    if (settings.eveningStudy) {
      rows.push({ type: 'study', period: 'e', time: studyTime(settings, 'e'), cellsInRow: buildCells('e') })
    }
    return rows
  }, [times, settings, cells, courseMap])

  // 当前进度：今天是周几（0=周一）、现在处于哪一行（含早/晚自习）
  const todayIdx = (now.getDay() + 6) % 7
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const currentRow = gridRows.find(
    (r) => r.type !== 'lunch' && nowMin >= r.time.start && nowMin < r.time.end,
  )
  const currentCourse =
    todayIdx < settings.days && currentRow
      ? courseMap.get(cells[cellKey(todayIdx, currentRow.period)])
      : null

  /* 已排格数：用于「清空课表」是否可用 */
  const filledSlots = Object.entries(cells).filter(([key, id]) => {
    if (!courseMap.has(id)) return false
    const [dStr, pStr] = key.split('-')
    const d = Number(dStr)
    if (!Number.isInteger(d) || d < 0 || d >= settings.days) return false
    if (pStr === 'm') return settings.morningStudy
    if (pStr === 'e') return settings.eveningStudy
    const p = Number(pStr)
    return Number.isInteger(p) && p >= 0 && p < settings.periods
  }).length

  // 今日已排课时（含早/晚自习行）
  const todayCourses =
    todayIdx < settings.days
      ? gridRows.filter(
          (r) => r.type !== 'lunch' && r.cellsInRow?.[todayIdx]?.course,
        ).length
      : 0

  /* --- 操作 --- */

  const saveSettings = (next) => {
    commit({ ...data, settings: next })
    setModal(null)
  }

  const changeCourses = (nextCourses, removedId) => {
    const next = { ...data, courses: nextCourses }
    if (removedId) {
      const nextCells = { ...next.cells }
      for (const [key, id] of Object.entries(nextCells)) {
        if (id === removedId) delete nextCells[key]
      }
      next.cells = nextCells
    }
    commit(next)
  }

  const pickCourse = (day, period, courseId) => {
    commit({ ...data, cells: { ...cells, [cellKey(day, period)]: courseId } })
    setModal(null)
  }

  const clearCell = (day, period) => {
    const nextCells = { ...cells }
    delete nextCells[cellKey(day, period)]
    commit({ ...data, cells: nextCells })
    setModal(null)
  }

  const clearAll = () => {
    if (Object.keys(cells).length === 0) return
    if (!window.confirm('确定清空整张课表？课程库会保留。')) return
    commit({ ...data, cells: {} })
  }

  const exportCsv = () => {
    const header = ['节次', '时间', ...DAY_NAMES.slice(0, settings.days)]
    const rows = []
    /* 早/晚自习导出行，period 键为 'm'/'e' */
    const studyRow = (kind) => {
      const t = studyTime(settings, kind)
      return [
        STUDY_ROWS[kind].label,
        `${fmtMin(t.start)}-${fmtMin(t.end)}`,
        ...Array.from({ length: settings.days }, (_, d) =>
          courseText(courseMap.get(cells[cellKey(d, kind)])),
        ),
      ]
    }
    if (settings.morningStudy) rows.push(studyRow('m'))
    times.forEach((t, p) => {
      if (settings.lunchAfter > 0 && p === settings.lunchAfter) {
        rows.push(['午休', fmtMin(t.start - settings.lunchLen), ...Array(settings.days).fill('')])
      }
      const row = [
        `第${p + 1}节`,
        `${fmtMin(t.start)}-${fmtMin(t.end)}`,
        ...Array.from({ length: settings.days }, (_, d) =>
          courseText(courseMap.get(cells[cellKey(d, p)])),
        ),
      ]
      rows.push(row)
    })
    if (settings.eveningStudy) rows.push(studyRow('e'))
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(','))
      .join('\r\n')
    const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${settings.title || '课程表'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  /* --- 渲染 --- */

  return (
    <main className="page sc-page">
      <header className="sc-head">
        <div>
          <p className="gm-caption">课程表 / SCHEDULE</p>
          <h1 className="gm-title">
          课程表<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          自定义每周上课天数、节次与作息时间，支持早/晚自习与午休灵活配置。
        </p>
        <p className="gm-sub">
          建立专属课程库、一键排课，还能导出 CSV 表格，随时追踪排课进度。
        </p>
          <div className="sc-title-row">
            <h3 className="gm-title">{settings.title}</h3>
            {settings.subtitle ? (
              <p className="gm-subtitle">{settings.subtitle}</p>
            ) : null}
          </div>
        </div>
        <div className="sc-toolbar">
          <button className="sc-btn" onClick={() => setModal('settings')}>
            课表设置
          </button>
          <button className="sc-btn" onClick={() => setModal('library')}>
            课程库（{courses.length}）
          </button>
          <button className="sc-btn" onClick={exportCsv}>
            导出表格
          </button>
          <button
            className="sc-btn sc-btn-danger"
            onClick={clearAll}
            disabled={filledSlots === 0}
          >
            清空课表
          </button>
        </div>
      </header>

      <div className="sc-grid-wrap">
        <div
          className="sc-grid"
          style={{ '--sc-days': settings.days }}
        >
          {/* 表头 */}
          <div className="sc-grid-head sc-time-head">节次 / 时间</div>
          {DAY_NAMES.slice(0, settings.days).map((name, d) => (
            <div
              key={name}
              className={`sc-grid-head${d === todayIdx ? ' today' : ''}`}
            >
              {name}
            </div>
          ))}

          {/* 早/晚自习行 + 每一节课一行；午休位置插入提示行 */}
          {gridRows.map((row) => {
            if (row.type === 'lunch') {
              return (
                <div key={`lunch-${row.period}`} className="sc-lunch-row">
                  <span className="sc-lunch-label">
                    午休 · {fmtMin(row.time.start - settings.lunchLen)} – {fmtMin(row.time.start)}
                  </span>
                </div>
              )
            }
            const p = row.period
            const t = row.time
            const isStudy = row.type === 'study'
            const rowLabel = isStudy ? STUDY_ROWS[p].label : `第 ${p + 1} 节`
            const isNowRow = currentRow?.period === p
            return (
              <div key={`row-${p}`} style={{ display: 'contents' }}>
                <div
                  className={`sc-time-cell${isNowRow ? ' now' : ''}${isStudy ? ' study' : ''}`}
                >
                  <span className="sc-period-name">{rowLabel}</span>
                  <span className="sc-period-time">
                    {fmtMin(t.start)} – {fmtMin(t.end)}
                  </span>
                </div>
                {row.cellsInRow.map(({ day: d, course }) => {
                  const isNow = d === todayIdx && isNowRow
                  return (
                    <button
                      key={`${d}-${p}`}
                      className={`sc-cell${course ? ` filled sc-color-${course.color}` : ''}${isNow ? ' now' : ''}`}
                      onClick={() => setModal({ day: d, period: p })}
                      aria-label={
                        course
                          ? `${DAY_NAMES[d]}${rowLabel}：${courseText(course)}`
                          : `${DAY_NAMES[d]}${rowLabel}：空闲，点击排课`
                      }
                    >
                      {course ? (
                        <>
                          <span className="sc-cell-name">{course.name}</span>
                          {course.teacher ? (
                            <span className="sc-cell-meta">{course.teacher}</span>
                          ) : null}
                          {course.location ? (
                            <span className="sc-cell-meta">{course.location}</span>
                          ) : null}
                        </>
                      ) : (
                        <span className="sc-cell-empty">＋</span>
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>

      {/* 底部统计条 */}
      <div className="sc-stats">
        <div className="sc-stat">
          <span className="sc-stat-label">当前节次</span>
          <span className="sc-stat-value">
            {currentRow && todayIdx < settings.days
              ? currentRow.type === 'study'
                ? STUDY_ROWS[currentRow.period].label
                : `第 ${currentRow.period + 1} 节`
              : '—'}
          </span>
        </div>
        <div className="sc-stat">
          <span className="sc-stat-label">当前课程</span>
          <span className="sc-stat-value">{currentCourse?.name ?? '—'}</span>
        </div>
        <div className="sc-stat">
          <span className="sc-stat-label">课程库</span>
          <span className="sc-stat-value">{courses.length} 门</span>
        </div>
        <div className="sc-stat">
          <span className="sc-stat-label">本周课时</span>
          <span className="sc-stat-value">{filledSlots} 节</span>
        </div>
        <div className="sc-stat">
          <span className="sc-stat-label">今日课程</span>
          <span className="sc-stat-value">
            {todayIdx < settings.days ? `${todayCourses} 节` : '—'}
          </span>
        </div>
      </div>

      {modal === 'settings' && (
        <SettingsModal
          settings={settings}
          onSave={saveSettings}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'library' && (
        <LibraryModal
          courses={courses}
          onChange={changeCourses}
          onClose={() => setModal(null)}
        />
      )}
      {modal && typeof modal === 'object' && (
        <CellPickerModal
          courses={courses}
          currentId={cells[cellKey(modal.day, modal.period)]}
          onPick={(id) => pickCourse(modal.day, modal.period, id)}
          onClear={() => clearCell(modal.day, modal.period)}
          onClose={() => setModal(null)}
        />
      )}
    </main>
  )
}

export default Schedule
