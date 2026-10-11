import { cents } from './money.mjs';

export const categories = ['Groceries','Electronics','Clothing','Dining','Home','Health','Transport','Entertainment','Other'];
export function validateItems(items) {
  if (!Array.isArray(items) || items.length > 30) throw new Error('Use up to 30 items per receipt.');
  return items.map(item => {
    if (!item || typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 200) throw new Error('Each item needs a name of up to 200 characters.');
    const quantity = item.quantity === '' || item.quantity == null ? null : String(item.quantity);
    const unit_price = item.unit_price === '' || item.unit_price == null ? null : String(item.unit_price);
    const line_total = item.line_total === '' || item.line_total == null ? null : String(item.line_total);
    if (quantity !== null && (!/^\d{1,5}(\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0)) throw new Error('Quantities must be positive, with up to three decimal places.');
    if (unit_price !== null && cents(unit_price) === null) throw new Error('Unit prices must be valid nonnegative USD amounts with up to two decimal places.');
    if (line_total !== null && cents(line_total) === null) throw new Error('Item totals must be valid nonnegative USD amounts with up to two decimal places.');
    return {name:item.name.trim(), quantity, unit_price,line_total};
  });
}
export function itemTotal(item) {
  if(cents(item.line_total)!==null)return cents(item.line_total);
  const price=cents(item.unit_price);
  if (price === null || item.quantity == null) return null;
  const [whole,fraction='']=String(item.quantity).split('.');
  const scaled=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  return (price*scaled+500n)/1000n;
}
export function localDate(now=new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
export function deadlines(records, today=localDate()) {
  const start=Date.parse(today+'T00:00:00Z');
  return records.flatMap(receipt=>[['warranty_ends','Warranty'],['return_by','Return']].flatMap(([field,label])=>{
    if(!receipt[field])return [];
    const days=Math.round((Date.parse(receipt[field]+'T00:00:00Z')-start)/86400000);
    return [{receipt,date:receipt[field],label,days}];
  })).sort((a,b)=>a.date.localeCompare(b.date));
}
