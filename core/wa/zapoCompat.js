const crypto = require('crypto')
const { Readable } = require('stream')
const zapo = require('zapo-js')

const MEDIA_FIELDS = {
  image: 'imageMessage',
  video: 'videoMessage',
  audio: 'audioMessage',
  sticker: 'stickerMessage',
  document: 'documentMessage'
}

const CREATE_TARGETS = [
  zapo.proto.Message,
  zapo.proto.Message.ProtocolMessage,
  zapo.proto.Message.StickerMessage,
  zapo.proto.Message.AudioMessage
]
for (const ctor of CREATE_TARGETS) {
  if (ctor && !ctor.create) ctor.create = init => ({ ...(init || {}) })
}

let activeClient = null

function setClient(client) {
  activeClient = client
}

function requireClient() {
  if (!activeClient) throw new Error('zapoCompat: no active Zapo client')
  return activeClient
}

function jidNormalizedUser(jid) {
  if (typeof jid !== 'string' || !jid.includes('@')) return jid
  const [left, server] = jid.split('@')
  const user = left.split(':')[0]
  return user + '@' + (server === 'c.us' ? 's.whatsapp.net' : server)
}

function generateMessageID() {
  return '3EB0' + crypto.randomBytes(9).toString('hex').toUpperCase()
}

function generateWAMessageFromContent(jid, content, options = {}) {
  const id = options.messageId || generateMessageID()
  const message = { ...content }
  if (options.quoted && options.quoted.key) {
    const type = Object.keys(message).find(k => message[k] && typeof message[k] === 'object')
    if (type) {
      message[type] = {
        ...message[type],
        contextInfo: {
          ...(message[type].contextInfo || {}),
          stanzaId: options.quoted.key.id,
          participant: options.quoted.key.participant || options.quoted.key.remoteJid,
          quotedMessage: options.quoted.message
        }
      }
    }
  }
  return {
    key: { remoteJid: jid, fromMe: true, id },
    message,
    messageTimestamp: options.timestamp ? Math.floor(options.timestamp.getTime() / 1000) : Math.floor(Date.now() / 1000),
    participant: undefined
  }
}

async function toSource(input) {
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) return input
  if (input && input.stream) return input.stream
  const url = typeof input === 'string' ? input : input && input.url
  if (typeof url === 'string' && /^https?:\/\//.test(url)) {
    const res = await fetch(url)
    if (!res.ok) throw new Error('media fetch failed ' + res.status)
    return Buffer.from(await res.arrayBuffer())
  }
  return url
}

async function prepareWAMessageMedia(content) {
  const kind = Object.keys(MEDIA_FIELDS).find(k => content[k] !== undefined)
  if (!kind) throw new Error('zapoCompat: prepareWAMessageMedia needs one of ' + Object.keys(MEDIA_FIELDS).join(','))
  const type = kind === 'video' && content.gifPlayback ? 'gif' : kind === 'audio' && content.ptt ? 'ptt' : kind
  const up = await requireClient().message.upload(await toSource(content[kind]), { type, mimetype: content.mimetype })
  const field = { ...up, mimetype: content.mimetype }
  for (const k of ['caption', 'fileName', 'gifPlayback', 'ptt', 'seconds', 'width', 'height', 'jpegThumbnail', 'viewOnce']) {
    if (content[k] !== undefined) field[k] = content[k]
  }
  return { [MEDIA_FIELDS[kind]]: field }
}

async function downloadContentFromMessage(mediaMessage, type) {
  return requireClient().message.download({ [MEDIA_FIELDS[type] || type + 'Message']: mediaMessage })
}

async function downloadMediaMessage(msg, mode) {
  const bytes = await requireClient().message.downloadBytes(msg.message || msg)
  const buf = Buffer.from(bytes)
  return mode === 'stream' ? Readable.from(buf) : buf
}

async function generateWAMessageContent(content) {
  if (Object.keys(MEDIA_FIELDS).some(k => content[k] !== undefined)) return prepareWAMessageMedia(content)
  if (typeof content.text === 'string') return { extendedTextMessage: { text: content.text } }
  return { ...content }
}

function decryptPollVote(vote) {
  if (vote && vote.zapoDecrypted) return vote.zapoDecrypted
  throw new Error('zapoCompat: encrypted poll votes are decrypted by Zapo, not here')
}

module.exports = {
  default: null,
  setClient,
  proto: zapo.proto,
  jidNormalizedUser,
  generateMessageID,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  downloadContentFromMessage,
  downloadMediaMessage,
  decryptPollVote,
  generateWAMessageContent,
  fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 0], isLatest: false, error: 'zapo' }),
  MEDIA_PATH_MAP: {},
  MEDIA_HKDF_KEY_MAPPING: {},
  DisconnectReason: { loggedOut: 401, connectionClosed: 428, restartRequired: 515, badSession: 500, timedOut: 408 },
  isJidGroup: zapo.isGroupJid,
  isLidUser: zapo.isLidJid
}
