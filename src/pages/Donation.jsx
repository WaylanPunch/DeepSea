/**
 * 捐款 / 赞助页面。
 * 纯静态：展示支付宝、微信收款二维码。
 */

const DONATION_METHODS = [
  {
    key: 'alipay',
    name: '支付宝',
    desc: '扫码后请核对收款方信息',
    img: '/images/donators/Alipay.jpg',
  },
  {
    key: 'wechat',
    name: '微信支付',
    desc: '长按图片识别二维码',
    img: '/images/donators/WeChatWallet.jpg',
  },
]

export default function Donation() {
  return (
    <main className="msg-page">
      <header className="gm-head">
        <p className="gm-caption">
          DONATE / SUPPORT
        </p>
        <h1 className="gm-title">
          支持我们<span className="accent">。</span>
        </h1>
        <p className="gm-sub">
          深海工作区是一个个人项目，持续的更新与维护需要你的一份支持。
        </p>
        <p className="gm-sub">
          每一分捐赠都是对我的鼓励，让我能把更多时间投入到产品打磨中。
        </p>
      </header>

      <div className="donation-grid">
        {DONATION_METHODS.map((m) => (
          <div key={m.key} className="donation-card">
            <div className="donation-card-head">
              <span className={`donation-badge donation-badge-${m.key}`}>{m.name}</span>
            </div>
            <div className="donation-card-body">
              <img
                className="donation-qr"
                src={m.img}
                alt={`${m.name} 收款二维码`}
                loading="lazy"
                onError={(e) => {
                  e.target.style.display = 'none'
                  const parent = e.target.parentElement
                  if (parent) parent.classList.add('donation-qr-missing')
                }}
              />
              {m.desc && <p className="donation-card-desc">{m.desc}</p>}
            </div>
          </div>
        ))}
      </div>

      <div className="donation-note">
        <p>
          💰 捐赠后请在 <a href="#/contact-us">联系我们</a> 留下你的昵称，
          我们会在下个版本的更新日志里感谢你的支持。
        </p>
        <p>
          ❤️ 无论金额大小，每一份心意都意义非凡。感谢你让深海工作区走得更远。
        </p>
      </div>
    </main>
  )
}
