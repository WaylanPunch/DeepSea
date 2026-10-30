/**
 * 临时脚本：为消息中心插入测试数据。
 * 用法：node scripts/seed-messages.mjs
 * 会为所有用户各插入一批测试消息（system / task / achievement / official）。
 */
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dbPath = join(__dirname, '..', 'server', 'data', 'deepsea.db')
const db = new DatabaseSync(dbPath)

const users = db.prepare('SELECT id, username FROM users').all()
if (!users.length) {
  console.log('没有用户，先去注册一个吧。')
  process.exit(0)
}

const now = Date.now()
const DAY = 86400000

const TEMPLATES = {
  system: [
    { title: '🍅 专注结束', content: '你完成了一个 25 分钟的专注，休息一下吧！' },
    { title: '🍅 深度专注结束', content: '你完成了一个 50 分钟的深度专注，太棒了！' },
    { title: '📚 闪卡复习提醒', content: '今日有 15 张闪卡等待复习，快去巩固记忆吧！' },
    { title: '⏰ 番茄时钟提醒', content: '你今天已经专注 4 轮，该休息 15 分钟了。' },
    { title: '🔔 系统维护通知', content: '今晚 23:00 将进行例行维护，预计 10 分钟。' },
  ],
  task: [
    { title: '🎉 目标「考研上岸」已达成 100%', content: '恭喜！你完成了这个目标的全部关键结果。' },
    { title: '✅ 任务「完成项目报告」已完成', content: '继续保持，你今天的进度不错。' },
    { title: '🎯 关键结果进度更新', content: '你的 KR「每日刷题 50 道」已达到 80%。' },
    { title: '📋 本周目标进度', content: '你本周已完成 3/5 个目标，继续加油！' },
  ],
  achievement: [
    { title: '🏆 连续活跃 7 天', content: '你已经连续使用深海工作区 7 天，获得成就徽章！' },
    { title: '🏆 连续活跃 30 天', content: '了不起！你已经连续活跃 30 天，深海工作区为你喝彩！' },
    { title: '⭐ 专注达人', content: '累计完成 100 轮番茄专注，解锁「专注达人」成就。' },
    { title: '🔥 闪卡大师', content: '累计复习 500 张闪卡，解锁「闪卡大师」成就。' },
  ],
  official: [
    { title: '📢 系统更新日志 v2.5.0', content: '新增消息中心、成就系统、闪卡到期提醒等功能。' },
    { title: '📢 你的反馈已收到回复', content: '感谢你的建议，我们已采纳并在新版本中实现。' },
    { title: '📢 新功能上线：履历库', content: '履历库支持多模板简历预览与投递追踪，快来体验！' },
  ],
}

const insert = db.prepare(
  `INSERT INTO messages (user_id, title, content, type, is_read, created_at)
   VALUES (?, ?, ?, ?, ?, ?)`,
)

let total = 0
for (const u of users) {
  let i = 0
  for (const [type, list] of Object.entries(TEMPLATES)) {
    for (const tpl of list) {
      // 每个模板重复 3-4 次，制造足够多的分页数据
      for (let k = 0; k < 3; k++) {
        const created = now - i * (DAY / 4) - k * 3600000
        const isRead = Math.random() > 0.4 ? 1 : 0
        insert.run(u.id, tpl.title, tpl.content, type, isRead, created)
        total++
        i++
      }
    }
  }
}

console.log(`已为 ${users.length} 个用户插入 ${total} 条测试消息。`)
db.close()
