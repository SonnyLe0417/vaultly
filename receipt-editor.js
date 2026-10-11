import { cents, formatMoney } from './money.mjs';
import { categories, validateItems } from './receipt-details.mjs';
import { fallbackCategories, suggestedCategory } from './personalization.mjs';
const warningText = {
  missing_tax: 'Tax was not readable; enter it if known, or leave it blank.',
  missing_savings: 'Discount savings were not readable; enter them if known, or leave them blank.',
  missing_item_details: 'Some item prices or quantities were unclear; review the item details.',
  missing_merchant: 'Confirm the merchant.', missing_item: 'Add an item summary.',
  missing_total: 'Confirm the final total.', missing_date: 'Confirm the purchase date.',
  ambiguous_date: 'The date is ambiguous; enter the correct date.',
  currency_unconfirmed: 'Currency could not be confirmed. Enter and confirm an amount in USD.',
  non_usd: 'This receipt uses another currency. Enter and confirm an amount in USD.',
  unreadable: 'The receipt could not be read. Enter the details manually.'
};
export function mountReceiptEditor({ container, db, getUser, createSaveClient, onSaved, setStatus, receipt=null, getCategories=fallbackCategories }) {
  const owner = getUser()?.id;
  if(receipt && receipt.user_id!==owner) return {destroy(){}};
  container.innerHTML = `<div class="panel upload-panel"><div class="eyebrow">A NEW ADDITION</div><h2>Give it a home.</h2><p>Select a receipt, scan it if you like, then review the details before saving.</p>
    <form id="save" class="vault-form">
      <div class="receipt-file-field"><span class="file-field-label">Receipt file</span><label class="receipt-picker"><input name="file" aria-label="Receipt file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required><span class="picker-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 3h7l4 4v14H6V3h1Z"/><path d="M14 3v5h4M9 12h6M9 16h6"/></svg></span><span class="picker-copy"><strong id="receiptFileName" aria-live="polite">Choose your receipt</strong><span>JPEG, PNG, WebP or PDF · Up to 10 MB</span></span><span class="picker-button" aria-hidden="true">Browse files <span>↗</span></span></label></div>
      <div id="receiptPreview" class="receipt-preview"></div>
      <p class="scan-notice">Clicking Scan sends this file to OpenAI to suggest receipt details. You can enter details manually instead. Canceling after submission may still use a scan allowance.</p>
      <div class="vault-actions"><button id="scanReceipt" class="add-button" type="button" disabled>Scan receipt</button><button id="stopScan" class="filter-button hidden" type="button">Cancel scan</button><button id="manualReceipt" class="filter-button" type="button">Enter manually</button></div>
      <p id="scanStatus" class="vault-status" role="status" aria-live="polite"></p>
      <div class="form-grid">
        <label>Merchant<input name="merchant" maxlength="200" required></label>
        <label>Item summary<textarea name="item" maxlength="200" rows="4" placeholder="One item per line"></textarea><small>Optional when you add individual items below.</small></label>
        <label>Category<select name="category"><option value="">Uncategorized</option>${categories.map(category=>`<option>${category}</option>`).join('')}</select><small>Scan suggestions are editable.</small></label>
        <label>Final amount (USD)<input name="amount" type="number" min="0" max="9999999999.99" step="0.01" required></label>
        <label>Tax included in final amount (USD, optional)<input name="tax_amount" type="number" min="0" max="9999999999.99" step="0.01"><small>Leave blank if unknown. Enter 0 only when confirmed tax-free.</small></label>
        <label>Discounts / coupons saved (USD, optional)<input name="savings_amount" type="number" min="0" max="9999999999.99" step="0.01"><small>Use the receipt's stated savings; don't subtract this from the final amount again.</small></label>
        <label>Purchase date<input name="purchased_on" type="date" required></label>
        <label>Warranty end date (optional, entered by you)<input name="warranty_ends" type="date"></label>
        <label>Return deadline (optional, entered by you)<input name="return_by" type="date"><small>Confirm the store's return policy before entering this date.</small></label>
      </div>
      <section class="item-editor" aria-label="Individual items"><div class="item-editor-heading"><h3>Individual items</h3><button id="addItem" class="filter-button" type="button">＋ Add item</button></div><p class="money-review">Optional · USD unit prices and quantities. Leave unclear values blank. These details do not change the receipt total.</p><div id="itemRows"></div></section>
      <p id="moneyReview" class="money-review" aria-live="polite"></p>
      <label id="usdConfirmation" class="confirmation hidden"><input name="usd_confirmed" type="checkbox">I confirm the amount I entered is in USD.</label>
      <div class="vault-actions"><button id="saveReceipt" class="add-button" type="submit">Save to my vault →</button><button id="cancel" class="filter-button" type="button">Cancel</button></div>
    </form></div>`;
  const form = container.querySelector('form');
  const fields = Object.fromEntries(Array.from(form.elements).filter(element => element.name).map(element => [element.name, element]));
  const scanButton = form.querySelector('#scanReceipt'), saveButton = form.querySelector('#saveReceipt');
  const stopButton = form.querySelector('#stopScan'), scanStatus = form.querySelector('#scanStatus');
  const itemRows=form.querySelector('#itemRows');
  let itemSequence=0;
  function addItem(item={}) {
    if(itemRows.children.length>=30)return;
    const id=++itemSequence,row=document.createElement('div');row.className='item-editor-row';
    row.innerHTML=`<label>Item name<input data-item-name maxlength="200" required></label><label>Quantity<input data-item-quantity type="number" min="0.001" max="99999.999" step="0.001" placeholder="Unknown"></label><label>Unit price (USD)<input data-item-price type="number" min="0" max="9999999999.99" step="0.01" placeholder="Unknown"></label><label>Item total (USD)<input data-item-total type="number" min="0" max="9999999999.99" step="0.01" placeholder="Unknown"></label><button type="button" class="filter-button" aria-label="Remove item ${id}">Remove</button>`;
    row.querySelector('[data-item-name]').value=item.name||'';row.querySelector('[data-item-quantity]').value=item.quantity??'';row.querySelector('[data-item-price]').value=item.unit_price??'';row.querySelector('[data-item-total]').value=item.line_total??'';
    row.querySelector('button').onclick=()=>{row.remove();controls()};itemRows.append(row);
  }
  function setItems(items=[]) {itemRows.replaceChildren();for(const item of items)addItem(item)}
  function readItems(){return validateItems([...itemRows.children].map(row=>({name:row.querySelector('[data-item-name]').value,quantity:row.querySelector('[data-item-quantity]').value,unit_price:row.querySelector('[data-item-price]').value,line_total:row.querySelector('[data-item-total]').value})));}
  form.querySelector('#addItem').onclick=()=>{addItem();controls();itemRows.lastElementChild?.querySelector('input').focus()};
  let file = null, previewUrl, controller, version = 0, destroyed = false, scanning = false, saving = false, needsUsd = false;
  const current = () => !destroyed && form.isConnected && getUser()?.id === owner;
  function reviewMoney() {
    const total = cents(fields.amount.value), tax = cents(fields.tax_amount.value);
    fields.tax_amount.setCustomValidity(tax !== null && total !== null && tax > total ? 'Tax cannot exceed the final amount.' : '');
    form.querySelector('#moneyReview').textContent = total === null ? '' : `Final spending: ${formatMoney(total)}${tax === null ? ' · tax unknown' : ` · includes ${formatMoney(tax)} tax`}.`;
  }
  for (const name of ['amount', 'tax_amount', 'savings_amount']) fields[name].addEventListener('input', reviewMoney);
  function controls() {
    scanButton.disabled = !file || scanning || saving;
    saveButton.disabled = scanning || saving;
    stopButton.classList.toggle('hidden', !scanning);
    for (const input of form.querySelectorAll('input, textarea, select')) input.disabled = saving || (scanning && input.name !== 'file');
    form.querySelector('#addItem').disabled=saving||scanning||itemRows.children.length>=30;
    itemRows.querySelectorAll('button').forEach(button=>button.disabled=saving||scanning);
    form.querySelector('#manualReceipt').disabled = saving;
    form.setAttribute('aria-busy', String(scanning || saving));
  }
  function cancelScan() {
    version++; controller?.abort(); controller = null; scanning = false; controls();
  }
  function destroy() {
    destroyed = true; version++; controller?.abort();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }
  function currencyConfirmation(required) {
    needsUsd = required; fields.usd_confirmed.checked = false;
    fields.usd_confirmed.required = required;
    form.querySelector('#usdConfirmation').classList.toggle('hidden', !required);
  }
  fields.file.onchange = () => {
    cancelScan();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    file = fields.file.files[0] || null;
    form.querySelector('#receiptFileName').textContent = file?.name || 'Choose your receipt';
    scanStatus.textContent = '';
    for (const name of ['merchant', 'item', 'amount', 'tax_amount', 'savings_amount', 'purchased_on', 'warranty_ends', 'return_by','category']) fields[name].value = '';
    setItems();
    reviewMoney();
    currencyConfirmation(false);
    const preview = form.querySelector('#receiptPreview'); preview.replaceChildren();
    if (!file) { controls(); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type) || !file.size || file.size > 10485760) {
      file = null; scanStatus.textContent = 'Choose a supported, nonempty file no larger than 10 MB.'; controls(); return;
    }
    previewUrl = URL.createObjectURL(file);
    if (file.type === 'application/pdf') {
      const link = document.createElement('a'); link.href = previewUrl; link.target = '_blank'; link.rel = 'noopener';
      link.textContent = `Open selected PDF: ${file.name}`; preview.append(link);
    } else {
      const image = document.createElement('img'); image.src = previewUrl; image.alt = 'Selected receipt preview'; preview.append(image);
    }
    controls();
  };
  stopButton.onclick = () => { cancelScan(); scanStatus.textContent = 'Scan canceled. You can retry or enter details manually.'; };
  form.querySelector('#manualReceipt').onclick = () => { cancelScan(); scanStatus.textContent = 'Enter the details below, then save.'; fields.merchant.focus(); };
  form.querySelector('#cancel').onclick = () => { if (saving) return; destroy(); container.replaceChildren(); };
  scanButton.onclick = async () => {
    if (!current() || !file || scanning || saving) return;
    const selectedFile = file, attempt = ++version;
    controller = new AbortController(); const activeController = controller, signal = activeController.signal;
    scanning = true; controls(); scanStatus.textContent = 'Reading your receipt…';
    const timeout = setTimeout(() => activeController.abort(), 70000);
    try {
      const { data, error } = await db.auth.getSession();
      if (error || data.session?.user.id !== owner || !current()) throw new Error('Log in again before scanning.');
      if (signal.aborted) return;
      const body = new FormData(); body.append('file', selectedFile);
      const response = await fetch('/api/receipts/scan', { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}` }, body, signal });
      const result = await response.json();
      if (!current() || attempt !== version || file !== selectedFile) return;
      if (!response.ok) {
        const reset = result.error?.reset_at ? ` Resets ${new Date(result.error.reset_at).toLocaleString()}.` : '';
        throw new Error((result.error?.message || 'The scan failed. Retry or enter details manually.') + reset);
      }
      const draft = result.draft;
      fields.merchant.value = draft.merchant || ''; fields.item.value = draft.item || '';
      fields.amount.value = draft.total ?? ''; fields.purchased_on.value = draft.purchased_on || '';
      fields.tax_amount.value = draft.tax ?? ''; fields.savings_amount.value = draft.savings ?? '';
      const suggestion=suggestedCategory(getCategories(),draft.category);
      fields.category.value=suggestion?.id||'';
      setItems(draft.line_items || []);
      reviewMoney();
      currencyConfirmation(draft.currency !== 'USD' || draft.warnings.some(w => ['non_usd', 'currency_unconfirmed'].includes(w)));
      const warnings = [...new Set(draft.warnings.map(w => warningText[w]).filter(Boolean))];
      scanStatus.textContent = `Review every suggested detail before saving. ${draft.category&&!suggestion?'The suggested category is archived or unavailable; choose a category. ':''}${warnings.join(' ')} ${result.remaining} scans left today.`;
      scanButton.textContent = 'Scan again';
    } catch (error) {
      if (current() && attempt === version) scanStatus.textContent = signal.aborted ? 'The scan timed out or was canceled. Retry or enter details manually.' : error.message;
    } finally {
      clearTimeout(timeout);
      if (current() && attempt === version) { scanning = false; controller = null; controls(); }
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    reviewMoney();
    if (!current() || scanning || saving || (!receipt && !file) || !form.reportValidity()) return;
    if (needsUsd && !fields.usd_confirmed.checked) return;
    if (!fields.merchant.value.trim()) { setStatus('Enter a merchant.'); return; }
    let lineItems;
    try {lineItems=readItems()}catch(error){setStatus(error.message);return}
    if(!fields.item.value.trim())fields.item.value=lineItems.map(item=>item.name).join('\n').slice(0,200);
    if(!fields.item.value.trim()){setStatus('Enter an item summary or add individual items.');return}
    const values = new FormData(form), selectedFile = file;
    const changes={merchant:values.get('merchant').trim(),item:values.get('item').trim(),amount:values.get('amount'),purchased_on:values.get('purchased_on'),tax_amount:values.get('tax_amount')||null,savings_amount:values.get('savings_amount')||null,warranty_ends:values.get('warranty_ends')||null,return_by:values.get('return_by')||null,category:values.get('category')||null,line_items:lineItems};
    const picked=getCategories().find(c=>c.id===values.get('category'));
    changes.category=picked?.builtin_key||null;
    if(picked&&!picked.legacy)changes.category_id=picked.id;
    else if(!getCategories().some(c=>c.legacy))changes.category_id=null;
    if([changes.warranty_ends,changes.return_by].some(date=>date && date<changes.purchased_on)){setStatus('Deadlines cannot be before the purchase date.');return}
    saving = true; controls(); setStatus('Saving receipt…');
    let storage, path, uploaded = false, saved = false;
    try {
      const { data, error } = await db.auth.getSession();
      if (error || data.session?.user.id !== owner || !current()) throw new Error('Your account changed. Log in and try again.');
      const client = createSaveClient(data.session.access_token);
      if(receipt){
        const update=await client.from('receipts').update(changes).eq('id',receipt.id).eq('user_id',owner).select('id');
        if(update.error || update.data?.length!==1)throw new Error('Receipt could not be updated.');
        saved=true;
        if(current()){await onSaved();setStatus('Receipt updated.');}
        return;
      }
      storage = client.storage.from('receipts');
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[selectedFile.type];
      path = `${owner}/${crypto.randomUUID()}.${ext}`;
      const upload = await storage.upload(path, selectedFile, { contentType: selectedFile.type, upsert: false });
      if (upload.error) throw upload.error; uploaded = true;
      if (!current()) throw new Error('Saving was canceled because the account or view changed.');
      const insert = await client.from('receipts').insert({
        ...changes,user_id:owner,file_path:path
      });
      if (insert.error) throw insert.error; saved = true;
      if (current()) { await onSaved(); setStatus('Receipt saved.'); }
    } catch (error) {
      let cleanupFailed = false;
      if (uploaded && !saved) { try { cleanupFailed = Boolean((await storage.remove([path])).error); } catch { cleanupFailed = true; } }
      if (current()) setStatus(cleanupFailed ? 'Receipt could not be saved and file cleanup failed. Please retry later.' : 'Receipt could not be saved. Your details are still here; please try again.');
    } finally { if (current()) { saving = false; controls(); } }
  };
  if(receipt){
    container.querySelector('.eyebrow').textContent='MAKE IT YOURS';container.querySelector('h2').textContent='Edit your receipt.';
    container.querySelector('.upload-panel>p').textContent='Update the details below. Your original receipt file stays in your vault.';
    form.querySelector('.receipt-file-field').classList.add('hidden');form.querySelector('.scan-notice').classList.add('hidden');scanButton.parentElement.classList.add('hidden');
    fields.file.required=false;saveButton.textContent='Save changes →';
    for(const name of ['merchant','item','amount','tax_amount','savings_amount','purchased_on','warranty_ends','return_by','category'])fields[name].value=receipt[name]??'';
    setItems(receipt.line_items||[]);reviewMoney();
  }
  function updateCategories(initial=false){
    const previous=initial?(receipt?.category_id||receipt?.category||''):fields.category.value;
    const matched=getCategories().find(c=>c.id===previous||c.builtin_key===previous);
    const chosen=matched&&(!matched.archived||receipt?.category_id===matched.id||receipt?.category===matched.builtin_key)?matched.id:'';
    const select=fields.category;select.replaceChildren(new Option('Uncategorized',''));
    for(const category of getCategories().filter(c=>!c.archived||c.id===chosen))select.add(new Option(category.name+(category.archived?' (archived)':''),category.id));
    select.value=chosen;
  }
  updateCategories(true);
  controls();
  container.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth', block: 'start' });
  (receipt?fields.merchant:fields.file).focus({ preventScroll: true });
  return { destroy, updateCategories };
}
