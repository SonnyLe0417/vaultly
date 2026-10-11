import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';
import { mountReceiptEditor } from './receipt-editor.js';
import { spendingSummary, formatMoney, cents } from './money.mjs';
import { deadlines,localDate,itemTotal } from './receipt-details.mjs';
import { createVaultSettings } from './vault-settings.js';
import { upcomingDeadlines, avatarIcons } from './personalization.mjs';
const db = createClient('https://tmhqnurgdlanqicfclvq.supabase.co','sb_publishable_yBiBlVtPnUWGC2Ruyh_Mcg_nk3CORqF');
const shell=document.querySelector('.app-shell');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let user=null, records=[], view='dashboard', generation=0;
let editor=null;
const createSaveClient=token=>createClient('https://tmhqnurgdlanqicfclvq.supabase.co','sb_publishable_yBiBlVtPnUWGC2Ruyh_Mcg_nk3CORqF',{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const settings=createVaultSettings({db,getUser:()=>user,createSaveClient,onChange:updatePersonalization,onMessage:status});
document.querySelector('#modalBackdrop')?.remove();
document.querySelector('#toast')?.remove();


const icons = {
receipt:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6"/></svg>',
grid:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
shield:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/></svg>',
wallet:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="m5 6 12-3v3M16 12h5v4h-5z"/></svg>'
};
const art = '<div class="hero-art" aria-hidden="true"><span class="spark">✦</span><span class="spark second">✦</span><div class="paper"><b>THE GOOD STUFF</b><small>A LITTLE PROOF. A LOT OF PEACE.</small><i></i><i></i><i></i><strong>All yours. ✓</strong><div class="barcode">||| || ||| ||| | ||</div></div><div class="seal">✓</div></div>';
const money=v=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(v);
function dateLabel(value){return new Date(value+'T00:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}
function receiptItems(value){
 const text=String(value || '').trim();
 // New receipts use one item per line. Older summaries may use commas or semicolons.
 return text.split(text.includes('\n') ? /\r?\n/ : /[,;]+/).map(item=>item.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/,'').trim()).filter(Boolean);
}

function status(message){const el=document.querySelector('#status');if(el)el.textContent=message}
function deadlineLabel(entry){return entry.days<0?`${entry.label} deadline passed`:entry.days===0?`${entry.label} ends today`:entry.days===1?`${entry.label} ends tomorrow`:`${entry.label} ends in ${entry.days} days`}
function reminderPanel(){
 const upcoming=upcomingDeadlines(records,settings.preferences);
 return `<section class="panel reminder-panel"><div class="section-heading"><div><h2>Due soon</h2><p>Your confirmed returns within ${settings.preferences.return_days} days and warranties within ${settings.preferences.warranty_days} days. Reminders appear here when you open Vaultly.</p></div></div>${upcoming.length?`<ul class="reminder-list">${upcoming.map(entry=>`<li><span class="deadline-dot ${entry.days<=7?'urgent':''}"></span><div><strong>${esc(entry.receipt.merchant)}</strong><p>${deadlineLabel(entry)} · ${dateLabel(entry.date)}</p></div><button class="filter-button" data-edit="${esc(entry.receipt.id)}">Review</button></li>`).join('')}</ul>`:'<p class="money-review">Nothing due soon. Add confirmed deadlines when saving or editing a receipt.</p>'}</section>`;
}
function receiptCategory(receipt){return settings.categories.find(c=>receipt.category_id?c.id===receipt.category_id:c.builtin_key===receipt.category)|| (receipt.category?{name:receipt.category,color:'violet',icon:'spark'}:null);}
function lineItemsHtml(receipt){
 if(!receipt.line_items?.length)return receiptItems(receipt.item).map(item=>`<li>${esc(item)}</li>`).join('');
 return receipt.line_items.map(item=>{
  const price=cents(item.unit_price),total=itemTotal(item);
  return `<li><span>${esc(item.name)}</span><small>${item.quantity===null?'Quantity not recorded':`Qty ${esc(item.quantity)}`} · ${price===null?'Unit price not recorded':`${formatMoney(price)} each`}${total===null?'':` · ${formatMoney(total)} ${cents(item.line_total)===null?'calculated item total':'item total'}`}</small></li>`;
 }).join('');
}
function financialPanel(summary) {
 const {all,current,months}=summary;
 const coverage=(known,count)=>`${known} of ${count} receipts recorded${known<count?' · incomplete':''}`;
 return `<section class="stats-grid money-stats" aria-label="Spending and savings"><article class="stat-card"><div><small>TAX PAID (RECORDED)</small><strong>${formatMoney(all.tax)}</strong><p>${coverage(all.taxKnown,all.count)}</p></div></article><article class="stat-card"><div><small>MONEY SAVED (RECORDED)</small><strong>${formatMoney(all.savings)}</strong><p>${coverage(all.savingsKnown,all.count)}</p></div></article><article class="stat-card"><div><small>SPENT THIS MONTH</small><strong>${formatMoney(current.spent)}</strong><p>By purchase date · tax included</p></div></article></section><section class="panel spending-panel"><h2>Your spending by month</h2><p>USD totals from saved receipts. Spending already includes tax and discounts. Blank tax or savings is unknown.</p><div class="money-table-wrap"><table class="money-table"><caption class="sr-only">Monthly spending, recorded tax and recorded savings</caption><thead><tr><th scope="col">Month</th><th scope="col">Receipts</th><th scope="col">Spent</th><th scope="col">Tax recorded</th><th scope="col">Savings recorded</th></tr></thead><tbody>${months.map(([month,b])=>`<tr><th scope="row">${esc(new Date(month+'-01T00:00:00').toLocaleDateString(undefined,{month:'long',year:'numeric'}))}</th><td>${b.count}</td><td>${formatMoney(b.spent)}</td><td>${formatMoney(b.tax)}<small>${coverage(b.taxKnown,b.count)}</small></td><td>${formatMoney(b.savings)}<small>${coverage(b.savingsKnown,b.count)}</small></td></tr>`).join('') || '<tr><td colspan="5">Save your first receipt to start tracking spending.</td></tr>'}</tbody></table></div></section>`;
}

function collectionPanel(){return `<section class="panel collection"><div class="section-heading"><div><h2>${view==='warranties'?'Warranties & returns':view==='receipts'?'My receipts':'Your latest keepsakes'}</h2><p>${view==='warranties'?'Your confirmed dates, together.':'Every purchase has a story. Keep the proof.'}</p></div><input id="search" class="search-input" placeholder="⌕  Search merchant or item" aria-label="Search merchant or item"></div><div id="list"></div></section>`;}
function summaryCards(summary){return `<section class="stats-grid"><article class="stat-card"><div class="stat-icon lilac">${icons.receipt}</div><div><small>RECEIPTS SAVED</small><strong>${records.length}</strong><p>Your purchases, together</p></div></article><article class="stat-card"><div class="stat-icon peach">${icons.wallet}</div><div><small>TOTAL SPENT</small><strong>${formatMoney(summary.all.spent)}</strong><p>Across saved receipts · tax included</p></div></article><article class="stat-card"><div class="stat-icon sage">${icons.shield}</div><div><small>DUE SOON</small><strong data-deadline-count>${new Set(upcomingDeadlines(records,settings.preferences).map(entry=>entry.receipt.id)).size}</strong><p>Your chosen reminder windows</p></div></article></section>`;}
function dashboardHtml(summary){
 const template=document.createElement('template');template.innerHTML=summaryCards(summary)+financialPanel(summary);
 const cards=[...template.content.querySelectorAll('.stat-card')];
 const ids=['receipts','spent','deadlines','tax','savings','month'];
 const blocks=Object.fromEntries(ids.map((id,index)=>[id,cards[index].outerHTML]));
 blocks.monthly=template.content.querySelector('.spending-panel').outerHTML;
 blocks.reminders=reminderPanel();blocks.latest=collectionPanel();
 return settings.preferences.dashboard.filter(b=>b.visible).map(b=>`<div class="dashboard-block ${ids.includes(b.id)?'dashboard-card':'dashboard-wide'}" data-dashboard-block="${b.id}">${blocks[b.id]}</div>`).join('')||'<p class="dashboard-wide money-review">Your dashboard is clear. Open Settings to bring cards back.</p>';
}
function bindReminders(){document.querySelectorAll('.reminder-panel [data-edit]').forEach(button=>button.onclick=()=>{const receipt=records.find(row=>row.id===button.dataset.edit&&row.user_id===user?.id);if(receipt)uploadForm(receipt)});}
function updatePersonalization(){
 if(!user)return;
 const account=document.querySelector('.account');
 if(account){account.querySelector('.avatar').innerHTML=settings.avatarHtml();account.querySelector('b').textContent=settings.preferences.vault_name;}
 const container=document.querySelector('#dashboardBlocks');
 if(container){container.innerHTML=dashboardHtml(spendingSummary(records));bindCollection();}
 else {const panel=document.querySelector('.reminder-panel');if(panel){const temp=document.createElement('template');temp.innerHTML=reminderPanel();panel.replaceWith(temp.content.firstElementChild);}
 const stat=document.querySelector('[data-deadline-count]');if(stat)stat.textContent=new Set(upcomingDeadlines(records,settings.preferences).map(e=>e.receipt.id)).size;}
 bindReminders();if(!container)bindCollection();editor?.updateCategories();
}

function authScreen(){
 editor?.destroy();editor=null;
 shell.innerHTML=`<main class="auth-main"><section class="auth-story"><div class="brand"><span class="brand-mark">v</span>vaultly<span style="color:var(--purple)">.</span></div><div class="eyebrow">LESS CLUTTER. MORE PEACE OF MIND.</div><h2>Your purchases.<br>Your proof.<br><em>All together.</em></h2><p>A happy little home for your receipts, warranties, and everything worth keeping.</p>${art}</section><section class="auth-login"><div class="eyebrow">YOUR PERSONAL VAULT</div><h1>Welcome home.</h1><p>Log in or create an account.<br>Your paper trail deserves a better place.</p><form id="auth" class="vault-form"><label>Email address<input name="email" type="email" placeholder="you@example.com" autocomplete="email" required></label><label>Password<input name="password" type="password" placeholder="At least 8 characters" autocomplete="current-password" minlength="8" required></label><div class="vault-actions"><button class="add-button" type="submit">Log in to your vault <span>→</span></button><button class="filter-button" type="submit" value="signup">New here? Create an account</button></div></form><p id="status" class="vault-status" role="status"></p><div class="auth-small">A little organization. A lot of peace of mind.<br>Your receipts are private to your account.</div></section></main>`;
 document.querySelector('#auth').onsubmit=async e=>{
 e.preventDefault();const f=e.currentTarget, signup=e.submitter.value==='signup';const inputs=new FormData(f);
 f.querySelectorAll('button').forEach(b=>b.disabled=true);status(signup?'Creating account…':'Signing in…');
 try{const credentials={email:inputs.get('email'),password:inputs.get('password')};
 const {data,error}=signup?await db.auth.signUp(credentials):await db.auth.signInWithPassword(credentials);
 if(error)throw error;
 if(signup&&!data.session)status('Check your email to confirm your account, then return here and log in.');
 }catch(err){status(err.message)}finally{f.querySelectorAll('button').forEach(b=>b.disabled=false)}
 };
}
function render(){
 editor?.destroy();editor=null;
 if(!user){authScreen();return}
 const selected=view==='warranties'?records.filter(r=>r.warranty_ends||r.return_by):records;
 const summary=spendingSummary(records);
 const today=localDate();
 shell.innerHTML=`<aside class="sidebar"><div class="brand"><span class="brand-mark">v</span>vaultly<span style="color:var(--purple)">.</span></div><p class="side-caption">YOUR SPACE</p><nav>${[['dashboard','grid','Overview'],['receipts','receipt','My receipts'],['warranties','clock','Reminders']].map(([id,icon,label])=>`<button data-view="${id}" class="nav-item ${view===id?'active':''}">${icons[icon]} ${label}${id==='receipts'?'<b>'+records.length+'</b>':''}</button>`).join('')}</nav><div class="sidebar-bottom"><div class="side-note"><span>✦</span><h3>Future you says thanks.</h3><p>One saved receipt today.<br>One less headache tomorrow.</p></div><button id="personalize" class="account" aria-label="Open settings for ${esc(settings.preferences.vault_name)}"><span class="avatar">${settings.avatarHtml()}</span><span class="account-identity"><b>${esc(settings.preferences.vault_name)}</b><small>${esc(user.email)}</small></span><span class="account-settings"><span aria-hidden="true">⚙</span> Settings</span></button></div></aside><main class="vault-main"><header class="vault-header"><div><div class="eyebrow">${new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</div><h1>${view==='dashboard'?'A little more organized. ✦':view==='receipts'?'Your paper trail.':'Your deadlines, in sight.'}</h1></div><div class="header-buttons"><button id="logout" class="filter-button">Log out</button><button id="add" class="add-button">＋ Add receipt</button></div></header><p id="status" class="vault-status" role="status"></p><section id="upload"></section>${view==='dashboard'?`<section class="hero"><div><div class="eyebrow">✦ KEEP THE GOOD THINGS COVERED</div><h2>Everything you own,<br><em>beautifully kept.</em></h2><p>Receipts in their place. Warranties in sight.<br>More room for the things you actually love.</p><button id="heroAdd" class="hero-link">Give a receipt a home &nbsp; →</button></div>${art}</section>`:''}${view==='dashboard'?`<div id="dashboardBlocks" class="dashboard-grid money-stats">${dashboardHtml(summary)}</div>`:summaryCards(summary)+(view==='warranties'?reminderPanel():'')+collectionPanel()}<footer class="footer-note"><span>${icons.shield} Private to your account</span><span>A little order. A lot of calm. ✦</span></footer></main>`;
 document.querySelector('#personalize').onclick=()=>settings.open();
 document.querySelector('#logout').onclick=async()=>{const {error}=await db.auth.signOut();if(error)status(error.message)};
 document.querySelectorAll('[data-view]').forEach(b=>{
  if(b.dataset.view===view)b.setAttribute('aria-current','page');
  b.onclick=()=>{
   if(b.dataset.view===view)return;
   view=b.dataset.view;render();
   document.querySelector('.vault-main').classList.add('tab-enter');
   document.querySelector(`[data-view="${view}"]`).focus({preventScroll:true});
  };
 });
 document.querySelector('#add').onclick=()=>uploadForm();
 bindReminders();
 document.querySelector('#heroAdd')?.addEventListener('click',uploadForm);
 bindCollection();
}
function bindCollection(){
 const selected=view==='warranties'?records.filter(r=>r.warranty_ends||r.return_by):records;
 const today=localDate();
 if(!document.querySelector('#list'))return;
 function list(term=''){
 document.querySelector('#list').innerHTML=selected.filter(r=>(r.merchant+' '+r.item+' '+(receiptCategory(r)?.name||r.category||'')+' '+(r.line_items||[]).map(item=>item.name).join(' ')).toLowerCase().includes(term.toLowerCase())).map(r=>`<details class="receipt-card"><summary class="receipt-summary"><div class="stat-icon lilac">${icons.receipt}</div><div class="item-info"><h3>${esc(r.merchant)}</h3><p>${dateLabel(r.purchased_on)}</p></div><strong class="receipt-total">${formatMoney(cents(r.amount) ?? 0n)}</strong><span class="receipt-expand"><span>View items</span><span class="receipt-chevron" aria-hidden="true">⌄</span></span></summary><div class="receipt-details">${receiptCategory(r)?`<span class="category-tag" data-color="${esc(receiptCategory(r).color)}">${esc(avatarIcons[receiptCategory(r).icon]||'')} ${esc(receiptCategory(r).name)}</span>`:''}<h4>Items purchased</h4><ul class="receipt-items">${lineItemsHtml(r)}</ul><p class="receipt-money-note">Tax: ${cents(r.tax_amount)===null?'not recorded':formatMoney(cents(r.tax_amount))} · Savings: ${cents(r.savings_amount)===null?'not recorded':formatMoney(cents(r.savings_amount))}</p>${r.warranty_ends?`<span class="warranty-tag ${r.warranty_ends<today?'expired':''}">${r.warranty_ends<today?'Warranty ended':'Covered until'} ${dateLabel(r.warranty_ends)}</span>`:''}${deadlines([r],today).filter(entry=>entry.label==='Return').map(entry=>`<span class="warranty-tag ${entry.days<0?'expired':''}">${deadlineLabel(entry)} · ${dateLabel(entry.date)}</span>`).join('')}<div class="receipt-actions"><button class="filter-button" data-edit="${esc(r.id)}">Edit details</button><button class="filter-button" data-open="${esc(r.id)}">View receipt ↗</button></div></div></details>`).join('')||`<div class="empty-state"><div class="empty-icon">${icons[view==='warranties'?'shield':'receipt']}</div><h3>${term?'Nothing here just yet.':view==='warranties'?'A little peace of mind awaits.':'Your vault is a blank canvas.'}</h3><p>${term?'Try another merchant or item name.':view==='warranties'?'Add confirmed warranty or return dates to keep your deadlines in sight.':'That coffee machine. Those new headphones. Give your first receipt a happy little home.'}</p>${term?'':'<button data-empty-add class="add-button">＋ Save your first receipt</button>'}</div>`;
 }
 list();document.querySelector('#search').oninput=e=>list(e.target.value);
 document.querySelector('#list').onclick=async e=>{
 if(e.target.closest('[data-empty-add]')){uploadForm();return}
 const edit=e.target.closest('[data-edit]');
 if(edit){const receipt=records.find(row=>row.id===edit.dataset.edit&&row.user_id===user.id);if(receipt)uploadForm(receipt);return}
 const id=e.target.dataset.open;if(!id)return;const row=records.find(r=>r.id===id);if(!row)return;
 const {data,error}=await db.storage.from('receipts').createSignedUrl(row.file_path,60);
 if(error){status(error.message);return}
 const link=document.createElement('a');link.href=data.signedUrl;link.target='_blank';link.rel='noopener';link.textContent='Open receipt (link expires in 60 seconds)';
 const s=document.querySelector('#status');s.replaceChildren(link);
 };
}
function uploadForm(receipt=null){
 if(receipt instanceof Event)receipt=null;
 editor?.destroy();
 editor=mountReceiptEditor({
  container:document.querySelector('#upload'),db,getUser:()=>user,
  createSaveClient,getCategories:()=>settings.categories,
  onSaved:load,setStatus:status,receipt
 });
}
async function load(){
 const current=++generation, owner=user?.id;if(!owner)return;
 const loaded=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await db.from('receipts').select('*').eq('user_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499);
  if(current!==generation||user?.id!==owner)return;
  if(error){records=[];render();status('Could not load complete spending totals. Please reload.');return}
  loaded.push(...(data||[]));if(!data||data.length<500)break;
 }
 records=loaded;render();
}
async function sessionChanged(session){
 const next=session?.user||null;if(next&&user?.id===next.id){user=next;return}
 generation++;user=next;records=[];settings.reset();
 if(!user){render();return}render();status('Loading receipts…');await Promise.all([load(),settings.refresh()]);
}
db.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>sessionChanged(session),0)});
authScreen();
