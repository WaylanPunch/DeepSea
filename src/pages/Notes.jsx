import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSyncExternalStore } from 'react'
import { loadJSON, saveJSON } from '../lib/data.js'
import { logActivity } from '../lib/activity.js'
import { authStore } from '../lib/auth.js'
import { useToast } from '../components/Toast.jsx'

/* ================= 常量与工具 ================= */

const NOTES_KEY = 'deepsea.notes.v1'
const PAGE_SIZE = 10
const MAX_TAGS = 10
/* 左侧标签最多先展示 12 个，其余收起 */
const TAG_PREVIEW = 12

const uid = () => crypto.randomUUID()

const emptyStore = () => ({ notes: [] })

function normalizeStore(v) {
  if (!v || typeof v !== 'object') return emptyStore()
  return {
    notes: Array.isArray(v.notes)
      ? v.notes
          .filter((n) => n && typeof n === 'object' && n.id)
          .map((n) => ({
            id: String(n.id),
            title: String(n.title || ''),
            content: String(n.content || ''),
            tags: Array.isArray(n.tags) ? n.tags.map(String).slice(0, MAX_TAGS) : [],
            createdAt: Number(n.createdAt) || 0,
            updatedAt: Number(n.updatedAt) || 0,
          }))
      : [],
  }
}

/** 毫秒时间戳 → YYYY-MM-DD（本地时区） */
function dayKey(ts) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

/* 模块加载时确定的「今天」，避免渲染期调用不纯函数 */
const NOW = new Date()
const TODAY_KEY = dayKey(NOW.getTime())
const THIS_WEEK_START = (() => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate())
  const offset = (d.getDay() + 6) % 7 // 周一为 0
  d.setDate(d.getDate() - offset)
  return d.getTime()
})()

function formatDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

