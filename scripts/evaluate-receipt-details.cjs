const fs=require('fs');
const path=require('path');
const sharp=require('sharp');
const OpenAI=require('openai');
const {validateFile,responseRequest,draftFromResponse,costFromUsage}=require('../scan-core');
async function main(){
 require('dotenv').config({path:path.join(__dirname,'..','.env.beta.local'),quiet:true});
 const ledgerPath=path.join(__dirname,'..','output','extraction-report.json');
 const ledger=JSON.parse(fs.readFileSync(ledgerPath));ledger.details_results ||= [];
 const persist=()=>fs.writeFileSync(ledgerPath,JSON.stringify(ledger,null,2)+'\n');
 const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,maxRetries:0,timeout:60000});
 const fixtures=JSON.parse(fs.readFileSync(path.join(__dirname,'..','fixtures','manifest.json')));
 const selected=['receipt-01.png','receipt-04.pdf','receipt-13.png','receipt-17.png','receipt-19.webp'].map(name=>fixtures.find(f=>f.filename===name));
 const lines=['Detail Test Store','Currency: USD','Purchase: 2026-10-10','USB Cable | Qty: 2 | Unit: 5.00 | Line total: 10.00','Headphones | Qty: 1 | Unit: 20.00 | Line total: 20.00','Subtotal: 30.00','Sales Tax: 1.50','Discounts: 0.00','FINAL TOTAL: USD 31.50'];
 const png=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="750"><rect width="100%" height="100%" fill="white"/><g fill="black" font-family="Arial" font-size="27">${lines.map((line,i)=>`<text x="35" y="${55+i*70}">${line}</text>`).join('')}</g></svg>`)).png().toBuffer();
 selected.push({filename:'explicit-item-details',mime:'image/png',bytes:png,expected:{merchant:'Detail Test Store',total:'31.50',tax:'1.50',savings:'0.00',purchased_on:'2026-10-10',currency:'USD'},items:['USB Cable','Headphones']});
 for(const fixture of selected){
  if(ledger.details_results.some(result=>result.filename===fixture.filename))continue;
  if(ledger.calls>=50 || ledger.reserved_cost+0.02>1)throw Error('Testing budget reached');
  const file=await validateFile(fixture.bytes||fs.readFileSync(path.join(__dirname,'..','fixtures',fixture.filename)),fixture.mime);
  ledger.calls++;ledger.reserved_cost+=0.02;persist();
  let response,draft,error;
  try{response=await client.responses.create(responseRequest(file));draft=draftFromResponse(response)}catch(e){error=e.code==='unreadable'?'unreadable':'scan_failed'}
  if(response?.usage){const cost=costFromUsage(response.usage);ledger.input_tokens+=response.usage.input_tokens;ledger.output_tokens+=response.usage.output_tokens;ledger.estimated_cost+=cost;ledger.reserved_cost+=cost-0.02}
  let pass=fixture.warning==='unreadable'?error==='unreadable':!error&&['merchant','total','tax','savings','purchased_on'].every(field=>draft[field]===fixture.expected[field])&&fixture.items.every(name=>draft.line_items.some(item=>item.name.toLowerCase().includes(name.toLowerCase())));
  if(draft && fixture.warning==='non_usd')pass=pass&&draft.line_items.every(item=>item.unit_price===null&&item.line_total===null)&&draft.warnings.includes('non_usd');
  if(draft && fixture.warning==='ambiguous_date')pass=pass&&draft.purchased_on===null&&draft.warnings.includes('ambiguous_date');
  if(draft && fixture.filename==='explicit-item-details')pass=pass&&draft.category==='Electronics'&&[['USB Cable','2','5.00','10.00'],['Headphones','1','20.00','20.00']].every(([name,q,unit,total])=>draft.line_items.some(item=>item.name===name&&item.quantity===q&&item.unit_price===unit&&item.line_total===total));
  if(draft && ['receipt-01.png','receipt-04.pdf'].includes(fixture.filename))pass=pass&&draft.line_items.every(item=>item.quantity===null&&item.unit_price===null)&&draft.line_items.some(item=>item.name==='Headphones'&&item.line_total==='20.00');
  ledger.details_results.push({filename:fixture.filename,passed:Boolean(pass),error:error||null,draft});persist();
  console.log(`${fixture.filename}: ${pass?'pass':'review required'}`);
  if(error==='scan_failed')break;
 }
 const summary={cases:ledger.details_results.length,passed:ledger.details_results.length===6&&ledger.details_results.every(result=>result.passed),cumulative_calls:ledger.calls,input_tokens:ledger.input_tokens,output_tokens:ledger.output_tokens,estimated_cost:ledger.estimated_cost,reserved_cost:ledger.reserved_cost};
 fs.writeFileSync(path.join(__dirname,'..','verification','receipt-details-summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));process.exitCode=summary.passed?0:1;
}
main().catch(()=>{console.error('Receipt detail evaluation stopped; check configuration or the testing budget.');process.exitCode=1});
