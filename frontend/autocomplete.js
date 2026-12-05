export function teacherDisplay(value) {
  const name=String(value??'').trim();
  return !name||name==='未提供教師'||name.endsWith('老師')?name:name+'老師';
}
export function createCourseAutocomplete(getCourses) {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm = v => String(v ?? '').normalize('NFKC').trim().toLowerCase();
  const candidates = (key, typed, other) => {
    const q = norm(typed), otherKey = key === 'name' ? 'teacher' : 'name', otherValue = norm(other), values = new Map();
    for (const c of getCourses() || []) {
      const value = String(c[key] ?? '').trim(), k = norm(value);
      if (!k || !(k.includes(q) || (key==='teacher' && norm(teacherDisplay(value)).includes(q)))) continue;
      const related = !!otherValue && (otherKey==='teacher' ? norm(teacherDisplay(c[otherKey]))===norm(teacherDisplay(other)) : norm(c[otherKey])===otherValue);
      if (values.has(k)) values.get(k).related ||= related;
      else values.set(k, {value, related});
    }
    return [...values.values()].sort((a,b) => Number(b.related)-Number(a.related) || Number(norm(b.value).startsWith(q))-Number(norm(a.value).startsWith(q)) || a.value.localeCompare(b.value,'zh-Hant'));
  };
  const field = (key,label,value,required,prefix) => {
    const id = prefix + (key === 'name' ? 'course-name' : 'course-teacher'), listId = id + '-options';
    return `<div class="form-field"><label for="${id}">${label} ${required?'*':'<span class="optional">選填</span>'}</label><div class="ac-wrap"><div class="ac-control ${key==='teacher'?'ac-teacher-control':''}"><input class="field ac-input" id="${id}" name="${key}" value="${esc(value)}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${listId}" autocomplete="off" data-ac-key="${key}" ${required?'required':''} maxlength="160" placeholder="${key==='name'?'輸入或選擇課程名稱':'輸入或選擇教師姓名'}">${key==='teacher'?`<span class="ac-teacher-suffix" aria-hidden="true" ${String(value??'').trim().endsWith('老師')?'hidden':''}>老師</span>`:''}<button type="button" class="ac-toggle" data-ac-toggle aria-label="顯示全部${label}" tabindex="-1">▾</button></div><div class="ac-popup" hidden><div class="ac-options" id="${listId}" role="listbox" aria-label="${label}建議"></div><div class="ac-hint" aria-live="polite"></div></div></div></div>`;
  };
  const courseFields = (c,required=true,_locked=false,prefix='') => `<div class="fields ac-fields">${field('name','課程名稱',c?.name,required,prefix)}${field('teacher','授課教師',c?.teacher,false,prefix)}</div>`;
  function close(wrap) {
    if (!wrap) return;
    wrap.querySelector('.ac-popup').hidden = true;
    const input = wrap.querySelector('[data-ac-key]');
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    wrap.querySelectorAll('[role=option]').forEach(o => o.setAttribute('aria-selected','false'));
  }
  function closeOthers(keep) { document.querySelectorAll('.ac-wrap').forEach(w => { if (w !== keep) close(w); }); }
  function syncTeacherSuffix(input) {
    if (input?.dataset.acKey!=='teacher') return;
    const suffix=input.closest('.ac-wrap').querySelector('.ac-teacher-suffix');
    if(suffix)suffix.hidden=input.value.trim().endsWith('老師');
  }
  function show(input,all=false) {
    if (!input?.matches('[data-ac-key]')) return;
    syncTeacherSuffix(input);
    const wrap=input.closest('.ac-wrap'), popup=wrap.querySelector('.ac-popup'), list=wrap.querySelector('.ac-options'), hint=wrap.querySelector('.ac-hint');
    closeOthers(wrap);
    const key=input.dataset.acKey, other=input.form?.elements.namedItem(key==='name'?'teacher':'name')?.value || '';
    const matches=candidates(key,all?'':input.value,other), total=candidates(key,'',other).length;
    list.replaceChildren();
    for (const [i,c] of matches.slice(0,50).entries()) {
      const option=document.createElement('button'); option.type='button'; option.tabIndex=-1; option.id=list.id+'-'+i; option.className='ac-option'; option.dataset.acValue=c.value;
      option.setAttribute('role','option'); option.setAttribute('aria-selected','false');
      const label=document.createElement('span'); label.textContent=key==='teacher'?teacherDisplay(c.value):c.value; option.append(label);
      if(c.related){const tag=document.createElement('small');tag.textContent=key==='name'?'該教師曾授課':'該課程授課教師';option.append(tag)}
      list.append(option);
    }
    hint.textContent=total===0?'尚無既有資料，可直接輸入新資料。':matches.length===0?`已有 ${total} 筆資料，沒有符合項目，可直接輸入。`:`${matches.length} / ${total} 筆${matches.length>50?'（顯示前 50 筆）':''} · 可點選或自行輸入`;
    popup.hidden=false; input.setAttribute('aria-expanded','true'); input.removeAttribute('aria-activedescendant'); list.scrollTop=0;
  }
  function pick(input,value){input.value=value;syncTeacherSuffix(input);input.focus({preventScroll:true});close(input.closest('.ac-wrap'));input.dispatchEvent(new Event('change',{bubbles:true}));input.dispatchEvent(new CustomEvent('ntue-ac-pick',{bubbles:true}));}
  function bind(){
    document.addEventListener('focusin',e=>{if(e.target.matches('[data-ac-key]'))show(e.target)});
    document.addEventListener('input',e=>{if(e.target.matches('[data-ac-key]'))show(e.target)});
    document.addEventListener('click',e=>{
      const option=e.target.closest('[data-ac-value]');
      if(option){const input=option.closest('.ac-wrap').querySelector('[data-ac-key]');pick(input,option.dataset.acValue);return}
      const toggle=e.target.closest('[data-ac-toggle]');
      if(toggle){const wrap=toggle.closest('.ac-wrap'),input=wrap.querySelector('[data-ac-key]');input.focus({preventScroll:true});show(input,true);return}
      const input=e.target.closest('[data-ac-key]');
      if(input){if(input.closest('.ac-wrap').querySelector('.ac-popup').hidden)show(input);return}
      if(!e.target.closest('.ac-wrap'))closeOthers(null);
    },true);
    document.addEventListener('keydown',e=>{
      const input=e.target;if(!input.matches('[data-ac-key]')||e.isComposing||e.keyCode===229)return;
      const wrap=input.closest('.ac-wrap'),popup=wrap.querySelector('.ac-popup');
      if(e.key==='Tab'){close(wrap);return}
      if(e.key==='Escape'&&!popup.hidden){e.preventDefault();e.stopPropagation();close(wrap);return}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();if(popup.hidden)show(input);const options=[...wrap.querySelectorAll('[role=option]')];if(!options.length)return;
        const cur=options.findIndex(o=>o.getAttribute('aria-selected')==='true'),next=cur<0?(e.key==='ArrowDown'?0:options.length-1):Math.max(0,Math.min(options.length-1,cur+(e.key==='ArrowDown'?1:-1)));
        options.forEach((o,i)=>o.setAttribute('aria-selected',String(i===next)));input.setAttribute('aria-activedescendant',options[next].id);options[next].scrollIntoView({block:'nearest'});return;
      }
      if(e.key==='Enter'&&!popup.hidden){e.preventDefault();const option=wrap.querySelector('[aria-selected=true]');if(option)pick(input,option.dataset.acValue);else close(wrap)}
    });
  }
  return {courseFields,bind,candidates};
}
