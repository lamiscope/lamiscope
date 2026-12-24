import {post} from './upstream.mjs'
const options = { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 1 }
const responseLimit = 2 * 1024 * 1024

// Count decoded bytes as they arrive, including compressed or chunked responses.
function bounded(response) {
  if (!response.body) return response
  let received = 0
  const body = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      received += chunk.byteLength
      if (received > responseLimit) throw new Error('RPC response too large',{cause:'large'})
      controller.enqueue(chunk)
    }
  }))
  return new Response(body, { status: response.status, headers: response.headers })
}

export async function publicLookup(signature,signal) {
  const response = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, options] }), signal)
  if ([401,403,429].includes(response.status) || response.status >= 500) {
    await response.body?.cancel()
    const error = new Error('RPC unavailable', { cause: response.status })
    const retry = response.headers.get('retry-after')
    if (retry && response.status === 429) {
      const seconds = /^\d+$/.test(retry) ? Number(retry) : Math.ceil((Date.parse(retry)-Date.now())/1000)
      if (seconds>0) error.retrySeconds=Math.min(60,seconds)
    }
    throw error
  }
  // Keep integer tokens exact even above Number.MAX_SAFE_INTEGER.
  const reply = JSON.parse(await bounded(response).text(), (_, value, context) =>
    typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)
      ? JSON.rawJSON(context.source) : value)
  if (!response.ok || reply?.error || reply?.id !== 1 || reply?.jsonrpc !== '2.0' || !Object.hasOwn(reply,'result')) {
    throw new Error('RPC failed', { cause: reply?.error?.code ?? 'malformed' })
  }
  return reply.result
}
