/**
 * 右下角浮动赞助按钮，点击跳转到 #/donation 页面。
 * 纯视觉组件，不依赖任何 state/store。
 */
export default function DonateButton() {
  return (
    <a
      className="donate-float"
      href="#/donation"
      aria-label="赞助我们"
      title="赞助我们"
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
        <path
          d="M12 21s-7-4.5-7-10a4.5 4.5 0 0 1 7-3.5A4.5 4.5 0 0 1 19 11c0 5.5-7 10-7 10Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      <span className="donate-float-label">赞助</span>
    </a>
  )
}
