const STORAGE_KEY = 'my-tasks-health'

function accountSuffix() {
  try {
    const session = JSON.parse(localStorage.getItem('my-tasks-session') || 'null')
    return session?.user?.id ? ':' + session.user.id : ':local'
  } catch {
    return ':local'
  }
}

function storageKey() {
  return STORAGE_KEY + accountSuffix()
}

function readData() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey()) || '{}')
    return {
      stepGoal: Math.max(1000, Math.min(50000, Number(value.stepGoal) || 10000)),
      days: value.days && typeof value.days === 'object' ? value.days : {},
    }
  } catch {
    return { stepGoal: 10000, days: {} }
  }
}

function localDateKey(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return y + '-' + m + '-' + d
}

function formatDuration(minutes) {
  const value = Math.max(0, Number(minutes) || 0)
  const hours = Math.floor(value / 60)
  const mins = value % 60
  return hours ? hours + ' ч ' + mins + ' мин' : mins + ' мин'
}

function sleepMinutes(start, end) {
  if (!start || !end) return 0
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  let diff = (eh * 60 + em) - (sh * 60 + sm)
  if (diff <= 0) diff += 24 * 60
  return diff
}

export function initHealth(view, onChange = () => {}) {
  if (view.dataset.healthInitialized === '1') return
  view.dataset.healthInitialized = '1'
  let data = readData()
  const today = localDateKey()
  const todayData = () => data.days[today] || {}
  const heading = view.querySelector('.page-heading')
  if (heading) {
    heading.querySelector('h2').textContent = 'Здоровье'
    heading.querySelector('p:last-child').textContent = 'Активность и режим сна — простая ежедневная статистика.'
  }

  view.querySelector('.module-empty')?.remove()
  let content = view.querySelector('.health-content')
  if (!content) {
    content = document.createElement('div')
    content.className = 'health-content'
    content.innerHTML = `
      <div class="health-disclaimer">Показатели пока вводятся вручную. Это дневник самонаблюдения, а не медицинское измерение.</div>
      <div class="health-summary-grid">
        <article class="panel-card health-stat-card">
          <div class="health-stat-heading"><span class="health-stat-icon">👟</span><span>Шаги сегодня</span></div>
          <strong id="health-steps-value">0</strong>
          <div class="health-progress-track"><span id="health-steps-progress"></span></div>
          <small id="health-steps-caption">Цель: 10 000 шагов</small>
        </article>
        <article class="panel-card health-stat-card">
          <div class="health-stat-heading"><span class="health-stat-icon">🌙</span><span>Сон</span></div>
          <strong id="health-sleep-value">—</strong>
          <small id="health-sleep-caption">Добавь время сна и пробуждения</small>
        </article>
        <article class="panel-card health-stat-card">
          <div class="health-stat-heading"><span class="health-stat-icon">🚶</span><span>Активное время</span></div>
          <strong id="health-active-value">0 мин</strong>
          <small>Время движения за день</small>
        </article>
      </div>
      <div class="health-columns">
        <form class="panel-card health-form" id="health-activity-form">
          <div class="panel-heading"><div><p class="eyebrow">АКТИВНОСТЬ</p><h3>Данные за сегодня</h3></div></div>
          <label><span>Количество шагов</span><input id="health-steps-input" type="number" min="0" max="100000" step="1" inputmode="numeric" placeholder="Например, 7500"></label>
          <label><span>Активное время, минут</span><input id="health-active-input" type="number" min="0" max="1440" step="1" inputmode="numeric" placeholder="Например, 45"></label>
          <label><span>Цель по шагам</span><input id="health-goal-input" type="number" min="1000" max="50000" step="500" inputmode="numeric"></label>
          <button type="submit" class="primary-action">Сохранить активность</button>
          <p class="health-feedback" id="health-activity-feedback" aria-live="polite"></p>
        </form>
        <form class="panel-card health-form" id="health-sleep-form">
          <div class="panel-heading"><div><p class="eyebrow">РЕЖИМ СНА</p><h3>Время сна</h3></div></div>
          <label><span>Время отхода ко сну</span><input id="health-sleep-start" type="time" required></label>
          <label><span>Время пробуждения</span><input id="health-sleep-end" type="time" required></label>
          <p class="health-sleep-hint">Если пробуждение было утром следующего дня, длительность рассчитается автоматически.</p>
          <button type="submit" class="primary-action">Сохранить сон</button>
          <p class="health-feedback" id="health-sleep-feedback" aria-live="polite"></p>
        </form>
      </div>
      <article class="panel-card health-history-card">
        <div class="panel-heading"><div><p class="eyebrow">ПОСЛЕДНИЕ 7 ДНЕЙ</p><h3>История активности</h3></div></div>
        <div class="health-history-list" id="health-history-list"></div>
      </article>
    `
    view.append(content)
  }

  const $ = (id) => content.querySelector('#' + id)
  function persist() {
    localStorage.setItem(storageKey(), JSON.stringify(data))
    try { onChange() } catch (error) { console.warn('Не удалось отправить здоровье в синхронизацию:', error) }
  }

  function render() {
    data = readData()
    const entry = todayData()
    const steps = Number(entry.steps) || 0
    const active = Number(entry.activeMinutes) || 0
    const goal = data.stepGoal
    const sleep = Number(entry.sleepMinutes) || 0
    $('health-steps-value').textContent = steps.toLocaleString('ru-RU')
    $('health-steps-progress').style.width = Math.min(100, steps / goal * 100) + '%'
    $('health-steps-caption').textContent = Math.round(steps / goal * 100) + '% от цели · ' + goal.toLocaleString('ru-RU') + ' шагов'
    $('health-active-value').textContent = formatDuration(active)
    $('health-sleep-value').textContent = sleep ? formatDuration(sleep) : '—'
    $('health-sleep-caption').textContent = sleep
      ? (entry.sleepStart || '') + ' — ' + (entry.sleepEnd || '') + ' · записано вручную'
      : 'Добавь время сна и пробуждения'
    $('health-steps-input').value = entry.steps ?? ''
    $('health-active-input').value = entry.activeMinutes ?? ''
    $('health-goal-input').value = goal
    $('health-sleep-start').value = entry.sleepStart || ''
    $('health-sleep-end').value = entry.sleepEnd || ''

    const history = $('health-history-list')
    history.innerHTML = ''
    for (let offset = 6; offset >= 0; offset--) {
      const date = new Date()
      date.setDate(date.getDate() - offset)
      const key = localDateKey(date)
      const day = data.days[key] || {}
      const daySteps = Number(day.steps) || 0
      const row = document.createElement('div')
      row.className = 'health-history-row'
      const label = document.createElement('span')
      label.textContent = offset === 0 ? 'Сегодня' : date.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric' })
      const bar = document.createElement('div')
      bar.className = 'health-history-track'
      const fill = document.createElement('span')
      fill.style.width = Math.min(100, daySteps / goal * 100) + '%'
      bar.append(fill)
      const value = document.createElement('strong')
      value.textContent = daySteps ? daySteps.toLocaleString('ru-RU') : '—'
      row.append(label, bar, value)
      history.append(row)
    }
  }

  $('health-activity-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const steps = Number($('health-steps-input').value)
    const activeMinutes = Number($('health-active-input').value)
    const goal = Number($('health-goal-input').value)
    if (!Number.isFinite(steps) || steps < 0 || steps > 100000 ||
        !Number.isFinite(activeMinutes) || activeMinutes < 0 || activeMinutes > 1440 ||
        !Number.isFinite(goal) || goal < 1000 || goal > 50000) {
      $('health-activity-feedback').textContent = 'Проверь значения: шаги до 100 000, активность до 1 440 минут, цель от 1 000 до 50 000.'
      return
    }
    data.days[today] = { ...todayData(), steps: Math.round(steps), activeMinutes: Math.round(activeMinutes) }
    data.stepGoal = Math.round(goal)
    persist()
    $('health-activity-feedback').textContent = 'Активность сохранена.'
    render()
  })

  $('health-sleep-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const start = $('health-sleep-start').value
    const end = $('health-sleep-end').value
    const minutes = sleepMinutes(start, end)
    if (!minutes || minutes > 24 * 60) {
      $('health-sleep-feedback').textContent = 'Укажи корректное время сна и пробуждения.'
      return
    }
    data.days[today] = { ...todayData(), sleepStart: start, sleepEnd: end, sleepMinutes: minutes }
    persist()
    $('health-sleep-feedback').textContent = 'Данные сна сохранены.'
    render()
  })

  render()
}
