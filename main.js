import './style.css'
import { Capacitor } from '@capacitor/core'
import { SUPABASE_URL, SUPABASE_ANON_KEY as SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js'

const installButton = document.querySelector('#install-button')
const installStatus = document.querySelector('#install-status')
const installCard = document.querySelector('.install-card')
const isNativeApp = Capacitor.isNativePlatform()
let deferredInstallPrompt = null

if (isNativeApp) {
  installCard.hidden = true
} else {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredInstallPrompt = event
    installButton.hidden = false
  })

  installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return
    deferredInstallPrompt.prompt()
    const { outcome } = await deferredInstallPrompt.userChoice
    deferredInstallPrompt = null
    installButton.hidden = true
    if (outcome === 'accepted') installStatus.textContent = 'Приложение установлено. Ищи My Tasks на главном экране.'
  })

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => {
        console.error('Не удалось включить режим приложения:', error)
      })
    })
  }
}

import {
  PRIORITIES,
  CATEGORIES,
  SORTS,
  DEFAULT_PRIORITY,
  DEFAULT_CATEGORY,
  DEFAULT_SORT,
  PRIORITY_BY_VALUE,
  CATEGORY_BY_VALUE,
  isOverdue,
  formatDateTime,
  toDatetimeLocalValue,
  compareTasks,
} from './task-meta.js'

const STORAGE_KEY = 'my-tasks'
const SORT_KEY = 'my-tasks-sort'
const SESSION_KEY = 'my-tasks-session'
const PENDING_SYNC_KEY = 'my-tasks-pending-sync'

/** @type {{ id: string, text: string, done: boolean, createdAt: number, due: number|null, priority: string, category: string }[]} */
let tasks = loadTasks()
let filter = 'all'
let sort = loadSort()
let editingId = null
let syncSession = loadSession()
let syncBusy = false
let syncQueued = false

const form = document.querySelector('#task-form')
const formSlotTop = document.querySelector('#form-slot-top')
const input = document.querySelector('#task-input')
const dueInput = document.querySelector('#task-due')
const categorySelect = document.querySelector('#task-category')
const list = document.querySelector('#task-list')
const emptyState = document.querySelector('#empty-state')
const counterTotal = document.querySelector('#counter-total')
const counterDone = document.querySelector('#counter-done')
const btnClear = document.querySelector('#btn-clear')
const filtersEl = document.querySelector('#filters')
const sortSelect = document.querySelector('#sort-select')
const bottomNav = document.querySelector('#bottom-nav')
const navAdd = document.querySelector('#nav-add')
const navMore = document.querySelector('#nav-more')
const backdrop = document.querySelector('#sheet-backdrop')
const addSheet = document.querySelector('#add-sheet')
const addSheetBody = document.querySelector('#add-sheet-body')
const moreSheet = document.querySelector('#more-sheet')
const moreSheetBody = document.querySelector('#more-sheet-body')
const footerSlot = document.querySelector('#footer-slot')
const syncStatus = document.querySelector('#sync-status')
const syncIndicator = document.querySelector('#sync-indicator')
const syncForm = document.querySelector('#sync-form')
const syncEmail = document.querySelector('#sync-email')
const syncPassword = document.querySelector('#sync-password')
const syncSignup = document.querySelector('#sync-signup')
const syncLogout = document.querySelector('#sync-logout')
const homeTotal = document.querySelector('#home-total')
const homeDone = document.querySelector('#home-done')
const homeActive = document.querySelector('#home-active')
const homeUpcoming = document.querySelector('#home-upcoming')
const homeEmpty = document.querySelector('#home-empty')
const calendarList = document.querySelector('#calendar-list')
const calendarEmpty = document.querySelector('#calendar-empty')
let activePage = 'home'

function isMobile() {
  return window.matchMedia('(max-width: 767px)').matches
}

function createTaskId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function moveFormToSheet() {
  if (isMobile() && formSlotTop.contains(form)) {
    addSheetBody.append(form)
    formSlotTop.hidden = true
  } else if (!isMobile() && addSheetBody.contains(form)) {
    formSlotTop.append(form)
    formSlotTop.hidden = false
    closeSheets()
  }
}

