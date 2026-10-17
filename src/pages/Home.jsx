import { motion } from 'motion/react'

const MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
]
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

const TOOL_ICONS = {
  list: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" />
      <path d="M7.5 12.2l3 3 6-6.8" />
    </svg>
  ),
  goal: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3" />
    </svg>
  ),
  pomo: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.2 2" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  ),
}

const TOOLS = [
  {
    num: '01',
    icon: 'list',
    title: '任务清单',
    en: 'TASK LIST',
    href: '#/todos',
    cta: '进入清单',
    points: [
      '快速增删、双击编辑、勾选完成',
      '全部 / 进行中 / 已完成 三视图',
      '剩余计数与完成进度实时更新',
      '数据自动保存在浏览器本地',
    ],
  },
  {
    num: '02',
    icon: 'goal',
    title: '目标管理',
    en: 'GOALS',
    href: '#/goals',
    cta: '设定目标',
    points: [
      '月度 / 季度 / 年度三级目标',
      '用关键结果 KR 拆解为可衡量进度',
      'KR 与任务清单联动，勾选即推进',
      '完成度统计与「已达成」标记',
    ],
  },
  {
    num: '03',
    icon: 'pomo',
    title: '番茄时钟',
    en: 'POMODORO',
    href: '#/pomodoro',
    cta: '开始计时',
    points: [
      '专注 25 · 深度 50 · 短休 5 · 长休 15',
      '圆环倒计时，浏览器标签同步显示',
      '每完成 4 轮自动进入长休息',
      '今日番茄与中断次数按日统计',
    ],
  },
]

const FEATURES = [
  { num: '01', title: '快速添加', desc: '输入事项后回车确认，任务即时插入列表顶部。' },
  { num: '02', title: '行内编辑', desc: '双击文字或点击铅笔，光标位于末尾，直接修改。' },
  { num: '03', title: '目标拆解', desc: '月 / 季 / 年三级目标，用关键结果 KR 量化进度。' },
  { num: '04', title: '任务联动', desc: 'KR 关联清单任务，勾选完成即自动推进目标。' },
  { num: '05', title: '四档番茄', desc: '25 / 50 / 5 / 15 分钟，专注、深度与长短休息各司其职。' },
  { num: '06', title: '双端细节', desc: '深浅双主题、本地持久化、手机平板电脑三端适配。' },
]

const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 28 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, type: 'spring', stiffness: 260, damping: 30 },
})

const reveal = (delay = 0) => ({
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-60px' },
  transition: { delay, type: 'spring', stiffness: 260, damping: 30 },
})

function Home() {
  const now = new Date()

  const scrollToTools = () =>
    document.getElementById('tools')?.scrollIntoView({ behavior: 'smooth' })

  return (
    <div className="home">
      <section className="hero">
        <motion.p className="hero-eyebrow" {...fadeUp(0)}>
          深海工作区 / DEEPSEA WORKSPACE · V1.0
        </motion.p>

        <motion.h1 className="hero-title" {...fadeUp(0.08)}>
          清单管琐事，
          <br />
          番茄守专注<span className="accent">。</span>
        </motion.h1>

        <motion.p className="hero-sub" {...fadeUp(0.16)}>
          任务清单、目标管理与番茄时钟组成的瑞士现代主义工作空间。纸感底色、利落网格、橙红点缀
          —— 先写下要做的事，让任务推进目标，再用一段不被打断的时间完成它。
        </motion.p>

        <motion.div className="hero-actions" {...fadeUp(0.24)}>
          <a className="btn-primary" href="#/todos">
            进入任务清单 <span className="btn-arrow" aria-hidden="true">→</span>
          </a>
          <button className="btn-ghost" onClick={scrollToTools}>
            浏览工具 <span className="btn-arrow" aria-hidden="true">↓</span>
          </button>
        </motion.div>

        <motion.div className="hero-date" {...fadeUp(0.32)} aria-hidden="true">
          <span className="hero-date-day">
            {String(now.getDate()).padStart(2, '0')}
          </span>
          <span className="hero-date-meta">
            {MONTHS[now.getMonth()]} {now.getFullYear()} · 星期{WEEKDAYS[now.getDay()]}
          </span>
        </motion.div>
      </section>

      <section id="tools" className="tools">
        <p className="section-caption">工具 / TOOLS</p>
        <div className="tools-grid">
          {TOOLS.map((t, i) => (
            <motion.a
              key={t.num}
              href={t.href}
              className="tool-card"
              {...reveal(i * 0.1)}
            >
              <span className="tool-topbar" aria-hidden="true" />
              <div className="tool-card-head">
                <span className="tool-icon">{TOOL_ICONS[t.icon]}</span>
                <span className="tool-num">{t.num}</span>
              </div>
              <h3 className="tool-title">{t.title}</h3>
              <p className="tool-en">{t.en}</p>
              <ul className="tool-points">
                {t.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <span className="tool-cta">
                {t.cta}
                <span className="tool-cta-arrow" aria-hidden="true">→</span>
              </span>
            </motion.a>
          ))}
        </div>
      </section>

      <section id="features" className="features">
        <p className="section-caption">功能 / FEATURES</p>
        <div className="features-grid">
          {FEATURES.map((f, i) => (
            <motion.div key={f.num} className="feature-card" {...reveal((i % 3) * 0.08)}>
              <span className="feature-num">{f.num}</span>
              <h3>{f.title}</h3>
              <p>{f.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="home-cta">
        <motion.h2 {...reveal(0)}>
          先列清单，
          <br />
          再开始计时<span className="accent">。</span>
        </motion.h2>
        <motion.div className="cta-row" {...reveal(0.1)}>
          <a className="btn-primary" href="#/todos">
            任务清单 <span className="btn-arrow" aria-hidden="true">→</span>
          </a>
          <a className="btn-ghost" href="#/goals">
            目标管理 <span className="btn-arrow" aria-hidden="true">→</span>
          </a>
          <a className="btn-ghost" href="#/pomodoro">
            番茄时钟 <span className="btn-arrow" aria-hidden="true">→</span>
          </a>
        </motion.div>
      </section>
    </div>
  )
}

export default Home
