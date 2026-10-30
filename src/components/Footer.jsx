import Logo from './Logo';

/* 产品入口：站内真实路由 */
const PRODUCT_LINKS = [
  { hash: '#/goals', label: '目标与任务' },
  { hash: '#/pomodoro', label: '番茄时钟' },
  { hash: '#/schedule', label: '课程表' },
  { hash: '#/calendar', label: '行程表' },
  { hash: '#/flashcards', label: '闪卡' },
  { hash: '#/notes', label: '笔记速记' },
  { hash: '#/resume', label: '履历库' },
]

/* 支持与联系：独立信息页路由 */
const SUPPORT_LINKS = [
  { hash: '#/help-center', label: '帮助中心' },
  { hash: '#/terms-of-use', label: '使用条款' },
  { hash: '#/privacy-policy', label: '隐私政策' },
  { hash: '#/update-log', label: '更新日志' },
]

const CONTACT_LINKS = [
  { hash: '#/contact-us', label: '联系我们' },
  { hash: '#/feedback', label: '意见反馈' },
]

function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="footer-top">
          <div className="footer-brand-col">
            <span className="footer-brand">
              {/* <span className="brand-mark" aria-hidden="true" /> */}
              <Logo size={24} />
              深海工作区
            </span>
            <p class="footer-tag">把喧嚣留在水面，把专注沉入深海。</p>
            <p class="footer-tag">涵盖规划、执行与沉淀的全链路工作空间。</p>
            <p class="footer-tag">从目标规划到知识沉淀，为你打造一个无干扰、极简硬核的个人效率闭环。</p>
          </div>

          <nav className="footer-col" aria-label="产品">
            <h4>产品</h4>
            {PRODUCT_LINKS.map((l) => (
              <a key={l.hash} href={l.hash}>
                {l.label}
              </a>
            ))}
          </nav>

          <nav className="footer-col" aria-label="支持">
            <h4>支持</h4>
            {SUPPORT_LINKS.map((l) => (
              <a key={l.hash} href={l.hash}>
                {l.label}
              </a>
            ))}
          </nav>

          <nav className="footer-col" aria-label="联系">
            <h4>联系</h4>
            {CONTACT_LINKS.map((l) => (
              <a key={l.hash} href={l.hash}>
                {l.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="footer-bottom">
          <span>© {year} 深海工作区 DEEPSEA WORKSPACE</span>
          <span className="footer-legal">
            <a href="#/privacy-policy">隐私政策</a>
            <a href="#/terms-of-use">使用条款</a>
          </span>
        </div>
      </div>
    </footer>
  )
}

export default Footer
