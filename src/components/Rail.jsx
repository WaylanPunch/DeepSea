import { motion } from 'motion/react'

const MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
]
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

function Rail({ counts, filter, filters, onFilterChange }) {
  const now = new Date()
  const percent =
    counts.all === 0 ? 0 : Math.round((counts.done / counts.all) * 100)

  return (
    <aside className="rail">
      <p className="gm-caption">任务清单 / TODOS</p>

      <div className="dateline">
        <span className="date-day">{String(now.getDate()).padStart(2, '0')}</span>
        <div className="date-meta">
          <span className="date-month">
            {MONTHS[now.getMonth()]} {now.getFullYear()}
          </span>
          <span className="date-week">星期{WEEKDAYS[now.getDay()]}</span>
        </div>
      </div>

      <div className="counter-block">
        <span className="counter-num">
          {String(counts.active).padStart(2, '0')}
          <span className="unit">LEFT</span>
        </span>
        <p className="counter-label">
          待办事项<em>REMAINING</em>
        </p>
      </div>

      <div className="progress">
        <div className="progress-track">
          <motion.div
            className="progress-fill"
            initial={false}
            animate={{ scaleX: percent / 100 }}
            transition={{ type: 'spring', stiffness: 120, damping: 22 }}
          />
        </div>
        <div className="progress-meta">
          <span>完成进度 PROGRESS</span>
          <strong>{percent}%</strong>
        </div>
      </div>

      <nav className="filters" aria-label="任务筛选">
        <span className="filters-caption">筛选 VIEWS</span>
        {Object.entries(filters).map(([key, label]) => (
          <button
            key={key}
            className={`filter-btn${filter === key ? ' active' : ''}`}
            onClick={() => onFilterChange(key)}
            aria-pressed={filter === key}
          >
            {label}
            <span className="filter-count">
              {String(counts[key]).padStart(2, '0')}
            </span>
          </button>
        ))}
      </nav>

      <footer className="rail-foot">V1.0 — SINGLE PAGE APP</footer>
    </aside>
  )
}

export default Rail
