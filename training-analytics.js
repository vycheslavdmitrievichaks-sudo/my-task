const KEY='my-tasks-training-v1';
const accountId=()=>{try{const s=JSON.parse(localStorage.getItem('my-tasks-session')||'null');return s?.user?.id?':'+s.user.id:':local'}catch{return ':local'}};
const storageKey=()=>KEY+accountId();
const $=(s,r)=>r.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
export function initTrainingAnalytics(root){
 if(root.dataset.trainingAnalyticsReady==='1')return;root.dataset.trainingAnalyticsReady='1';
 let data={};try{let raw=localStorage.getItem(storageKey());if(raw===null&&accountId()===':local'){raw=localStorage.getItem(KEY);if(raw!==null)localStorage.setItem(storageKey(),raw)}data=JSON.parse(raw||'{}')||{}}catch{}
 data.measurements=Array.isArray(data.measurements)?data.measurements:[];data.workouts=Array.isArray(data.workouts)?data.workouts:[];
 const save=()=>{
  let latest={};try{latest=JSON.parse(localStorage.getItem(storageKey())||'{}')||{}}catch{}
  data.workouts=Array.isArray(latest.workouts)?latest.workouts:(data.workouts||[]);
  data.plans=Array.isArray(latest.plans)?latest.plans:(data.plans||[]);
  localStorage.setItem(storageKey(),JSON.stringify(data));
  window.dispatchEvent(new CustomEvent('mytasks:training-data-changed'));
};
 const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
 const shortcuts=document.createElement('div');shortcuts.className='training-shortcut-grid training-analytics-shortcuts';
 shortcuts.innerHTML='<button type="button" class="training-shortcut-card" data-ta-open="measurements"><span class="training-shortcut-icon">📏</span><strong>Замеры тела</strong><small>Объёмы и динамика физических параметров</small><span class="training-shortcut-arrow">Открыть →</span></button><button type="button" class="training-shortcut-card" data-ta-open="strength"><span class="training-shortcut-icon">📈</span><strong>Силовые показатели</strong><small>Рабочие веса, подходы и тренировочный объём</small><span class="training-shortcut-arrow">Открыть →</span></button>';
 const section=document.createElement('dialog');section.className='nutrition-dialog training-dialog training-list-dialog training-analytics-dialog';section.innerHTML='<div class="training-dialog-form"><div class="sheet-head"><div><p class="eyebrow">ФИЗИЧЕСКИЙ ПРОГРЕСС</p><h2>Замеры тела</h2></div><button type="button" class="sheet-close" data-ta-close>×</button></div><div class="training-inline-actions"><button type="button" class="btn-add" data-ta-add>＋ Добавить замеры</button></div><div class="training-measurement-summary" data-ta-summary></div><div class="training-measurement-chart" data-ta-chart></div><div class="training-measurement-history" data-ta-history></div></div>';
 const strength=document.createElement('dialog');strength.className='nutrition-dialog training-dialog training-list-dialog training-analytics-dialog';strength.innerHTML='<div class="training-dialog-form"><div class="sheet-head"><div><p class="eyebrow">АНАЛИТИКА УПРАЖНЕНИЙ</p><h2>Силовые показатели</h2></div><button type="button" class="sheet-close" data-ta-close>×</button></div><div data-ta-strength></div></div>';
 const dialog=document.createElement('dialog');dialog.className='nutrition-dialog training-dialog';
 dialog.innerHTML='<form class="training-dialog-form"><div class="sheet-head"><h2>Новые замеры</h2><button type="button" class="sheet-close" data-ta-close>×</button></div><label>Дата<input name="date" type="date" required></label><div class="training-measurement-inputs">'+[['chest','Грудь'],['back','Спина'],['waist','Талия'],['biceps','Бицепс'],['legs','Ноги']].map(x=>'<label>'+x[1]+', см<input name="'+x[0]+'" type="number" min="0" max="300" step="0.1" placeholder="Необязательно"></label>').join('')+'</div><p class="training-muted">Заполняй только измеренные показатели и старайся измерять их одинаковым способом.</p><div class="finance-dialog-actions"><button type="button" class="btn-secondary" data-ta-close>Отмена</button><button type="submit" class="btn-add">Сохранить</button></div></form>';
 root.append(shortcuts,section,strength,dialog);
 const form=dialog.querySelector('form');
 function render(){
 const fields=[['chest','Грудь'],['back','Спина'],['waist','Талия'],['biceps','Бицепс'],['legs','Ноги']];
 const rows=data.measurements.slice().sort((a,b)=>a.date.localeCompare(b.date));const last=rows.at(-1),prev=rows.at(-2);
 $('[data-ta-summary]',section).innerHTML=last?fields.map(([k,n])=>{const v=last[k],p=prev&&prev[k];const d=v!=null&&p!=null?Number(v)-Number(p):null;return '<div class="training-measurement-tile"><span>'+n+'</span><strong>'+(v==null?'—':v+' см')+'</strong><small>'+(d==null?'Нет сравнения':(d>0?'+':'')+d.toFixed(1)+' см к прошлому')+'</small></div>'}).join(''):'<p class="empty-state">Добавь первые замеры, чтобы видеть динамику объёмов.</p>';
 $('[data-ta-chart]',section).innerHTML=fields.map(([k,n])=>{const pts=rows.filter(x=>x[k]!=null).slice(-8);if(!pts.length)return '';const vals=pts.map(x=>Number(x[k])),lo=Math.min(...vals),hi=Math.max(...vals),span=hi-lo||1;return '<div class="training-measurement-series"><div><strong>'+n+'</strong><span>'+vals.at(-1)+' см</span></div><div class="training-measurement-bars">'+pts.map(x=>'<div title="'+x.date+': '+x[k]+' см"><i style="height:'+(25+(Number(x[k])-lo)/span*75)+'%"></i><small>'+new Date(x.date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'})+'</small></div>').join('')+'</div></div>'}).join('')||'<p class="training-muted">Графики появятся после замеров.</p>';
 $('[data-ta-history]',section).innerHTML=rows.slice().reverse().slice(0,6).map(x=>'<div class="training-measurement-row"><strong>'+x.date+'</strong><span>'+fields.filter(([k])=>x[k]!=null).map(([k,n])=>n+': '+x[k]+' см').join(' · ')+'</span></div>').join('');
 const map={};data.workouts.filter(w=>w.status!=='planned'&&w.status!=='in-progress').forEach(w=>(w.exercises||[]).forEach(e=>{const x=map[e.name]||(map[e.name]={best:0,volume:0,sets:0});(e.sets||[]).forEach(s=>{x.best=Math.max(x.best,Number(s.weight)||0);x.volume+=(Number(s.weight)||0)*(Number(s.reps)||0);x.sets++})}));
 const ex=Object.entries(map).sort((a,b)=>b[1].best-a[1].best);
 $('[data-ta-strength]',strength).innerHTML=ex.length?ex.map(([n,x])=>'<div class="training-strength-row"><strong>'+esc(n)+'</strong><span>Лучший вес: '+x.best+' кг</span><span>'+x.sets+' подходов</span><span>'+Math.round(x.volume).toLocaleString('ru-RU')+' кг × повторы</span></div>').join(''):'<p class="empty-state">Записывай вес и повторения — здесь появится динамика по упражнениям.</p>';
 }
 shortcuts.addEventListener('click',e=>{const b=e.target.closest('[data-ta-open]');if(!b)return;(b.dataset.taOpen==='measurements'?section:strength).showModal()});
 [section,strength,dialog].forEach(d=>d.addEventListener('click',e=>{if(e.target.closest('[data-ta-close]'))d.close()}));
 section.addEventListener('click',e=>{if(e.target.closest('[data-ta-add]')){form.reset();form.elements.date.value=new Date().toISOString().slice(0,10);dialog.showModal()}});
 dialog.addEventListener('click',e=>{if(e.target.closest('[data-ta-close]'))dialog.close()});
 form.addEventListener('submit',e=>{e.preventDefault();const fd=new FormData(form),x={id:uid(),date:String(fd.get('date'))};['chest','back','waist','biceps','legs'].forEach(k=>{const v=String(fd.get(k)||'').trim();x[k]=v===''?null:Number(v)});if(!['chest','back','waist','biceps','legs'].some(k=>x[k]!=null)){alert('Укажи хотя бы один замер.');return}data.measurements.push(x);save();render();dialog.close()});
 render();
 window.addEventListener('mytasks:training-data-changed',()=>{
  try{
   const latest=JSON.parse(localStorage.getItem(storageKey())||'{}')||{};
   data.measurements=Array.isArray(latest.measurements)?latest.measurements:[];
   data.workouts=Array.isArray(latest.workouts)?latest.workouts:[];
   render();
  }catch{}
 });
}