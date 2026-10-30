import { useState } from 'react'
import { useToast } from './Toast.jsx'

function Composer({ onAdd }) {
  const toast = useToast()
  const [text, setText] = useState('')

  const submit = (e) => {
    e.preventDefault()
    if (!text.trim()) {
      toast.error('请先输入事项内容')
      return
    }
    onAdd(text)
    setText('')
    toast.success('事项已添加')
  }

  return (
    <form className="composer" onSubmit={submit}>
      <input
        className="composer-input"
        type="text"
        value={text}
        maxLength={80}
        placeholder="添加新事项，按 Enter 确认"
        aria-label="新事项内容"
        onChange={(e) => setText(e.target.value)}
      />
      <button className="composer-btn" type="submit" aria-label="添加事项">
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 3v14M3 10h14"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="square"
          />
        </svg>
      </button>
    </form>
  )
}

export default Composer
