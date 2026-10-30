import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { motion } from 'motion/react'
import { authStore, clearAllData, logout, updateMe } from '../lib/auth.js'
import {
  ACTIVITY_LABELS,
  activeDayCount,
  buildHeatmap,
  countByType,
  currentStreak,
  loadActivity,
  loadActivityAsync,
  withinDays,
} from '../lib/activity.js'
import { loadJSON } from '../lib/data.js'

const GOALS_KEY = 'deepsea.goals.v1'
const TODOS_KEY = 'task-index.todos.v1'
const POMO_KEY = 'task-index.pomodoro.v1'

const MONTHS_EN = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
]

const SECTIONS = [
  {
    key: 'dashboard',
    label: '仪表盘',
    en: 'DASHBOARD',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="3.5" width="7" height="7" />
        <rect x="13.5" y="3.5" width="7" height="7" />
        <rect x="3.5" y="13.5" width="7" height="7" />
        <rect x="13.5" y="13.5" width="7" height="7" />
      </svg>
    ),
  },
  {
    key: 'activity',
    label: '工作记录',
    en: 'ACTIVITY',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M7 6h.01M7 12h.01M7 18h.01M11 6h10M11 12h10M11 18h10"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    key: 'settings',
    label: '账号设置',
    en: 'SETTINGS',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="3.2" />
        <path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8" />
      </svg>
    ),
  },
]

const TYPE_BARS = [
  { key: 'task_done', label: '完成任务' },
  { key: 'pomodoro', label: '完成专注' },
  { key: 'task_add', label: '新建任务' },
  { key: 'goal_add', label: '新建目标' },
]

/* ---------- 小工具 ---------- */

const pad2 = (n) => String(n).padStart(2, '0')

function fmtDateTime(t) {
  const d = new Date(t)
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(
    d.getHours(),
  )}:${pad2(d.getMinutes())}`
}

function fmtDay(t) {
  const d = new Date(t)
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`
}

function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** 今日番茄统计（跨天自动归零，与番茄页口径一致） */
function loadTodayPomo(parsed) {
  const empty = { focusDone: 0, breaks: 0 }
  if (!parsed) return empty
  return parsed.date === todayKey()
    ? { focusDone: parsed.focusDone ?? 0, breaks: parsed.breaks ?? 0 }
    : empty
}

/** 当前已达成的目标数（KR 全部 100%，口径与目标页一致） */
function achievedGoalsCount(goals, todos) {
  if (!Array.isArray(goals) || !Array.isArray(todos)) return 0
  const map = new Map(todos.map((t) => [t.id, t]))
  return goals.filter((g) =>
    Array.isArray(g.krs) && g.krs.length > 0 && g.krs.every((kr) => {
      if (kr.mode === 'manual') return Number(kr.value) >= 100
      const linked = (kr.taskIds || []).map((id) => map.get(id)).filter(Boolean)
      return linked.length > 0 && linked.every((t) => t.done)
    }),
  ).length
}

/** 依据真实数据派生徽章，规则全部可由活动记录与账户信息直接解释 */
function buildBadges(byType, all, user, achievedGoals) {
  const useDays = user
    ? Math.max(1, Math.floor((Date.now() - user.createdAt) / 86400000) + 1)
    : 0
  const badges = ['深海启程']
  if ((byType.pomodoro ?? 0) >= 1) badges.push('专注新手')
  if ((byType.pomodoro ?? 0) >= 50) badges.push('专注达人')
  if ((byType.task_done ?? 0) >= 10) badges.push('行动派')
  if (achievedGoals >= 1) badges.push('目标猎手')
  if (currentStreak(all) >= 7) badges.push('勤耕不辍')
  if (activeDayCount(all) >= 30 || useDays >= 30) badges.push('满月同行')
  return badges.slice(0, 4)
}