function moveFooter() {
  if (isMobile() && footerSlot.contains(document.querySelector('#app-footer'))) {
    moreSheetBody.append(document.querySelector('#app-footer'))
  } else if (!isMobile() && moreSheetBody.contains(document.querySelector('#app-footer'))) {
    footerSlot.append(document.querySelector('#app-footer'))
    closeSheets()
  }
}

function openSheet(sheet) {
  closeSheets()
  sheet.hidden = false
  backdrop.hidden = false
  requestAnimationFrame(() => {
    sheet.classList.add('is-open')
    backdrop.classList.add('is-open')
  })
  const focusable = sheet.querySelector('input, select, button:not(.sheet-close)')
  if (focusable) {
    focusable.focus()
    focusable.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

function closeSheets() {
  for (const sheet of [addSheet, moreSheet]) {
    sheet.classList.remove('is-open')
    sheet.hidden = true
  }
  backdrop.classList.remove('is-open')
  backdrop.hidden = true
}

navAdd.addEventListener('click', () => openSheet(addSheet))
navMore.addEventListener('click', () => openSheet(moreSheet))
backdrop.addEventListener('click', closeSheets)

for (const closeBtn of document.querySelectorAll('.sheet-close')) {
  closeBtn.addEventListener('click', closeSheets)
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (!addSheet.hidden || !moreSheet.hidden)) closeSheets()
})

window.addEventListener('resize', () => {
  moveFormToSheet()
  moveFooter()
})

syncForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  await authenticate('password')
})

syncSignup.addEventListener('click', async () => {
  if (!syncForm.reportValidity()) return
  await authenticate('signup')
})

syncLogout.addEventListener('click', () => {
  syncSession = null
  localStorage.removeItem(SESSION_KEY)
  updateSyncUI('Вышли из аккаунта. Данные на этом устройстве сохранены.', false)
})

bottomNav.addEventListener('click', (event) => {
  const btn = event.target.closest('.nav-btn')
  if (!btn || btn === navAdd || btn === navMore) return
  if (btn.dataset.page) setPage(btn.dataset.page)
})

document.querySelector('#section-nav').addEventListener('click', (event) => {
  const btn = event.target.closest('[data-page]')
  if (btn) setPage(btn.dataset.page)
})

document.querySelectorAll('[data-open-tasks]').forEach((button) => {
  button.addEventListener('click', () => setPage('tasks'))
})
document.querySelectorAll('[data-open-calendar]').forEach((button) => {
  button.addEventListener('click', () => setPage('calendar'))
})

document.querySelector('.more-links').addEventListener('click', (event) => {
  const button = event.target.closest('[data-open-page]')
  if (!button) return
  const page = button.dataset.openPage
  const labels = {
    nutrition: ['Питание', 'Дневник питания и учёт КБЖУ.'],
    training: ['Тренировки', 'План занятий и отслеживание прогресса.'],
    analytics: ['Аналитика', 'Сводка по задачам, привычкам и целям.'],
    goals: ['Цели', 'Долгосрочные планы и следующие шаги.'],
  }
  const [title, description] = labels[page]
  let view = document.querySelector(`[data-page-content="${page}"]`)
  if (!view) {
    view = document.createElement('section')
    view.className = 'page-section module-page'
    view.dataset.pageContent = page
    view.innerHTML = `<div class="page-heading"><p class="eyebrow">MY TASKS</p><h2></h2><p></p></div><article class="panel-card module-empty"><span class="module-icon">✦</span><h3>Раздел готов к наполнению</h3><p>Сначала соберём удобную основу и синхронизацию, затем подключим данные этого раздела.</p></article>`
    view.querySelector('h2').textContent = title
    view.querySelector('.page-heading > p:last-child').textContent = description
    document.querySelector('.app').append(view)
  }
  closeSheets()
  setPage(page)
})

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = input.value.trim()
  if (!text) return
  tasks.unshift({
    id: createTaskId(),
    text,
    done: false,
    createdAt: Date.now(),
    due: dueInput.value ? new Date(dueInput.value).getTime() : null,
    priority: DEFAULT_PRIORITY,
    category: categorySelect.value,
  })
  input.value = ''
  dueInput.value = ''
  categorySelect.value = DEFAULT_CATEGORY
  saveTasks()
  render()
  if (isMobile()) closeSheets()
})

