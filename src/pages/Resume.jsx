import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { flushSave, loadJSON, saveJSON } from '../lib/data.js'
import { authStore } from '../lib/auth.js'

/* ================= 常量与工具 ================= */

const RESUME_KEY = 'deepsea.resume.v1'
const MAX_TAGS = 10

const STAR_FIELDS = [
  { key: 'situation', label: '情境' },
  { key: 'task', label: '任务' },
  { key: 'action', label: '行动' },
  { key: 'result', label: '结果' },
]

const TEMPLATES = [
  {
    id: 'slate',
    label: '浅灰侧栏',
    layout: 'sidebar-left',
    head: 'classic',
    title: 'mono',
    main: ['summary', 'projects', 'education'],
    side: ['contact', 'skills'],
  },
  {
    id: 'masthead',
    label: '双标题',
    layout: 'single',
    head: 'split',
    title: 'bar',
    main: ['summary', 'education', 'projects', 'skills'],
  },
  {
    id: 'topline',
    label: '顶栏反白',
    layout: 'single',
    head: 'banner',
    title: 'underline',
    main: ['summary', 'education', 'projects', 'skills'],
  },
  {
    id: 'mirror',
    label: '右窄栏',
    layout: 'sidebar-right',
    head: 'classic',
    title: 'slash',
    main: ['summary', 'projects'],
    side: ['contact', 'skills', 'education'],
  },
  {
    id: 'index',
    label: '编号侧栏',
    layout: 'sidebar-left',
    head: 'monogram',
    title: 'number',
    main: ['summary', 'education', 'projects', 'skills'],
    side: ['contact'],
  },
  {
    id: 'deep',
    label: '深色侧栏',
    layout: 'sidebar-left',
    head: 'deep',
    title: 'overline',
    main: ['summary', 'projects', 'education', 'skills'],
    side: ['contact', 'skills'],
    tone: 'dark',
  },
  {
    id: 'diagonal',
    label: '斜切横幅',
    layout: 'single',
    head: 'diagonal',
    title: 'ribbon',
    main: ['summary', 'projects', 'education', 'skills'],
  },
  {
    id: 'framed',
    label: '外框',
    layout: 'single',
    head: 'framed',
    title: 'box',
    main: ['summary', 'education', 'projects', 'skills'],
  },
  {
    id: 'bandcard',
    label: '横幅卡片',
    layout: 'single',
    head: 'band',
    title: 'square',
    main: ['summary', 'projects', 'education', 'skills'],
  },
  {
    id: 'datecol',
    label: '框线档案',
    layout: 'single',
    head: 'dossier',
    title: 'badge',
    main: ['education', 'projects', 'skills', 'summary'],
    dated: true,
  },
]

/** 旧模板 id → 新模板 id，normalize 时必须真正转换 */
const LEGACY_TEMPLATE_MAP = {
  plain: 'masthead',
  bold: 'topline',
  accent: 'index',
}

const STATUSES = [
  { id: 'saved', label: '已收藏' },
  { id: 'applied', label: '已投递' },
  { id: 'interview', label: '面试中' },
  { id: 'offer', label: '已拿 Offer' },
]

const TABS = [
  { id: 'materials', label: '素材库' },
  { id: 'editor', label: '简历编辑' },
  { id: 'tracker', label: '投递追踪' },
]

const EMPTY_PROFILE = {
  name: '',
  role: '',
  phone: '',
  email: '',
  city: '',
  site: '',
  photo: '',
}

const uid = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const asText = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v))

/** 毫秒时间戳 → YYYY-MM-DD（本地时区） */
function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

function defaultResume() {
  return {
    id: 'default',
    name: '我的简历',
    template: TEMPLATES[0].id,
    summary: '',
    education: '',
    skills: '',
    materialIds: [],
  }
}

function emptyStore() {
  return {
    profile: { ...EMPTY_PROFILE },
    materials: [],
    resumes: [defaultResume()],
    activeId: 'default',
    applications: [],
  }
}

function normalizeProfile(p) {
  const base = { ...EMPTY_PROFILE }
  if (p && typeof p === 'object') {
    for (const key of Object.keys(base)) base[key] = asText(p[key])
    // 照片只接受 data URL，防止脏数据进入预览与打印
    if (!/^data:image\//.test(base.photo)) base.photo = ''
  }
  return base
}

function normalizeStore(v) {
  if (!v || typeof v !== 'object') return emptyStore()

  const materials = Array.isArray(v.materials)
    ? v.materials
        .filter((m) => m && typeof m === 'object' && m.id)
        .map((m) => ({
          id: String(m.id),
          title: asText(m.title),
          situation: asText(m.situation),
          task: asText(m.task),
          action: asText(m.action),
          result: asText(m.result),
          tags: Array.isArray(m.tags) ? m.tags.map(asText).filter(Boolean).slice(0, MAX_TAGS) : [],
          createdAt: Number(m.createdAt) || 0,
        }))
    : []

  const materialIds = new Set(materials.map((m) => m.id))

  let resumes = Array.isArray(v.resumes)
    ? v.resumes
        .filter((r) => r && typeof r === 'object' && r.id)
        .map((r) => {
          const mapped = LEGACY_TEMPLATE_MAP[r.template] ?? r.template
          return {
            id: String(r.id),
            name: asText(r.name) || '未命名简历',
            template: TEMPLATES.some((t) => t.id === mapped) ? mapped : TEMPLATES[0].id,
            summary: asText(r.summary),
            education: asText(r.education),
            skills: asText(r.skills),
            materialIds: Array.isArray(r.materialIds)
              ? [...new Set(r.materialIds.map(String))].filter((id) => materialIds.has(id))
              : [],
          }
        })
    : []

  if (resumes.length === 0) resumes = [defaultResume()]

  const activeId = String(v.activeId ?? '')
  const active =
    resumes.find((r) => r.id === activeId)?.id ?? resumes[0].id

  const applications = Array.isArray(v.applications)
    ? v.applications
        .filter((a) => a && typeof a === 'object' && a.id)
        .map((a) => ({
          id: String(a.id),
          company: asText(a.company),
          role: asText(a.role),
          status: STATUSES.some((s) => s.id === a.status) ? a.status : 'saved',
          date: asText(a.date),
          note: asText(a.note),
        }))
    : []

  return {
    profile: normalizeProfile(v.profile),
    materials,
    resumes,
    activeId: active,
    applications,
  }
}

/* ================= 通用组件 ================= */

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
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="cl-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="cl-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cl-modal-head">
          <span className="cl-modal-title">{title}</span>
          <button className="cl-modal-close" onClick={onClose} aria-label="关闭" type="button">
            ×
          </button>
        </div>
        <div className="cl-modal-body">{children}</div>
      </div>
    </div>
  )
}

