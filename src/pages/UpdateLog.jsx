/* 更新日志：新版本置顶 */
const RELEASES = [
  {
    version: 'v1.3.0',
    date: '2026-10-23',
    items: [
      '任务清单并入目标管理：任务与目标、关键结果同页联动，减少来回切换',
      '新增笔记速记：Markdown 编辑器，支持标签分类、全文搜索与日历回看',
      '主题切换按钮改为太阳 / 月亮双图标，带旋转淡入过渡动画',
      '响应式导航统一为抽屉式菜单：平板半屏展示、手机全屏展示',
      '首页与页脚全面更新，完整覆盖现有全部功能模块',
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026-10-18',
    items: [
      '新增闪卡功能：抽认卡、选择题卡、单词卡三种卡型，内置 SM-2 间隔重复算法自动安排复习',
      '闪卡数据接入结构化存储，卡组与卡片按账户隔离，登录后多端同步',
      '登录 / 注册新增同意条款确认；新增忘记密码，凭绑定邮箱即可自助重置',
      '全新页脚：品牌区 + 产品 / 支持 / 联系三列链接，信息内容改为独立页面',
      '数据存储架构重构：业务数据统一云端同步，游客模式下不再本地留存',
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-10',
    items: [
      '新增个人中心：仪表盘、工作记录与账号设置，支持活动热力图与连续活跃统计',
      '新增课程表与行程表：支持早晚自习配置、自定义时间选择与日程管理',
      '全站数据改为登录后云端同步，多设备打开即是同一份工作区',
      '自定义时间选择控件上线，替换原生时间输入，统一全站视觉风格',
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-09',
    items: [
      '深海工作区首次发布：任务清单、目标管理、番茄时钟三大核心模块',
      '支持深浅双主题切换与菜单栏收纳',
      '确立瑞士现代主义设计语言：暖米纸面、墨黑文字与单点橙色强调',
    ],
  },
]

/** 更新日志页：按版本倒序展示迭代记录 */
export default function UpdateLog() {
  return (
    <main className="doc-page">
      <header className="gm-head">
        <h1 className="gm-title">
          更新日志<span className="accent">。</span>
        </h1>
        <p className="gm-sub">深海工作区的每一次迭代记录，新功能与重要改进都会在这里留档。</p>
      </header>

      <div className="doc-releases">
        {RELEASES.map((r) => (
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
        ))}
      </div>
    </main>
  )
}
