const MEDIA_KINDS = ['image', 'video', 'audio', 'sticker', 'document']

async function resolveMedia(input) {
  if (Buffer.isBuffer(input) || input instanceof Uint8Array) return input
  if (input && typeof input === 'object' && input.stream) return input.stream
  if (input && typeof input === 'object' && typeof input.url === 'string') return resolveMedia(input.url)
  if (typeof input === 'string' && /^https?:\/\//.test(input)) {
    const res = await fetch(input)
    if (!res.ok) throw new Error('media fetch failed ' + res.status)
    return Buffer.from(await res.arrayBuffer())
  }
  return input
}

function quotedContext(quoted) {
  if (!quoted || !quoted.key) return {}
  return {
    quotedMessageId: quoted.key.id,
    quotedParticipant: quoted.key.participant || quoted.participant || quoted.key.remoteJid,
    quotedRemoteJid: quoted.key.remoteJid,
    quotedMessage: quoted.message
  }
}

function contextFor(content, options) {
  const ctx = quotedContext(options && options.quoted)
  if (Array.isArray(content.mentions) && content.mentions.length) ctx.mentionedJids = content.mentions
  if (content.contextInfo && content.contextInfo.mentionedJid) ctx.mentionedJids = content.contextInfo.mentionedJid
  if (content.contextInfo && content.contextInfo.isForwarded) ctx.isForwarded = true
  return Object.keys(ctx).length ? ctx : undefined
}

async function toZapoContent(content, options) {
  if (typeof content === 'string') return content
  if (content.react) return { type: 'reaction', emoji: content.react.text, target: content.react.key }
  if (content.delete) return { type: 'revoke', target: content.delete }
  if (content.poll) {
    return {
      type: 'poll',
      name: content.poll.name,
      options: content.poll.values,
      selectableCount: content.poll.selectableCount,
      contextInfo: contextFor(content, options)
    }
  }
  const kind = MEDIA_KINDS.find(k => content[k] !== undefined)
  if (kind) {
    const out = { type: kind === 'video' && content.ptv ? 'ptv' : kind, media: await resolveMedia(content[kind]), contextInfo: contextFor(content, options) }
    for (const k of ['jpegThumbnail', 'seconds', 'width', 'height', 'waveform']) {
      if (content[k] !== undefined) out[k] = content[k]
    }
    if (content.caption !== undefined) out.caption = content.caption
    if (content.mimetype) out.mimetype = content.mimetype
    if (content.gifPlayback) out.gifPlayback = true
    if (content.ptt) out.ptt = true
    if (content.fileName) out.fileName = content.fileName
    if (content.viewOnce) out.viewOnce = true
    return out
  }
  if (typeof content.text === 'string') {
    return { type: 'text', text: content.text, contextInfo: contextFor(content, options) }
  }
  if (content.message || content.protocolMessage) return content
  throw new Error('zapoAdapter: unsupported content keys ' + Object.keys(content).join(','))
}

function wrapSend(client) {
  return async (jid, content, options) => {
    const sendOptions = {}
    if (options && options.messageId) sendOptions.id = options.messageId
    if (content && content.edit) sendOptions.editKey = content.edit
    if (content && content.poll && content.poll.messageSecret) sendOptions.messageSecret = content.poll.messageSecret
    const res = await client.message.send(jid, await toZapoContent(content, options), sendOptions)
    return { key: { remoteJid: jid, fromMe: true, id: res.id }, message: null, messageTimestamp: Math.floor(Date.now() / 1000) }
  }
}

const warned = new Set()

function warnOnce(key, text) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn('[zapoAdapter] ' + text)
}

function makeSock(client) {
  const g = client.group
  return {
    sendMessage: wrapSend(client),
    relayMessage: async (jid, message, opts = {}) => {
      if (opts.participant) throw new Error('zapoAdapter: relayMessage participant targeting is not supported')
      if (opts.additionalAttributes) warnOnce('attrs', 'relayMessage additionalAttributes ignored: ' + Object.keys(opts.additionalAttributes).join(','))
      const res = await client.message.send(jid, message, { id: opts.messageId, customNodes: opts.additionalNodes })
      return res.id
    },
    groupParticipantsUpdate: async (jid, participants, action) => {
      const fn = { add: g.addParticipants, remove: g.removeParticipants, promote: g.promoteParticipants, demote: g.demoteParticipants }[action]
      if (!fn) throw new Error('zapoAdapter: unknown participant action ' + action)
      return fn.call(g, jid, participants)
    },
    groupMetadata: jid => g.queryGroupMetadata(jid),
    groupFetchAllParticipating: () => g.queryAllGroups(),
    groupUpdateSubject: (jid, subject) => g.setSubject(jid, subject),
    groupUpdateDescription: (jid, description) => g.setDescription(jid, description),
    groupInviteCode: jid => g.queryInviteCode(jid),
    groupRevokeInvite: jid => g.revokeInvite(jid),
    groupToggleEphemeral: (jid, seconds) => g.setEphemeralDuration(jid, seconds),
    profilePictureUrl: (jid, type) => client.profile.getProfilePicture(jid, type),
    updateProfilePicture: (jid, buf) => client.profile.setProfilePicture(buf, jid),
    updateProfileStatus: text => client.profile.setStatus(text),
    updateProfileName: name => client.profile.setPushName(name),
    sendPresenceUpdate: (type, jid) => (jid ? client.presence.sendChatstate(jid, { state: type }) : client.presence.send(type)),
    requestPairingCode: phone => client.auth.requestPairingCode(phone),
    updateMediaMessage: msg => client.message.requestMediaReupload(msg),
    waUploadToServer: (stream, opts) => client.message.upload(stream, opts),
    readMessages: keys => client.message.sendReceipt(keys, 'read'),
    end: () => client.disconnect && client.disconnect()
  }
}

module.exports = { toZapoContent, makeSock }
