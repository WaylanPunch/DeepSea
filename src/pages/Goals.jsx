import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import Composer from '../components/Composer.jsx'
import TaskItem from '../components/TaskItem.jsx'
import { loadJSON, saveJSON } from '../lib/data.js'
import { logActivity } from '../lib/activity.js'
import { createMessage } from '../lib/message.js'
import { useToast } from '../components/Toast.jsx'

const GOALS_KEY = 'deepsea.goals.v1'
const TODOS_KEY = 'task-index.todos.v1'
const TODOS_EVENT = 'deepsea:todos-changed'

const TODO_FILTERS = { all: '全部', active: '进行中', done: '已完成' }

const PERIODS = [
  { key: 'month', label: '月度目标', en: 'MONTHLY' },
  { key: 'quarter', label: '季度目标', en: 'QUARTERLY' },
  { key: 'year', label: '年度目标', en: 'YEARLY' },
]

const uid = () => crypto.randomUUID()

/* 关键结果进度：任务联动 = 已完成关联任务占比；手动 = 0–100 */
function krProgress(kr, todoMap) {
  if (kr.mode === 'manual') return Math.min(100, Math.max(0, Number(kr.value) || 0))
  const linked = (kr.taskIds || []).map((id) => todoMap.get(id)).filter(Boolean)
  if (!linked.length) return 0
  return Math.round((linked.filter((t) => t.done).length / linked.length) * 100)
}

/* 目标进度 = 各关键结果均值 */
function goalProgress(goal, todoMap) {
  if (!goal.krs.length) return 0
  const total = goal.krs.reduce((sum, kr) => sum + krProgress(kr, todoMap), 0)
  return Math.round(total / goal.krs.length)
}

