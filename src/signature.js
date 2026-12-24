const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

// A transaction signature is exactly 64 bytes. Each leading "1" encodes a zero byte.
export function validSignature(text) {
  return validBase58(text, 64, 88)
}

export function validKey(text) {
  return validBase58(text, 32, 44)
}

function validBase58(text, length, max) {
  if (typeof text !== 'string' || text.length < length || text.length > max) return false
  let value = 0n
  for (const ch of text) {
    const digit = alphabet.indexOf(ch)
    if (digit < 0) return false
    value = value * 58n + BigInt(digit)
  }
  const leadingZeros = text.match(/^1*/)[0].length
  const bytes = value === 0n ? 0 : Math.ceil(value.toString(16).length / 2)
  return leadingZeros + bytes === length
}
