import './style.css'
import { initNutrition } from './nutrition.js'
import { initTraining } from './training.js'
import { initTrainingAnalytics } from './training-analytics.js'
import { initAnalytics } from './analytics.js'
import { initProductivity } from './productivity.js'
import { initHealth } from './health.js'
import { Capacitor } from '@capacitor/core'
import { SUPABASE_URL, SUPABASE_ANON_KEY as SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js'

const installButton = document.querySelector('#install-button')
const installStatus = document.querySelector('#install-status')
const installCard = document.querySelector('.sidebar-install')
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
}

// Android uses the hosted web build, so the same service-worker update flow
// updates its interface without reinstalling the APK.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => {
      console.error('Не удалось включить режим обновлений:', error)
    })
  })
}

const updateButton = document.querySelector('#app-update-button')
const updateStatus = document.querySelector('#app-update-status')
const APP_VERSION_KEY = 'my-tasks-web-version'
let latestWebVersion = null

async function readLatestWebVersion() {
  const response = await fetch(`${import.meta.env.BASE_URL}version.json?check=${Date.now()}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('Не удалось получить версию приложения')
  return (await response.json()).version
}

async function checkAppUpdates() {
  if (!updateButton || !updateStatus) return
  updateButton.disabled = true
  updateStatus.textContent = 'Проверяем наличие обновлений…'
  try {
    latestWebVersion = await readLatestWebVersion()
    const installedVersion = localStorage.getItem(APP_VERSION_KEY)
    if (!installedVersion) {
      localStorage.setItem(APP_VERSION_KEY, latestWebVersion)
      updateStatus.textContent = 'Установлена последняя версия.'
    } else if (installedVersion !== latestWebVersion) {
      updateStatus.textContent = 'Доступна новая версия. Данные и настройки останутся на месте.'
    } else {
      updateStatus.textContent = 'Установлена последняя версия.'
    }
  } catch (error) {
    updateStatus.textContent = 'Не удалось проверить обновления. Проверь подключение к интернету.'
    console.warn('Проверка обновлений не удалась:', error)
  } finally {
    updateButton.disabled = false
  }
}

updateButton?.addEventListener('click', async () => {
  updateButton.disabled = true
  updateStatus.textContent = 'Проверяем обновления…'
  try {
    const remoteVersion = await readLatestWebVersion()
    const installedVersion = localStorage.getItem(APP_VERSION_KEY)
    if (remoteVersion === installedVersion) {
      updateStatus.textContent = 'У тебя уже установлена последняя версия.'
      updateButton.textContent = 'Проверить обновления'
      updateButton.disabled = false
      return
    }
    updateStatus.textContent = 'Загружаем обновление…'
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) await registration.update()
    localStorage.setItem(APP_VERSION_KEY, remoteVersion)
    window.location.replace(`${import.meta.env.BASE_URL}?updated=${encodeURIComponent(remoteVersion)}&t=${Date.now()}`)
  } catch (error) {
    console.error('Не удалось обновить приложение:', error)
    updateStatus.textContent = 'Не удалось обновить приложение. Попробуй ещё раз при стабильном интернете.'
    updateButton.disabled = false
  }
})

void checkAppUpdates()

import {
  PRIORITIES,
  CATEGORIES,
  EVENT_EMOJIS,
  DEFAULT_EVENT_EMOJI,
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
const accountSuffix = () => { try { const s=JSON.parse(localStorage.getItem('my-tasks-session')||'null'); return s?.user?.id ? ':'+s.user.id : ':local' } catch { return ':local' } }
const scopedKey = key => key + accountSuffix()
const SESSION_KEY = 'my-tasks-session'
const PENDING_SYNC_KEY = 'my-tasks-pending-sync'
const DAY_MARKS_KEY = 'my-tasks-calendar-day-marks'
const DAY_EMOJI_MARKS_KEY = 'my-tasks-calendar-day-emoji-marks'
let dayEmojiMarks = loadDayEmojiMarks()
const FINANCE_STORAGE_KEY = 'my-tasks-finance'
let dayMarks = loadDayMarks()

/** @type {{ id: string, text: string, done: boolean, createdAt: number, due: number|null, priority: string, category: string }[]} */
let tasks = loadTasks()
let filter = 'all'
let sort = loadSort()
let editingId = null
let reminderEditingId = null
let syncSession = loadSession()
let syncBusy = false
let syncQueued = false

const form = document.querySelector('#task-form')
const formSlotTop = document.querySelector('#form-slot-top')
const input = document.querySelector('#task-input')
const descriptionInput = document.querySelector('#task-description')
const dueInput = document.querySelector('#task-due')
const categorySelect = document.querySelector('#task-category')
const categoryTypeSelect = document.querySelector('#task-category-type')
const prioritySelect = document.querySelector('#task-priority')
const list = document.querySelector('#task-list')
const emptyState = document.querySelector('#empty-state')
const counterTotal = document.querySelector('#counter-total')
const counterDone = document.querySelector('#counter-done')
const btnClear = document.querySelector('#btn-clear')
const filtersEl = document.querySelector('#filters')
const sortSelect = document.querySelector('#sort-select')
const financeIncomeCard = document.querySelector('#finance-income-card')
const financeExpenseCard = document.querySelector('#finance-expense-card')
const financeIncomeTotal = document.querySelector('#finance-income-total')
const financeExpenseTotal = document.querySelector('#finance-expense-total')
const financeIncomeCount = document.querySelector('#finance-income-count')
const financeExpenseCount = document.querySelector('#finance-expense-count')
const financeIncomeList = document.querySelector('#finance-income-list')
const financeExpenseList = document.querySelector('#finance-expense-list')
const financePaymentTotal = document.querySelector('#finance-payment-total')
const financePaymentCount = document.querySelector('#finance-payment-count')
const financePaymentList = document.querySelector('#finance-payment-list')
const financeMonthLabel = document.querySelector('#finance-month-label')
const financeMonthPrev = document.querySelector('#finance-month-prev')
const financeMonthNext = document.querySelector('#finance-month-next')
const financeMonthCurrent = document.querySelector('#finance-month-current')
const financeObligationMonthTotal = document.querySelector('#finance-obligation-month-total')
const financePaymentEmpty = document.querySelector('#finance-payment-empty')
const financeEntryDialog = document.querySelector('#finance-entry-dialog')
const financeEntryForm = document.querySelector('#finance-entry-form')
const financeEntryTitle = document.querySelector('#finance-entry-title')
const financeEntryName = document.querySelector('#finance-entry-name')
const financeEntryAmount = document.querySelector('#finance-entry-amount')
const financeEntryDate = document.querySelector('#finance-entry-date')
const financePaymentDialog = document.querySelector('#finance-payment-dialog')
const financePaymentForm = document.querySelector('#finance-payment-form')
const financePaymentName = document.querySelector('#finance-payment-name')
const financePaymentAmount = document.querySelector('#finance-payment-amount')
const financePaymentDate = document.querySelector('#finance-payment-date')
const financePaymentPriority = document.querySelector('#finance-payment-priority')
const financeBalanceTotal = document.querySelector('#finance-balance-total')
const financeBalanceIncome = document.querySelector('#finance-balance-income')
const financeBalanceExpenses = document.querySelector('#finance-balance-expenses')
const financeBalanceObligations = document.querySelector('#finance-balance-obligations')
const financeObligationsToggle = document.querySelector('#finance-obligations-toggle')
const financeObligationAdd = document.querySelector('#finance-obligation-add')
const financeObligationsSection = document.querySelector('#finance-obligations-section')
const financeObligationsList = document.querySelector('#finance-obligations-list')
const financeObligationsEmpty = document.querySelector('#finance-obligations-empty')
const financeObligationDialog = document.querySelector('#finance-obligation-dialog')
const financeObligationForm = document.querySelector('#finance-obligation-form')
const financeObligationName = document.querySelector('#finance-obligation-name')
const financeObligationDue = document.querySelector('#finance-obligation-due')
const financeObligationStart = document.querySelector('#finance-obligation-start')
const financeObligationRate = document.querySelector('#finance-obligation-rate')
const financeObligationInitial = document.querySelector('#finance-obligation-initial')
const financeObligationCurrent = document.querySelector('#finance-obligation-current')
const financeObligationMonthly = document.querySelector('#finance-obligation-monthly')
const financeObligationLast = document.querySelector('#finance-obligation-last')
let financeMode = 'income'
let financeEditingId = null
let financePaymentEditingId = null
let selectedFinanceMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
let financeData = loadFinanceData()
const sidebar = document.querySelector('#sidebar')
const sidebarNav = document.querySelector('#sidebar-nav')
const sidebarBackdrop = document.querySelector('#sidebar-backdrop')
const sidebarToggle = document.querySelector('#sidebar-toggle')
const menuBtn = document.querySelector('#menu-btn')
const profileName = document.querySelector('#profile-name')
const profileStatus = document.querySelector('#profile-status')
const profileAvatar = document.querySelector('#profile-avatar')
const profileFirstName = document.querySelector('#profile-first-name')
const profileLastName = document.querySelector('#profile-last-name')
const profileBirthDate = document.querySelector('#profile-birth-date')
const profileSex = document.querySelector('#profile-sex')
const profileHeight = document.querySelector('#profile-height')
const profileWeight = document.querySelector('#profile-weight')
const profileDetailsForm = document.querySelector('#profile-details-form')
const profileFeedback = document.querySelector('#profile-feedback')
const profileAccountEmail = document.querySelector('#profile-account-email')
const profilePasswordForm = document.querySelector('#profile-password-form')
const profileNewPassword = document.querySelector('#profile-new-password')
const profileConfirmPassword = document.querySelector('#profile-confirm-password')
const profilePasswordFeedback = document.querySelector('#profile-password-feedback')
const fabAdd = document.querySelector('#fab-add')
const backdrop = document.querySelector('#sheet-backdrop')
const addSheet = document.querySelector('#add-sheet')
const addSheetBody = document.querySelector('#add-sheet-body')
const eventSheet = document.querySelector('#event-sheet')
const eventSheetTitle = document.querySelector('#event-sheet-title')
const eventSheetBody = document.querySelector('#event-sheet-body')
let calendarPopoverTimer = null
let activeCalendarPopover = null
const footerSlot = document.querySelector('#footer-slot')
const syncStatus = document.querySelector('#sync-status')
const syncIndicator = document.querySelector('#sync-indicator')
const syncForm = document.querySelector('#sync-form')
const syncEmail = document.querySelector('#sync-email')
const syncPassword = document.querySelector('#sync-password')
const syncSignup = document.querySelector('#sync-signup')
const syncLogout = document.querySelector('#sync-logout')
const homeTodayList = document.querySelector('#home-today-list')
const homeTodayEmpty = document.querySelector('#home-today-empty')
const homeCriticalList = document.querySelector('#home-critical-list')
const homeCriticalEmpty = document.querySelector('#home-critical-empty')
const homeProgressDate = document.querySelector('#home-progress-date')
const homeTasksProgressLabel = document.querySelector('#home-tasks-progress-label')
const homeTasksProgressBar = document.querySelector('#home-tasks-progress-bar')
const homeNutritionProgressLabel = document.querySelector('#home-nutrition-progress-label')
const homeNutritionProgressBar = document.querySelector('#home-nutrition-progress-bar')
const calendarLayout = document.querySelector('.calendar-layout')
const calendarSide = document.querySelector('.calendar-side')
const calendarGrid = document.querySelector('#cal-grid')
const calendarWeekdays = document.querySelector('#cal-weekdays')
const calendarWeekList = document.querySelector('#cal-week-list')
const calendarDayView = document.querySelector('#cal-day-view')
const calendarTitle = document.querySelector('#cal-title')
const calendarModes = document.querySelector('#cal-modes')
const calendarStatsDate = document.querySelector('#cal-stats-date')
const calendarStatTotal = document.querySelector('#cal-stat-total')
const calendarStatActive = document.querySelector('#cal-stat-active')
const calendarStatDone = document.querySelector('#cal-stat-done')
const calendarStatOverdue = document.querySelector('#cal-stat-overdue')
const calendarUpcoming = document.querySelector('#cal-upcoming')
const calendarUpcomingEmpty = document.querySelector('#cal-upcoming-empty')
const calendarColorOptions = document.querySelector('#calendar-color-options')
const calendarDayColorClear = document.querySelector('#cal-day-color-clear')
const calendarDayColorDate = document.querySelector('#cal-day-color-date')
const calendarEmojiOptions = document.querySelector('#calendar-emoji-options')
const calendarDayEmojiClear = document.querySelector('#cal-day-emoji-clear')
let activePage = 'home'

const SETTINGS_KEYS = { theme: 'my-tasks-theme', font: 'my-tasks-font-size', fontFamily: 'my-tasks-font-family', language: 'my-tasks-language' }
const BACKGROUND_KEY = 'my-tasks-app-background'
const BACKGROUND_CUSTOM_KEY = 'my-tasks-custom-background'
const BACKGROUND_OVERLAY_KEY = 'my-tasks-background-overlay'
const SIDEBAR_COLOR_KEY = 'my-tasks-sidebar-color'
const sidebarColorOptions = document.querySelector('#sidebar-color-options')
const backgroundPresets = document.querySelector('#background-presets')
const backgroundUpload = document.querySelector('#background-upload')
const backgroundUploadStatus = document.querySelector('#background-upload-status')
const backgroundReset = document.querySelector('#background-reset')
const backgroundOverlay = document.querySelector('#background-overlay')
const backgroundOverlayValue = document.querySelector('#background-overlay-value')
const BACKGROUND_IMAGES = {
  'photo-lake': 'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=2000&q=85',
  'photo-sea': 'https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=2000&q=85',
  'photo-mountain': 'https://images.unsplash.com/photo-1500534623283-312aade485b7?auto=format&fit=crop&w=2000&q=85',
}
const settingTheme = document.querySelector('#setting-theme')
const settingFont = document.querySelector('#setting-font')
const settingFontFamily = document.querySelector('#setting-font-family')
const settingLanguage = document.querySelector('#setting-language')
const UI_TEXT = {
  ru: { navHome:'Обзор',navTasks:'Задачи',navCalendar:'Календарь',navFinance:'Финансы',navNutrition:'Питание',navTraining:'Тренировки',navHabits:'Привычки',navGoals:'Цели',navAnalytics:'Аналитика',navSettings:'Настройки',settingsTitle:'Настройки',settingsDescription:'Персонализируй внешний вид и язык приложения.',fontFamilyLabel:'Шрифт приложения',fontFamilyDescription:'Выбери стиль текста для всех разделов.',themeLabel:'Цветовая тема',themeDescription:'Выбери оформление приложения.',darkTheme:'Тёмная',lightTheme:'Светлая',fontLabel:'Размер шрифта',fontDescription:'Настрой размер текста во всём приложении.',smallFont:'Мелкий',mediumFont:'Средний',largeFont:'Крупный',languageLabel:'Язык интерфейса',languageDescription:'Выбери язык приложения.' },
  en: { navHome:'Overview',navTasks:'Tasks',navCalendar:'Calendar',navFinance:'Finance',navNutrition:'Nutrition',navTraining:'Workouts',navHabits:'Habits',navGoals:'Goals',navAnalytics:'Analytics',navSettings:'Settings',settingsTitle:'Settings',settingsDescription:'Personalize the appearance and language of the app.',fontFamilyLabel:'App font',fontFamilyDescription:'Choose a text style for every section.',themeLabel:'Color theme',themeDescription:'Choose the app appearance.',darkTheme:'Dark',lightTheme:'Light',fontLabel:'Font size',fontDescription:'Adjust text size throughout the app.',smallFont:'Small',mediumFont:'Medium',largeFont:'Large',languageLabel:'Interface language',languageDescription:'Choose the app language.' }
}
function applyLanguage(language) {
  const dictionary = UI_TEXT[language] || UI_TEXT.ru
  document.documentElement.lang = language
  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const value = dictionary[element.dataset.i18n]
    if (value) element.textContent = value
  })
  document.querySelectorAll('[data-page]').forEach((button) => {
    const label = dictionary[({home:'navHome',tasks:'navTasks',calendar:'navCalendar',finance:'navFinance',nutrition:'navNutrition',training:'navTraining',habits:'navHabits',goals:'navGoals',analytics:'navAnalytics'})[button.dataset.page]]
    if (label) { button.setAttribute('aria-label', label); button.dataset.tooltip = label }
  })
  const settingsButton = document.querySelector('#sidebar-settings')
  if (settingsButton) { settingsButton.setAttribute('aria-label', dictionary.navSettings); settingsButton.dataset.tooltip = dictionary.navSettings }
}
function applyAppBackground() {
  const selected = localStorage.getItem(BACKGROUND_KEY) || 'default'
  document.body.dataset.appBackground = selected
  const overlay = Number(localStorage.getItem(BACKGROUND_OVERLAY_KEY) || 55)
  document.documentElement.style.setProperty('--app-background-overlay', String(Math.min(90, Math.max(35, overlay)) / 100))
  if (backgroundOverlay) backgroundOverlay.value = String(overlay)
  if (backgroundOverlayValue) backgroundOverlayValue.value = `${overlay}%`
  if (backgroundPresets) {
    backgroundPresets.querySelectorAll('[data-background]').forEach((button) => {
      const active = button.dataset.background === selected
      button.classList.toggle('is-selected', active)
      button.setAttribute('aria-pressed', String(active))
    })
  }
  if (selected === 'custom') {
    const dataUrl = localStorage.getItem(BACKGROUND_CUSTOM_KEY)
    if (dataUrl) document.documentElement.style.setProperty('--custom-app-background', `url("${dataUrl}")`)
    else {
      localStorage.setItem(BACKGROUND_KEY, 'default')
      document.body.dataset.appBackground = 'default'
    }
  } else {
    document.documentElement.style.removeProperty('--custom-app-background')
  }
}
function selectAppBackground(value) {
  localStorage.setItem(BACKGROUND_KEY, value)
  applyAppBackground()
  if (backgroundUploadStatus && value !== 'custom') backgroundUploadStatus.textContent = 'Фон применён.'
}
backgroundPresets?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-background]')
  if (!button) return
  selectAppBackground(button.dataset.background)
})
backgroundReset?.addEventListener('click', () => {
  selectAppBackground('default')
  backgroundUploadStatus.textContent = 'Стандартный фон восстановлен.'
})
backgroundOverlay?.addEventListener('input', () => {
  const value = Number(backgroundOverlay.value)
  localStorage.setItem(BACKGROUND_OVERLAY_KEY, String(value))
  document.documentElement.style.setProperty('--app-background-overlay', String(value / 100))
  if (backgroundOverlayValue) backgroundOverlayValue.value = `${value}%`
})
backgroundUpload?.addEventListener('change', () => {
  const file = backgroundUpload.files?.[0]
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    backgroundUploadStatus.textContent = 'Выбери JPG, PNG или WebP.'
    backgroundUpload.value = ''
    return
  }
  if (file.size > 12 * 1024 * 1024) {
    backgroundUploadStatus.textContent = 'Файл слишком большой. Максимальный размер — 12 МБ.'
    backgroundUpload.value = ''
    return
  }
  backgroundUploadStatus.textContent = 'Обрабатываем изображение…'
  const reader = new FileReader()
  reader.onload = () => {
    const image = new Image()
    image.onload = () => {
      const scale = Math.min(1, 1800 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78)
      try {
        localStorage.setItem(BACKGROUND_CUSTOM_KEY, dataUrl)
        selectAppBackground('custom')
        backgroundUploadStatus.textContent = 'Твой фон сохранён на этом устройстве.'
      } catch {
        backgroundUploadStatus.textContent = 'Не удалось сохранить изображение. Попробуй файл меньшего размера.'
      }
      backgroundUpload.value = ''
    }
    image.onerror = () => { backgroundUploadStatus.textContent = 'Не удалось прочитать изображение.' }
    image.src = reader.result
  }
  reader.onerror = () => { backgroundUploadStatus.textContent = 'Не удалось открыть файл.' }
  reader.readAsDataURL(file)
})

function applySidebarColor() {
  const selected = localStorage.getItem(SIDEBAR_COLOR_KEY) || 'graphite'
  document.documentElement.dataset.sidebarColor = selected
  sidebarColorOptions?.querySelectorAll('[data-sidebar-color]').forEach((button) => {
    const active = button.dataset.sidebarColor === selected
    button.classList.toggle('is-selected', active)
    button.setAttribute('aria-pressed', String(active))
  })
}
sidebarColorOptions?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-sidebar-color]')
  if (!button) return
  localStorage.setItem(SIDEBAR_COLOR_KEY, button.dataset.sidebarColor)
  applySidebarColor()
})

function applyAppearance() {
  const theme = localStorage.getItem(SETTINGS_KEYS.theme) || 'dark'
  const font = localStorage.getItem(SETTINGS_KEYS.font) || 'medium'
  const fontFamily = localStorage.getItem(SETTINGS_KEYS.fontFamily) || 'system'
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.fontSize = font
  document.documentElement.dataset.fontFamily = fontFamily
  if (settingTheme) settingTheme.value = theme
  if (settingFont) settingFont.value = font
  if (settingFontFamily) settingFontFamily.value = fontFamily
  if (settingLanguage) settingLanguage.value = localStorage.getItem(SETTINGS_KEYS.language) || 'ru'
  applyLanguage(localStorage.getItem(SETTINGS_KEYS.language) || 'ru')
  applyAppBackground()
  applySidebarColor()
}
for (const [control, key, apply] of [
  [settingTheme, SETTINGS_KEYS.theme, applyAppearance],
  [settingFont, SETTINGS_KEYS.font, applyAppearance],
  [settingFontFamily, SETTINGS_KEYS.fontFamily, applyAppearance],
  [settingLanguage, SETTINGS_KEYS.language, () => applyLanguage(settingLanguage.value)],
]) {
  control?.addEventListener('change', () => {
    localStorage.setItem(key, control.value)
    if (control === settingTheme || control === settingFont) applyAppearance()
    else apply()
  })
}
document.querySelector('#sidebar-settings')?.addEventListener('click', () => {
  setPage('settings')
  setSidebar(false, true)
})
applyAppearance()


const CAL_WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const CAL_MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
]
const calToday = startOfDay(Date.now())
let calView = 'month'
let calCursor = new Date(calToday)
let calSelected = calToday
let calDaySelectionMade = false

function startOfDay(timestamp) {
  const d = new Date(timestamp)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function addDays(timestamp, days) {
  const d = new Date(timestamp)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

function mondayOf(timestamp) {
  const d = new Date(timestamp)
  return addDays(startOfDay(timestamp), -((d.getDay() + 6) % 7))
}

function dayMarkKey(dayStart) {
  const date = new Date(dayStart)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function normalizeDayMarks(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
  return Object.fromEntries(Object.entries(saved).filter(([key, value]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
  ))
}

function loadDayMarks() {
  try {
    let raw = localStorage.getItem(scopedKey(DAY_MARKS_KEY))
    if (raw === null && accountSuffix() === ':local') {
      const legacy = localStorage.getItem(DAY_MARKS_KEY)
      if (legacy !== null) { raw = legacy; localStorage.setItem(scopedKey(DAY_MARKS_KEY), legacy) }
    }
    return normalizeDayMarks(JSON.parse(raw || '{}'))
  } catch {
    return {}
  }
}

function saveDayMarks() {
  try {
    localStorage.setItem(scopedKey(DAY_MARKS_KEY), JSON.stringify(dayMarks))
  } catch {
    // Цветовые отметки останутся в памяти до закрытия приложения
  }
  if (syncSession && configured()) localStorage.setItem(scopedKey(PENDING_SYNC_KEY), '1')
  void pushTasks()
}

function setSelectedDayMark(color) {
  const key = dayMarkKey(calSelected)
  if (color) dayMarks[key] = color
  else delete dayMarks[key]
  saveDayMarks()
  renderCalendar()
}

const DAY_EMOJIS = ['🏂', '🎸', '❤️', '😴', '🍺', '💪', '🎮', '📚', '✈️', '🎉', '🏥', '🌧️', '☀️', '🧘', '🍿', '🚗']

function normalizeDayEmojiMarks(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
  return Object.fromEntries(Object.entries(saved).filter(([key, value]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'string' && DAY_EMOJIS.includes(value),
  ))
}

function loadDayEmojiMarks() {
  try {
    return normalizeDayEmojiMarks(JSON.parse(localStorage.getItem(scopedKey(DAY_EMOJI_MARKS_KEY)) || '{}'))
  } catch { return {} }
}

function saveDayEmojiMarks() {
  try { localStorage.setItem(scopedKey(DAY_EMOJI_MARKS_KEY), JSON.stringify(dayEmojiMarks)) } catch {}
  if (syncSession && configured()) localStorage.setItem(scopedKey(PENDING_SYNC_KEY), '1')
  void pushTasks()
}

function setSelectedDayEmoji(emoji) {
  const key = dayMarkKey(calSelected)
  if (emoji) dayEmojiMarks[key] = emoji
  else delete dayEmojiMarks[key]
  saveDayEmojiMarks()
  renderCalendar()
}

function renderDayEmojiControls() {
  const emoji = dayEmojiMarks[dayMarkKey(calSelected)] || ''
  calendarEmojiOptions?.querySelectorAll('[data-day-emoji]').forEach((button) => {
    const active = button.dataset.dayEmoji === emoji
    button.classList.toggle('is-selected', active)
    button.setAttribute('aria-pressed', String(active))
  })
  if (calendarDayEmojiClear) calendarDayEmojiClear.disabled = !emoji
}

calendarEmojiOptions?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-day-emoji]')
  if (button) setSelectedDayEmoji(button.dataset.dayEmoji)
})
calendarDayEmojiClear?.addEventListener('click', () => setSelectedDayEmoji(''))

function renderDayColorControls() {
  const color = dayMarks[dayMarkKey(calSelected)] || ''
  const dateLabel = document.querySelector('#cal-day-color-date')
  if (dateLabel) dateLabel.textContent = new Date(calSelected).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  calendarColorOptions?.querySelectorAll('[data-day-color]').forEach((button) => {
    const active = button.dataset.dayColor.toLowerCase() === color.toLowerCase()
    button.classList.toggle('is-selected', active)
    button.setAttribute('aria-pressed', String(active))
  })
  calendarDayColorClear.disabled = !color
}

calendarColorOptions?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-day-color]')
  if (!button) return
  setSelectedDayMark(button.dataset.dayColor)
})
calendarDayColorClear?.addEventListener('click', () => setSelectedDayMark(''))

function tasksForDay(dayStart) {
  return tasks.filter((t) => t.due !== null && startOfDay(t.due) === dayStart)
}

function isMobile() {
  return window.matchMedia('(max-width: 767px)').matches
}

function createTaskId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function moveFormToSheet() {
  const taskToolbar = document.querySelector('.toolbar')
  if (!addSheetBody.contains(form)) addSheetBody.append(form)
  if (taskToolbar && !addSheetBody.contains(taskToolbar)) addSheetBody.append(taskToolbar)
  if (!addSheetBody.contains(list)) addSheetBody.append(list)
  if (!addSheetBody.contains(emptyState)) addSheetBody.append(emptyState)
  if (!addSheetBody.contains(footerSlot)) addSheetBody.append(footerSlot)
  formSlotTop.hidden = true
}

function openTaskManager() {
  moveFormToSheet()
  dueInput.value = toDatetimeLocalValue(calSelected + 9 * 60 * 60 * 1000)
  render()
  openSheet(addSheet)
}

function openEventDetails(taskId) {
  const task = tasks.find((item) => item.id === taskId)
  if (!task) return
  const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
  const category = CATEGORY_BY_VALUE.get(task.category) ?? CATEGORY_BY_VALUE.get(DEFAULT_CATEGORY)
  eventSheetTitle.textContent = task.text
  eventSheetBody.innerHTML = ''

  const meta = document.createElement('div')
  meta.className = 'event-detail-meta'
  const date = document.createElement('span')
  date.textContent = task.due !== null ? formatDateTime(task.due) : 'Без срока'
  const categoryLabel = document.createElement('span')
  categoryLabel.textContent = task.icon || categoryIconFallback(task.category)
  categoryLabel.title = category.label
  const priorityLabel = document.createElement('span')
  priorityLabel.className = `badge prio ${priority.className}`
  priorityLabel.textContent = priority.label
  meta.append(date, categoryLabel, priorityLabel)
  eventSheetBody.append(meta)

  if (task.description) {
    const description = document.createElement('p')
    description.className = 'event-detail-description'
    description.textContent = task.description
    eventSheetBody.append(description)
  }
  const status = document.createElement('p')
  status.className = 'event-detail-status'
  status.textContent = task.done ? 'Выполнено' : isOverdue(task) ? 'Просрочено' : 'Активно'
  eventSheetBody.append(status)

  const actions = document.createElement('div')
  actions.className = 'event-detail-actions'
  const done = document.createElement('button')
  done.type = 'button'
  done.className = 'btn-add'
  done.textContent = task.done ? 'Вернуть в активные' : 'Отметить выполненным'
  done.addEventListener('click', () => {
    task.done = !task.done
    saveTasks()
    render()
    closeSheets()
  })
  const edit = document.createElement('button')
  edit.type = 'button'
  edit.className = 'btn-secondary'
  edit.textContent = 'Редактировать'
  edit.addEventListener('click', () => {
    editingId = task.id
    reminderEditingId = null
    openTaskManager()
  })
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'btn-danger'
  remove.textContent = 'Удалить'
  remove.addEventListener('click', () => {
    if (!window.confirm('Удалить это событие?')) return
    tasks = tasks.filter((item) => item.id !== task.id)
    saveTasks()
    render()
    closeSheets()
  })
  actions.append(done, edit, remove)
  eventSheetBody.append(actions)
  openSheet(eventSheet)
}

function openSheet(sheet) {
  closeSheets()
  sheet.hidden = false
  backdrop.hidden = false
  requestAnimationFrame(() => {
    sheet.classList.add('is-open')
    backdrop.classList.add('is-open')
  })
  const focusable = sheet.querySelector('input, select, textarea, button:not(.sheet-close)')
  if (focusable) {
    focusable.focus()
    focusable.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

function closeSheets() {
  addSheet.classList.remove('is-open')
  addSheet.hidden = true
  eventSheet.classList.remove('is-open')
  eventSheet.hidden = true
  backdrop.classList.remove('is-open')
  backdrop.hidden = true
}

function closeCalendarPopover() {
  if (calendarPopoverTimer !== null) {
    window.clearTimeout(calendarPopoverTimer)
    calendarPopoverTimer = null
  }
  activeCalendarPopover?.remove()
  activeCalendarPopover = null
}

function scheduleCalendarPopoverClose() {
  if (calendarPopoverTimer !== null) window.clearTimeout(calendarPopoverTimer)
  calendarPopoverTimer = window.setTimeout(closeCalendarPopover, 180)
}

function attachCalendarPopover(anchor, dayStart, dayTasks) {
  if (!dayTasks.length || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
  anchor.addEventListener('pointerenter', () => {
    closeCalendarPopover()
    const popover = document.createElement('div')
    popover.className = 'cal-day-popover'
    popover.setAttribute('role', 'dialog')
    const heading = document.createElement('strong')
    heading.textContent = new Date(dayStart).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
    popover.append(heading)
    const list = document.createElement('div')
    list.className = 'cal-day-popover-list'
    for (const task of dayTasks.slice().sort((a, b) => (a.due ?? 0) - (b.due ?? 0))) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'cal-day-popover-item'
      const time = task.due !== null
        ? new Date(task.due).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
        : '—'
      item.textContent = `${time} · ${task.text}`
      item.addEventListener('click', () => {
        closeCalendarPopover()
        openEventDetails(task.id)
      })
      list.append(item)
    }
    popover.append(list)
    const rect = anchor.getBoundingClientRect()
    const width = Math.min(280, window.innerWidth - 24)
    popover.style.width = `${width}px`
    popover.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`
    popover.style.top = `${Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - 230))}px`
    document.body.append(popover)
    activeCalendarPopover = popover
    popover.addEventListener('pointerenter', () => {
      if (calendarPopoverTimer !== null) window.clearTimeout(calendarPopoverTimer)
      calendarPopoverTimer = null
    })
    popover.addEventListener('pointerleave', scheduleCalendarPopoverClose)
  })
  anchor.addEventListener('pointerleave', scheduleCalendarPopoverClose)
}

