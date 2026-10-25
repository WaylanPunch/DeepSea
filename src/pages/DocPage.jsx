import { INFO_DOCS } from '../lib/infoDocs.js'

/**
 * 站点信息页：帮助中心 / 使用条款 / 隐私政策 / 联系我们 / 意见反馈。
 * 内容由 lib/infoDocs.js 统一维护，按 docKey 渲染。
 */
export default function DocPage({ docKey }) {
  const doc = INFO_DOCS[docKey]
  if (!doc) return null

  return (
    <main className="doc-page">
      <header className="gm-head">
        <h1 className="gm-title">
          {doc.title}
          <span className="accent">。</span>
        </h1>
      </header>
      <div className="doc-body">
        {doc.paras.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
    </main>
  )
}