/* ---------- 单条关键结果 ---------- */
function KrRow({ kr, index, todoMap, todos, onPatch, onRemove }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(kr.text)
  const [pickerOpen, setPickerOpen] = useState(false)

  const pct = krProgress(kr, todoMap)
  const linkedTodos = (kr.taskIds || [])
    .map((id) => todoMap.get(id))
    .filter(Boolean)
  const doneCount = linkedTodos.filter((t) => t.done).length
  const missingCount = (kr.taskIds || []).length - linkedTodos.length

  const commitEdit = () => {
    const text = draft.trim()
    if (text) onPatch({ text })
    setEditing(false)
  }

  const toggleTask = (taskId) => {
    const set = new Set(kr.taskIds || [])
    if (set.has(taskId)) set.delete(taskId)
    else set.add(taskId)
    onPatch({ taskIds: [...set] })
  }

  return (
    <li className="gm-kr">
      <div className="gm-kr-main">
        <span className="gm-kr-index">KR{index + 1}</span>

        {editing ? (
          <input
            className="gm-kr-edit"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitEdit()
              if (e.key === 'Escape') setEditing(false)
            }}
          />
        ) : (
          <span className="gm-kr-text">{kr.text}</span>
        )}

        <span className="gm-kr-seg">
          <button
            type="button"
            className={kr.mode === 'tasks' ? 'on' : ''}
            onClick={() => onPatch({ mode: 'tasks' })}
          >
            任务联动
          </button>
          <button
            type="button"
            className={kr.mode === 'manual' ? 'on' : ''}
            onClick={() => onPatch({ mode: 'manual', value: kr.value ?? 0 })}
          >
            手动
          </button>
        </span>

        <span className="gm-kr-pct">{pct}%</span>

        <span className="gm-kr-actions">
          <button
            type="button"
            className="gm-icon-btn"
            title="编辑关键结果"
            onClick={() => {
              setDraft(kr.text)
              setEditing(true)
            }}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M11 2.5l2.5 2.5L5 13.5H2.5V11L11 2.5z"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
          </button>
          <button
            type="button"
            className="gm-icon-btn"
            title="删除关键结果"
            onClick={onRemove}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3 4h10M6.5 4V2.5h3V4M4 4l.6 9.5h6.8L12 4"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
          </button>
        </span>
      </div>

      <div className="gm-kr-track">
        <span style={{ width: `${pct}%` }} />
      </div>

      {kr.mode === 'tasks' ? (
        <div className="gm-kr-link">
          <button
            type="button"
            className={`gm-link-btn${pickerOpen ? ' on' : ''}`}
            onClick={() => setPickerOpen((v) => !v)}
          >
            {pickerOpen ? '收起任务列表' : `关联任务 — ${doneCount}/${linkedTodos.length} 项完成`}
            <span className="gm-link-caret" aria-hidden="true">
              {pickerOpen ? '×' : '+'}
            </span>
          </button>

          <AnimatePresence initial={false}>
            {pickerOpen && (
              <motion.div
                className="gm-picker"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="gm-picker-inner">
                  {todos.length === 0 ? (
                    <p className="gm-picker-empty">
                      任务清单还是空的，先去右侧
                      <a href="#/goals"> 添加任务</a>
                    </p>
                  ) : (
                    <>
                      {todos.map((t) => (
                        <label
                          key={t.id}
                          className={`gm-pick${t.done ? ' done' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={(kr.taskIds || []).includes(t.id)}
                            onChange={() => toggleTask(t.id)}
                          />
                          <span className="gm-pick-box" aria-hidden="true" />
                          <span className="gm-pick-text">{t.text}</span>
                          {t.done && <span className="gm-pick-tag">已完成</span>}
                        </label>
                      ))}
                      {missingCount > 0 && (
                        <p className="gm-picker-note">
                          {missingCount} 个关联任务已从清单中删除，自动不计入进度
                        </p>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        <div className="gm-manual">
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            value={kr.value ?? 0}
            aria-label="手动进度"
            onChange={(e) => onPatch({ value: Number(e.target.value) })}
          />
          <span className="gm-manual-value">{kr.value ?? 0}%</span>
        </div>
      )}
    </li>
  )
}

/* ---------- 单个目标卡片 ---------- */
function GoalCard({ goal, index, todoMap, todos, onPatch, onRemove, onAddKr, onPatchKr, onRemoveKr }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(goal.title)
  const [krText, setKrText] = useState('')

  const pct = goalProgress(goal, todoMap)
  const done = goal.krs.length > 0 && goal.krs.every((kr) => krProgress(kr, todoMap) === 100)

  const commitTitle = () => {
    const title = draft.trim()
    if (title) onPatch({ title })
    setEditing(false)
  }

  const submitKr = (e) => {
    e.preventDefault()
    const text = krText.trim()
    if (!text) {
      toast.error('请先填写关键结果')
      return
    }
    onAddKr(text)
    setKrText('')
    toast.success('关键结果已添加')
  }

  return (
    <motion.article
      layout
      className={`gm-card${done ? ' is-done' : ''}`}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -24, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 32 }}
    >
      <header className="gm-card-head">
        <span className="gm-card-num">{String(index + 1).padStart(2, '0')}</span>
        {editing ? (
          <input
            className="gm-title-edit"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle()
              if (e.key === 'Escape') setEditing(false)
            }}
          />
        ) : (
          <h3 className="gm-card-title">{goal.title}</h3>
        )}
        <span className="gm-card-actions">
          {done && <span className="gm-badge">已达成 ACHIEVED</span>}
          <button
            type="button"
            className="gm-icon-btn"
            title="编辑目标"
            onClick={() => {
              setDraft(goal.title)
              setEditing(true)
            }}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M11 2.5l2.5 2.5L5 13.5H2.5V11L11 2.5z"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
          </button>
          <button
            type="button"
            className="gm-icon-btn gm-icon-danger"
            title="删除目标"
            onClick={onRemove}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3 4h10M6.5 4V2.5h3V4M4 4l.6 9.5h6.8L12 4"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
          </button>
        </span>
      </header>

      <div className="gm-progress">
        <div className="gm-bar">
          <motion.span
            animate={{ width: `${pct}%` }}
            transition={{ type: 'spring', stiffness: 120, damping: 24 }}
          />
        </div>
        <span className="gm-pct">{pct}%</span>
      </div>

      {goal.krs.length > 0 ? (
        <ul className="gm-krs">
          {goal.krs.map((kr, i) => (
            <KrRow
              key={kr.id}
              kr={kr}
              index={i}
              todoMap={todoMap}
              todos={todos}
              onPatch={(patch) => onPatchKr(kr.id, patch)}
              onRemove={() => onRemoveKr(kr.id)}
            />
          ))}
        </ul>
      ) : (
        <p className="gm-no-kr">还没有关键结果 — 用可衡量的结果拆解这个目标</p>
      )}

      <form className="gm-kr-add" onSubmit={submitKr}>
        <span className="gm-kr-add-tag">+ KR</span>
        <input
          value={krText}
          onChange={(e) => setKrText(e.target.value)}
          placeholder="添加关键结果，回车确认"
          maxLength={120}
        />
      </form>
    </motion.article>
  )
}

/* ---------- 页面 ---------- */
function Goals() {
  const toast = useToast()
  const [goals, setGoals] = useState([])
  const [todos, setTodos] = useState([])
  const goalsRef = useRef(goals)
  goalsRef.current = goals
  const [period, setPeriod] = useState('month')
  const [goalText, setGoalText] = useState('')
  const goalInputRef = useRef(null)
  const [loaded, setLoaded] = useState(false)

  // 挂载时从服务端拉取目标与任务（未登录则为空）
  useEffect(() => {
    let cancelled = false
    Promise.all([loadJSON(GOALS_KEY, []), loadJSON(TODOS_KEY, [])])
      .then(([g, t]) => {
        if (cancelled) return
        setGoals(Array.isArray(g) ? g : [])
        setTodos(Array.isArray(t) ? t : [])
        setLoaded(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // 首次拉取完成前不写库，避免初始空数组把服务端已有数据覆盖掉
  useEffect(() => {
    if (loaded) saveJSON(GOALS_KEY, goals)
  }, [goals, loaded])

  // 标记本次 todos 更新来自事件同步，避免广播-同步形成无限循环
  const syncingRef = useRef(false)

  // 任务数据变更时保存并广播（同步触发的更新除外）
  useEffect(() => {
    if (!loaded) return
    if (syncingRef.current) {
      syncingRef.current = false
      return
    }
    saveJSON(TODOS_KEY, todos)
    window.dispatchEvent(new Event(TODOS_EVENT))
  }, [todos, loaded])

  // 其他页面改动任务时同步刷新
  useEffect(() => {
    const sync = () => {
      syncingRef.current = true
      loadJSON(TODOS_KEY, [])
        .then((t) => setTodos(Array.isArray(t) ? t : []))
        .catch(() => {})
    }
    window.addEventListener(TODOS_EVENT, sync)
    return () => window.removeEventListener(TODOS_EVENT, sync)
  }, [])

  const todoMap = useMemo(() => new Map(todos.map((t) => [t.id, t])), [todos])

  // 任务 → 所属目标标题，用于在任务行上直接标出归属
  const todoGoalMap = useMemo(() => {
    const map = new Map()
    goals.forEach((g) =>
      (g.krs || []).forEach((kr) =>
        (kr.taskIds || []).forEach((id) => {
          const titles = map.get(id) || []
          if (!titles.includes(g.title)) titles.push(g.title)
          map.set(id, titles)
        }),
      ),
    )
    return map
  }, [goals])

  const periodGoals = useMemo(
    () => goals.filter((g) => g.period === period),
    [goals, period],
  )

  const stats = useMemo(() => {
    if (!periodGoals.length) return { count: 0, avg: 0, done: 0 }
    const pcts = periodGoals.map((g) => goalProgress(g, todoMap))
    return {
      count: periodGoals.length,
      avg: Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length),
      done: periodGoals.filter(
        (g) => g.krs.length > 0 && g.krs.every((kr) => krProgress(kr, todoMap) === 100),
      ).length,
    }
  }, [periodGoals, todoMap])

  const addGoal = (e) => {
    e.preventDefault()
    const title = goalText.trim()
    if (!title) {
      toast.error('请先填写目标标题')
      return
    }
    setGoals((prev) => [
      ...prev,
      { id: uid(), period, title, created: Date.now(), krs: [] },
    ])
    setGoalText('')
    logActivity('goal_add', title)
    toast.success('目标已添加')
  }

  const patchGoal = (id, patch) =>
    setGoals((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))

  const removeGoal = (id) =>
    setGoals((prev) => prev.filter((g) => g.id !== id))

  const addKr = (goalId, text) =>
    setGoals((prev) =>
      prev.map((g) =>
        g.id === goalId
          ? {
              ...g,
              krs: [
                ...g.krs,
                { id: uid(), text, mode: 'tasks', taskIds: [], value: 0 },
              ],
            }
          : g,
      ),
    )

  const patchKr = (goalId, krId, patch) =>
    setGoals((prev) => {
      const next = prev.map((g) =>
        g.id === goalId
          ? {
              ...g,
              krs: g.krs.map((kr) => (kr.id === krId ? { ...kr, ...patch } : kr)),
            }
          : g,
      )
      // 检测目标达成（手动 KR 调到 100% 等场景）
      const todoMap = new Map(todos.map((t) => [t.id, t]))
      for (let i = 0; i < next.length; i++) {
        const g = next[i]
        if (g.id !== goalId || !g.krs?.length) continue
        const wasDone = prev[i].krs.every((kr) => krProgress(kr, todoMap) === 100)
        const isDone = g.krs.every((kr) => krProgress(kr, todoMap) === 100)
        if (!wasDone && isDone) {
          createMessage({
            title: `🎉 恭喜！目标「${g.title}」已达成 100%`,
            content: '太棒了！你完成了这个目标的全部关键结果，继续保持！',
            type: 'task',
          })
        }
      }
      return next
    })

  const removeKr = (goalId, krId) =>
    setGoals((prev) =>
      prev.map((g) =>
        g.id === goalId ? { ...g, krs: g.krs.filter((kr) => kr.id !== krId) } : g,
      ),
    )

  /* ---------- 任务清单功能 ---------- */
  const [todoFilter, setTodoFilter] = useState('all')

  const todoCounts = useMemo(() => {
    const done = todos.filter((t) => t.done).length
    return { all: todos.length, active: todos.length - done, done }
  }, [todos])

  const visibleTodos = useMemo(() => {
    if (todoFilter === 'active') return todos.filter((t) => !t.done)
    if (todoFilter === 'done') return todos.filter((t) => t.done)
    return todos
  }, [todos, todoFilter])

  const addTodo = (text) => {
    const trimmed = text.trim()
    if (!trimmed) return
    setTodos((prev) => [
      { id: crypto.randomUUID(), text: trimmed, done: false },
      ...prev,
    ])
    logActivity('task_add', trimmed)
  }

  const toggleTodo = (id) => {
    const target = todos.find((t) => t.id === id)
    if (target && !target.done) logActivity('task_done', target.text)
    setTodos((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
      // 检测目标从「未达成」变为「达成」
      const todoMap = new Map(next.map((t) => [t.id, t]))
      const currentGoals = goalsRef.current
      for (const goal of currentGoals) {
        if (!goal.krs?.length) continue
        const wasDone =
          goal.krs.every((kr) => krProgress(kr, new Map(prev.map((t) => [t.id, t]))) === 100)
        const isDone = goal.krs.every((kr) => krProgress(kr, todoMap) === 100)
        if (!wasDone && isDone) {
          createMessage({
            title: `🎉 恭喜！目标「${goal.title}」已达成 100%`,
            content: '太棒了！你完成了这个目标的全部关键结果，继续保持！',
            type: 'task',
          })
        }
      }
      return next
    })
  }

  const removeTodo = (id) => setTodos((prev) => prev.filter((t) => t.id !== id))

  const editTodo = (id, text) => {
    const trimmed = text.trim()
    if (!trimmed) return
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, text: trimmed } : t)))
  }

  const clearDone = () => setTodos((prev) => prev.filter((t) => !t.done))

  const activePeriod = PERIODS.find((p) => p.key === period)

  const goalTitleFor = (todoId) => {
    const titles = todoGoalMap.get(todoId)
    if (!titles || !titles.length) return ''
    return titles.length > 1 ? `${titles[0]} +${titles.length - 1}` : titles[0]
  }

  return (
    <div className="gm">
      <div className="gm-main">
        <header className="gm-head">
          <p className="gm-caption">目标管理 / GOALS</p>
          <h1 className="gm-title">
            目标管理<span className="accent">。</span>
          </h1>
          <p className="gm-sub">
            设定月度、季度与年度目标，用关键结果（KR）拆解为可衡量的进度。
          </p>
          <p className="gm-sub">
            关键结果可与右侧任务清单联动 —— 勾选完成的任务，会自动推进对应目标。
          </p>
        </header>

        <div className="gm-tabs" role="tablist" aria-label="目标周期">
          {PERIODS.map((p) => {
            const n = goals.filter((g) => g.period === p.key).length
            return (
              <button
                key={p.key}
                role="tab"
                aria-selected={period === p.key}
                className={`gm-tab${period === p.key ? ' on' : ''}`}
                onClick={() => setPeriod(p.key)}
              >
                <span className="gm-tab-label">{p.label}</span>
                <span className="gm-tab-en">{p.en}</span>
                <span className="gm-tab-count">{n}</span>
              </button>
            )
          })}
        </div>

        <div className="gm-stats">
          <div className="gm-stat">
            <span className="gm-stat-num">{stats.count}</span>
            <span className="gm-stat-label">本周期目标</span>
          </div>
          <div className="gm-stat">
            <span className="gm-stat-num">{stats.avg}%</span>
            <span className="gm-stat-label">平均完成度</span>
            <span className="gm-stat-bar" aria-hidden="true">
              <span style={{ width: `${stats.avg}%` }} />
            </span>
          </div>
          <div className="gm-stat">
            <span className="gm-stat-num">{stats.done}</span>
            <span className="gm-stat-label">已达成</span>
          </div>
        </div>

        <form className="gm-add" onSubmit={addGoal}>
          <span className="gm-add-tag">{activePeriod.en}</span>
          <input
            ref={goalInputRef}
            value={goalText}
            onChange={(e) => setGoalText(e.target.value)}
            placeholder={`设定一个${activePeriod.label}…`}
            maxLength={80}
          />
          <button type="submit">
            新建目标
            <span className="gm-add-enter" aria-hidden="true">↵</span>
          </button>
        </form>

        {periodGoals.length === 0 ? (
          <button
            type="button"
            className="gm-empty"
            onClick={() => goalInputRef.current?.focus()}
          >
            <span className="gm-empty-num">0</span>
            <span className="gm-empty-text">还没有{activePeriod.label}</span>
            <span className="gm-empty-hint">
              NO GOALS — 点击此处，在上方输入框写下第一个目标
            </span>
          </button>
        ) : (
          <div className="gm-list">
            <AnimatePresence initial={false}>
              {periodGoals.map((goal, i) => (
                <GoalCard
                  key={goal.id}
                  goal={goal}
                  index={i}
                  todoMap={todoMap}
                  todos={todos}
                  onPatch={(patch) => patchGoal(goal.id, patch)}
                  onRemove={() => removeGoal(goal.id)}
                  onAddKr={(text) => addKr(goal.id, text)}
                  onPatchKr={(krId, patch) => patchKr(goal.id, krId, patch)}
                  onRemoveKr={(krId) => removeKr(goal.id, krId)}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* ---------- 任务清单侧边栏 ---------- */}
      <aside className="gm-side">
        <div className="gm-todos-head">
          <p className="gm-caption">任务清单 / TODOS</p>
          <h2 className="gm-todos-title">
            今日待办<span className="accent">。</span>
          </h2>
          <p className="gm-sub">
            记录并管理日常事项，勾选完成可自动推进关联目标。
          </p>
        </div>

        <Composer onAdd={addTodo} />

        <div className="gm-todos-toolbar">
          <div className="gm-todos-filters" role="tablist" aria-label="任务筛选">
            {Object.entries(TODO_FILTERS).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={todoFilter === key}
                className={`gm-todos-filter${todoFilter === key ? ' on' : ''}`}
                onClick={() => setTodoFilter(key)}
              >
                {label}
                <span className="gm-todos-filter-count">{todoCounts[key]}</span>
              </button>
            ))}
          </div>
          {todoCounts.done > 0 && (
            <button className="gm-todos-clear" onClick={clearDone}>
              清除已完成 ×{todoCounts.done}
            </button>
          )}
        </div>

        {visibleTodos.length === 0 ? (
          <div className="gm-todos-empty">
            <span className="gm-todos-empty-num">0</span>
            <p className="gm-todos-empty-text">
              {todoFilter === 'done'
                ? '暂无已完成事项'
                : todoFilter === 'active'
                  ? '暂无进行中事项'
                  : '暂无待办'}
            </p>
            <span className="gm-todos-empty-hint">NO TODOS</span>
          </div>
        ) : (
          <ul className="gm-todos-list">
            <AnimatePresence initial={false}>
              {visibleTodos.map((todo, i) => (
                <motion.li
                  key={todo.id}
                  layout
                  className={`gm-todos-item${todo.done ? ' done' : ''}`}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -28, transition: { duration: 0.18 } }}
                  transition={{
                    type: 'spring',
                    stiffness: 500,
                    damping: 40,
                    mass: 1,
                  }}
                >
                  <TaskItem
                    todo={todo}
                    index={i}
                    goalTitle={goalTitleFor(todo.id)}
                    onToggle={toggleTodo}
                    onRemove={removeTodo}
                    onEdit={editTodo}
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </aside>
    </div>
  )
}

export default Goals