document.querySelectorAll('.sheet-close').forEach((button) => {
  button.addEventListener('click', closeSheets)
})
backdrop.addEventListener('click', closeSheets)
window.addEventListener('scroll', closeCalendarPopover, true)
window.addEventListener('resize', closeCalendarPopover)

let mobileSidebarPinned = false

function setSidebar(open, forceClose = false) {
  const wasOpen = sidebar.classList.contains('is-open')
  const mobile = isMobile()

  // После открытия на телефоне панель остаётся закреплённой.
  // Фон/кнопка раздела/Escape могут закрыть её явно; фоновые обновления
  // интерфейса после синхронизации не должны менять состояние меню.
  if (mobile && !open && mobileSidebarPinned && !forceClose) return
  if (mobile && open) mobileSidebarPinned = true
  if (mobile && !open && forceClose) mobileSidebarPinned = false
  if (mobile) document.body.classList.remove('sidebar-collapsed')

  sidebar.classList.toggle('is-open', Boolean(open))
  sidebarBackdrop.classList.toggle('is-open', Boolean(open))
  sidebarBackdrop.hidden = !open
  sidebar.setAttribute('aria-hidden', String(!open))
  menuBtn.setAttribute('aria-expanded', String(Boolean(open)))

  if (wasOpen && !open && mobile) menuBtn.focus()
}

