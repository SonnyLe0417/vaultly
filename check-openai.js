const OpenAI = require('openai');
const { loadConfig } = require('./openai-config');

async function checkAccess(config, client) {
  if (!config.apiKey) return { ok: false, message: 'OPENAI_API_KEY is missing. Manual receipt entry is still available.' };
  try {
    for await (const model of client.models.list()) {
      if (model.id === config.model) return { ok: true, message: 'OpenAI authenticated; configured model is listed. Receipt extraction has not been tested.' };
    }
    return { ok: false, message: 'OpenAI authenticated, but the configured model is not listed. No alternate model was selected.' };
  } catch (error) {
    const messages = {
      401: 'OpenAI rejected the credentials. Check whether the key is valid or expired.',
      403: 'OpenAI denied access. Check project permissions.',
      429: 'OpenAI rate or quota limit reached. Check project limits and billing.'
    };
    return { ok: false, message: messages[error.status] || 'OpenAI access check failed. Check connectivity and service availability.' };
  }
}
async function main() {
  const config = loadConfig();
  const client = config.apiKey ? new OpenAI({ apiKey: config.apiKey, timeout: 15000, maxRetries: 0 }) : null;
  const result = await checkAccess(config, client);
  console.log(result.message);
  process.exitCode = result.ok ? 0 : 1;
}
if (require.main === module) main().catch(() => {
  console.error('OpenAI configuration check failed.');
  process.exitCode = 1;
});
module.exports = { checkAccess };
