import { INFO_DOCS } from '../lib/infoDocs.js'

/**
 * 站点信息文档弹窗（页脚与登录页共用）。
 * doc 为 INFO_DOCS 的键；为 null 时不渲染。
 */
function InfoDocModal({ doc, onClose }) {
  const active = doc ? INFO_DOCS[doc] : null
  if (!active) return null

  return (
    <div
      className="cl-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={active.title}
      onClick={onClose}
    >
      <div className="cl-modal footer-doc" onClick={(e) => e.stopPropagation()}>
        <div className="cl-modal-head">
          <span className="cl-modal-title">{active.title}</span>
          <button className="cl-modal-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <div className="cl-modal-body footer-doc-body">
          {active.paras.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      </div>
    </div>
  )
}

export default InfoDocModal