function setSidebarCollapsed(collapsed) {
  document.body.classList.toggle('sidebar-collapsed', collapsed)
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed))
  sidebarToggle.setAttribute('aria-label', collapsed ? 'Развернуть панель' : 'Свернуть панель')
  sidebarToggle.dataset.tooltip = collapsed ? 'Развернуть панель' : 'Свернуть панель'
  try {
    localStorage.setItem('sidebar-collapsed', collapsed ? '1' : '0')
  } catch {
    // Без сохранения панель просто останется развёрнутой
  }
}

// На компьютере панель по умолчанию компактная и раскрывается при наведении.
const desktopSidebar = window.matchMedia('(min-width: 768px)')
setSidebarCollapsed(desktopSidebar.matches)

desktopSidebar.addEventListener('change', (event) => {
  setSidebarCollapsed(event.matches)
})

sidebarToggle.addEventListener('click', () => {
  setSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'))
})

menuBtn.addEventListener('click', (event) => {
  event.preventDefault()
  event.stopPropagation()
  setSidebar(true)
})

// Закрываем панель только при непосредственном нажатии на затемнённый фон.
// Это исключает случайное закрытие из-за всплытия событий внутри интерфейса.
sidebarBackdrop.addEventListener('click', (event) => {
  if (event.target !== sidebarBackdrop) return
  setSidebar(false, true)
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!addSheet.hidden) closeSheets()
    else if (sidebar.classList.contains('is-open')) setSidebar(false, true)
  }
})

window.addEventListener('resize', () => {
  moveFormToSheet()
})

document.querySelector('#cal-add')?.addEventListener('click', () => {
  openTaskManager()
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
  window.location.reload()
})

document.querySelector('#sidebar-profile')?.addEventListener('click', () => {
  renderProfileData()
  setPage('profile')
  setSidebar(false, true)
})

sidebarNav.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-page]')
  if (!btn) return
  openModulePage(btn.dataset.page)
  setSidebar(false, true)
})

document.querySelectorAll('[data-open-tasks]').forEach((button) => {
  button.addEventListener('click', () => openTaskManager())
})
document.querySelectorAll('[data-open-calendar]').forEach((button) => {
  button.addEventListener('click', () => setPage('calendar'))
})

const MODULE_PAGES = {
  habits: ['Привычки', 'Ежедневные действия и регулярность.'],
  health: ['Здоровье', 'Дневник активности и режима сна.'],
  nutrition: ['Питание', 'Дневник питания и учёт КБЖУ.'],
  training: ['Тренировки', 'План занятий и отслеживание прогресса.'],
  analytics: ['Аналитика', 'Сводка по задачам, привычкам и целям.'],
  goals: ['Цели', 'Долгосрочные планы и следующие шаги.'],
}

function openModulePage(page) {
  let view = document.querySelector(`[data-page-content="${page}"]`)
  const labels = MODULE_PAGES[page]
  if (labels) {
    const [title, description] = labels
    view = document.querySelector(`[data-page-content="${page}"]`) || view
    if (!view) {
      view = document.createElement('section')
      view.className = 'page-section module-page'
      view.dataset.pageContent = page
      view.innerHTML = `<div class="page-heading"><p class="eyebrow">MY TASKS</p><h2></h2><p></p></div><article class="panel-card module-empty"><span class="module-icon">✦</span><h3>Раздел готов к наполнению</h3><p>Сначала соберём удобную основу и синхронизацию, затем подключим данные этого раздела.</p></article>`
      view.querySelector('h2').textContent = title
      view.querySelector('.page-heading > p:last-child').textContent = description
      document.querySelector('.app').append(view)
    }
  }
  if ((page === 'habits' || page === 'goals') && view) initProductivity(view)
  if (page === 'training' && view) { initTraining(view); initTrainingAnalytics(view) }
  if (page === 'health' && view) initHealth(view, () => writeTasks())
  if (page === 'analytics' && view) initAnalytics(view)
  setPage(page)
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = input.value.trim()
  if (!text) return
  tasks.unshift({
    id: createTaskId(),
    text,
    description: descriptionInput.value.trim(),
    done: false,
    createdAt: Date.now(),
    due: dueInput.value ? new Date(dueInput.value).getTime() : null,
    priority: prioritySelect.value,
    category: categoryTypeSelect.value,
    icon: categorySelect.value,
  })
  input.value = ''
  descriptionInput.value = ''
  dueInput.value = toDatetimeLocalValue(calSelected + 9 * 60 * 60 * 1000)
  categorySelect.value = DEFAULT_EVENT_EMOJI
  categoryTypeSelect.value = DEFAULT_CATEGORY
  prioritySelect.value = DEFAULT_PRIORITY
  saveTasks()
  render()
  input.focus()
})

list.addEventListener('click', (event) => {
  const item = event.target.closest('[data-id]')
  if (!item) return
  const id = item.dataset.id

  if (event.target.closest('.task-reminder-open')) {
    reminderEditingId = id
    editingId = null
    render()
  } else if (event.target.closest('.task-reminder-save')) {
    saveTaskReminder(id)
  } else if (event.target.closest('.task-reminder-cancel')) {
    reminderEditingId = null
    render()
  } else if (event.target.closest('.task-reminder-disable')) {
    const task = tasks.find((t) => t.id === id)
    if (task) task.reminder = null
    reminderEditingId = null
    saveTasks()
    render()
  } else if (event.target.closest('.task-check')) {
    const task = tasks.find((t) => t.id === id)
    if (task) task.done = !task.done
    saveTasks()
    render()
  } else if (event.target.closest('.task-edit')) {
    reminderEditingId = null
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

function financeStorageKey() {
  const session = loadSession()
  return FINANCE_STORAGE_KEY + (session?.user?.id ? ':' + session.user.id : ':local')
}
function loadFinanceData() {
  try {
    const data = JSON.parse(localStorage.getItem(financeStorageKey()) || '{}')
    return { entries: Array.isArray(data.entries) ? data.entries : [], payments: Array.isArray(data.payments) ? data.payments : [], obligations: Array.isArray(data.obligations) ? data.obligations : [] }
  } catch { return { entries: [], payments: [], obligations: [] } }
}
function saveFinanceData() {
  localStorage.setItem(financeStorageKey(), JSON.stringify(financeData))
  renderFinance()
  renderCalendar()
  window.dispatchEvent(new CustomEvent('mytasks:finance-changed'))
}
function financeDateInput(date = new Date()) {
  const y = date.getFullYear(), m = String(date.getMonth()+1).padStart(2,'0'), d = String(date.getDate()).padStart(2,'0')
  return y+'-'+m+'-'+d
}
function formatMoney(value) {
  return new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0}).format(value)
}
function financeMonthKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0')
}
function financeMonthLabelText(date) {
  return date.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})
}
function financeDateInSelectedMonth(dateValue) {
  return typeof dateValue === 'string' && dateValue.slice(0,7) === financeMonthKey(selectedFinanceMonth)
}
function changeFinanceMonth(offset) {
  selectedFinanceMonth = new Date(selectedFinanceMonth.getFullYear(), selectedFinanceMonth.getMonth()+offset, 1)
  renderFinance()
}
financeMonthPrev.addEventListener('click',()=>changeFinanceMonth(-1))
financeMonthNext.addEventListener('click',()=>changeFinanceMonth(1))
financeMonthCurrent.addEventListener('click',()=>{
  const now=new Date()
  selectedFinanceMonth=new Date(now.getFullYear(),now.getMonth(),1)
  renderFinance()
})

