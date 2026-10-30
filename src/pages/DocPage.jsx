import { INFO_DOCS } from '../lib/infoDocs.js'

/**
 * 站点信息页：帮助中心 / 使用条款 / 隐私政策 / 联系我们 / 意见反馈。
 * 内容由 lib/infoDocs.js 统一维护，按 docKey 渲染。
 *
 * 渲染规则：
 * - 以 sections（分组文本块）为主，每组可含 heading 标题；
 * - intro 会显示在开头的引言；
 * - 无 sections 时回退为 paras（纯段落）。
 * 联系 / 反馈页面仅用到其中的 paras 引言。
 */
export default function DocPage({ docKey }) {
  const doc = INFO_DOCS[docKey]
  if (!doc) return null

  const hasSections = Array.isArray(doc.sections) && doc.sections.length > 0

  return (
    <main className="doc-page">
      <header className="gm-head">
        <p className="gm-caption">{doc.title} / {doc.name}</p>
        <h1 className="gm-title">
          {doc.title}
          <span className="accent">。</span>
        </h1>
      </header>
      <div className="doc-body">
        {doc.intro && <p className="doc-intro">{doc.intro}</p>}

        {hasSections ? (
          doc.sections.map((sec, i) => (
            <section className="doc-sec" key={i}>
              {sec.heading && <h2 className="doc-sec-title">{sec.heading}</h2>}
              {sec.paras.map((p, j) => (
                <p key={j}>{p}</p>
              ))}
            </section>
          ))
        ) : (
          (doc.paras || []).map((p, i) => <p key={i}>{p}</p>)
        )}
      </div>
    </main>
  )
}