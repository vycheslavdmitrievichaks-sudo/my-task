const STORAGE_KEY = 'my-tasks-training-v1'
const accountId = () => {
  try { const s=JSON.parse(localStorage.getItem('my-tasks-session')||'null'); return s?.user?.id ? ':'+s.user.id : ':local' } catch { return ':local' }
}
const storageKey = () => STORAGE_KEY + accountId()
const DAYS = ['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье']
const $ = (root, selector) => root.querySelector(selector)
const uid = () => globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2)
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
const timeNow = () => {
  const d = new Date()
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
}
function load() {
  try {
    let raw = localStorage.getItem(storageKey())
    if (raw === null && accountId() === ':local') { raw = localStorage.getItem(STORAGE_KEY); if (raw !== null) localStorage.setItem(storageKey(), raw) }
    const data = JSON.parse(raw || '{}')
    return { plans:Array.isArray(data.plans)?data.plans:[], workouts:Array.isArray(data.workouts)?data.workouts:[], measurements:Array.isArray(data.measurements)?data.measurements:[] }
  } catch { return {plans:[],workouts:[]} }
}
export function initTraining(root) {
  if (root.dataset.trainingReady === 'true') return
  root.dataset.trainingReady = 'true'
  const state = load()
  root.innerHTML = `
    <div class="page-heading"><p class="eyebrow">СИЛА И ПРОГРЕСС</p><h2>Тренировки</h2><p>Планируй занятия, записывай выполненные упражнения и отслеживай регулярность.</p></div>
    <div class="training-actions"><button type="button" class="btn-add" data-action="start">＋ Начать тренировку</button><button type="button" class="btn-secondary" data-action="new-plan">＋ Создать программу</button></div>
    <div class="training-overview-grid">
      <article class="summary-card"><span>Выполнено тренировок</span><strong data-stat="total">0</strong><small>Завершённых занятий</small></article>
      <article class="summary-card"><span>За эту неделю</span><strong data-stat="week">0</strong><small>Выполненных тренировок</small></article>
      <article class="summary-card"><span>Последняя тренировка</span><strong data-stat="last">—</strong><small data-stat="last-name">Пока нет записей</small></article>
    </div>
    <div class="training-shortcut-grid">
      <button type="button" class="training-shortcut-card" data-open-panel="schedule"><span class="training-shortcut-icon">📅</span><strong>Расписание на неделю</strong><small>Посмотреть план тренировок по дням</small><span class="training-shortcut-arrow">Открыть →</span></button>
      <button type="button" class="training-shortcut-card" data-open-panel="plans"><span class="training-shortcut-icon">📋</span><strong>Мои программы</strong><small>Все сохранённые тренировочные планы</small><span class="training-shortcut-arrow">Открыть →</span></button>
      <button type="button" class="training-shortcut-card" data-open-panel="history"><span class="training-shortcut-icon">🕘</span><strong>История</strong><small>Ранее выполненные тренировки</small><span class="training-shortcut-arrow">Открыть →</span></button>
    </div>
    <dialog class="nutrition-dialog training-dialog training-list-dialog" data-dialog="schedule"><div class="training-dialog-form"><div class="sheet-head"><h2>Расписание на неделю</h2><button type="button" class="sheet-close" data-action="close-panel">×</button></div><div class="training-week" data-list="schedule"></div></div></dialog>
    <dialog class="nutrition-dialog training-dialog training-list-dialog" data-dialog="plans"><div class="training-dialog-form"><div class="sheet-head"><h2>Мои программы</h2><button type="button" class="sheet-close" data-action="close-panel">×</button></div><div class="training-plans" data-list="plans"></div></div></dialog>
    <dialog class="nutrition-dialog training-dialog training-list-dialog" data-dialog="history"><div class="training-dialog-form"><div class="sheet-head"><h2>История тренировок</h2><button type="button" class="sheet-close" data-action="close-panel">×</button></div><div class="training-history" data-list="history"></div></div></dialog>
    <dialog class="nutrition-dialog training-dialog" data-dialog="plan">
      <form class="training-dialog-form" data-form="plan">
        <div class="sheet-head"><h2>Новая программа</h2><button type="button" class="sheet-close" data-action="close">×</button></div>
        <label>Название программы<input name="name" required maxlength="80" placeholder="Например, Грудь + трицепс"></label>
        <label>Дни недели <span class="training-muted">Можно выбрать несколько</span><div class="training-day-picker">${DAYS.map((day,i)=>`<label><input type="checkbox" name="days" value="${i}"><span>${day.slice(0,2)}</span></label>`).join('')}</div></label>
        <label>Упражнения <span class="training-muted">Каждое упражнение с новой строки</span><textarea name="exercises" rows="5" required placeholder="Жим гантелей лёжа&#10;Разводка гантелей&#10;Отжимания"></textarea></label>
        <p class="training-muted">Подходы, повторения и вес можно будет указать отдельно во время выполнения тренировки.</p>
        <div class="finance-dialog-actions"><button type="button" class="btn-secondary" data-action="close">Отмена</button><button type="submit" class="btn-add">Сохранить программу</button></div>
      </form>
    </dialog>
    <dialog class="nutrition-dialog training-dialog training-session-dialog" data-dialog="session">
      <form class="training-dialog-form" data-form="session">
        <div class="sheet-head"><h2>Тренировка</h2><button type="button" class="sheet-close" data-action="close">×</button></div>
        <label>Программа<select name="plan"><option value="">Свободная тренировка</option></select></label>
        <label>Название тренировки<input name="title" maxlength="100" placeholder="Например, Тренировка верх тела"></label>
        <div class="training-time-grid"><label>Дата<input name="date" type="date" required value="${today()}"></label><label>Начало<input name="start" type="time" required value="${timeNow()}"></label><label>Окончание<input name="end" type="time"></label></div>
        <div class="training-session-exercises" data-session-exercises></div>
        <div class="training-inline-actions"><button type="button" class="btn-secondary" data-action="add-exercise">＋ Добавить упражнение</button></div>
        <div class="finance-dialog-actions"><button type="button" class="btn-secondary" data-action="close">Отмена</button><button type="submit" class="btn-add">Сохранить тренировку</button></div>
      </form>
    </dialog>
  `
  const persist = () => {
    // Keep analytics-owned measurements when the workout editor saves its state.
    let latest = {}
    try { latest = JSON.parse(localStorage.getItem(storageKey()) || '{}') || {} } catch {}
    state.measurements = Array.isArray(latest.measurements) ? latest.measurements : (state.measurements || [])
    localStorage.setItem(storageKey(), JSON.stringify(state))
    window.dispatchEvent(new CustomEvent('mytasks:training-data-changed'))
  }
  const list = name => $(root,`[data-list="${name}"]`)
  const planDialog = $(root,'[data-dialog="plan"]')
  const sessionDialog = $(root,'[data-dialog="session"]')
  const planForm = $(root,'[data-form="plan"]')
  const sessionForm = $(root,'[data-form="session"]')
  const exerciseArea = $(root,'[data-session-exercises]')
  const esc = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
  function render() {
    const now = new Date()
    const monday = new Date(now); monday.setHours(0,0,0,0); monday.setDate(monday.getDate()-(monday.getDay()+6)%7)
    const completed = state.workouts.filter(w=>w.status!=='planned'&&w.status!=='in-progress')
    const weekCount = completed.filter(w=>{const d=new Date(w.date+'T12:00:00');return d>=monday}).length
    $(root,'[data-stat="total"]').textContent=completed.length
    $(root,'[data-stat="week"]').textContent=weekCount
    const last=[...completed].sort((a,b)=>(b.date+b.start).localeCompare(a.date+a.start))[0]
    $(root,'[data-stat="last"]').textContent=last?new Date(last.date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'short'}):'—'
    $(root,'[data-stat="last-name"]').textContent=last?(last.title||'Тренировка'):'Пока нет записей'
    list('schedule').innerHTML=DAYS.map((day,i)=>{
      const assigned=state.plans.filter(p=>p.days.includes(i))
      return `<div class="training-week-day"><strong>${day}</strong><div>${assigned.length?assigned.map(p=>`<button type="button" class="training-schedule-chip" data-start-plan="${p.id}">${esc(p.name)} <span>Начать →</span></button>`).join(''):'<span class="training-muted">Нет запланированной тренировки</span>'}</div></div>`
    }).join('')
    list('plans').innerHTML=state.plans.length?state.plans.map(p=>`<article class="training-plan-card"><div><h4>${esc(p.name)}</h4><p>${p.days.length? p.days.map(d=>DAYS[d].slice(0,2)).join(' · '):'Без расписания'} · ${p.exercises.length} упражнений</p><ul>${p.exercises.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div><button type="button" class="btn-add" data-start-plan="${p.id}">Начать</button></article>`).join(''):'<p class="empty-state">Пока нет программ. Создай первую программу тренировок.</p>'
    list('history').innerHTML=state.workouts.length?[...state.workouts].sort((a,b)=>(b.date+b.start).localeCompare(a.date+a.start)).slice(0,12).map(w=>{const completed=w.status!=='planned'&&w.status!=='in-progress';return `<article class="training-history-item"><div><strong>${esc(w.title||'Тренировка')}</strong><span>${new Date(w.date+'T12:00:00').toLocaleDateString('ru-RU')} · ${esc(w.start)}–${esc(w.end||'—')}</span><small>${w.exercises.length} упражнений · ${w.exercises.reduce((n,e)=>n+e.sets.length,0)} подходов · ${completed?'Выполнена':'Запланирована'}</small>${`<button type="button" class="${completed?'btn-secondary':'btn-add'} training-complete-button" data-toggle-workout-status="${w.id}">${completed?'Вернуть в запланированные':'Отметить выполненной'}</button>`}</div></article>`}).join(''):'<p class="empty-state">Здесь появятся сохранённые тренировки.</p>'
  }
  function addExercise(name='') {
    const card=document.createElement('div');card.className='training-exercise-entry'
    card.innerHTML=`<div class="training-exercise-head"><input class="training-exercise-name" required maxlength="100" placeholder="Название упражнения" value="${esc(name)}"><button type="button" class="training-remove-exercise" aria-label="Удалить упражнение">×</button></div><div class="training-set-table"><div class="training-set-head"><span>Подход</span><span>Вес, кг</span><span>Повторения</span><span></span></div><div class="training-sets"></div></div><button type="button" class="training-add-set">＋ Подход</button>`
    exerciseArea.append(card); addSet(card)
  }
  function addSet(card,weight='',reps='') {
    const row=document.createElement('div');row.className='training-set-row'
    row.innerHTML=`<span class="training-set-number"></span><input type="number" min="0" step="0.5" placeholder="0" value="${weight}"><input type="number" min="1" step="1" placeholder="10" value="${reps}"><button type="button" aria-label="Удалить подход">×</button>`
    row.querySelector('button').addEventListener('click',()=>{row.remove();renumber(card)})
    card.querySelector('.training-sets').append(row);renumber(card)
  }
  function renumber(card){card.querySelectorAll('.training-set-row').forEach((row,i)=>row.querySelector('.training-set-number').textContent=i+1)}
  function openSession(planId='') {
    sessionForm.reset()
    sessionForm.elements.date.value=today();sessionForm.elements.start.value=timeNow()
    const select=sessionForm.elements.plan
    select.innerHTML='<option value="">Свободная тренировка</option>'+state.plans.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')
    select.value=planId
    const plan=state.plans.find(p=>p.id===planId)
    sessionForm.elements.title.value=plan?.name||''
    exerciseArea.innerHTML=''
    ;(plan?.exercises||[]).forEach(name=>addExercise(name))
    if(!plan) addExercise()
    sessionDialog.showModal()
  }
  root.addEventListener('click',event=>{
    const action=event.target.closest('[data-action]')?.dataset.action
    if(action==='new-plan'){planForm.reset();planDialog.showModal()}
    if(action==='close-panel')event.target.closest('dialog')?.close()
    const panel=event.target.closest('[data-open-panel]')
    if(panel)root.querySelector('[data-dialog="'+panel.dataset.openPanel+'"]').showModal()
    if(action==='start')openSession()
    if(action==='close'){planDialog.close();sessionDialog.close()}
    if(action==='add-exercise')addExercise()
    const toggleStatus=event.target.closest('[data-toggle-workout-status]')
    if(toggleStatus){const workout=state.workouts.find(w=>w.id===toggleStatus.dataset.toggleWorkoutStatus);if(workout){const completed=workout.status==='planned'||workout.status==='in-progress';workout.status=completed?'completed':'planned';if(completed)workout.completedAt=Date.now();else delete workout.completedAt;persist();render();window.dispatchEvent(new CustomEvent('mytasks:training-saved',{detail:workout}))}return}
    const start=event.target.closest('[data-start-plan]')
    if(start)openSession(start.dataset.startPlan)
    const add=event.target.closest('.training-add-set');if(add)addSet(add.closest('.training-exercise-entry'))
    const remove=event.target.closest('.training-remove-exercise');if(remove)remove.closest('.training-exercise-entry').remove()
  })
  planForm.addEventListener('submit',event=>{
    event.preventDefault()
    const data=new FormData(planForm)
    const exercises=String(data.get('exercises')||'').split('\n').map(x=>x.trim()).filter(Boolean)
    if(!exercises.length)return
    state.plans.push({id:uid(),name:String(data.get('name')).trim(),days:data.getAll('days').map(Number),exercises})
    persist();render();planDialog.close()
  })
  sessionForm.addEventListener('submit',event=>{
    event.preventDefault()
    const exercises=[...exerciseArea.querySelectorAll('.training-exercise-entry')].map(card=>({
      name:card.querySelector('.training-exercise-name').value.trim(),
      sets:[...card.querySelectorAll('.training-set-row')].map(row=>({weight:Number(row.querySelectorAll('input')[0].value)||0,reps:Number(row.querySelectorAll('input')[1].value)||0})).filter(s=>s.reps>0)
    })).filter(e=>e.name)
    if(!exercises.length){alert('Добавь хотя бы одно упражнение.');return}
    const plan=state.plans.find(p=>p.id===sessionForm.elements.plan.value)
    const workout={id:uid(),planId:plan?.id||null,title:sessionForm.elements.title.value.trim()||plan?.name||'Свободная тренировка',date:sessionForm.elements.date.value,start:sessionForm.elements.start.value,end:sessionForm.elements.end.value,exercises,status:'planned'}
    state.workouts.push(workout)
    persist();render()
    window.dispatchEvent(new CustomEvent('mytasks:training-saved',{detail:workout}))
    sessionDialog.close()
  })
  render()
}
