import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'

function TaskItem({ todo, index, goalTitle, onToggle, onRemove, onEdit }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(todo.text)
  const inputRef = useRef(null)

  useEffect(() => {
    if (editing && inputRef.current) {
      const input = inputRef.current
      input.focus()
      // 光标置于末尾，便于直接追加文字
      const len = input.value.length
      input.setSelectionRange(len, len)
    }
  }, [editing])

  const startEdit = () => {
    setDraft(todo.text)
    setEditing(true)
  }

  const save = () => {
    if (draft.trim() && draft.trim() !== todo.text) onEdit(todo.id, draft)
    setEditing(false)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') save()
    if (e.key === 'Escape') setEditing(false)
  }

  return (
    <>
      <span className="task-index">{String(index + 1).padStart(2, '0')}</span>
      <button
        className="task-check"
        onClick={() => onToggle(todo.id)}
        aria-pressed={todo.done}
        aria-label={todo.done ? '标记为未完成' : '标记为已完成'}
      >
        <svg viewBox="0 0 14 12" aria-hidden="true">
          <motion.path
            d="M1.5 6.5 5 10 12.5 1.5"
            initial={false}
            animate={{ pathLength: todo.done ? 1 : 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
          />
        </svg>
      </button>

      {editing ? (
        <input
          ref={inputRef}
          className="task-edit-input"
          value={draft}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={handleKeyDown}
          aria-label="编辑事项内容"
        />
      ) : (
        <span className="task-text" onDoubleClick={startEdit}>
          {todo.text}
        </span>
      )}

      {!editing && goalTitle && (
        <span className="task-goal" title={`关联目标：${goalTitle}`}>
          → {goalTitle}
        </span>
      )}

      {!editing && (
        <>
          <button
            className="task-edit"
            onClick={startEdit}
            aria-label="编辑事项"
            title="编辑（双击文字亦可）"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="miter"
              />
            </svg>
          </button>
          <button
            className="task-del"
            onClick={() => onRemove(todo.id)}
            aria-label="删除事项"
          >
            ×
          </button>
        </>
      )}
    </>
  )
}

export default TaskItem
