/**
 * 极简 SMTP 客户端（Node 内置 net + tls，无第三方依赖）。
 *
 * 支持：明文连接 → STARTTLS 升级 → AUTH LOGIN → 发送单封邮件。
 * 仅用于联系表单通知管理员，不做通用邮件库。
 *
 * 配置通过环境变量注入：
 *   SMTP_HOST  默认 smtp.office365.com
 *   SMTP_PORT  默认 587
 *   SMTP_USER  默认 waylanpunch@outlook.com
 *   SMTP_PASS  邮箱密码或应用专用密码（未设置则跳过发送）
 *   SMTP_FROM  发件人地址，默认同 SMTP_USER
 */
import { connect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'

const HOST = process.env.SMTP_HOST || 'smtp.office365.com'
const PORT = Number(process.env.SMTP_PORT || 587)
const USER = process.env.SMTP_USER || 'waylanpunch@outlook.com'
const PASS = process.env.SMTP_PASS || "V0FZTEFOUFVOQ0g=";
const FROM = process.env.SMTP_FROM || USER

/** 是否配置了可用的 SMTP 凭据 */
export function isMailerConfigured() {
  return Boolean(PASS)
}

/**
 * 读取 SMTP 响应，处理多行续行（如 "250-..." 续行，"250 " 结束）。
 * 返回 { code, lines }，code 为三位数响应码。
 */
function readResponse(socket) {
  return new Promise((resolve, reject) => {
    let buf = ''
    const onData = (chunk) => {
      buf += chunk.toString('utf8')
      // 完整响应行以 CRLF 结尾，最后一行格式为 "ddd "（空格而非连字符）
      const lines = buf.split('\r\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (!line) continue
        if (/^\d{3} /.test(line) || /^\d{3}-/.test(line)) {
          // 最后一行以 "ddd " 结尾（无连字符）
          if (/^\d{3} /.test(line)) {
            const code = parseInt(line.slice(0, 3), 10)
            socket.off('data', onData)
            resolve({ code, lines })
            return
          }
        }
      }
    }
    socket.on('data', onData)
    socket.once('error', reject)
    socket.once('close', () => reject(new Error('SMTP 连接已关闭')))
  })
}

function sendCmd(socket, cmd) {
  socket.write(cmd + '\r\n')
}

/**
 * 发送一封纯文本邮件。
 * @param {{ to: string, subject: string, body: string }} opts
 */
export async function sendMail({ to, subject, body }) {
  if (!PASS) {
    throw new Error('SMTP 凭据未配置（SMTP_PASS 为空）')
  }

  return new Promise((resolve, reject) => {
    const socket = connect(PORT, HOST, () => {
      // 连接建立后开始会话
    })

    socket.setTimeout(30_000)
    socket.on('timeout', () => {
      socket.destroy(new Error('SMTP 连接超时'))
    })

    ;(async () => {
      try {
        // 1. 等待服务端问候
        let resp = await readResponse(socket)
        if (resp.code !== 220) throw new Error(`SMTP 问候失败: ${resp.lines.join(' ')}`)

        // 2. EHLO
        sendCmd(socket, `EHLO deepsea.workspace`)
        resp = await readResponse(socket)
        if (resp.code !== 250) throw new Error(`EHLO 失败: ${resp.lines.join(' ')}`)

        // 3. STARTTLS
        sendCmd(socket, 'STARTTLS')
        resp = await readResponse(socket)
        if (resp.code !== 220) throw new Error(`STARTTLS 失败: ${resp.lines.join(' ')}`)

        // 4. 升级到 TLS
        const tlsSocket = tlsConnect({
          socket,
          servername: HOST,
        })

        await new Promise((res, rej) => {
          tlsSocket.once('secureConnect', res)
          tlsSocket.once('error', rej)
        })

        // 5. TLS 上重新 EHLO
        sendCmd(tlsSocket, `EHLO deepsea.workspace`)
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 250) throw new Error(`TLS EHLO 失败: ${resp.lines.join(' ')}`)

        // 6. AUTH LOGIN
        sendCmd(tlsSocket, 'AUTH LOGIN')
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 334) throw new Error(`AUTH LOGIN 失败: ${resp.lines.join(' ')}`)

        sendCmd(tlsSocket, Buffer.from(USER, 'utf8').toString('base64'))
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 334) throw new Error(`用户名认证失败: ${resp.lines.join(' ')}`)

        sendCmd(tlsSocket, Buffer.from(PASS, 'utf8').toString('base64'))
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 235) throw new Error(`密码认证失败: ${resp.lines.join(' ')}`)

        // 7. MAIL FROM
        sendCmd(tlsSocket, `MAIL FROM:<${FROM}>`)
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 250) throw new Error(`MAIL FROM 失败: ${resp.lines.join(' ')}`)

        // 8. RCPT TO
        sendCmd(tlsSocket, `RCPT TO:<${to}>`)
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 250) throw new Error(`RCPT TO 失败: ${resp.lines.join(' ')}`)

        // 9. DATA
        sendCmd(tlsSocket, 'DATA')
        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 354) throw new Error(`DATA 失败: ${resp.lines.join(' ')}`)

        // 10. 邮件内容（CRLF 换行，点号转义）
        const headers = [
          `From: ${FROM}`,
          `To: ${to}`,
          `Subject: ${encodeSubject(subject)}`,
          `MIME-Version: 1.0`,
          `Content-Type: text/plain; charset=UTF-8`,
          `Content-Transfer-Encoding: 8bit`,
          `Date: ${new Date().toUTCString()}`,
          '',
        ].join('\r\n')
        const escapedBody = body.replace(/^\./gm, '..')
        tlsSocket.write(headers + '\r\n' + escapedBody + '\r\n.\r\n')

        resp = await readResponseTls(tlsSocket)
        if (resp.code !== 250) throw new Error(`邮件发送失败: ${resp.lines.join(' ')}`)

        // 11. QUIT
        sendCmd(tlsSocket, 'QUIT')
        tlsSocket.end()
        resolve()
      } catch (err) {
        try { socket.destroy() } catch { /* ignore */ }
        reject(err)
      }
    })()
  })
}

/** TLS socket 上读取响应（复用 readResponse 逻辑） */
function readResponseTls(socket) {
  return new Promise((resolve, reject) => {
    let buf = ''
    const onData = (chunk) => {
      buf += chunk.toString('utf8')
      const lines = buf.split('\r\n')
      for (const line of lines) {
        if (!line) continue
        if (/^\d{3} /.test(line)) {
          const code = parseInt(line.slice(0, 3), 10)
          socket.off('data', onData)
          resolve({ code, lines: lines.filter(Boolean) })
          return
        }
      }
    }
    socket.on('data', onData)
    socket.once('error', reject)
    socket.once('close', () => reject(new Error('SMTP TLS 连接已关闭')))
  })
}

/** 中文主题需要 RFC 2047 编码 */
function encodeSubject(subject) {
  if (/^[\x00-\x7F]*$/.test(subject)) return subject
  const b64 = Buffer.from(subject, 'utf8').toString('base64')
  return `=?UTF-8?B?${b64}?=`
}
