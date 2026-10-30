import { useEffect, useMemo, useRef, useState } from 'react'
import { useSyncExternalStore } from 'react'
import { loadJSON, saveJSON } from '../lib/data.js'
import { logActivity } from '../lib/activity.js'
import { authStore } from '../lib/auth.js'
import { useToast } from '../components/Toast.jsx'

/* ================= 常量与工具 ================= */

const CARDS_KEY = 'deepsea.cards.v1'
const DAY_MS = 86400000
const AGAIN_MS = 10 * 60 * 1000 // 「忘了」后 10 分钟内重新出现
const LETTERS = ['A', 'B', 'C', 'D']

const CARD_TYPES = [
  { key: 'flash', label: '抽认卡', tag: '问答' },
  { key: 'choice', label: '选择题', tag: '选择' },
  { key: 'word', label: '单词卡', tag: '单词' },
]

const GRADES = [
  { q: 1, label: '忘了' },
  { q: 3, label: '困难' },
  { q: 4, label: '良好' },
  { q: 5, label: '简单' },
]

const WORD_MODES = [
  { key: 'normal', label: '普通' },
  { key: 'example', label: '例句' },
  { key: 'spell', label: '拼写' },
]

const uid = () => crypto.randomUUID()

const emptyStore = () => ({ decks: [], cards: [] })

function normalizeStore(v) {
  if (!v || typeof v !== 'object') return emptyStore()
  return {
    decks: Array.isArray(v.decks) ? v.decks : [],
    cards: Array.isArray(v.cards) ? v.cards : [],
  }
}

const isDue = (card) => (card.due ?? 0) <= Date.now()

/* ================= SM-2 间隔重复算法 ================= */

