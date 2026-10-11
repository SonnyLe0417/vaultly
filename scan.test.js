const { test } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');
const { createServer } = require('./server');
const { validateFile, validateDraft, responseRequest, draftFromResponse } = require('./scan-core');
const owner = '00000000-0000-4000-8000-000000000001';
const config = { apiKey: 'fake-key', supabaseSecret: 'fake-secret', scanEnabled: true, model: 'gpt-6-luna' };
const draft = { merchant: 'Test Store', item: 'Headphones', total: '12.50', tax: '0.50', savings: '2.00', purchased_on: '2026-10-10', currency: 'USD', warnings: [],category:'Electronics',line_items:[{name:'Headphones',quantity:'2',unit_price:'6.00',line_total:'12.00'}] };
async function png() { return sharp({ create: { width: 100, height: 100, channels: 3, background: 'white' } }).png().toBuffer(); }
const completed = value => ({ status: 'completed', output_text: JSON.stringify(value), usage: { input_tokens: 100, output_tokens: 40 } });

test('validates image content, MIME, corruption, dimensions, PDF corruption and page count', async () => {
  const image = await png();
  assert.equal((await validateFile(image, 'image/png')).mime, 'image/png');
  for (const [format,mime] of [['jpeg','image/jpeg'],['webp','image/webp']]) {
    assert.equal((await validateFile(await sharp(image).toFormat(format).toBuffer(),mime)).mime,mime);
  }
  await assert.rejects(validateFile(image, 'image/jpeg'));
  await assert.rejects(validateFile(Buffer.from('pretend image'), 'image/png'));
  await assert.rejects(validateFile(image.subarray(0, 35), 'image/png'));
  await assert.rejects(validateFile(Buffer.alloc(10485761), 'image/png'));
  await assert.rejects(validateFile(Buffer.alloc(0), 'image/png'));
  const huge = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: 'white' } }).png().toBuffer();
  await assert.rejects(validateFile(huge, 'image/png'));
  const pdf = await PDFDocument.create(); pdf.addPage();
  assert.equal((await validateFile(Buffer.from(await pdf.save()), 'application/pdf')).mime, 'application/pdf');
  const encryptionMarkedPdf = Buffer.from(Buffer.from(await pdf.save({useObjectStreams:false})).toString('latin1').replace('/Root ', '/Encrypt 1 0 R\n/Root '),'latin1');
  await assert.rejects(validateFile(encryptionMarkedPdf,'application/pdf'));
  pdf.addPage(); pdf.addPage(); pdf.addPage();
  await assert.rejects(validateFile(Buffer.from(await pdf.save()), 'application/pdf'));
  await assert.rejects(validateFile(Buffer.from('%PDF-1.7 corrupt'), 'application/pdf'));
});

test('structured draft validation does not invent dates, totals, currencies, or warranties', () => {
  assert.deepEqual(validateDraft(draft), draft);
  assert.equal(validateDraft({ ...draft, purchased_on: '2026-02-30' }).purchased_on, null);
  assert.equal(validateDraft({ ...draft, warnings: ['ambiguous_date'] }).purchased_on, null);
  assert.equal(validateDraft({ ...draft, total: '10000000000.00' }).total, null);
  assert.equal(validateDraft({ ...draft, currency: 'CAD' }).total, null);
  assert.equal(validateDraft({ ...draft, currency: null }).total, null);
  assert.equal(validateDraft({ ...draft, tax: '12.51' }).tax, null);
  assert.equal(validateDraft({ ...draft, tax: '-1.00' }).tax, null);
  assert.equal(validateDraft({ ...draft, savings: '2.123' }).savings, null);
  assert.equal(validateDraft({ ...draft, currency: 'CAD' }).tax, null);
  assert.equal(validateDraft({ ...draft, currency: 'CAD' }).savings, null);
  assert.equal(validateDraft({ ...draft, currency: 'CAD' }).line_items[0].unit_price,null);
  assert.equal(validateDraft({...draft,line_items:[{name:'Item',quantity:'0',unit_price:'-1.00',line_total:null}]}).line_items[0].quantity,null);
  assert.throws(()=>validateDraft({...draft,category:'Made up'}));
  assert.throws(()=>validateDraft({...draft,line_items:[{name:'Item',quantity:null,unit_price:null,line_total:null,extra:true}]}));
  assert.equal(validateDraft({ ...draft, warnings: ['missing_tax'] }).tax, null);
  assert.equal(validateDraft({ ...draft, tax: '0.00', savings: '0.00' }).tax, '0.00');
  assert.ok(validateDraft({ ...draft, tax: null }).warnings.includes('missing_tax'));
  assert.throws(() => validateDraft({ ...draft, warranty_ends: '2027-10-10' }));
  assert.throws(() => draftFromResponse({ status: 'incomplete', output_text: '{}' }));
  assert.throws(() => draftFromResponse({ status: 'completed', output: [{ content: [{ type: 'refusal' }] }] }));
  const request = responseRequest({ bytes: Buffer.from('image'), mime: 'image/png' });
  assert.equal(request.model, 'gpt-6-luna'); assert.equal(request.store, false);
  assert.equal(request.reasoning.effort, 'low'); assert.equal(request.max_output_tokens, 2000);
  assert.equal(request.input[0].content[1].detail, 'high');
});

