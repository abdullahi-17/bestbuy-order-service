'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const Fastify = require('fastify')
const routes = require('../routes/root')

for (const status of [201, 503]) {
  test('checkout returns ' + status + ' based on broker confirmation', async t => {
    const app = Fastify()
    t.after(() => app.close())
    const payload = { customerId: 'test', items: [{ productId: 4, quantity: 2, price: 649.99 }] }
    app.decorate('readCatalogue', async () => [{ id: 4, price: 649.99 }])
    const sent = []
    app.decorate('sendMessage', async message => {
      sent.push(JSON.parse(message.toString()))
      if (status === 503) throw new Error('Broker unavailable')
    })
    app.register(routes)
    const response = await app.inject({ method: 'POST', url: '/', payload })
    assert.equal(response.statusCode, status)
    assert.match(sent[0].orderId, /^\d{30}$/)
    assert.deepEqual(sent, [{ ...payload, orderId: sent[0].orderId }])
    if (status === 201) assert.equal(response.json().totalCents, 129998)
  })
}

test('reject invalid lines before publishing and reuse the checkout key on retries', async t => {
  const app = Fastify()
  t.after(() => app.close())
  const sent = []
  app.decorate('readCatalogue', async () => [{ id: 4, price: 649.99 }])
  app.decorate('sendMessage', async body => sent.push(JSON.parse(body.toString())))
  app.register(routes)
  const key = '012345678901234567890123456789'
  const submit = (price, quantity) => app.inject({
    method: 'POST', url: '/', headers: { 'idempotency-key': key },
    payload: { customerId: 'test', status: 2, items: [{ productId: 4, quantity, price }] }
  })
  assert.equal((await submit(0.01, 1)).statusCode, 409)
  assert.equal((await submit(649.99, -1)).statusCode, 400)
  assert.equal(sent.length, 0)
  for (let i = 0; i < 2; i++) assert.equal((await submit(649.99, 1)).json().orderId, key)
  assert.deepEqual(sent[0], sent[1])
  assert.equal(sent[0].status, undefined)
})

test('Fastify loads all service plugins and exposes health without a broker', async t => {
  const app = Fastify()
  t.after(() => app.close())
  app.register(require('../app'))
  const response = await app.inject('/health')
  assert.equal(response.statusCode, 200)
  assert.equal(response.json().status, 'ok')
})

test('trace context links checkout to delivery without identifying customers in metrics', async t => {
  const logs = []
  const app = Fastify({ logger: { stream: { write: line => logs.push(JSON.parse(line)) } } })
  t.after(() => app.close())
  let envelope
  app.decorate('readCatalogue', async () => [{ id: 4, price: 649.99 }])
  app.decorate('sendMessage', async (data, id, traceparent) => {
    envelope = { body: JSON.parse(data), traceparent }
  })
  let readMetrics
  app.register(async instance => {
    await routes(instance)
    readMetrics = instance.checkoutMetrics
  })
  const payload = { customerId: 'fixture-customer', items: [{ productId: 4, quantity: 1, price: 649.99 }] }
  const response = await app.inject({ method: 'POST', url: '/', payload })
  const span = logs.find(row => row.event === 'checkout')
  assert.equal(span.outcome, 'accepted')
  assert.equal(span.trace_id, response.headers['x-trace-id'])
  assert.match(envelope.traceparent, /^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/)
  assert.equal(envelope.traceparent, `00-${span.trace_id}-${span.span_id}-01`)
  assert.equal(envelope.body.orderId, response.json().orderId)
  assert.doesNotMatch(JSON.stringify(span), /fixture-customer/)
  await app.inject({ method: 'POST', url: '/', payload: {} })
  app.sendMessage = async () => { throw new Error('test outage') }
  await app.inject({ method: 'POST', url: '/', payload })
  const metrics = readMetrics()
  for (const outcome of ['accepted', 'rejected', 'unavailable']) {
    assert.ok(metrics.includes(`retailops_checkouts_total{outcome="${outcome}"} 1`))
  }
  assert.ok(!metrics.includes(span.trace_id) && !metrics.includes(payload.customerId))
  if (process.env.RETAILOPS_TRACE_FIXTURE) {
    require('node:fs').writeFileSync(process.env.RETAILOPS_TRACE_FIXTURE,
      JSON.stringify({ envelope, span }), { flag: 'wx', mode: 0o600 })
  }
})
