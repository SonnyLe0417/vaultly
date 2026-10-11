const { randomUUID } = require('crypto');
const OpenAI = require('openai');
const { createClient } = require('@supabase/supabase-js');
const { readReceipt } = require('./scan-upload');
const { ScanError, validateFile, responseRequest, draftFromResponse, costFromUsage } = require('./scan-core');

function productionDependencies(config) {
  const boundedFetch = (url, options = {}) => fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000) });
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: boundedFetch } };
  const auth = createClient(config.supabaseUrl, config.publishableKey, options);
  const quota = config.supabaseSecret ? createClient(config.supabaseUrl, config.supabaseSecret, options) : null;
  const openai = config.apiKey ? new OpenAI({ apiKey: config.apiKey, maxRetries: 0, timeout: 60000 }) : null;
  return {
    async verify(token) {
      const { data, error } = await auth.auth.getUser(token);
      if (error && (!error.status || error.status >= 500)) throw new ScanError('unavailable', 503, 'Login verification is unavailable. Try again or enter details manually.');
      if (error || !data.user || data.user.is_anonymous) throw new ScanError('authentication', 401, 'Log in again before scanning.');
      return data.user.id;
    },
    async reserve(userId, requestId) {
      const { data, error } = await quota.rpc('reserve_receipt_scan', { p_user_id: userId, p_request_id: requestId });
      if (error) throw new ScanError('unavailable', 503, 'Scanning limits are unavailable. Enter details manually for now.');
      if (!data?.allowed) throw new ScanError(data?.code === 'busy' ? 'busy' : 'limit', 429, data?.code === 'busy' ? 'Another scan is in progress. Try again shortly.' : 'The daily scanning allowance has been reached. You can still enter details manually.', { reset_at: data?.reset_at, remaining: data?.remaining ?? 0 });
      return data;
    },
    async finish(requestId, outcome) {
      const { error } = await quota.rpc('finish_receipt_scan', {
        p_request_id: requestId, p_status: outcome.status, p_submitted: outcome.submitted,
        p_duration_ms: outcome.duration_ms, p_input_tokens: outcome.input_tokens,
        p_output_tokens: outcome.output_tokens, p_cost: outcome.estimated_cost
      });
      if (error) throw new Error('quota finalization');
    },
    extract: (file, signal) => openai.responses.create(responseRequest(file), { signal }),
    log: record => console.log(JSON.stringify(record))
  };
}
function createScanHandler(config, dependencies) {
  const deps = dependencies || productionDependencies(config);
  // Bound memory consumed by authentication, multipart buffering, and image decoding.
  let activeRequests = 0;
  return async (request, response) => {
    const requestId = randomUUID(), started = Date.now();
    let reserved = false, submitted = false, usage, result, status = 'cancelled';
    const controller = new AbortController();
    const cancel = () => { if (!response.writableEnded) controller.abort(); };
    response.on('close', cancel);
    const reply = (httpStatus, body) => {
      if (response.destroyed || response.writableEnded) return;
      const retrySeconds = Math.max(1, Math.ceil((Date.parse(body.error?.reset_at) - Date.now()) / 1000) || 60);
      response.writeHead(httpStatus, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(httpStatus === 429 ? { 'Retry-After': body.error?.code === 'busy' ? '90' : String(retrySeconds) } : {}) });
      response.end(JSON.stringify({ ...body, request_id: requestId }));
    };
    let entered = false;
    try {
      if (activeRequests >= 3) throw new ScanError('busy', 429, 'Scanning is busy. Try again shortly.');
      activeRequests++; entered = true;
      const token = request.headers.authorization?.match(/^Bearer ([^\s]+)$/)?.[1];
      if (!token) throw new ScanError('authentication', 401, 'Log in before scanning.');
      const owner = await deps.verify(token);
      if (!config.betaUsers.includes(owner)) throw new ScanError('beta_access', 403, 'Scanning is available to invited beta accounts. You can enter details manually.');
      if (!config.scanEnabled || !config.apiKey || !config.supabaseSecret || config.model !== 'gpt-6-luna') throw new ScanError('unavailable', 503, 'Scanning is unavailable. Enter details manually for now.');
      const upload = await readReceipt(request);
      const file = await validateFile(upload.bytes, upload.declaredMime);
      if (controller.signal.aborted) throw new ScanError('cancelled', 499, 'Scan cancelled.');
      const allowance = await deps.reserve(owner, requestId); reserved = true;
      if (controller.signal.aborted) throw new ScanError('cancelled', 499, 'Scan cancelled.');
      submitted = true;
      const extraction = await deps.extract(file, controller.signal);
      usage = extraction.usage;
      const draft = draftFromResponse(extraction); status = 'success';
      result = { draft, remaining: allowance.remaining, reset_at: allowance.reset_at };
    } catch (error) {
      if (error instanceof ScanError) {
        status = error.code === 'cancelled' ? 'cancelled' : 'error';
        reply(error.status, { error: { code: error.code, message: error.message, ...error.extra } });
      } else {
        status = controller.signal.aborted ? 'cancelled' : 'error';
        const timeout = error.name === 'APIConnectionTimeoutError' || error.name === 'TimeoutError';
        reply(timeout ? 504 : 502, { error: { code: timeout ? 'timeout' : 'provider_failure', message: timeout ? 'The scan timed out. Retry or enter details manually.' : 'Scanning failed. Retry or enter details manually.' } });
      }
    } finally {
      const outcome = { status, submitted, duration_ms: Date.now() - started, input_tokens: usage?.input_tokens ?? null, output_tokens: usage?.output_tokens ?? null, estimated_cost: usage ? costFromUsage(usage) : null };
      if (reserved) {
        try { await deps.finish(requestId, outcome); }
        catch { deps.log({ request_id: requestId, status: 'quota_finalize_failed' }); }
      }
      if (submitted) deps.log({ request_id: requestId, ...outcome });
      if (result) reply(200, result);
      response.off('close', cancel);
      if (entered) activeRequests--;
      if (!request.complete) request.resume();
    }
  };
}
module.exports = { createScanHandler, productionDependencies };