test('scan endpoint verifies identity before reading or reserving, and never accepts supplied user IDs', async () => {
  let calls = 0, reservations = 0;
  const outcomes = [];
  const deps = {
    verify: async token => { if (token === 'expired' || token === 'forged') throw Object.assign(new (require('./scan-core').ScanError)('authentication', 401, 'Log in again.')); return token === 'other' ? 'other-user' : owner; },
    reserve: async id => { assert.ok([owner, 'other-user'].includes(id)); reservations++; return { remaining: 9 }; },
    finish: async (_, outcome) => outcomes.push(outcome),
    extract: async () => { calls++; return completed(draft); }, log: () => {}
  };
  const server = createServer({ config, scanDependencies: deps });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/receipts/scan`;
  const send = async (token, bytes, extra = false) => {
    const body = new FormData(); body.append('file', new Blob([bytes], { type: 'image/png' }), 'test.png');
    if (extra) body.append('user_id', 'spoofed-user');
    return fetch(url, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body });
  };
  try {
    const image = await png();
    for (const token of ['', 'expired', 'forged']) assert.equal((await send(token, image)).status, 401);
    const otherResponse = await send('other', image);
    assert.equal(otherResponse.status, 200);
    assert.equal(reservations, 1);
    assert.equal((await send('valid', Buffer.from('broken'))).status, 422);
    assert.equal((await send('valid', image, true)).status, 400);
    assert.equal((await send('valid', Buffer.alloc(10485761))).status, 413);
    assert.equal(calls, 1);
    const response = await send('valid', image);
    assert.equal(response.status, 200); assert.deepEqual((await response.json()).draft, draft);
    assert.equal(calls, 2); assert.equal(reservations, 2); assert.equal(outcomes[0].submitted, true);
    deps.extract = async () => { throw Object.assign(new Error('SECRET provider message'), { name: 'APIConnectionTimeoutError' }); };
    const timeout = await send('valid', image); assert.equal(timeout.status, 504);
    assert.equal((await timeout.text()).includes('SECRET'), false);
    deps.extract = async () => { throw new Error('SECRET'); };
    assert.equal((await send('valid', image)).status, 502);
    deps.reserve = async () => { throw new (require('./scan-core').ScanError)('unavailable', 503, 'Limits unavailable.'); };
    assert.equal((await send('valid', image)).status, 503);
    deps.reserve = async () => { throw new (require('./scan-core').ScanError)('limit',429,'Limit reached.',{reset_at:new Date(Date.now()+60000).toISOString()}); };
    const limited=await send('valid',image);assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);
    config.scanEnabled=false;
    assert.equal((await send('valid',image)).status,503);
    config.scanEnabled=true;
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('client cancellation aborts submitted extraction and finalizes its quota', async()=>{
  let active=false, finalized;
  const deps={verify:async()=>owner,reserve:async()=>({remaining:9}),finish:async(_,outcome)=>{finalized=outcome},log:()=>{},
    extract:async(_,signal)=>new Promise((resolve,reject)=>{active=true;signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true})})};
  const server=createServer({config,scanDependencies:deps});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const body=new FormData();body.append('file',new Blob([await png()],{type:'image/png'}),'test.png');
    const controller=new AbortController();
    const pending=fetch(`http://127.0.0.1:${server.address().port}/api/receipts/scan`,{method:'POST',headers:{Authorization:'Bearer valid'},body,signal:controller.signal}).catch(error=>error);
    for(let i=0;!active&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(active,true);controller.abort();await pending;
    for(let i=0;!finalized&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(finalized.status,'cancelled');assert.equal(finalized.submitted,true);
  } finally {await new Promise(resolve=>server.close(resolve));}
});
