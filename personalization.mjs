import { categories, deadlines } from './receipt-details.mjs';

export const blockLabels = {
  receipts: 'Receipts saved', spent: 'Total spending', deadlines: 'Upcoming deadlines',
  tax: 'Tax recorded', savings: 'Savings recorded', month: 'This month’s spending',
  monthly: 'Monthly spending table', reminders: 'Reminders', latest: 'Latest receipts'
};
export const colors = ['violet','forest','navy','neutral','rose','amber'];
export const avatarIcons = {spark:'✦',leaf:'♧',heart:'♡',star:'☆',home:'⌂',bag:'▣',book:'▤',coffee:'☕',gift:'◇',music:'♫',health:'✚',travel:'➤'};
export const defaultDashboard = () => Object.keys(blockLabels).map(id=>({id,visible:true}));
export function defaults(user={}) {
  return {user_id:user.id,vault_name:'My personal vault',avatar_kind:'initials',initials:user.email?.slice(0,2).toUpperCase()||'V',avatar_icon:'spark',avatar_path:null,accent:'violet',theme_mode:'system',dashboard:defaultDashboard(),return_days:30,warranty_days:30,revision:0};
}
export function normalizePreferences(value,user) {
  const fallback=defaults(user);
  if(!value||value.user_id!==user?.id)return fallback;
  return {...fallback,...value,dashboard:validDashboard(value.dashboard)?value.dashboard:defaultDashboard()};
}
export function validDashboard(blocks) {
  return Array.isArray(blocks)&&blocks.length===9&&new Set(blocks.map(b=>b?.id)).size===9&&blocks.every(b=>Object.hasOwn(blockLabels,b?.id)&&typeof b.visible==='boolean');
}
export function validatePreferences(value) {
  if(typeof value.vault_name!=='string'||!value.vault_name.trim()||value.vault_name.trim().length>40)throw new Error('Use a vault name of 1–40 characters.');
  if(typeof value.initials!=='string'||![...value.initials.trim()].length||[...value.initials.trim()].length>3)throw new Error('Use 1–3 initials.');
  if(!['initials','icon','photo'].includes(value.avatar_kind)||!Object.hasOwn(avatarIcons,value.avatar_icon))throw new Error('Choose an avatar.');
  if(!['violet','forest','navy','neutral'].includes(value.accent)||!['system','light','dark'].includes(value.theme_mode))throw new Error('Choose a supported appearance.');
  if(!validDashboard(value.dashboard))throw new Error('Reset the dashboard layout and try again.');
  if(![3,7,14,30].includes(value.return_days)||![3,7,14,30].includes(value.warranty_days))throw new Error('Choose a reminder window.');
  return {...value,vault_name:value.vault_name.trim(),initials:value.initials.trim()};
}
export function validateCategory(value) {
  const name=String(value.name||'').trim();
  if(!name||name.length>40)throw new Error('Use a category name of 1–40 characters.');
  if(!colors.includes(value.color)||!Object.hasOwn(avatarIcons,value.icon))throw new Error('Choose a preset color and icon.');
  return {...value,name};
}
export function fallbackCategories() {return categories.map((name,i)=>({id:name,name,builtin_key:name,color:colors[i%colors.length],icon:Object.keys(avatarIcons)[i],archived:false,legacy:true}));}
export function suggestedCategory(rows,key) {return rows.find(c=>c.builtin_key===key&&!c.archived)||null;}
export function upcomingDeadlines(records,prefs,today) {return deadlines(records,today).filter(e=>e.days>=0&&e.days<=(e.label==='Return'?prefs.return_days:prefs.warranty_days));}
export function applyAppearance(prefs) {
  document.documentElement.dataset.accent=prefs.accent;
  const dark=prefs.theme_mode==='dark'||(prefs.theme_mode==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.mode=dark?'dark':'light';
}
export async function encodeAvatar(file,{zoom=1,x=50,y=50}={}) {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>5*1024*1024)throw new Error('Choose a JPEG, PNG, or WebP photo up to 5 MB.');
  const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  try {
    if(bitmap.width*bitmap.height>20000000)throw new Error('Choose a photo smaller than 20 megapixels.');
    const side=Math.min(bitmap.width,bitmap.height)/zoom;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
    canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)*x/100,(bitmap.height-side)*y/100,side,side,0,0,512,512);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.85));
    if(!blob||blob.type!=='image/webp'||blob.size>524288)throw new Error('Photo could not be prepared. Try a simpler or smaller image.');
    return blob;
  }finally{bitmap.close();}
}