/** 头像选择后居中裁剪并压缩为 160px JPEG data URL */
function compressAvatar(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片解析失败'))
      img.onload = () => {
        const size = 160
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        const side = Math.min(img.width, img.height)
        ctx.drawImage(
          img,
          (img.width - side) / 2,
          (img.height - side) / 2,
          side,
          side,
          0,
          0,
          size,
          size,
        )
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

/* ---------- 头像 ---------- */

function Avatar({ user, size = 40 }) {
  const name = user?.displayName || user?.username || ''
  if (user?.avatar) {
    return (
      <img
        className="pf-avatar-img"
        src={user.avatar}
        alt={name}
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span className="pf-avatar-fallback" style={{ width: size, height: size }}>
      {name ? name[0].toUpperCase() : '—'}
    </span>
  )
}

/* ---------- 仪表盘 ---------- */

function Heatmap({ all }) {
  const scrollRef = useRef(null)
  const cells = useMemo(() => buildHeatmap(all, 27), [all])
  const weeks = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))

  // 窄屏下热力图可横向滚动，默认停在最近一周（最右端）
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [])

  const levelOf = (count) => (count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : 3)

  // 月份标签：每周首个有效日期进入新月时标注
  let lastMonth = -1
  const monthLabels = weeks.map((week) => {
    const first = week.find((c) => c.inRange)
    if (!first) return ''
    const m = Number(first.dateKey.slice(5, 7)) - 1
    if (m === lastMonth) return ''
    lastMonth = m
    return MONTHS_EN[m]
  })

  return (
    <div className="pf-heatmap" ref={scrollRef}>
      <div className="pf-heatmap-months">
        {monthLabels.map((label, i) => (
          <span key={i}>{label}</span>
        ))}
      </div>
      <div className="pf-heatmap-body">
        <div className="pf-heatmap-weekdays" aria-hidden="true">
          <span>M</span>
          <span>&nbsp;</span>
          <span>W</span>
          <span>&nbsp;</span>
          <span>F</span>
          <span>&nbsp;</span>
          <span>&nbsp;</span>
        </div>
        <div className="pf-heatmap-grid">
          {weeks.map((week, wi) => (
            <div className="pf-heatmap-week" key={wi}>
              {week.map((cell) => (
                <span
                  key={cell.dateKey}
                  className={`pf-cell l${levelOf(cell.count)}${cell.inRange ? '' : ' out'}`}
                  title={`${cell.dateKey} · ${cell.count} 次活动`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="pf-heatmap-legend">
        <span>少 LESS</span>
        <span className="pf-cell l0" />
        <span className="pf-cell l1" />
        <span className="pf-cell l2" />
        <span className="pf-cell l3" />
        <span>多 MORE</span>
      </div>
    </div>
  )
}

function Dashboard({ all, user, pomo, goals, todos }) {
  const [nowTs] = useState(() => Date.now())
  const today = loadTodayPomo(pomo)
  const achieved = useMemo(() => achievedGoalsCount(goals, todos), [goals, todos])
  const last30 = useMemo(() => withinDays(all, 30), [all])
  const byType30 = useMemo(() => countByType(last30), [last30])
  const total30 = last30.length
  const maxType = Math.max(1, ...TYPE_BARS.map((b) => byType30[b.key] ?? 0))
  const streak = useMemo(() => currentStreak(all), [all])
  const badges = useMemo(
    () => buildBadges(countByType(all), all, user, achieved),
    [all, user, achieved],
  )
  const useDays = user
    ? Math.max(1, Math.floor((nowTs - user.createdAt) / 86400000) + 1)
    : 0
  const displayName = user?.displayName || user?.username || '旅人'

  return (
    <>
      <header className="pf-head">
        <p className="pf-caption">仪表盘 / DASHBOARD</p>
        <h1 className="pf-title">
          你好，{displayName}
          <span className="accent">。</span>
        </h1>
        <p className="pf-sub">
          {user
            ? `这是你使用深海工作区的第 ${useDays} 天 · 累计活跃 ${activeDayCount(all)} 天。`
            : '游客模式 — 当前数据不会保存，登录后可记录并同步到账户。'}
        </p>
        {badges.length > 0 && (
          <div className="pf-badges">
            {badges.map((b) => (
              <span className="pf-badge" key={b}>
                # {b}
              </span>
            ))}
          </div>
        )}
      </header>

      <motion.section
        className="pf-card pf-heat-card"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 30 }}
      >
        <h2 className="pf-card-title">
          活跃天数 <span className="pf-card-en">ACTIVITY</span>
        </h2>
        {all.length === 0 ? (
          <p className="pf-card-empty">还没有工作记录 — 去完成一项任务或一轮专注吧</p>
        ) : (
          <Heatmap all={all} />
        )}
      </motion.section>

      <div className="pf-dash-grid">
        <motion.section
          className="pf-card pf-bars-card"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 30, delay: 0.05 }}
        >
          <h2 className="pf-card-title">
            近 30 天活动 <span className="pf-card-en">LAST 30 DAYS</span>
          </h2>
          <div className="pf-bars-total">
            <span className="pf-bars-num">{String(total30).padStart(2, '0')}</span>
            <span className="pf-bars-unit">次操作</span>
          </div>
          <ul className="pf-bars">
            {TYPE_BARS.map((bar) => {
              const count = byType30[bar.key] ?? 0
              return (
                <li className="pf-bar-row" key={bar.key}>
                  <span className="pf-bar-label">{bar.label}</span>
                  <span className="pf-bar-track">
                    <span
                      className={bar.key === 'pomodoro' ? 'calm' : ''}
                      style={{ width: `${(count / maxType) * 100}%` }}
                    />
                  </span>
                  <span className="pf-bar-count">{String(count).padStart(2, '0')}</span>
                </li>
              )
            })}
          </ul>
        </motion.section>

        <div className="pf-mini-col">
          <motion.section
            className="pf-card pf-mini"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 30, delay: 0.08 }}
          >
            <span className="pf-mini-num">{streak}</span>
            <span className="pf-mini-label">连续活跃 / STREAK（天）</span>
          </motion.section>
          <motion.section
            className="pf-card pf-mini"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 30, delay: 0.12 }}
          >
            <span className="pf-mini-num">{today.focusDone}</span>
            <span className="pf-mini-label">
              今日番茄 / FOCUS（轮） · 中断 {today.breaks}
            </span>
          </motion.section>
        </div>
      </div>
    </>
  )
}

