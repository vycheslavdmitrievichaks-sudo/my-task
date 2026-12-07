const MEALS = [
  { id: 'breakfast', label: 'Завтрак' },
  { id: 'lunch', label: 'Обед' },
  { id: 'dinner', label: 'Ужин' },
  { id: 'snack', label: 'Перекус' },
]
const NUTRITION_PROFILE_KEY = 'my-tasks-nutrition-profile'
const NUTRITION_FOODS_KEY = 'my-tasks-nutrition-foods'
const NUTRITION_DAYS_KEY = 'my-tasks-nutrition-days'

const $ = (selector, root = document) => root.querySelector(selector)
const safeRead = (key, fallback) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    return value ?? fallback
  } catch { return fallback }
}
const accountId = () => {
  try {
    const session = JSON.parse(localStorage.getItem('my-tasks-session') || 'null')
    return session?.user?.id ? ':' + session.user.id : ':local'
  } catch { return ':local' }
}
const storageKey = (base) => base + accountId()
const dateKey = (date) => {
  const d = new Date(date)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}
const round = (value) => Math.round((Number(value) || 0) * 10) / 10
const numberValue = (selector) => Number($(selector).value) || 0
const fmt = (value) => Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 1 })

export function initNutrition() {
  const page = $('[data-page-content="nutrition"]')
  if (!page || page.dataset.initialized === 'true') return
  page.dataset.initialized = 'true'

  const profile = safeRead(storageKey(NUTRITION_PROFILE_KEY), {})
  const foods = safeRead(storageKey(NUTRITION_FOODS_KEY), [])
  const days = safeRead(storageKey(NUTRITION_DAYS_KEY), {})
  let selectedDate = new Date()
  selectedDate.setHours(12, 0, 0, 0)
  let recipeIngredients = []
  let targets = null

  const profileFields = {
    age: '#nutrition-age', height: '#nutrition-height',
    weight: '#nutrition-weight', activity: '#nutrition-activity', goal: '#nutrition-goal',
  }
  const profileForm = $('#nutrition-profile-form')
  const foodForm = $('#nutrition-food-form')
  const dateInput = $('#nutrition-date')
  const recipeBuilder = $('#nutrition-recipe-builder')

  const openNutritionDialog = (id) => {
    const dialog = $('#' + id)
    if (dialog && !dialog.open) dialog.showModal()
  }
  $('#nutrition-open-target').addEventListener('click', () => openNutritionDialog('nutrition-target-dialog'))
  $('#nutrition-open-food').addEventListener('click', () => openNutritionDialog('nutrition-food-dialog'))
  $('#nutrition-open-library').addEventListener('click', () => {
    renderLibrary()
    openNutritionDialog('nutrition-library-dialog')
  })
  page.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog')?.close())
  })
  page.querySelectorAll('.nutrition-dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close()
    })
  })

  const currentDay = () => {
    const key = dateKey(selectedDate)
    if (!days[key]) days[key] = { entries: [] }
    if (!Array.isArray(days[key].entries)) days[key].entries = []
    return days[key]
  }
  const save = () => {
    try {
      localStorage.setItem(storageKey(NUTRITION_PROFILE_KEY), JSON.stringify(profile))
      localStorage.setItem(storageKey(NUTRITION_FOODS_KEY), JSON.stringify(foods))
      localStorage.setItem(storageKey(NUTRITION_DAYS_KEY), JSON.stringify(days))
      window.dispatchEvent(new CustomEvent('mytasks:nutrition-changed'))
    } catch {
      $('#nutrition-food-feedback').textContent = 'Не удалось сохранить данные: возможно, закончилось место в хранилище.'
    }
  }
  const readProfileBasics = () => {
    try {
      const session = safeRead('my-tasks-session', null)
      const profileKey = session?.user?.id ? 'my-tasks-profile-data:' + session.user.id : 'my-tasks-profile-data:local'
      const cloud = session?.user?.user_metadata?.profile_data
      return cloud || safeRead(profileKey, {})
    } catch { return {} }
  }
  const basics = readProfileBasics()
  // Keep the nutrition profile's saved sex when account metadata has no value.
  if (basics.sex) profile.sex = basics.sex
  if (!profile.age && basics.birthDate) {
    const birth = new Date(basics.birthDate + 'T12:00:00')
    if (!Number.isNaN(birth.getTime())) profile.age = Math.max(1, Math.floor((Date.now() - birth.getTime()) / 31557600000))
  }
  if (!profile.height && basics.height) profile.height = basics.height
  if (!profile.weight && basics.weight) profile.weight = basics.weight
  // Persist imported account basics so the nutrition module and Overview read one stable profile.
  try { localStorage.setItem(storageKey(NUTRITION_PROFILE_KEY), JSON.stringify(profile)) } catch {}
  for (const [key, selector] of Object.entries(profileFields)) {
    if (profile[key] !== undefined && profile[key] !== '') $(selector).value = String(profile[key])
  }

  const getTargets = () => {
    const weight = Number(profile.weight)
    const height = Number(profile.height)
    const age = Number(profile.age)
    if (!['male', 'female'].includes(profile.sex) || !weight || !height || !age) return null
    const bmr = 10 * weight + 6.25 * height - 5 * age + (profile.sex === 'male' ? 5 : -161)
    const maintenance = bmr * (Number(profile.activity) || 1.55)
    const calories = Math.max(1200, maintenance + (profile.goal === 'gain' ? 250 : profile.goal === 'lose' ? -400 : 0))
    const protein = weight * (profile.goal === 'lose' ? 2 : 1.8)
    const fat = weight * 0.9
    const carbs = Math.max(0, (calories - protein * 4 - fat * 9) / 4)
    return { bmr: round(bmr), maintenance: round(maintenance), calories: Math.round(calories), protein: Math.round(protein), fat: Math.round(fat), carbs: Math.round(carbs) }
  }
  const readMacros = (entry) => ({
    kcal: Number(entry.kcal) || 0,
    protein: Number(entry.protein) || 0,
    fat: Number(entry.fat) || 0,
    carbs: Number(entry.carbs) || 0,
  })
  const scaledMacros = (food, grams) => {
    const factor = grams / 100
    const m = readMacros(food)
    return { kcal: m.kcal * factor, protein: m.protein * factor, fat: m.fat * factor, carbs: m.carbs * factor }
  }
  const totalsFor = (entries) => entries.reduce((sum, entry) => {
    const macros = scaledMacros(entry, entry.grams)
    for (const key of ['kcal', 'protein', 'fat', 'carbs']) sum[key] += macros[key]
    return sum
  }, { kcal: 0, protein: 0, fat: 0, carbs: 0 })

  const renderTargets = () => {
    targets = getTargets()
    const result = $('#nutrition-target-result')
    result.hidden = !targets
    if (!targets) {
      $('#nutrition-progress-note').textContent = 'Заполни пол в профиле, а также возраст, рост и вес, затем рассчитай дневную норму.'
      return
    }
    $('#nutrition-target-kcal').textContent = fmt(targets.calories)
    $('#nutrition-target-protein').textContent = targets.protein + ' г'
    $('#nutrition-target-fat').textContent = targets.fat + ' г'
    $('#nutrition-target-carbs').textContent = targets.carbs + ' г'
    $('#nutrition-ring-target').textContent = fmt(targets.calories)
    $('#nutrition-bmr-note').textContent = 'Основной обмен: ' + fmt(targets.bmr) + ' ккал. Поддержание: ' + fmt(targets.maintenance) + ' ккал. Это оценка, а не медицинское назначение.'
  }

  const renderDay = () => {
    dateInput.value = dateKey(selectedDate)
    $('#nutrition-day-label').textContent = selectedDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
    const entries = currentDay().entries
    const total = totalsFor(entries)
    $('#nutrition-total-kcal').textContent = fmt(total.kcal)
    const kcalTarget = targets?.calories || 0
    $('#nutrition-remaining-kcal').textContent = targets ? fmt(kcalTarget - total.kcal) : '—'
    $('#nutrition-ring-target').textContent = targets ? fmt(kcalTarget) : '—'
    $('#nutrition-calorie-ring').style.setProperty('--progress', (kcalTarget ? Math.min(100, total.kcal / kcalTarget * 100) : 0) + '%')
    const macros = [
      ['protein', 'Белки', targets?.protein],
      ['fat', 'Жиры', targets?.fat],
      ['carbs', 'Углеводы', targets?.carbs],
    ]
    for (const [key, label, target] of macros) {
      $('#' + 'nutrition-' + key + '-value').textContent = fmt(total[key]) + ' / ' + (target ? fmt(target) : '—') + ' г'
      $('#' + 'nutrition-' + key + '-bar').style.width = (target ? Math.min(100, total[key] / target * 100) : 0) + '%'
    }
    $('#nutrition-progress-note').textContent = targets
      ? (total.kcal > kcalTarget ? 'Цель по калориям превышена на ' + fmt(total.kcal - kcalTarget) + ' ккал.' : 'До дневной цели осталось ' + fmt(kcalTarget - total.kcal) + ' ккал.')
      : 'Заполни параметры и рассчитай дневную норму.'
    for (const meal of MEALS) {
      const mealEntries = entries.filter((entry) => entry.meal === meal.id)
      const mealTotal = totalsFor(mealEntries)
      $('#nutrition-meal-' + meal.id + '-total').textContent = fmt(mealTotal.kcal) + ' ккал'
      const container = $('#nutrition-meal-' + meal.id)
      container.innerHTML = ''
      if (!mealEntries.length) {
        const empty = document.createElement('p')
        empty.className = 'nutrition-empty'
        empty.textContent = 'Пока пусто'
        container.append(empty)
      }
      for (const entry of mealEntries) {
        const row = document.createElement('div')
        row.className = 'nutrition-entry'
        const main = document.createElement('div')
        main.className = 'nutrition-entry-main'
        const name = document.createElement('strong')
        name.textContent = entry.name
        const details = document.createElement('small')
        const macros = scaledMacros(entry, entry.grams)
        details.textContent = fmt(entry.grams) + ' г · ' + fmt(macros.kcal) + ' ккал · Б ' + fmt(macros.protein) + ' / Ж ' + fmt(macros.fat) + ' / У ' + fmt(macros.carbs)
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.className = 'nutrition-entry-delete'
        remove.textContent = '×'
        remove.setAttribute('aria-label', 'Удалить ' + entry.name)
        remove.addEventListener('click', () => {
          currentDay().entries = currentDay().entries.filter((item) => item.id !== entry.id)
          save(); renderDay()
        })
        main.append(name, details)
        row.append(main, remove)
        container.append(row)
      }
    }
  }

  const renderMealPicker = (mealId, picker) => {
    picker.innerHTML = ''
    picker.className = 'nutrition-meal-picker'
    const heading = document.createElement('div')
    heading.className = 'nutrition-meal-picker-heading'
    const title = document.createElement('strong')
    title.textContent = 'Моя база продуктов и блюд'
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'nutrition-picker-close'
    close.textContent = '×'
    close.setAttribute('aria-label', 'Закрыть список')
    close.addEventListener('click', () => picker.remove())
    heading.append(title, close)

    const search = document.createElement('input')
    search.type = 'search'
    search.className = 'nutrition-picker-search'
    search.placeholder = 'Найти продукт или блюдо в моей базе'
    search.setAttribute('aria-label', 'Поиск по моей базе')

    const list = document.createElement('div')
    list.className = 'nutrition-picker-list'
    const renderItems = () => {
      list.innerHTML = ''
      const query = search.value.trim().toLocaleLowerCase('ru')
      const matches = foods.filter((food) => food.name.toLocaleLowerCase('ru').includes(query))
      if (!matches.length) {
        const empty = document.createElement('p')
        empty.className = 'nutrition-empty'
        empty.textContent = foods.length ? 'По этому запросу ничего не найдено.' : 'Моя база пока пуста. Сначала создай продукт или блюдо ниже в разделе «Моя база».'
        list.append(empty)
        return
      }
      for (const food of matches) {
        const row = document.createElement('div')
        row.className = 'nutrition-picker-item'
        const info = document.createElement('div')
        info.className = 'nutrition-picker-info'
        const name = document.createElement('strong')
        name.textContent = food.name
        const meta = document.createElement('small')
        meta.textContent = fmt(food.kcal) + ' ккал · Б ' + fmt(food.protein) + ' · Ж ' + fmt(food.fat) + ' · У ' + fmt(food.carbs) + ' на 100 г'
        info.append(name, meta)
        const controls = document.createElement('div')
        controls.className = 'nutrition-picker-controls'
        const grams = document.createElement('input')
        grams.type = 'number'
        grams.min = '1'
        grams.max = '5000'
        grams.step = '1'
        grams.value = '100'
        grams.setAttribute('aria-label', 'Вес ' + food.name + ' в граммах')
        const unit = document.createElement('span')
        unit.textContent = 'г'
        const add = document.createElement('button')
        add.type = 'button'
        add.className = 'primary-action'
        add.textContent = 'Добавить'
        add.addEventListener('click', () => {
          const weight = Number(grams.value)
          if (!Number.isFinite(weight) || weight <= 0 || weight > 5000) {
            grams.focus()
            grams.setCustomValidity('Укажи вес от 1 до 5000 г')
            grams.reportValidity()
            return
          }
          grams.setCustomValidity('')
          addEntry(food, weight, mealId)
          picker.remove()
        })
        controls.append(grams, unit, add)
        row.append(info, controls)
        list.append(row)
      }
    }
    search.addEventListener('input', renderItems)
    picker.append(heading, search, list)
    renderItems()
    search.focus()
  }

  const renderLibrary = () => {
    const library = $('#nutrition-library')
    library.innerHTML = ''
    if (!foods.length) {
      const empty = document.createElement('p')
      empty.className = 'nutrition-empty'
      empty.textContent = 'Сохраняй продукты и свои рецепты — они появятся здесь.'
      library.append(empty)
    }
    for (const food of foods) {
      const row = document.createElement('div')
      row.className = 'nutrition-library-item'
      const info = document.createElement('div')
      info.className = 'nutrition-library-info'
      const name = document.createElement('strong')
      name.textContent = food.name
      const meta = document.createElement('small')
      meta.textContent = (food.isRecipe ? 'Блюдо · ' : 'Продукт · ') + fmt(food.kcal) + ' ккал · Б ' + fmt(food.protein) + ' · Ж ' + fmt(food.fat) + ' · У ' + fmt(food.carbs) + ' на 100 г'
      info.append(name, meta)

      const actions = document.createElement('div')
      actions.className = 'nutrition-library-actions'
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'nutrition-library-delete'
      remove.textContent = 'Удалить'
      remove.setAttribute('aria-label', 'Удалить из моей базы: ' + food.name)
      remove.addEventListener('click', () => {
        const dependentRecipes = foods.filter((item) => item.isRecipe && Array.isArray(item.ingredients) && item.ingredients.some((ingredient) => ingredient.foodId === food.id))
        const warning = dependentRecipes.length
          ? 'Продукт «' + food.name + '» используется в блюдах: ' + dependentRecipes.map((item) => item.name).join(', ') + '.\\n\\nУдалить продукт и эти блюда из моей базы? Записи в дневнике останутся без изменений.'
          : 'Удалить «' + food.name + '» из моей базы? Уже добавленные записи в дневнике останутся без изменений.'
        if (!window.confirm(warning)) return
        const idsToRemove = new Set([food.id, ...dependentRecipes.map((item) => item.id)])
        for (let index = foods.length - 1; index >= 0; index--) {
          if (idsToRemove.has(foods[index].id)) foods.splice(index, 1)
        }
        recipeIngredients = recipeIngredients.filter((item) => !idsToRemove.has(item.foodId))
        renderLibrary()
        renderRecipeIngredients()
        save()
      })
      actions.append(remove)
      row.append(info, actions)
      library.append(row)
    }
    renderRecipeFoodOptions()
  }

  const renderRecipeFoodOptions = () => {
    const select = $('#nutrition-recipe-food')
    select.innerHTML = ''
    for (const food of foods) {
      const option = document.createElement('option')
      option.value = food.id
      option.textContent = food.name
      select.append(option)
    }
    $('#nutrition-recipe-add').disabled = foods.length === 0
  }

  const addEntry = (food, grams, meal) => {
    currentDay().entries.push({
      id: 'entry-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      name: food.name, kcal: Number(food.kcal), protein: Number(food.protein),
      fat: Number(food.fat), carbs: Number(food.carbs), grams: Number(grams), meal,
    })
    save()
    renderDay()
  }


  window.addEventListener('mytasks:profile-updated', (event) => {
    const data = event.detail || {}
    profile.sex = data.sex || ''
    if (data.birthDate) {
      const birth = new Date(data.birthDate + 'T12:00:00')
      if (!Number.isNaN(birth.getTime())) profile.age = Math.max(1, Math.floor((Date.now() - birth.getTime()) / 31557600000))
    }
    if (data.height) profile.height = Number(data.height)
    if (data.weight) profile.weight = Number(data.weight)
    save()
    renderTargets()
    renderDay()
  })

  profileForm.addEventListener('submit', (event) => {
    event.preventDefault()
    for (const [key, selector] of Object.entries(profileFields)) profile[key] = $(selector).value
    profile.age = Number(profile.age)
    profile.height = Number(profile.height)
    profile.weight = Number(profile.weight)
    profile.activity = Number(profile.activity)
    $('#nutrition-profile-feedback').textContent = 'Норма рассчитана и сохранена.'
    save(); renderTargets(); renderDay()
  })

  $('#nutrition-prev-day').addEventListener('click', () => { selectedDate.setDate(selectedDate.getDate() - 1); renderDay() })
  $('#nutrition-next-day').addEventListener('click', () => { selectedDate.setDate(selectedDate.getDate() + 1); renderDay() })
  dateInput.addEventListener('change', () => {
    if (!dateInput.value) return
    selectedDate = new Date(dateInput.value + 'T12:00:00')
    renderDay()
  })
  document.querySelectorAll('[data-add-meal]').forEach((button) => {
    button.addEventListener('click', () => {
      const mealCard = button.closest('.nutrition-meal')
      const existing = mealCard.querySelector('.nutrition-meal-picker')
      document.querySelectorAll('.nutrition-meal-picker').forEach((picker) => picker.remove())
      if (existing) return
      const picker = document.createElement('div')
      const mealItems = mealCard.querySelector('.nutrition-meal-items')
      mealItems.insertAdjacentElement('afterend', picker)
      renderMealPicker(button.dataset.addMeal, picker)
    })
  })

  foodForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const food = {
      id: 'food-' + Date.now(),
      name: $('#nutrition-food-name').value.trim(),
      kcal: numberValue('#nutrition-food-kcal'),
      protein: numberValue('#nutrition-food-protein'),
      fat: numberValue('#nutrition-food-fat'),
      carbs: numberValue('#nutrition-food-carbs'),
    }
    if (!food.name) return
    const existing = foods.find((item) => item.name.toLocaleLowerCase('ru') === food.name.toLocaleLowerCase('ru'))
    if (existing) Object.assign(existing, food, { id: existing.id })
    else foods.unshift(food)
    save()
    renderLibrary()
    foodForm.reset()
    $('#nutrition-food-feedback').textContent = 'Продукт сохранён в моей базе. Теперь его можно добавить в нужный приём пищи.'
  })

  $('#nutrition-search-button').addEventListener('click', async () => {
    const query = $('#nutrition-search-query').value.trim()
    const results = $('#nutrition-search-results')
    if (query.length < 2) { results.textContent = 'Введи название продукта (минимум 2 символа).'; return }
    results.textContent = 'Ищем в Open Food Facts…'
    const button = $('#nutrition-search-button')
    button.disabled = true
    try {
      const url = new URL('https://world.openfoodfacts.org/cgi/search.pl')
      url.search = new URLSearchParams({
        search_terms: query,
        search_simple: '1',
        action: 'process',
        json: '1',
        page_size: '8',
        fields: 'product_name,brands,nutriments,code',
      }).toString()

      let response
      try {
        response = await fetch(url.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        })
      } catch {
        throw new Error('Не удалось связаться с Open Food Facts. Проверь подключение к интернету или попробуй позже. Данные можно заполнить вручную.')
      }

      if (response.status === 429 || response.status === 503) {
        throw new Error('Open Food Facts временно ограничил поиск или перегружен (HTTP ' + response.status + '). Подожди немного и попробуй снова. Данные КБЖУ можно ввести вручную.')
      }
      if (!response.ok) {
        throw new Error('Open Food Facts вернул ошибку HTTP ' + response.status + '. Попробуй позже или введи КБЖУ вручную.')
      }

      const contentType = response.headers.get('content-type') || ''
      if (!contentType.includes('json')) {
        throw new Error('База продуктов вернула не JSON-ответ. Вероятно, сервис временно недоступен. Попробуй позже или введи данные вручную.')
      }

      const data = await response.json()
      const products = (data.products || []).filter((p) => p.product_name && p.nutriments)
      results.innerHTML = ''
      if (!products.length) {
        results.textContent = 'Ничего не найдено. Попробуй другое название или введи данные вручную.'
        return
      }

      for (const product of products) {
        const n = product.nutriments
        const kcal = Number(n['energy-kcal_100g'] ?? n['energy-kcal_value'] ?? (Number(n['energy-kj_100g']) / 4.184))
        const macros = {
          kcal, protein: Number(n.proteins_100g) || 0,
          fat: Number(n.fat_100g) || 0, carbs: Number(n.carbohydrates_100g) || 0,
        }
        if (!Number.isFinite(kcal) || kcal <= 0) continue
        const name = [product.product_name, product.brands].filter(Boolean).join(' — ')
        const item = document.createElement('button')
        item.type = 'button'
        item.className = 'nutrition-search-result'
        const title = document.createElement('strong')
        title.textContent = name
        const detail = document.createElement('small')
        detail.textContent = fmt(kcal) + ' ккал · Б ' + fmt(macros.protein) + ' · Ж ' + fmt(macros.fat) + ' · У ' + fmt(macros.carbs) + ' на 100 г'
        item.append(title, detail)
        item.addEventListener('click', () => {
          $('#nutrition-food-name').value = name
          $('#nutrition-food-kcal').value = round(macros.kcal)
          $('#nutrition-food-protein').value = round(macros.protein)
          $('#nutrition-food-fat').value = round(macros.fat)
          $('#nutrition-food-carbs').value = round(macros.carbs)
                    $('#nutrition-food-name').focus()
        })
        results.append(item)
      }
      if (!results.children.length) results.textContent = 'У найденных продуктов нет корректных данных КБЖУ. Можно ввести значения вручную.'
    } catch (error) {
      results.textContent = error.message || 'Не удалось выполнить поиск. Введи значения вручную.'
    } finally {
      button.disabled = false
    }
  })

  $('#nutrition-open-recipe').addEventListener('click', () => {
    recipeBuilder.hidden = !recipeBuilder.hidden
    renderRecipeFoodOptions()
  })
  $('#nutrition-recipe-add').addEventListener('click', () => {
    const food = foods.find((item) => item.id === $('#nutrition-recipe-food').value)
    const grams = numberValue('#nutrition-recipe-grams')
    if (!food || grams <= 0) return
    recipeIngredients.push({ foodId: food.id, name: food.name, grams })
    renderRecipeIngredients()
  })
  const renderRecipeIngredients = () => {
    const list = $('#nutrition-recipe-ingredients')
    list.innerHTML = ''
    let weight = 0
    const totals = { kcal: 0, protein: 0, fat: 0, carbs: 0 }
    for (const ingredient of recipeIngredients) {
      const food = foods.find((item) => item.id === ingredient.foodId)
      if (!food) continue
      weight += ingredient.grams
      const part = scaledMacros(food, ingredient.grams)
      for (const key of Object.keys(totals)) totals[key] += part[key]
      const line = document.createElement('div')
      line.className = 'nutrition-recipe-line'
      const label = document.createElement('span')
      label.textContent = ingredient.name + ' · ' + fmt(ingredient.grams) + ' г'
      const remove = document.createElement('button')
      remove.type = 'button'; remove.textContent = 'Убрать'
      remove.addEventListener('click', () => { recipeIngredients = recipeIngredients.filter((item) => item !== ingredient); renderRecipeIngredients() })
      line.append(label, remove); list.append(line)
    }
    $('#nutrition-recipe-total').textContent = weight
      ? 'Общий вес ингредиентов: ' + fmt(weight) + ' г. На 100 г: ' + fmt(totals.kcal / weight * 100) + ' ккал · Б ' + fmt(totals.protein / weight * 100) + ' · Ж ' + fmt(totals.fat / weight * 100) + ' · У ' + fmt(totals.carbs / weight * 100)
      : 'Добавь ингредиенты.'
  }
  $('#nutrition-recipe-save').addEventListener('click', () => {
    const name = $('#nutrition-recipe-name').value.trim()
    if (!name || !recipeIngredients.length) {
      $('#nutrition-recipe-total').textContent = 'Укажи название и добавь хотя бы один ингредиент.'
      return
    }
    let weight = 0
    const totals = { kcal: 0, protein: 0, fat: 0, carbs: 0 }
    for (const ingredient of recipeIngredients) {
      const food = foods.find((item) => item.id === ingredient.foodId)
      if (!food) continue
      weight += ingredient.grams
      const part = scaledMacros(food, ingredient.grams)
      for (const key of Object.keys(totals)) totals[key] += part[key]
    }
    if (!weight) return
    foods.unshift({
      id: 'recipe-' + Date.now(), name, isRecipe: true,
      kcal: round(totals.kcal / weight * 100),
      protein: round(totals.protein / weight * 100),
      fat: round(totals.fat / weight * 100),
      carbs: round(totals.carbs / weight * 100),
      ingredients: recipeIngredients.map((item) => ({ ...item })),
    })
    recipeIngredients = []
    $('#nutrition-recipe-name').value = ''
    renderRecipeIngredients(); renderLibrary(); save()
    $('#nutrition-recipe-total').textContent = 'Блюдо сохранено в твоей базе. Значения рассчитаны по весу каждого ингредиента.'
  })

  renderTargets()
  renderDay()
  renderLibrary()
  save()
}
