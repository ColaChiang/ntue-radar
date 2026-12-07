
let saved=null, loaded=false, fetching=null, editEnabled=false;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const imageSrc=s=>/^\/assets\/developer-(code|spirit|hero)\.webp$/.test(s)||/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(s)?s:'';
function inline(s){
  return s.split(/(https?:\/\/[^\s<>"']+)/g).map((x,i)=>i%2?'<a href="'+escape(x)+'" target="_blank" rel="noopener noreferrer">'+escape(x)+'</a>':escape(x)).join('');
}
function article(content,images){
  const intro="這裡是國立臺北教育大學非官方的選課心得分享平台。歡迎大家來查課程心得、教師評價、通識課推薦、涼度、甜度與推薦程度，希望大家可以踴躍分享心得，祝福大家學業順利！(此段官腔說明是為了增加Google觸及機會:))";
  const lines=content.split(/\r?\n/).filter(s=>s.trim()).map(line=>line.trim()==="這裡是國立臺北教育大學非官方的選課心得分享平台。歡迎大家來查課程心得、教師評價、通識課推薦、涼度、甜度與推薦程度，希望大家可以踴躍分享心得，祝福大家學業順利！"?intro:line);
  if(!lines.some(line=>line.trim()===intro)){
    const firstBody=lines.findIndex(line=>!/^##\s+/.test(line));
    lines.splice(firstBody===-1?lines.length:firstBody,0,intro);
  }
  return lines.map(line=>{
    const h=line.match(/^(#{2,3})\s+(.+)$/);
    if(h)return '<h'+h[1].length+(h[1].length===2?' class="developer-note-greeting"':'')+'>'+inline(h[2])+'</h'+h[1].length+'>';
    const m=line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if(m){const src=imageSrc(images[m[2]]||m[2]);return src?'<figure class="developer-note-meme"><img src="'+escape(src)+'" alt="'+escape(m[1])+'" loading="lazy" decoding="async"></figure>':'<p class="muted">圖片無法顯示：'+escape(m[1])+'</p>'}
    return '<p>'+inline(line)+'</p>';
  }).join('');
}
export function renderNote(root,fallback){
  const data=saved||{content:fallback,images:{}};
  root.innerHTML='<div class="reading-wrap developer-notes"><div class="heading"><h1>關於NTUE+</h1>'+(editEnabled?'<button type="button" class="btn small" id="developer-note-edit">編輯</button>':'')+'</div><div class="muted smalltext" style="margin-bottom:12px;line-height:1.6"><div>#ntue #NTUE #NTUE+ #國北 #國北教大 #國北好課 #課程查詢 #國北涼課推薦 #國北老師評價 #國北課程評價 #國北通識課推薦 #國北通識課評價 #國北選課 #國北選課沒地雷 #國北選課沒地雷Plus</div></div><article class="panel developer-note"><div class="developer-note-body">'+article(data.content,data.images||{})+'</div></article></div>';
  const editButton=root.querySelector('#developer-note-edit');if(editButton)editButton.onclick=()=>editNote(root,fallback);
}
export async function loadNote(root,fallback){
  if(loaded||fetching)return;
  fetching=(async()=>{try{const r=await fetch('/api/developer-note',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const d=await r.json();saved=d.content?d:null;editEnabled=d.edit_enabled===true;loaded=true;if(root.querySelector('.developer-notes')&&!root.querySelector('#developer-note-form'))renderNote(root,fallback)}catch{}finally{fetching=null}})();
  return fetching;
}
export async function editNote(root,fallback){
  await loadNote(root,fallback);
  if(!loaded){alert('暫時無法讀取小記，請稍後再試。');return}
  if(!root.querySelector('.developer-notes')||!editEnabled)return;
  const data=saved||{content:fallback,images:{}};
  let images={...(data.images||{})};
  root.innerHTML='<div class="reading-wrap developer-notes"><div class="heading"><h1>編輯關於NTUE+</h1></div><section class="panel developer-note"><form id="developer-note-form"><label for="note-content">文章內容（支援 ##、### 標題及圖片標記）</label><textarea id="note-content" class="field note-editor-text" rows="23" maxlength="25000" required></textarea><p class="muted smalltext">將游標放在想插入圖片的位置，再選擇圖片。原本圖片標記可自由移動或刪除。</p><label class="btn note-upload">插入圖片<input id="note-image" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><div class="error" role="alert"></div><div class="note-actions"><button type="button" class="btn" id="note-cancel">取消</button><button type="button" class="btn" id="note-preview">預覽</button><button class="btn primary" type="submit">儲存並發布</button></div></form><div id="note-preview-body" class="developer-note-body" hidden></div></section></div>';
  const form=root.querySelector('#developer-note-form'),input=form.querySelector('#note-content'),error=form.querySelector('.error'),upload=form.querySelector('#note-image'),preview=root.querySelector('#note-preview-body');
  input.value=data.content;
  root.querySelector('#note-cancel').onclick=()=>renderNote(root,fallback);
  root.querySelector('#note-preview').onclick=()=>{preview.hidden=!preview.hidden;if(!preview.hidden)preview.innerHTML=article(input.value,images)};
  upload.onchange=async()=>{
    const f=upload.files[0];if(!f)return;
    error.textContent='';
    try{
      if(f.size>10000000)throw Error('圖片需小於 10 MB。');
      const img=await createImageBitmap(f);const scale=Math.min(1,800/img.width,800/img.height);const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();
      const encoded=canvas.toDataURL('image/webp',.8);if(!imageSrc(encoded)||encoded.length>400000)throw Error('圖片太大，請先縮小。');
      const id='image-'+crypto.randomUUID();images[id]=encoded;
      input.setRangeText('\n!['+f.name.replace(/[\[\]\r\n]/g,'')+']('+id+')\n',input.selectionStart,input.selectionEnd,'end');input.focus();
    }catch(e){error.textContent=e.message||'圖片讀取失敗。'}finally{upload.value=''}
  };
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();error.textContent='';const button=form.querySelector('[type=submit]');button.disabled=true;
    try{
      const content=input.value.trim();const used={};for(const match of content.matchAll(/^!\[[^\]]*\]\((image-[a-f0-9-]+)\)\s*$/gm)){if(images[match[1]])used[match[1]]=images[match[1]]}
      const response=await fetch('/api/developer-note',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({content,images:used}),signal:AbortSignal.timeout(20000)});
      const result=await response.json();if(!response.ok)throw Error(typeof result.detail==='string'?result.detail:'無法儲存，請檢查內容與圖片大小。');saved=result;editEnabled=result.edit_enabled===true;loaded=true;renderNote(root,fallback);
    }catch(e){error.textContent=e.message||'儲存失敗。'}finally{button.disabled=false}
  };
}