function renderFinance() {
  const monthEntries = financeData.entries.filter(x => financeDateInSelectedMonth(x.date))
  const income = monthEntries.filter(x=>x.type==='income')
  const expenses = monthEntries.filter(x=>x.type==='expense')
  const monthPayments = financeData.payments.filter(x=>financeDateInSelectedMonth(x.date)).sort((a,b)=>a.date.localeCompare(b.date))
  const unpaidPayments = monthPayments.filter(x=>!x.paid)
  const sum = list=>list.reduce((n,x)=>n+Number(x.amount||0),0)
  const monthKey=financeMonthKey(selectedFinanceMonth)
  financeMonthLabel.textContent=financeMonthLabelText(selectedFinanceMonth)
  financeMonthCurrent.hidden=monthKey===financeMonthKey(new Date())
  financeIncomeTotal.textContent = formatMoney(sum(income))
  financeExpenseTotal.textContent = formatMoney(sum(expenses))
  financeIncomeCount.textContent = income.length+' записей · нажми для списка'
  financeExpenseCount.textContent = expenses.length+' записей · нажми для списка'
  renderFinanceHoverList(financeIncomeList,income)
  renderFinanceHoverList(financeExpenseList,expenses)
  financePaymentTotal.textContent = formatMoney(sum(unpaidPayments))
  const paidPayments=monthPayments.filter(x=>x.paid)
  financePaymentCount.textContent = monthPayments.length
    ? monthPayments.length+' платежей · '+unpaidPayments.length+' не оплачено · '+paidPayments.length+' оплачено'
    : 'Нет платежей за этот месяц'
  financeBalanceIncome.textContent=formatMoney(sum(income))
  financeBalanceExpenses.textContent=formatMoney(sum(expenses)+sum(unpaidPayments))
  financeBalanceObligations.textContent=formatMoney(monthlyObligations)
  const activeObligations=(financeData.obligations||[]).filter(item=>
    (!item.startDate || item.startDate.slice(0,7)<=monthKey) &&
    (!item.dueDate || item.dueDate.slice(0,7)>=monthKey) &&
    Number(item.currentBalance)>0
  )
  const monthlyObligations=sum(activeObligations)
  financeBalanceTotal.textContent=formatMoney(sum(income)-sum(expenses)-sum(unpaidPayments)-monthlyObligations)
  financeObligationMonthTotal.textContent=formatMoney(monthlyObligations)
  renderFinanceObligations()
  financePaymentList.innerHTML = ''
  financePaymentEmpty.hidden = monthPayments.length>0
  for(const payment of monthPayments){
    const li=document.createElement('li');li.className='finance-payment-item'+(payment.paid?' is-paid':'')
    const title=document.createElement('strong');title.className='finance-payment-name';title.textContent=payment.name
    const amount=document.createElement('b');amount.className='finance-payment-amount';amount.textContent=formatMoney(payment.amount)
    const meta=document.createElement('span');meta.textContent=new Date(payment.date+'T12:00:00').toLocaleDateString('ru-RU')+' · '+({urgent:'Срочный',important:'Важный',later:'Может подождать'}[payment.priority]||'Важный')+' · '+(payment.paid?'Оплачен':'Ожидает оплаты')
    const actions=document.createElement('div');actions.className='finance-entry-actions'
    const paid=document.createElement('button');paid.type='button';paid.className='btn-secondary';paid.dataset.paymentTogglePaid=payment.id;paid.textContent=payment.paid?'Вернуть в неоплаченные':'Отметить оплаченным'
    const edit=document.createElement('button');edit.type='button';edit.className='btn-secondary';edit.dataset.paymentEdit=payment.id;edit.textContent='Изменить'
    const remove=document.createElement('button');remove.type='button';remove.className='btn-danger';remove.dataset.paymentDelete=payment.id;remove.textContent='Удалить'
    actions.append(paid,edit,remove)
    li.append(title,amount,meta,actions);financePaymentList.append(li)
  }
}
function renderFinanceObligations() {
  const monthKey=financeMonthKey(selectedFinanceMonth)
  const items=(financeData.obligations||[]).filter(item=>
    (!item.startDate || item.startDate.slice(0,7)<=monthKey) &&
    (!item.dueDate || item.dueDate.slice(0,7)>=monthKey) &&
    Number(item.currentBalance)>0
  )
  financeObligationsList.innerHTML=''
  financeObligationsEmpty.hidden=items.length>0
  for(const item of items){
    const card=document.createElement('article');card.className='finance-obligation-card'
    const title=document.createElement('h4');title.textContent=item.name
    const details=document.createElement('div');details.className='finance-obligation-details'
    const fields=[
      ['Ежемесячная нагрузка',formatMoney(item.monthlyPayment||0)],
      ['Срок погашения',item.dueDate?new Date(item.dueDate+'T12:00:00').toLocaleDateString('ru-RU'):'Не указан'],
      ['Процентная ставка',item.rate===null||item.rate===undefined?'Не указана':item.rate+'%'],
      ['Дата последнего платежа',item.lastPaymentDate?new Date(item.lastPaymentDate+'T12:00:00').toLocaleDateString('ru-RU'):'Не указана'],
      ['Первоначальная сумма',formatMoney(item.initialAmount)],
      ['Остаток долга',formatMoney(item.currentBalance)]
    ]
    for(const [label,value] of fields){
      const row=document.createElement('div');row.className='finance-obligation-detail'
      const key=document.createElement('span');key.textContent=label
      const val=document.createElement('strong');val.textContent=value
      row.append(key,val);details.append(row)
    }
    const progress=Math.max(0,Math.min(100,(1-(Number(item.currentBalance)||0)/(Number(item.initialAmount)||1))*100))
    const progressHead=document.createElement('div');progressHead.className='finance-obligation-progress-head'
    const progressLabel=document.createElement('span');progressLabel.textContent='Погашено'
    const progressValue=document.createElement('strong');progressValue.textContent=progress.toFixed(1).replace('.',',')+'%'
    progressHead.append(progressLabel,progressValue)
    const track=document.createElement('div');track.className='finance-obligation-track';track.setAttribute('role','progressbar');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');track.setAttribute('aria-valuenow',String(progress))
    const fill=document.createElement('span');fill.style.width=progress+'%';track.append(fill)
    card.append(title,details,progressHead,track);financeObligationsList.append(card)
  }
}
function renderFinanceHoverList(container,items) {
  container.innerHTML=''
  if(!items.length){const p=document.createElement('p');p.textContent='Записей пока нет';container.append(p);return}
  for(const entry of items){
    const row=document.createElement('div');row.className='finance-hover-row'
    const title=document.createElement('span');title.textContent=entry.name
    const amount=document.createElement('strong');amount.textContent=formatMoney(entry.amount)
    const date=document.createElement('small');date.textContent=new Date(entry.date+'T12:00:00').toLocaleDateString('ru-RU')
    row.append(title,amount,date)
    if(entry.type==='income'||entry.type==='expense'){
      const actions=document.createElement('div');actions.className='finance-entry-actions'
      const edit=document.createElement('button');edit.type='button';edit.className='btn-secondary';edit.dataset.financeEdit=entry.id;edit.textContent='Изменить'
      const remove=document.createElement('button');remove.type='button';remove.className='btn-danger';remove.dataset.financeDelete=entry.id;remove.textContent='Удалить'
      actions.append(edit,remove);row.append(actions)
    }
    container.append(row)
  }
}
function openFinanceEntry(type, entryId=null) {
  financeMode=type
  financeEditingId=entryId
  const entry=entryId?financeData.entries.find(item=>item.id===entryId):null
  financeEntryTitle.textContent=entry?(type==='income'?'Изменить доход':'Изменить расход'):(type==='income'?'Добавить доход':'Добавить расход')
  financeEntryForm.reset()
  financeEntryName.placeholder=type==='income'?'Например, зарплата':'Например, покупка продуктов'
  financeEntryDate.value=entry?.date||financeDateInput()
  if(entry){financeEntryName.value=entry.name;financeEntryAmount.value=String(entry.amount)}
  financeEntryDialog.showModal()
}
function handleFinanceEntryAction(event, container) {
  const edit=event.target.closest('[data-finance-edit]')
  const remove=event.target.closest('[data-finance-delete]')
  if(edit){event.preventDefault();event.stopPropagation();const entry=financeData.entries.find(item=>item.id===edit.dataset.financeEdit);if(entry)openFinanceEntry(entry.type,entry.id)}
  if(remove){event.preventDefault();event.stopPropagation();const id=remove.dataset.financeDelete;const entry=financeData.entries.find(item=>item.id===id);if(!entry)return;if(!window.confirm(`Удалить запись «${entry.name}»?`))return;financeData.entries=financeData.entries.filter(item=>item.id!==id);saveFinanceData()}
}
financeIncomeList.addEventListener('click',event=>handleFinanceEntryAction(event,financeIncomeList))
financeExpenseList.addEventListener('click',event=>handleFinanceEntryAction(event,financeExpenseList))
document.querySelectorAll('.finance-hover-card').forEach(card=>{
  card.setAttribute('aria-expanded','false')
  card.addEventListener('click',event=>{
    if(!window.matchMedia('(max-width: 700px)').matches)return
    if(event.target.closest('button,a,input,select,textarea'))return
    const expanded=card.classList.toggle('is-expanded')
    card.setAttribute('aria-expanded',String(expanded))
  })
  card.addEventListener('keydown',event=>{
    if(!window.matchMedia('(max-width: 700px)').matches)return
    if(event.key!=='Enter'&&event.key!==' ')return
    event.preventDefault();card.click()
  })
})
document.querySelector('#finance-add-income').addEventListener('click',()=>openFinanceEntry('income'))
document.querySelector('#finance-add-expense').addEventListener('click',()=>openFinanceEntry('expense'))
function openFinancePayment(entryId=null) {
  financePaymentEditingId=entryId
  const payment=entryId?financeData.payments.find(item=>item.id===entryId):null
  financePaymentForm.reset()
  financePaymentName.value=payment?.name||''
  financePaymentAmount.value=payment?String(payment.amount):''
  financePaymentDate.value=payment?.date||financeDateInput()
  financePaymentPriority.value=payment?.priority||'important'
  financePaymentDialog.showModal()
}
financePaymentList.addEventListener('click',event=>{
  const togglePaid=event.target.closest('[data-payment-toggle-paid]')
  const edit=event.target.closest('[data-payment-edit]')
  const remove=event.target.closest('[data-payment-delete]')
  if(togglePaid){const payment=financeData.payments.find(item=>item.id===togglePaid.dataset.paymentTogglePaid);if(payment){payment.paid=!payment.paid;saveFinanceData()}return}
  if(edit){event.preventDefault();event.stopPropagation();openFinancePayment(edit.dataset.paymentEdit);return}
  if(remove){event.preventDefault();event.stopPropagation();const payment=financeData.payments.find(item=>item.id===remove.dataset.paymentDelete);if(!payment)return;if(!window.confirm(`Удалить платёж «${payment.name}»?`))return;financeData.payments=financeData.payments.filter(item=>item.id!==payment.id);saveFinanceData()}
})
document.querySelector('#finance-add-payment').addEventListener('click',()=>openFinancePayment())
document.querySelector('#finance-entry-close').addEventListener('click',()=>financeEntryDialog.close())
document.querySelector('#finance-entry-cancel').addEventListener('click',()=>financeEntryDialog.close())
document.querySelector('#finance-payment-close').addEventListener('click',()=>financePaymentDialog.close())
document.querySelector('#finance-payment-cancel').addEventListener('click',()=>financePaymentDialog.close())
financeObligationsToggle.addEventListener('click',()=>{
  const opening=financeObligationsSection.hidden
  financeObligationsSection.hidden=!opening
  financeObligationAdd.hidden=!opening
  financeObligationsToggle.textContent=opening?'Скрыть финансовые обязательства':'Финансовые обязательства'
})
financeObligationAdd.addEventListener('click',()=>{
  financeObligationForm.reset()
  financeObligationDialog.showModal()
})
document.querySelector('#finance-obligation-close').addEventListener('click',()=>financeObligationDialog.close())
document.querySelector('#finance-obligation-cancel').addEventListener('click',()=>financeObligationDialog.close())
financeObligationForm.addEventListener('submit',event=>{
  event.preventDefault()
  const initial=Number(financeObligationInitial.value), current=Number(financeObligationCurrent.value)
  const rate=financeObligationRate.value===''?null:Number(financeObligationRate.value)
  const monthly=financeObligationMonthly.value===''?0:Number(financeObligationMonthly.value)
  if(!financeObligationName.value.trim()||!Number.isFinite(initial)||initial<=0||!Number.isFinite(current)||current<0||current>initial||(rate!==null&&(!Number.isFinite(rate)||rate<0))||!Number.isFinite(monthly)||monthly<0)return
  financeData.obligations.push({id:createTaskId(),name:financeObligationName.value.trim(),startDate:financeObligationStart.value||financeDateInput(),dueDate:financeObligationDue.value,rate,initialAmount:initial,currentBalance:current,monthlyPayment:monthly,lastPaymentDate:financeObligationLast.value})
  saveFinanceData()
  financeObligationsSection.hidden=false
  financeObligationAdd.hidden=false
  financeObligationsToggle.textContent='Скрыть финансовые обязательства'
  financeObligationDialog.close()
})
financeEntryForm.addEventListener('submit',event=>{
  event.preventDefault()
  const amount=Number(financeEntryAmount.value)
  if(!financeEntryName.value.trim()||!Number.isFinite(amount)||amount<=0||!financeEntryDate.value)return
  const values={name:financeEntryName.value.trim(),amount,date:financeEntryDate.value}
  if(financeEditingId){
    const entry=financeData.entries.find(item=>item.id===financeEditingId)
    if(entry)Object.assign(entry,values)
  }else financeData.entries.push({id:createTaskId(),type:financeMode,...values})
  financeEditingId=null
  saveFinanceData();financeEntryDialog.close()
})
financeEntryDialog.addEventListener('close',()=>{financeEditingId=null})
financePaymentForm.addEventListener('submit',event=>{
  event.preventDefault()
  const amount=Number(financePaymentAmount.value)
  if(!financePaymentName.value.trim()||!Number.isFinite(amount)||amount<=0||!financePaymentDate.value)return
  const values={name:financePaymentName.value.trim(),amount,date:financePaymentDate.value,priority:financePaymentPriority.value}
  if(financePaymentEditingId){
    const payment=financeData.payments.find(item=>item.id===financePaymentEditingId)
    if(payment)Object.assign(payment,values)
  }else financeData.payments.push({id:createTaskId(),...values,paid:false})
  financePaymentEditingId=null
  saveFinanceData();financePaymentDialog.close()
})
financePaymentDialog.addEventListener('close',()=>{financePaymentEditingId=null})
function paymentsForDay(dayStart) {
  const key=financeDateInput(new Date(dayStart))
  return financeData.payments.filter(x=>!x.paid&&x.date===key)
}
function loadTasks() {
  try {
    let raw = localStorage.getItem(scopedKey(STORAGE_KEY))
    if (raw === null && accountSuffix() === ':local') {
      const legacy = localStorage.getItem(STORAGE_KEY)
      if (legacy !== null) { raw = legacy; localStorage.setItem(scopedKey(STORAGE_KEY), legacy) }
    }
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((t) => t && typeof t.text === 'string' && t.text.trim())
      .map((t) => ({
        id: typeof t.id === 'string' ? t.id : createTaskId(),
        text: t.text.trim(),
        description: typeof t.description === 'string' ? t.description : '',
        done: t.done === true,
        createdAt:
          typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : Date.now(),
        due:
          typeof t.due === 'number' && Number.isFinite(t.due)
            ? t.due
            : t.due == null
              ? null
              : new Date(t.due).getTime() || null,
        priority: PRIORITY_BY_VALUE.has(String(t.priority)) ? String(t.priority) : ({ low: '2', medium: '3', high: '5' }[t.priority] || DEFAULT_PRIORITY),
        category: CATEGORY_BY_VALUE.has(t.category) ? t.category : DEFAULT_CATEGORY,
        icon: EVENT_EMOJIS.includes(t.icon) ? t.icon : null,
        reminder: normalizeReminder(t.reminder),
      }))
  } catch {
    return []
  }
}

