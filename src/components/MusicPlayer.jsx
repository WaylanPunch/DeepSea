import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 本地音乐播放器 — 读取本地音频文件 / 文件夹，纯前端播放，不上传。
 *
 * - 优先使用 File System Access API（Chrome / Edge），不支持时回退 <input type="file">
 * - 文件以 ObjectURL 供 <audio> 播放，移除曲目或卸载组件时统一 revoke
 * - 循环模式：list 列表循环 / one 单曲循环 / shuffle 随机
 * - 音量与循环模式存 localStorage（设备偏好，不入库）；曲目列表仅会话内有效
 */

const AUDIO_EXT = /\.(mp3|wav|ogg|oga|flac|m4a|aac|opus|webm|m4b)$/i

/* 内置曲库：public/sounds 下的静态音频，按分组维护，中文显示名可控可排序 */
const BUILTIN_GROUPS = [
  {
    key: 'white-noise',
    label: '白噪声',
    tracks: [
      { name: '雨夜雷声', file: 'the-continuous-sound-of-the-beginning-of-rain-with-a-thunderstorm.mp3' },
      { name: '夜雷剧场', file: 'atmospheric-sound-of-a-thunderstorm-at-night-for-the-theater.mp3' },
      { name: '南美雨林', file: 'south-american-jungle-evening-sounds-light-rain.mp3' },
      { name: '暴雨惊雷', file: 'sound-of-heavy-rain-with-thunder.mp3' },
    ],
  },
  {
    key: 'classic-music',
    label: '古典音乐',
    tracks: [
      { name: '镜中之艺', file: 'From_The_Art_Of_Mirrors.mp3' },
      { name: '宁静', file: 'Tranquility.mp3' },
      { name: '深度冥想', file: 'Deep_Meditation.mp3' },
      { name: '疗愈之水', file: 'Healing_Water.mp3' },
      { name: '静谧清晨', file: 'The_Quiet_Morning.mp3' },
    ],
  },
]

/* 把内置曲库平铺成播放列表 */
function builtinTracks() {
  const list = []
  for (const g of BUILTIN_GROUPS) {
    for (const t of g.tracks) {
      list.push({
        id: `builtin-${g.key}-${t.file}`,
        name: t.name,
        url: `/sounds/${g.key}/${t.file}`,
        group: g.key,
        groupLabel: g.label,
        builtin: true,
      })
    }
  }
  return list
}
const AUDIO_PICKER_TYPES = [
  {
    description: '音频文件',
    accept: {
      'audio/*': ['.mp3', '.wav', '.ogg', '.oga', '.flac', '.m4a', '.aac', '.opus', '.webm', '.m4b'],
    },
  },
]
const PREFS_KEY = 'task-index.music-prefs.v1'
const MAX_META_SCAN = 200 // 后台读取时长元数据的曲目上限，避免超大文件夹卡顿

const LOOP_ORDER = ['list', 'one', 'shuffle']
const LOOP_LABEL = { list: '列表循环', one: '单曲循环', shuffle: '随机播放' }
const LOOP_EN = { list: 'LOOP ALL', one: 'LOOP ONE', shuffle: 'SHUFFLE' }

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/* 去掉文件扩展名，用于用户添加的本地曲目命名 */
function trackName(fileName) {
  return fileName.replace(/\.[^.]+$/, '')
}

function fmt(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/* 递归遍历文件夹句柄，收集音频文件 */
async function walkDir(dirHandle, out) {
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file') {
      if (AUDIO_EXT.test(entry.name)) out.push(await entry.getFile())
    } else if (entry.kind === 'directory') {
      await walkDir(entry, out)
    }
  }
}

