import { cents, formatMoney } from './money.mjs';
const warningText = {
  missing_tax: 'Tax was not readable; enter it if known, or leave it blank.',
  missing_savings: 'Discount savings were not readable; enter them if known, or leave them blank.',
  missing_merchant: 'Confirm the merchant.', missing_item: 'Add an item summary.',
  missing_total: 'Confirm the final total.', missing_date: 'Confirm the purchase date.',
  ambiguous_date: 'The date is ambiguous; enter the correct date.',
  currency_unconfirmed: 'Currency could not be confirmed. Enter and confirm an amount in USD.',
  non_usd: 'This receipt uses another currency. Enter and confirm an amount in USD.',
  unreadable: 'The receipt could not be read. Enter the details manually.'
};
export function mountReceiptEditor({ container, db, getUser, createSaveClient, onSaved, setStatus }) {
  const owner = getUser()?.id;
  container.innerHTML = `<div class="panel upload-panel"><div class="eyebrow">A NEW ADDITION</div><h2>Give it a home.</h2><p>Select a receipt, scan it if you like, then review the details before saving.</p>
    <form id="save" class="vault-form">
      <div class="receipt-file-field"><span class="file-field-label">Receipt file</span><label class="receipt-picker"><input name="file" aria-label="Receipt file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required><span class="picker-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 3h7l4 4v14H6V3h1Z"/><path d="M14 3v5h4M9 12h6M9 16h6"/></svg></span><span class="picker-copy"><strong id="receiptFileName" aria-live="polite">Choose your receipt</strong><span>JPEG, PNG, WebP or PDF · Up to 10 MB</span></span><span class="picker-button" aria-hidden="true">Browse files <span>↗</span></span></label></div>
      <div id="receiptPreview" class="receipt-preview"></div>
      <p class="scan-notice">Clicking Scan sends this file to OpenAI to suggest receipt details. You can enter details manually instead. Canceling after submission may still use a scan allowance.</p>
      <div class="vault-actions"><button id="scanReceipt" class="add-button" type="button" disabled>Scan receipt</button><button id="stopScan" class="filter-button hidden" type="button">Cancel scan</button><button id="manualReceipt" class="filter-button" type="button">Enter manually</button></div>
      <p id="scanStatus" class="vault-status" role="status" aria-live="polite"></p>
      <div class="form-grid">
        <label>Merchant<input name="merchant" maxlength="200" required></label>
        <label>Items<textarea name="item" maxlength="200" rows="4" placeholder="One item per line" required></textarea><small>Put each purchased item on its own line.</small></label>
        <label>Final amount (USD)<input name="amount" type="number" min="0" max="9999999999.99" step="0.01" required></label>
        <label>Tax included in final amount (USD, optional)<input name="tax_amount" type="number" min="0" max="9999999999.99" step="0.01"><small>Leave blank if unknown. Enter 0 only when confirmed tax-free.</small></label>
        <label>Discounts / coupons saved (USD, optional)<input name="savings_amount" type="number" min="0" max="9999999999.99" step="0.01"><small>Use the receipt's stated savings; don't subtract this from the final amount again.</small></label>
        <label>Purchase date<input name="purchased_on" type="date" required></label>
        <label>Warranty end date (optional, entered by you)<input name="warranty_ends" type="date"></label>
      </div>
      <p id="moneyReview" class="money-review" aria-live="polite"></p>
      <label id="usdConfirmation" class="confirmation hidden"><input name="usd_confirmed" type="checkbox">I confirm the amount I entered is in USD.</label>
      <div class="vault-actions"><button id="saveReceipt" class="add-button" type="submit">Save to my vault →</button><button id="cancel" class="filter-button" type="button">Cancel</button></div>
    </form></div>`;
  const form = container.querySelector('form');
  const fields = Object.fromEntries(Array.from(form.elements).filter(element => element.name).map(element => [element.name, element]));
  const scanButton = form.querySelector('#scanReceipt'), saveButton = form.querySelector('#saveReceipt');
  const stopButton = form.querySelector('#stopScan'), scanStatus = form.querySelector('#scanStatus');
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
    for (const input of form.querySelectorAll('input, textarea')) input.disabled = saving || (scanning && input.name !== 'file');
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
    for (const name of ['merchant', 'item', 'amount', 'tax_amount', 'savings_amount', 'purchased_on', 'warranty_ends']) fields[name].value = '';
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
      reviewMoney();
      currencyConfirmation(draft.currency !== 'USD' || draft.warnings.some(w => ['non_usd', 'currency_unconfirmed'].includes(w)));
      const warnings = [...new Set(draft.warnings.map(w => warningText[w]).filter(Boolean))];
      scanStatus.textContent = `Review every suggested detail before saving. ${warnings.join(' ')} ${result.remaining} scans left today.`;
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
    if (!current() || scanning || saving || !file || !form.reportValidity()) return;
    if (needsUsd && !fields.usd_confirmed.checked) return;
    if (!fields.merchant.value.trim() || !fields.item.value.trim()) { setStatus('Enter a merchant and item summary.'); return; }
    const values = new FormData(form), selectedFile = file;
    saving = true; controls(); setStatus('Saving receipt…');
    let storage, path, uploaded = false, saved = false;
    try {
      const { data, error } = await db.auth.getSession();
      if (error || data.session?.user.id !== owner || !current()) throw new Error('Your account changed. Log in and try again.');
      const client = createSaveClient(data.session.access_token);
      storage = client.storage.from('receipts');
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[selectedFile.type];
      path = `${owner}/${crypto.randomUUID()}.${ext}`;
      const upload = await storage.upload(path, selectedFile, { contentType: selectedFile.type, upsert: false });
      if (upload.error) throw upload.error; uploaded = true;
      if (!current()) throw new Error('Saving was canceled because the account or view changed.');
      const insert = await client.from('receipts').insert({
        user_id: owner, merchant: values.get('merchant').trim(), item: values.get('item').trim(),
        amount: Number(values.get('amount')), purchased_on: values.get('purchased_on'),
        tax_amount: values.get('tax_amount') === '' ? null : values.get('tax_amount'),
        savings_amount: values.get('savings_amount') === '' ? null : values.get('savings_amount'),
        warranty_ends: values.get('warranty_ends') || null, file_path: path
      });
      if (insert.error) throw insert.error; saved = true;
      if (current()) { await onSaved(); setStatus('Receipt saved.'); }
    } catch (error) {
      let cleanupFailed = false;
      if (uploaded && !saved) { try { cleanupFailed = Boolean((await storage.remove([path])).error); } catch { cleanupFailed = true; } }
      if (current()) setStatus(cleanupFailed ? 'Receipt could not be saved and file cleanup failed. Please retry later.' : 'Receipt could not be saved. Your details are still here; please try again.');
    } finally { if (current()) { saving = false; controls(); } }
  };
  container.scrollIntoView({ behavior: 'smooth', block: 'start' });
  fields.file.focus({ preventScroll: true });
  return { destroy };
}
