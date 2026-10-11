const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('./server');
const { checkAccess } = require('./check-openai');
const { loadConfig } = require('./openai-config');

test('only public assets are served; secret and traversal routes are blocked', async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const request = url => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: url }, res => {
      let body = ''; res.on('data', data => body += data);
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
  try {
    for (const route of ['/', '/index.html', '/app.js', '/styles.css', '/app.js?v=1', '/vault-settings.js', '/personalization.mjs']) {
      assert.equal((await request(route)).status, 200);
    }
    for (const route of ['/.env.local', '/%2eenv.local', '/.env.example', '/server.js', '/openai-config.js', '/package.json', '/node_modules/dotenv/package.json', '/../.env.local', '/%2e%2e%2f.env.local', '/..%5c.env.local']) {
      assert.equal((await request(route)).status, 404);
    }
    assert.equal((await request('/%ZZ')).status, 400);
    assert.equal((await request('/')).status, 200);
    const secret = loadConfig().apiKey;
    if (secret) {
      for (const asset of ['index.html', 'app.js', 'styles.css', 'vault-settings.js', 'personalization.mjs', 'receipt-editor.js']) {
        assert.equal(fs.readFileSync(path.join(__dirname, asset), 'utf8').includes(secret), false);
      }
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('credential check handles missing, valid, unavailable, and invalid credentials safely', async () => {
  const config = { apiKey: 'test-secret-not-a-real-key', model: 'gpt-6-luna' };
  const client = ids => ({ models: { async *list() { for (const id of ids) yield { id }; } } });
  assert.equal((await checkAccess({ ...config, apiKey: '' }, null)).ok, false);
  assert.equal((await checkAccess(config, client(['other-model', 'gpt-6-luna']))).ok, true);
  assert.equal((await checkAccess(config, client(['other-model']))).ok, false);
  for (const status of [401, 403, 429, 500, undefined]) {
    const result = await checkAccess(config, { models: { list() { throw Object.assign(new Error(config.apiKey), { status }); } } });
    assert.equal(result.ok, false);
    assert.equal(result.message.includes(config.apiKey), false);
  }
});

test('process environment takes precedence over local configuration', () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;
  try {
    process.env.OPENAI_API_KEY = 'environment-test-value';
    process.env.OPENAI_MODEL = 'gpt-6-luna';
    assert.equal(loadConfig().apiKey, 'environment-test-value');
    assert.equal(loadConfig().model, 'gpt-6-luna');
  } finally {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalModel;
  }
});
