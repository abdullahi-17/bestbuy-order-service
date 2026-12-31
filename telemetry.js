'use strict'

const http = require('node:http')
const { randomBytes } = require('node:crypto')

function checkoutTelemetry (app) {
  const counts = { accepted: 0, rejected: 0, unavailable: 0 }
  let seconds = 0

  function metrics () {
    return [
      '# TYPE retailops_checkouts_total counter',
      ...Object.entries(counts).map(([outcome, value]) =>
        `retailops_checkouts_total{outcome="${outcome}"} ${value}`),
      '# TYPE retailops_checkout_seconds_total counter',
      'retailops_checkout_seconds_total ' + seconds,
      ''
    ].join('\n')
  }

  // Keep telemetry off the public checkout proxy, even when running locally.
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' })
    res.end(metrics())
  })
  server.on('error', err => app.log.warn({ code: err.code }, 'Metrics listener unavailable'))
  app.addHook('onListen', async () => {
    server.listen(9100, '127.0.0.1')
  })
  app.addHook('onClose', async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
  })

  return {
    metrics,
    async onRequest (request, reply) {
      request.checkoutTrace = {
        trace_id: randomBytes(16).toString('hex'),
        span_id: randomBytes(8).toString('hex')
      }
      reply.header('x-trace-id', request.checkoutTrace.trace_id)
    },
    async onResponse (request, reply) {
      const outcome = reply.statusCode === 201 ? 'accepted'
        : reply.statusCode >= 500 ? 'unavailable' : 'rejected'
      counts[outcome]++
      seconds += reply.elapsedTime / 1000
      request.log.info({
        ...request.checkoutTrace, service: 'order-service', event: 'checkout',
        outcome, status: reply.statusCode, duration_ms: reply.elapsedTime
      }, 'Checkout finished')
    }
  }
}

module.exports = checkoutTelemetry
