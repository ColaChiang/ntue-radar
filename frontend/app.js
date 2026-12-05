import {api} from './api.js';
const app=document.querySelector('#app'),modal=document.querySelector('#modal'),form=document.querySelector('#form');
let state={courses:[],reviews:[],questions:[]},query='',error='';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>v?new Date(v).toLocaleDateString('zh-TW'):'';
const route=()=>location.hash.slice(1)||'questions';
const reviews=c=>state.reviews.filter(r=>r.course_id===c.id);
const course=id=>state.courses.find(c=>c.id===id);
const matching=v=>String(v??'').toLowerCase().includes(query.toLowerCase());
function metrics(r){return '<div class="metrics">'+[['涼度',r.cool],['甜度',r.sweet]].filter(x=>x[1]!=null).map(([k,v])=>'<span>'+k+' '+ '🌕'.repeat(v)+'🌑'.repeat(5-v)+'</span>').join('')+(r.grade?'<span>成績 '+esc(r.grade)+'</span>':'')+'</div>'}
function review(r,number){return '<details class="review"><summary><small>'+(number?'B'+number+' · ':'')+esc(r.year||date(r.created_at))+'</small>'+metrics(r)+(r.content?'<p class="excerpt">'+esc(r.content)+'</p>':'')+'</summary>'+(r.content?'<p class="content">'+esc(r.content)+'</p>':'')+(r.source_url&&/^https?:\/\//i.test(r.source_url)?'<a href="'+esc(r.source_url)+'" target="_blank" rel="noopener noreferrer">參考資料 ↗</a>':'')+'</details>'}
function empty(title,desc,action,label){return '<div class="empty"><h2>'+title+'</h2><p>'+desc+'</p>'+(action?'<button class="primary" data-action="'+action+'">'+label+'</button>':'')+'</div>'}
function card(c){return '<a class="card" href="#course/'+encodeURIComponent(c.id)+'"><h3>'+esc(c.name)+'</h3><p class="muted">'+esc(c.teacher||'')+'</p><small>'+reviews(c).length+' 則心得　↗</small></a>'}
function heading(title,placeholder){return '<div class="heading"><h1>'+title+'</h1>'+(placeholder?'<input class="search" id="search" aria-label="搜尋" placeholder="'+placeholder+'" value="'+esc(query)+'">':'')+'</div>'}
function render(keepFocus=false){
 const [page,id]=route().split('/');
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+(page==='course'?'courses':page==='question'?'questions':page)));
 if(error){app.innerHTML=empty('無法連接資料庫',esc(error),'retry','重新載入');return}
 if(page==='courses'){
 const cs=state.courses.filter(c=>matching(c.name+' '+c.teacher)||reviews(c).some(r=>matching(r.content)));
 app.innerHTML=heading('課程心得','搜尋課程、老師或心得')+'<div class="stats"><span><b>'+state.courses.length+'</b>門課程</span><span><b>'+state.reviews.length+'</b>則心得</span></div>'+(cs.length?'<div class="grid">'+cs.map(card).join('')+'</div>':empty(query?'沒有符合的課程':'目前尚無課程心得',query?'試試其他關鍵字。':'歡迎分享第一篇修課心得。',query?'':'share','分享心得'));
 }else if(page==='teachers'){
 const names=[...new Set(state.courses.map(c=>c.teacher).filter(Boolean))].filter(matching).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
 app.innerHTML=heading('教師索引','搜尋教師姓名')+(names.length?'<div class="grid">'+names.map(n=>'<section class="panel"><h3>'+esc(n)+'</h3>'+state.courses.filter(c=>c.teacher===n).map(c=>'<p><a href="#course/'+encodeURIComponent(c.id)+'">'+esc(c.name)+' · '+reviews(c).length+' 則</a></p>').join('')+'</section>').join('')+'</div>':empty('目前沒有符合的教師','教師索引將隨心得資料建立。'));
 }else if(page==='course'){
 const c=course(id);if(!c){app.innerHTML=empty('找不到課程','請返回課程列表。');return}
 app.innerHTML='<a class="back" href="#courses">← 課程心得</a><div class="heading"><div><h1>'+esc(c.name)+'</h1><p class="muted">'+esc(c.teacher)+'</p></div><button class="primary" data-action="share-course">＋ 分享心得</button></div><h2 class="section">'+reviews(c).length+' 則心得</h2><div class="stack">'+reviews(c).map(r=>review(r)).join('')+'</div>';
 }else if(page==='questions'){
 const qs=state.questions.filter(q=>matching(q.title+' '+q.content));
 app.innerHTML=heading('最新消息（請益）','搜尋問題')+(qs.length?'<div class="stack">'+qs.map(q=>'<a class="post" href="#question/'+encodeURIComponent(q.id)+'"><small>'+date(q.created_at)+'</small><h2>'+esc(q.title)+'</h2><p class="excerpt">'+esc(q.content)+'</p><small>'+state.reviews.filter(r=>r.question_id===q.id).length+' 則留言</small></a>').join('')+'</div>':empty('目前尚無請益貼文','有選課問題嗎？','ask','請益!!'));
 }else if(page==='question'){
 const q=state.questions.find(q=>q.id===id);if(!q){app.innerHTML=empty('找不到貼文','請返回最新消息。');return}
 const rs=state.reviews.filter(r=>r.question_id===id);
 app.innerHTML='<a class="back" href="#questions">← 最新消息（請益）</a><article class="panel"><small>'+date(q.created_at)+'</small><h1>'+esc(q.title)+'</h1><p class="content">'+esc(q.content)+'</p></article><div class="heading section"><h2>'+rs.length+' 則留言</h2><button class="primary" data-action="reply">留言</button></div><div class="stack">'+rs.map((r,i)=>'<div><a href="#course/'+encodeURIComponent(r.course_id)+'">'+esc(course(r.course_id)?.name)+' '+esc(course(r.course_id)?.teacher)+'</a>'+review(r,i+1)+'</div>').join('')+'</div>';
 }else {location.hash='questions';return}
 if(keepFocus){const s=document.querySelector('#search');if(s){s.focus();s.setSelectionRange(query.length,query.length)}}
}
async function load(){try{const data=await api.state();if(!data||!['courses','reviews','questions'].every(k=>Array.isArray(data[k])))throw new Error('資料格式錯誤，請稍後再試。');state=data;error=''}catch(e){error=e.message}render()}
const field=(label,name,type='text',required=false,value='')=>'<label class="field">'+label+'<input name="'+name+'" type="'+type+'" '+(required?'required':'')+' value="'+esc(value)+'" maxlength="'+(type==='url'?2048:160)+'"></label>';
const rating=(label,name)=>'<label class="field">'+label+'<select name="'+name+'"><option value="">不提供</option>'+[1,2,3,4,5].map(n=>'<option value="'+n+'">'+ '🌕'.repeat(n)+'🌑'.repeat(5-n)+'</option>').join('')+'</select></label>';
function openForm(kind,c){document.querySelector('#modalTitle').textContent=kind==='ask'?'請益!!':kind==='reply'?'留言並收錄心得':'分享心得';form.innerHTML=kind==='ask'?field('標題','title','text',true)+'<label class="field">問題內容<textarea name="content" maxlength="10000"></textarea></label>':'<div class="formgrid">'+field('課程名稱','name','text',true,c?.name)+field('授課教師（選填）','teacher','text',false,c?.teacher)+'</div><label class="field">'+(kind==='reply'?'留言內容（同時公開為課程心得）':'修課心得')+'<textarea name="content" maxlength="10000" '+(kind==='reply'?'required':'')+'></textarea></label><div class="formgrid">'+field('修課學期（選填）','year')+rating('涼度（選填）','cool')+rating('甜度（選填）','sweet')+'<label class="field">成績區間（選填）<select name="grade"><option value="">不提供</option>'+['0–59','60–69','70–79','80–84','85–89','90–95','96–100'].map(g=>'<option>'+g+'</option>').join('')+'</select></label></div>'+field('參考資料（選填）','source_url','url');
 form.innerHTML+='<p class="muted">投稿內容可能立即公開。請勿公開他人私人資料、未經查證的指控或未授權內容。</p><p class="error" role="alert"></p><button class="primary" type="submit">送出</button>';form.dataset.kind=kind;modal.showModal()}
