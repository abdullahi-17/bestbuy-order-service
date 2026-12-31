'use strict'

const { randomBytes } = require('node:crypto')

async function catalogue() {
  const url = process.env.PRODUCT_SERVICE_URL ||
    (process.env.KUBERNETES_SERVICE_HOST ? 'http://product-service:3002/' : 'http://localhost:3002/')
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error('Catalogue unavailable')
  return response.json()
}

module.exports = async function (fastify) {
  const telemetry = require('../telemetry')(fastify)
  fastify.decorateRequest('checkoutTrace', null)
  fastify.decorate('checkoutMetrics', telemetry.metrics)
  fastify.post('/', { onRequest: telemetry.onRequest, onResponse: telemetry.onResponse }, async function (request, reply) {
    const { customerId, items } = request.body || {}
    const key = request.headers['idempotency-key']
    if (typeof customerId !== 'string' || !customerId.trim() || customerId.length > 100 ||
        (key !== undefined && !/^[0-9]{30}$/.test(key)) ||
        !Array.isArray(items) || !items.length || items.length > 100 ||
        items.some(item => !Number.isSafeInteger(item?.productId) || item.productId < 1 ||
          !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100 ||
          !Number.isFinite(item.price) || item.price <= 0) ||
        new Set(items.map(item => item.productId)).size !== items.length) {
      return reply.code(400).send({ error: 'Invalid checkout details' })
    }

    let products
    try {
      products = await (fastify.readCatalogue || catalogue)()
      if (!Array.isArray(products)) throw new Error('Invalid catalogue')
    } catch {
      return reply.code(503).send({ error: 'Could not check prices' })
    }
    const lines = []
    for (const { productId, quantity, price } of items) {
      const product = products.find(row => row?.id === productId)
      if (!product || !Number.isFinite(product.price) || product.price !== price ||
          !Number.isSafeInteger(Math.round(price * 100) * quantity)) {
        return reply.code(409).send({ error: 'Refresh the catalogue and review your cart' })
      }
      lines.push({ productId, quantity, price: product.price })
    }

    // Keep the numeric string contract, including leading zeroes on retries.
    const orderId = key || BigInt('0x' + randomBytes(16).toString('hex')).toString().padStart(30, '0').slice(-30)
    const totalCents = lines.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0)
    if (!Number.isSafeInteger(totalCents)) return reply.code(400).send({ error: 'Invalid total' })
    try {
      const { trace_id, span_id } = request.checkoutTrace
      await fastify.sendMessage(Buffer.from(JSON.stringify({ orderId, customerId, items: lines })), orderId, `00-${trace_id}-${span_id}-01`)
    } catch {
      request.log.error(request.checkoutTrace, 'Order queue delivery failed')
      return reply.code(503).send({ error: 'Order queue did not confirm delivery' })
    }
    return reply.code(201).send({ orderId, totalCents })
  })

  fastify.get('/health', async () => ({ status: 'ok', version: process.env.APP_VERSION || '0.1.0' }))
}