function saveTasks() {
  try {
    localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(tasks))
  } catch {
    // Хранилище недоступно (например, приватный режим) — приложение продолжит работать без сохранения
  }
  if (syncSession && configured()) localStorage.setItem(scopedKey(PENDING_SYNC_KEY), '1')
  void pushTasks()
  window.dispatchEvent(new CustomEvent('mytasks:tasks-changed'))
}

window.addEventListener('mytasks:training-saved', (event) => {
  const workout = event.detail
  if (!workout?.id || !workout.date || !workout.start) return
  const due = new Date(`${workout.date}T${workout.start}`).getTime()
  if (!Number.isFinite(due)) return
  const description = workout.exercises.map(exercise => {
    const sets = exercise.sets.map((set, index) => `${index + 1}) ${set.weight} кг × ${set.reps}`).join(', ')
    return `${exercise.name}: ${sets || 'подходы не указаны'}`
  }).join('\n')
  const eventId = `training-${workout.id}`
  const calendarEvent = {
    id: eventId,
    text: workout.title || 'Тренировка',
    description: `Тренировка из журнала My Tasks\n${description}`,
    done: workout.status === 'completed',
    createdAt: Date.now(),
    due,
    priority: DEFAULT_PRIORITY,
    category: 'training',
    icon: '🏋️',
    reminder: null,
  }
  const existing = tasks.findIndex(task => task.id === eventId)
  if (existing >= 0) tasks[existing] = calendarEvent
  else tasks.unshift(calendarEvent)
  saveTasks()
  render()
  renderCalendar()
})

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
  syncForm.querySelectorAll('.sync-field').forEach((field) => {
    field.hidden = Boolean(syncSession)
  })
  syncForm.querySelector('button[type="submit"]').hidden = Boolean(syncSession)
  syncSignup.hidden = Boolean(syncSession)
  updateProfileUI(message, connected)
  if (profileAccountEmail) profileAccountEmail.value = syncSession?.user?.email || ''
  if (profilePasswordForm) profilePasswordForm.hidden = !syncSession
}

function profileNameStorageKey() {
  return syncSession?.user?.id
    ? `my-tasks-profile-name:${syncSession.user.id}`
    : 'my-tasks-profile-name:local'
}

function getAccountDisplayName() {
  const metadata = syncSession?.user?.user_metadata || {}
  const profileData = metadata.profile_data || {}
  const fullName = [profileData.firstName, profileData.lastName].filter(Boolean).join(' ').trim()
  if (fullName) return fullName
  if (typeof metadata.display_name === 'string' && metadata.display_name.trim()) return metadata.display_name.trim()
  try {
    const saved = JSON.parse(localStorage.getItem(profileDataStorageKey()) || '{}')
    const localName = [saved.firstName, saved.lastName].filter(Boolean).join(' ').trim()
    return localName || localStorage.getItem(profileNameStorageKey())?.trim() || ''
  } catch {
    return ''
  }
}

function updateProfileUI(message, connected = Boolean(syncSession)) {
  const email = syncSession?.user?.email || ''
  profileAccountEmail.value = email
  const displayName = getAccountDisplayName() || email || 'Пользователь'
  profileName.textContent = displayName
  profileAvatar.textContent = displayName.slice(0, 1).toUpperCase()

  profileStatus.textContent = connected
    ? 'Синхронизация включена'
    : message || 'Локальный режим'
}

function profileDataStorageKey() {
  return syncSession?.user?.id ? `my-tasks-profile-data:${syncSession.user.id}` : 'my-tasks-profile-data:local'
}

function readProfileData() {
  const cloudData = syncSession?.user?.user_metadata?.profile_data
  if (cloudData && typeof cloudData === 'object') return cloudData
  try { return JSON.parse(localStorage.getItem(profileDataStorageKey()) || '{}') } catch { return {} }
}

function renderProfileData() {
  const data = readProfileData()
  profileFirstName.value = data.firstName || ''
  profileLastName.value = data.lastName || ''
  profileBirthDate.value = data.birthDate || ''
  profileSex.value = data.sex || ''
  profileHeight.value = data.height ?? ''
  profileWeight.value = data.weight ?? ''
  profilePasswordForm.hidden = !syncSession
  profileAccountEmail.value = syncSession?.user?.email || ''
}

profileDetailsForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = {
    firstName: profileFirstName.value.trim(),
    lastName: profileLastName.value.trim(),
    birthDate: profileBirthDate.value,
    sex: profileSex.value,
    height: profileHeight.value ? Number(profileHeight.value) : '',
    weight: profileWeight.value ? Number(profileWeight.value) : '',
  }
  profileFeedback.textContent = 'Сохраняем…'
  try {
    if (syncSession && configured()) {
      const metadata = { ...(syncSession.user?.user_metadata || {}), profile_data: data }
      const response = await supabaseRequest('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ data: metadata }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.msg || result.message || 'Не удалось сохранить данные')
      syncSession.user = result
      localStorage.setItem(SESSION_KEY, JSON.stringify(syncSession))
    }
    localStorage.setItem(profileDataStorageKey(), JSON.stringify(data))
    window.dispatchEvent(new CustomEvent('mytasks:profile-updated', { detail: data }))
    const displayName = [data.firstName, data.lastName].filter(Boolean).join(' ')
    if (displayName) {
      profileName.textContent = displayName
      profileAvatar.textContent = displayName.slice(0, 1).toUpperCase()
    }
    profileFeedback.textContent = 'Данные сохранены.'
  } catch (error) {
    profileFeedback.textContent = error.message || 'Не удалось сохранить данные.'
  }
})

profilePasswordForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const password = profileNewPassword.value
  if (password.length < 6) {
    profilePasswordFeedback.textContent = 'Пароль должен содержать не менее 6 символов.'
    return
  }
  if (password !== profileConfirmPassword.value) {
    profilePasswordFeedback.textContent = 'Пароли не совпадают.'
    return
  }
  profilePasswordFeedback.textContent = 'Обновляем пароль…'
  try {
    const response = await supabaseRequest('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password }) })
    const result = await response.json()
    if (!response.ok) throw new Error(result.msg || result.message || 'Не удалось изменить пароль')
    syncSession.user = result
    localStorage.setItem(SESSION_KEY, JSON.stringify(syncSession))
    profilePasswordForm.reset()
    profilePasswordFeedback.textContent = 'Пароль успешно изменён.'
  } catch (error) {
    profilePasswordFeedback.textContent = error.message || 'Не удалось изменить пароль.'
  }
})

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
    window.location.reload()
    financeData = loadFinanceData()
    render()
    renderProfileData()
    window.dispatchEvent(new CustomEvent('mytasks:account-changed', { detail: { userId: syncSession.user.id } }))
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

const SYNC_MODULE_BASES = [
  'my-tasks', 'my-tasks-calendar-day-marks', 'my-tasks-calendar-day-emoji-marks', 'my-tasks-finance',
  'my-tasks-nutrition-profile', 'my-tasks-nutrition-foods', 'my-tasks-nutrition-days',
  'my-tasks-training-v1', 'my-tasks-habits', 'my-tasks-goals', 'my-tasks-health',
  'my-tasks-profile-data', 'my-tasks-profile-name',
]

function readStoredJson(key) {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? null : JSON.parse(raw)
  } catch { return null }
}

// Cloud values win on conflicting IDs/dates; unique local records are retained.
function mergeSyncValue(cloudValue, localValue) {
  if (cloudValue == null) return localValue
  if (localValue == null) return cloudValue
  if (Array.isArray(cloudValue) && Array.isArray(localValue)) {
    if (cloudValue.every(x => x && typeof x === 'object' && !Array.isArray(x) && x.id != null) &&
        localValue.every(x => x && typeof x === 'object' && !Array.isArray(x) && x.id != null)) {
      const merged = new Map(localValue.map(x => [String(x.id), x]))
      cloudValue.forEach(x => merged.set(String(x.id), x))
      return [...merged.values()]
    }
    const values = [...localValue]
    for (const item of cloudValue) if (!values.some(x => JSON.stringify(x) === JSON.stringify(item))) values.push(item)
    return values
  }
  if (cloudValue && localValue && typeof cloudValue === 'object' && typeof localValue === 'object' &&
      !Array.isArray(cloudValue) && !Array.isArray(localValue)) {
    const result = { ...localValue }
    for (const [key, value] of Object.entries(cloudValue)) {
      result[key] = key in result ? mergeSyncValue(value, result[key]) : value
    }
    return result
  }
  return cloudValue
}

function collectLocalModules() {
  const modules = {}
  for (const base of SYNC_MODULE_BASES) {
    const accountValue = readStoredJson(base + accountSuffix())
    const localValue = accountSuffix() === ':local' ? null : readStoredJson(base + ':local')
    const value = mergeSyncValue(accountValue, localValue)
    if (value !== null) modules[base] = value
  }
  modules['my-tasks'] = Array.isArray(modules['my-tasks']) ? modules['my-tasks'] : tasks
  modules['my-tasks-calendar-day-marks'] = normalizeDayMarks(modules['my-tasks-calendar-day-marks'] || dayMarks)
  modules['my-tasks-calendar-day-emoji-marks'] = normalizeDayEmojiMarks(modules['my-tasks-calendar-day-emoji-marks'] || dayEmojiMarks)
  return modules
}

function applyCloudModules(modules) {
  let changed = false
  for (const base of SYNC_MODULE_BASES) {
    if (!(base in modules)) continue
    const key = base + accountSuffix()
    const serialized = JSON.stringify(modules[base])
    if (localStorage.getItem(key) !== serialized) {
      localStorage.setItem(key, serialized)
      changed = true
    }
  }
  tasks = Array.isArray(modules['my-tasks']) ? modules['my-tasks'] : []
  dayMarks = normalizeDayMarks(modules['my-tasks-calendar-day-marks'] || {})
  dayEmojiMarks = normalizeDayEmojiMarks(modules['my-tasks-calendar-day-emoji-marks'] || {})
  financeData = loadFinanceData()
  return changed
}

