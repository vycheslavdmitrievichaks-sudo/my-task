const $=(root,s)=>root.querySelector(s)
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}}
const accountSuffix=()=>{try{const s=JSON.parse(localStorage.getItem('my-tasks-session')||'null');return s?.user?.id?':'+s.user.id:':local'}catch{return ':local'}}
const dateKey=d=>{const x=new Date(d);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')}
const mondayOf=d=>{const x=new Date(d);x.setHours(0,0,0,0);x.setDate(x.getDate()-(x.getDay()+6)%7);return x}
const fmt=n=>Math.round(Number(n)||0).toLocaleString('ru-RU')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function initAnalytics(root){
 if(root.dataset.analyticsReady==='true')return
 root.innerHTML=`
 <div class="page-heading"><p class="eyebrow">MY TASKS · СТАТИСТИКА</p><h2>Аналитика</h2><p>Смотри на результаты, регулярность и изменения за выбранный период.</p></div>
 <div class="analytics-toolbar"><div class="analytics-periods"><button class="btn-secondary is-active" data-period="week">Неделя</button><button class="btn-secondary" data-period="month">Месяц</button><button class="btn-secondary" data-period="year">Год</button><button class="btn-secondary" data-period="all">Всё время</button></div><div class="analytics-dates"><label>С <input type="date" data-date="from"></label><label>По <input type="date" data-date="to"></label></div></div>
 <div class="analytics-kpis">
 <article class="summary-card"><span>Задачи выполнены</span><strong data-kpi="tasks">0%</strong><small data-kpi-sub="tasks">0 из 0</small></article>
 <article class="summary-card"><span>Тренировки</span><strong data-kpi="workouts">0</strong><small data-kpi-sub="workouts">За период</small></article>
 <article class="summary-card"><span>Дисциплина</span><strong data-kpi="days">0</strong><small>Активных дней</small></article>
 <article class="summary-card"><span>Питание подряд</span><strong data-kpi="nutrition-streak">0</strong><small>Дней без пропусков</small></article>
 <article class="summary-card"><span>Всего дней с записями</span><strong data-kpi="nutrition">0</strong><small>За выбранный период</small></article>
 </div>
 <div class="analytics-grid">
 <section class="panel-card analytics-panel analytics-hover-tab"><div class="panel-heading"><div><p class="eyebrow">ДИНАМИКА</p><h3>Активность по дням</h3></div></div><div class="analytics-chart" data-chart></div></section>
 <section class="panel-card analytics-panel analytics-hover-tab"><div class="panel-heading"><div><p class="eyebrow">РЕЗУЛЬТАТЫ</p><h3>Что сделано</h3></div></div><div class="analytics-breakdown" data-breakdown></div></section>
 </div>
 <section class="panel-card analytics-panel"><div class="panel-heading"><div><p class="eyebrow">ТРЕНИРОВКИ</p><h3>Объём выполненной работы</h3></div></div><div class="analytics-training-stats" data-training-stats></div></section>
 <section class="panel-card analytics-panel"><div class="panel-heading"><div><p class="eyebrow">ФИНАНСЫ</p><h3>Доходы и расходы</h3></div></div><div class="analytics-finance" data-finance></div><p class="analytics-note">Показатели считаются по датам записей и платежей в выбранном периоде.</p></section>
 <p class="analytics-note">Аналитика использует данные, уже сохранённые в My Tasks на этом устройстве. Пустые разделы не подменяются примерными значениями.</p>`
 let period='week'
 const fromInput=$ (root,'[data-date="from"]'),toInput=$(root,'[data-date="to"]')
 function range(){
  const now=new Date(),end=new Date(now);end.setHours(23,59,59,999)
  let start=new Date(now);if(period==='week')start=mondayOf(now);else if(period==='month')start=new Date(now.getFullYear(),now.getMonth(),1);else if(period==='year')start=new Date(now.getFullYear(),0,1);else start=new Date(2000,0,1)
  if(fromInput.value)start=new Date(fromInput.value+'T00:00:00')
  if(toInput.value){end.setTime(new Date(toInput.value+'T23:59:59').getTime())}
  return {start,end}
 }
 function render(){
  const {start,end}=range(),inRange=v=>{if(!v)return false;const d=typeof v==='number'?new Date(v):new Date(v+'T12:00:00');return d>=start&&d<=end}
  const tasks=read('my-tasks'+accountSuffix(),[]).filter(t=>inRange(t.due??t.createdAt))
  const done=tasks.filter(t=>t.done).length
  const workoutsData=read('my-tasks-training-v1'+accountSuffix(),{}),workouts=(Array.isArray(workoutsData.workouts)?workoutsData.workouts:[]).filter(w=>w.status!=='planned'&&w.status!=='in-progress'&&inRange(w.date))
  const nutrition=read('my-tasks-nutrition-days'+accountSuffix(),{})
  const habitData=read('my-tasks-habits'+accountSuffix(),{items:[],checks:{}})
  const goalsData=read('my-tasks-goals'+accountSuffix(),[])
  const nutritionDays=Object.entries(nutrition).filter(([date,d])=>inRange(date)&&Array.isArray(d.entries)&&d.entries.length)
  const finance=read('my-tasks-finance'+accountSuffix(),{entries:[],payments:[],obligations:[]})
  const entries=(finance.entries||[]).filter(x=>inRange(x.date))
  const payments=(finance.payments||[]).filter(x=>!x.paid&&inRange(x.date))
  const obligations=Array.isArray(finance.obligations)?finance.obligations:[]
  const income=entries.filter(x=>x.type==='income').reduce((n,x)=>n+Number(x.amount||0),0)
  const expenses=entries.filter(x=>x.type==='expense').reduce((n,x)=>n+Number(x.amount||0),0)+payments.reduce((n,x)=>n+Number(x.amount||0),0)
  const active=new Set([...tasks.filter(t=>t.done).map(t=>dateKey(t.due??t.createdAt)),...workouts.map(w=>w.date),...nutritionDays.map(([d])=>d),...Object.entries(habitData.checks||{}).filter(([d,ids])=>inRange(d)&&Array.isArray(ids)&&ids.length).map(([d])=>d)])
  $(root,'[data-kpi="tasks"]').textContent=(tasks.length?Math.round(done/tasks.length*100):0)+'%'
  $(root,'[data-kpi-sub="tasks"]').textContent=done+' из '+tasks.length+' задач'
  $(root,'[data-kpi="workouts"]').textContent=workouts.length
  $(root,'[data-kpi-sub="workouts"]').textContent=workouts.reduce((n,w)=>n+w.exercises.reduce((a,e)=>a+e.sets.length,0),0)+' подходов'
  $(root,'[data-kpi="days"]').textContent=active.size
  const nutritionDates=nutritionDays.map(([date])=>date).sort();
  let nutritionStreak=0;
  if(nutritionDates.length){
   const latest=new Date(nutritionDates[nutritionDates.length-1]+'T12:00:00');
   const cursor=new Date(latest);
   for(let i=nutritionDates.length-1;i>=0;i--){
    if(dateKey(cursor)!==nutritionDates[i])break;
    nutritionStreak++;cursor.setDate(cursor.getDate()-1);
   }
  }
  $(root,'[data-kpi="nutrition-streak"]').textContent=nutritionStreak;
  $(root,'[data-kpi="nutrition"]').textContent=nutritionDays.length;
  const days=[],cursor=new Date(start);cursor.setHours(12,0,0,0)
  const maxDays=Math.min(366,Math.max(1,Math.ceil((end-start)/86400000)+1))
  for(let i=0;i<maxDays;i++){const key=dateKey(cursor);const taskCount=tasks.filter(t=>t.done&&dateKey(t.due??t.createdAt)===key).length;const workoutCount=workouts.filter(w=>w.date===key).length;const habitCount=(habitData.checks?.[key]||[]).length;days.push({key,label:cursor.toLocaleDateString('ru-RU',{day:'numeric',month:'short'}),value:taskCount+workoutCount+habitCount});cursor.setDate(cursor.getDate()+1)}
  const shown=days.length>31?days.filter((_,i)=>i%Math.ceil(days.length/31)===0):days
  $(root,'[data-chart]').innerHTML=shown.length?shown.map(d=>`<div class="analytics-bar-col" title="${d.label}: ${d.value}"><span>${d.value||''}</span><div class="analytics-bar-track"><i style="height:${Math.max(4,d.value/(Math.max(1,...shown.map(x=>x.value))*1)*100)}%"></i></div><small>${esc(d.label)}</small></div>`).join(''):'<p class="empty-state">Нет данных за период.</p>'
  const habitChecks=Object.entries(habitData.checks||{}).filter(([d,ids])=>inRange(d)&&Array.isArray(ids)).reduce((n,[,ids])=>n+ids.length,0)
  const completedGoals=Array.isArray(goalsData)?goalsData.filter(g=>Number(g.current)>=Number(g.target)).length:0
  const averageGoalProgress=Array.isArray(goalsData)&&goalsData.length?Math.round(goalsData.reduce((n,g)=>n+Math.min(100,Math.max(0,Number(g.current)/Number(g.target)*100||0)),0)/goalsData.length):0
  const debtBalance=obligations.reduce((n,x)=>n+Math.max(0,Number(x.currentBalance)||0),0)
  const debtMonthly=obligations.reduce((n,x)=>n+Math.max(0,Number(x.monthlyPayment)||0),0)
  const breakdown=[['Выполнено задач',done],['Осталось задач',tasks.length-done],['Тренировок',workouts.length],['Дней с питанием',nutritionDays.length],['Отметок привычек',habitChecks],['Достигнуто целей',completedGoals],['Средний прогресс целей',averageGoalProgress+'%'],['Остаток обязательств',fmt(debtBalance)+' ₽'],['Платежи по обязательствам в месяц',fmt(debtMonthly)+' ₽']]
  $(root,'[data-breakdown]').innerHTML=breakdown.map(([label,value])=>`<div class="analytics-line"><span>${label}</span><strong>${value}</strong></div>`).join('')
  const exerciseCount=workouts.reduce((n,w)=>n+w.exercises.length,0),sets=workouts.reduce((n,w)=>n+w.exercises.reduce((a,e)=>a+e.sets.length,0),0),volume=workouts.reduce((n,w)=>n+w.exercises.reduce((a,e)=>a+e.sets.reduce((b,s)=>b+(Number(s.weight)||0)*(Number(s.reps)||0),0),0),0)
  $(root,'[data-training-stats]').innerHTML=[['Упражнений',exerciseCount],['Подходов',sets],['Тоннаж (кг × повторы)',fmt(volume)+' кг']].map(([l,v])=>`<div class="analytics-line"><span>${l}</span><strong>${v}</strong></div>`).join('')
  $(root,'[data-finance]').innerHTML=[['Доходы',fmt(income)+' ₽'],['Расходы и неоплаченные платежи',fmt(expenses)+' ₽'],['Разница',fmt(income-expenses)+' ₽']].map(([l,v])=>`<div class="analytics-line"><span>${l}</span><strong>${v}</strong></div>`).join('')
 }
 root.addEventListener('click',e=>{const b=e.target.closest('[data-period]');if(!b)return;period=b.dataset.period;root.querySelectorAll('[data-period]').forEach(x=>x.classList.toggle('is-active',x===b));fromInput.value='';toInput.value='';render()})
 fromInput.addEventListener('change',render);toInput.addEventListener('change',render)
 ;['mytasks:tasks-changed','mytasks:finance-changed','mytasks:nutrition-changed','mytasks:training-data-changed','mytasks:productivity-changed'].forEach(name=>window.addEventListener(name,render))
 render()
 root.dataset.analyticsReady='true'
}
