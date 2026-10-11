const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createServer } = require('../server');
const mockSdk = `
const state = window.__test;
const builtins=['Groceries','Electronics','Clothing','Dining','Home','Health','Transport','Entertainment','Other'];
function ensurePersonal(owner){
 state.preferences ||= {};state.categories ||= {};
 state.preferences[owner] ||= {user_id:owner,vault_name:'My personal vault',initials:'TE',avatar_kind:'initials',avatar_icon:'spark',avatar_path:null,accent:'violet',theme_mode:'system',return_days:30,warranty_days:30,revision:0};
 state.categories[owner] ||= builtins.map((name,i)=>({id:'cat-'+owner+'-'+i,user_id:owner,name,builtin_key:name,color:'violet',icon:'spark',archived:false}));
}
function personalQuery(table,token){
 let operation='select',changes,filters={};
 const query={select(){return query},eq(key,value){filters[key]=value;return query},order(){return query},update(values){operation='update';changes=values;return query},insert(values){operation='insert';changes=values;return query},async maybeSingle(){const result=await run();return {data:result.data?.[0],error:result.error}},then(resolve,reject){return run().then(resolve,reject)}};
 async function run(){
  const owner=filters.user_id||changes?.user_id||state.owner;ensurePersonal(owner);
  if(state.failSettings)return {error:{code:'unavailable'}};
  const rows=table==='vault_preferences'?[state.preferences[owner]]:state.categories[owner];
  if(operation==='update'){
   const matches=rows.filter(row=>Object.entries(filters).every(([key,value])=>row[key]===value));
   if(token!==owner)return {data:[]};
   matches.forEach(row=>{Object.assign(row,changes);if(table==='vault_preferences')row.revision++;});return {data:structuredClone(matches)};
  }
  if(operation==='insert'){if(token!==owner)return {error:{code:'forbidden'}};const row={...changes,id:'new-cat-'+state.categories[owner].length,archived:false};rows.push(row);return {data:[structuredClone(row)]};}
  return {data:structuredClone(rows)};
 }
 return query;
}
const session = () => state.owner ? {user:{id:state.owner,email:'tester@example.com'},access_token:state.owner} : null;
export function createClient(url,key,options={}) {
 const token=options.global?.headers?.Authorization?.slice(7);
 return {rpc:async()=>({}),auth:{
   onAuthStateChange(fn){ if(!token){window.__emit=(event,owner=state.owner)=>{state.owner=owner;fn(event,session())}; queueMicrotask(()=>fn('INITIAL_SESSION',session()));} },
   async getSession(){return {data:{session:session()}}},
   async signOut(){window.__emit('SIGNED_OUT',null);return {}},
   async signInWithPassword(){window.__emit('SIGNED_IN','owner-a');return {data:{session:session()}}},
   async signUp(){return {data:{session:session()}}}
 },storage:{from(table){if(table==='vault_preferences'||table==='user_categories')return personalQuery(table,token);return {
   async upload(filePath,blob){if(state.uploadDelay)await new Promise(r=>setTimeout(r,state.uploadDelay));if(state.failUpload)return {error:{code:'upload_failed'}};state.uploads.push(filePath);if(table==='avatars'){state.avatarMeta||=[];const bitmap=await createImageBitmap(blob);state.avatarMeta.push({width:bitmap.width,height:bitmap.height,size:blob.size,type:blob.type});bitmap.close();}return {}},
   async remove(paths){if(state.failCleanup)return {error:{code:'cleanup_failed'}};state.removals.push(...paths);return {}},
   async createSignedUrl(){return {data:{signedUrl:table==='avatars'?'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="%235948a6"/></svg>':'about:blank'}}}
 }}},from(table){if(table==='vault_preferences'||table==='user_categories')return personalQuery(table,token);return {
   select(){return {eq(field,owner){const query={order(){return query},async range(from,to){return {data:state.records.filter(r=>r.user_id===owner).slice(from,to+1)}}};return query}}},
   async insert(row){if(state.failInsert)return {error:new Error('save failed')}; state.records.push({...row,id:'receipt-'+state.records.length});return {}},
   update(changes){const filters={};const query={eq(key,value){filters[key]=value;return query},async select(){if(state.failInsert)return {error:new Error('update failed')};const rows=state.records.filter(row=>row.id===filters.id&&row.user_id===filters.user_id&&row.user_id===token);rows.forEach(row=>Object.assign(row,changes));return {data:rows.map(row=>({id:row.id}))}}};return query}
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
    const draft = {merchant:'Synthetic Store 1',item:'Headphones\nUSB Cable',total:'24.50',tax:'1.50',savings:'2.00',purchased_on:'2026-09-01',currency:'USD',warnings:[],category:'Electronics',line_items:[{name:'Headphones',quantity:'2',unit_price:'10.00',line_total:'20.00'},{name:'USB Cable',quantity:null,unit_price:null,line_total:null}]};
    if (scenario==='currency') {draft.total=draft.tax=draft.savings=null;draft.line_items.forEach(item=>{item.unit_price=null;item.line_total=null});draft.currency='CAD';draft.warnings=['non_usd'];}
    try { await route.fulfill({status:scenario==='error'?504:200,json:scenario==='error'?{error:{code:'timeout',message:'The scan timed out. Retry or enter details manually.'}}:{draft,remaining:9}}); }
    catch { /* canceled browser requests intentionally discard their result */ }
  });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.locator('#add').waitFor();
    await page.locator('[data-view=receipts]').click();
    assert.equal(await page.locator('[data-view=receipts]').getAttribute('aria-current'),'page');
    assert.equal(await page.locator('.collection').evaluate(el=>getComputedStyle(el).animationName),'tab-arrive');
    assert.equal(await page.locator('[data-view=receipts]').evaluate(el=>el===document.activeElement),true);
    await page.locator('[data-view=warranties]').click();await page.locator('[data-view=dashboard]').click();
    assert.equal(await page.locator('[data-view=dashboard]').getAttribute('aria-current'),'page');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('[data-view=receipts]').click();
    assert.equal(await page.locator('.collection').evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.locator('[data-view=dashboard]').click();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#add').click();
    fs.mkdirSync(path.join(__dirname,'..','output'),{recursive:true});
    await page.locator('.receipt-picker input').focus();
    assert.equal(await page.locator('.receipt-picker').evaluate(el=>el.matches(':focus-within')),true);
    await page.locator('.upload-panel').screenshot({path:path.join(__dirname,'..','output','premium-upload.png')});
    const image=path.join(__dirname,'..','fixtures','receipt-01.png');
    await page.locator('[name=file]').setInputFiles(image);
    assert.equal(await page.locator('#receiptFileName').textContent(),'receipt-01.png');
    await page.locator('[name=warranty_ends]').fill('2027-09-01');
    await page.locator('#scanReceipt').click();
    await page.waitForFunction(()=>document.querySelector('[name=merchant]').value==='Synthetic Store 1');
    assert.equal(await page.locator('[name=amount]').inputValue(),'24.50');
    assert.equal(await page.locator('[name=tax_amount]').inputValue(),'1.50');
    assert.equal(await page.locator('[name=savings_amount]').inputValue(),'2.00');
    assert.equal(await page.locator('[name=category]').inputValue(),'cat-owner-a-1');
    assert.equal(await page.locator('[data-item-price]').first().inputValue(),'10.00');
    await page.locator('[name=return_by]').fill('2026-10-15');
    await page.locator('[name=tax_amount]').fill('30.00');
    assert.equal(await page.locator('[name=tax_amount]').evaluate(el=>el.checkValidity()),false);
    await page.locator('[name=tax_amount]').fill('1.25');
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
    assert.equal(await page.evaluate(()=>window.__test.records[0].tax_amount),'1.25');
    assert.equal(await page.evaluate(()=>window.__test.records[0].savings_amount),'2.00');
    assert.ok((await page.locator('.money-stats').innerText()).includes('$1.25'));
    assert.ok((await page.locator('.money-table').innerText()).includes('September 2026'));
    await page.screenshot({path:path.join(__dirname,'..','output','premium-dashboard.png'),fullPage:true});
    const card=page.locator('details.receipt-card').first();
    assert.equal(await card.evaluate(el=>el.open),false);
    assert.equal(await card.locator('h3').textContent(),'Corrected Store');
    assert.equal(await card.locator('.receipt-total').textContent(),'$24.50');
    await card.locator('summary').click();
    assert.equal(await card.evaluate(el=>el.open),true);
    assert.deepEqual(await card.locator('li>span').allTextContents(),['Headphones','USB Cable']);
    assert.ok((await card.locator('li').first().textContent()).includes('$20.00 item total'));
    assert.equal(await card.getByRole('button',{name:'View receipt'}).isVisible(),true);
    fs.mkdirSync(path.join(__dirname,'..','output'),{recursive:true});
    await page.locator('.collection').screenshot({path:path.join(__dirname,'..','output','receipt-expanded.png')});
    await card.locator('summary').focus();await page.keyboard.press('Enter');
    assert.equal(await card.evaluate(el=>el.open),false);
    await page.locator('#search').fill('USB');assert.equal(await page.locator('.receipt-card').count(),1);
    await page.locator('#search').fill('missing product');assert.equal(await page.locator('.receipt-card').count(),0);
    await page.locator('#search').fill('');
    await page.locator('.receipt-summary').click();
    const uploadsBefore=await page.evaluate(()=>window.__test.uploads.length);
    await page.getByRole('button',{name:'Edit details',exact:true}).click();
    assert.equal(await page.locator('[name=merchant]').inputValue(),'Corrected Store');
    assert.equal(await page.locator('[name=return_by]').inputValue(),'2026-10-15');
    await page.locator('[name=merchant]').fill('Edited Store');
    await page.locator('[name=category]').selectOption('cat-owner-a-4');
    await page.locator('[name=item]').fill('');
    await page.locator('[data-item-quantity]').first().fill('3');
    await page.evaluate(()=>window.__emit('TOKEN_REFRESHED'));
    assert.equal(await page.locator('[data-item-quantity]').first().inputValue(),'3');
    await page.evaluate(()=>window.__test.failInsert=true);
    await page.locator('#saveReceipt').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('could not be saved'));
    assert.equal(await page.locator('[name=merchant]').inputValue(),'Edited Store');
    await page.evaluate(()=>window.__test.failInsert=false);
    await page.locator('#saveReceipt').click();await page.waitForFunction(()=>!document.querySelector('#save'));
    assert.equal(await page.evaluate(()=>window.__test.records.length),1);
    assert.equal(await page.evaluate(()=>window.__test.uploads.length),uploadsBefore);
    assert.equal(await page.evaluate(()=>window.__test.records[0].category),'Home');
    assert.equal(await page.evaluate(()=>window.__test.records[0].item),'Headphones\nUSB Cable');
    assert.equal(await page.evaluate(()=>window.__test.records[0].line_items[0].quantity),'3');
    await page.locator('.receipt-summary').click();
    await page.locator('.collection').screenshot({path:path.join(__dirname,'..','output','receipt-features.png')});
    await page.locator('#add').click();
    await page.locator('[name=file]').setInputFiles(path.join(__dirname,'..','fixtures','receipt-04.pdf'));
    assert.equal(await page.locator('#receiptPreview a').count(),1);
    scenario='currency';await page.locator('#scanReceipt').click();
    await page.locator('#usdConfirmation:not(.hidden)').waitFor();
    assert.equal(await page.locator('[name=amount]').inputValue(),'');
    assert.equal(await page.locator('[name=tax_amount]').inputValue(),'');
    assert.equal(await page.locator('[name=savings_amount]').inputValue(),'');
    assert.equal(await page.locator('[data-item-total]').first().inputValue(),'');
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
    await page.evaluate(()=>{
      window.__test.records.push(...Array.from({length:501},(_,i)=>({id:'batch-'+i,user_id:'owner-b',merchant:'Bulk Store',item:'Item',amount:'1.00',tax_amount:null,savings_amount:'0.00',purchased_on:'2026-10-01'})));
      window.__emit('SIGNED_IN','owner-a');
    });
    await page.waitForFunction(()=>document.querySelector('.account').textContent.includes('tester@example.com'));
    await page.evaluate(()=>window.__emit('SIGNED_IN','owner-b'));
    await page.waitForFunction(()=>document.querySelectorAll('.receipt-card').length===501);
    assert.equal(await page.locator('.stat-card').filter({hasText:'TOTAL SPENT'}).locator('strong').textContent(),'$501.00');
    assert.ok((await page.locator('.money-stats').innerText()).includes('0 of 501 receipts recorded · incomplete'));
    await page.evaluate(()=>{window.__test.records=window.__test.records.filter(r=>r.user_id!=='owner-b');window.__emit('SIGNED_IN','owner-a')});
    await page.waitForFunction(()=>document.querySelectorAll('.receipt-card').length===1);
    await page.evaluate(()=>window.__emit('SIGNED_IN','owner-b'));
    await page.waitForFunction(()=>document.querySelectorAll('.receipt-card').length===0);
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>window.__emit('SIGNED_IN','owner-a'));
    await page.waitForFunction(()=>document.querySelectorAll('.receipt-card').length===1);
    await page.locator('.receipt-summary').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await page.locator('.collection').screenshot({path:path.join(__dirname,'..','output','receipt-mobile.png')});
    await page.locator('#add').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await page.locator('.upload-panel').screenshot({path:path.join(__dirname,'..','output','premium-upload-mobile.png')});
    await page.locator('[name=file]').setInputFiles(image);
    await page.locator('#addItem').click();
    await page.locator('[data-item-name]').fill('Mobile test item');
    await page.locator('[data-item-quantity]').fill('2');
    await page.locator('[data-item-price]').fill('3.50');
    await page.locator('[data-item-total]').fill('7.00');
    await page.locator('.item-editor').screenshot({path:path.join(__dirname,'..','output','mobile-item-editor.png')});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    fs.mkdirSync(path.join(__dirname,'..','output'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'..','output','mobile-review.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed: editable tax/savings, complete spending pagination, unknown-value coverage, review, unchanged warranty, token refresh, save cleanup/retry, PDF preview, currency confirmation, timeout/manual entry, cancellation, file/account changes, and mobile layout.');
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
}
module.exports={mockSdk};
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1});