function MusicPlayer() {
  const [tracks, setTracks] = useState(() => builtinTracks()) // { id, name, url, file, group?, groupLabel?, builtin? }
  const [index, setIndex] = useState(() => {
    const t = builtinTracks()
    return t.length ? 0 : -1
  })
  const [playing, setPlaying] = useState(false)
  const [curTime, setCurTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [durations, setDurations] = useState({}) // id -> 秒，后台懒加载
  const [volume, setVolume] = useState(() => loadPrefs()?.volume ?? 0.8)
  const [loop, setLoop] = useState(() => loadPrefs()?.loop ?? 'list')
  const [listOpen, setListOpen] = useState(true)

  const audioRef = useRef(null)
  const fileInputRef = useRef(null)
  const dirInputRef = useRef(null)
  const idRef = useRef(0)
  const tracksRef = useRef(tracks)
  tracksRef.current = tracks
  const indexRef = useRef(index)
  indexRef.current = index

  const current = index >= 0 ? tracks[index] : null

  /* ---------- 偏好持久化 ---------- */
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ volume, loop }))
    } catch {
      /* 隐私模式等场景静默 */
    }
  }, [volume, loop])

  /* ---------- 卸载时回收所有 ObjectURL（仅用户添加的本地文件） ---------- */
  useEffect(() => {
    return () => {
      tracksRef.current.forEach((t) => {
        if (!t.builtin) URL.revokeObjectURL(t.url)
      })
    }
  }, [])

  /* ---------- 后台懒加载每首曲目的时长 ----------
     probe 元素必须强引用到回调触发，否则未挂载的 Audio 可能在
     loadedmetadata 派发前被 GC；回调里必须先摘事件再清 src，
     否则 src='' 会反复触发 error 形成事件风暴，饿死其他加载 */
  const metaRef = useRef({ loading: new Set(), alive: new Set() })
  useEffect(() => {
    const m = metaRef.current
    for (const t of tracks) {
      if (durations[t.id] != null || m.loading.has(t.id)) continue
      if (m.loading.size >= MAX_META_SCAN) break
      m.loading.add(t.id)
      const probe = new Audio()
      m.alive.add(probe)
      probe.preload = 'metadata'
      const release = () => {
        probe.onloadedmetadata = null
        probe.onerror = null
        m.alive.delete(probe)
        probe.removeAttribute('src')
        probe.load()
      }
      probe.onloadedmetadata = () => {
        const dur = probe.duration
        release()
        if (Number.isFinite(dur)) {
          setDurations((d) => (d[t.id] == null ? { ...d, [t.id]: dur } : d))
        }
      }
      probe.onerror = release
      probe.src = t.url
    }
  }, [tracks, durations])

  /* ---------- 音量同步到 audio 元素 ---------- */
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume
  }, [volume])

  /* ---------- 单曲循环由 audio.loop 原生处理 ---------- */
  useEffect(() => {
    if (audioRef.current) audioRef.current.loop = loop === 'one'
  }, [loop, index])

  /* ---------- 切歌时重置进度并按需自动播放 ---------- */
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    setCurTime(0)
    setDuration(0)
    if (!current) {
      audio.removeAttribute('src')
      audio.load()
      return
    }
    // src 由 JSX 绑定；切换后若处于播放状态则继续播放
    if (playing) {
      // 切歌瞬间 play() 可能被浏览器以 AbortError 拒绝（旧 play 请求被新 load 打断），
      // 这是正常竞争不应吞掉播放状态；只有 NotAllowedError 才说明被自动播放策略拦截
      audio.play().catch((err) => {
        if (err?.name === 'NotAllowedError') setPlaying(false)
      })
    }
    // Media Session：系统级媒体信息
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.name,
        artist: '本地音乐',
        album: '深海工作区 · 专注音乐',
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, current?.id])

  /* ---------- 文件选择 ---------- */
  const addFiles = useCallback((files) => {
    const audioFiles = files.filter((f) => AUDIO_EXT.test(f.name) || f.type.startsWith('audio/'))
    if (!audioFiles.length) return
    setTracks((prev) => {
      const next = [
        ...prev,
        ...audioFiles.map((f) => ({
          id: ++idRef.current,
          name: trackName(f.name),
          url: URL.createObjectURL(f),
          file: f,
          group: 'local',
          groupLabel: '本地曲目',
        })),
      ]
      return next
    })
    // 首次添加时自动定位到第一首（不自动播放，等用户按播放）
    setIndex((i) => (i === -1 ? 0 : i))
    setListOpen(true)
  }, [])

  const pickFiles = async () => {
    if (window.showOpenFilePicker) {
      try {
        const handles = await window.showOpenFilePicker({
          multiple: true,
          types: AUDIO_PICKER_TYPES,
        })
        addFiles(await Promise.all(handles.map((h) => h.getFile())))
      } catch {
        /* 用户取消 */
      }
    } else {
      fileInputRef.current?.click()
    }
  }

  const pickFolder = async () => {
    if (window.showDirectoryPicker) {
      try {
        const dir = await window.showDirectoryPicker()
        const files = []
        await walkDir(dir, files)
        files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
        addFiles(files)
      } catch {
        /* 用户取消 */
      }
    } else {
      dirInputRef.current?.click()
    }
  }

  const onInputChange = (e) => {
    addFiles(Array.from(e.target.files || []))
    e.target.value = ''
  }

  /* ---------- 播放控制 ---------- */
  const togglePlay = () => {
    const audio = audioRef.current
    if (!audio || !current) return
    if (playing) {
      audio.pause()
    } else {
      audio.play().catch((err) => {
        if (err?.name === 'NotAllowedError') setPlaying(false)
      })
    }
  }

  const stepTo = useCallback(
    (nextIndex, autoplay = true) => {
      const len = tracksRef.current.length
      if (!len) return
      const target = ((nextIndex % len) + len) % len
      const wasPlaying = playing
      setIndex(target)
      if (!autoplay && !wasPlaying) setPlaying(false)
      else if (autoplay || wasPlaying) setPlaying(true)
    },
    [playing],
  )

  const next = useCallback(
    (autoplay = true) => {
      const len = tracksRef.current.length
      if (!len) return
      if (loop === 'shuffle' && len > 1) {
        let r = indexRef.current
        while (r === indexRef.current) r = Math.floor(Math.random() * len)
        stepTo(r, autoplay)
      } else {
        stepTo(indexRef.current + 1, autoplay)
      }
    },
    [loop, stepTo],
  )

  const prev = () => {
    const audio = audioRef.current
    // 已播放超过 3 秒时，"上一首"先回到本曲开头
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      return
    }
    stepTo(index - 1)
  }

  const onEnded = () => {
    // loop==='one' 由 audio.loop 处理，不会触发 ended
    next(true)
  }

  const seek = (e) => {
    const audio = audioRef.current
    const v = Number(e.target.value)
    if (audio && Number.isFinite(v)) {
      audio.currentTime = v
      setCurTime(v)
    }
  }

  const removeTrack = (id) => {
    setTracks((prev) => {
      const i = prev.findIndex((t) => t.id === id)
      if (i === -1) return prev
      const target = prev[i]
      if (!target.builtin) URL.revokeObjectURL(target.url)
      const next = prev.filter((t) => t.id !== id)
      // 修正当前索引
      if (i === indexRef.current) {
        setPlaying(false)
        setIndex(next.length ? Math.min(i, next.length - 1) : -1)
      } else if (i < indexRef.current) {
        setIndex(indexRef.current - 1)
      }
      return next
    })
  }

  /* 清空列表：移除所有曲目（内置和本地） */
  const clearAll = () => {
    tracksRef.current.forEach((t) => {
      if (!t.builtin) URL.revokeObjectURL(t.url)
    })
    setTracks([])
    setIndex(-1)
    setPlaying(false)
    setDurations({})
  }

  const pct = duration > 0 ? (curTime / duration) * 100 : 0

  return (
    <section className={`mp${playing ? ' playing' : ''}`} aria-label="本地音乐播放器">
      <div className="mp-head">
        <p className="mp-caption">专注音乐 / FOCUS MUSIC</p>
        <div className="mp-head-actions">
          <button type="button" className="mp-btn-mini" onClick={pickFiles}>
            添加文件
          </button>
          <button type="button" className="mp-btn-mini" onClick={pickFolder}>
            添加文件夹
          </button>
        </div>
      </div>

      {/* 隐藏的回退文件输入（不支持 File System Access API 时使用） */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.oga,.flac,.m4a,.aac,.opus,.webm,.m4b"
        multiple
        hidden
        onChange={onInputChange}
      />
      <input
        ref={dirInputRef}
        type="file"
        webkitdirectory=""
        hidden
        onChange={onInputChange}
      />

      {!tracks.length ? (
        <div className="mp-empty">
          <p className="mp-empty-num" aria-hidden="true">
            ♪
          </p>
          <p className="mp-empty-text">还没有曲目</p>
          <p className="mp-empty-hint">
            选择本地音频文件，或整个音乐文件夹（仅在本机播放，不会上传）
          </p>
          <div className="mp-empty-actions">
            <button type="button" className="mp-btn-main" onClick={pickFolder}>
              选择文件夹
            </button>
            <button type="button" className="mp-btn-ghost" onClick={pickFiles}>
              选择文件
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 当前曲目 */}
          <div className="mp-now">
            <span className="mp-eq" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="mp-title" title={current?.name}>
              {current ? current.name : '—'}
            </span>
            <span className="mp-time">
              {fmt(curTime)} / {fmt(duration)}
            </span>
          </div>

          {/* 进度 */}
          <input
            type="range"
            className="mp-seek"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(curTime, duration || 0)}
            onChange={seek}
            style={{ '--p': pct }}
            aria-label="播放进度"
            disabled={!current}
          />

          {/* 控制区 */}
          <div className="mp-controls">
            <button
              type="button"
              className="mp-btn-icon"
              onClick={() => setLoop(LOOP_ORDER[(LOOP_ORDER.indexOf(loop) + 1) % 3])}
              title={LOOP_LABEL[loop]}
              aria-label={`循环模式：${LOOP_LABEL[loop]}`}
            >
              {loop === 'one' ? (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4 9V7a3 3 0 0 1 3-3h9m0 0-2.5-2.5M16 4l-2.5 2.5M16 11v2a3 3 0 0 1-3 3H4m0 0 2.5 2.5M4 16l2.5-2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
                  <text x="8.2" y="13.2" fontSize="7" fill="currentColor" stroke="none" fontFamily="monospace">1</text>
                </svg>
              ) : loop === 'shuffle' ? (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M2 5h3l9 10h4m0 0-2-2m2 2-2 2M2 15h3l2.5-2.8M13.5 7.8 15 6h3m0 0-2-2m2 2-2 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M4 9V7a3 3 0 0 1 3-3h9m0 0-2.5-2.5M16 4l-2.5 2.5M16 11v2a3 3 0 0 1-3 3H4m0 0 2.5 2.5M4 16l2.5-2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
                </svg>
              )}
            </button>
            <button type="button" className="mp-btn-icon" onClick={prev} title="上一首" aria-label="上一首">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M4 4v12M15 4l-8 6 8 6V4z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
              </svg>
            </button>
            <button
              type="button"
              className="mp-btn-play"
              onClick={togglePlay}
              title={playing ? '暂停' : '播放'}
              aria-label={playing ? '暂停' : '播放'}
            >
              {playing ? (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M6 4v12M14 4v12" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M6 4l10 6-10 6V4z" fill="currentColor" />
                </svg>
              )}
            </button>
            <button type="button" className="mp-btn-icon" onClick={() => next()} title="下一首" aria-label="下一首">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M16 4v12M5 4l8 6-8 6V4z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
              </svg>
            </button>
            <span className="mp-vol">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="mp-vol-icon">
                <path d="M3 8v4h3l4 3.5v-11L6 8H3z" fill="currentColor" />
                {volume > 0 && (
                  <path d="M12.5 7a4.2 4.2 0 0 1 0 6M14.8 4.8a7.4 7.4 0 0 1 0 10.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                )}
              </svg>
              <input
                type="range"
                className="mp-seek mp-vol-slider"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                style={{ '--p': volume * 100 }}
                aria-label="音量"
              />
            </span>
            <button
              type="button"
              className="mp-btn-mini mp-list-toggle"
              onClick={() => setListOpen((v) => !v)}
              aria-expanded={listOpen}
            >
              列表 {tracks.length}
            </button>
          </div>

          {/* 播放列表（按分组渲染，保留扁平索引用于播放定位） */}
          {listOpen && (
            <div className="mp-list-wrap">
              {(() => {
                const groups = []
                tracks.forEach((t, i) => {
                  const key = t.group || 'local'
                  let g = groups.find((x) => x.key === key)
                  if (!g) {
                    g = { key, label: t.groupLabel || '本地曲目', items: [] }
                    groups.push(g)
                  }
                  g.items.push({ track: t, i })
                })
                return groups.map((g) => (
                  <div className="mp-group" key={g.key}>
                    <p className="mp-group-title">
                      {g.label}
                      <span className="mp-group-count">{g.items.length}</span>
                    </p>
                    <ul className="mp-list">
                      {g.items.map(({ track: t, i }) => (
                        <li key={t.id}>
                          <div
                            className={`mp-track${i === index ? ' on' : ''}`}
                            role="button"
                            tabIndex={0}
                            onClick={() => (i === index ? togglePlay() : stepTo(i))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                if (i === index) togglePlay()
                                else stepTo(i)
                              }
                            }}
                          >
                            <span className="mp-track-idx">{String(i + 1).padStart(2, '0')}</span>
                            <span className="mp-track-name" title={t.name}>
                              {t.name}
                            </span>
                            <span className="mp-track-dur">{fmt(durations[t.id])}</span>
                            <button
                              type="button"
                              className="mp-track-del"
                              aria-label={`移除 ${t.name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                removeTrack(t.id)
                              }}
                            >
                              ×
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              })()}
            </div>
          )}

          <div className="mp-foot">
            <span className="mp-loop-label">{LOOP_EN[loop]}</span>
            <button type="button" className="mp-btn-mini" onClick={clearAll}>
              清空列表
            </button>
          </div>
        </>
      )}

      <audio
        ref={audioRef}
        src={current?.url}
        onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={onEnded}
        onError={() => {
          // 文件损坏或格式不支持时跳到下一首，避免卡住
          if (tracksRef.current.length > 1) next(true)
          else setPlaying(false)
        }}
      />
    </section>
  )
}

export default MusicPlayer