/* ================= 素材弹窗 ================= */

function MaterialModal({ material, onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    id: material?.id ?? uid(),
    title: material?.title ?? '',
    situation: material?.situation ?? '',
    task: material?.task ?? '',
    action: material?.action ?? '',
    result: material?.result ?? '',
    tagsText: (material?.tags ?? []).join('，'),
  }))

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const tags = form.tagsText
    .split(/[,，、]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, MAX_TAGS)

  const submit = () => {
    if (!form.title.trim()) return
    onSave({
      id: form.id,
      title: form.title.trim(),
      situation: form.situation.trim(),
      task: form.task.trim(),
      action: form.action.trim(),
      result: form.result.trim(),
      tags,
      createdAt: material?.createdAt ?? Date.now(),
    })
  }

  return (
    <Modal title={material ? '编辑素材' : '新增素材'} onClose={onClose}>
      <Field label="标题 *">
        <input
          className="cl-input"
          value={form.title}
          maxLength={80}
          onChange={(e) => set('title', e.target.value)}
          placeholder="如：课程表重构"
        />
      </Field>
      <Field label="情境 S">
        <textarea
          className="cl-input rs-textarea"
          rows={2}
          value={form.situation}
          onChange={(e) => set('situation', e.target.value)}
          placeholder="当时处于什么背景与约束之下？"
        />
      </Field>
      <Field label="任务 T">
        <textarea
          className="cl-input rs-textarea"
          rows={2}
          value={form.task}
          onChange={(e) => set('task', e.target.value)}
          placeholder="你需要解决的问题或目标是什么？"
        />
      </Field>
      <Field label="行动 A">
        <textarea
          className="cl-input rs-textarea"
          rows={3}
          value={form.action}
          onChange={(e) => set('action', e.target.value)}
          placeholder="你具体做了哪些动作、用了什么方法？"
        />
      </Field>
      <Field label="结果 R">
        <textarea
          className="cl-input rs-textarea"
          rows={2}
          value={form.result}
          onChange={(e) => set('result', e.target.value)}
          placeholder="可量化的成果与影响。"
        />
      </Field>
      <Field label="标签（逗号分隔，最多 10 个）">
        <input
          className="cl-input"
          value={form.tagsText}
          maxLength={120}
          onChange={(e) => set('tagsText', e.target.value)}
          placeholder="React、性能优化、团队协作"
        />
      </Field>
      <div className="cl-modal-actions">
        <button className="cl-btn" type="button" onClick={onClose}>
          取消
        </button>
        <button
          className="cl-btn cl-btn-primary"
          type="button"
          disabled={!form.title.trim()}
          onClick={submit}
        >
          保存
        </button>
      </div>
    </Modal>
  )
}

/* ================= 新建版本弹窗 ================= */

function VersionModal({ onSave, onClose }) {
  const [name, setName] = useState('我的简历')

  return (
    <Modal title="新建简历版本" onClose={onClose}>
      <Field label="版本名称 *">
        <input
          className="cl-input"
          value={name}
          maxLength={30}
          onChange={(e) => setName(e.target.value)}
          placeholder="如：前端工程师版"
        />
      </Field>
      <div className="cl-modal-actions">
        <button className="cl-btn" type="button" onClick={onClose}>
          取消
        </button>
        <button
          className="cl-btn cl-btn-primary"
          type="button"
          disabled={!name.trim()}
          onClick={() => onSave(name.trim())}
        >
          创建
        </button>
      </div>
    </Modal>
  )
}

/* ================= 投递弹窗 ================= */

function ApplicationModal({ onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    id: uid(),
    company: '',
    role: '',
    status: 'saved',
    date: dayKey(new Date()),
    note: '',
  }))

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const submit = () => {
    if (!form.company.trim() || !form.role.trim()) return
    onSave({
      id: form.id,
      company: form.company.trim(),
      role: form.role.trim(),
      status: form.status,
      date: form.date,
      note: form.note.trim(),
    })
  }

  return (
    <Modal title="新增投递" onClose={onClose}>
      <Field label="公司 *">
        <input
          className="cl-input"
          value={form.company}
          maxLength={50}
          onChange={(e) => set('company', e.target.value)}
          placeholder="如：深海科技"
        />
      </Field>
      <Field label="岗位 *">
        <input
          className="cl-input"
          value={form.role}
          maxLength={50}
          onChange={(e) => set('role', e.target.value)}
          placeholder="如：前端工程师"
        />
      </Field>
      <Field label="状态">
        <select
          className="cl-input"
          value={form.status}
          onChange={(e) => set('status', e.target.value)}
        >
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="日期">
        <input
          className="cl-input"
          type="date"
          value={form.date}
          onChange={(e) => set('date', e.target.value)}
        />
      </Field>
      <Field label="备注">
        <textarea
          className="cl-input rs-textarea"
          rows={2}
          value={form.note}
          maxLength={120}
          onChange={(e) => set('note', e.target.value)}
          placeholder="投递渠道、面试轮次等，可选"
        />
      </Field>
      <div className="cl-modal-actions">
        <button className="cl-btn" type="button" onClick={onClose}>
          取消
        </button>
        <button
          className="cl-btn cl-btn-primary"
          type="button"
          disabled={!form.company.trim() || !form.role.trim()}
          onClick={submit}
        >
          保存
        </button>
      </div>
    </Modal>
  )
}