document.querySelector('#share').onclick=()=>openForm('share');
document.querySelector('#ask').onclick=()=>openForm('ask');
document.querySelector('#close').onclick=()=>modal.close();
app.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;render(true)}});
app.addEventListener('click',e=>{const a=e.target.closest('[data-action]')?.dataset.action;if(a==='share'||a==='ask'||a==='reply')openForm(a);else if(a==='share-course')openForm('share',course(route().split('/')[1]));else if(a==='retry')load()});
form.addEventListener('submit',async e=>{e.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;const body=Object.fromEntries(new FormData(form));for(const k of Object.keys(body))if(body[k]==='')body[k]=null;for(const k of ['cool','sweet'])if(body[k]!=null)body[k]=Number(body[k]);try{const kind=form.dataset.kind;const result=kind==='ask'?await api.question(body):kind==='reply'?await api.reply(route().split('/')[1],body):await api.review(body);modal.close();if(result.status==='pending'){alert('已送出，等待審核後公開。');await load();return}await load();if(kind==='ask')location.hash='question/'+result.id;else if(kind==='share')location.hash='course/'+result.course_id}catch(err){form.querySelector('.error').textContent=err.message}finally{btn.disabled=false}});
window.addEventListener('hashchange',()=>{query='';render();window.scrollTo(0,0)});
load();