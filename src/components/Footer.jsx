import { useState } from 'react'
import InfoDocModal from './InfoDocModal.jsx'

/* 产品入口：站内真实路由 */
const PRODUCT_LINKS = [
  { hash: '#/todos', label: '任务清单' },
  { hash: '#/goals', label: '目标管理' },
  { hash: '#/pomodoro', label: '番茄时钟' },
  { hash: '#/schedule', label: '课程表' },
  { hash: '#/flashcards', label: '闪卡' },
]

function Footer() {
  const year = new Date().getFullYear()
  const [doc, setDoc] = useState(null)

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="footer-top">
          <div className="footer-brand-col">
            <span className="footer-brand">
              <span className="brand-mark" aria-hidden="true" />
              深海工作区
            </span>
            <p className="footer-tag">
              任务、目标、专注与记忆的一体化工作空间。把每一天沉入深海，安静而高效。
            </p>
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
            <button type="button" onClick={() => setDoc('help')}>
              帮助中心
            </button>
            <button type="button" onClick={() => setDoc('terms')}>
              使用条款
            </button>
            <button type="button" onClick={() => setDoc('privacy')}>
              隐私政策
            </button>
          </nav>

          <nav className="footer-col" aria-label="联系">
            <h4>联系</h4>
            <button type="button" onClick={() => setDoc('contact')}>
              联系我们
            </button>
            <button type="button" onClick={() => setDoc('feedback')}>
              意见反馈
            </button>
          </nav>
        </div>

        <div className="footer-bottom">
          <span>© {year} 深海工作区 DEEPSEA WORKSPACE</span>
          <span className="footer-legal">
            <button type="button" onClick={() => setDoc('privacy')}>
              隐私政策
            </button>
            <button type="button" onClick={() => setDoc('terms')}>
              使用条款
            </button>
          </span>
        </div>
      </div>

      <InfoDocModal doc={doc} onClose={() => setDoc(null)} />
    </footer>
  )
}

export default Footer
