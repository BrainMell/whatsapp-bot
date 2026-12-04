const fs = require('fs')

const MAX_FILE_BYTES = 32 * 1024 * 1024

function pngDims(b) {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

function gifDims(b) {
  if (b.length < 10 || b.toString('latin1', 0, 3) !== 'GIF') return null
  return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
}

function jpegDims(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++
      continue
    }
    const marker = b[i + 1]
    if (marker === 0xff) {
      i++
      continue
    }
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    i += 2 + b.readUInt16BE(i + 2)
  }
  return null
}

function webpDims(b) {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null
  const kind = b.toString('latin1', 12, 16)
  if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
  if (kind === 'VP8L') {
    const bits = b.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  return null
}

function mp4Dims(b) {
  let from = 0
  while (from < b.length) {
    const at = b.indexOf('tkhd', from, 'latin1')
    if (at < 0 || at + 96 > b.length) return null
    const base = at + 4
    const offset = b[base] === 1 ? 88 : 76
    if (base + offset + 8 <= b.length) {
      const width = Math.round(b.readUInt32BE(base + offset) / 65536)
      const height = Math.round(b.readUInt32BE(base + offset + 4) / 65536)
      if (width > 0 && height > 0) return { width, height }
    }
    from = at + 4
  }
  return null
}

function fromBuffer(b) {
  if (!Buffer.isBuffer(b)) return null
  try {
    const found = pngDims(b) || jpegDims(b) || webpDims(b) || gifDims(b) || (b.toString('latin1', 4, 8) === 'ftyp' ? mp4Dims(b) : null)
    return found && found.width > 0 && found.height > 0 ? found : null
  } catch {
    return null
  }
}

function fromSource(src) {
  if (Buffer.isBuffer(src)) return fromBuffer(src)
  const url = typeof src === 'string' ? src : src && src.url
  if (typeof url !== 'string' || /^https?:\/\//i.test(url)) return null
  try {
    if (fs.statSync(url).size > MAX_FILE_BYTES) return null
    return fromBuffer(fs.readFileSync(url))
  } catch {
    return null
  }
}

module.exports = { fromBuffer, fromSource }
