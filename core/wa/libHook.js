const Module = require('module')

if (process.env.WA_LIB === 'zapo') {
  const patched = require('./zapoPatch').apply()
  if (patched !== 'already,already') console.log('[zapoPatch]', patched)
  const compatPath = require.resolve('./zapoCompat')
  const origResolve = Module._resolveFilename
  Module._resolveFilename = function (request, ...rest) {
    if (request === '@whiskeysockets/baileys') return compatPath
    return origResolve.call(this, request, ...rest)
  }
}
