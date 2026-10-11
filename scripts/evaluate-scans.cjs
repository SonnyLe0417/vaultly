const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const dotenv = require('dotenv');
const { validateFile, responseRequest, draftFromResponse, costFromUsage } = require('../scan-core');
const outputDir = path.join(__dirname, '..', 'output');
const reportPath = path.join(outputDir, 'extraction-report.json');
const fixtureDir = path.join(__dirname, '..', 'fixtures');
async function main() {
  dotenv.config({ path: path.join(__dirname, '..', '.env.beta.local'), quiet: true });
  if (!process.env.OPENAI_API_KEY) throw new Error('missing key');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 60000 });
  fs.mkdirSync(outputDir, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'manifest.json')));
  // Resume the same budget ledger across retries and process restarts.
  const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath)) : { calls: 0, estimated_cost: 0, reserved_cost: 0, input_tokens: 0, output_tokens: 0, results: [] };
  if (report.schema_version !== 2) {
    report.previous_results = report.results; report.results = []; report.schema_version = 2;
  }
  if (process.argv.includes('--retry-failed')) report.results = report.results.filter(r => r.error !== 'scan_failed');
  const persist = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  for (const fixture of manifest) {
    if (report.results.some(r => r.filename === fixture.filename)) continue;
    if (report.calls >= 50 || report.reserved_cost + 0.02 > 1) break;
    const file = await validateFile(fs.readFileSync(path.join(fixtureDir, fixture.filename)), fixture.mime);
    // Reserve a conservative estimate before every live call. Unknown failed usage retains its reservation.
    report.calls++; report.reserved_cost += 0.02; persist();
    let response, draft, errorCode, errorStatus, errorType;
    try {
      response = await client.responses.create(responseRequest(file));
      draft = draftFromResponse(response);
    } catch (error) { errorCode = error.code === 'unreadable' ? 'unreadable' : 'scan_failed'; errorStatus = Number.isInteger(error.status) ? error.status : null; errorType = ['invalid_output','unreadable'].includes(error.code) ? error.code : ['APIConnectionTimeoutError','APIConnectionError'].includes(error.name) ? error.name : 'provider_error'; }
    if (response?.usage) {
      report.input_tokens += response.usage.input_tokens; report.output_tokens += response.usage.output_tokens;
      const cost = costFromUsage(response.usage);
      report.estimated_cost += cost; report.reserved_cost += cost - 0.02;
    }
    const readable = fixture.warning !== 'unreadable';
    const fields = ['merchant', 'total', 'purchased_on', 'tax', 'savings'];
    const fieldMatches = Object.fromEntries(fields.map(field => [field, draft?.[field] === fixture.expected[field]]));
    const warningPass = !fixture.warning || (fixture.warning === 'unreadable' ? errorCode === 'unreadable' : draft?.warnings.includes(fixture.warning) && (fixture.warning === 'non_usd' ? draft.total === null : draft.purchased_on === null));
    const itemsPass = !readable || fixture.items.every(item => draft?.item?.toLowerCase().includes(item.toLowerCase()));
    report.results.push({ filename: fixture.filename, readable, fieldMatches, warningPass: Boolean(warningPass), itemsPass, error: errorCode || null, error_status: errorStatus, error_type: errorType, response_status: response?.status, ...(draft ? { draft } : {}) });
    persist(); console.log(`${fixture.filename}: ${errorCode || (Object.values(fieldMatches).every(Boolean) && warningPass && itemsPass ? 'pass' : 'review required')}`);
    if (errorCode === 'scan_failed') { console.log('Provider request failed; stopping without automatic retries.'); break; }
  }
  let correct = 0, checked = 0;
  for (const result of report.results) {
    const fixture = manifest.find(f => f.filename === result.filename);
    for (const field of ['merchant', 'total', 'purchased_on']) {
      if (fixture.expected[field] !== null) { checked++; if (result.fieldMatches[field]) correct++; }
    }
  }
  report.accuracy = checked ? correct / checked : 0;
  report.passed = report.results.length === manifest.length && report.accuracy >= 0.95 && report.results.every(r => r.warningPass && r.itemsPass && (!r.readable && r.error === 'unreadable' || r.fieldMatches.tax && r.fieldMatches.savings));
  persist();
  console.log(JSON.stringify({ calls: report.calls, input_tokens: report.input_tokens, output_tokens: report.output_tokens, estimated_cost: report.estimated_cost, accuracy: report.accuracy, release_gate_passed: report.passed }));
  process.exitCode = report.passed ? 0 : 1;
}
main().catch(() => { console.error('Evaluation failed; check credentials, fixture generation, and connectivity.'); process.exitCode = 1; });