/* ================= 证件照 ================= */

/** 证件照限制：源文件 ≤ 5 MB，最短边 ≥ 200px，裁剪为 1:1，输出 ≤ 100 KB */
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp'
const PHOTO_MAX_BYTES = 5 * 1024 * 1024
const PHOTO_MIN_SIDE = 200
const PHOTO_OUT_SIZE = 400
const PHOTO_MAX_OUT_BYTES = 100 * 1024
const PHOTO_VIEW = 240

/** data URL 的实际字节数（base64 解码后的长度） */
function dataUrlBytes(url) {
  const comma = url.indexOf(',')
  if (comma < 0) return 0
  return Math.ceil(((url.length - comma - 1) * 3) / 4)
}

/** 读取图片文件并校验最小尺寸，返回裁剪所需的 data URL */
function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片解析失败'))
      img.onload = () => {
        if (img.width < PHOTO_MIN_SIDE || img.height < PHOTO_MIN_SIDE) {
          reject(new Error(`图片尺寸过小，至少 ${PHOTO_MIN_SIDE}×${PHOTO_MIN_SIDE} 像素`))
          return
        }
        resolve(reader.result)
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

/** 将画布编码为 JPEG，按质量与边长逐级下压直到 ≤ 100 KB */
function encodePhoto(canvas) {
  let cur = canvas
  for (const side of [PHOTO_OUT_SIZE, 320, 280, 240]) {
    if (cur.width !== side) {
      const next = document.createElement('canvas')
      next.width = side
      next.height = side
      next.getContext('2d').drawImage(cur, 0, 0, side, side)
      cur = next
    }
    for (const quality of [0.9, 0.82, 0.74, 0.66, 0.58, 0.5]) {
      const url = cur.toDataURL('image/jpeg', quality)
      if (dataUrlBytes(url) <= PHOTO_MAX_OUT_BYTES) return url
    }
  }
  return cur.toDataURL('image/jpeg', 0.5)
}

/** 按当前取景框导出 1:1 正方形 JPEG */
function cropPhoto(img, scale, offset) {
  const side = PHOTO_VIEW / scale
  const canvas = document.createElement('canvas')
  canvas.width = PHOTO_OUT_SIZE
  canvas.height = PHOTO_OUT_SIZE
  canvas
    .getContext('2d')
    .drawImage(img, -offset.x / scale, -offset.y / scale, side, side, 0, 0, PHOTO_OUT_SIZE, PHOTO_OUT_SIZE)
  return encodePhoto(canvas)
}

/** 裁剪弹窗：拖动取景，滑块缩放，输出固定 1:1 */
function PhotoCropModal({ src, onDone, onClose }) {
  const [size, setSize] = useState(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const imgRef = useRef(null)
  const dragRef = useRef(null)

  const baseScale = size ? Math.max(PHOTO_VIEW / size.w, PHOTO_VIEW / size.h) : 1
  const scale = baseScale * zoom
  const dw = size ? size.w * scale : 0
  const dh = size ? size.h * scale : 0

  const clampOffset = (x, y, w, h) => ({
    x: Math.min(0, Math.max(PHOTO_VIEW - w, x)),
    y: Math.min(0, Math.max(PHOTO_VIEW - h, y)),
  })

  const handleLoad = (e) => {
    const w = e.currentTarget.naturalWidth
    const h = e.currentTarget.naturalHeight
    const s = Math.max(PHOTO_VIEW / w, PHOTO_VIEW / h)
    setSize({ w, h })
    setOffset({ x: (PHOTO_VIEW - w * s) / 2, y: (PHOTO_VIEW - h * s) / 2 })
  }

  const changeZoom = (next) => {
    if (!size) return
    const z = Math.min(3, Math.max(1, next))
    const nextScale = baseScale * z
    // 以视口中心为锚点缩放，避免图片跳动
    const cx = (PHOTO_VIEW / 2 - offset.x) / scale
    const cy = (PHOTO_VIEW / 2 - offset.y) / scale
    setZoom(z)
    setOffset(
      clampOffset(
        PHOTO_VIEW / 2 - cx * nextScale,
        PHOTO_VIEW / 2 - cy * nextScale,
        size.w * nextScale,
        size.h * nextScale,
      ),
    )
  }

  const handlePointerDown = (e) => {
    if (!size) return
    dragRef.current = { px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // 合成事件没有真实指针，忽略捕获失败
    }
  }

  const handlePointerMove = (e) => {
    const d = dragRef.current
    if (!d) return
    setOffset(clampOffset(d.ox + e.clientX - d.px, d.oy + e.clientY - d.py, dw, dh))
  }

  const handlePointerEnd = (e) => {
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const handleConfirm = () => {
    if (!size || busy) return
    setBusy(true)
    setError('')
    try {
      onDone(cropPhoto(imgRef.current, scale, offset))
    } catch (err) {
      setError(err.message || '裁剪失败，请换一张图片重试')
      setBusy(false)
    }
  }

  return (
    <Modal title="裁剪证件照" onClose={onClose}>
      <div className="rs-crop">
        <div
          className={`rs-crop-stage${size ? '' : ' loading'}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <img
            ref={imgRef}
            src={src}
            alt="待裁剪证件照"
            draggable={false}
            onLoad={handleLoad}
            style={
              size
                ? { width: `${dw}px`, height: `${dh}px`, left: `${offset.x}px`, top: `${offset.y}px` }
                : { visibility: 'hidden' }
            }
          />
          <span className="rs-crop-frame" aria-hidden="true" />
        </div>
        <label className="rs-crop-zoom">
          <span>缩放</span>
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            disabled={!size}
            onChange={(e) => changeZoom(Number(e.target.value))}
          />
        </label>
        <p className="rs-photo-hint">拖动图片调整取景框，裁剪为 1:1 正方形，输出不超过 100 KB。</p>
        {error && <p className="rs-photo-error">{error}</p>}
        <div className="rs-crop-actions">
          <button className="cl-btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="cl-btn" type="button" disabled={busy || !size} onClick={handleConfirm}>
            {busy ? '处理中…' : '确认裁剪'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function PhotoField({ photo, onChange }) {
  const fileRef = useRef(null)
  const [cropSrc, setCropSrc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      setError('仅支持 JPG / PNG / WebP 图片')
      return
    }
    if (file.size > PHOTO_MAX_BYTES) {
      setError('图片需小于 5 MB')
      return
    }
    setBusy(true)
    setError('')
    try {
      setCropSrc(await readPhoto(file))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rs-photo-field">
      <div className={`rs-photo-box${photo ? '' : ' rs-photo-box--empty'}`}>
        {photo ? <img src={photo} alt="证件照预览" /> : <span>证件照</span>}
      </div>
      <div className="rs-photo-ops">
        <div className="rs-photo-btns">
          <button
            className="cl-btn"
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? '处理中…' : photo ? '更换照片' : '上传照片'}
          </button>
          {photo && (
            <button className="cl-btn" type="button" onClick={() => onChange('')}>
              移除
            </button>
          )}
        </div>
        <p className="rs-photo-hint">
          JPG / PNG / WebP，≤ 5 MB，裁剪为 1:1 正方形，输出 ≤ 100 KB
        </p>
        {error && <p className="rs-photo-error">{error}</p>}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={PHOTO_ACCEPT}
        hidden
        onChange={handleFile}
      />
      {cropSrc && (
        <PhotoCropModal
          src={cropSrc}
          onClose={() => setCropSrc('')}
          onDone={(url) => {
            onChange(url)
            setCropSrc('')
          }}
        />
      )}
    </div>
  )
}

/* ================= A4 预览 ================= */

function splitSkills(raw) {
  return raw
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 素材创建时间 → YYYY.MM，无有效时间时用占位符 */
function projectStamp(material) {
  const stamp = Number(material.createdAt)
  if (!stamp) return '—'
  const d = new Date(stamp)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

function PaperSection({ title, variant, num, children }) {
  return (
    <section className={`rs-paper-section rs-paper-title--${variant}`}>
      <h3>
        {variant === 'number' && num && <span className="rs-paper-title-num">{num}</span>}
        {variant === 'badge' ? <span className="rs-paper-title-badge">{title}</span> : title}
      </h3>
      {children}
    </section>
  )
}

function PaperSkills({ skills }) {
  return (
    <ul className="rs-paper-skills">
      {skills.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  )
}

function PaperContact({ contacts, variant }) {
  if (contacts.length === 0) return null
  return (
    <ul className={`rs-paper-contact rs-paper-contact--${variant}`}>
      {contacts.map((c, i) => (
        <li key={`${c}-${i}`}>{c}</li>
      ))}
    </ul>
  )
}

function PaperProjects({ materials, dated }) {
  return materials.map((m) => {
    const body = (
      <>
        <h4>{m.title}</h4>
        {STAR_FIELDS.map((f) =>
          m[f.key].trim() ? (
            <p className="rs-paper-star" key={f.key}>
              <span className="rs-paper-star-label">{f.label}</span>
              <span>{m[f.key]}</span>
            </p>
          ) : null,
        )}
      </>
    )

    if (dated) {
      return (
        <div className="rs-paper-item rs-paper-item--dated" key={m.id}>
          <span className="rs-paper-item-date">{projectStamp(m)}</span>
          <div className="rs-paper-item-body">{body}</div>
        </div>
      )
    }

    return (
      <div className="rs-paper-item" key={m.id}>
        {body}
      </div>
    )
  })
}

function TemplateThumb({ tpl }) {
  return (
    <span
      className={`rs-thumb rs-thumb--${tpl.id} rs-thumb--${tpl.layout}`}
      aria-hidden="true"
    >
      <span className="rs-thumb-head">
        <span className="rs-thumb-name" />
        <span className="rs-thumb-role" />
      </span>
      <span className="rs-thumb-body">
        <span className="rs-thumb-side">
          <span className="rs-thumb-line" />
          <span className="rs-thumb-line" />
          <span className="rs-thumb-line rs-thumb-line--short" />
        </span>
        <span className="rs-thumb-main">
          <span className="rs-thumb-line" />
          <span className="rs-thumb-line" />
          <span className="rs-thumb-line" />
          <span className="rs-thumb-line rs-thumb-line--short" />
        </span>
      </span>
    </span>
  )
}

function ResumePaper({ profile, resume, materials }) {
  const tpl = TEMPLATES.find((t) => t.id === resume.template) ?? TEMPLATES[0]
  const name = profile.name.trim() || '你的姓名'
  const role = profile.role.trim()
  const photo = profile.photo
  const photoImg = photo ? (
    <img className="rs-paper-photo" src={photo} alt="证件照" />
  ) : null
  const contacts = [profile.phone, profile.email, profile.city, profile.site]
    .map((v) => v.trim())
    .filter(Boolean)
  const skills = splitSkills(resume.skills)
  const summary = resume.summary.trim()
  const education = resume.education.trim()

  const facts = [
    ['求职意向', role],
    ['联系电话', profile.phone.trim()],
    ['电子邮箱', profile.email.trim()],
    ['所在城市', profile.city.trim()],
    ['个人主页', profile.site.trim()],
  ].filter(([, v]) => v)

  const available = {
    summary: Boolean(summary),
    education: Boolean(education),
    projects: materials.length > 0,
    skills: skills.length > 0,
  }

  const mainKeys = tpl.main.filter((k) => available[k])
  const sideKeys = (tpl.side ?? []).filter((k) =>
    k === 'contact' ? contacts.length > 0 : available[k],
  )

  const renderSection = (key, index) => {
    const num = String(index + 1).padStart(2, '0')
    if (key === 'summary') {
      return (
        <PaperSection key={key} title="个人简介" variant={tpl.title} num={num}>
          <p className="rs-paper-text">{summary}</p>
        </PaperSection>
      )
    }
    if (key === 'education') {
      return (
        <PaperSection key={key} title="教育经历" variant={tpl.title} num={num}>
          <p className="rs-paper-text">{education}</p>
        </PaperSection>
      )
    }
    if (key === 'projects') {
      return (
        <PaperSection key={key} title="项目经历" variant={tpl.title} num={num}>
          <PaperProjects materials={materials} dated={Boolean(tpl.dated)} />
        </PaperSection>
      )
    }
    if (key === 'skills') {
      return (
        <PaperSection key={key} title="技能" variant={tpl.title} num={num}>
          <PaperSkills skills={skills} />
        </PaperSection>
      )
    }
    return null
  }

  const mainSections = mainKeys.map(renderSection)

  const sideBlocks = sideKeys.map((key) => {
    if (key === 'contact') {
      return (
        <div className="rs-paper-side-block" key="contact">
          <p className="rs-paper-side-title">联系方式</p>
          <PaperContact contacts={contacts} variant="stack" />
        </div>
      )
    }
    if (key === 'skills') {
      return (
        <div className="rs-paper-side-block" key="skills">
          <p className="rs-paper-side-title">技能</p>
          <PaperSkills skills={skills} />
        </div>
      )
    }
    if (key === 'education') {
      return (
        <div className="rs-paper-side-block" key="education">
          <p className="rs-paper-side-title">教育经历</p>
          <p className="rs-paper-text">{education}</p>
        </div>
      )
    }
    return null
  })

  const brand = (
    <div className="rs-paper-brand" key="brand">
      <span className="rs-paper-brand-name">{name}</span>
      {role && <span className="rs-paper-brand-role">{role}</span>}
    </div>
  )

  const renderHead = () => {
    if (tpl.head === 'monogram' || tpl.head === 'deep') return null

    if (tpl.head === 'split') {
      return (
        <header className="rs-paper-head rs-paper-head--split">
          <div className="rs-paper-head-main">
            <div className="rs-paper-headline">
              <h2 className="rs-paper-name">{name}</h2>
              {role && <span className="rs-paper-rule" aria-hidden="true" />}
              {role && <p className="rs-paper-role">{role}</p>}
            </div>
            <PaperContact contacts={contacts} variant="cols" />
          </div>
          {photoImg}
        </header>
      )
    }

    if (tpl.head === 'banner') {
      return (
        <header className="rs-paper-head rs-paper-head--banner">
          {photoImg}
          <div>
            <h2 className="rs-paper-name">{name}</h2>
            {role && <p className="rs-paper-role">{role}</p>}
          </div>
          <PaperContact contacts={contacts} variant="stack" />          
        </header>
      )
    }

    if (tpl.head === 'diagonal') {
      return (
        <header className="rs-paper-head rs-paper-head--diagonal">
          <div className="rs-paper-diag-left">
            {photoImg}
            <div>
              <h2 className="rs-paper-name">{name}</h2>
              {role && <p className="rs-paper-role">{role}</p>}
            </div>
          </div>
          <div className="rs-paper-diag-right">
            <PaperContact contacts={contacts} variant="stack" />            
          </div>
        </header>
      )
    }

    if (tpl.head === 'framed') {
      return (
        <header className="rs-paper-head rs-paper-head--framed">
          <div>
            {photoImg}
            <div>
              <h2 className="rs-paper-name">{name}</h2>
              <span className="rs-paper-flourish" aria-hidden="true" />
              {role && <p className="rs-paper-role">{role}</p>}
            </div>
          </div>
          <PaperContact contacts={contacts} variant="inline" />
        </header>
      )
    }

    if (tpl.head === 'band') {
      return (
        <header className="rs-paper-head rs-paper-head--band">
          {photoImg}
          <div>
            <h2 className="rs-paper-name">{name}</h2>
            {role && <p className="rs-paper-role">{role}</p>}
          </div>
          <PaperContact contacts={contacts} variant="inline" />          
        </header>
      )
    }

    if (tpl.head === 'dossier') {
      return (
        <header className="rs-paper-head rs-paper-head--dossier">
          {photoImg}
          <h2 className="rs-paper-name">{name}</h2>
          <dl className="rs-paper-facts">
            {facts.map(([label, value]) => (
              <div className="rs-paper-fact" key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>          
        </header>
      )
    }

    return (
      <header className="rs-paper-head rs-paper-head--classic">
        <h2 className="rs-paper-name">{name}</h2>
        {role && <p className="rs-paper-role">{role}</p>}
      </header>
    )
  }

  const articleClass = [
    'rs-paper',
    `rs-paper-${tpl.id}`,
    tpl.layout === 'single' ? 'rs-paper--single' : 'rs-paper--sidebar',
  ].join(' ')

  if (tpl.layout !== 'single') {
    const aside = (
      <aside className={`rs-paper-side${tpl.tone === 'dark' ? ' rs-paper-side--dark' : ''}`}>
        {photoImg && <div className="rs-paper-photo-side">{photoImg}</div>}
        {(tpl.head === 'monogram' || tpl.head === 'deep') && brand}
        {sideBlocks}
      </aside>
    )
    const main = (
      <div className="rs-paper-main">
        {renderHead()}
        {mainSections}
      </div>
    )

    return (
      <article className={articleClass}>
        {tpl.layout === 'sidebar-right' ? main : aside}
        {tpl.layout === 'sidebar-right' ? aside : main}
      </article>
    )
  }

  if (tpl.head === 'framed') {
    return (
      <article className={articleClass}>
        <div className="rs-paper-frame">
          {renderHead()}
          {mainSections}
        </div>
      </article>
    )
  }

  if (tpl.head === 'dossier') {
    return (
      <article className={articleClass}>
        <div className="rs-paper-dossier">
          <p className="rs-paper-dossier-banner">个人简历</p>
          <div className="rs-paper-dossier-body">
            {renderHead()}
            {mainSections}
          </div>
        </div>
      </article>
    )
  }

  if (tpl.head === 'band') {
    return (
      <article className={articleClass}>
        {renderHead()}
        <div className="rs-paper-band-body">{mainSections}</div>
      </article>
    )
  }

  if (tpl.head === 'banner' || tpl.head === 'diagonal') {
    return (
      <article className={articleClass}>
        {renderHead()}
        <div className="rs-paper-content">{mainSections}</div>
      </article>
    )
  }

  return (
    <article className={articleClass}>
      {renderHead()}
      {mainSections}
    </article>
  )
}

/* ================= 页面 ================= */

function Resume() {
  const [store, setStore] = useState(emptyStore)
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState('materials')
  const [materialModal, setMaterialModal] = useState(null) // null | { material }
  const [versionModal, setVersionModal] = useState(false)
  const [applicationModal, setApplicationModal] = useState(false)
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)

  useEffect(() => {
    let cancelled = false
    loadJSON(RESUME_KEY, emptyStore())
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
    if (loaded) saveJSON(RESUME_KEY, store)
  }, [store, loaded])

  const activeResume = store.resumes.find((r) => r.id === store.activeId) ?? store.resumes[0]

  // 编辑器使用草稿状态：填写期间只改内存，点击「保存」后才写入 store 与数据库
  const [draft, setDraft] = useState(() => ({
    profile: { ...EMPTY_PROFILE },
    resume: defaultResume(),
  }))

  // 首次加载完成、切换简历版本时，用已保存的数据重置草稿
  useEffect(() => {
    if (!loaded) return
    const current = store.resumes.find((r) => r.id === store.activeId) ?? store.resumes[0]
    setDraft({
      profile: { ...store.profile },
      resume: {
        template: current.template,
        summary: current.summary,
        education: current.education,
        skills: current.skills,
        materialIds: [...current.materialIds],
      },
    })
    // 仅在加载完成或切换版本时重置，避免误清空正在编辑的内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, store.activeId])

  const dirty = useMemo(() => {
    if (JSON.stringify(draft.profile) !== JSON.stringify(store.profile)) return true
    return (
      draft.resume.template !== activeResume.template ||
      draft.resume.summary !== activeResume.summary ||
      draft.resume.education !== activeResume.education ||
      draft.resume.skills !== activeResume.skills ||
      [...draft.resume.materialIds].sort().join('|') !==
        [...activeResume.materialIds].sort().join('|')
    )
  }, [draft, store.profile, activeResume])

  const selectedMaterials = useMemo(() => {
    const picked = new Set(draft.resume.materialIds)
    return store.materials.filter((m) => picked.has(m.id))
  }, [store.materials, draft.resume.materialIds])

  /** 立即落库，避免用户点击保存后仍停留在防抖窗口内 */
  const persistNow = (next) => {
    saveJSON(RESUME_KEY, next)
    flushSave(RESUME_KEY)
  }

  const saveDraft = () => {
    const materialIds = draft.resume.materialIds.filter((id) =>
      store.materials.some((m) => m.id === id),
    )
    const next = {
      ...store,
      profile: { ...draft.profile },
      resumes: store.resumes.map((r) =>
        r.id === activeResume.id
          ? {
              ...r,
              template: draft.resume.template,
              summary: draft.resume.summary,
              education: draft.resume.education,
              skills: draft.resume.skills,
              materialIds,
            }
          : r,
      ),
    }
    setStore(next)
    persistNow(next)
  }

  /* ---------- 素材 ---------- */

  const saveMaterial = (material) => {
    const exists = store.materials.some((m) => m.id === material.id)
    const next = {
      ...store,
      materials: exists
        ? store.materials.map((m) => (m.id === material.id ? material : m))
        : [material, ...store.materials],
    }
    setStore(next)
    persistNow(next)
    setMaterialModal(null)
  }

  const deleteMaterial = (id) => {
    const next = {
      ...store,
      materials: store.materials.filter((m) => m.id !== id),
      resumes: store.resumes.map((r) => ({
        ...r,
        materialIds: r.materialIds.filter((mid) => mid !== id),
      })),
    }
    setStore(next)
    persistNow(next)
  }

  /* ---------- 简历版本 ---------- */

  const patchDraftResume = (patch) => {
    setDraft((d) => ({ ...d, resume: { ...d.resume, ...patch } }))
  }

  const setDraftProfileField = (key, value) => {
    setDraft((d) => ({ ...d, profile: { ...d.profile, [key]: value } }))
  }

  const createVersion = (name) => {
    const id = uid()
    setStore((s) => ({
      ...s,
      resumes: [
        ...s.resumes,
        { id, name, template: TEMPLATES[0].id, summary: '', education: '', skills: '', materialIds: [] },
      ],
      activeId: id,
    }))
    setVersionModal(false)
  }

  const deleteVersion = () => {
    if (store.resumes.length <= 1) return
    setStore((s) => {
      const remaining = s.resumes.filter((r) => r.id !== activeResume.id)
      if (remaining.length === 0) return s
      return {
        ...s,
        resumes: remaining,
        activeId: s.activeId === activeResume.id ? remaining[0].id : s.activeId,
      }
    })
  }

  const toggleMaterial = (id) => {
    setDraft((d) => {
      const has = d.resume.materialIds.includes(id)
      return {
        ...d,
        resume: {
          ...d.resume,
          materialIds: has
            ? d.resume.materialIds.filter((mid) => mid !== id)
            : [...d.resume.materialIds, id],
        },
      }
    })
  }

  /* ---------- 投递 ---------- */

  const saveApplication = (application) => {
    setStore((s) => ({ ...s, applications: [...s.applications, application] }))
    setApplicationModal(false)
  }

  const changeStatus = (id, status) => {
    setStore((s) => ({
      ...s,
      applications: s.applications.map((a) => (a.id === id ? { ...a, status } : a)),
    }))
  }

  const deleteApplication = (id) => {
    setStore((s) => ({ ...s, applications: s.applications.filter((a) => a.id !== id) }))
  }

  return (
    <main className="page rs-page">
      <header className="gm-head">
        <p className="gm-caption">履历库 / RESUME</p>
        <h1 className="gm-title">
          履历库<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          用 STAR 法则沉淀项目素材，拼装成一份极简、可打印的简历。
        </p>
        <p className="gm-sub">
          素材、简历版本与投递记录随账号同步；游客可体验，数据不会保存。
        </p>
        {!user && (
          <p className="rs-guest">游客模式 — 数据不会保存，登录后可持久化并多端同步</p>
        )}
      </header>

      <div className="gm-stats">
        <div className="gm-stat">
          <span className="gm-stat-num">{store.materials.length}</span>
          <span className="gm-stat-label">素材</span>
        </div>
        <div className="gm-stat">
          <span className="gm-stat-num">{store.resumes.length}</span>
          <span className="gm-stat-label">简历版本</span>
        </div>
        <div className="gm-stat">
          <span className="gm-stat-num">{store.applications.length}</span>
          <span className="gm-stat-label">投递</span>
        </div>
      </div>

      <div className="rs-tabs" role="tablist" aria-label="履历库视图">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`rs-tab${tab === t.id ? ' on' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'materials' && (
        <section className="rs-section" aria-label="素材库">
          <div className="rs-sec-head">
            <div className="rs-sec-titles">
              <h3 className="rs-sec-title">素材库</h3>
              <p className="rs-sec-desc">
                按情境 / 任务 / 行动 / 结果沉淀可复用的项目描述。
              </p>
            </div>
            <button
              className="cl-btn cl-btn-primary"
              type="button"
              onClick={() => setMaterialModal({ material: null })}
            >
              ＋ 新增素材
            </button>
          </div>

          {store.materials.length === 0 ? (
            <button
              className="rs-empty"
              type="button"
              onClick={() => setMaterialModal({ material: null })}
            >
              <span className="rs-empty-title">暂无素材</span>
              <span className="rs-empty-hint">先记录一段项目经历</span>
            </button>
          ) : (
            <div className="rs-materialgrid">
              {store.materials.map((m) => (
                <article className="rs-material" key={m.id}>
                  <div className="rs-material-head">
                    <h4 className="rs-material-title">{m.title}</h4>
                    <div className="rs-material-actions">
                      <button
                        className="gm-icon-btn"
                        type="button"
                        title="编辑素材"
                        aria-label={`编辑素材 ${m.title}`}
                        onClick={() => setMaterialModal({ material: m })}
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
                        className="gm-icon-btn gm-icon-danger"
                        type="button"
                        title="删除素材"
                        aria-label={`删除素材 ${m.title}`}
                        onClick={() => deleteMaterial(m.id)}
                      >
                        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path
                            d="M3 4h10M6.5 4V2.5h3V4M4 4l.6 9.5h6.8L12 4"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {m.tags.length > 0 && (
                    <div className="rs-material-tags">
                      {m.tags.map((t) => (
                        <span className="rs-material-tag" key={t}>
                          {t}
                        </span>
                      ))}
                    </div>
                  )}

                  <dl className="rs-star">
                    {STAR_FIELDS.map((f) =>
                      m[f.key].trim() ? (
                        <div className="rs-star-row" key={f.key}>
                          <dt className="rs-star-label">{f.label}</dt>
                          <dd className="rs-star-text">{m[f.key]}</dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'editor' && (
        <section className="rs-editor-layout" aria-label="简历编辑">
          <div className="rs-editor">
            <div className="rs-version-row">
              <select
                className="cl-input rs-version-select"
                value={activeResume.id}
                aria-label="选择简历版本"
                onChange={(e) => setStore((s) => ({ ...s, activeId: e.target.value }))}
              >
                {store.resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button
                className="cl-btn"
                type="button"
                onClick={() => setVersionModal(true)}
              >
                新建版本
              </button>
              <button
                className="cl-btn"
                type="button"
                disabled={store.resumes.length <= 1}
                onClick={deleteVersion}
              >
                删除版本
              </button>
            </div>

            <div className="rs-block">
              <p className="rs-block-title">模板</p>
              <div className="rs-templates" role="group" aria-label="简历模板">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    className={`rs-template${draft.resume.template === t.id ? ' on' : ''}`}
                    type="button"
                    aria-pressed={draft.resume.template === t.id}
                    aria-label={`模板：${t.label}`}
                    onClick={() => patchDraftResume({ template: t.id })}
                  >
                    <TemplateThumb tpl={t} />
                    <span className="rs-template-name">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rs-block">
              <p className="rs-block-title">基本信息</p>
              <PhotoField
                photo={draft.profile.photo}
                onChange={(v) => setDraftProfileField('photo', v)}
              />
              <div className="rs-formgrid">
                <Field label="姓名">
                  <input
                    className="cl-input"
                    value={draft.profile.name}
                    maxLength={40}
                    onChange={(e) => setDraftProfileField('name', e.target.value)}
                  />
                </Field>
                <Field label="目标岗位">
                  <input
                    className="cl-input"
                    value={draft.profile.role}
                    maxLength={60}
                    onChange={(e) => setDraftProfileField('role', e.target.value)}
                  />
                </Field>
                <Field label="电话">
                  <input
                    className="cl-input"
                    value={draft.profile.phone}
                    maxLength={30}
                    onChange={(e) => setDraftProfileField('phone', e.target.value)}
                  />
                </Field>
                <Field label="邮箱">
                  <input
                    className="cl-input"
                    type="email"
                    value={draft.profile.email}
                    maxLength={80}
                    onChange={(e) => setDraftProfileField('email', e.target.value)}
                  />
                </Field>
                <Field label="城市">
                  <input
                    className="cl-input"
                    value={draft.profile.city}
                    maxLength={30}
                    onChange={(e) => setDraftProfileField('city', e.target.value)}
                  />
                </Field>
                <Field label="主页">
                  <input
                    className="cl-input"
                    value={draft.profile.site}
                    maxLength={120}
                    onChange={(e) => setDraftProfileField('site', e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div className="rs-block">
              <p className="rs-block-title">简历内容</p>
              <Field label="个人简介">
                <textarea
                  className="cl-input rs-textarea"
                  rows={3}
                  value={draft.resume.summary}
                  onChange={(e) => patchDraftResume({ summary: e.target.value })}
                  placeholder="用两三句话概括你的方向与优势。"
                />
              </Field>
              <Field label="教育经历">
                <textarea
                  className="cl-input rs-textarea"
                  rows={3}
                  value={draft.resume.education}
                  onChange={(e) => patchDraftResume({ education: e.target.value })}
                  placeholder={'学校 / 专业 / 时间\n相关课程或荣誉'}
                />
              </Field>
              <Field label="技能">
                <textarea
                  className="cl-input rs-textarea"
                  rows={2}
                  value={draft.resume.skills}
                  onChange={(e) => patchDraftResume({ skills: e.target.value })}
                  placeholder="React、TypeScript、Figma（逗号分隔）"
                />
              </Field>
            </div>

            <div className="rs-block">
              <p className="rs-block-title">选择素材</p>
              {store.materials.length === 0 ? (
                <p className="rs-picks-empty">先到素材库添加经历</p>
              ) : (
                <div className="rs-picks">
                  {store.materials.map((m) => (
                    <label className="rs-pick" key={m.id}>
                      <input
                        type="checkbox"
                        checked={draft.resume.materialIds.includes(m.id)}
                        onChange={() => toggleMaterial(m.id)}
                      />
                      <span className="rs-pick-text">
                        <span className="rs-pick-title">{m.title}</span>
                        {m.tags.length > 0 && (
                          <span className="rs-pick-meta">{m.tags.join(' / ')}</span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="rs-editor-actions">
              <button
                className="cl-btn cl-btn-primary"
                type="button"
                disabled={!dirty}
                onClick={saveDraft}
              >
                保存
              </button>
              <span className="rs-save-hint">{dirty ? '有未保存修改' : '已保存'}</span>
              <button
                className="cl-btn rs-print"
                type="button"
                onClick={() => window.print()}
              >
                导出 / 打印 PDF
              </button>
            </div>
          </div>

          <div className="rs-preview">
            <div className="rs-paper-clip">
              <ResumePaper
                profile={draft.profile}
                resume={{ ...activeResume, ...draft.resume }}
                materials={selectedMaterials}
              />
            </div>
          </div>
        </section>
      )}

      {tab === 'tracker' && (
        <section className="rs-section" aria-label="投递追踪">
          <div className="rs-sec-head">
            <div className="rs-sec-titles">
              <h3 className="rs-sec-title">投递追踪</h3>
              <p className="rs-sec-desc">按状态分列跟进每一次投递与面试。</p>
            </div>
            <button
              className="cl-btn cl-btn-primary"
              type="button"
              onClick={() => setApplicationModal(true)}
            >
              ＋ 新增投递
            </button>
          </div>

          <div className="rs-board">
            {STATUSES.map((st) => {
              const list = store.applications.filter((a) => a.status === st.id)
              return (
                <div className="rs-column" key={st.id}>
                  <div className="rs-column-head">
                    <span className="rs-column-title">{st.label}</span>
                    <span className="rs-column-count">{list.length}</span>
                  </div>
                  <div className="rs-column-body">
                    {list.length === 0 ? (
                      <p className="rs-board-empty">暂无记录</p>
                    ) : (
                      list.map((a) => (
                        <article className="rs-app" key={a.id}>
                          <h4 className="rs-app-company">{a.company}</h4>
                          <p className="rs-app-role">{a.role}</p>
                          {a.date && (
                            <p className="rs-app-date">{a.date.replace(/-/g, '.')}</p>
                          )}
                          {a.note && <p className="rs-app-note">{a.note}</p>}
                          <div className="rs-app-foot">
                            <select
                              className="rs-app-status"
                              value={a.status}
                              aria-label={`${a.company} 投递状态`}
                              onChange={(e) => changeStatus(a.id, e.target.value)}
                            >
                              {STATUSES.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                            <button
                              className="gm-icon-btn gm-icon-danger rs-app-del"
                              type="button"
                              title="删除投递"
                              aria-label={`删除投递 ${a.company}`}
                              onClick={() => deleteApplication(a.id)}
                            >
                              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <path
                                  d="M3 4h10M6.5 4V2.5h3V4M4 4l.6 9.5h6.8L12 4"
                                  stroke="currentColor"
                                  strokeWidth="1.4"
                                />
                              </svg>
                            </button>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {materialModal && (
        <MaterialModal
          material={materialModal.material}
          onSave={saveMaterial}
          onClose={() => setMaterialModal(null)}
        />
      )}

      {versionModal && (
        <VersionModal onSave={createVersion} onClose={() => setVersionModal(false)} />
      )}

      {applicationModal && (
        <ApplicationModal
          onSave={saveApplication}
          onClose={() => setApplicationModal(false)}
        />
      )}
    </main>
  )
}

export default Resume
