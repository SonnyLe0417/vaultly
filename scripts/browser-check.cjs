const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createServer } = require('../server');
const mockSdk = `
const state = window.__test;
const session = () => state.owner ? {user:{id:state.owner,email:'tester@example.com'},access_token:state.owner} : null;
export function createClient(url,key,options={}) {
 const token=options.global?.headers?.Authorization?.slice(7);
 return {auth:{
   onAuthStateChange(fn){ if(!token){window.__emit=(event,owner=state.owner)=>{state.owner=owner;fn(event,session())}; queueMicrotask(()=>fn('INITIAL_SESSION',session()));} },
   async getSession(){return {data:{session:session()}}},
   async signOut(){window.__emit('SIGNED_OUT',null);return {}},
   async signInWithPassword(){window.__emit('SIGNED_IN','owner-a');return {data:{session:session()}}},
   async signUp(){return {data:{session:session()}}}
 },storage:{from(){return {
   async upload(filePath){state.uploads.push(filePath);return {}},
   async remove(paths){state.removals.push(...paths);return {}},
   async createSignedUrl(){return {data:{signedUrl:'about:blank'}}}
 }}},from(){return {
   select(){return {eq(field,owner){return {async order(){return {data:state.records.filter(r=>r.user_id===owner)}}}}}},
   async insert(row){if(state.failInsert)return {error:new Error('save failed')}; state.records.push({...row,id:'receipt-'+state.records.length});return {}}
 }}};
}`;
async function main() {
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.__test = {owner:'owner-a',records:[],uploads:[],removals:[],failInsert:false}; });
  await page.route('https://esm.sh/**', route => route.fulfill({ contentType:'text/javascript', body:mockSdk }));
  let scenario = 'success', delay = 0;
  await page.route('**/api/receipts/scan', async route => {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const draft = {merchant:'Synthetic Store 1',item:'Headphones and USB Cable',total:'24.50',purchased_on:'2026-09-01',currency:'USD',warnings:[]};
    if (scenario==='currency') {draft.total=null;draft.currency='CAD';draft.warnings=['non_usd'];}
    try { await route.fulfill({status:scenario==='error'?504:200,json:scenario==='error'?{error:{code:'timeout',message:'The scan timed out. Retry or enter details manually.'}}:{draft,remaining:9}}); }
    catch { /* canceled browser requests intentionally discard their result */ }
  });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#add').waitFor(); await page.locator('#add').click();
    const image=path.join(__dirname,'..','fixtures','receipt-01.png');
    await page.locator('[name=file]').setInputFiles(image);
    await page.locator('[name=warranty_ends]').fill('2027-09-01');
    await page.locator('#scanReceipt').click();
    await page.waitForFunction(()=>document.querySelector('[name=merchant]').value==='Synthetic Store 1');
    assert.equal(await page.locator('[name=amount]').inputValue(),'24.50');
    assert.equal(await page.locator('[name=warranty_ends]').inputValue(),'2027-09-01');
    await page.locator('[name=merchant]').fill('Corrected Store');
    await page.evaluate(()=>window.__emit('TOKEN_REFRESHED'));
    await page.waitForTimeout(50);
    assert.equal(await page.locator('[name=merchant]').inputValue(),'Corrected Store');
    await page.evaluate(()=>window.__test.failInsert=true);
    await page.locator('#saveReceipt').click();
    await page.waitForFunction(()=>window.__test.removals.length===1);
    assert.equal(await page.locator('[name=merchant]').inputValue(),'Corrected Store');
    await page.evaluate(()=>window.__test.failInsert=false);
    await page.locator('#saveReceipt').click(); await page.locator('#save').waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>window.__test.records.length),1);
    await page.locator('#add').click();
    await page.locator('[name=file]').setInputFiles(path.join(__dirname,'..','fixtures','receipt-04.pdf'));
    assert.equal(await page.locator('#receiptPreview a').count(),1);
    scenario='currency';await page.locator('#scanReceipt').click();
    await page.locator('#usdConfirmation:not(.hidden)').waitFor();
    assert.equal(await page.locator('[name=amount]').inputValue(),'');
    await page.locator('[name=amount]').fill('17.00');
    assert.equal(await page.locator('[name=usd_confirmed]').evaluate(el=>el.required),true);
    scenario='error';await page.locator('#scanReceipt').click();
    await page.waitForFunction(()=>document.querySelector('#scanStatus').textContent.includes('timed out'));
    await page.locator('#manualReceipt').click();
    assert.equal(await page.locator('[name=amount]').inputValue(),'17.00');
    scenario='success'; delay=500;
    await page.locator('#scanReceipt').click(); await page.locator('#stopScan').click();
    await page.waitForTimeout(600);assert.equal(await page.locator('[name=amount]').inputValue(),'17.00');
    await page.locator('#scanReceipt').click();
    await page.locator('[name=file]').setInputFiles(image);
    await page.waitForTimeout(600);assert.equal(await page.locator('[name=merchant]').inputValue(),'');
    await page.locator('#scanReceipt').click();
    await page.evaluate(()=>window.__emit('SIGNED_IN','owner-b'));
    await page.waitForTimeout(600);assert.equal(await page.locator('#save').count(),0);
    assert.equal(await page.locator('.receipt-card').count(),0);
    await page.setViewportSize({width:390,height:844});
    await page.locator('#add').click();await page.locator('[name=file]').setInputFiles(image);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    fs.mkdirSync(path.join(__dirname,'..','output'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'..','output','mobile-review.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed: editable review, unchanged warranty, token refresh, save cleanup/retry, PDF preview, currency confirmation, timeout/manual entry, cancellation, file/account changes, and mobile layout.');
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
