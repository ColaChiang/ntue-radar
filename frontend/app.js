import {api} from './api.js?v=edit3';
import {createCourseAutocomplete,teacherDisplay} from './autocomplete.js?v=teacher5';
'use strict';
const $=id=>document.getElementById(id), root=$('main');
const grades=['0–59','60–69','70–79','80–84','85–89','90–95','96–100'];
let db={courses:[],questions:[],reviews:[],comments:[]}, online=false, loadError='', nav='questions',current=null,query='',sort='count',toastTimer,threadExpanded=false,teacherBack=null;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeurl=v=>{try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)?u.href:''}catch{return ''}};
const fmtDate=v=>v?new Date(v).toLocaleDateString('zh-TW',{timeZone:'Asia/Taipei'}):'', norm=v=>String(v??'').trim().toLowerCase();
const reviewDate=r=>String(r.year??'').trim()||fmtDate(r.created_at);
const courseById=x=>db.courses.find(c=>c.id===x), questionById=x=>db.questions.find(q=>q.id===x), reviewById=x=>db.reviews.find(r=>r.id===x)||(db.comments||[]).find(r=>r.id===x&&!r.question_id&&linkedNames(r).length);
const reviewsFor=x=>db.reviews.filter(r=>r.course_id===x), answersFor=x=>[...db.reviews,...(db.comments||[])].filter(r=>r.question_id===x);
const ordered=xs=>[...xs].sort((a,b)=>(b.created_at||'').localeCompare(a.created_at||''));
const courseText=c=>c?c.name+(teacherDisplay(c.teacher)?' · '+teacherDisplay(c.teacher):''):'';
const teacherKey=t=>String(t??'').trim().replace(/老師$/,'').trim();
const uniqueTeachers=ts=>[...new Set(ts.map(teacherKey).filter(t=>t&&t!=='未提供教師'))];
const linkedNames=r=>Array.isArray(r?.teacher_names)?uniqueTeachers(r.teacher_names):[];
const teacherNotesFor=t=>(db.comments||[]).filter(r=>linkedNames(r).includes(teacherKey(t)));
const contains=(v,q)=>norm(v).includes(norm(q));
function setStatus(){const el=$('status');el.replaceChildren();const dot=document.createElement('span');dot.className='dot'+(online?' online':'');el.append(dot,online?'網站已連線':'連線失敗');}
async function refresh(){try{const data=await api.state();if(!data||!['courses','questions','reviews'].every(k=>Array.isArray(data[k])))throw Error('資料格式不正確');db={...data,comments:Array.isArray(data.comments)?data.comments:[]};online=true;loadError=''}catch(e){online=false;loadError=e.message||'無法載入資料'}setStatus();}
async function load(){await refresh();readRoute();}
function showToast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3600)}
const routeHash=(n,x)=>'#'+n+(x?'/'+encodeURIComponent(x):'');
function detailTeacherLink(t){
  const name=teacherKey(t);
  if(!name)return esc(teacherDisplay(t));
  return `<a class="detail-teacher-link" href="${esc(routeHash('teacher',name))}" data-act="teacher" data-id="${esc(name)}">${esc(teacherDisplay(t))}</a>`;
}
const routeMemory=()=>history.state?.radar?.hash===location.hash?history.state.radar:null;
function viewSnapshot(){return {nav,current,query,sort,expanded:threadExpanded,scroll:window.scrollY||0}}
function navigate(n,x=null,writeHistory=true,restoreView=null){
  const h=routeHash(n,x),from=routeHash(nav,current),memory=routeMemory();
  let state=memory;
  if(writeHistory&&location.hash!==h){
    const view=viewSnapshot(),matched=location.hash===from;
    const fromTeacher=(n==='course'&&['teachers','teacher'].includes(nav))||(n==='teacher'&&['teachers','courses','course','review'].includes(nav));
    const carryBack=['course','review'].includes(n)&&['course','review'].includes(nav)?teacherBack:null;
    const back=fromTeacher?{view,useHistory:matched}:carryBack?{view:carryBack.view,useHistory:false}:null;
    state={hash:h,view:restoreView,back};
    try{
      if(matched)history.replaceState({...history.state,radar:{...memory,hash:from,view}},'',from);
      history.pushState({radar:state},'',h);
    }catch{
      if(back)back.useHistory=false;
      location.hash=h;
    }
  }
  const view=restoreView||(!writeHistory?state?.view:null);
  teacherBack=state?.back||null;
  nav=n;current=x;query=view?.query||'';sort=view?.sort||'count';threadExpanded=!!view?.expanded;
  render();window.scrollTo(0,view?.scroll||0);
}
function readRoute(){let [n,x]=location.hash.slice(1).split('/');if(!['courses','teachers','teacher','questions','course','question','review'].includes(n)){n='questions';x=null}try{x=x?decodeURIComponent(x):null}catch{x=null}navigate(n,x,false)}
function teacherReturnButton(fallback){
  const dest=teacherBack?.view;
  if(dest?.nav==='teacher')return `<button type="button" class="back" data-act="teacher-back">‹ 返回 ${esc(teacherDisplay(dest.current))}</button>`;
  if(dest?.nav==='teachers')return '<button type="button" class="back" data-act="teacher-back">‹ 返回教師索引</button>';
  if(dest?.nav==='courses')return '<button type="button" class="back" data-act="teacher-back">‹ 返回課程列表</button>';
  if(dest?.nav==='course')return '<button type="button" class="back" data-act="teacher-back">‹ 返回課程心得</button>';
  if(dest?.nav==='review')return '<button type="button" class="back" data-act="teacher-back">‹ 返回心得</button>';
  return fallback==='teachers'?'<button class="back" data-act="nav" data-id="teachers">‹ 返回教師索引</button>':'<button class="back" data-act="nav" data-id="courses">‹ 返回課程列表</button>';
}
function returnToTeacher(){
  const back=teacherBack,dest=back?.view;
  if(!dest||!['teachers','teacher','courses','course','review'].includes(dest.nav)){navigate(nav==='teacher'?'teachers':'courses');return}
  if(back.useHistory&&routeMemory()?.back?.useHistory){history.back();return}
  navigate(dest.nav,dest.current,true,dest);
}
function navState(){const active=['course','review'].includes(nav)?(teacherBack&&['teachers','teacher'].includes(teacherBack.view?.nav)?'teachers':'courses'):nav==='question'?'questions':nav==='teacher'?'teachers':nav;document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.id===active))}
function searchBox(placeholder){return `<div class="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#677383" stroke-width="1.8" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg><input id="search" aria-label="搜尋" placeholder="${esc(placeholder)}" value="${esc(query)}"><button class="clear" data-act="clear">清除</button></div>`}
function stats(){return `<div class="stats"><span><strong>${db.courses.filter(c=>reviewsFor(c.id).length).length}</strong> 個課程與教師組合</span><span class="sep"></span><span><strong>${db.reviews.length+(db.comments||[]).filter(r=>linkedNames(r).length).length}</strong> 則心得</span></div>`}
function listMatches(){const search=norm(query);return db.courses.filter(c=>reviewsFor(c.id).length).filter(c=>contains(courseText(c),search)||reviewsFor(c.id).some(r=>contains(r.content,search)))}
function card(c){const rr=reviewsFor(c.id),r=ordered(rr).find(r=>r.content);return `<article class="card course-index-card"><h3><a class="course-card-open" href="${esc(routeHash('course',c.id))}" data-act="course" data-id="${esc(c.id)}">${esc(c.name)}</a></h3>${c.teacher?`<div class="teacher"><a class="course-teacher-link" href="${esc(routeHash('teacher',teacherKey(c.teacher)||'未提供教師'))}" data-act="teacher" data-id="${esc(teacherKey(c.teacher)||'未提供教師')}" aria-label="查看${esc(teacherDisplay(c.teacher))}的課程與心得"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg><span>${esc(teacherDisplay(c.teacher))}</span></a></div>`:''}<div class="excerpt">${r?esc(r.content):''}</div><div class="card-foot"><span><b><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.9 7.9 0 0 1-8.2 7.7 8.6 8.6 0 0 1-3.1-.6L4 20l1.5-4.4A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 8-7.7 8 8 0 0 1 8 7.7Z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/></svg>${rr.length} 則心得</b></span><span class="card-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></span></div></article>`}
function teacherListing(rs){
  const groups=new Map(),get=t=>{const key=teacherKey(t)||'未提供教師';if(!groups.has(key))groups.set(key,{courses:[],notes:[]});return groups.get(key)};
  for(const c of rs)get(c.teacher).courses.push(c);
  for(const r of db.comments||[])for(const t of linkedNames(r)){
    if(contains(t,query)||contains(teacherDisplay(t),query)||contains(r.content,query))get(t).notes.push(r);
  }
  if(!groups.size)return '<div class="empty">沒有符合的教師心得</div>';
  // Sort teacher groups, not only the course rows within each group.
  // Count the same course and teacher-only reviews shown on each card.
  const entries=[...groups].map(([t,g])=>{
    const reviews=g.courses.flatMap(c=>reviewsFor(c.id));
    return {t,g,courseCount:reviews.length,total:reviews.length+g.notes.length,
      latest:[...reviews,...g.notes].reduce((max,r)=>Math.max(max,Date.parse(r.created_at)||0),0)};
  });
  entries.sort((a,b)=>{
    const byName=a.t.localeCompare(b.t,'zh-Hant');
    if(sort==='count')return b.total-a.total||byName;
    if(sort==='recent')return b.latest-a.latest||byName;
    return Number(a.t==='未提供教師')-Number(b.t==='未提供教師')||byName;
  });
  return `<p class="results">找到 ${groups.size} 個教師項目</p><div class="teacher-grid">${entries.map(({t,g,courseCount})=>`<section class="teacher-card"><h3><button type="button" class="teacher-card-open" data-act="teacher" data-id="${esc(t)}" aria-label="查看${esc(teacherDisplay(t))}的所有課程與心得"><span>${esc(teacherDisplay(t))}</span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></h3><span class="muted smalltext">${g.courses.length} 門課程 · ${courseCount} 則課程心得${g.notes.length?' · '+g.notes.length+' 則教師心得':''}</span><div class="teacher-links">${g.courses.map(c=>`<button data-act="course" data-id="${esc(c.id)}"><span>${esc(c.name)}</span><span>${reviewsFor(c.id).length} 則 ›</span></button>`).join('')}${g.notes.length?`<button data-act="teacher" data-id="${esc(t)}"><span>教師心得（未指定課程）</span><span>${g.notes.length} 則 ›</span></button>`:''}</div></section>`).join('')}</div>`;
}
function renderTeacher(){
  const t=teacherKey(current)||'未提供教師',notes=ordered(teacherNotesFor(t)),cs=db.courses.filter(c=>(teacherKey(c.teacher)||'未提供教師')===t&&reviewsFor(c.id).length);
  const count=cs.reduce((sum,c)=>sum+reviewsFor(c.id).length,0);
  root.innerHTML=`<div class="reading-wrap">${teacherReturnButton('teachers')}<div class="detail-head"><div class="heading"><div><h1>${esc(teacherDisplay(t))}</h1><div class="meta">${cs.length} 門課程 · ${count} 則課程心得 · ${notes.length} 則教師心得</div></div>${t!=='未提供教師'?`<button class="btn primary" data-act="post-teacher" data-id="${esc(t)}">＋ 分享心得</button>`:''}</div></div><section class="panel teacher-course-panel"><div class="panel-heading"><h2>課程心得</h2><span class="muted smalltext">${cs.length} 門課程</span></div>${cs.length?`<div class="teacher-links">${cs.map(c=>`<button data-act="course" data-id="${esc(c.id)}"><span>${esc(c.name)}</span><span>${reviewsFor(c.id).length} 則 ›</span></button>`).join('')}</div>`:'<p class="muted">目前尚無指定課程的心得。</p>'}</section><section class="panel review-list teacher-notes-panel"><div class="panel-heading"><h2>教師心得（未指定課程）</h2><span class="muted smalltext">${notes.length} 則</span></div>${notes.length?notes.map(reviewCard).join(''):'<p class="muted">目前沒有未指定課程的教師心得。</p>'}</section></div>`;
}
function listing(){let rs=listMatches();if(sort==='count')rs.sort((a,b)=>reviewsFor(b.id).length-reviewsFor(a.id).length||a.name.localeCompare(b.name,'zh-Hant'));else if(sort==='recent')rs.sort((a,b)=>(ordered(reviewsFor(b.id))[0]?.created_at||'').localeCompare(ordered(reviewsFor(a.id))[0]?.created_at||''));else rs.sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));if(nav==='teachers')return teacherListing(rs);const out=rs.length?'<div class="grid">'+rs.map(card).join('')+'</div>':query?'<div class="empty">沒有符合的課程</div>':'<div class="empty"><h3>目前尚無課程心得</h3><p>歡迎分享第一篇修課心得。</p><button class="btn primary" data-act="post">分享心得</button></div>';return `<p class="results">找到 ${rs.length} 個課程與教師組合</p>${out}`}
function renderList(){root.innerHTML=`<div class="heading"><h1>${nav==='teachers'?'教師索引':'課程心得'}</h1>${searchBox('搜尋課程、教師或心得內容')}</div>${stats()}<div class="toolbar"><div class="seg"><button class="${nav==='courses'?'active':''}" data-act="nav" data-id="courses">依課程</button><button class="${nav==='teachers'?'active':''}" data-act="nav" data-id="teachers">依教師</button></div><div class="filters"><select id="sort" aria-label="排序"><option value="count" ${sort==='count'?'selected':''}>心得最多</option><option value="name" ${sort==='name'?'selected':''}>${nav==='teachers'?'教師姓名排序':'課名排序'}</option><option value="recent" ${sort==='recent'?'selected':''}>最新心得</option></select></div></div><div id="list">${listing()}</div>`}
function metrics(r,tag="div"){const parts=[];for(const [key,label] of [['recommendation','推薦程度'],['cool','涼度'],['sweet','甜度']]){const value=r[key];if(!Number.isInteger(value)||value<1||value>5)continue;const primary=key==='recommendation';parts.push(`<span class="metric${primary?' recommendation-metric':''}"><b>${label}</b><span class="${primary?'moons':'stars'}" aria-label="${value} / 5">${primary?'🌕'.repeat(value)+'🌑'.repeat(5-value):'★'.repeat(value)+`<span class="star-empty">${'☆'.repeat(5-value)}</span>`}</span></span>`)}if(r.grade)parts.push(`<span class="metric"><b>修課成績</b>${esc(r.grade)}</span>`);return parts.length?`<${tag} class="metrics">${parts.join('')}</${tag}>`:''}
function reviewMeta(r,tag="div"){return `<${tag} class="review-meta"><span>${esc(reviewDate(r))}</span><span class="pill">${r.question_id?'請益回覆':r.course_id?'修課心得':'教師心得'}</span></${tag}>`}
function reviewSources(r){const url=safeurl(r.source_url);return url||r.question_id?`<div class="source">${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">參考資料 ↗</a>`:''}${r.question_id?`<button data-act="question" data-id="${esc(r.question_id)}">查看原始請益</button>`:''}</div>`:''}
function reviewEditButton(r){return db.reply_edit_enabled===true?`<button type="button" class="reply-edit-btn review-edit-btn" data-act="edit-review" data-id="${esc(r.id)}">編輯</button>`:''}
function reviewCard(r){return `<article class="full-review${db.reply_edit_enabled===true?' editable-review':''}" id="review-${esc(r.id)}">${reviewEditButton(r)}<details class="review-disclosure"><summary>${reviewMeta(r,'span')}<span class="review-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>${metrics(r,'span')}${r.content?`<span class="review-preview">${esc(r.content)}</span>`:''}<span class="review-toggle"><span class="when-closed">展開心得</span><span class="when-open">收合心得</span></span></summary><div class="review-body">${r.content?`<p class="review-content">${esc(r.content)}</p>`:'<p class="muted smalltext">此則僅提供修課資訊。</p>'}<div class="review-body-footer">${reviewSources(r)}<button type="button" class="collapse-review" data-act="collapse-review">收合 ↑</button></div></div></details></article>`}
function renderReview(){const r=reviewById(current);if(!r){root.innerHTML='<div class="empty"><p>找不到這則心得。</p><button class="btn" data-act="nav" data-id="courses">返回課程列表</button></div>';return}const c=courseById(r.course_id),names=linkedNames(r);if(!c&&!names.length){navigate('courses');return}if(!c){root.innerHTML=`<div class="reading-wrap"><button class="back" data-act="teacher" data-id="${esc(names[0])}">‹ 返回 ${esc(teacherDisplay(names[0]))} 的心得</button><article class="panel review-full"><h1>教師心得（未指定課程）</h1><p class="muted">${esc(names.map(teacherDisplay).join('、'))}</p><div class="review-detail-meta">${reviewMeta(r)}${reviewEditButton(r)}</div>${metrics(r)}${r.content?`<p class="review-content">${esc(r.content)}</p>`:''}${reviewSources(r)}</article></div>`;return}root.innerHTML=`<div class="reading-wrap"><button class="back" data-act="course" data-id="${esc(c.id)}">‹ 返回 ${esc(c.name)} 的心得</button><article class="panel review-full"><h1>${esc(c.name)}</h1>${c.teacher?`<p class="muted">${detailTeacherLink(c.teacher)}</p>`:''}<div class="review-detail-meta">${reviewMeta(r)}${reviewEditButton(r)}</div>${metrics(r)}${r.content?`<p class="review-content">${esc(r.content)}</p>`:''}${reviewSources(r)}</article></div>`}
function questionEditButton(q){return db.reply_edit_enabled===true?`<button type="button" class="reply-edit-btn question-edit-btn" data-act="edit-question" data-id="${esc(q.id)}">編輯</button>`:''}
function questionCard(q){const c=courseById(q.course_id),id=esc(q.id);return `<article class="feed-row question-feed-card"><button type="button" class="feed-open" data-act="question" data-id="${id}"><div class="feed-meta"><span class="feed-topic">選課請益</span>${c?`<span>${esc(courseText(c))}</span>`:''}<span>${fmtDate(q.created_at)}</span></div><h3>${esc(q.title)}</h3>${q.content?`<p class="feed-snippet">${esc(q.content)}</p>`:''}</button><div class="feed-meta question-card-foot"><button type="button" class="reply-label feed-read-comments" data-act="question" data-id="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.9 7.9 0 0 1-8.2 7.7 8.6 8.6 0 0 1-3.1-.6L4 20l1.5-4.4A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 8-7.7 8.6 8.6 0 0 1 8 7.7Z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/></svg>${answersFor(q.id).length} 則留言</button>${questionEditButton(q)}<button type="button" class="thread-comment-btn" data-act="compose-reply" data-id="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.9 7.9 0 0 1-8.2 7.7 8.6 8.6 0 0 1-3.1-.6L4 20l1.5-4.4A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 8-7.7 8.6 8.6 0 0 1 8 7.7Z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/></svg>留言</button></div></article>`}
function renderCourse(){const c=courseById(current);if(!c){navigate('courses');return}const rr=ordered(reviewsFor(c.id));root.innerHTML=`<div class="reading-wrap">${teacherReturnButton('courses')}<div class="detail-head"><div class="heading"><div><h1>${esc(c.name)}</h1><div class="meta">${c.teacher?detailTeacherLink(c.teacher)+' · ':''}${rr.length} 則心得</div></div><button class="btn primary" data-act="post" data-id="${esc(c.id)}">＋ 分享心得</button></div></div><section class="panel review-list"><div class="panel-heading"><h2>修課心得</h2><span class="muted smalltext">${rr.length} 則</span></div>${rr.length?rr.map(reviewCard).join(''):'<div class="empty" style="margin-top:12px">目前尚無心得</div>'}</section></div>`}
function questionList(){const items=ordered(db.questions.filter(q=>contains([courseText(courseById(q.course_id)),q.title,q.content].join(' '),query)));return items.length?items.map(questionCard).join(''):`<div class="empty"><h3>${query?'找不到相關請益':'目前尚無請益貼文'}</h3><p>${query?'試試其他關鍵字。':'可以直接提出選課問題，無須先選擇課程。'}</p>${query?'':'<button class="btn ask-btn" data-act="ask"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.9 7.9 0 0 1-8.2 7.7 8.6 8.6 0 0 1-3.1-.6L4 20l1.5-4.4A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 8-7.7 8 8 0 0 1 8 7.7Z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/></svg>請益!!</button>'}</div>`}
function renderQuestions(){root.innerHTML=`<div class="feed-wrap"><div class="heading"><h1>最新消息（請益）</h1>${searchBox('搜尋請益標題或內文')}</div><div class="feed-toolbar"><span class="muted smalltext">${db.questions.length} 篇請益</span><button class="btn ask-btn" data-act="ask"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.9 7.9 0 0 1-8.2 7.7 8.6 8.6 0 0 1-3.1-.6L4 20l1.5-4.4A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 8-7.7 8 8 0 0 1 8 7.7Z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/></svg>請益!!</button></div><div id="list">${questionList()}</div></div>`}
function answerItem(a,i){const c=courseById(a.course_id),names=linkedNames(a),casual=!a.course_id&&!names.length;return `<article class="answer" id="answer-${esc(a.id)}"><div class="review-meta"><span>B${i+1}</span><span>${esc(casual?fmtDate(a.created_at):reviewDate(a))}</span><span class="reply-kind ${casual?'casual':'recommend'}">${casual?'輕鬆留言':a.course_id?'課程心得':'推薦教師'}</span><button type="button" class="reply-edit-btn" data-act="edit-reply" data-id="${esc(a.id)}" ${db.reply_edit_enabled===true?'':'hidden'}>編輯</button></div><p class="textbody">${esc(a.content)}</p>${a.course_id?metrics(a):''}${c?`<div class="answer-related"><button type="button" class="context-link answer-course" data-act="course" data-id="${esc(c.id)}">${esc(courseText(c))} ›</button></div>`:''}${names.length?`<div class="answer-related answer-teacher-links">${names.map(t=>`<button type="button" class="context-link answer-course" data-act="teacher" data-id="${esc(t)}">${esc(teacherDisplay(t))} ›</button>`).join('')}</div>`:''}</article>`}
function answerList(aa){if(!aa.length)return '<p class="muted smalltext" style="padding:14px 0">目前尚無留言。</p>';const more=aa.length>3,collapsed=more&&!threadExpanded;const first=aa.slice(0,3).map((a,i)=>i===2&&more?`<div class="answer-teaser">${answerItem(a,i)}</div>`:answerItem(a,i)).join('');return `<div class="answer-list${collapsed?' is-collapsed':''}" id="thread-answer-list">${first}${more?`<div class="answer-overflow" id="thread-more-answers" ${collapsed?'hidden':''}>${aa.slice(3).map((a,i)=>answerItem(a,i+3)).join('')}</div>`:''}</div>${more?`<div class="thread-more-actions"><button type="button" class="thread-more-btn" id="thread-more-toggle" data-act="toggle-replies" data-remaining="${aa.length-3}" aria-expanded="${!collapsed}" aria-controls="thread-more-answers"><span>${collapsed?`展開更多留言（還有 ${aa.length-3} 則）`:'收合留言'}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></div>`:''}`}
function replyOrder(a,b){const ar=Number.isInteger(a.reply_order)&&a.reply_order>0?a.reply_order:null,br=Number.isInteger(b.reply_order)&&b.reply_order>0?b.reply_order:null;if(ar!==null&&br!==null&&ar!==br)return ar-br;if(ar!==null&&br===null)return -1;if(ar===null&&br!==null)return 1;return a.created_at.localeCompare(b.created_at)}
function renderQuestion(){const q=questionById(current);if(!q){root.innerHTML='<div class="empty"><h3>找不到貼文</h3><button class="btn" data-act="nav" data-id="questions">返回最新消息</button></div>';return}const aa=answersFor(q.id).sort(replyOrder);root.innerHTML=`<div class="reading-wrap discussion-thread"><button class="back" data-act="nav" data-id="questions">‹ 返回最新消息（請益）</button><section class="panel question-post"><div class="question-meta"><span>選課請益</span><span>${esc(fmtDate(q.created_at))}</span>${questionEditButton(q)}</div><h1 class="question-title">${esc(q.title)}</h1>${q.content?`<p class="textbody">${esc(q.content)}</p>`:''}<div class="question-post-foot"><span class="muted smalltext">${aa.length} 則留言</span><button type="button" id="reply-toggle" class="thread-comment-btn" data-act="reply-toggle" aria-expanded="false" aria-controls="reply-composer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.9 7.9 0 0 1-8.2 7.7 8.6 8.6 0 0 1-3.1-.6L4 20l1.5-4.4A7.4 7.4 0 0 1 4 11.5a8 8 0 0 1 8-7.7 8.6 8.6 0 0 1 8 7.7Z"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01"/></svg><span>留言</span></button></div><div class="answer-form" id="reply-composer" hidden>${answerForm(q)}</div></section><section class="panel thread-comments"><div class="panel-heading"><h2>留言</h2><span class="muted smalltext">${aa.length} 則</span></div>${answerList(aa)}</section></div>`}
function setReplyComposer(open){const form=$('reply-composer'),btn=$('reply-toggle');if(!form||!btn)return;form.hidden=!open;btn.setAttribute('aria-expanded',String(open));btn.querySelector('span').textContent=open?'收合留言表單':'留言';if(open){const input=form.querySelector('[name=content]');if(input){input.focus({preventScroll:true});const rect=input.getBoundingClientRect();if(rect.top<80||rect.bottom>innerHeight)input.scrollIntoView({block:'nearest',behavior:'smooth'})}}else btn.focus({preventScroll:true})}
function toggleReplies(){const list=$('thread-answer-list'),more=$('thread-more-answers'),btn=$('thread-more-toggle');if(!list||!more||!btn)return;threadExpanded=more.hidden;more.hidden=!threadExpanded;list.classList.toggle('is-collapsed',!threadExpanded);btn.setAttribute('aria-expanded',String(threadExpanded));btn.querySelector('span').textContent=threadExpanded?'收合留言':`展開更多留言（還有 ${btn.dataset.remaining} 則）`;if(!threadExpanded){btn.focus({preventScroll:true});btn.scrollIntoView({block:'nearest',behavior:'instant'})}}
function render(){navState();if(loadError){root.innerHTML=`<div class="feed-wrap"><div class="empty"><h3>無法連接資料庫</h3><p>${esc(loadError)}</p><button class="btn primary" data-act="retry">重新載入</button></div></div>`;return}if(nav==='course')renderCourse();else if(nav==='review')renderReview();else if(nav==='teacher')renderTeacher();else if(nav==='question')renderQuestion();else if(nav==='questions')renderQuestions();else renderList()}
function optional(){return '<span class="optional">選填</span>'}
const autocomplete=createCourseAutocomplete(()=>[...db.courses,...uniqueTeachers((db.comments||[]).flatMap(linkedNames)).map(teacher=>({name:'',teacher}))]);
const courseFields=autocomplete.courseFields;
autocomplete.bind();
function ratingField(key,label){const primary=key==='recommendation';return `<div class="form-field ${primary?'recommendation-field':''}"><label>${label}${optional()}</label><input type="hidden" name="${key}" value=""><div class="rating ${primary?'moon-rating':'star-rating'}" role="group" aria-label="${label}">${[1,2,3,4,5].map(n=>`<button type="button" data-act="rating" data-key="${key}" data-value="${n}" aria-label="${label} ${n} 分" title="${n}/5${n===5?(primary?' · 非常推薦':key==='cool'?' · 負擔較低':' · 給分較甜'):''}" aria-pressed="false">${primary?'🌑':'☆'}</button>`).join('')}<button class="clear-rating" type="button" data-act="rating" data-key="${key}" data-value="">清除</button></div></div>`}
function reviewFields(prefix='',includeSource=true){return `<div class="fields"><div class="form-field"><label for="${prefix}year">修課年份 ${optional()}</label><input class="field" id="${prefix}year" name="year" maxlength="160" placeholder="例如 2024 或 113 年"><div class="formhint">未填寫時，顯示投稿日期。</div></div><div class="form-field"><label for="${prefix}grade">最終修課成績 ${optional()}</label><select class="field" id="${prefix}grade" name="grade"><option value="">不提供</option>${grades.map(g=>`<option value="${g}">${g}</option>`).join('')}</select></div>${ratingField('recommendation','推薦程度')}${ratingField('cool','涼度')}${ratingField('sweet','甜度')}</div>${includeSource?`<div class="form-field" style="margin-top:12px"><label for="${prefix}source">參考資料網址 ${optional()}</label><input type="url" class="field" id="${prefix}source" name="source_url" maxlength="1000" placeholder="自己的心得不必填網址"></div>`:''}` }
function formTail(label){return `<div class="formhint">請避免人身攻擊、私人資料及未經查證的指控。投稿內容可能立即公開。</div><div class="error" role="alert"></div><div class="form-actions"><button type="submit" class="btn primary">${label}</button></div>`}
function openForm(kind,c){$('modal-title').textContent=kind==='review'?'分享心得':'發表請益';$('modal-body').innerHTML=`<form data-kind="${kind}">${kind==='review'?`${courseFields(c,false,!!c)}<div class="formhint">不知道課名可以留白，只填授課教師即可收錄為教師心得。</div><div class="form-section"><h3>心得與修課資訊</h3>${reviewFields('m-')}<div class="form-field"><label for="review-content">心得文字 ${optional()}</label><textarea class="field" id="review-content" name="content" maxlength="10000" rows="5" placeholder="自由分享修課經驗或對教師的心得。"></textarea><div class="formhint">心得文字、涼度、甜度、推薦程度、成績至少提供一項即可。</div></div></div>`:`<div class="form-field"><label for="q-title">標題 *</label><input id="q-title" class="field" name="title" maxlength="150" required placeholder="例如：想請問有推薦的通識課嗎？"></div><div class="form-field"><label for="q-body">內文 ${optional()}</label><textarea id="q-body" class="field" name="content" maxlength="10000" rows="6" placeholder="描述你的選課問題…"></textarea></div>`}${formTail(kind==='review'?'送出心得':'發表請益')}</form>`;$('modal').showModal()}
// Article timestamps are stored in UTC. Date/time editing uses Taiwan (UTC+08:00),
// regardless of the browser's current local timezone.
function taipeiQuestionDate(value){
  const ms=Date.parse(value);
  return Number.isFinite(ms)?new Date(ms+8*3600000).toISOString().slice(0,19):'';
}
function questionDatePayload(value,original){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value||''))throw Error('請填寫有效的發文日期與時間。');
  const local=value.length===16?value+':00':value;
  const timestamp=local+'+08:00';
  if(taipeiQuestionDate(timestamp)!==local)throw Error('請填寫有效的發文日期與時間。');
  // Preserve the original timestamp, including fractional seconds, on text-only edits.
  return local===taipeiQuestionDate(original)?{}:{created_at:timestamp};
}
function questionEditForm(q){
  return `<form data-kind="edit-question" data-qid="${esc(q.id)}"><div class="form-field"><label for="edit-q-title">標題 *</label><input id="edit-q-title" class="field" name="title" maxlength="160" required value="${esc(q.title)}"></div><div class="form-field"><label for="edit-q-date">發文日期與時間（台灣時間） *</label><input id="edit-q-date" class="field" type="datetime-local" name="created_at" step="1" required value="${esc(taipeiQuestionDate(q.created_at))}"><div class="formhint">修改日期後，請益列表會依新的發文時間排序。</div></div><div class="form-field"><label for="edit-q-body">內文 ${optional()}</label><textarea id="edit-q-body" class="field" name="content" maxlength="10000" rows="9" placeholder="描述你的選課問題…">${esc(q.content)}</textarea></div><p class="formhint">修改文章不會影響原有留言、留言日期及課程心得。若內文已有來源資訊，請保留。</p><div class="error" role="alert"></div><div class="form-actions"><button type="button" class="btn" data-act="close">取消</button><button type="submit" class="btn primary">儲存修改</button></div></form>`;
}
function openEditQuestion(id){
  if(db.reply_edit_enabled!==true)return;
  const q=questionById(id);if(!q)return;
  $('modal-title').textContent='編輯請益文章';
  $('modal-body').innerHTML=questionEditForm(q);
  $('modal').showModal();
}
async function submitEditQuestion(form){
  const button=form.querySelector('[type=submit]'),error=form.querySelector('.error');
  button.disabled=true;error.textContent='';
  try{
    if(db.reply_edit_enabled!==true)throw Error('請益編輯功能已關閉。');
    const data=Object.fromEntries(new FormData(form)),title=String(data.title||'').trim();
    if(!title)throw Error('請填寫標題。');
    const q=questionById(form.dataset.qid);
    if(!q)throw Error('找不到這篇請益文章。');
    const res=await api.editQuestion(q.id,{title,content:data.content||null,...questionDatePayload(data.created_at,q.created_at)});
    $('modal').close();
    // Keep the original composer and draft if a reply is being written.
    const composer=nav==='question'&&current===res.id?$('reply-composer'):null;
    const wasOpen=!!composer&&!composer.hidden;
    await refresh();
    render();
    if(loadError){showToast('已儲存，但無法更新列表，請重新整理。');return}
    if(wasOpen&&nav==='question'&&current===res.id){
      const next=$('reply-composer'),toggle=$('reply-toggle');
      if(next&&toggle){
        next.replaceWith(composer);
        toggle.setAttribute('aria-expanded','true');
        toggle.querySelector('span').textContent='收合留言表單';
      }
    }
    showToast('請益文章已修改');
  }catch(err){error.textContent=err.message||'儲存失敗，請再試一次。'}
  finally{button.disabled=false}
}
function teacherTag(t){
  return `<button type="button" class="teacher-tag" data-act="teacher-remove" data-teacher-tag="${esc(t)}" aria-label="移除${esc(teacherDisplay(t))}">${esc(teacherDisplay(t))}<span aria-hidden="true"> ×</span></button>`;
}
function linkedFormTeachers(form){
  return uniqueTeachers([...Array.from(form.querySelectorAll('[data-teacher-tag]'),b=>b.dataset.teacherTag),form.querySelector('[name=teacher]')?.value]);
}
function addReplyTeacher(form){
  const input=form.querySelector('[name=teacher]'),t=teacherKey(input?.value),tags=form.querySelector('[data-teacher-tags]'),error=form.querySelector('.error');
  if(!input||!tags||!t||t==='未提供教師')return;
  const names=uniqueTeachers(Array.from(tags.querySelectorAll('[data-teacher-tag]'),b=>b.dataset.teacherTag));
  if(!names.includes(t)){
    if(names.length>=20){error.textContent='最多可選 20 位教師。';return}
    tags.insertAdjacentHTML('beforeend',teacherTag(t));
  }
  input.value='';error.textContent='';syncReplyFields(form);
  const suffix=input.closest('.ac-wrap')?.querySelector('.ac-teacher-suffix');
  if(suffix)suffix.hidden=false;
  input.focus({preventScroll:true});
}
function syncReplyFields(form){
  const recommend=form.querySelector('[name=reply_type]:checked')?.value==='recommend',hasCourse=!!form.querySelector('[name=name]')?.value.trim();
  const fields=form.querySelector('[data-recommend-fields]'),extras=form.querySelector('[data-recommend-extras]');
  fields.hidden=!recommend;fields.disabled=!recommend;
  extras.hidden=!recommend||!hasCourse;extras.disabled=extras.hidden;
  form.querySelector('[name=content]').placeholder=recommend?'分享你的修課經驗或教師心得…':'想說什麼都可以…';
  form.querySelector('[data-reply-hint]').textContent=!recommend?'只顯示在本篇請益，不會新增課程。':hasCourse?'有課名時只選對應的一位授課教師，心得同步收錄至該課程。':'課名留白可選多位教師，心得同步收錄至每位教師索引。';
}
function linkedReplyData(form,data){
  const names=linkedFormTeachers(form),name=String(data.name||'').trim()||null;
  if(!names.length)throw Error('請至少選擇或輸入一位教師。');
  if(names.length>20)throw Error('最多可選 20 位教師。');
  if(name&&names.length!==1)throw Error('有課名時只選該課授課教師；多位教師心得請將課名留白。');
  if(!name&&db.teacher_only_enabled!==true)throw Error('教師心得功能尚未啟用。');
  const result={name,teachers:names,content:data.content};
  if(name){
    for(const key of ['year','grade'])result[key]=String(data[key]||'').trim()||null;
    for(const key of ['recommendation','cool','sweet'])result[key]=data[key]?Number(data[key]):null;
  }
  return result;
}
function answerForm(q,a=null){
  const editing=!!a,prefix=editing?'e-':'a-',names=linkedNames(a),recommend=!!a?.course_id||names.length>0,c=courseById(a?.course_id);
  const selection=c||(names.length?{name:'',teacher:names[names.length-1]}:null),tagNames=c?[]:names.slice(0,-1);
  const hidden=recommend?'':'hidden disabled',extrasHidden=recommend&&c?.name?'':'hidden disabled';
  return `<form data-kind="${editing?'edit-answer':'answer'}" data-qid="${esc(q.id)}" ${editing?`data-rid="${esc(a.id)}"`:''}><div class="reply-types" role="group" aria-label="留言類型"><label><input type="radio" name="reply_type" value="casual" ${recommend?'':'checked'}><span><b>輕鬆留言</b><small>追問或自由討論</small></span></label><label><input type="radio" name="reply_type" value="recommend" ${recommend?'checked':''}><span><b>課程心得</b><small>同步收錄課程或教師心得</small></span></label></div><fieldset class="reply-fields" data-recommend-fields ${hidden}>${courseFields(selection,false,false,prefix)}<div class="teacher-select-row"><div class="teacher-tags" data-teacher-tags>${tagNames.map(teacherTag).join('')}</div><button type="button" class="btn add-teacher-btn" data-act="teacher-add">＋ 加入教師</button></div><div class="formhint">選一位教師可直接儲存；需要多位教師時，按「加入教師」後再選下一位。課名不確定可留白。</div></fieldset><div class="form-field" style="margin-top:14px"><label for="${prefix}answer-content">留言內容 *</label><textarea id="${prefix}answer-content" class="field" name="content" maxlength="10000" rows="5" required placeholder="${recommend?'分享你的修課經驗…':'想說什麼都可以…'}">${esc(a?.content)}</textarea></div><fieldset class="reply-fields" data-recommend-extras ${extrasHidden}><details class="optional-course" ${editing&&recommend?'open':''}><summary>補充修課資訊（選填）</summary>${reviewFields(prefix+'review-',false)}</details></fieldset><p class="formhint" data-reply-hint>${recommend?(c?.name?'有課名時只選對應的一位授課教師，心得同步收錄至該課程。':'課名留白可選多位教師，心得同步收錄至每位教師索引。'):'只顯示在本篇請益，不會新增課程。'}</p>${editing?'<div class="formhint">改為輕鬆留言時會移除課程／教師連結及修課評分；原始日期與來源保留。</div><div class="error" role="alert"></div><div class="form-actions"><button type="button" class="btn" data-act="close">取消</button><button type="submit" class="btn primary">儲存修改</button></div>':formTail('送出留言')}</form>`;
}
function openEditReply(id,qid=current){
  if(db.reply_edit_enabled!==true)return;
  const q=questionById(qid),a=q&&answersFor(q.id).find(r=>r.id===id);
  if(!a)return;
  $('modal-title').textContent='編輯留言';
  $('modal-body').innerHTML=answerForm(q,a);
  const form=$('modal-body').querySelector('form');
  syncReplyFields(form);
  fillReviewFields(form,a);
  $('modal').showModal();
}
function fillReviewFields(form,r){
  for(const key of ['year','grade','source_url','content']){
    const field=form.elements.namedItem(key);
    if(field)field.value=r[key]??'';
  }
  for(const key of ['cool','sweet','recommendation']){
    if(Number.isInteger(r[key])&&r[key]>=1&&r[key]<=5){
      const button=form.querySelector(`[data-act=rating][data-key="${key}"][data-value="${r[key]}"]`);
      if(button)button.click();
    }
  }
}
function openEditReview(id){
  if(db.reply_edit_enabled!==true)return;
  const r=reviewById(id)||(db.comments||[]).find(a=>a.id===id);
  if(!r)return;
  if(r.question_id)return openEditReply(id,r.question_id);
  const c=courseById(r.course_id),names=linkedNames(r);if(!c&&!names.length)return;
  openForm('review',c||{name:'',teacher:names[0]});
  $('modal-title').textContent=c?'編輯課程心得':'編輯教師心得';
  const form=$('modal-body').querySelector('form');
  form.dataset.kind='edit-review';form.dataset.rid=r.id;
  const source=form.elements.namedItem('source_url');if(source)source.maxLength=2048;
  form.querySelector('.form-actions').innerHTML='<button type="button" class="btn" data-act="close">取消</button><button type="submit" class="btn primary">儲存修改</button>';
  fillReviewFields(form,r);
}
async function refreshEditedReview(res,qid=null){
  $('modal').close();await refresh();
  if(loadError){render();showToast('已儲存，但無法更新列表，請重新整理。');return false}
  if(nav==='question'){
    threadExpanded=true;render();
  }else if(res.course_id){
    if(nav==='review'&&current===res.id)render();
    else if(nav==='course'&&current===res.course_id)render();
    else navigate('course',res.course_id);
  }else{
    const r=(db.comments||[]).find(a=>a.id===res.id),names=linkedNames(r);
    if(nav==='teacher'&&names.includes(teacherKey(current)))render();
    else if(names.length)navigate('teacher',names[0]);
    else if(qid){navigate('question',qid);threadExpanded=true;render()}
    else render();
  }
  requestAnimationFrame(()=>{
    const target=document.getElementById((nav==='question'?'answer-':'review-')+res.id);
    if(target){const d=target.querySelector('details');if(d)d.open=true;target.scrollIntoView({block:'center',behavior:'smooth'})}
  });
  return true;
}
async function submitEditReview(form){
  const button=form.querySelector('[type=submit]'),error=form.querySelector('.error');
  button.disabled=true;error.textContent='';
  try{
    if(db.reply_edit_enabled!==true)throw Error('心得編輯功能已關閉。');
    const data=Object.fromEntries(new FormData(form));
    for(const key of ['name','teacher','year','source_url'])data[key]=String(data[key]||'').trim()||null;
    data.content=data.content||null;data.grade=data.grade||null;
    for(const key of ['cool','sweet','recommendation'])data[key]=data[key]?Number(data[key]):null;
    if(!data.name&&!data.teacher)throw Error('請填寫課程名稱或授課教師。');
    if(!String(data.content||'').trim()&&![data.cool,data.sweet,data.recommendation,data.grade].some(v=>v!==null))throw Error('請填寫心得或修課資訊。');
    const res=await api.editReview(form.dataset.rid,data);
    if(await refreshEditedReview(res))showToast('心得已修改');
  }catch(err){error.textContent=err.message||'儲存失敗，請再試一次。'}
  finally{button.disabled=false}
}
async function submitEditReply(form){
  const button=form.querySelector('[type=submit]'),error=form.querySelector('.error');
  button.disabled=true;error.textContent='';
  try{
    const data=Object.fromEntries(new FormData(form));
    if(db.reply_edit_enabled!==true)throw Error('留言編輯功能已關閉。');
    const recommend=data.reply_type==='recommend';
    const payload={reply_type:data.reply_type,...(recommend?linkedReplyData(form,data):{content:data.content})};
    const res=await api.editReply(form.dataset.qid,form.dataset.rid,payload);
    if(await refreshEditedReview(res,form.dataset.qid))showToast(recommend?'留言已修改，並同步收錄心得':'留言已修改為輕鬆留言');
  }catch(err){
    error.textContent=err.message||'儲存失敗，請再試一次。';
  }finally{button.disabled=false}
}