/** 去掉 Markdown 语法得到纯文本，用于列表摘要 */
function mdToPlain(md) {
  return String(md)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^\s*\d+[.、]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1')
    .replace(/^---+$/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/* ================= 日历（hover 显示当日笔记数，点击在右侧查看当日笔记） ================= */

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

function NoteCalendar({ notes, selectedDay, onSelectDay }) {
  const [cursor, setCursor] = useState(() => ({
    y: NOW.getFullYear(),
    m: NOW.getMonth(),
  }))

  const counts = useMemo(() => {
    const map = new Map()
    for (const n of notes) {
      const k = dayKey(n.createdAt)
      map.set(k, (map.get(k) ?? 0) + 1)
    }
    return map
  }, [notes])

  const offset = (new Date(cursor.y, cursor.m, 1).getDay() + 6) % 7 // 周一=0
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const cells = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  const todayKey = TODAY_KEY

  const move = (delta) => {
    setCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  return (
    <div className="nt-cal">
      <div className="nt-cal-head">
        <button
          className="nt-cal-nav"
          onClick={() => move(-1)}
          aria-label="上一月"
          type="button"
        >
          ‹
        </button>
        <span className="nt-cal-month">
          {cursor.y} 年 {cursor.m + 1} 月
        </span>
        <button
          className="nt-cal-nav"
          onClick={() => move(1)}
          aria-label="下一月"
          type="button"
        >
          ›
        </button>
      </div>
      <div className="nt-cal-grid" role="grid" aria-label="笔记日历">
        {WEEKDAYS.map((w) => (
          <span key={w} className="nt-cal-wd">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={`e${i}`} className="nt-cal-day is-empty" />
          const key = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
          const count = counts.get(key) ?? 0
          const cls = [
            'nt-cal-day',
            count > 0 ? 'has-notes' : '',
            key === todayKey ? 'is-today' : '',
            key === selectedDay ? 'is-selected' : '',
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <button
              key={key}
              type="button"
              className={cls}
              data-tip={`${cursor.m + 1} 月 ${d} 日 · ${count} 篇`}
              onClick={() => onSelectDay(key === selectedDay ? null : key)}
              aria-label={`${cursor.m + 1} 月 ${d} 日，${count} 篇笔记`}
            >
              {d}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ================= 笔记预览（只读，Cherry previewOnly 模式渲染 Markdown） ================= */

function NotePreview({ note, onCancel, onEdit }) {
  const cherryRef = useRef(null)

  // 挂载 previewOnly 模式的 Cherry 实例（官方排版样式，makeHtml 内置 XSS 过滤）
  useEffect(() => {
    const Cherry = window.Cherry
    const el = cherryRef.current
    if (!Cherry || !el || el.childElementCount > 0) return undefined
    const cherry = new Cherry({
      id: 'nt-preview-cherry',
      value: note.content,
      editor: { defaultModel: 'previewOnly', height: '100%' },
    })
    return () => {
      if (typeof cherry.destroy === 'function') cherry.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在挂载时初始化一次
  }, [])

  return (
    <section className="nt-preview">
      <div className="nt-editor-head">
        <button className="nt-back" type="button" onClick={onCancel}>
          ‹ 返回列表
        </button>
        <span className="nt-editor-date">更新于 {formatDate(note.updatedAt)}</span>
      </div>
      <h2 className="nt-preview-title">{note.title || '无标题'}</h2>
      {note.tags.length > 0 && (
        <div className="nt-preview-tags">
          {note.tags.map((t) => (
            <span key={t} className="nt-tag">
              {t}
            </span>
          ))}
        </div>
      )}
      {window.Cherry ? (
        <div className="nt-preview-cherry">
          <div id="nt-preview-cherry" ref={cherryRef} />
        </div>
      ) : (
        <pre className="nt-preview-fallback">{note.content || '（暂无内容）'}</pre>
      )}
      <div className="nt-editor-foot">
        <button className="nt-btn-main" type="button" onClick={onEdit}>
          编辑笔记
        </button>
      </div>
    </section>
  )
}

/* ================= 笔记编辑器（Cherry Markdown，basic 配置） ================= */

function NoteEditor({ note, onCancel, onSave }) {
  const toast = useToast()
  const [title, setTitle] = useState(note?.title ?? '')
  const [content, setContent] = useState(note?.content ?? '')
  const [tags, setTags] = useState(note?.tags ?? [])
  const [tagText, setTagText] = useState('')
  const [error, setError] = useState('')
  const titleRef = useRef(null)
  const cherryRef = useRef(null)

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  // 挂载 Cherry 编辑器（官方 basic 配置，仅追加高度；内容经 afterChange 事件回流）
  useEffect(() => {
    const Cherry = window.Cherry
    const el = cherryRef.current
    if (!Cherry || !el || el.childElementCount > 0) return undefined
    const cherry = new Cherry({
      id: 'nt-cherry-editor',
      value: content,
      editor: { height: '100%' },
    })
    // 0.11.x 移除了 callback.onChange，改用事件订阅获取内容变更
    cherry.$event?.on?.('afterChange', ({ markdownText }) => setContent(markdownText))
    return () => {
      if (typeof cherry.destroy === 'function') cherry.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在挂载时初始化一次，内容通过 afterChange 事件回流
  }, [])

  const addTag = () => {
    const t = tagText.trim().replace(/[,，]/g, '')
    if (!t) return
    if (tags.includes(t)) return setTagText('')
    if (tags.length >= MAX_TAGS) return setError(`最多 ${MAX_TAGS} 个标签`)
    setError('')
    setTags((ts) => [...ts, t])
    setTagText('')
  }

  const removeTag = (t) => setTags((ts) => ts.filter((x) => x !== t))

  const submit = (e) => {
    e.preventDefault()
    if (!title.trim()) {
      setError('请填写笔记标题')
      toast.error('请填写笔记标题')
      return
    }
    if (!content.trim() && !tags.length) {
      setError('笔记内容不能为空')
      toast.error('笔记内容不能为空')
      return
    }
    onSave({
      ...note,
      title: title.trim(),
      content,
      tags,
      updatedAt: Date.now(),
    })
  }

  return (
    <form className="nt-editor" onSubmit={submit}>
      <div className="nt-editor-head">
        <button className="nt-back" type="button" onClick={onCancel}>
          ‹ 返回列表
        </button>
        <span className="nt-editor-date">
          {note ? `更新于 ${formatDate(note.updatedAt)}` : '新建笔记'}
        </span>
      </div>

      <input
        ref={titleRef}
        className="nt-title-input"
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="笔记标题…"
        maxLength={80}
      />

      <div className="nt-tags-edit">
        {tags.map((t) => (
          <span key={t} className="nt-tag">
            {t}
            <button type="button" onClick={() => removeTag(t)} aria-label={`移除标签 ${t}`}>
              ×
            </button>
          </span>
        ))}
        <input
          className="nt-tag-input"
          type="text"
          value={tagText}
          onChange={(e) => setTagText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
              e.preventDefault()
              addTag()
            }
          }}
          onBlur={addTag}
          placeholder={tags.length ? '添加标签…' : '标签（回车确认，最多 10 个）'}
          maxLength={20}
        />
      </div>

      {window.Cherry ? (
        <div className="nt-cherry-wrap">
          <div id="nt-cherry-editor" ref={cherryRef} />
        </div>
      ) : (
        <textarea
          className="nt-content-input"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="用 Markdown 记录点什么…"
          rows={14}
        />
      )}

      {error && <p className="nt-error">{error}</p>}

      <div className="nt-editor-foot">
        <button className="nt-btn-main" type="submit">
          保存笔记
        </button>
        <button className="nt-btn" type="button" onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  )
}

/* ================= 页面 ================= */

/** 笔记预览卡片（全部列表与当日视图共用）；点击卡片默认进预览，底部一行：标签居左、预览/编辑按钮居右 */
function NoteCard({ note, onOpen, onDelete }) {
  /** 标签较多撑出横向滚动时，把鼠标纵向滚轮转为标签区的横向滚动 */
  const setTagsRef = (el) => {
    if (!el) return undefined
    const onWheel = (e) => {
      if (e.deltaY === 0 || el.scrollWidth <= el.clientWidth) return
      el.scrollLeft += e.deltaY
      e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }
  return (
    <article className="nt-card" onClick={() => onOpen('preview')}>
      <div className="nt-card-head">
        <h3 className="nt-card-title">{note.title || '无标题'}</h3>
        <span className="nt-card-date">{formatDate(note.updatedAt)}</span>
      </div>
      <p className="nt-card-excerpt">{mdToPlain(note.content).slice(0, 96) || '（暂无内容）'}</p>
      <div className="nt-card-bottom">
        <div className="nt-card-tags" ref={setTagsRef}>
          {note.tags.map((t) => (
            <span key={t} className="nt-tag">
              {t}
            </span>
          ))}
        </div>
        <div className="nt-card-foot">
          <button
            className="nt-card-btn"
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpen('preview')
            }}
          >
            预览
          </button>
          <button
            className="nt-card-btn"
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpen('edit')
            }}
          >
            编辑
          </button>
        </div>
      </div>
      <button
        className="nt-card-del"
        type="button"
        aria-label={`删除笔记 ${note.title}`}
        onClick={(e) => {
          e.stopPropagation()
          onDelete()
        }}
      >
        ×
      </button>
    </article>
  )
}

/** 底部分页（全部列表与当日视图共用），页数较多时以当前页为中心最多展示 7 个页码 */
function NotePager({ page, totalPages, onChange }) {
  const pages =
    totalPages <= 7
      ? Array.from({ length: totalPages }, (_, i) => i)
      : Array.from({ length: 7 }, (_, i) => Math.max(0, Math.min(page - 3, totalPages - 7)) + i)
  return (
    <nav className="nt-pager" aria-label="笔记分页">
      <button
        type="button"
        disabled={page === 0}
        onClick={() => onChange(Math.max(0, page - 1))}
        aria-label="上一页"
      >
        ‹
      </button>
      {pages.map((p) => (
        <button
          key={p}
          type="button"
          className={p === page ? 'on' : ''}
          onClick={() => onChange(p)}
        >
          {p + 1}
        </button>
      ))}
      <button
        type="button"
        disabled={page === totalPages - 1}
        onClick={() => onChange(Math.min(totalPages - 1, page + 1))}
        aria-label="下一页"
      >
        ›
      </button>
    </nav>
  )
}

function Notes() {
  const toast = useToast()
  const [store, setStore] = useState(emptyStore)
  const [loaded, setLoaded] = useState(false)
  const [query, setQuery] = useState('')
  const [activeTag, setActiveTag] = useState(null)
  const [activeDay, setActiveDay] = useState(null)
  const [page, setPage] = useState(0)
  const [tagsExpanded, setTagsExpanded] = useState(false)
  const [editing, setEditing] = useState(null) // { note } | { note: null } 新建
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)

  useEffect(() => {
    let cancelled = false
    loadJSON(NOTES_KEY, emptyStore())
      .then((v) => {
        if (cancelled) return
        setStore(normalizeStore(v))
        setLoaded(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (loaded) saveJSON(NOTES_KEY, store)
  }, [store, loaded])

  // 筛选条件变化时在事件回调中回到第一页
  const changeQuery = (v) => {
    setQuery(v)
    setPage(0)
  }
  const toggleTag = (t) => {
    setActiveTag(t)
    setPage(0)
  }
  const changeDay = (d) => {
    setActiveDay(d)
    setPage(0)
  }

  const sorted = useMemo(
    () => [...store.notes].sort((a, b) => b.updatedAt - a.updatedAt),
    [store.notes],
  )

  // 当日笔记（按创建时间倒序），点击日历日期时在右侧展示
  const dayNotes = useMemo(() => {
    if (!activeDay) return []
    return store.notes
      .filter((n) => dayKey(n.createdAt) === activeDay)
      .sort((a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt)
  }, [store.notes, activeDay])

  // 筛选作用域：选中日期时只统计/展示当日笔记，否则为全部笔记
  const scopeBase = activeDay ? dayNotes : sorted

  const tagCounts = useMemo(() => {
    const map = new Map()
    for (const n of scopeBase) {
      for (const t of n.tags) map.set(t, (map.get(t) ?? 0) + 1)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [scopeBase])

  const visibleTags = tagsExpanded ? tagCounts : tagCounts.slice(0, TAG_PREVIEW)

  const weekNew = useMemo(
    () => store.notes.filter((n) => n.createdAt >= THIS_WEEK_START).length,
    [store.notes],
  )

  // 顶部统计区的标签数为全局口径，不随日期筛选变化
  const allTagCount = useMemo(
    () => new Set(store.notes.flatMap((n) => n.tags)).size,
    [store.notes],
  )

  // 在作用域内叠加标签与搜索条件，全部列表与当日视图共用
  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase()
    return scopeBase.filter((n) => {
      if (activeTag && !n.tags.includes(activeTag)) return false
      if (!q) return true
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      )
    })
  }, [scopeBase, query, activeTag])

  const hasFilter = Boolean(activeTag) || query.trim() !== ''
  const totalPages = Math.max(1, Math.ceil(scoped.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pageNotes = scoped.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)

  const dayLabel = useMemo(() => {
    if (!activeDay) return ''
    const [, m, d] = activeDay.split('-')
    return `${Number(m)} 月 ${Number(d)} 日`
  }, [activeDay])

  const saveNote = (note) => {
    const isNew = !store.notes.some((n) => n.id === note.id)
    setStore((s) => ({
      notes: isNew ? [...s.notes, note] : s.notes.map((n) => (n.id === note.id ? note : n)),
    }))
    if (isNew) logActivity('note_add', note.title)
    setEditing(null)
    toast.success(isNew ? '笔记已创建' : '笔记已保存')
  }

  const removeNote = (id) => {
    setStore((s) => ({ notes: s.notes.filter((n) => n.id !== id) }))
  }

  const newNote = useCallback(
    () =>
      setEditing({
        mode: 'edit',
        note: {
          id: uid(),
          title: '',
          content: '',
          tags: activeTag ? [activeTag] : [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      }),
    [activeTag],
  )

  // 快捷键 N：不在输入框内且未在编辑时，快速新建笔记
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || editing) return
      const el = e.target
      if (
        el instanceof HTMLElement &&
        (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      ) {
        return
      }
      if (e.key.toLowerCase() !== 'n') return
      e.preventDefault()
      newNote()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, newNote])

  return (
    <main className="nt">
      <header className="gm-head">
        <p className="gm-caption">笔记速记 / QUICK NOTES</p>
        <h1 className="gm-title">
          笔记速记<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          轻量级 Markdown 笔记 — 支持标签分类与全文搜索，左侧日历可按日期回看每天的记录。
        </p>
        {!user && <p className="nt-guest">游客模式 — 数据不会保存，登录后可持久化并多端同步</p>}
      </header>

      <div className="gm-stats">
        <div className="gm-stat">
          <span className="gm-stat-num">{String(store.notes.length).padStart(2, '0')}</span>
          <span className="gm-stat-label">笔记总数</span>
        </div>
        <div className="gm-stat">
          <span className="gm-stat-num">{String(allTagCount).padStart(2, '0')}</span>
          <span className="gm-stat-label">标签数</span>
        </div>
        <div className="gm-stat">
          <span className="gm-stat-num">{String(weekNew).padStart(2, '0')}</span>
          <span className="gm-stat-label">本周新增</span>
        </div>
      </div>

      <div className="nt-layout">
        {/* 左侧：搜索 / 日历 / 标签 */}
        <aside className="nt-side">
          <input
            className="nt-search"
            type="search"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder="搜索标题、内容、标签…"
            aria-label="全文搜索"
          />

          <NoteCalendar
            notes={store.notes}
            selectedDay={activeDay}
            onSelectDay={changeDay}
          />

          <div className="nt-side-sec">
            <p className="nt-side-title">标签分类</p>
            {tagCounts.length === 0 ? (
              <p className="nt-side-empty">暂无标签</p>
            ) : (
              <div className="nt-taglist">
                <button
                  type="button"
                  className={`nt-tagitem${activeTag === null ? ' on' : ''}`}
                  onClick={() => toggleTag(null)}
                >
                  全部 <b>{scopeBase.length}</b>
                </button>
                {visibleTags.map(([t, c]) => (
                  <button
                    key={t}
                    type="button"
                    className={`nt-tagitem${activeTag === t ? ' on' : ''}`}
                    onClick={() => toggleTag(activeTag === t ? null : t)}
                  >
                    {t} <b>{c}</b>
                  </button>
                ))}
              </div>
            )}
            {tagCounts.length > TAG_PREVIEW && (
              <button
                type="button"
                className="nt-tagmore"
                aria-expanded={tagsExpanded}
                onClick={() => setTagsExpanded((v) => !v)}
              >
                {tagsExpanded ? '收起标签' : `展开更多（${tagCounts.length - TAG_PREVIEW}）`}
              </button>
            )}
          </div>
        </aside>

        {/* 右侧：编辑器 / 当日笔记视图 / 全部笔记预览列表 */}
        <section className="nt-main">
          {editing ? (
            editing.mode === 'edit' ? (
              <NoteEditor
                note={editing.note}
                onCancel={() => setEditing(null)}
                onSave={saveNote}
              />
            ) : (
              <NotePreview
                note={editing.note}
                onCancel={() => setEditing(null)}
                onEdit={() => setEditing({ mode: 'edit', note: editing.note })}
              />
            )
          ) : activeDay ? (
            <>
              <div className="nt-main-head">
                <p className="nt-count">
                  {hasFilter
                    ? `${dayLabel} · 筛选出 ${scoped.length} / ${dayNotes.length} 篇`
                    : `${dayLabel} · ${dayNotes.length} 篇`}
                </p>
                <button className="nt-btn" type="button" onClick={() => changeDay(null)}>
                  查看全部
                </button>
              </div>
              {dayNotes.length === 0 ? (
                <div className="nt-empty">这一天还没有笔记，点击右上角新建或查看其他日期。</div>
              ) : pageNotes.length === 0 ? (
                <div className="nt-empty">没有匹配的笔记，试试调整搜索或标签筛选。</div>
              ) : (
                <>
                  <div className="nt-list">
                    {pageNotes.map((n) => (
                      <NoteCard
                        key={n.id}
                        note={n}
                        onOpen={(mode) => setEditing({ note: n, mode })}
                        onDelete={() => removeNote(n.id)}
                      />
                    ))}
                  </div>
                  {totalPages > 1 && (
                    <NotePager page={safePage} totalPages={totalPages} onChange={setPage} />
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <div className="nt-main-head">
                <p className="nt-count">
                  {hasFilter
                    ? `筛选出 ${scoped.length} / ${store.notes.length} 篇`
                    : `共 ${store.notes.length} 篇`}
                </p>
                <button
                  className="nt-btn-main"
                  type="button"
                  title="新建笔记（快捷键 N）"
                  onClick={newNote}
                >
                  ＋ 新建笔记
                </button>
              </div>

              {pageNotes.length === 0 ? (
                <div className="nt-empty">
                  {store.notes.length === 0
                    ? '还没有笔记 — 点击右上角「新建笔记」开始记录。'
                    : '没有匹配的笔记，试试调整搜索或筛选条件。'}
                </div>
              ) : (
                <div className="nt-list">
                  {pageNotes.map((n) => (
                    <NoteCard
                      key={n.id}
                      note={n}
                      onOpen={(mode) => setEditing({ note: n, mode })}
                      onDelete={() => removeNote(n.id)}
                    />
                  ))}
                </div>
              )}

              {totalPages > 1 && (
                <NotePager page={safePage} totalPages={totalPages} onChange={setPage} />
              )}
            </>
          )}
        </section>
      </div>
    </main>
  )
}

export default Notes
