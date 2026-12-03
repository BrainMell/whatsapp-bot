const fs = require('fs')
const path = require('path')
const { EventEmitter } = require('events')
const { WaClient, createStore, createNoopLogger } = require('zapo-js')
const { createSqliteStore } = require('@zapo-js/store-sqlite')
const { makeSock } = require('./zapoAdapter')
const compat = require('./zapoCompat')

const DB_NAME = 'zapo.sqlite'
const PROVIDERS = ['auth', 'signal', 'preKey', 'session', 'identity', 'senderKey', 'appState', 'privacyToken', 'messages', 'threads', 'contacts']
const PARTICIPANT_ACTIONS = new Set(['add', 'remove', 'promote', 'demote'])
const SETTING_ACTIONS = new Set(['subject', 'description', 'announce', 'restrict', 'ephemeral'])
const LOGGED_OUT = 401
const CONNECTION_CLOSED = 428

function hasSession(authPath) {
  try {
    return fs.statSync(path.join(authPath, DB_NAME)).size > 0
  } catch {
    return false
  }
}

function bare(jid) {
  return typeof jid === 'string' ? jid.split('@')[0].split(':')[0] : ''
}

function pairJids(a, b, onLidPair) {
  if (!onLidPair || !a || !b) return
  const lidJid = [a, b].find(j => typeof j === 'string' && j.endsWith('@lid'))
  const phoneJid = [a, b].find(j => typeof j === 'string' && j.endsWith('@s.whatsapp.net'))
  if (lidJid && phoneJid) onLidPair(bare(lidJid), bare(phoneJid))
}

function toBaileysMetadata(m, onLidPair) {
  for (const p of m.participants) {
    const phone = p.phoneNumber ? (String(p.phoneNumber).includes('@') ? p.phoneNumber : p.phoneNumber + '@s.whatsapp.net') : undefined
    pairJids(p.lid || p.jid, phone || p.jid, onLidPair)
  }
  return {
    id: m.jid,
    subject: m.subject,
    subjectOwner: m.subjectOwner,
    subjectTime: m.subjectTime,
    owner: m.owner,
    creation: m.creation,
    desc: m.desc,
    descId: m.descId,
    restrict: m.restrict,
    announce: m.announce,
    size: m.size ?? m.participants.length,
    addressingMode: m.addressingMode,
    ephemeralDuration: m.ephemeral,
    isCommunity: m.isParentGroup,
    joinApprovalMode: m.membershipApprovalEnabled,
    memberAddMode: m.memberAddMode === 'all_member_add',
    participants: m.participants.map(p => ({
      id: p.jid,
      lid: p.lid,
      phoneNumber: p.phoneNumber,
      admin: p.isSuperAdmin ? 'superadmin' : p.isAdmin ? 'admin' : null
    }))
  }
}

function toWAMessage(event) {
  return {
    key: {
      remoteJid: event.key.remoteJid,
      id: event.key.id,
      fromMe: !!event.key.fromMe,
      participant: event.key.participant,
      participantAlt: event.key.participantAlt,
      remoteJidAlt: event.key.remoteJidAlt
    },
    message: event.message,
    pushName: event.pushName,
    messageTimestamp: event.timestampSeconds || Math.floor(Date.now() / 1000)
  }
}

