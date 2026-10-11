const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./openai-config');
const { createScanHandler } = require('./scan-api');
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/receipt-editor.js', ['receipt-editor.js', 'text/javascript; charset=utf-8']],
  ['/vault-settings.js', ['vault-settings.js', 'text/javascript; charset=utf-8']],
  ['/personalization.mjs', ['personalization.mjs', 'text/javascript; charset=utf-8']],
  ['/money.mjs', ['money.mjs', 'text/javascript; charset=utf-8']],
  ['/receipt-details.mjs', ['receipt-details.mjs', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']]
]);
function createServer(options = {}) {
  const config = options.config || loadConfig();
  const scan = createScanHandler(config, options.scanDependencies);
  return http.createServer((request, response) => {
    if (request.url === '/api/receipts/scan' && request.method === 'POST') {
      scan(request, response).catch(() => { if (!response.writableEnded) { response.writeHead(500); response.end('Server error'); } });
      return;
    }
    if (request.url === '/healthz' && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end('{"status":"ok"}'); return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end('Method not allowed');
      return;
    }
    let requested;
    try { requested = decodeURIComponent(request.url.split('?')[0]); }
    catch { response.writeHead(400); response.end('Invalid URL'); return; }
    const asset = assets.get(requested);
    if (!asset) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    fs.readFile(path.join(__dirname, asset[0]), (error, contents) => {
      if (error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500);
        response.end(error.code === 'ENOENT' ? 'Not found' : 'Server error');
        return;
      }
      response.writeHead(200, { 'Content-Type': asset[1], 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : contents);
    });
  });
}
if (require.main === module) {
  const config = loadConfig();
  const port = Number(process.env.PORT) || 3000;
  createServer({ config }).listen(port, '0.0.0.0', () => {
    console.log(`Vaultly is running at http://localhost:${port}`);
    console.log(config.apiKey ? 'OpenAI configured (access not yet verified).' : 'OpenAI not configured; manual receipts remain available.');
  });
}
module.exports = { createServer };
