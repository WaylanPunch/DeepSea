import { useEffect, useState } from 'react'
import { fetchUpdateLogs } from '../lib/message.js'

/** 把通知的 content 按行拆成条目，去掉空行 */
function splitItems(content) {
  return String(content || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 时间戳格式化为 YYYY-MM-DD */
function fmtDate(ts) {
  if (!ts) return ''
  const d = new Date(Number(ts))
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 更新日志页：从 notifications 表 type=updates 读取，新版本置顶 */
export default function UpdateLog() {
  const [releases, setReleases] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const body = await fetchUpdateLogs()
        if (cancelled) return
        const list = (body.items || []).map((it) => ({
          version: it.title,
          date: fmtDate(it.created_at),
          items: splitItems(it.content),
        }))
        setReleases(list)
      } catch (err) {
        if (!cancelled) setError(err.message || '加载失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="doc-page">
      <header className="gm-head">
        <p className="gm-caption">更新日志 / UPDATE LOG</p>
        <h1 className="gm-title">
          更新日志<span className="accent">。</span>
        </h1>
        <p className="gm-sub">深海工作区的每一次迭代记录，新功能与重要改进都会在这里留档。</p>
      </header>

      <div className="doc-releases">
        {loading ? (
          <p className="msg-empty">加载中…</p>
        ) : error ? (
          <p className="msg-empty">{error}</p>
        ) : releases.length === 0 ? (
          <p className="msg-empty">暂无更新日志</p>
        ) : (
          releases.map((r) => (
            <section className="doc-release" key={r.version}>
              <div className="doc-release-head">
                <span className="doc-release-version">{r.version}</span>
                <span className="doc-release-date">{r.date}</span>
              </div>
              <ul className="doc-release-items">
                {r.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </main>
  )
}
