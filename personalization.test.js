const {test}=require('node:test');
const assert=require('node:assert/strict');
test('preferences validate complete dashboard configurations and isolate accounts',async()=>{
 const p=await import('./personalization.mjs');
 const user={id:'a',email:'sonny@example.com'},base=p.defaults(user);
 assert.equal(base.initials,'SO');assert.equal(base.theme_mode,'system');
 assert.equal(p.normalizePreferences({...base,user_id:'b',vault_name:'Other account'},user).vault_name,'My personal vault');
 assert.equal(p.validatePreferences({...base,vault_name:'  Sonny’s Vault  '}).vault_name,'Sonny’s Vault');
 for(const change of [{dashboard:[]},{dashboard:base.dashboard.map(()=>({id:'spent',visible:true}))},{return_days:5},{accent:'pink'},{vault_name:''},{initials:'LONG'}])assert.throws(()=>p.validatePreferences({...base,...change}));
 assert.equal(p.validDashboard(base.dashboard.map(b=>({...b,visible:false}))),true);
 assert.throws(()=>p.validateCategory({name:' ',icon:'spark',color:'violet'}));
 assert.throws(()=>p.validateCategory({name:'New',icon:'<script>',color:'violet'}));
 assert.equal(p.validateCategory({name:'  Pets  ',icon:'heart',color:'forest'}).name,'Pets');
});
test('renamed and archived built-in categories map through stable keys',async()=>{
 const p=await import('./personalization.mjs');
 const rows=[{id:'cat-1',name:'Tech purchases',builtin_key:'Electronics',archived:false},{id:'cat-2',name:'My hobby',builtin_key:null,archived:false}];
 assert.equal(p.suggestedCategory(rows,'Electronics').id,'cat-1');
 rows[0].archived=true;assert.equal(p.suggestedCategory(rows,'Electronics'),null);
 assert.equal(p.suggestedCategory(rows,'My hobby'),null);
});
test('separate reminder windows include today, exclude past deadlines, and use calendar dates',async()=>{
 const p=await import('./personalization.mjs');
 const records=[{id:'a',return_by:'2026-03-09',warranty_ends:'2026-03-22'},{id:'b',return_by:'2026-03-07',warranty_ends:'2026-03-08'},{id:'c',return_by:'2026-03-12'}];
 const results=p.upcomingDeadlines(records,{return_days:3,warranty_days:14},'2026-03-08');
 assert.equal(results.length,3);assert.equal(new Set(results.map(e=>e.receipt.id)).size,2);
 assert.equal(results.find(e=>e.label==='Return').days,1);
 assert.equal(p.upcomingDeadlines(records,{return_days:3,warranty_days:3},'2026-03-23').length,0);
});
