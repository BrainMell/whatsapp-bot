# Baileys -> Zapo audit

Branch: migrate/zapo-poc. Production stays on Baileys (^7.0.0-rc13). Nothing here touches runtime code.

Zapo source read: zapo-js 1.12.2 (src/client/WaClient.ts and src/client/coordinators/*).

## Baileys call counts in this repo

| Baileys call | Uses | Zapo equivalent | Status |
|---|---|---|---|
| sock.sendMessage | 2411 | client.message.send(jid, content, opts); content is string, typed message, or raw Proto.IMessage | adapter needed, per-type mapping (text, image, video, audio, sticker, poll, react, edit, delete, mentions, quoted, gifPlayback, viewOnce) |
| sock.user | 56 | client.auth / session identity | verify shape (id, lid, name) |
| sock.groupParticipantsUpdate | 28 | group.addParticipants / removeParticipants / promoteParticipants / demoteParticipants | direct |
| sock.relayMessage | 24 | message.send with Proto.IMessage | partial, check each of the 24 sites |
| sock.updateMediaMessage | 17 | message.requestMediaReupload | direct |
| sock.authState | 12 | auth store (SQLite/Redis/Mongo/MySQL/Postgres) | rewrite, new store; no migration of Baileys creds, needs fresh pairing |
| sock.profilePictureUrl | 11 | profile.getProfilePicture(jid, type) | direct |
| sock.groupSettingUpdate | 11 | group.setSetting, setMemberAddMode, setMemberLinkMode | direct |
| sock.ws | 10 | lowlevel.sendNode / query / registerIncomingHandler | rewrite, depends on what the 10 sites do |
| sock.waUploadToServer | 9 | message.upload | direct |
| sock.ev | 9 | client events | map event names and payload shapes |
| sock.groupMetadata | 8 | group.queryGroupMetadata | direct, field names differ (WaGroupMetadata) |
| sock.groupFetchAllParticipating | 6 | group.queryAllGroups | direct |
| sock.sendPresenceUpdate | 2 | presence.send / sendChatstate | direct |
| sock.requestPairingCode | 2 | client.auth.requestPairingCode(phone) | direct, call while connect() runs |
| sock.updateProfilePicture | 1 | profile.setProfilePicture | direct |
| sock.groupUpdateSubject | 1 | group.setSubject | direct |
| sock.groupUpdateDescription | 1 | group.setDescription | direct |
| sock.groupToggleEphemeral | 1 | group.setEphemeralDuration | direct |
| sock.groupRevokeInvite | 1 | group.revokeInvite | direct |
| sock.groupInviteCode | 1 | group.queryInviteCode | direct |

Zapo also exposes things Baileys lacked or made awkward: community/subgroup management, membership approval requests, usernames, newsletters, broadcast lists, status, privacy, business, WASM native crypto, optional VoIP.

## Open questions (must be proven on a test number, not assumed)

1. Sticker sending: protocol and media layers know about 'sticker' and sticker packs, but the README does not document it. Needs a live test with webp stickers (the bot sends many).
2. LID handling: group participants carry lid and phoneNumber fields; check how mention and admin checks in this bot map JIDs.
3. gifPlayback video (spin clips): confirm Zapo's video content supports the gif flag.
4. Reconnect and keepalive behavior over days; open issues were not triaged yet.
5. Memory: no published numbers. Measure the bot's baseline first, then Zapo under the same load.
6. Auth: fresh pairing required on every bot number; old Baileys auth folders are not reusable.
7. The 24 relayMessage and 10 ws call sites need individual review.

## Plan status

1. Profile bot memory on a box: pending, needs box access (command below).
2. Audit: this document, first pass done from source reading only.
3. Adapter plus PoC on a spare number: not started.
4. Side-by-side comparison: not started.
5. Decision: after 3 and 4.

## Memory baseline (run on a box)

    pm2 jlist | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>JSON.parse(s).forEach(p=>console.log(p.name,Math.round(p.monit.memory/1048576)+'MB',p.monit.cpu+'%')))"

Take readings right after boot, after 1h, and after 24h.

## Internals the bot uses beyond sock.* (from docs/MIGRATION_INVENTORY.md)

| Baileys internal | Where | Zapo |
|---|---|---|
| core/utils/baileysPatch.js patches lib/Socket/messages-send.js (chat_theme mediatype) | index.js, groupTools.js | no equivalent seen; needs lowlevel.sendNode or a Zapo patch, unproven |
| raw protobuf bytes appended (field 30 theme, sound sticker field) | groupTools.js, soundSticker.js | send accepts Proto.IMessage; unknown raw fields need Zapo's proto to carry them |
| MEDIA_HKDF_KEY_MAPPING seeding for sticker packs | stickerPack.js, qa_sticker_pack.js | Zapo has native 'sticker-pack' send type; may replace the hand-built version |
| decryptPollVote | murdermystery/index.js | Zapo has addon-crypto and message.tryDecryptAddon; likely auto |
| generateWAMessageFromContent / prepareWAMessageMedia / proto | protoLab, flowLab, listMenu, menuLab, dbTimelines, adminConsole | Zapo exports its own Proto; builders differ, each lab command must be re-proven |
| downloadMediaMessage / downloadContentFromMessage | fx.js, antinude.js, audioclip.js | message.download / downloadBytes |
| jidNormalizedUser | ~60 sites | trivial local helper |
| generateMessageID | gstatusModeration.js | no direct export found, needs a local generator |
| makeWASocket, useMultiFileAuthState, makeCacheableSignalKeyStore, fetchLatestBaileysVersion, DisconnectReason | core/engine.js, scripts/pair.js | replaced by WaClient plus a store; connection lifecycle rewritten |

Zapo send types found: text, reaction, revoke, pin, keep, poll, poll-vote, event, event-response, image, video, ptv, audio, document, sticker, sticker-pack. Media fields are the raw proto fields, so gifPlayback and ptt pass through.

## Adapter status

core/wa/zapoAdapter.js (not wired into the engine): translates Baileys-style sendMessage content (text, mentions, quoted, image, video, audio, sticker, document, react, delete, poll) and maps the direct group, profile, presence, pairing, media-reupload and upload calls. Translation checked against a fake client only, nothing sent to WhatsApp.