async function pullTasks() {
  if (!syncSession || !configured() || syncBusy) return
  syncBusy = true
  try {
    updateSyncUI('Загружаем данные аккаунта из облака…', false)
    const response = await supabaseRequest(`/rest/v1/my_tasks_data?select=payload&user_id=eq.${encodeURIComponent(syncSession.user.id)}&limit=1`)
    const rows = await response.json()
    if (!response.ok) throw new Error(rows.message || 'Не удалось загрузить данные аккаунта')
    const payload = rows.length ? rows[0].payload : null
    let cloudModules = {}
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      if (payload.modules && typeof payload.modules === 'object') cloudModules = payload.modules
      else {
        if (Array.isArray(payload.tasks)) cloudModules['my-tasks'] = payload.tasks
        if (payload.dayMarks) cloudModules['my-tasks-calendar-day-marks'] = payload.dayMarks
        if (payload.dayEmojiMarks) cloudModules['my-tasks-calendar-day-emoji-marks'] = payload.dayEmojiMarks
      }
    } else if (Array.isArray(payload)) {
      cloudModules['my-tasks'] = payload
    }

    const localModules = collectLocalModules()
    const migrationKey = `my-tasks-sync-v3-migrated:${syncSession.user.id}`
    const pendingLocalChanges = localStorage.getItem(scopedKey(PENDING_SYNC_KEY)) === '1'
    const shouldMergeLocal = pendingLocalChanges || localStorage.getItem(migrationKey) !== '1' || !payload
    const mergedModules = { ...localModules }
    for (const [key, value] of Object.entries(cloudModules)) {
      mergedModules[key] = shouldMergeLocal ? mergeSyncValue(value, localModules[key]) : value
    }
    applyCloudModules(mergedModules)
    const cloudSnapshot = JSON.stringify(cloudModules)
    const mergedSnapshot = JSON.stringify(mergedModules)
    if (!payload || cloudSnapshot !== mergedSnapshot) await writeTasks(mergedModules)
    localStorage.setItem(migrationKey, '1')
    localStorage.removeItem(scopedKey(PENDING_SYNC_KEY))
    render()
    updateSyncUI('Все разделы синхронизированы', true)
  } catch (error) {
    updateSyncUI(error.message || 'Ошибка синхронизации.', false)
  } finally {
    syncBusy = false
    drainQueuedSync()
  }
}

function saveDayMarksLocalOnly() {
  try { localStorage.setItem(scopedKey(DAY_MARKS_KEY), JSON.stringify(dayMarks)) } catch {}
}

async function writeTasks(modules = collectLocalModules()) {
  const response = await supabaseRequest('/rest/v1/my_tasks_data?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      user_id: syncSession.user.id,
      payload: { version: 3, modules, tasks: modules['my-tasks'] || [], dayMarks: modules['my-tasks-calendar-day-marks'] || {}, dayEmojiMarks: modules['my-tasks-calendar-day-emoji-marks'] || {} },
      updated_at: new Date().toISOString(),
    }),
  })
  if (!response.ok) {
    const result = await response.json()
    throw new Error(result.message || 'Не удалось сохранить данные в облако')
  }
  localStorage.removeItem(scopedKey(PENDING_SYNC_KEY))
}

async function pushTasks() {
  if (!syncSession || !configured()) return
  if (syncBusy) {
    syncQueued = true
    return
  }
  syncBusy = true
  updateSyncUI('Сохраняем изменения всех разделов…', false)
  try {
    await writeTasks()
    updateSyncUI('Все разделы синхронизированы', true)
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
  renderFinance()
  renderCalendar()

  for (const btn of filtersEl.querySelectorAll('.filter-btn')) {
    btn.classList.toggle('is-active', btn.dataset.filter === filter)
  }
}

function setPage(page) {
  activePage = page
  for (const view of document.querySelectorAll('[data-page-content]')) {
    const active = view.dataset.pageContent === page
    view.hidden = !active
    view.style.display = active ? '' : 'none'
    view.setAttribute('aria-hidden',String(!active))
    view.classList.toggle('is-active', active)
  }
  for (const btn of document.querySelectorAll('[data-page]')) {
    btn.classList.toggle('is-active', btn.dataset.page === page)
  }
  closeSheets()
  // Не закрываем боковую панель из setPage: эта функция вызывается
  // фоновыми обновлениями и после авторизации. Закрытие меню выполняется
  // только явными обработчиками пользовательских действий.
  if (page === 'home') renderDashboard()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function renderDashboard() {
  const now = new Date()
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dayEnd = dayStart + 24 * 60 * 60 * 1000
  const todayKey = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')

  // Для прогресса учитываем все задачи на сегодня, включая уже выполненные.
  const allTodayTasks = tasks
    .filter((task) => task.due !== null && task.due >= dayStart && task.due < dayEnd)
    .sort((a, b) => a.due - b.due)
  const todayTasks = allTodayTasks.filter((task) => !task.done)
  const todayDoneCount = allTodayTasks.filter((task) => task.done).length
  const taskPercent = allTodayTasks.length ? Math.round(todayDoneCount / allTodayTasks.length * 100) : 0

  const todayTaskIds = new Set(allTodayTasks.map((task) => task.id))
  const criticalTasks = tasks
    .filter((task) => !task.done && String(task.priority) === '5' && !todayTaskIds.has(task.id))
    .sort((a, b) => {
      if (a.due === null && b.due !== null) return 1
      if (a.due !== null && b.due === null) return -1
      return (a.due ?? 0) - (b.due ?? 0)
    })

  homeProgressDate.textContent = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
  homeTasksProgressLabel.textContent = `${todayDoneCount} из ${allTodayTasks.length} выполнено · ${taskPercent}%`
  homeTasksProgressBar.style.width = taskPercent + '%'

  // Читаем дневник питания того же аккаунта, что и модуль питания.
  let nutritionPercent = null
  try {
    const session = JSON.parse(localStorage.getItem('my-tasks-session') || 'null')
    const suffix = session?.user?.id ? ':' + session.user.id : ':local'
    const profile = JSON.parse(localStorage.getItem('my-tasks-nutrition-profile' + suffix) || '{}')
    const accountProfile = JSON.parse(localStorage.getItem('my-tasks-profile-data' + suffix) || '{}')
    const metadataProfile = session?.user?.user_metadata?.profile_data || {}
    // Fall back to the account profile if the nutrition module has not yet copied its basics.
    profile.sex = profile.sex || accountProfile.sex || metadataProfile.sex || ''
    profile.height = profile.height || accountProfile.height || metadataProfile.height || 0
    profile.weight = profile.weight || accountProfile.weight || metadataProfile.weight || 0
    profile.age = profile.age || (accountProfile.birthDate || metadataProfile.birthDate
      ? Math.max(1, Math.floor((Date.now() - new Date((accountProfile.birthDate || metadataProfile.birthDate) + 'T12:00:00').getTime()) / 31557600000)) : 0)
    const days = JSON.parse(localStorage.getItem('my-tasks-nutrition-days' + suffix) || '{}')
    const dayEntries = Array.isArray(days?.[todayKey]?.entries) ? days[todayKey].entries : []
    const weight = Number(profile.weight) || 0
    const height = Number(profile.height) || 0
    const age = Number(profile.age) || 0
    const sex = profile.sex
    if (weight && height && age && ['male', 'female'].includes(sex)) {
      const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161)
      const maintenance = bmr * (Number(profile.activity) || 1.55)
      const target = Math.max(1200, maintenance + (profile.goal === 'gain' ? 250 : profile.goal === 'lose' ? -400 : 0))
      const consumed = dayEntries.reduce((sum, entry) => sum + (Number(entry.kcal) || 0) * (Number(entry.grams) || 0) / 100, 0)
      nutritionPercent = Math.round(consumed / target * 100)
      homeNutritionProgressLabel.textContent = `${nutritionPercent}% дневной нормы · ${Math.round(consumed)} из ${Math.round(target)} ккал`
      homeNutritionProgressBar.style.width = Math.min(100, nutritionPercent) + '%'
      homeNutritionProgressBar.classList.toggle('is-over-target', nutritionPercent > 100)
    } else {
      homeNutritionProgressLabel.textContent = 'Рассчитай дневную норму в разделе «Питание»'
      homeNutritionProgressBar.style.width = '0%'
      homeNutritionProgressBar.classList.remove('is-over-target')
    }
  } catch {
    homeNutritionProgressLabel.textContent = 'Данные питания пока недоступны'
    homeNutritionProgressBar.style.width = '0%'
    homeNutritionProgressBar.classList.remove('is-over-target')
  }

  const renderTaskList = (container, empty, items, emptyText, dateLabel) => {
    container.innerHTML = ''
    empty.hidden = items.length > 0
    empty.textContent = emptyText
    for (const task of items) {
      const item = document.createElement('li')
      item.className = 'home-task-item' + (task.done ? ' is-done' : '')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'home-task-open'
      button.addEventListener('click', () => openEventDetails(task.id))
      const title = document.createElement('span')
      title.className = 'home-task-title'
      title.textContent = task.text
      const meta = document.createElement('span')
      meta.className = 'home-task-meta'
      const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
      meta.textContent = dateLabel(task, priority)
      button.append(title, meta)
      item.append(button)
      container.append(item)
    }
  }

  renderTaskList(
    homeTodayList,
    homeTodayEmpty,
    todayTasks,
    'На сегодня активных задач нет.',
    (task, priority) => `${formatDateTime(task.due)} · ${priority.title}`
  )
  renderTaskList(
    homeCriticalList,
    homeCriticalEmpty,
    criticalTasks,
    'Нет активных задач с критическим приоритетом.',
    (task, priority) => `${task.due !== null ? formatDateTime(task.due) : 'Без срока'} · ${priority.title}`
  )
}
function renderCalendar() {
  closeCalendarPopover()
  renderDayColorControls()
  renderDayEmojiControls()
  calendarColorOptions.closest('.cal-day-color-controls').hidden = !calDaySelectionMade
  calendarLayout.classList.toggle('is-period-view', calView !== 'month')
  calendarSide.hidden = calView !== 'month'
  renderCalendarHeader()
  renderCalendarSide()
  if (calView === 'month') {
    calendarGrid.hidden = false
    calendarWeekdays.hidden = false
    calendarWeekList.hidden = true
    calendarDayView.hidden = true
    renderCalendarMonth()
  } else if (calView === 'week') {
    calendarGrid.hidden = true
    calendarWeekdays.hidden = true
    calendarWeekList.hidden = false
    calendarDayView.hidden = true
    renderCalendarWeek()
  } else {
    calendarGrid.hidden = true
    calendarWeekdays.hidden = true
    calendarWeekList.hidden = true
    calendarDayView.hidden = false
    renderCalendarDay()
  }
}

function renderCalendarHeader() {
  if (calView === 'month') {
    calendarTitle.textContent = `${CAL_MONTHS[calCursor.getMonth()]} ${calCursor.getFullYear()}`
  } else if (calView === 'week') {
    const start = mondayOf(calCursor)
    const end = addDays(start, 6)
    const sameMonth = new Date(start).getMonth() === new Date(end).getMonth()
    calendarTitle.textContent = sameMonth
      ? `${new Date(start).getDate()}–${new Date(end).getDate()} ${CAL_MONTHS[new Date(end).getMonth()].toLowerCase()} ${new Date(end).getFullYear()}`
      : `${new Date(start).getDate()} ${CAL_MONTHS[new Date(start).getMonth()].toLowerCase()} – ${new Date(end).getDate()} ${CAL_MONTHS[new Date(end).getMonth()].toLowerCase()}`
  } else {
    calendarTitle.textContent = new Date(calSelected).toLocaleDateString('ru-RU', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    })
  }
  for (const btn of calendarModes.querySelectorAll('button')) {
    btn.classList.toggle('is-active', btn.dataset.calView === calView)
  }
}

function taskDotClass(task) {
  const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
  return priority.className
}

function renderCalendarMonth() {
  calendarWeekdays.innerHTML = ''
  for (const name of CAL_WEEKDAYS) {
    const cell = document.createElement('div')
    cell.className = 'cal-weekday'
    cell.textContent = name
    calendarWeekdays.append(cell)
  }

  calendarGrid.innerHTML = ''
  const monthStart = new Date(calCursor.getFullYear(), calCursor.getMonth(), 1)
  const gridStart = mondayOf(monthStart)
  for (let i = 0; i < 42; i++) {
    const dayStart = addDays(gridStart, i)
    appendDayCell(calendarGrid, dayStart, { compact: true })
  }
}

