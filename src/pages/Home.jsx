import { motion } from 'motion/react'

const MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
]
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

const TOOL_ICONS = {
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
  schedule: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" />
      <path d="M3.5 9.5h17M3.5 14.5h17M12 4.5v15" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" />
      <path d="M3.5 9.5h17M8 3v3.5M16 3v3.5" />
      <path d="M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2" />
    </svg>
  ),
  cards: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="7" y="7" width="13.5" height="13.5" />
      <path d="M17 7V3.5H3.5V17H7" />
    </svg>
  ),
  notes: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4.5" y="3.5" width="15" height="17" />
      <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
    </svg>
  ),
  resume: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="7.5" width="17" height="12" />
      <path d="M9 7.5V5.5h6v2M3.5 12.5h17" />
    </svg>
  ),
  message: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="13" rx="2" />
      <path d="M3.5 7.5l8.5 6 8.5-6M8 17.5l2 3M16 17.5l-2 3" />
    </svg>
  ),
  profile: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="10" r="2.6" />
      <path d="M7 18c.8-2 2.6-3 5-3s4.2 1 5 3" />
    </svg>
  ),
}

const TOOLS = [
  {
    num: '01',
    icon: 'goal',
    title: '目标与任务',
    en: 'GOALS & TASKS',
    href: '#/goals',
    cta: '进入管理',
    points: [
      '月度 / 季度 / 年度三级目标',
      '用关键结果 KR 拆解为可衡量进度',
      '任务清单内嵌，勾选即推进 KR',
      '完成度统计与「已达成」标记',
    ],
  },
  {
    num: '02',
    icon: 'pomo',
    title: '番茄时钟',
    en: 'POMODORO',
    href: '#/pomodoro',
    cta: '开始计时',
    points: [
      '专注 25 · 深度 50 · 短休 5 · 长休 15',
      '圆环倒计时，浏览器标签同步显示',
    ],
  },
  {
    num: '03',
    icon: 'schedule',
    title: '课程表',
    en: 'SCHEDULE',
    href: '#/schedule',
    cta: '查看课表',
    points: [
      '自定义每周天数、节次与作息',
      '支持早 / 晚自习与午休配置',
      '课程库一键排课，可导出 CSV',
    ],
  },
  {
    num: '04',
    icon: 'calendar',
    title: '行程表',
    en: 'CALENDAR',
    href: '#/calendar',
    cta: '规划日程',
    points: [
      '月视图记录行程与重要事件',
      '颜色分类与时间标注',
      '小月历快速跳转任意月份',
    ],
  },
  {
    num: '05',
    icon: 'cards',
    title: '闪卡',
    en: 'FLASHCARDS',
    href: '#/flashcards',
    cta: '开始复习',
    points: [
      '抽认卡 / 选择题卡 / 单词卡',
      'SM-2 间隔重复自动安排复习',
      '四档评分驱动复习节奏',
    ],
  },
  {
    num: '06',
    icon: 'notes',
    title: '笔记速记',
    en: 'NOTES',
    href: '#/notes',
    cta: '随手记录',
    points: [
      '轻量 Markdown 编辑器',
      '标签分类与全文搜索',
      '左侧日历按日期回看',
    ],
  },
  {
    num: '07',
    icon: 'resume',
    title: '履历库',
    en: 'RESUME',
    href: '#/resume',
    cta: '管理简历',
    points: [
      '基于 STAR 法则的项目素材沉淀',
      '结构化极简简历排版',
      '内置 A4 预览与打印导出',
      '投递追踪看板',
    ],
  },
  {
    num: '08',
    icon: 'message',
    title: '消息中心',
    en: 'MESSAGES',
    href: '#/message',
    cta: '查看消息',
    points: [
      '系统提醒与任务成就聚合',
      '官方通知与更新日志广播',
      '管理员可发布通知与处理反馈',
      '未读红点在导航栏即时提醒',
    ],
  },
  {
    num: '09',
    icon: 'profile',
    title: '个人中心',
    en: 'PROFILE',
    href: '#/profile',
    cta: '进入个人中心',
    points: [
      '仪表盘汇总裁关键数据',
      '活动热力图与连续活跃统计',
      '账号设置、头像与密码管理',
      '一键清除与云端数据管理',
    ],
  },
]

const FEATURES = [
  { num: '01', title: '目标拆解', desc: '月 / 季 / 年三级目标，用关键结果 KR 量化进度。' },
  { num: '02', title: '任务联动', desc: '任务清单内嵌在目标页，勾选完成即自动推进 KR。' },
  { num: '03', title: '四档番茄', desc: '25 / 50 / 5 / 15 分钟，专注、深度与长短休息各司其职。' },
  { num: '04', title: '间隔重复', desc: '闪卡按 SM-2 算法调度，在遗忘之前安排再次复习。' },
  { num: '05', title: '即写即存', desc: '笔记、课程与行程改动即存，登录后多设备同步。' },
  { num: '06', title: '双端细节', desc: '深浅双主题、云端同步、手机平板电脑三端适配。' },
  { num: '07', title: '消息提醒', desc: '任务达成、闪卡到期自动生成提醒，官方通知即时广播。' },
  { num: '08', title: '履历沉淀', desc: 'STAR 素材库 + 极简简历模板，投递进度一目了然。' },
  { num: '09', title: '成长轨迹', desc: '用数据见证积累。热力图呈现专注色彩，活跃天数与成就徽章记录每一次深海下潜。' },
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
          深海工作区 / DEEPSEA WORKSPACE · V1.3
        </motion.p>

        <motion.h1 className="hero-title" {...fadeUp(0.08)}>
          目标拆到每天，
          <br />
          专注沉进深海<span className="accent">。</span>
        </motion.h1>

        <motion.p className="hero-sub" {...fadeUp(0.16)}>
          目标管理、番茄时钟、课程表、行程表、闪卡、笔记与履历库，外加消息中心与个人统计
          —— 从规划、执行到复习沉淀，把一整天的安排都装进深海工作区。
        </motion.p>

        <motion.div className="hero-actions" {...fadeUp(0.24)}>
          <a className="btn-primary" href="#/goals">
            进入目标管理 <span className="btn-arrow" aria-hidden="true">→</span>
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
          先定目标，
          <br />
          再开始计时<span className="accent">。</span>
        </motion.h2>
        <motion.div className="cta-row" {...reveal(0.1)}>
          <a className="btn-primary" href="#/goals">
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
