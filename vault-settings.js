import { defaults, normalizePreferences, validatePreferences, validateCategory, fallbackCategories, blockLabels, defaultDashboard, avatarIcons, colors, applyAppearance, encodeAvatar } from './personalization.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options=(values,current)=>values.map(([value,label])=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(label)}</option>`).join('');
const iconOptions=current=>options(Object.entries(avatarIcons).map(([key,glyph])=>[key,`${glyph} ${key}`]),current);

export function createVaultSettings({db,getUser,createSaveClient,onChange,onMessage}) {
  let prefs=defaults(), categories=[], ready=false, epoch=0, dialog=null, draft=null, signedPhoto=null, signedPath=null, signedAt=0, photoBlob=null, photoUrl=null, previewVersion=0, busy=false, preparing=false, midnight;
  const systemMedia=matchMedia('(prefers-color-scheme: dark)');
  const current=(owner,version=epoch)=>getUser()?.id===owner&&epoch===version;
  const notify=()=>{applyAppearance(draft||prefs);onChange();};
  const message=text=>{const el=dialog?.querySelector('#settingsStatus');if(el)el.textContent=text;else onMessage(text);};
  async function writeClient(owner,version) {
    const {data,error}=await db.auth.getSession();
    if(error||data.session?.user.id!==owner||!current(owner,version))throw new Error('Your account changed. Reopen settings after signing in.');
    return createSaveClient(data.session.access_token);
  }
  async function photo(force=false) {
    const owner=getUser()?.id,version=epoch,path=prefs.avatar_path;
    if(prefs.avatar_kind!=='photo'||!path){signedPhoto=null;signedPath=null;return;}
    if(!force&&path===signedPath&&Date.now()-signedAt<45*60*1000)return;
    const {data,error}=await db.storage.from('avatars').createSignedUrl(path,3600);
    if(current(owner,version)&&prefs.avatar_path===path){signedPhoto=error?null:data?.signedUrl;signedPath=path;signedAt=Date.now();}
  }
  async function refresh() {
    const owner=getUser()?.id,version=epoch;if(!owner||dialog||busy)return;
    try {
      const init=await db.rpc('initialize_vault');if(init.error)throw init.error;
      const [p,c]=await Promise.all([db.from('vault_preferences').select('*').eq('user_id',owner).maybeSingle(),db.from('user_categories').select('*').eq('user_id',owner).order('name')]);
      if(!current(owner,version)||dialog)return;
      if(p.error||c.error||!p.data||!c.data)throw new Error('Settings unavailable');
      prefs=normalizePreferences(p.data,getUser());categories=c.data;ready=true;
      await photo();if(current(owner,version))notify();
    }catch{if(current(owner,version)){onMessage('Personalization could not load. Your receipts still work; reopen settings to retry.');}}
  }
  function reset() {
    epoch++;if(dialog){dialog.close();dialog.remove();dialog=null;}draft=null;busy=false;preparing=false;previewVersion++;
    if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;photoBlob=null;signedPhoto=signedPath=null;
    pendingCleanup=[];categories=[];ready=false;prefs=defaults(getUser()||{});applyAppearance(prefs);
  }
  function avatarHtml() {
    if(prefs.avatar_kind==='photo'&&signedPhoto)return `<img src="${esc(signedPhoto)}" alt="Your vault avatar">`;
    return esc(prefs.avatar_kind==='icon'?avatarIcons[prefs.avatar_icon]:prefs.initials);
  }
  function previewAvatar() {
    if(!dialog)return;
    const el=dialog.querySelector('#avatarPreview');el.replaceChildren();
    const src=draft.avatar_kind==='photo'?(photoUrl||signedPhoto):null;
    if(src){const image=document.createElement('img');image.src=src;image.alt='Avatar preview';el.append(image);}
    else el.textContent=draft.avatar_kind==='icon'?avatarIcons[draft.avatar_icon]:draft.initials;
    dialog.querySelector('#cropControls').hidden=!photoBlob;
  }
  function dashboardEditor() {
    const container=dialog.querySelector('#dashboardChoices');
    container.innerHTML=draft.dashboard.map((block,i)=>`<div class="dashboard-choice" data-block="${block.id}"><label><input type="checkbox" ${block.visible?'checked':''} data-visible="${block.id}">${blockLabels[block.id]}</label><div><button type="button" class="filter-button" data-move="${block.id}" data-direction="-1" aria-label="Move ${blockLabels[block.id]} up" ${i===0?'disabled':''}>↑</button><button type="button" class="filter-button" data-move="${block.id}" data-direction="1" aria-label="Move ${blockLabels[block.id]} down" ${i===8?'disabled':''}>↓</button></div></div>`).join('');
  }
  function categoryEditor() {
    const container=dialog.querySelector('#categoryChoices');
    container.innerHTML=categories.map(c=>`<div class="category-choice ${c.archived?'archived':''}" data-category="${esc(c.id)}"><label class="sr-only" for="cat-${esc(c.id)}">Category name</label><input id="cat-${esc(c.id)}" data-cat-name value="${esc(c.name)}" maxlength="40" required><select data-cat-color aria-label="Color for ${esc(c.name)}">${options(colors.map(c=>[c,c]),c.color)}</select><select data-cat-icon aria-label="Icon for ${esc(c.name)}">${iconOptions(c.icon)}</select><div class="category-actions"><button type="button" class="filter-button" data-cat-save="${esc(c.id)}">Save</button><button type="button" class="filter-button" data-cat-archive="${esc(c.id)}">${c.archived?'Restore':'Archive'}</button></div>${c.archived?'<small>Archived · kept on saved receipts</small>':''}</div>`).join('');
    container.querySelectorAll('input,select,button').forEach(el=>el.disabled=busy||!ready);
  }
  function locks(value) {
    busy=value;
    if(dialog){dialog.querySelectorAll('button,input,select').forEach(el=>el.disabled=value);dialog.setAttribute('aria-busy',String(value));if(!value){dashboardEditor();categoryEditor();dialog.querySelector('#saveSettings').disabled=preparing||!ready;}}
  }
  function close() {
    if(busy)return;
    previewVersion++;preparing=false;dialog.close();dialog.remove();dialog=null;draft=null;
    if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;photoBlob=null;applyAppearance(prefs);
    document.querySelector('#personalize')?.focus();
  }
  async function preparePhoto(file) {
    const version=++previewVersion,owner=getUser()?.id;
    preparing=true;dialog.querySelector('#saveSettings').disabled=true;
    try {
      const zoom=Number(dialog.querySelector('#cropZoom').value),x=Number(dialog.querySelector('#cropX').value),y=Number(dialog.querySelector('#cropY').value);
      const blob=await encodeAvatar(file,{zoom,x,y});
      if(version!==previewVersion||!dialog||getUser()?.id!==owner)return;
      if(photoUrl)URL.revokeObjectURL(photoUrl);photoBlob=blob;photoUrl=URL.createObjectURL(blob);draft.avatar_kind='photo';
      dialog.querySelector('[name=avatar_kind]').value='photo';previewAvatar();message('Photo prepared. Save changes to upload it privately.');
    }catch(error){if(version===previewVersion&&dialog)message(error.message);}
    finally{if(version===previewVersion&&dialog){preparing=false;dialog.querySelector('#saveSettings').disabled=busy||!ready;}}
  }
  async function save() {
    if(busy||preparing||!ready)return;
    const owner=getUser()?.id,version=epoch;
    let values;
    try{values=validatePreferences(draft);if(values.avatar_kind==='photo'&&!photoBlob&&!values.avatar_path)throw new Error('Choose and crop a photo first.');}catch(error){message(error.message);return;}
    locks(true);message('Saving your preferences…');let client,newPath=null,committed=false;
    try {
      client=await writeClient(owner,version);
      const oldPath=prefs.avatar_path;
      if(values.avatar_kind==='photo'&&photoBlob){
        newPath=`${owner}/${crypto.randomUUID()}.webp`;
        const uploaded=await client.storage.from('avatars').upload(newPath,photoBlob,{contentType:'image/webp',upsert:false});if(uploaded.error)throw new Error('Photo upload failed. Please try again.');
        values.avatar_path=newPath;
      }else if(values.avatar_kind!=='photo')values.avatar_path=null;
      if(!current(owner,version))throw new Error('Your account changed.');
      const {user_id,revision,updated_at,...changes}=values;
      const result=await client.from('vault_preferences').update(changes).eq('user_id',owner).eq('revision',revision).select('*');
      if(result.error)throw new Error('Settings could not be saved. Your changes are still here.');
      if(result.data?.length!==1)throw new Error('Settings changed on another device. Cancel and reopen to load the latest version.');
      committed=true;
      let cleanupError=false;
      if(oldPath&&oldPath!==values.avatar_path){try{cleanupError=Boolean((await client.storage.from('avatars').remove([oldPath])).error);}catch{cleanupError=true;}}
      if(!current(owner,version))return;
      prefs=normalizePreferences(result.data[0],getUser());
      await photo(true);if(!current(owner,version))return;
      locks(false);close();notify();onMessage(cleanupError?'Settings saved. The previous photo could not be removed; reopen settings to retry cleanup.':'Your vault settings are saved.');
      if(cleanupError)pendingCleanup.push(oldPath);
    }catch(error){
      let cleanupError=false;
      if(newPath&&!committed&&client){try{cleanupError=Boolean((await client.storage.from('avatars').remove([newPath])).error);}catch{cleanupError=true;}}
      if(current(owner,version)){if(cleanupError)pendingCleanup.push(newPath);message(error.message+(cleanupError?' Photo cleanup failed; reopen settings to retry.':''));}
    }finally{if(current(owner,version))locks(false);}
  }
  let pendingCleanup=[];
  async function retryCleanup() {
    if(!pendingCleanup.length)return;
    const owner=getUser()?.id,version=epoch;
    try{const client=await writeClient(owner,version);const paths=pendingCleanup.filter(path=>path.startsWith(owner+'/')&&path!==prefs.avatar_path);const result=await client.storage.from('avatars').remove(paths);if(current(owner,version)&&!result.error)pendingCleanup=[];}catch{/* retry on next settings visit */}
  }
  async function changeCategory(id,archive=false) {
    if(busy||!ready)return;
    const owner=getUser()?.id,version=epoch,row=id?dialog.querySelector(`[data-category="${CSS.escape(id)}"]`):dialog.querySelector('#newCategory');
    const existing=categories.find(c=>c.id===id);let values;
    try {
      values=archive?{archived:!existing.archived}:validateCategory({name:row.querySelector('[data-cat-name]').value,color:row.querySelector('[data-cat-color]').value,icon:row.querySelector('[data-cat-icon]').value});
    }catch(error){message(error.message);return;}
    locks(true);message('Saving category…');
    try {
      const client=await writeClient(owner,version);
      const result=id?await client.from('user_categories').update(values).eq('id',id).eq('user_id',owner).select('*'):await client.from('user_categories').insert({...values,user_id:owner}).select('*');
      if(result.error||result.data?.length!==1)throw new Error(result.error?.code==='23505'?'That category name is already used, including archived categories.':'Category could not be saved. Use a unique name and at most 50 active categories.');
      if(!current(owner,version))return;
      if(id)categories=categories.map(c=>c.id===id?result.data[0]:c);else categories.push(result.data[0]);
      categories.sort((a,b)=>a.name.localeCompare(b.name));categoryEditor();onChange();message('Category saved.');
      if(!id)row.querySelector('[data-cat-name]').value='';
    }catch(error){if(current(owner,version))message(error.message);}
    finally{if(current(owner,version))locks(false);}
  }
  async function open() {
    if(dialog||!getUser())return;
    const owner=getUser().id,version=epoch;
    await refresh();if(!current(owner,version)||dialog)return;
    draft=structuredClone(prefs);photoBlob=null;
    dialog=document.createElement('dialog');dialog.className='settings-drawer';dialog.setAttribute('aria-labelledby','settingsTitle');
    dialog.innerHTML=`<div class="settings-header"><div><div class="eyebrow">YOUR SETTINGS</div><h2 id="settingsTitle">Personalize your vault</h2></div><button type="button" class="filter-button" id="closeSettings" aria-label="Close settings">✕</button></div><p class="settings-intro">Choose a section to update your vault. Category changes save individually.</p><nav class="settings-links" role="tablist" aria-label="Settings sections">${['Profile','Appearance','Dashboard','Categories','Reminders'].map((name,index)=>`<button type="button" role="tab" id="settingsTab${name}" aria-controls="settings${name}" aria-selected="${index===0}" tabindex="${index===0?'0':'-1'}" data-settings-tab="${name}">${name}</button>`).join('')}</nav><div class="settings-body">
      <section id="settingsProfile" role="tabpanel" aria-labelledby="settingsTabProfile" tabindex="0"><h3>Profile</h3><label>Vault name<input name="vault_name" maxlength="40" value="${esc(draft.vault_name)}" required></label><div class="settings-profile"><div id="avatarPreview" class="avatar avatar-preview"></div><label>Avatar<select name="avatar_kind">${options([['initials','Initials'],['icon','Preset icon'],['photo','Private photo']],draft.avatar_kind)}</select></label></div><div class="settings-grid"><label>Initials<input name="initials" maxlength="3" value="${esc(draft.initials)}" required></label><label>Preset icon<select name="avatar_icon">${iconOptions(draft.avatar_icon)}</select></label></div><label>Choose photo<input id="avatarFile" type="file" accept="image/jpeg,image/png,image/webp"></label><p class="money-review">JPEG, PNG, or WebP · up to 5 MB. Only the cropped photo is uploaded.</p><div id="cropControls" hidden><p class="money-review">Use these sliders to crop your photo. Arrow keys adjust each slider.</p><label>Zoom<input id="cropZoom" type="range" min="1" max="3" step="0.05" value="1"></label><label>Horizontal position<input id="cropX" type="range" min="0" max="100" value="50"></label><label>Vertical position<input id="cropY" type="range" min="0" max="100" value="50"></label></div><button id="removePhoto" type="button" class="filter-button">Remove photo / use initials</button></section>
      <section id="settingsAppearance" role="tabpanel" aria-labelledby="settingsTabAppearance" tabindex="0"><h3>Appearance</h3><div class="theme-swatches" aria-hidden="true"><span data-color="violet"></span><span data-color="forest"></span><span data-color="navy"></span><span data-color="neutral"></span></div><div class="settings-grid"><label>Theme<select name="accent">${options([['violet','Violet'],['forest','Forest green'],['navy','Navy'],['neutral','Warm neutral']],draft.accent)}</select></label><label>Display mode<select name="theme_mode">${options([['system','Follow device'],['light','Light'],['dark','Dark']],draft.theme_mode)}</select></label></div><p class="money-review">Appearance previews immediately. Cancel restores your saved theme.</p></section>
      <section id="settingsDashboard" role="tabpanel" aria-labelledby="settingsTabDashboard" tabindex="0"><h3>Dashboard</h3><p class="money-review">Choose what appears on Overview and change the order.</p><div id="dashboardChoices"></div><button type="button" class="filter-button" id="resetDashboard">Reset dashboard</button></section>
      <section id="settingsCategories" role="tabpanel" aria-labelledby="settingsTabCategories" tabindex="0"><h3>Categories</h3><p class="money-review">Archive categories to hide them from new selections. Saved receipts keep their category.</p><div id="categoryChoices"></div><div id="newCategory" class="category-choice"><input data-cat-name maxlength="40" placeholder="New category name" aria-label="New category name"><select data-cat-color aria-label="New category color">${options(colors.map(c=>[c,c]),'violet')}</select><select data-cat-icon aria-label="New category icon">${iconOptions('spark')}</select><button id="createCategory" type="button" class="filter-button">Add category</button></div></section>
      <section id="settingsReminders" role="tabpanel" aria-labelledby="settingsTabReminders" tabindex="0"><h3>Reminders</h3><div class="settings-grid"><label>Show return deadlines within<select name="return_days">${options([3,7,14,30].map(n=>[n,`${n} days`]),draft.return_days)}</select></label><label>Show warranty deadlines within<select name="warranty_days">${options([3,7,14,30].map(n=>[n,`${n} days`]),draft.warranty_days)}</select></label></div><p class="money-review">In-app reminders use only dates you have confirmed.</p></section></div><div class="settings-footer"><p id="settingsStatus" role="status" aria-live="polite">${ready?'':'Settings could not load. Close and reopen to retry.'}</p><div class="vault-actions"><button id="saveSettings" class="add-button" type="button" ${ready?'':'disabled'}>Save changes</button><button id="cancelSettings" class="filter-button" type="button">Cancel</button></div></div>`;
    document.body.append(dialog);dashboardEditor();categoryEditor();previewAvatar();
    const tabNames=['Profile','Appearance','Dashboard','Categories','Reminders'];
    function selectTab(name,focus=false){
      for(const sectionName of tabNames){
        const active=sectionName===name,tab=dialog.querySelector(`[data-settings-tab="${sectionName}"]`),section=dialog.querySelector(`#settings${sectionName}`);
        tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;section.hidden=!active;
      }
      if(focus)dialog.querySelector(`[data-settings-tab="${name}"]`).focus();
    }
    dialog.querySelector('.settings-links').onclick=e=>{const tab=e.target.closest('[data-settings-tab]');if(tab)selectTab(tab.dataset.settingsTab);};
    dialog.querySelector('.settings-links').onkeydown=e=>{
      const current=tabNames.indexOf(dialog.querySelector('[role=tab][aria-selected=true]').dataset.settingsTab);
      const next=e.key==='ArrowRight'?(current+1)%tabNames.length:e.key==='ArrowLeft'?(current+tabNames.length-1)%tabNames.length:e.key==='Home'?0:e.key==='End'?tabNames.length-1:-1;
      if(next>=0){e.preventDefault();selectTab(tabNames[next],true);}
    };
    selectTab('Profile');dialog.showModal();
    dialog.querySelector('#closeSettings').onclick=dialog.querySelector('#cancelSettings').onclick=close;
    dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
    dialog.querySelector('#saveSettings').onclick=save;
    for(const input of dialog.querySelectorAll('[name]'))input.addEventListener('input',()=>{draft[input.name]=['return_days','warranty_days'].includes(input.name)?Number(input.value):input.value;applyAppearance(draft);previewAvatar();});
    dialog.querySelector('#resetDashboard').onclick=()=>{draft.dashboard=defaultDashboard();dashboardEditor();};
    dialog.querySelector('#dashboardChoices').onclick=e=>{const button=e.target.closest('[data-move]');if(!button)return;const index=draft.dashboard.findIndex(b=>b.id===button.dataset.move),next=index+Number(button.dataset.direction);if(next<0||next>8)return;[draft.dashboard[index],draft.dashboard[next]]=[draft.dashboard[next],draft.dashboard[index]];dashboardEditor();dialog.querySelector(`[data-move="${button.dataset.move}"][data-direction="${button.dataset.direction}"]`).focus();};
    dialog.querySelector('#dashboardChoices').onchange=e=>{const block=draft.dashboard.find(b=>b.id===e.target.dataset.visible);if(block)block.visible=e.target.checked;};
    dialog.querySelector('#avatarFile').onchange=e=>{const file=e.target.files[0];if(file){dialog.querySelector('#cropZoom').value=1;dialog.querySelector('#cropX').value=dialog.querySelector('#cropY').value=50;preparePhoto(file);}};
    dialog.querySelectorAll('#cropControls input').forEach(input=>input.oninput=()=>{const file=dialog.querySelector('#avatarFile').files[0];if(file)preparePhoto(file);});
    dialog.querySelector('#removePhoto').onclick=()=>{previewVersion++;preparing=false;dialog.querySelector('#saveSettings').disabled=busy||!ready;draft.avatar_kind='initials';draft.avatar_path=null;photoBlob=null;if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;dialog.querySelector('[name=avatar_kind]').value='initials';dialog.querySelector('#avatarFile').value='';previewAvatar();};
    dialog.querySelector('#createCategory').onclick=()=>changeCategory(null);
    dialog.querySelector('#categoryChoices').onclick=e=>{const save=e.target.closest('[data-cat-save]'),archive=e.target.closest('[data-cat-archive]');if(save||archive)changeCategory((save||archive).dataset[save?'catSave':'catArchive'],Boolean(archive));};
    await retryCleanup();
  }
  systemMedia.addEventListener('change',()=>applyAppearance(draft||prefs));
  window.addEventListener('focus',()=>{if(getUser())refresh();});
  function scheduleMidnight(){clearTimeout(midnight);const next=new Date();next.setHours(24,0,0,50);midnight=setTimeout(()=>{if(getUser())onChange();scheduleMidnight();},next-Date.now());}
  applyAppearance(prefs);
  scheduleMidnight();setInterval(()=>{if(getUser()&&!dialog)photo().then(()=>onChange());},45*60*1000);
  return {open,refresh,reset,avatarHtml,get preferences(){return prefs;},get categories(){return ready?categories:fallbackCategories();},get ready(){return ready;}};
}