list.addEventListener('click', (event) => {
  const item = event.target.closest('[data-id]')
  if (!item) return
  const id = item.dataset.id

  if (event.target.closest('.task-check')) {
    const task = tasks.find((t) => t.id === id)
    if (task) task.done = !task.done
    saveTasks()
    render()
  } else if (event.target.closest('.task-edit')) {
    editingId = id
    render()
  } else if (event.target.closest('.task-save')) {
    finishEditing(id)
  } else if (event.target.closest('.task-cancel')) {
    editingId = null
    render()
  } else if (event.target.closest('.task-delete')) {
    tasks = tasks.filter((t) => t.id !== id)
    saveTasks()
    render()
  }
})

list.addEventListener('keydown', (event) => {
  if (!event.target.classList.contains('task-edit-input')) return
  const id = event.target.closest('[data-id]')?.dataset.id
  if (!id) return
  if (event.key === 'Enter') {
    event.preventDefault()
    finishEditing(id)
  } else if (event.key === 'Escape') {
    editingId = null
    render()
  }
})

filtersEl.addEventListener('click', (event) => {
  const btn = event.target.closest('.filter-btn')
  if (!btn) return
  filter = btn.dataset.filter
  render()
})

sortSelect.addEventListener('change', () => {
  sort = sortSelect.value
  saveSort()
  render()
})

btnClear.addEventListener('click', () => {
  const hadDone = tasks.some((t) => t.done)
  if (!hadDone) return
  tasks = tasks.filter((t) => !t.done)
  saveTasks()
  render()
})

function loadTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((t) => t && typeof t.text === 'string' && t.text.trim())
      .map((t) => ({
        id: typeof t.id === 'string' ? t.id : createTaskId(),
        text: t.text.trim(),
        done: t.done === true,
        createdAt:
          typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : Date.now(),
        due:
          typeof t.due === 'number' && Number.isFinite(t.due)
            ? t.due
            : t.due == null
              ? null
              : new Date(t.due).getTime() || null,
        priority: PRIORITY_BY_VALUE.has(t.priority) ? t.priority : DEFAULT_PRIORITY,
        category: CATEGORY_BY_VALUE.has(t.category) ? t.category : DEFAULT_CATEGORY,
      }))
  } catch {
    return []
  }
}

function saveTasks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  } catch {
    // Хранилище недоступно (например, приватный режим) — приложение продолжит работать без сохранения
  }
  if (syncSession && configured()) localStorage.setItem(PENDING_SYNC_KEY, '1')
  void pushTasks()
}

function loadSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
    return saved && typeof saved.access_token === 'string' ? saved : null
  } catch {
    return null
  }
}

function configured() {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY)
}

function updateSyncUI(message, connected = Boolean(syncSession)) {
  syncStatus.textContent = message
  syncIndicator.classList.toggle('is-connected', connected)
  syncLogout.hidden = !syncSession
  syncEmail.disabled = Boolean(syncSession)
  syncPassword.disabled = Boolean(syncSession)
  syncForm.querySelector('button[type="submit"]').hidden = Boolean(syncSession)
  syncSignup.hidden = Boolean(syncSession)
}

async function authenticate(mode) {
  if (!configured()) {
    updateSyncUI('Сначала настройте URL и публичный ключ Supabase в supabase-config.js.', false)
    return
  }
  const endpoint = mode === 'signup' ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password'
  try {
    updateSyncUI(mode === 'signup' ? 'Создаём аккаунт…' : 'Входим…', false)
    const response = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ email: syncEmail.value.trim(), password: syncPassword.value }),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.msg || result.message || result.error_description || 'Не удалось войти')
    if (!result.access_token) {
      updateSyncUI('Проверьте почту и подтвердите регистрацию, затем войдите.', false)
      return
    }
    syncSession = {
      access_token: result.access_token,
      refresh_token: result.refresh_token,
      expires_at: Date.now() + (result.expires_in || 3600) * 1000,
      user: result.user,
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(syncSession))
    await pullTasks()
  } catch (error) {
    updateSyncUI(error.message || 'Ошибка подключения к Supabase.', false)
  }
}

