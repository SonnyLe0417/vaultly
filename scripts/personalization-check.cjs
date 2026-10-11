const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {createServer}=require('../server');
const {mockSdk}=require('./browser-check.cjs');
async function main(){
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.__test={owner:'owner-a',records:[{id:'r1',user_id:'owner-a',merchant:'Premium Store',item:'Headphones',amount:'24.50',tax_amount:'1.50',savings_amount:'2.00',purchased_on:'2026-09-01',category:'Electronics',return_by:'2026-10-15',warranty_ends:'2026-10-24'}],uploads:[],removals:[],failInsert:false};});
 await page.route('https://esm.sh/**',r=>r.fulfill({contentType:'text/javascript',body:mockSdk}));
 await page.route('**/api/receipts/scan',r=>r.fulfill({json:{draft:{merchant:'AI store',item:'Headphones',total:'20.00',tax:null,savings:null,purchased_on:'2026-09-01',currency:'USD',warnings:[],category:'Electronics',line_items:[]},remaining:9}}));
 const open=async()=>{await page.locator('#personalize').click();await page.locator('.settings-drawer[open]').waitFor();};
 const save=async()=>{await page.locator('#saveSettings').click();await page.waitForFunction(()=>!document.querySelector('.settings-drawer'));};
 try{
  await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.__test.categories?.['owner-a']);
  await page.locator('#add').click();await page.locator('[name=file]').setInputFiles(path.join(__dirname,'..','fixtures','receipt-01.png'));
  await page.locator('[name=merchant]').fill('Unsaved receipt');
  await page.evaluate(()=>window.__formBefore=document.querySelector('#save'));
  await open();
  for(const accent of ['violet','forest','navy','neutral'])for(const mode of ['light','dark']){
   await page.locator('[name=accent]').selectOption(accent);await page.locator('[name=theme_mode]').selectOption(mode);
   assert.deepEqual(await page.evaluate(()=>[document.documentElement.dataset.accent,document.documentElement.dataset.mode]),[accent,mode]);
   const contrast=await page.evaluate(()=>{
    const l=color=>{const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
    return ['#saveSettings','.settings-drawer label'].map(sel=>{const style=getComputedStyle(document.querySelector(sel)),bg=sel==='#saveSettings'?style.backgroundColor:getComputedStyle(document.querySelector('.settings-drawer')).backgroundColor;const a=l(style.color),b=l(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});
   });assert.ok(contrast.every(r=>r>=4.5),`${accent}/${mode} contrast ${contrast}`);
  }
  await page.locator('#cancelSettings').click();assert.equal(await page.locator('html').getAttribute('data-accent'),'violet');
  assert.equal(await page.locator('[name=merchant]').inputValue(),'Unsaved receipt');assert.equal(await page.evaluate(()=>document.querySelector('#save')===window.__formBefore),true);
  await open();await page.locator('[name=vault_name]').fill('Sonny’s Vault');await page.locator('[name=initials]').fill('SL');
  await page.locator('[name=accent]').selectOption('forest');await page.locator('[name=theme_mode]').selectOption('dark');
  await page.locator('[data-visible=tax]').uncheck();await page.locator('[data-move=spent][data-direction="-1"]').click();
  await page.locator('[name=return_days]').selectOption('3');await page.locator('[name=warranty_days]').selectOption('14');await save();
  assert.equal(await page.locator('.account b').textContent(),'Sonny’s Vault');assert.equal(await page.locator('[data-dashboard-block]').first().getAttribute('data-dashboard-block'),'spent');assert.equal(await page.locator('[data-dashboard-block=tax]').count(),0);
  assert.equal(await page.locator('[name=merchant]').inputValue(),'Unsaved receipt');
  await page.evaluate(()=>window.__emit('TOKEN_REFRESHED'));assert.equal(await page.locator('[name=merchant]').inputValue(),'Unsaved receipt');
  await open();const electronics=page.locator('[data-category="cat-owner-a-1"]');await electronics.locator('[data-cat-name]').fill('Tech purchases');await electronics.locator('[data-cat-color]').selectOption('navy');await electronics.locator('[data-cat-save]').click();await page.waitForFunction(()=>document.querySelector('#settingsStatus').textContent==='Category saved.');
  await page.locator('#newCategory [data-cat-name]').fill('Pets');await page.locator('#createCategory').click();await page.waitForFunction(()=>window.__test.categories['owner-a'].length===10);
  await page.locator('#cancelSettings').click();assert.equal(await page.locator('[name=category] option').filter({hasText:'Pets'}).count(),1);
  await page.locator('#scanReceipt').click();await page.waitForFunction(()=>document.querySelector('[name=merchant]').value==='AI store');assert.equal(await page.locator('[name=category]').inputValue(),'cat-owner-a-1');
  assert.equal(await page.locator('[name=category] option:checked').textContent(),'Tech purchases');
  await open();await page.locator('[data-category="cat-owner-a-1"] [data-cat-archive]').click();await page.waitForFunction(()=>window.__test.categories['owner-a'][1]?.archived||window.__test.categories['owner-a'].find(c=>c.builtin_key==='Electronics').archived);
  await page.locator('#cancelSettings').click();await page.locator('#scanReceipt').click();await page.waitForFunction(()=>document.querySelector('#scanStatus').textContent.includes('archived'));assert.equal(await page.locator('[name=category]').inputValue(),'');
  await open();await page.locator('[data-category="cat-owner-a-1"] [data-cat-archive]').click();await page.waitForFunction(()=>!window.__test.categories['owner-a'].find(c=>c.builtin_key==='Electronics').archived);
  // A new photo is cleaned up when optimistic revision checking detects a device conflict.
  await page.locator('#avatarFile').setInputFiles(path.join(__dirname,'..','fixtures','receipt-01.png'));await page.waitForFunction(()=>document.querySelector('#settingsStatus').textContent.includes('Photo prepared'));
  await page.evaluate(()=>window.__test.preferences['owner-a'].revision++);await page.locator('#saveSettings').click();await page.waitForFunction(()=>document.querySelector('#settingsStatus').textContent.includes('another device'));
  assert.ok((await page.evaluate(()=>window.__test.removals)).some(p=>p.endsWith('.webp')));await page.locator('#cancelSettings').click();
  await open();await page.locator('#avatarFile').setInputFiles(path.join(__dirname,'..','fixtures','receipt-01.png'));await page.waitForFunction(()=>document.querySelector('#settingsStatus').textContent.includes('Photo prepared'));
  await page.locator('#cropZoom').fill('2');await page.locator('#cropZoom').dispatchEvent('input');await page.waitForTimeout(100);await save();
  const meta=await page.evaluate(()=>window.__test.avatarMeta.at(-1));assert.equal(meta.width,512);assert.equal(meta.height,512);assert.equal(meta.type,'image/webp');assert.ok(meta.size<=524288);
  const oldPhoto=await page.evaluate(()=>window.__test.preferences['owner-a'].avatar_path);
  await open();await page.locator('#avatarFile').setInputFiles(path.join(__dirname,'..','fixtures','receipt-01.png'));await page.waitForFunction(()=>document.querySelector('#settingsStatus').textContent.includes('Photo prepared'));await save();assert.ok((await page.evaluate(()=>window.__test.removals)).includes(oldPhoto));
  await open();await page.locator('#removePhoto').click();await save();assert.equal(await page.evaluate(()=>window.__test.preferences['owner-a'].avatar_path),null);
  await open();await page.locator('[name=theme_mode]').selectOption('system');await page.emulateMedia({colorScheme:'light'});assert.equal(await page.locator('html').getAttribute('data-mode'),'light');await page.emulateMedia({colorScheme:'dark'});assert.equal(await page.locator('html').getAttribute('data-mode'),'dark');await page.locator('#cancelSettings').click();
  // Saving failure preserves staged input and the receipt editor.
  await open();await page.locator('[name=vault_name]').fill('Keep my draft');await page.evaluate(()=>window.__test.failSettings=true);await page.locator('#saveSettings').click();await page.waitForFunction(()=>document.querySelector('#settingsStatus').textContent.includes('could not be saved'));assert.equal(await page.locator('[name=vault_name]').inputValue(),'Keep my draft');await page.evaluate(()=>window.__test.failSettings=false);await page.locator('#cancelSettings').click();
  await page.evaluate(()=>sessionStorage.setItem('testPersistence',JSON.stringify(window.__test)));
  await page.addInitScript(()=>{const saved=sessionStorage.getItem('testPersistence');if(saved)window.__test=JSON.parse(saved);});
  await page.reload();await page.waitForFunction(()=>document.querySelector('.account b')?.textContent==='Sonny’s Vault');assert.equal(await page.locator('html').getAttribute('data-accent'),'forest');
  await open();await page.locator('#resetDashboard').click();await save();assert.equal(await page.locator('[data-dashboard-block]').count(),9);
  await open();for(const id of ['receipts','spent','deadlines','tax','savings','month','monthly','reminders','latest'])await page.locator(`[data-visible=${id}]`).uncheck();await save();assert.equal(await page.locator('[data-dashboard-block]').count(),0);await open();await page.locator('#resetDashboard').click();await save();
  fs.mkdirSync(path.join(__dirname,'..','output','playwright'),{recursive:true});await page.screenshot({path:path.join(__dirname,'..','output','playwright','personalization-dark.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});await open();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.locator('[name=accent]').selectOption('navy');await page.screenshot({path:path.join(__dirname,'..','output','playwright','personalization-mobile.png')});
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await page.locator('.settings-drawer').evaluate(e=>getComputedStyle(e).animationName),'none');await page.keyboard.press('Escape');assert.equal(await page.locator('#personalize').evaluate(e=>e===document.activeElement),true);
  await page.evaluate(()=>window.__emit('SIGNED_IN','owner-b'));await page.waitForFunction(()=>document.querySelector('.account b')?.textContent==='My personal vault');assert.equal(await page.locator('html').getAttribute('data-accent'),'violet');
  await open();assert.equal(await page.locator('[name=vault_name]').inputValue(),'My personal vault');assert.equal(await page.locator('#categoryChoices [data-cat-name]').filter({hasText:'Pets'}).count(),0);await page.locator('#cancelSettings').click();
  await page.evaluate(()=>window.__emit('SIGNED_IN','owner-a'));await page.waitForFunction(()=>document.querySelector('.account b')?.textContent==='Sonny’s Vault');await open();await page.evaluate(()=>window.__emit('SIGNED_OUT',null));await page.waitForFunction(()=>!document.querySelector('.settings-drawer'));assert.equal(await page.locator('html').getAttribute('data-accent'),'violet');
  assert.deepEqual(errors,[]);console.log('Personalization browser checks passed: eight themes/contrast, device appearance, drafts, save/cancel/errors/conflicts, cropped avatars and cleanup, category create/rename/archive/restore and scan matching, dashboard order/hide/reset, persistence, account isolation, mobile and reduced motion.');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