function renderCalendarWeek() {
  calendarWeekList.innerHTML = ''
  const weekStart = mondayOf(calCursor)
  for (let i = 0; i < 7; i++) {
    const dayStart = addDays(weekStart, i)
    const dayTasks = tasksForDay(dayStart).sort((a, b) => (a.due ?? 0) - (b.due ?? 0))
    const dayPayments = paymentsForDay(dayStart)
    const col = document.createElement('div')
    col.className = 'cal-week-col'
    if (dayStart === calToday) col.classList.add('is-today')
    if (dayStart === calSelected) col.classList.add('is-selected')
    const mark = dayMarks[dayMarkKey(dayStart)]
    if (mark) { col.classList.add('has-day-mark'); col.style.setProperty('--day-mark-color', mark) }

    const head = document.createElement('button')
    head.type = 'button'
    head.className = 'cal-week-col-head'
    const date = new Date(dayStart)
    head.innerHTML = `<span class="cal-week-col-name"></span><span class="cal-week-col-num"></span>`
    head.querySelector('.cal-week-col-name').textContent = CAL_WEEKDAYS[i]
    head.querySelector('.cal-week-col-num').textContent = date.getDate()
    const dayEmoji = dayEmojiMarks[dayMarkKey(dayStart)]
    if (dayEmoji) {
      const emoji = document.createElement('span')
      emoji.className = 'cal-week-emoji-mark'
      emoji.textContent = dayEmoji
      emoji.title = 'Отметка дня'
      head.append(emoji)
    }
    head.addEventListener('click', () => {
      calDaySelectionMade = true
      calSelected = dayStart
      calCursor = new Date(dayStart)
      calView = 'day'
      renderCalendar()
    })
    attachCalendarPopover(head, dayStart, dayTasks)
    col.append(head)

    const body = document.createElement('div')
    body.className = 'cal-week-col-body'
    const dayEmoji = dayEmojiMarks[dayMarkKey(dayStart)]
    if (dayEmoji) {
      const emoji = document.createElement('div')
      emoji.className = 'cal-week-emoji-chip'
      emoji.textContent = dayEmoji
      emoji.title = 'Отметка дня'
      body.append(emoji)
    }
    if (!dayTasks.length && !dayPayments.length && !dayEmoji) {
      const empty = document.createElement('span')
      empty.className = 'cal-week-empty'
      empty.textContent = 'Нет событий'
      body.append(empty)
    } else {
      for (const task of dayTasks) body.append(buildTaskChip(task))
      for (const payment of dayPayments) {
        const marker = document.createElement('div')
        marker.className = 'cal-task cal-payment-chip'
        marker.textContent = '💸 ' + payment.name
        marker.title = formatMoney(payment.amount) + ' · ' + ({urgent:'Срочный',important:'Важный',later:'Может подождать'}[payment.priority] || 'Важный')
        body.append(marker)
      }
    }
    col.append(body)
    calendarWeekList.append(col)
  }
}

function renderCalendarDay() {
  calendarDayView.innerHTML = ''

  const title = document.createElement('h3')
  title.className = 'cal-day-title'
  title.textContent = new Date(calSelected).toLocaleDateString('ru-RU', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
  calendarDayView.append(title)

  const dayTasks = tasksForDay(calSelected).sort((a, b) => (a.due ?? 0) - (b.due ?? 0))
  const dayPayments = paymentsForDay(calSelected)
  const dayEmoji = dayEmojiMarks[dayMarkKey(calSelected)]
  if (dayEmoji) {
    const marker = document.createElement('div')
    marker.className = 'cal-day-emoji-detail'
    marker.textContent = dayEmoji
    marker.setAttribute('aria-label', 'Отметка дня')
    calendarDayView.append(marker)
  }
  if (!dayTasks.length && !dayPayments.length && !dayEmoji) {
    const empty = document.createElement('p')
    empty.className = 'empty-state'
    empty.textContent = 'Нет событий на этот день.'
    calendarDayView.append(empty)
    return
  }

  const listEl = document.createElement('ul')
  listEl.className = 'cal-day-list'
  for (const task of dayTasks) listEl.append(buildDayTaskCard(task))
  for (const payment of dayPayments) {
    const item = document.createElement('li')
    item.className = 'task-item cal-day-card cal-payment-card'
    const icon = document.createElement('span'); icon.className = 'task-check'; icon.textContent = '💸'
    const body = document.createElement('div'); body.className = 'task-body'
    const title = document.createElement('strong'); title.textContent = payment.name
    const meta = document.createElement('div'); meta.className = 'task-meta'
    meta.textContent = formatMoney(payment.amount) + ' · ' + ({urgent:'Срочный',important:'Важный',later:'Может подождать'}[payment.priority] || 'Важный')
    body.append(title,meta); item.append(icon,body); listEl.append(item)
  }
  calendarDayView.append(listEl)
}

function buildDayTaskCard(task) {
  const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
  const category = CATEGORY_BY_VALUE.get(task.category) ?? CATEGORY_BY_VALUE.get(DEFAULT_CATEGORY)

  const item = document.createElement('li')
  item.className = `task-item cal-day-card ${priority.className}` + (task.done ? ' is-done' : '') + (isOverdue(task) ? ' is-overdue' : '')
  item.dataset.id = task.id

  const check = document.createElement('button')
  check.className = 'task-check'
  check.type = 'button'
  check.setAttribute('aria-label', task.done ? 'Отменить выполнение' : 'Отметить выполненной')
  check.textContent = task.done ? '✓' : ''
  check.addEventListener('click', () => toggleTaskDone(task))

  const body = document.createElement('div')
  body.className = 'task-body'

  const top = document.createElement('div')
  top.className = 'task-top'
  const text = document.createElement('span')
  text.className = 'task-text'
  text.textContent = task.text
  const prioBadge = document.createElement('span')
  prioBadge.className = `badge prio ${priority.className}`
  prioBadge.textContent = priority.label
  prioBadge.title = `Приоритет: ${priority.title}`
  prioBadge.setAttribute('aria-label', `Приоритет: ${priority.title}`)
  top.append(text, prioBadge)

  const meta = document.createElement('div')
  meta.className = 'task-meta'
  const catBadge = document.createElement('span')
  catBadge.className = 'badge cat task-event-icon'
  catBadge.textContent = task.icon || categoryIconFallback(task.category)
  catBadge.setAttribute('aria-label', 'Значок события')
  meta.append(catBadge)

  const due = document.createElement('span')
  due.className = 'task-due'
  due.textContent = task.due !== null ? formatDateTime(task.due) : 'Без срока'
  if (task.due === null) due.classList.add('no-due')
  meta.append(due)

  body.append(top, meta)

  const status = document.createElement('span')
  status.className = 'cal-day-status'
  if (task.done) {
    status.textContent = 'Выполнено'
    status.classList.add('is-done-label')
  } else if (isOverdue(task)) {
    status.textContent = 'Просрочено'
    status.classList.add('is-overdue-label')
  } else {
    status.textContent = 'Активна'
  }
  body.append(status)

  const actions = document.createElement('div')
  actions.className = 'task-actions'

  const edit = document.createElement('button')
  edit.className = 'task-edit'
  edit.type = 'button'
  edit.setAttribute('aria-label', 'Редактировать задачу')
  edit.textContent = '✎'
  edit.addEventListener('click', () => {
    editingId = task.id
    openTaskManager()
  })

  const del = document.createElement('button')
  del.className = 'task-delete'
  del.type = 'button'
  del.setAttribute('aria-label', 'Удалить задачу')
  del.textContent = '×'
  del.addEventListener('click', () => {
    tasks = tasks.filter((t) => t.id !== task.id)
    saveTasks()
    render()
  })

  actions.append(edit, del)
  item.append(check, body, actions)
  return item
}

function buildTaskChip(task, { detailed = false } = {}) {
  const priority = PRIORITY_BY_VALUE.get(task.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
  const chip = document.createElement('div')
  chip.setAttribute('role', 'button')
  chip.tabIndex = 0
  chip.className = `cal-task ${priority.className}` + (task.done ? ' is-done' : '') + (isOverdue(task) ? ' is-overdue' : '')
  chip.dataset.id = task.id

  const time = document.createElement('span')
  time.className = 'cal-task-time'
  time.textContent = task.due !== null
    ? new Date(task.due).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : '—'

  const text = document.createElement('span')
  text.className = 'cal-task-text'
  text.textContent = task.text

  chip.append(time, text)

  if (detailed) {
    const category = CATEGORY_BY_VALUE.get(task.category) ?? CATEGORY_BY_VALUE.get(DEFAULT_CATEGORY)
    const cat = document.createElement('span')
    cat.className = `badge cat ${category.className}`
    cat.textContent = category.label
    const prio = document.createElement('span')
    prio.className = `badge prio ${priority.className}`
    prio.textContent = priority.label
    chip.append(cat, prio)
  }
  chip.addEventListener('click', () => openEventDetails(task.id))
  chip.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openEventDetails(task.id)
    }
  })
  return chip
}

function toggleTaskDone(task) {
  if (task.done) return
  task.done = true
  saveTasks()
  render()
}

function appendDayCell(grid, dayStart, { compact = false } = {}) {
  const cell = document.createElement('button')
  cell.type = 'button'
  cell.className = 'cal-day'
  const date = new Date(dayStart)
  const inMonth = date.getMonth() === calCursor.getMonth()
  if (!inMonth) cell.classList.add('is-outside')
  if (dayStart === calToday) cell.classList.add('is-today')
  if (dayStart === calSelected) cell.classList.add('is-selected')
  const mark = dayMarks[dayMarkKey(dayStart)]
  if (mark) { cell.classList.add('has-day-mark'); cell.style.setProperty('--day-mark-color', mark) }

  const num = document.createElement('span')
  num.className = 'cal-day-num'
  num.textContent = String(date.getDate())
  cell.append(num)
  const dayEmoji = dayEmojiMarks[dayMarkKey(dayStart)]
  if (dayEmoji) {
    const emoji = document.createElement('span')
    emoji.className = 'cal-day-emoji-mark'
    emoji.textContent = dayEmoji
    emoji.title = 'Отметка дня'
    cell.append(emoji)
  }

  const dayTasks = tasksForDay(dayStart)
  const dayPayments = paymentsForDay(dayStart)
  if (dayPayments.length) {
    const paymentIcon = document.createElement('span')
    paymentIcon.className = 'cal-category-icons cal-payment-icon'
    paymentIcon.textContent = '💸'
    paymentIcon.title = dayPayments.map(x => x.name + ' · ' + formatMoney(x.amount)).join('\n')
    cell.append(paymentIcon)
  }
  if (dayTasks.length) {
    if (compact) {
      const count = document.createElement('span')
      count.className = 'cal-task-count'
      count.textContent = `${dayTasks.length} ${dayTasks.length === 1 ? 'задача' : dayTasks.length < 5 ? 'задачи' : 'задач'}`
      cell.append(count)
      const dots = document.createElement('span')
      dots.className = 'cal-dots'
      const byPriority = Object.fromEntries(PRIORITIES.map((priority) => [priority.value, 0]))
      for (const t of dayTasks) {
        if (t.done) continue
        const p = PRIORITY_BY_VALUE.get(t.priority) ?? PRIORITY_BY_VALUE.get(DEFAULT_PRIORITY)
        if (byPriority[p.value] !== undefined) byPriority[p.value]++
      }
      for (const value of PRIORITIES.map((priority) => priority.value)) {
        if (byPriority[value] > 0) {
          const dot = document.createElement('i')
          dot.className = `cal-dot prio-${value}`
          dots.append(dot)
        }
      }
      cell.append(dots)
      const eventIcons = [...new Set(dayTasks.map((task) => task.icon || categoryIconFallback(task.category)))]
      const markers = document.createElement('span')
      markers.className = 'cal-category-icons'
      for (const emoji of eventIcons) {
        const marker = document.createElement('span')
        marker.textContent = emoji
        marker.setAttribute('aria-label', 'Значок события')
        markers.append(marker)
      }
      cell.append(markers)
      if (dayTasks.length > 3) {
        const more = document.createElement('button')
        more.type = 'button'
        more.className = 'cal-more'
        more.textContent = `Ещё +${dayTasks.length}`
        more.addEventListener('click', (event) => {
          event.stopPropagation()
          calSelected = dayStart
          calCursor = new Date(dayStart)
          calView = 'day'
          renderCalendar()
        })
        cell.append(more)
      }
    } else {
      const chips = document.createElement('div')
      chips.className = 'cal-chips'
      for (const task of dayTasks.slice(0, 3)) chips.append(buildTaskChip(task))
      if (dayTasks.length > 3) {
        const more = document.createElement('span')
        more.className = 'cal-more'
        more.textContent = `+${dayTasks.length - 3}`
        chips.append(more)
      }
      cell.append(chips)
    }
  }
  cell.addEventListener('click', () => {
    calDaySelectionMade = true
    calSelected = dayStart
    calCursor = new Date(dayStart)
    renderCalendar()
  })
  attachCalendarPopover(cell, dayStart, dayTasks)
  grid.append(cell)
}

function renderCalendarSide() {
  const dayTasks = tasksForDay(calSelected)
  const date = new Date(calSelected)
  calendarStatsDate.textContent = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

  const overdue = dayTasks.filter((t) => isOverdue(t)).length
  calendarStatTotal.textContent = String(dayTasks.length)
  calendarStatActive.textContent = String(dayTasks.filter((t) => !t.done).length)
  calendarStatDone.textContent = String(dayTasks.filter((t) => t.done).length)
  calendarStatOverdue.textContent = String(overdue)

  const upcoming = tasks
    .filter((t) => !t.done && t.due !== null && startOfDay(t.due) >= calToday)
    .sort((a, b) => a.due - b.due)
    .slice(0, 5)
  calendarUpcoming.innerHTML = ''
  for (const task of upcoming) {
    const item = document.createElement('li')
    item.className = 'cal-upcoming-item' + (task.done ? ' is-done' : '')

    const dot = document.createElement('i')
    dot.className = 'cal-dot ' + taskDotClass(task)

    const text = document.createElement('span')
    text.className = 'cal-upcoming-text'
    text.textContent = task.text

    const time = document.createElement('time')
    time.textContent = formatDateTime(task.due)

    item.append(dot, text, time)
    calendarUpcoming.append(item)
  }
  calendarUpcomingEmpty.hidden = upcoming.length > 0
}

