const suffix=()=>{try{const s=JSON.parse(localStorage.getItem('my-tasks-session')||'null');return s?.user?.id?':'+s.user.id:':local'}catch{return ':local'}}
const key=name=>'my-tasks-'+name+suffix()
const read=(name,fallback)=>{try{return JSON.parse(localStorage.getItem(key(name))||'null')??fallback}catch{return fallback}}
const save=(name,data)=>localStorage.setItem(key(name),JSON.stringify(data))
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)
const dateKey=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function initProductivity(root){
 if(root.dataset.productivityReady==='true')return
 root.dataset.productivityReady='true'
 const page=root.dataset.pageContent
 const habits=page==='habits'
 let data=habits?read('habits',{items:[],checks:{}}):read('goals',[])
 if(habits&&(!Array.isArray(data.items)||!data.checks))data={items:[],checks:{}}
 if(!habits&&!Array.isArray(data))data=[]
 const today=dateKey()
 root.innerHTML=habits?`
 <div class="page-heading"><p class="eyebrow">РЕГУЛЯРНОСТЬ</p><h2>Привычки</h2><p>Отмечай ежедневные действия и следи за последовательностью.</p></div>
 <div class="productivity-toolbar"><button class="btn-add" type="button" data-add>＋ Новая привычка</button><span class="productivity-date">Сегодня · ${new Date().toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}</span></div>
 <div class="productivity-grid" data-list></div>
 <dialog class="nutrition-dialog training-dialog productivity-dialog" data-dialog><form class="training-dialog-form"><div class="sheet-head"><h2>Новая привычка</h2><button class="sheet-close" type="button" data-close>×</button></div><label>Название<input name="name" required maxlength="70" placeholder="Например, читать 20 минут"></label><label>Заметка<textarea name="note" rows="2" maxlength="300"></textarea></label><div class="finance-dialog-actions"><button class="btn-secondary" type="button" data-close>Отмена</button><button class="btn-add" type="submit">Сохранить</button></div></form></dialog>`:`
 <div class="page-heading"><p class="eyebrow">ДОЛГОСРОЧНЫЙ РОСТ</p><h2>Цели</h2><p>Фиксируй результат, сроки и прогресс по важным направлениям.</p></div>
 <div class="productivity-toolbar"><button class="btn-add" type="button" data-add>＋ Новая цель</button></div>
 <div class="productivity-grid" data-list></div>
 <dialog class="nutrition-dialog training-dialog productivity-dialog" data-dialog><form class="training-dialog-form"><div class="sheet-head"><h2>Новая цель</h2><button class="sheet-close" type="button" data-close>×</button></div><label>Название<input name="name" required maxlength="90" placeholder="Например, накопить финансовую подушку"></label><div class="productivity-fields"><label>Текущий результат<input name="current" type="number" min="0" step="any" value="0" required></label><label>Целевой результат<input name="target" type="number" min="0.01" step="any" required></label></div><label>Единица измерения<input name="unit" maxlength="20" placeholder="руб., кг, занятий..."></label><label>Срок<input name="deadline" type="date"></label><div class="finance-dialog-actions"><button class="btn-secondary" type="button" data-close>Отмена</button><button class="btn-add" type="submit">Сохранить</button></div></form></dialog>`
 const list=root.querySelector('[data-list]'),dialog=root.querySelector('[data-dialog]'),form=dialog.querySelector('form')
 function persist(){save(habits?'habits':'goals',data);window.dispatchEvent(new CustomEvent('mytasks:productivity-changed',{detail:{type:page}}))}
 function render(){
  if(habits){
   list.innerHTML=data.items.length?data.items.map(item=>{const done=(data.checks[today]||[]).includes(item.id);const count=Object.values(data.checks).filter(ids=>ids.includes(item.id)).length;return `<article class="panel-card productivity-card"><div class="productivity-card-head"><div><h3>${esc(item.name)}</h3><p>${esc(item.note||'Ежедневная привычка')}</p></div><button class="btn-danger" type="button" data-delete="${item.id}" aria-label="Удалить привычку">×</button></div><div class="productivity-card-foot"><span>${count} отметок всего</span><button class="${done?'btn-secondary':'btn-add'}" type="button" data-check="${item.id}">${done?'✓ Выполнено сегодня':'Отметить выполнение'}</button></div></article>`}).join(''):'<p class="empty-state">Пока нет привычек. Добавь первую и начни отмечать выполнение каждый день.</p>'
  }else{
   list.innerHTML=data.length?data.map(g=>{const pct=Math.min(100,Math.max(0,Number(g.current)/Number(g.target)*100||0));return `<article class="panel-card productivity-card"><div class="productivity-card-head"><div><h3>${esc(g.name)}</h3><p>${g.deadline?'Срок: '+new Date(g.deadline+'T12:00:00').toLocaleDateString('ru-RU'):'Без срока'}</p></div><button class="btn-danger" type="button" data-delete="${g.id}" aria-label="Удалить цель">×</button></div><div class="productivity-progress"><div><strong>${esc(g.current)} / ${esc(g.target)} ${esc(g.unit)}</strong><span>${Math.round(pct)}%</span></div><div class="finance-obligation-track"><span style="width:${pct}%"></span></div></div><div class="productivity-card-foot productivity-progress-entry"><label class="productivity-add-label">Добавить<input type="number" min="0.01" step="any" inputmode="decimal" placeholder="Например, 500" data-progress-amount="${g.id}"></label><button class="btn-add" type="button" data-add-progress="${g.id}">Добавить</button></div></article>`}).join(''):'<p class="empty-state">Пока нет целей. Добавь первую, укажи измеримый результат и срок.</p>'
  }
 }
 root.addEventListener('click',e=>{
  if(e.target.closest('[data-add]')){form.reset();dialog.showModal();return}
  if(e.target.closest('[data-close]')){dialog.close();return}
  const del=e.target.closest('[data-delete]');if(del){if(!confirm('Удалить запись?'))return;if(habits)data.items=data.items.filter(x=>x.id!==del.dataset.delete);else data=data.filter(x=>x.id!==del.dataset.delete);persist();render();return}
  const check=e.target.closest('[data-check]');if(check){const id=check.dataset.check;const arr=data.checks[today]||[];data.checks[today]=arr.includes(id)?arr.filter(x=>x!==id):[...arr,id];persist();render();return}
  const addProgress=e.target.closest('[data-add-progress]');if(addProgress){const g=data.find(x=>x.id===addProgress.dataset.addProgress);const field=root.querySelector('[data-progress-amount="'+addProgress.dataset.addProgress+'"]');const amount=Number(field?.value);if(g&&Number.isFinite(amount)&&amount>0){g.current=Number(g.current||0)+amount;persist();render()}else if(field){field.focus();field.setCustomValidity('Введи число больше нуля.');field.reportValidity();field.setCustomValidity('')}return}
 })
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()})
 form.addEventListener('submit',e=>{e.preventDefault();const fd=new FormData(form),name=String(fd.get('name')||'').trim();if(!name)return;if(habits)data.items.push({id:uid(),name,note:String(fd.get('note')||'').trim(),createdAt:Date.now()});else{const target=Number(fd.get('target'));if(!(target>0))return;data.push({id:uid(),name,current:Number(fd.get('current'))||0,target,unit:String(fd.get('unit')||'').trim(),deadline:String(fd.get('deadline')||''),createdAt:Date.now()})}persist();render();dialog.close()})
 render()
}
