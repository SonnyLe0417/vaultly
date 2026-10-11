const {test}=require('node:test');
const assert=require('node:assert/strict');
test('item totals use exact cents and deadlines follow calendar days',async()=>{
 const {validateItems,itemTotal,deadlines}=await import('./receipt-details.mjs');
 assert.equal(itemTotal(validateItems([{name:'Apples',quantity:'1.125',unit_price:'2.50'}])[0]),281n);
 assert.equal(itemTotal({unit_price:'2.50',quantity:null}),null);
 assert.throws(()=>validateItems([{name:'X',quantity:'0',unit_price:null}]));
 assert.throws(()=>validateItems([{name:'X',quantity:'1',unit_price:'-1'}]));
 assert.throws(()=>validateItems(Array(31).fill({name:'X'})));
 const reminders=deadlines([{return_by:'2026-03-08',warranty_ends:'2026-04-06'}],'2026-03-07');
 assert.deepEqual(reminders.map(row=>row.days),[1,30]);
 assert.equal(deadlines([{return_by:'2026-03-06'}],'2026-03-07')[0].days,-1);
});
