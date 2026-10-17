import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import Rail from '../components/Rail.jsx'
import Composer from '../components/Composer.jsx'
import TaskItem from '../components/TaskItem.jsx'
import { scheduleSync } from '../lib/auth.js'
import { logActivity } from '../lib/activity.js'

const STORAGE_KEY = 'task-index.todos.v1'
const FILTERS = { all: '全部', active: '进行中', done: '已完成' }

function loadTodos() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

function Todos() {
  const [todos, setTodos] = useState(loadTodos)
  const [filter, setFilter] = useState('all')

  useEffect(() => {
    const raw = JSON.stringify(todos)
    localStorage.setItem(STORAGE_KEY, raw)
    // 广播任务变更，供目标管理页联动进度
    window.dispatchEvent(new Event('deepsea:todos-changed'))
    // 登录态下防抖同步到服务端
    scheduleSync(STORAGE_KEY, raw)
  }, [todos])

  const counts = useMemo(() => {
    const done = todos.filter((t) => t.done).length
    return { all: todos.length, active: todos.length - done, done }
  }, [todos])

  const visible = useMemo(() => {
    if (filter === 'active') return todos.filter((t) => !t.done)
    if (filter === 'done') return todos.filter((t) => t.done)
    return todos
  }, [todos, filter])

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
    setTodos((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    )
  }

  const removeTodo = (id) => setTodos((prev) => prev.filter((t) => t.id !== id))

  const editTodo = (id, text) => {
    const trimmed = text.trim()
    if (!trimmed) return
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, text: trimmed } : t)))
  }

  const clearDone = () => setTodos((prev) => prev.filter((t) => !t.done))

  return (
    <div className="shell">
      <Rail
        counts={counts}
        filter={filter}
        filters={FILTERS}
        onFilterChange={setFilter}
      />

      <main className="main">
        <header className="main-head">          
          <h1 className="gm-title">
            任务清单<span className="accent">。</span>
          </h1>
          <p className="gm-sub">
            记录并管理日常待办事项。勾选完成的任务会自动同步到目标管理的关键结果进度。
          </p>
        </header>

        <Composer onAdd={addTodo} />

        <div className="toolbar">
          <span className="toolbar-info">
            {FILTERS[filter]} — {String(visible.length).padStart(2, '0')} 项
          </span>
          {counts.done > 0 && (
            <button className="clear-done" onClick={clearDone}>
              清除已完成 ×{counts.done}
            </button>
          )}
        </div>

        {visible.length === 0 ? (
          <div className="empty">
            <span className="empty-num">00</span>
            <p className="empty-text">
              {filter === 'done'
                ? '还没有完成的事项'
                : filter === 'active'
                  ? '没有进行中的事项'
                  : '此刻无事，一身轻'}
            </p>
            <span className="empty-hint">NOTHING HERE — ADD ONE ABOVE</span>
          </div>
        ) : (
          <ul className="task-list">
            <AnimatePresence initial={false}>
              {visible.map((todo, i) => (
                <motion.li
                  key={todo.id}
                  layout
                  className={`task-item${todo.done ? ' done' : ''}`}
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
                    onToggle={toggleTodo}
                    onRemove={removeTodo}
                    onEdit={editTodo}
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </main>
    </div>
  )
}

export default Todos