function createZapoSocket({ authPath, sessionId = 'bot', onLidPair }) {
  fs.mkdirSync(authPath, { recursive: true })
  const store = createStore({
    backends: { sqlite: createSqliteStore({ path: path.join(authPath, DB_NAME), driver: 'auto' }) },
    providers: Object.fromEntries(PROVIDERS.map(p => [p, 'sqlite']))
  })
  const client = new WaClient(
    { store, sessionId, connectTimeoutMs: 20000, nodeQueryTimeoutMs: 10000, history: { enabled: false } },
    createNoopLogger()
  )
  compat.setClient(client)
  const ev = new EventEmitter()
  ev.setMaxListeners(0)
  const sock = Object.assign(makeSock(client), {
    ev,
    client,
    user: undefined,
    authState: { creds: { me: undefined, registered: false } },
    ws: Object.assign(new EventEmitter(), { isOpen: false })
  })
  const groupApi = client.group
  sock.groupMetadata = async jid => toBaileysMetadata(await groupApi.queryGroupMetadata(jid), onLidPair)
  sock.groupFetchAllParticipating = async () => {
    const all = await groupApi.queryAllGroups()
    const list = Array.isArray(all) ? all : Object.values(all)
    return Object.fromEntries(list.map(g => [g.jid, toBaileysMetadata(g, onLidPair)]))
  }

  const syncIdentity = () => {
    const c = client.getCredentials()
    if (!c || !c.meJid) return
    sock.user = { id: c.meJid, lid: c.meLid, name: c.meDisplayName }
    sock.authState.creds.me = { id: c.meJid, lid: c.meLid, name: c.meDisplayName }
    sock.authState.creds.registered = true
  }

  client.on('auth_qr', ({ qr }) => ev.emit('connection.update', { qr }))
  client.on('auth_paired', () => syncIdentity())
  client.on('connection', e => {
    if (e.status === 'open') {
      syncIdentity()
      sock.ws.isOpen = true
      ev.emit('connection.update', { connection: 'open', isNewLogin: e.isNewLogin })
      return
    }
    sock.ws.isOpen = false
    if (e.status === 'close') {
      const statusCode = e.isLogout ? LOGGED_OUT : CONNECTION_CLOSED
      ev.emit('connection.update', {
        connection: 'close',
        lastDisconnect: { error: Object.assign(new Error(e.reason), { output: { statusCode } }), date: new Date() }
      })
    } else {
      ev.emit('connection.update', { connection: 'connecting' })
    }
  })
  client.on('message', e => {
    pairJids(e.key.participant, e.key.participantAlt, onLidPair)
    pairJids(e.key.remoteJid, e.key.remoteJidAlt, onLidPair)
    ev.emit('messages.upsert', { type: 'notify', messages: [toWAMessage(e)] })
  })
  client.on('message_addon', e => {
    if (e.kind === 'poll_vote') {
      const vote = e.decrypted && e.decrypted.pollVote
      if (!vote) return
      ev.emit('messages.upsert', {
        type: 'notify',
        messages: [{
          key: { remoteJid: e.key.remoteJid, id: e.key.id, fromMe: false, participant: e.key.participant },
          message: {
            pollUpdateMessage: {
              pollCreationMessageKey: { remoteJid: e.key.remoteJid, id: e.targetMessageId, fromMe: true },
              vote: { zapoDecrypted: vote }
            }
          },
          messageTimestamp: Math.floor(Date.now() / 1000)
        }]
      })
      return
    }
    if (e.kind !== 'reaction') return
    const d = e.decrypted || {}
    ev.emit('messages.reaction', [{
      key: { remoteJid: e.key.remoteJid, id: e.targetMessageId, fromMe: false },
      reaction: { text: d.text ?? d.emoji ?? '', key: e.key },
      sender: e.key.participant || e.key.remoteJid
    }])
  })
  client.on('group', e => {
    const id = e.groupJid
    if (!id) return
    if (PARTICIPANT_ACTIONS.has(e.action)) {
      ev.emit('group-participants.update', {
        id,
        author: e.authorJid,
        action: e.action,
        participants: (e.participants || []).map(p => p.jid)
      })
      return
    }
    if (SETTING_ACTIONS.has(e.action)) {
      const update = { id, author: e.authorJid }
      if (e.subject !== undefined) update.subject = e.subject
      if (e.description !== undefined) update.desc = e.description
      if (e.action === 'announce') update.announce = e.enabled
      if (e.action === 'restrict') update.restrict = e.enabled
      ev.emit('groups.update', [update])
    }
  })

  sock.hasSession = () => hasSession(authPath)
  let started = false
  sock.start = () => {
    if (started) return
    started = true
    client.connect().catch(err => {
      sock.ws.isOpen = false
      ev.emit('connection.update', {
        connection: 'close',
        lastDisconnect: { error: Object.assign(err, { output: { statusCode: CONNECTION_CLOSED } }), date: new Date() }
      })
    })
  }
  const origOn = ev.on.bind(ev)
  ev.on = (name, fn) => {
    origOn(name, fn)
    if (name === 'messages.upsert') setImmediate(sock.start)
    return ev
  }
  sock.end = () => client.disconnect()
  return sock
}

module.exports = { createZapoSocket, hasSession }