async function submit(e){const form=e.target;if(!form.matches('form[data-kind]'))return;e.preventDefault();const kind=form.dataset.kind;if(kind==='edit-answer')return submitEditReply(form);if(kind==='edit-review')return submitEditReview(form);if(kind==='edit-question')return submitEditQuestion(form);const data=Object.fromEntries(new FormData(form));for(const key of Object.keys(data))if(data[key]==='')data[key]=null;if(data.year!=null)data.year=data.year.trim()||null;for(const key of ['cool','sweet','recommendation'])if(data[key]!=null)data[key]=Number(data[key]);const casual=kind==='answer'&&data.reply_type==='casual';delete data.reply_type;const error=form.querySelector('.error'),button=form.querySelector('[type=submit]');error.textContent='';button.disabled=true;try{const res=kind==='review'?await api.review(data):kind==='question'?await api.question(data):casual?await api.comment(form.dataset.qid,{content:data.content}):await api.reply(form.dataset.qid,linkedReplyData(form,data));if($('modal').open)$('modal').close();await refresh();if(loadError){render();showToast('已送出，但無法更新列表，請重新整理。');return}if(res.status==='pending'){render();showToast('已送出，等待審核後公開。');return}if(kind==='review'){if(res.course_id)navigate('course',res.course_id);else{const names=linkedNames((db.comments||[]).find(r=>r.id===res.id));navigate('teacher',names[0]||teacherKey(data.teacher))}}else if(kind==='question')navigate('question',res.id);else{threadExpanded=true;render();requestAnimationFrame(()=>document.getElementById('answer-'+res.id)?.scrollIntoView({block:'center',behavior:'smooth'}))}showToast(kind==='answer'?(casual?'留言已送出':'留言已送出，並收錄為心得'):'已發布'+(kind==='review'?'心得':'提問'));}catch(err){error.textContent=err.message||'送出失敗，請再試一次。'}finally{button.disabled=false}}
function replyFormFor(input){return input.closest('form[data-kind="answer"],form[data-kind="edit-answer"]')}
document.addEventListener('change',e=>{
  const form=replyFormFor(e.target);
  if(form&&['reply_type','name'].includes(e.target.name))syncReplyFields(form);
});
document.addEventListener('input',e=>{
  const form=replyFormFor(e.target);
  if(form&&e.target.name==='name')syncReplyFields(form);
});
document.addEventListener('submit',submit);document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;$('list').innerHTML=nav==='questions'?questionList():listing()}});document.addEventListener('change',e=>{if(e.target.id==='sort'){sort=e.target.value;$('list').innerHTML=listing()}});document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b)return;if(b.matches('a[href]')){if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault()}const act=b.dataset.act,x=b.dataset.id;if(act==='retry')load();else if(act==='nav')navigate(x);else if(act==='course')navigate('course',x);else if(act==='teacher')navigate('teacher',x);else if(act==='teacher-back')returnToTeacher();else if(act==='review')navigate('review',x);else if(act==='question')navigate('question',x);else if(act==='compose-reply'){navigate('question',x);setReplyComposer(true)}else if(act==='reply-toggle'){const composer=$('reply-composer');if(composer)setReplyComposer(composer.hidden)}else if(act==='toggle-replies')toggleReplies();else if(act==='edit-reply')openEditReply(x);else if(act==='edit-review')openEditReview(x);else if(act==='edit-question')openEditQuestion(x);else if(act==='teacher-add')addReplyTeacher(b.closest('form'));else if(act==='teacher-remove')b.remove();else if(act==='clear'){query='';$('search').value='';$('list').innerHTML=nav==='questions'?questionList():listing();$('search').focus()}else if(act==='post')openForm('review',x?courseById(x):null);else if(act==='post-teacher')openForm('review',{name:'',teacher:x});else if(act==='ask')openForm('question',x?courseById(x):null);else if(act==='collapse-review'){const d=b.closest('details');if(d){d.open=false;const sum=d.querySelector('summary');sum.focus({preventScroll:true});const rect=sum.getBoundingClientRect();if(rect.top<80||rect.bottom>innerHeight)sum.scrollIntoView({block:'center',behavior:'instant'})}}else if(act==='close')$('modal').close();else if(act==='rating'){const form=b.closest('form'),key=b.dataset.key,v=b.dataset.value;form.querySelector(`[name=${key}]`).value=v;for(const m of form.querySelectorAll(`[data-act=rating][data-key=${key}]`)){if(!m.dataset.value)continue;const active=Number(m.dataset.value)<=Number(v);m.classList.toggle('filled',active);m.textContent=key==='recommendation'?(active?'🌕':'🌑'):(active?'★':'☆');m.setAttribute('aria-pressed',String(m.dataset.value===v))}}});


if('scrollRestoration' in history)history.scrollRestoration='manual';
window.addEventListener('hashchange',()=>{if(db)readRoute()});
window.addEventListener('popstate',()=>{if(db)readRoute()});
load();