async function refreshSession() {
  if (!syncSession?.refresh_token) return false
  if (syncSession.expires_at > Date.now() + 60_000) return true
  const response = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ refresh_token: syncSession.refresh_token }),
  })
  const result = await response.json()
  if (!response.ok || !result.access_token) {
    syncSession = null
    localStorage.removeItem(SESSION_KEY)
    return false
  }
  syncSession = {
    ...syncSession,
    access_token: result.access_token,
    refresh_token: result.refresh_token,
    expires_at: Date.now() + (result.expires_in || 3600) * 1000,
    user: result.user || syncSession.user,
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(syncSession))
  return true
}

async function supabaseRequest(path, options = {}) {
  if (!await refreshSession()) throw new Error('Войдите в аккаунт для синхронизации.')
  return fetch(`${SUPABASE_URL.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${syncSession.access_token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
}

async function pullTasks() {
  if (!syncSession || !configured() || syncBusy) return
  syncBusy = true
  try {
    updateSyncUI('Загружаем задачи из облака…', false)
    const response = await supabaseRequest(`/rest/v1/my_tasks_data?select=payload&user_id=eq.${encodeURIComponent(syncSession.user.id)}&limit=1`)
    const rows = await response.json()
    if (!response.ok) throw new Error(rows.message || 'Не удалось загрузить задачи')
    if (localStorage.getItem(PENDING_SYNC_KEY) === '1') {
      await writeTasks()
    } else if (rows.length && Array.isArray(rows[0].payload)) {
      tasks = rows[0].payload
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
      render()
    } else {
      await writeTasks()
    }
    updateSyncUI('Синхронизация включена', true)
  } catch (error) {
    updateSyncUI(error.message || 'Ошибка синхронизации.', false)
  } finally {
    syncBusy = false
    drainQueuedSync()
  }
}

async function writeTasks() {
  const response = await supabaseRequest('/rest/v1/my_tasks_data?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: syncSession.user.id, payload: tasks, updated_at: new Date().toISOString() }),
  })
  if (!response.ok) {
    const result = await response.json()
    throw new Error(result.message || 'Не удалось сохранить задачи в облако')
  }
  localStorage.removeItem(PENDING_SYNC_KEY)
}

async function pushTasks() {
  if (!syncSession || !configured()) return
  if (syncBusy) {
    syncQueued = true
    return
  }
  syncBusy = true
  updateSyncUI('Сохраняем изменения…', false)
  try {
    await writeTasks()
    updateSyncUI('Синхронизация включена', true)
  } catch (error) {
    updateSyncUI(error.message || 'Ошибка синхронизации.', false)
  } finally {
    syncBusy = false
    drainQueuedSync()
  }
}

function drainQueuedSync() {
  if (!syncQueued || !syncSession) return
  syncQueued = false
  void pushTasks()
}

function loadSort() {
  const saved = localStorage.getItem(SORT_KEY)
  return SORTS.some((s) => s.value === saved) ? saved : DEFAULT_SORT
}

function saveSort() {
  try {
    localStorage.setItem(SORT_KEY, sort)
  } catch {
    // Без сохранения сортировки приложение продолжит работать
  }
}

function visibleTasks() {
  const visible =
    filter === 'active'
      ? tasks.filter((t) => !t.done)
      : filter === 'done'
        ? tasks.filter((t) => t.done)
        : tasks
  return [...visible].sort((a, b) => compareTasks(a, b, sort))
}

function render() {
  const visible = visibleTasks()

  list.innerHTML = ''
  for (const task of visible) {
    const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
    const item = document.createElement('li')
    item.className =
      'task-item ' +
      priority.className +
      (task.done ? ' is-done' : '') +
      (isOverdue(task) ? ' is-overdue' : '')
    item.dataset.id = task.id

    const check = document.createElement('button')
    check.className = 'task-check'
    check.type = 'button'
    check.setAttribute('aria-label', task.done ? 'Отменить выполнение' : 'Отметить выполненной')
    check.textContent = task.done ? '✓' : ''

    const body = document.createElement('div')
    body.className = 'task-body'

    if (task.id === editingId) {
      renderEditing(item, body, task)
    } else {
      renderView(item, body, task)
    }

    item.append(check, body)
    list.append(item)
  }

  emptyState.hidden = visible.length > 0

  const doneCount = tasks.filter((t) => t.done).length
  counterTotal.textContent = `Всего: ${tasks.length}`
  counterDone.textContent = `Выполнено: ${doneCount}`
  btnClear.disabled = doneCount === 0

  renderDashboard()
  renderCalendar()

  for (const btn of filtersEl.querySelectorAll('.filter-btn')) {
    btn.classList.toggle('is-active', btn.dataset.filter === filter)
  }
  for (const btn of bottomNav.querySelectorAll('.nav-btn[data-filter]')) {
    btn.classList.toggle('is-active', btn.dataset.filter === filter)
  }
}

function setPage(page) {
  if (page === 'more') {
    openSheet(moreSheet)
    return
  }
  activePage = page
  for (const view of document.querySelectorAll('[data-page-content]')) {
    const active = view.dataset.pageContent === page
    view.hidden = !active
    view.classList.toggle('is-active', active)
  }
  for (const btn of document.querySelectorAll('[data-page]')) {
    btn.classList.toggle('is-active', btn.dataset.page === page)
  }
  closeSheets()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function renderDashboard() {
  const done = tasks.filter((task) => task.done).length
  homeTotal.textContent = String(tasks.length)
  homeDone.textContent = String(done)
  homeActive.textContent = String(tasks.length - done)
  const upcoming = tasks
    .filter((task) => !task.done && task.due !== null)
    .sort((a, b) => a.due - b.due)
    .slice(0, 5)
  homeUpcoming.innerHTML = ''
  homeEmpty.hidden = upcoming.length > 0
  for (const task of upcoming) {
    const item = document.createElement('li')
    const title = document.createElement('span')
    const due = document.createElement('time')
    title.textContent = task.text
    due.textContent = formatDateTime(task.due)
    item.append(title, due)
    homeUpcoming.append(item)
  }
}

function renderCalendar() {
  const dueTasks = tasks
    .filter((task) => task.due !== null)
    .sort((a, b) => a.due - b.due)
  calendarList.innerHTML = ''
  calendarEmpty.hidden = dueTasks.length > 0
  for (const task of dueTasks) {
    const item = document.createElement('li')
    item.className = 'calendar-item' + (task.done ? ' is-done' : '')
    const date = document.createElement('time')
    const content = document.createElement('div')
    const title = document.createElement('strong')
    const meta = document.createElement('span')
    date.textContent = new Date(task.due).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
    title.textContent = task.text
    meta.textContent = `${new Date(task.due).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · ${task.done ? 'Выполнена' : 'Запланирована'}`
    content.append(title, meta)
    item.append(date, content)
    calendarList.append(item)
  }
}

function renderView(item, body, task) {
  const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
  const category = CATEGORY_BY_VALUE.get(task.category) ?? CATEGORY_BY_VALUE.get(DEFAULT_CATEGORY)

  const top = document.createElement('div')
  top.className = 'task-top'

  const text = document.createElement('span')
  text.className = 'task-text'
  text.textContent = task.text

  const priorityBadge = document.createElement('span')
  priorityBadge.className = 'badge prio ' + priority.className
  priorityBadge.textContent = priority.label

  top.append(text, priorityBadge)

  const meta = document.createElement('div')
  meta.className = 'task-meta'

  const categoryBadge = document.createElement('span')
  categoryBadge.className = 'badge cat ' + category.className
  categoryBadge.textContent = category.label

  meta.append(categoryBadge)

  const due = document.createElement('span')
  due.className = 'task-due'
  if (task.due !== null) {
    due.textContent = (isOverdue(task) ? 'Просрочено: ' : 'До ') + formatDateTime(task.due)
  } else {
    due.textContent = 'Без срока'
    due.classList.add('no-due')
  }

  meta.append(due)

  const created = document.createElement('time')
  created.className = 'task-date'
  created.dateTime = new Date(task.createdAt).toISOString()
  created.textContent = 'Создано: ' + formatDateTime(task.createdAt)

  const actions = document.createElement('div')
  actions.className = 'task-actions'

  const edit = document.createElement('button')
  edit.className = 'task-edit'
  edit.type = 'button'
  edit.setAttribute('aria-label', 'Редактировать задачу')
  edit.textContent = '✎'

  const del = document.createElement('button')
  del.className = 'task-delete'
  del.type = 'button'
  del.setAttribute('aria-label', 'Удалить задачу')
  del.textContent = '×'

  actions.append(edit, del)

  body.append(top, meta, created, actions)
}

function renderEditing(item, body, task) {
  item.classList.add('is-editing')

  const editInput = document.createElement('input')
  editInput.className = 'task-edit-input'
  editInput.type = 'text'
  editInput.maxLength = 200
  editInput.value = task.text
  editInput.focus()
  editInput.setSelectionRange(editInput.value.length, editInput.value.length)

  const dueEdit = document.createElement('input')
  dueEdit.className = 'task-edit-due'
  dueEdit.type = 'datetime-local'
  dueEdit.value = task.due !== null ? toDatetimeLocalValue(task.due) : ''

  const row = document.createElement('div')
  row.className = 'task-edit-row'

  const priorityEdit = buildSelect(PRIORITIES, task.priority, 'task-edit-priority')
  const categoryEdit = buildSelect(CATEGORIES, task.category, 'task-edit-category')

  row.append(wrapWithLabel(priorityEdit, 'Приоритет'), wrapWithLabel(categoryEdit, 'Категория'))

  const actions = document.createElement('div')
  actions.className = 'task-actions'

  const save = document.createElement('button')
  save.className = 'task-save'
  save.type = 'button'
  save.textContent = 'Сохранить'

  const cancel = document.createElement('button')
  cancel.className = 'task-cancel'
  cancel.type = 'button'
  cancel.textContent = 'Отмена'

  actions.append(save, cancel)

  body.append(editInput, dueEdit, row, actions)
}

function buildSelect(options, selected, className) {
  const select = document.createElement('select')
  select.className = className
  for (const opt of options) {
    const option = document.createElement('option')
    option.value = opt.value
    option.textContent = opt.label
    if (opt.value === selected) option.selected = true
    select.append(option)
  }
  return select
}

function wrapWithLabel(select, label) {
  const wrapper = document.createElement('label')
  wrapper.className = 'task-edit-field'
  const text = document.createElement('span')
  text.textContent = label
  wrapper.append(text, select)
  return wrapper
}

function finishEditing(id) {
  const scope = list.querySelector(`[data-id="${CSS.escape(id)}"]`)
  const inputEl = scope?.querySelector('.task-edit-input')
  const dueEl = scope?.querySelector('.task-edit-due')
  const priorityEl = scope?.querySelector('.task-edit-priority')
  const categoryEl = scope?.querySelector('.task-edit-category')

  const text = inputEl ? inputEl.value.trim() : ''
  const task = tasks.find((t) => t.id === id)
  if (task && text) {
    task.text = text
    task.due = dueEl && dueEl.value ? new Date(dueEl.value).getTime() : null
    if (priorityEl) task.priority = priorityEl.value
    if (categoryEl) task.category = categoryEl.value
  }
  editingId = null
  saveTasks()
  render()
}

categorySelect.append(
  ...CATEGORIES.map((c) => {
    const option = document.createElement('option')
    option.value = c.value
    option.textContent = c.label
    return option
  }),
)
categorySelect.value = DEFAULT_CATEGORY

sortSelect.append(
  ...SORTS.map((s) => {
    const option = document.createElement('option')
    option.value = s.value
    option.textContent = s.label
    return option
  }),
)
sortSelect.value = sort

moveFormToSheet()
moveFooter()
render()
if (!configured()) {
  updateSyncUI('Синхронизация пока не настроена. Пока задачи хранятся на этом устройстве.', false)
} else if (syncSession) {
  void pullTasks()
} else {
  updateSyncUI('Войдите или создайте аккаунт, чтобы включить синхронизацию.', false)
}

window.addEventListener('focus', () => {
  if (syncSession && !syncBusy) void pullTasks()
})

window.setInterval(() => {
  if (syncSession && !syncBusy) void pullTasks()
}, 30_000)
