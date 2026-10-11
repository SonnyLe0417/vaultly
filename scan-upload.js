const Busboy = require('busboy');
const { ScanError, MAX_FILE_BYTES } = require('./scan-core');

function readReceipt(request) {
  return new Promise((resolve, reject) => {
    let parser;
    try { parser = Busboy({ headers: request.headers, limits: { files: 1, fields: 0, parts: 2, fileSize: MAX_FILE_BYTES, headerPairs: 30 } }); }
    catch { request.resume(); reject(new ScanError('invalid_file', 400, 'Send one receipt file using multipart form data.')); return; }
    let bytes = 0, file, settled = false;
    const timeout = setTimeout(() => fail(new ScanError('timeout', 408, 'Receipt upload timed out. Try again.')), 15000);
    const cleanup = () => { clearTimeout(timeout); request.off('data', onData); request.off('aborted', onAbort); };
    function fail(error) {
      if (settled) return;
      settled = true; cleanup(); request.unpipe(parser); request.resume(); parser.destroy(); reject(error);
    }
    const onData = chunk => { bytes += chunk.length; if (bytes > MAX_FILE_BYTES + 65536) fail(new ScanError('invalid_file', 413, 'Receipt upload is too large. Maximum file size is 10 MB.')); };
    const onAbort = () => fail(new ScanError('cancelled', 499, 'Upload cancelled.'));
    request.on('data', onData); request.once('aborted', onAbort);
    for (const event of ['filesLimit', 'fieldsLimit', 'partsLimit']) parser.on(event, () => fail(new ScanError('invalid_file', 400, 'Send exactly one receipt file and no extra fields.')));
    parser.on('error', () => fail(new ScanError('invalid_file', 400, 'The receipt upload is invalid.')));
    parser.on('file', (field, stream, info) => {
      const chunks = [];
      if (field !== 'file') { stream.resume(); fail(new ScanError('invalid_file', 400, 'The receipt file field must be named file.')); return; }
      stream.on('limit', () => fail(new ScanError('invalid_file', 413, 'Maximum receipt size is 10 MB.')));
      stream.on('error', () => fail(new ScanError('invalid_file', 400, 'The receipt upload is invalid.')));
      stream.on('data', chunk => { if (!settled) chunks.push(chunk); });
      stream.on('end', () => { if (!settled) file = { bytes: Buffer.concat(chunks), declaredMime: info.mimeType }; });
    });
    parser.on('close', () => {
      if (settled) return;
      if (!file) { fail(new ScanError('invalid_file', 400, 'Choose a receipt file.')); return; }
      settled = true; cleanup(); resolve(file);
    });
    request.pipe(parser);
  });
}
module.exports = { readReceipt };