/** 新 EF = 旧 EF + (0.1 - (5-q) * (0.08 + (5-q) * 0.02))，下限 1.3 */
function nextEf(ef, q) {
  return Math.max(1.3, (ef || 2.5) + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
}

/** 「简单」额外奖励系数：让 q=5 的间隔始终长于「良好」，避免两者显示相同天数 */
const EASY_BONUS = 1.3

/** 应用一次评分，返回卡片的调度字段（不修改原对象） */
function schedule(card, q, now = Date.now()) {
  if (q < 3) {
    // 回答不合格：重置学习轮次，10 分钟内重新出现
    return {
      ef: card.ef || 2.5,
      reps: 0,
      interval: 0,
      lapses: (card.lapses || 0) + 1,
      due: now + AGAIN_MS,
    }
  }
  const ef = nextEf(card.ef, q)
  const reps = (card.reps || 0) + 1
  const base =
    reps === 1 ? 1 : reps === 2 ? 6 : Math.max(Math.round((card.interval || 1) * ef), 1)
  const interval = Math.max(1, q === 5 ? Math.ceil(base * EASY_BONUS) : base)
  return { ef, reps, interval, lapses: card.lapses || 0, due: now + interval * DAY_MS }
}

/** 预览评分后下次到期时间（用于评分按钮提示） */
function previewDue(card, q) {
  if (q < 3) return '10 分钟'
  const s = schedule(card, q)
  return s.interval === 1 ? '1 天' : `${s.interval} 天`
}

/** 卡片到期状态的展示文案 */
function dueLabel(card) {
  if (isDue(card)) return '待复习'
  const left = card.due - Date.now()
  if (left < 3600000) return `${Math.max(1, Math.ceil(left / 60000))} 分钟后`
  const days = Math.ceil(left / DAY_MS)
  return days <= 1 ? '明天' : `${days} 天后`
}

function cardSummary(card) {
  if (card.type === 'word') return `${card.word} — ${card.meaning}`
  return card.q
}

const typeTag = (type) => CARD_TYPES.find((t) => t.key === type)?.tag ?? type

/* ================= 复习会话 ================= */

function ReviewSession({ deck, cards, onGrade, onExit, queueIds = null, embedded = false }) {
  const toast = useToast()
  // 队列在进入会话时固定；「忘了」的卡片会重新排到队尾
  // queueIds 由调用方指定（如单卡复习弹窗只复习一张卡），否则取全部到期卡
  const [queue, setQueue] = useState(
    () =>
      queueIds ??
      cards
        .filter(isDue)
        .sort((a, b) => (a.due ?? 0) - (b.due ?? 0))
        .map((c) => c.id),
  )
  const [pos, setPos] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [picked, setPicked] = useState(null)
  const [wordMode, setWordMode] = useState('normal')
  const [spell, setSpell] = useState('')
  const [spellState, setSpellState] = useState('typing') // typing | ok | bad | shown
  const [tally, setTally] = useState({ 1: 0, 3: 0, 4: 0, 5: 0 })

  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
  const currentId = queue[pos]
  const card = currentId ? cardMap.get(currentId) : null

  const resetPerCard = () => {
    setRevealed(false)
    setPicked(null)
    setSpell('')
    setSpellState('typing')
  }

  const handleGrade = (q) => {
    if (!card) return
    onGrade(card.id, q)
    setTally((t) => ({ ...t, [q]: t[q] + 1 }))
    const nextQueue = q < 3 ? [...queue, card.id] : queue
    setQueue(nextQueue)
    resetPerCard()
    if (pos + 1 >= nextQueue.length) {
      setPos(nextQueue.length)
    } else {
      setPos(pos + 1)
    }
  }

  const switchWordMode = (key) => {
    setWordMode(key)
    resetPerCard()
  }

  const flip = () => setRevealed((v) => !v)

  const pick = (key) => {
    if (picked != null) return
    setPicked(key)
    setRevealed(true)
  }

  const checkSpell = (e) => {
    e.preventDefault()
    if (!card || spellState !== 'typing' || !spell.trim()) return
    const target = (card.word[0] + spell).toLowerCase()
    const ok = target === card.word.toLowerCase()
    setSpellState(ok ? 'ok' : 'bad')
    setRevealed(true)
    if (ok) toast.success('拼写正确')
    else toast.error(`拼写有误，正确拼写是 ${card.word}`)
  }

  const revealSpell = () => {
    setSpellState('shown')
    setRevealed(true)
  }

  const handleExit = () => {
    const answered = Object.values(tally).reduce((a, b) => a + b, 0)
    if (answered > 0) logActivity('card_review', `${deck.name} · ${answered} 张`)
    onExit()
  }

  const total = queue.length
  const isFlashLike = card && card.type === 'flash'

  // 选择题卡数据（选项、正确项、解析均来自卡片字段）
  const choiceData =
    card && card.type === 'choice'
      ? { options: card.options, correct: card.answer, explain: card.explain, question: card.q }
      : null

  // 单词卡「普通 / 例句」直接展示全部内容，无需翻面即可评分
  const wordDirect = card && card.type === 'word' && wordMode !== 'spell'

  // 键盘快捷键：空格 / 回车翻面，1–4 分别对应忘了 / 困难 / 良好 / 简单
  const actionsRef = useRef(null)
  useEffect(() => {
    actionsRef.current = {
      flip,
      grade: handleGrade,
      canFlip: Boolean(isFlashLike),
      canGrade: Boolean(revealed || wordDirect),
    }
  })
  useEffect(() => {
    const onKey = (e) => {
      const el = e.target
      if (el instanceof HTMLElement) {
        if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      }
      const actions = actionsRef.current
      if (!actions) return
      if (e.key === ' ' || e.key === 'Enter') {
        // 焦点在按钮或卡片上时交给原生行为，避免一次按键翻两次
        if (
          el instanceof HTMLElement &&
          (el.tagName === 'BUTTON' || el.closest('[role="button"]'))
        ) {
          return
        }
        if (!actions.canFlip) return
        e.preventDefault()
        actions.flip()
        return
      }
      if (actions.canGrade && /^[1-4]$/.test(e.key)) {
        e.preventDefault()
        actions.grade([1, 3, 4, 5][Number(e.key) - 1])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const spellChars = card && card.type === 'word' ? card.word.split('') : []

  const Root = embedded ? 'div' : 'main'

  return (
    <Root className={embedded ? 'fc-embed' : 'fc'}>
      {!embedded && (
        <div className="fc-review-head">
          <div className="fc-review-info">
            <span className="fc-review-deck">{deck.name}</span>
            <span className="fc-progress-text">
              {Math.min(pos, total)} / {total} · SM-2
            </span>
          </div>
          <div className="fc-progress" aria-hidden="true">
            <span style={{ width: `${total ? (Math.min(pos, total) / total) * 100 : 0}%` }} />
          </div>
          <button className="fc-btn" onClick={handleExit}>
            退出复习
          </button>
        </div>
      )}

      {card ? (
        <>
          {card.type === 'word' && (
            <div className="fc-tabs" role="tablist" aria-label="单词卡模式">
              {WORD_MODES.map((m) => (
                <button
                  key={m.key}
                  role="tab"
                  aria-selected={wordMode === m.key}
                  className={`fc-tab${wordMode === m.key ? ' on' : ''}`}
                  onClick={() => switchWordMode(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {/* 抽认卡 —— 点击翻面 */}
          {isFlashLike && (
            <>
              <div
                className={`fc-card${revealed ? ' is-back' : ''}`}
                role="button"
                tabIndex={0}
                onClick={flip}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    flip()
                  }
                }}
              >
                {revealed ? (
                  <div className="fc-face" key="back">
                    <span className="fc-badge fc-badge-inverse">背面 · 答案</span>
                    <p className="fc-a">{card.a}</p>
                    <span className="fc-foot">
                      {card.source ? `来源：${card.source}` : '点击卡片返回问题'}
                    </span>
                  </div>
                ) : (
                  <div className="fc-face" key="front">
                    <span className="fc-badge">正面 · 提问</span>
                    <p className="fc-q">{card.q}</p>
                    <span className="fc-foot">点击卡片或按空格翻面 →</span>
                  </div>
                )}
              </div>
              <p className="fc-card-caption">
                {revealed ? '已翻到背面，再点一次返回问题' : '正面 · 先尝试回忆，再点击翻面'}
              </p>
            </>
          )}

          {/* 单词卡·普通 —— 音标 + 释义，直接展示 */}
          {card.type === 'word' && wordMode === 'normal' && (
            <>
              <div className="fc-card is-static">
                <div className="fc-face">
                  <span className="fc-badge">{deck.name}</span>
                  <div className="fc-word-front">
                    <span className="fc-word-term">{card.word}</span>
                    {card.phonetic && <span className="fc-word-phon">{card.phonetic}</span>}
                  </div>
                  {card.pos && <p className="fc-word-pos">{card.pos}</p>}
                  <p className="fc-word-meaning">{card.meaning}</p>
                </div>
              </div>
              <p className="fc-card-caption">音标 · 释义 — 直接为这张卡评分</p>
            </>
          )}

          {/* 单词卡·例句 —— 语境记忆 */}
          {card.type === 'word' && wordMode === 'example' && (
            <>
              <div className="fc-card is-static">
                <div className="fc-face">
                  <span className="fc-badge">例句</span>
                  <div className="fc-word-front">
                    <span className="fc-word-term">{card.word}</span>
                    {card.phonetic && <span className="fc-word-phon">{card.phonetic}</span>}
                  </div>
                  {card.example ? (
                    <p className="fc-q fc-q-sm">{card.example}</p>
                  ) : (
                    <p className="fc-word-pos">这张卡还没有填写例句，可在编辑中补充</p>
                  )}
                  <span className="fc-foot">{card.meaning}</span>
                </div>
              </div>
              <p className="fc-card-caption">例句 · 在语境中记忆 — 直接为这张卡评分</p>
            </>
          )}

          {/* 选择题卡 */}
          {choiceData && (
            <>
              <div className="fc-card is-static">
                <div className="fc-face">
                  <span className="fc-badge">{deck.name}</span>
                  <p className="fc-q">{choiceData.question}</p>
                  <div className="fc-choices">
                    {choiceData.options.map((opt) => {
                      const isCorrect = opt.key === choiceData.correct
                      const cls =
                        picked == null
                          ? ''
                          : isCorrect
                            ? 'correct'
                            : opt.key === picked
                              ? 'wrong'
                              : 'dim'
                      return (
                        <button
                          key={opt.key}
                          className={`fc-choice ${cls}`}
                          disabled={picked != null}
                          onClick={() => pick(opt.key)}
                        >
                          <span className="fc-choice-key">{opt.key}</span>
                          <span>{opt.text}</span>
                          {picked != null && isCorrect && (
                            <span className="fc-choice-mark">✓</span>
                          )}
                          {picked != null && opt.key === picked && !isCorrect && (
                            <span className="fc-choice-mark">×</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                  {picked != null && choiceData.explain && (
                    <div className="fc-explain">{choiceData.explain}</div>
                  )}
                </div>
              </div>
              <p className="fc-card-caption">
                {picked == null ? '选择一个答案' : '根据回忆质量为这张卡评分'}
              </p>
            </>
          )}

          {/* 单词卡·拼写 */}
          {card.type === 'word' && wordMode === 'spell' && (
            <>
              <div className="fc-card is-static">
                <div className="fc-face">
                  <span className="fc-badge">听写 · 拼写</span>
                  <p className="fc-q fc-q-sm">{card.meaning}</p>
                  {card.pos && <p className="fc-word-pos">{card.pos}</p>}
                  <div className="fc-spell-slots" aria-hidden="true">
                    {spellChars.map((ch, i) => (
                      <span
                        key={i}
                        className={`fc-slot${i === 0 ? ' fixed' : ''}${
                          spellState === 'ok' ? ' ok' : ''
                        }${spellState === 'bad' || spellState === 'shown' ? ' bad' : ''}`}
                      >
                        {i === 0 ? ch : spell[i - 1] || ''}
                      </span>
                    ))}
                  </div>
                  {spellState === 'typing' ? (
                    <form className="fc-spell-form" onSubmit={checkSpell}>
                      <input
                        className="fc-spell-input"
                        value={spell}
                        autoFocus
                        placeholder={`输入剩余 ${Math.max(0, spellChars.length - 1)} 个字母，回车核对`}
                        maxLength={Math.max(0, spellChars.length - 1)}
                        onChange={(e) => setSpell(e.target.value.toLowerCase())}
                      />
                      <button type="submit" className="fc-btn" disabled={!spell.trim()}>
                        核对
                      </button>
                      <button type="button" className="fc-btn" onClick={revealSpell}>
                        显示答案
                      </button>
                    </form>
                  ) : (
                    <p className={`fc-spell-result ${spellState}`}>
                      {spellState === 'ok' ? '拼写正确' : `正确拼写：${card.word}`}
                    </p>
                  )}
                  {spellState !== 'typing' && card.example && (
                    <p className="fc-word-example">{card.example}</p>
                  )}
                  <span className="fc-foot">根据释义拼写单词</span>
                </div>
              </div>
              <p className="fc-card-caption">
                {spellState === 'typing' ? '根据释义输入单词拼写' : '根据回忆质量为这张卡评分'}
              </p>
            </>
          )}

          {/* 评分按钮 —— 翻面 / 作答 / 单词卡直展后出现 */}
          {(revealed || wordDirect) && (
            <>
              <div className="fc-grades">
                {GRADES.map((g, i) => (
                  <button
                    key={g.q}
                    className={`fc-grade${g.q < 3 ? ' again' : ''}${
                      g.q === 5 ? ' easy' : ''
                    }`}
                    title={`${g.label}（快捷键 ${i + 1}）`}
                    onClick={() => handleGrade(g.q)}
                  >
                    <span className="fc-grade-label">{g.label}</span>
                    <span className="fc-grade-due">{previewDue(card, g.q)}后</span>
                  </button>
                ))}
              </div>
              <p className="fc-kbd-hint">
                按 1–4 评分{isFlashLike ? ' · 空格翻面' : ''}
              </p>
            </>
          )}
        </>
      ) : (
        <div className="fc-done">
          <span className="fc-done-num">{Object.values(tally).reduce((a, b) => a + b, 0)}</span>
          <p className="fc-done-text">本轮复习完成 — {deck.name}</p>
          <div className="fc-done-stats">
            {GRADES.map((g) => (
              <span key={g.q}>
                {g.label} <b>{tally[g.q]}</b>
              </span>
            ))}
          </div>
          <div className="fc-done-actions">
            <button className="fc-btn fc-btn-main" onClick={handleExit}>
              {embedded ? '关闭复习' : '返回总览'}
            </button>
          </div>
        </div>
      )}
    </Root>
  )
}

/* ================= 卡片编辑弹窗 ================= */

const EMPTY_OPTION = { key: 'A', text: '' }

function CardModal({ deck, card, onClose, onSubmit }) {
  const toast = useToast()
  const [type, setType] = useState(card?.type ?? 'flash')
  const [f, setF] = useState(() => ({
    q: card?.q ?? '',
    a: card?.a ?? '',
    source: card?.source ?? '',
    options:
      card?.options ?? LETTERS.map((key) => ({ ...EMPTY_OPTION, key })),
    answer: card?.answer ?? 'A',
    explain: card?.explain ?? '',
    word: card?.word ?? '',
    phonetic: card?.phonetic ?? '',
    pos: card?.pos ?? '',
    meaning: card?.meaning ?? '',
    example: card?.example ?? '',
  }))

  const set = (patch) => setF((prev) => ({ ...prev, ...patch }))
  const setOption = (key, text) =>
    set({ options: f.options.map((o) => (o.key === key ? { ...o, text } : o)) })

  const valid =
    (type === 'flash' && f.q.trim() && f.a.trim()) ||
    (type === 'choice' &&
      f.q.trim() &&
      f.options.every((o) => o.text.trim()) &&
      LETTERS.includes(f.answer)) ||
    (type === 'word' && f.word.trim() && f.meaning.trim())

  const submit = (e) => {
    e.preventDefault()
    if (!valid) {
      toast.error('请完整填写卡片内容')
      return
    }
    const base = card
      ? { ...card, type }
      : {
          id: uid(),
          deckId: deck.id,
          type,
          ef: 2.5,
          interval: 0,
          reps: 0,
          lapses: 0,
          due: Date.now(),
          createdAt: Date.now(),
        }
    if (type === 'flash') {
      onSubmit({ ...base, q: f.q.trim(), a: f.a.trim(), source: f.source.trim() })
    } else if (type === 'choice') {
      onSubmit({
        ...base,
        q: f.q.trim(),
        options: f.options.map((o) => ({ key: o.key, text: o.text.trim() })),
        answer: f.answer,
        explain: f.explain.trim(),
      })
    } else {
      onSubmit({
        ...base,
        word: f.word.trim(),
        phonetic: f.phonetic.trim(),
        pos: f.pos.trim(),
        meaning: f.meaning.trim(),
        example: f.example.trim(),
      })
    }
  }

  return (
    <div className="cl-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cl-modal" role="dialog" aria-label={card ? '编辑卡片' : '添加卡片'}>
        <div className="cl-modal-head">
          <span className="cl-modal-title">
            {card ? '编辑卡片' : '添加卡片'} — {deck.name}
          </span>
          <button className="cl-modal-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <form className="cl-modal-body" onSubmit={submit}>
          <div className="fc-tabs" role="tablist" aria-label="卡片类型">
            {CARD_TYPES.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={type === t.key}
                className={`fc-tab${type === t.key ? ' on' : ''}`}
                onClick={() => setType(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {type === 'flash' && (
            <>
              <label className="cl-field">
                <span className="cl-field-label">问题 *</span>
                <textarea
                  className="fc-textarea"
                  value={f.q}
                  onChange={(e) => set({ q: e.target.value })}
                  placeholder="正面提出的问题"
                  autoFocus
                />
              </label>
              <label className="cl-field">
                <span className="cl-field-label">答案 *</span>
                <textarea
                  className="fc-textarea"
                  value={f.a}
                  onChange={(e) => set({ a: e.target.value })}
                  placeholder="背面的答案"
                />
              </label>
              <label className="cl-field">
                <span className="cl-field-label">来源（可选）</span>
                <input
                  className="cl-input"
                  value={f.source}
                  onChange={(e) => set({ source: e.target.value })}
                  placeholder="如：教材第 3 章"
                />
              </label>
            </>
          )}

          {type === 'choice' && (
            <>
              <label className="cl-field">
                <span className="cl-field-label">题目 *</span>
                <textarea
                  className="fc-textarea"
                  value={f.q}
                  onChange={(e) => set({ q: e.target.value })}
                  placeholder="选择题的题干"
                  autoFocus
                />
              </label>
              {f.options.map((o) => (
                <label className="cl-field" key={o.key}>
                  <span className="cl-field-label">选项 {o.key} *</span>
                  <input
                    className="cl-input"
                    value={o.text}
                    onChange={(e) => setOption(o.key, e.target.value)}
                  />
                </label>
              ))}
              <div className="cl-field">
                <span className="cl-field-label">正确答案 *</span>
                <div className="fc-answer-row">
                  {LETTERS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`fc-answer-pick${f.answer === key ? ' on' : ''}`}
                      onClick={() => set({ answer: key })}
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>
              <label className="cl-field">
                <span className="cl-field-label">解析（可选）</span>
                <textarea
                  className="fc-textarea"
                  value={f.explain}
                  onChange={(e) => set({ explain: e.target.value })}
                  placeholder="答题后展示的解析说明"
                />
              </label>
            </>
          )}

          {type === 'word' && (
            <>
              <div className="cl-field-row">
                <label className="cl-field">
                  <span className="cl-field-label">单词 *</span>
                  <input
                    className="cl-input"
                    value={f.word}
                    onChange={(e) => set({ word: e.target.value })}
                    placeholder="analyze"
                    autoFocus
                  />
                </label>
                <label className="cl-field">
                  <span className="cl-field-label">音标（可选）</span>
                  <input
                    className="cl-input"
                    value={f.phonetic}
                    onChange={(e) => set({ phonetic: e.target.value })}
                    placeholder="/ˈænəlaɪz/"
                  />
                </label>
              </div>
              <div className="cl-field-row">
                <label className="cl-field">
                  <span className="cl-field-label">词性（可选）</span>
                  <input
                    className="cl-input"
                    value={f.pos}
                    onChange={(e) => set({ pos: e.target.value })}
                    placeholder="v. 动词"
                  />
                </label>
                <label className="cl-field">
                  <span className="cl-field-label">释义 *</span>
                  <input
                    className="cl-input"
                    value={f.meaning}
                    onChange={(e) => set({ meaning: e.target.value })}
                    placeholder="分析；细察"
                  />
                </label>
              </div>
              <label className="cl-field">
                <span className="cl-field-label">例句（可选）</span>
                <input
                  className="cl-input"
                  value={f.example}
                  onChange={(e) => set({ example: e.target.value })}
                  placeholder="We should analyze the cause of the failure."
                />
              </label>
              <p className="fc-modal-note">
                单词卡支持普通 / 选择 / 拼写三种复习模式，释义同时作为选择题干扰项词库。
              </p>
            </>
          )}

          <div className="cl-modal-actions">
            <button type="button" className="cl-btn" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="cl-btn cl-btn-primary" disabled={!valid}>
              {card ? '保存修改' : '添加卡片'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/* ================= 页面 ================= */

function Flashcards() {
  const toast = useToast()
  const [store, setStore] = useState(emptyStore)
  const [loaded, setLoaded] = useState(false)
  const [deckText, setDeckText] = useState('')
  const [expanded, setExpanded] = useState(null)
  const [modal, setModal] = useState(null) // { deck, card }
  const [singleReview, setSingleReview] = useState(null) // { deck, card } — 单卡复习弹窗
  const [reviewDeck, setReviewDeck] = useState(null)
  const user = useSyncExternalStore(authStore.subscribe, authStore.getUser)

  // 挂载时从服务端拉取（未登录则为空）
  useEffect(() => {
    let cancelled = false
    loadJSON(CARDS_KEY, emptyStore())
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
    if (loaded) saveJSON(CARDS_KEY, store)
  }, [store, loaded])

  const cardsByDeck = useMemo(() => {
    const m = new Map()
    for (const c of store.cards) {
      if (!m.has(c.deckId)) m.set(c.deckId, [])
      m.get(c.deckId).push(c)
    }
    return m
  }, [store.cards])

  const totals = useMemo(() => {
    const due = store.cards.filter(isDue).length
    return { decks: store.decks.length, cards: store.cards.length, due }
  }, [store])

  const addDeck = (e) => {
    e.preventDefault()
    const name = deckText.trim()
    if (!name) {
      toast.error('请先填写卡组名称')
      return
    }
    setStore((s) => ({
      ...s,
      decks: [...s.decks, { id: uid(), name, createdAt: Date.now() }],
    }))
    setDeckText('')
    toast.success('卡组已创建')
  }

  const removeDeck = (deckId) => {
    setStore((s) => ({
      decks: s.decks.filter((d) => d.id !== deckId),
      cards: s.cards.filter((c) => c.deckId !== deckId),
    }))
  }

  const removeCard = (cardId) => {
    setStore((s) => ({ ...s, cards: s.cards.filter((c) => c.id !== cardId) }))
  }

  const upsertCard = (card) => {
    const exists = store.cards.some((c) => c.id === card.id)
    setStore((s) => ({
      ...s,
      cards: exists
        ? s.cards.map((c) => (c.id === card.id ? card : c))
        : [...s.cards, card],
    }))
    setModal(null)
    toast.success(exists ? '卡片已更新' : '卡片已添加')
  }

  const gradeCard = (cardId, q) => {
    setStore((s) => ({
      ...s,
      cards: s.cards.map((c) => (c.id === cardId ? { ...c, ...schedule(c, q) } : c)),
    }))
  }

  // 复习视图
  if (reviewDeck) {
    return (
      <ReviewSession
        deck={reviewDeck}
        cards={cardsByDeck.get(reviewDeck.id) ?? []}
        onGrade={gradeCard}
        onExit={() => setReviewDeck(null)}
      />
    )
  }

  return (
    <main className="fc">
      <header className="gm-head">
        <p className="gm-caption">闪卡记忆 / FLASHCARDS</p>
        <h1 className="gm-title">
          闪卡<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          用抽认卡、选择题与单词卡构建长期记忆 — 内置 SM-2 间隔重复算法，自动安排每次复习的时间点。
        </p>
        <p className="gm-sub">
          复习后为卡片打分（忘了 / 困难 / 良好 / 简单），算法据此拉开复习间隔：越熟悉的卡片，下次出现得越晚。
        </p>
        {!user && <p className="fc-guest">游客模式 — 数据不会保存，登录后可持久化并多端同步</p>}
      </header>

      <div className="gm-stats">
        <div className="gm-stat">
          <span className="gm-stat-num">{String(totals.decks).padStart(2, '0')}</span>
          <span className="gm-stat-label">卡组</span>
        </div>
        <div className="gm-stat">
          <span className="gm-stat-num">{String(totals.cards).padStart(2, '0')}</span>
          <span className="gm-stat-label">卡片总数</span>
        </div>
        <div className="gm-stat">
          <span className="gm-stat-num">{String(totals.due).padStart(2, '0')}</span>
          <span className="gm-stat-label">今日到期</span>
        </div>
      </div>

      <form className="gm-add" onSubmit={addDeck}>
        <span className="gm-add-tag">DECK</span>
        <input
          value={deckText}
          onChange={(e) => setDeckText(e.target.value)}
          placeholder="新建卡组，如：考研英语 · 核心词汇"
          maxLength={40}
        />
        <button type="submit">
          新建卡组
          <span className="gm-add-enter" aria-hidden="true">↵</span>
        </button>
      </form>

      {store.decks.length === 0 ? (
        <div className="gm-empty">
          <span className="gm-empty-num">00</span>
          <p className="gm-empty-text">还没有卡组</p>
          <span className="gm-empty-hint">NO DECKS — CREATE ONE ABOVE</span>
        </div>
      ) : (
        <div className="gm-list">
          {store.decks.map((deck, i) => {
            const deckCards = cardsByDeck.get(deck.id) ?? []
            const dueCount = deckCards.filter(isDue).length
            const newCount = deckCards.filter((c) => (c.reps ?? 0) === 0).length
            const isOpen = expanded === deck.id
            return (
              <article className="gm-card" key={deck.id}>
                <header className="gm-card-head">
                  <span className="gm-card-num">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="gm-card-title">{deck.name}</h3>
                  <span className="gm-card-actions">
                    <button
                      type="button"
                      className="gm-icon-btn"
                      title="添加卡片"
                      onClick={() => setModal({ deck, card: null })}
                    >
                      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path
                          d="M8 3v10M3 8h10"
                          stroke="currentColor"
                          strokeWidth="1.4"
                        />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="gm-icon-btn gm-icon-danger"
                      title="删除卡组"
                      onClick={() => removeDeck(deck.id)}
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

                <div className="fc-deck-meta">
                  <span>
                    卡片 <b>{deckCards.length}</b>
                  </span>
                  <span>
                    新卡 <b>{newCount}</b>
                  </span>
                  <span className={dueCount > 0 ? 'is-due' : ''}>
                    今日到期 <b>{dueCount}</b>
                  </span>
                </div>

                <div className="fc-deck-actions">
                  <button
                    type="button"
                    className="fc-btn fc-btn-main"
                    disabled={dueCount === 0}
                    onClick={() => setReviewDeck(deck)}
                  >
                    开始复习
                  </button>
                  <button
                    type="button"
                    className="fc-btn"
                    onClick={() => setModal({ deck, card: null })}
                  >
                    添加卡片
                  </button>
                  {deckCards.length > 0 && (
                    <button
                      type="button"
                      className="fc-btn"
                      onClick={() => setExpanded(isOpen ? null : deck.id)}
                    >
                      {isOpen ? '收起清单' : `卡片清单 · ${deckCards.length}`}
                    </button>
                  )}
                </div>

                {isOpen && (
                  <div className="fc-cardlist">
                    {deckCards.map((c) => (
                      <div
                        className="fc-cardrow is-click"
                        key={c.id}
                        role="button"
                        tabIndex={0}
                        title="点击复习这张卡片"
                        onClick={() => setSingleReview({ deck, card: c })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSingleReview({ deck, card: c })
                          }
                        }}
                      >
                        <span className="fc-cardrow-type">{typeTag(c.type)}</span>
                        <span className="fc-cardrow-text">{cardSummary(c)}</span>
                        <span
                          className={`fc-cardrow-due${isDue(c) ? ' is-due' : ''}`}
                        >
                          {dueLabel(c)}
                        </span>
                        <button
                          type="button"
                          className="gm-icon-btn"
                          title="编辑卡片"
                          onClick={(e) => {
                            e.stopPropagation()
                            setModal({ deck, card: c })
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
                          title="删除卡片"
                          onClick={(e) => {
                            e.stopPropagation()
                            removeCard(c.id)
                          }}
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
                    ))}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {modal && (
        <CardModal
          deck={modal.deck}
          card={modal.card}
          onClose={() => setModal(null)}
          onSubmit={upsertCard}
        />
      )}

      {singleReview && (
        <div
          className="cl-overlay"
          onMouseDown={(e) => e.target === e.currentTarget && setSingleReview(null)}
        >
          <div className="cl-modal fc-review-modal" role="dialog" aria-label="卡片复习">
            <div className="cl-modal-head">
              <span className="cl-modal-title">
                卡片复习 — {singleReview.deck.name}
              </span>
              <button
                className="cl-modal-close"
                onClick={() => setSingleReview(null)}
                aria-label="关闭"
              >
                ×
              </button>
            </div>
            <div className="fc-review-modal-body">
              <ReviewSession
                key={singleReview.card.id}
                deck={singleReview.deck}
                cards={cardsByDeck.get(singleReview.deck.id) ?? []}
                queueIds={[singleReview.card.id]}
                embedded
                onGrade={gradeCard}
                onExit={() => setSingleReview(null)}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

export default Flashcards