/* ---------- 工作记录 ---------- */

const RANGES = [
  { key: '1', label: '今天', days: 1 },
  { key: '7', label: '近 7 天', days: 7 },
  { key: '30', label: '近 30 天', days: 30 },
]

const PAGE_SIZE = 10

function ActivityLog({ all }) {
  const [range, setRange] = useState(7)
  const [page, setPage] = useState(1)

  const rows = useMemo(() => withinDays(all, range), [all, range])
  const byType7 = useMemo(() => countByType(withinDays(all, 7)), [all])

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const [nowTs] = useState(() => Date.now())
  const rangeStart = nowTs - (range - 1) * 86400000
  const rangeText =
    range === 1 ? fmtDay(nowTs) : `${fmtDay(rangeStart)} — ${fmtDay(nowTs)}`

  const stats = [
    { num: byType7.task_done ?? 0, label: '完成任务' },
    { num: byType7.pomodoro ?? 0, label: '完成专注' },
    { num: byType7.goal_add ?? 0, label: '新建目标' },
  ]

  const onRangeChange = (days) => {
    setRange(days)
    setPage(1)
  }

  return (
    <>
      <header className="pf-head">
        <p className="pf-caption">工作记录 / ACTIVITY LOG</p>
        <h1 className="pf-title">
          工作记录<span className="accent">。</span>
        </h1>
        <p className="pf-sub">任务完成、新建目标与每一轮专注都会在此留痕，仅保留最近 800 条。</p>
      </header>

      <div className="pf-stats">
        {stats.map((s, i) => (
          <div className="pf-stat" key={s.label}>
            <span className="pf-stat-num">{String(s.num).padStart(2, '0')}</span>
            <span className="pf-stat-label">
              近 7 天{s.label} · {['TASKS', 'FOCUS', 'GOALS'][i]}
            </span>
          </div>
        ))}
      </div>

      <div className="pf-log-toolbar">
        <div className="pf-tabs" role="tablist" aria-label="时间范围">
          {RANGES.map((r) => (
            <button
              key={r.key}
              role="tab"
              aria-selected={range === r.days}
              className={`pf-tab${range === r.days ? ' on' : ''}`}
              onClick={() => onRangeChange(r.days)}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="pf-log-range">{rangeText}</span>
      </div>

      {rows.length === 0 ? (
        <div className="pf-empty">
          <span className="pf-empty-num">00</span>
          <p className="pf-empty-text">这段时间还没有工作记录</p>
          <span className="pf-empty-hint">NO ACTIVITY IN THIS RANGE</span>
        </div>
      ) : (
        <div className="pf-table-card">
          <table className="pf-table">
            <thead>
              <tr>
                <th className="col-time">时间</th>
                <th className="col-type">类型</th>
                <th>使用记录</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((item, i) => (
                <tr key={`${item.t}-${i}`}>
                  <td className="col-time">{fmtDateTime(item.t)}</td>
                  <td className="col-type">
                    <span className={`pf-type-tag t-${item.type}`}>
                      {ACTIVITY_LABELS[item.type] ?? item.type}
                    </span>
                  </td>
                  <td className="col-text">{item.text || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {totalPages > 1 && (
            <div className="pf-pager">
              <button
                type="button"
                className="pf-page-btn"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </button>
              <span className="pf-page-info">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                className="pf-page-btn"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                下一页
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/* ---------- 账号设置 ---------- */

function Row({ label, hint, children }) {
  return (
    <div className="pf-row">
      <div className="pf-row-info">
        <span className="pf-row-label">{label}</span>
        {hint && <span className="pf-row-hint">{hint}</span>}
      </div>
      <div className="pf-row-side">{children}</div>
    </div>
  )
}

function EditActions({ onSave, onCancel, busy, saveText = '保存' }) {
  return (
    <span className="pf-edit-actions">
      <button className="pf-btn pf-btn-primary" type="button" onClick={onSave} disabled={busy}>
        {busy ? '…' : saveText}
      </button>
      <button className="pf-btn" type="button" onClick={onCancel} disabled={busy}>
        取消
      </button>
    </span>
  )
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M11 2.5l2.5 2.5L5 13.5H2.5V11L11 2.5z"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  )
}

function AvatarRow({ user }) {
  const fileRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pick = () => fileRef.current?.click()
  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setError('图片需小于 2 MB')
      return
    }
    setBusy(true)
    setError('')
    try {
      const dataUrl = await compressAvatar(file)
      await updateMe({ avatar: dataUrl })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row label="头像" hint="JPG 或 PNG（最大 2 MB，自动压缩为 160px）">
      {error && <span className="pf-row-error">{error}</span>}
      <Avatar user={user} size={48} />
      <button className="pf-btn" type="button" onClick={pick} disabled={busy}>
        {busy ? '处理中…' : '更换'}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={handleFile}
      />
    </Row>
  )
}

function NicknameRow({ user }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const start = () => {
    setValue(user.displayName || '')
    setError('')
    setEditing(true)
  }

  const save = async () => {
    const name = value.trim()
    if (!name || name.length > 20) {
      setError('昵称长度需为 1–20 个字符')
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateMe({ displayName: name })
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row label="昵称" hint="您的个人资料名称">
      {editing ? (
        <span className="pf-inline-edit">
          <input
            className="pf-input"
            value={value}
            maxLength={20}
            autoFocus
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') setEditing(false)
            }}
            placeholder="输入昵称"
          />
          <EditActions onSave={save} onCancel={() => setEditing(false)} busy={busy} />
        </span>
      ) : (
        <>
          {error && <span className="pf-row-error">{error}</span>}
          <span className="pf-row-value">{user.displayName || '未设置'}</span>
          <button className="pf-icon-btn" type="button" onClick={start} title="编辑昵称">
            <PencilIcon />
          </button>
        </>
      )}
    </Row>
  )
}

function EmailRow({ user }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const start = () => {
    setValue(user.email || '')
    setError('')
    setEditing(true)
  }

  const save = async () => {
    const email = value.trim()
    setBusy(true)
    setError('')
    try {
      // 空字符串 = 解绑邮箱（后端语义）
      await updateMe({ email })
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row label="邮箱" hint="可用于登录；留空保存即可解绑">
      {editing ? (
        <span className="pf-inline-edit">
          <input
            className="pf-input"
            type="email"
            value={value}
            autoFocus
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') setEditing(false)
            }}
            placeholder="you@example.com（留空解绑）"
          />
          <EditActions onSave={save} onCancel={() => setEditing(false)} busy={busy} />
        </span>
      ) : (
        <>
          {error && <span className="pf-row-error">{error}</span>}
          <span className="pf-row-value">{user.email || '未绑定'}</span>
          <button className="pf-btn" type="button" onClick={start}>
            {user.email ? '换绑' : '去绑定'}
          </button>
        </>
      )}
    </Row>
  )
}

function PasswordRow() {
  const [editing, setEditing] = useState(false)
  const [oldPassword, setOld] = useState('')
  const [newPassword, setNew] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const reset = () => {
    setEditing(false)
    setOld('')
    setNew('')
    setConfirm('')
    setError('')
    setDone(false)
  }

  const save = async () => {
    if (newPassword.length < 6 || newPassword.length > 64) {
      setError('新密码长度需为 6–64 位')
      return
    }
    if (newPassword !== confirm) {
      setError('两次输入的新密码不一致')
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateMe({ oldPassword, newPassword })
      reset()
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row label="密码" hint="建议定期更换，6–64 位">
      {editing ? (
        <span className="pf-pw-edit">
          <input
            className="pf-input"
            type="password"
            value={oldPassword}
            autoFocus
            onChange={(e) => setOld(e.target.value)}
            placeholder="当前密码"
            autoComplete="current-password"
          />
          <input
            className="pf-input"
            type="password"
            value={newPassword}
            onChange={(e) => setNew(e.target.value)}
            placeholder="新密码（6–64 位）"
            autoComplete="new-password"
          />
          <input
            className="pf-input"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            placeholder="确认新密码"
            autoComplete="new-password"
          />
          {error && <span className="pf-row-error">{error}</span>}
          <EditActions onSave={save} onCancel={reset} busy={busy} saveText="确认修改" />
        </span>
      ) : (
        <>
          {done && <span className="pf-row-ok">密码已更新</span>}
          <span className="pf-row-value">••••••••</span>
          <button className="pf-btn" type="button" onClick={() => setEditing(true)}>
            修改
          </button>
        </>
      )}
    </Row>
  )
}

function ClearDataModal({ onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Esc 关闭（清除过程中不允许误触关闭）
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      await clearAllData()
      // 数据已清空，整页刷新让所有视图回到空状态（登录态保留）
      location.reload()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div
      className="sc-overlay"
      onClick={busy ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-label="清除数据确认"
    >
      <div className="sc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sc-modal-head">
          <span className="sc-modal-title">清除数据</span>
          <button
            className="sc-modal-close"
            onClick={onClose}
            disabled={busy}
            aria-label="关闭"
          >
            ×
          </button>
        </div>
        <div className="sc-modal-body">
          <p className="pf-clear-warn">此操作将永久删除你账户下的全部使用数据，且不可恢复。</p>
          <ul className="pf-clear-list">
            <li>目标、关键结果与任务清单</li>
            <li>番茄钟统计</li>
            <li>课程表</li>
            <li>行程表</li>
            <li>闪卡与复习进度</li>
            <li>笔记速记</li>
            <li>工作记录与活跃天数</li>
          </ul>
          <p className="pf-clear-note">
            个人资料与账号信息（头像、昵称、邮箱、密码）不受影响。
          </p>
          {error && <p className="pf-row-error">{error}</p>}
          <div className="sc-modal-actions">
            <button className="pf-btn" type="button" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button
              className="pf-btn pf-btn-danger"
              type="button"
              onClick={confirm}
              disabled={busy}
            >
              {busy ? '清除中…' : '确认清除'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Settings({ user, onLogout }) {
  const [confirmClear, setConfirmClear] = useState(false)

  if (!user) {
    return (
      <>
        <header className="pf-head">
          <p className="pf-caption">账号设置 / SETTINGS</p>
          <h1 className="pf-title">
            账号设置<span className="accent">。</span>
          </h1>
          <p className="pf-sub">登录后可修改昵称、头像、邮箱与密码，数据将在各设备间同步。</p>
        </header>
        <div className="pf-card pf-guest">
          <p className="pf-guest-text">你当前以游客身份使用，任务与记录不会被保存，刷新后即丢失。</p>
          <a className="pf-btn pf-btn-primary pf-guest-btn" href="#/login">
            登录 / 注册
          </a>
          <p className="pf-guest-note">登录后数据将保存在账户中，并在各设备间同步。</p>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="pf-head">
        <p className="pf-caption">账号设置 / SETTINGS</p>
        <h1 className="pf-title">
          账号设置<span className="accent">。</span>
        </h1>
        <p className="pf-sub">查看并更新你的账号信息。</p>
      </header>

      <h2 className="pf-group-title">个人信息 / PROFILE</h2>
      <div className="pf-card pf-group">
        <AvatarRow user={user} />
        <NicknameRow user={user} />
      </div>

      <h2 className="pf-group-title">账号操作 / ACCOUNT</h2>
      <div className="pf-card pf-group">
        <Row label="账户名" hint="注册后不可修改">
          <span className="pf-row-value">{user.username}</span>
        </Row>
        <EmailRow user={user} />
        <PasswordRow />
        <Row label="退出当前账号">
          <button className="pf-btn pf-btn-danger" type="button" onClick={onLogout}>
            退出登录
          </button>
        </Row>
      </div>

      <h2 className="pf-group-title">隐私 / PRIVACY</h2>
      <div className="pf-card pf-group">
        <Row label="清除数据" hint="删除账户下的任务、目标、番茄、课程表、行程与工作记录">
          <button
            className="pf-btn pf-btn-danger"
            type="button"
            onClick={() => setConfirmClear(true)}
          >
            清除数据
          </button>
        </Row>
      </div>

      {confirmClear && <ClearDataModal onClose={() => setConfirmClear(false)} />}
    </>
  )
}

/* ---------- 页面骨架：左侧子导航 + 右侧内容 ---------- */

export default function Profile() {
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)
  // 支持从导航下拉菜单深链到指定子模块（仪表盘 / 工作记录 / 账号设置）
  const [section, setSection] = useState(() => {
    const target = sessionStorage.getItem('deepsea.profile.section')
    sessionStorage.removeItem('deepsea.profile.section')
    return target === 'dashboard' || target === 'activity' || target === 'settings'
      ? target
      : 'dashboard'
  })

  // 仪表盘与记录以服务端为真实来源（未登录则全部为空）；
  // 资料更新由 authStore 订阅自动驱动重渲染，无需额外刷新标记
  const [all, setAll] = useState([])
  const [pomo, setPomo] = useState(null)
  const [goals, setGoals] = useState([])
  const [todos, setTodos] = useState([])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      loadActivityAsync(),
      loadJSON(POMO_KEY, null),
      loadJSON(GOALS_KEY, []),
      loadJSON(TODOS_KEY, []),
    ])
      .then(([, p, g, t]) => {
        if (cancelled) return
        setAll(loadActivity())
        setPomo(p)
        setGoals(Array.isArray(g) ? g : [])
        setTodos(Array.isArray(t) ? t : [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const handleLogout = async () => {
    await logout()
    location.hash = '#/'
    location.reload()
  }

  const active = SECTIONS.find((s) => s.key === section)
  const displayName = user?.displayName || user?.username || ''

  return (
    <div className="pf-shell">
      <aside className="pf-rail">
        {/* <div className="pf-rail-brand"> */}
          {/* <span className="brand-mark" /> */}
          <span className="gm-caption">个人中心 / PROFILE</span>
        {/* </div> */}

        <nav className="pf-rail-nav" aria-label="个人中心导航">
          {SECTIONS.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`pf-rail-link${section === s.key ? ' on' : ''}`}
              aria-pressed={section === s.key}
              onClick={() => setSection(s.key)}
            >
              <span className="pf-rail-icon">{s.icon}</span>
              <span className="pf-rail-label">{s.label}</span>
              <span className="pf-rail-en">{s.en}</span>
            </button>
          ))}
        </nav>

        <div className="pf-rail-user">
          <Avatar user={user} size={34} />
          <div className="pf-rail-meta">
            <span className="pf-rail-name">{user ? displayName : '游客'}</span>
            <span className="pf-rail-sub">
              {user ? user.email || user.username : 'GUEST · 不保存数据'}
            </span>
          </div>
        </div>
      </aside>

      <main className="pf-main" key={active.key}>
        {section === 'dashboard' && (
          <Dashboard all={all} user={user} pomo={pomo} goals={goals} todos={todos} />
        )}
        {section === 'activity' && <ActivityLog all={all} />}
        {section === 'settings' && (
          <Settings user={user} onLogout={handleLogout} />
        )}
      </main>
    </div>
  )
}
