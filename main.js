import './style.css'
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

/** @type {{ id: string, text: string, done: boolean, createdAt: number, due: number|null, priority: string, category: string }[]} */
let tasks = loadTasks()
let filter = 'all'
let sort = loadSort()
let editingId = null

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

function isMobile() {
  return window.matchMedia('(max-width: 767px)').matches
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

bottomNav.addEventListener('click', (event) => {
  const btn = event.target.closest('.nav-btn')
  if (!btn || btn === navAdd || btn === navMore) return
  filter = btn.dataset.filter
  render()
})

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = input.value.trim()
  if (!text) return
  tasks.unshift({
    id: crypto.randomUUID(),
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
        id: typeof t.id === 'string' ? t.id : crypto.randomUUID(),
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

  for (const btn of filtersEl.querySelectorAll('.filter-btn')) {
    btn.classList.toggle('is-active', btn.dataset.filter === filter)
  }
  for (const btn of bottomNav.querySelectorAll('.nav-btn[data-filter]')) {
    btn.classList.toggle('is-active', btn.dataset.filter === filter)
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
