const assert = require('node:assert/strict')
const { test } = require('node:test')
const { loadTs } = require('./support/load-ts.cjs')

// The real Axios client and interceptors; a dummy adapter answers 401 locally.
function fixture(t, sessionToken, sessionStatus = 200) {
  const handled = []
  const sent = []
  const api = loadTs('app/_helpers/api.ts', {
    './sessionExpiry': {
      bearerToken: header => header.replace(/^Bearer /, ''),
      handleBackendUnauthorized: async token => { handled.push(token) },
    },
  })
  t.mock.method(globalThis, 'fetch', async () => new Response(
    JSON.stringify(sessionToken ? { backendToken: sessionToken } : {}), { status: sessionStatus },
  ))
  api.default.defaults.adapter = async config => {
    sent.push(config.url)
    const error = new Error('Request failed with status code 401')
    error.config = config
    error.response = { status: 401, data: {}, headers: {}, config }
    error.isAxiosError = true
    throw error
  }
  t.mock.method(console, 'error', () => {})
  const settle = () => new Promise(resolve => setImmediate(resolve))
  return { api, handled, sent, settle }
}

test('a 401 for a request that carried the session token ends the session', async t => {
  const { api, handled, settle } = fixture(t, 'token-A')
  await assert.rejects(api.mypageApi.getMypage(), error => error.response.status === 401)
  await settle()
  assert.deepEqual(handled, ['token-A'])
})

test('an anonymous 401 is left to the page (no session to end)', async t => {
  const { api, handled, settle } = fixture(t, null)
  await assert.rejects(api.mypageApi.getMypage(), error => error.response.status === 401)
  await settle()
  assert.deepEqual(handled, [])
})

test('the logout call itself does not re-enter the handler', async t => {
  const { api, handled, settle } = fixture(t, 'token-A')
  await assert.rejects(api.authApi.logout(), error => error.response.status === 401)
  await settle()
  assert.deepEqual(handled, [])
})

test('a failed session check stops the request instead of sending it as anonymous', async t => {
  const { api, handled, sent, settle } = fixture(t, 'token-A', 503)
  await assert.rejects(api.mypageApi.getMypage(), error => error.response === undefined)
  await assert.rejects(api.authApi.logout(), error => error.response === undefined)
  await settle()
  assert.deepEqual([sent, handled], [[], []])
})
