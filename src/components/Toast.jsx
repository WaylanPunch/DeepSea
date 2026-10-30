import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

/**
 * 全站统一的提交结果提示（Toast）。
 * 所有表单提交成功 / 失败都通过 useToast() 唤起，固定在页面顶部居中展示；
 * 登录成功会整页刷新，因此提供 queueToast() 先把提示暂存到 sessionStorage，
 * 刷新后由 ToastProvider 自动补发。
 */

const PENDING_KEY = 'deepsea.toast.pending'
const MAX_VISIBLE = 3

const ToastContext = createContext(null)

let seq = 0

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
      <path d="M3 8.5l3.2 3.2L13 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AlertIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
      <path d="M8 3.5v5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="8" cy="12.2" r="1.1" fill="currentColor" />
    </svg>
  )
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef(new Map())

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
  }, [])

  const show = useCallback(
    (message, type = 'success') => {
      if (!message) return
      const id = ++seq
      setToasts((list) => [...list, { id, message, type }].slice(-MAX_VISIBLE))
      const timer = setTimeout(() => dismiss(id), type === 'error' ? 4200 : 3000)
      timers.current.set(id, timer)
    },
    [dismiss],
  )

  const api = useMemo(
    () => ({
      show,
      success: (message) => show(message, 'success'),
      error: (message) => show(message, 'error'),
    }),
    [show],
  )

  // 补发跨页面刷新暂存的提示（如登录成功）
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(PENDING_KEY)
      if (raw) {
        sessionStorage.removeItem(PENDING_KEY)
        const { message, type } = JSON.parse(raw)
        show(message, type)
      }
    } catch {
      /* 忽略读取失败 */
    }
  }, [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-viewport">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast toast--${t.type}`}
            role={t.type === 'error' ? 'alert' : 'status'}
          >
            <span className="toast-icon" aria-hidden="true">
              {t.type === 'error' ? <AlertIcon /> : <CheckIcon />}
            </span>
            <span className="toast-msg">{t.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="关闭提示"
              onClick={() => dismiss(t.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

/** 页面内调用：toast.success('已保存') / toast.error('保存失败') */
export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast 必须在 ToastProvider 内使用')
  return ctx
}

/** 暂存一条提示，页面刷新后由 ToastProvider 自动展示 */
export function queueToast(message, type = 'success') {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ message, type }))
  } catch {
    /* 忽略写入失败 */
  }
}
