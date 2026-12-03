const fs = require('fs')
const path = require('path')

const MARK = '/*joker:chat_theme*/'
const PATCHES = [
  {
    anchor: 'function resolveMessageTypeAttrFrom(msg) {\n',
    insert: MARK + "if (msg.protocolMessage && msg.protocolMessage.__themeTail) return 'media';\n"
  },
  {
    anchor: 'function resolveEncMediaTypeFrom(msg) {\n',
    insert: MARK + "if (msg.protocolMessage && msg.protocolMessage.__themeTail) return 'chat_theme';\n"
  }
]
const FILES = ['message/encode/content.js', 'esm/message/encode/content.js']

function apply() {
  try {
    const root = path.dirname(require.resolve('zapo-js/package.json'))
    const results = []
    for (const rel of FILES) {
      const file = path.join(root, 'dist', rel)
      let src = fs.readFileSync(file, 'utf8')
      if (src.includes(MARK)) {
        results.push('already')
        continue
      }
      if (!PATCHES.every(p => src.includes(p.anchor))) {
        results.push('anchor-missing')
        continue
      }
      for (const p of PATCHES) src = src.replace(p.anchor, p.anchor + p.insert)
      fs.writeFileSync(file, src)
      results.push('patched')
    }
    return results.join(',')
  } catch (e) {
    return 'error: ' + (e && e.message)
  }
}

module.exports = { apply }
