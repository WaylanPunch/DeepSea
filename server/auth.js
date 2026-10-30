/**
 * 认证工具：密码哈希（scrypt + 每用户随机盐）、会话令牌的创建与校验。
 * 全部基于 node:crypto，零第三方依赖。
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { stmts } from './db.js'

const KEY_LEN = 64
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 会话有效期 30 天

/**
 * 生成密码哈希。
 * @param {string} password 明文密码
 * @param {string} [saltHex] 已有盐（验证时传入）；不传则生成新盐
 * @returns {{salt:string, hash:string}}
 */
export function hashPassword(password, saltHex) {
  const salt = saltHex ?? randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, KEY_LEN).toString('hex')
  return { salt, hash }
}

/**
 * 常量时间比较明文密码与用户记录中的哈希，防止计时侧信道。
 * @param {string} password 用户输入的明文密码
 * @param {{salt:string,password_hash:string}} user 数据库用户记录
 */
export function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt)
  const a = Buffer.from(hash, 'hex')
  const b = Buffer.from(user.password_hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** 为指定用户创建会话，返回随机令牌与过期时间 */
export function createSession(userId) {
  const token = randomBytes(32).toString('hex')
  const now = Date.now()
  stmts.insertSession.run(token, userId, now, now + SESSION_TTL_MS)
  return { token, expiresAt: now + SESSION_TTL_MS }
}

/**
 * 按令牌解析当前用户；令牌无效或已过期返回 null，
 * 命中过期令牌时顺手删除。
 */
export function resolveSession(token) {
  if (!token) return null
  const session = stmts.findSession.get(token)
  if (!session) return null
  if (session.expires_at < Date.now()) {
    stmts.deleteSession.run(token)
    return null
  }
  return session
}

/** 对外暴露的安全用户信息（绝不返回哈希与盐） */
export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email ?? '',
    displayName: user.display_name ?? '',
    avatar: user.avatar ?? '',
    role: user.role ?? 'user',
    createdAt: user.created_at,
  }
}
