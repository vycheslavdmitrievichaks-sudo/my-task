export const PRIORITIES = [
  { value: '1', label: '⚪', title: 'Минимальный', rank: 1, className: 'prio-1' },
  { value: '2', label: '🔵', title: 'Низкий', rank: 2, className: 'prio-2' },
  { value: '3', label: '🟢', title: 'Обычный', rank: 3, className: 'prio-3' },
  { value: '4', label: '🟠', title: 'Высокий', rank: 4, className: 'prio-4' },
  { value: '5', label: '🔴', title: 'Критический', rank: 5, className: 'prio-5' },
]

export const DEFAULT_PRIORITY = '3'

export const PRIORITY_BY_VALUE = new Map(PRIORITIES.map((p) => [p.value, p]))

export const CATEGORIES = [
  { value: 'work', label: 'Работа', className: 'cat-work' },
  { value: 'training', label: 'Тренировка', className: 'cat-training' },
  { value: 'personal', label: 'Личное', className: 'cat-personal' },
  { value: 'learning', label: 'Обучение', className: 'cat-learning' },
  { value: 'finance', label: 'Финансы', className: 'cat-finance' },
  { value: 'other', label: 'Другое', className: 'cat-other' },
]

export const DEFAULT_CATEGORY = 'other'

export const EVENT_EMOJIS = [
  '🧠', '🌅', '🥂', '🧳', '🎁', '⚽', '💸', '💰', '💳', '💼', '🔨', '⏰', '🔔',
  '🏠', '❤️', '💪', '🏋️', '🏃', '🚴', '🎯', '📚', '🎓', '💻', '📱', '🎮', '🎸',
  '🎬', '🎵', '✈️', '🚗', '🛒', '🍽️', '☕', '🍀', '🌴', '🏖️', '🎉', '⭐', '🔥',
  '📌', '📝', '📅', '📦', '🛠️', '🧹', '🐾', '🌿', '💡', '🤝', '👥', '📞', '✉️',
]
export const DEFAULT_EVENT_EMOJI = '📌'

export const CATEGORY_BY_VALUE = new Map(CATEGORIES.map((c) => [c.value, c]))

export const SORTS = [
  { value: 'smart', label: 'Сначала срочные' },
  { value: 'due', label: 'По сроку' },
  { value: 'priority', label: 'По приоритету' },
  { value: 'created', label: 'По дате создания' },
]

export const DEFAULT_SORT = 'smart'

export function isOverdue(task, now = Date.now()) {
  return !task.done && typeof task.due === 'number' && task.due < now
}

export function formatDateTime(timestamp) {
  const date = new Date(timestamp)
  const options = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
  if (date.getFullYear() !== new Date().getFullYear()) options.year = '2-digit'
  return date.toLocaleString('ru-RU', options)
}

export function toDatetimeLocalValue(timestamp) {
  const d = new Date(timestamp)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function priorityRank(value) {
  return PRIORITY_BY_VALUE.get(value)?.rank ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY).rank
}

// Задачи без срока — в конце; среди «со сроком» — более ранний срок выше
function dueCompare(a, b) {
  if (a.due === b.due) return 0
  if (a.due === null) return 1
  if (b.due === null) return -1
  return a.due - b.due
}

export function compareTasks(a, b, mode, now = Date.now()) {
  if (mode === 'created') return b.createdAt - a.createdAt
  if (mode === 'due') return dueCompare(a, b) || a.createdAt - b.createdAt
  if (mode === 'priority') {
    return priorityRank(b.priority) - priorityRank(a.priority) || dueCompare(a, b) || b.createdAt - a.createdAt
  }

  // «Сначала срочные»: просроченные, затем по сроку, затем по приоритету
  const aOverdue = isOverdue(a, now)
  const bOverdue = isOverdue(b, now)
  if (aOverdue !== bOverdue) return aOverdue ? -1 : 1
  if (aOverdue) return a.due - b.due
  if (a.due !== null || b.due !== null) {
    const byDue = dueCompare(a, b)
    if (byDue) return byDue
  }
  const byPriority = priorityRank(b.priority) - priorityRank(a.priority)
  if (byPriority) return byPriority
  return a.createdAt - b.createdAt
}