document.querySelector('#cal-prev').addEventListener('click', () => {
  if (calView === 'month') calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1)
  else if (calView === 'week') calCursor = new Date(addDays(calCursor.getTime(), -7))
  else calSelected = addDays(calSelected, -1)
  renderCalendar()
})

document.querySelector('#cal-next').addEventListener('click', () => {
  if (calView === 'month') calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1)
  else if (calView === 'week') calCursor = new Date(addDays(calCursor.getTime(), 7))
  else calSelected = addDays(calSelected, 1)
  renderCalendar()
})

document.querySelector('#cal-today').addEventListener('click', () => {
  calCursor = new Date(calToday)
  calSelected = calToday
  renderCalendar()
})

calendarModes.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-cal-view]')
  if (!btn || btn.dataset.calView === calView) return
  calView = btn.dataset.calView
  if (calView === 'week') calCursor = new Date(calSelected)
  renderCalendar()
})



function categoryIconFallback(category) {
  const icons = { work: '💼', training: '🏋️', learning: '📚', finance: '💰', personal: '❤️', other: '📌' }
  return icons[category] || DEFAULT_EVENT_EMOJI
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
  priorityBadge.title = `Приоритет: ${priority.title}`
  priorityBadge.setAttribute('aria-label', `Приоритет: ${priority.title}`)

  top.append(text, priorityBadge)

  const meta = document.createElement('div')
  meta.className = 'task-meta'

  const categoryBadge = document.createElement('span')
  categoryBadge.className = 'badge cat task-event-icon'
  categoryBadge.textContent = task.icon || categoryIconFallback(task.category)
  categoryBadge.setAttribute('aria-label', 'Значок события')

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

  const reminder = document.createElement('button')
  reminder.className = 'task-reminder-open'
  reminder.type = 'button'
  reminder.textContent = task.reminder ? 'Напоминание настроено' : 'Напомнить'
  reminder.setAttribute('aria-label', 'Настроить напоминание')
  actions.append(reminder, edit, del)

  body.append(top, meta, created)
  if (task.description) {
    const description = document.createElement('p')
    description.className = 'task-description'
    description.textContent = task.description
    body.append(description)
  }
  body.append(actions)
  if (task.reminder) {
    const reminderInfo = document.createElement('p')
    reminderInfo.className = 'task-reminder-info'
    reminderInfo.textContent = describeReminder(task.reminder)
    body.append(reminderInfo)
  }
  if (reminderEditingId === task.id) renderReminderEditor(body, task)
}

function renderEditing(item, body, task) {
  item.classList.add('is-editing')

  const editInput = document.createElement('input')
  editInput.className = 'task-edit-input'
  editInput.type = 'text'
  editInput.maxLength = 200
  editInput.value = task.text

  const descriptionEdit = document.createElement('textarea')
  descriptionEdit.className = 'task-edit-description'
  descriptionEdit.rows = 3
  descriptionEdit.maxLength = 5000
  descriptionEdit.placeholder = 'Описание задачи (необязательно)'
  descriptionEdit.value = task.description || ''

  editInput.focus()
  editInput.setSelectionRange(editInput.value.length, editInput.value.length)

  const dueEdit = document.createElement('input')
  dueEdit.className = 'task-edit-due'
  dueEdit.type = 'datetime-local'
  dueEdit.value = task.due !== null ? toDatetimeLocalValue(task.due) : ''

  const row = document.createElement('div')
  row.className = 'task-edit-row'

  const priorityEdit = buildSelect(PRIORITIES, task.priority, 'task-edit-priority')
  const categoryTypeEdit = buildSelect(CATEGORIES, task.category || DEFAULT_CATEGORY, 'task-edit-category-type')
  const categoryEdit = buildSelect(EVENT_EMOJIS.map((emoji) => ({ value: emoji, label: emoji })), task.icon || categoryIconFallback(task.category), 'task-edit-category')

  row.append(
    wrapWithLabel(priorityEdit, 'Приоритет'),
    wrapWithLabel(categoryTypeEdit, 'Категория'),
    wrapWithLabel(categoryEdit, 'Значок'),
  )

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

  body.append(editInput, descriptionEdit, dueEdit, row, actions)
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


function normalizeReminder(reminder) {
  if (!reminder || typeof reminder !== 'object') return null
  const modes = ['daily', 'week', 'day', 'hour']
  if (!modes.includes(reminder.mode)) return null
  if (reminder.mode === 'daily') {
    if (typeof reminder.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reminder.startDate)) return null
    const time = typeof reminder.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.time) ? reminder.time : '09:00'
    return { mode: 'daily', startDate: reminder.startDate, time }
  }
  return { mode: reminder.mode }
}

function localDateInputValue(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function describeReminder(reminder) {
  if (reminder.mode === 'daily') return `Каждый день с ${reminder.startDate}, в ${reminder.time}`
  const labels = { week: 'За неделю до срока', day: 'За день до срока', hour: 'За час до срока' }
  return labels[reminder.mode] || 'Напоминание'
}

function renderReminderEditor(body, task) {
  const panel = document.createElement('div')
  panel.className = 'task-reminder-editor'

  const title = document.createElement('strong')
  title.textContent = 'Напоминание'
  panel.append(title)

  const modeLabel = document.createElement('label')
  modeLabel.className = 'reminder-field'
  const modeCaption = document.createElement('span')
  modeCaption.textContent = 'Когда напоминать'
  const mode = document.createElement('select')
  mode.className = 'reminder-mode'
  for (const [value, label] of [
    ['daily', 'Каждый день'],
    ['week', 'За неделю до события'],
    ['day', 'За день до события'],
    ['hour', 'За час до события'],
  ]) {
    const option = document.createElement('option')
    option.value = value
    option.textContent = label
    mode.append(option)
  }
  mode.value = task.reminder?.mode || 'daily'
  modeLabel.append(modeCaption, mode)
  panel.append(modeLabel)

  const dailyFields = document.createElement('div')
  dailyFields.className = 'reminder-daily-fields'
  const dateLabel = document.createElement('label')
  dateLabel.className = 'reminder-field'
  const dateCaption = document.createElement('span')
  dateCaption.textContent = 'Начать напоминать с'
  const date = document.createElement('input')
  date.type = 'date'
  date.className = 'reminder-start'
  date.value = task.reminder?.mode === 'daily' ? task.reminder.startDate : localDateInputValue()
  dateLabel.append(dateCaption, date)
  const timeLabel = document.createElement('label')
  timeLabel.className = 'reminder-field'
  const timeCaption = document.createElement('span')
  timeCaption.textContent = 'Время'
  const time = document.createElement('input')
  time.type = 'time'
  time.className = 'reminder-time'
  time.value = task.reminder?.mode === 'daily' ? task.reminder.time : '09:00'
  timeLabel.append(timeCaption, time)
  dailyFields.append(dateLabel, timeLabel)
  panel.append(dailyFields)

  const hint = document.createElement('p')
  hint.className = 'reminder-hint'
  hint.textContent = 'Для напоминания за неделю, день или час у задачи должен быть установлен срок.'
  panel.append(hint)

  const feedback = document.createElement('p')
  feedback.className = 'reminder-feedback'
  feedback.setAttribute('aria-live', 'polite')
  panel.append(feedback)

  const actions = document.createElement('div')
  actions.className = 'reminder-actions'
  const save = document.createElement('button')
  save.type = 'button'
  save.className = 'task-reminder-save'
  save.textContent = 'Сохранить'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'task-reminder-cancel'
  cancel.textContent = 'Отмена'
  actions.append(save, cancel)
  if (task.reminder) {
    const disable = document.createElement('button')
    disable.type = 'button'
    disable.className = 'task-reminder-disable'
    disable.textContent = 'Отключить'
    actions.append(disable)
  }
  panel.append(actions)

  const updateFields = () => {
    dailyFields.hidden = mode.value !== 'daily'
    hint.hidden = mode.value === 'daily'
  }
  mode.addEventListener('change', updateFields)
  updateFields()
  body.append(panel)
}

function saveTaskReminder(id) {
  const task = tasks.find((item) => item.id === id)
  const scope = list.querySelector(`[data-id="${CSS.escape(id)}"]`)
  const mode = scope?.querySelector('.reminder-mode')?.value
  const startDate = scope?.querySelector('.reminder-start')?.value
  const time = scope?.querySelector('.reminder-time')?.value || '09:00'
  const feedback = scope?.querySelector('.reminder-feedback')
  if (!task || !mode) return
  if (mode === 'daily') {
    if (!startDate) {
      if (feedback) feedback.textContent = 'Укажи дату начала ежедневных напоминаний.'
      return
    }
    task.reminder = { mode, startDate, time }
  } else {
    if (task.due === null) {
      if (feedback) feedback.textContent = 'Сначала укажи срок выполнения задачи.'
      return
    }
    task.reminder = { mode }
  }
  reminderEditingId = null
  saveTasks()
  render()
  void requestReminderPermission()
}

async function requestReminderPermission() {
  if (!('Notification' in window)) return
  if (Notification.permission === 'default') {
    try { await Notification.requestPermission() } catch (error) { console.warn('Не удалось запросить разрешение на уведомления:', error) }
  }
  if (Notification.permission !== 'granted') {
    console.info('Разрешение на уведомления не выдано. Напоминания сохраняются, но показываться не будут.')
  }
}

const REMINDER_SENT_KEY = 'my-tasks-reminders-sent'
function readReminderSent() {
  try { return JSON.parse(localStorage.getItem(REMINDER_SENT_KEY) || '{}') } catch { return {} }
}
function sendTaskReminder(task, key) {
  const sent = readReminderSent()
  if (sent[key]) return
  sent[key] = Date.now()
  try { localStorage.setItem(REMINDER_SENT_KEY, JSON.stringify(sent)) } catch {}
  const options = { body: task.text, tag: `task-reminder-${task.id}` }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => registration.showNotification('Напоминание о задаче', options))
      .catch(() => new Notification('Напоминание о задаче', options))
  } else {
    new Notification('Напоминание о задаче', options)
  }
}
function checkTaskReminders() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const now = new Date()
  const today = now.toLocaleDateString('en-CA')
  for (const task of tasks) {
    if (task.done || !task.reminder) continue
    const reminder = normalizeReminder(task.reminder)
    if (!reminder) continue
    if (reminder.mode === 'daily') {
      if (today < reminder.startDate) continue
      const scheduled = new Date(`${today}T${reminder.time}:00`)
      const key = `${task.id}:daily:${today}`
      if (now >= scheduled) sendTaskReminder(task, key)
    } else if (task.due !== null) {
      const offsets = { week: 7 * 86400000, day: 86400000, hour: 3600000 }
      const target = task.due - offsets[reminder.mode]
      const key = `${task.id}:${reminder.mode}:${task.due}`
      if (now.getTime() >= target) sendTaskReminder(task, key)
    }
  }
}

function finishEditing(id) {
  reminderEditingId = null
  const scope = list.querySelector(`[data-id="${CSS.escape(id)}"]`)
  const inputEl = scope?.querySelector('.task-edit-input')
  const descriptionEl = scope?.querySelector('.task-edit-description')
  const dueEl = scope?.querySelector('.task-edit-due')
  const priorityEl = scope?.querySelector('.task-edit-priority')
  const categoryEl = scope?.querySelector('.task-edit-category')
  const categoryTypeEl = scope?.querySelector('.task-edit-category-type')

  const text = inputEl ? inputEl.value.trim() : ''
  const task = tasks.find((t) => t.id === id)
  if (task && text) {
    task.text = text
    task.description = descriptionEl ? descriptionEl.value.trim() : (task.description || '')
    task.due = dueEl && dueEl.value ? new Date(dueEl.value).getTime() : null
    if (priorityEl) task.priority = priorityEl.value
    if (categoryTypeEl) task.category = categoryTypeEl.value
    if (categoryEl) task.icon = categoryEl.value
  }
  editingId = null
  saveTasks()
  render()
}

prioritySelect.append(
  ...PRIORITIES.map((p) => {
    const option = document.createElement('option')
    option.value = p.value
    option.textContent = p.label
    prioritySelect.append(option)
  }),
)
prioritySelect.value = DEFAULT_PRIORITY

categoryTypeSelect.append(
  ...CATEGORIES.map((category) => {
    const option = document.createElement('option')
    option.value = category.value
    option.textContent = category.label
    return option
  }),
)
categoryTypeSelect.value = DEFAULT_CATEGORY

categorySelect.append(
  ...EVENT_EMOJIS.map((emoji) => {
    const option = document.createElement('option')
    option.value = emoji
    option.textContent = emoji
    return option
  }),
)
categorySelect.value = DEFAULT_EVENT_EMOJI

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
initNutrition()
render()
;['mytasks:finance-changed','mytasks:nutrition-changed','mytasks:training-data-changed','mytasks:productivity-changed','mytasks:profile-updated'].forEach((name) => {
  window.addEventListener(name, () => {
    if (syncSession && configured()) {
      localStorage.setItem(scopedKey(PENDING_SYNC_KEY), '1')
      void pushTasks()
    }
  })
})

if (!configured()) {
  updateSyncUI('Синхронизация пока не настроена. Пока задачи хранятся на этом устройстве.', false)
} else if (syncSession) {
  void pullTasks()
} else {
  updateSyncUI('Войдите или создайте аккаунт, чтобы включить синхронизацию.', false)
}

window.addEventListener('focus', () => {
  if (syncSession && !syncBusy) void pullTasks()
  checkTaskReminders()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkTaskReminders()
})
checkTaskReminders()
window.setInterval(() => {
  checkTaskReminders()
  if (syncSession && !syncBusy) void pullTasks()
}, 30_000)
