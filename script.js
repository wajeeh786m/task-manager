/* ==========================================================================
   FLOW — Premium Task Manager
   Vanilla JS (ES6). No frameworks. No dependencies.
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------
     Constants & storage keys
     ------------------------------------------------------------------ */
  const STORAGE_KEY = 'flow.tasks.v1';
  const CATEGORY_KEY = 'flow.categories.v1';
  const PREFS_KEY = 'flow.prefs.v1';

  const DEFAULT_CATEGORIES = [
    { id: 'personal', name: 'Personal', color: '#7C6FF0', builtIn: true },
    { id: 'work',     name: 'Work',     color: '#5B8DEF', builtIn: true },
    { id: 'study',    name: 'Study',    color: '#4ADE80', builtIn: true },
    { id: 'health',   name: 'Health',   color: '#FB7185', builtIn: true },
    { id: 'finance',  name: 'Finance',  color: '#FBBF24', builtIn: true },
  ];

  const SWATCH_COLORS = ['#5B8DEF', '#7C6FF0', '#4ADE80', '#FBBF24', '#FB7185', '#F43F5E', '#38BDF8', '#A78BFA', '#FB923C', '#34D399'];

  const PRIORITY_ORDER = { urgent: 0, high: 1, medium: 2, low: 3 };
  const PRIORITY_COLOR = { low: '#4ADE80', medium: '#FBBF24', high: '#FB7185', urgent: '#F43F5E' };

  /* ------------------------------------------------------------------
     State
     ------------------------------------------------------------------ */
  let tasks = [];
  let categories = [];
  let currentView = 'all';
  let currentCategoryFilter = null;
  let searchQuery = '';
  let sortMode = 'recent';
  let selectedColor = SWATCH_COLORS[0];
  let pendingDeleteId = null;
  let lastCompletedSnapshot = null; // for undo
  let draggedTaskId = null;

  /* ------------------------------------------------------------------
     DOM refs
     ------------------------------------------------------------------ */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const appEl = $('#app');
  const taskListEl = $('#taskList');
  const emptyStateEl = $('#emptyState');
  const viewTitleEl = $('#viewTitle');
  const viewSubtitleEl = $('#viewSubtitle');
  const searchInput = $('#searchInput');
  const sortSelect = $('#sortSelect');
  const categoryListEl = $('#categoryList');
  const toastContainer = $('#toastContainer');

  /* ------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------ */
  const uid = () => `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  function loadFromStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      console.error('Failed to parse storage for', key, e);
      return fallback;
    }
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch (e) {
      showToast('Could not save — storage may be full.', 'error');
    }
  }

  function saveCategories() {
    try {
      localStorage.setItem(CATEGORY_KEY, JSON.stringify(categories));
    } catch (e) { /* non-fatal */ }
  }

  function savePrefs(prefs) {
    try {
      const current = loadFromStorage(PREFS_KEY, {});
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...current, ...prefs }));
    } catch (e) { /* non-fatal */ }
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function highlightMatch(text, query) {
    if (!query) return escapeHtml(text);
    const escaped = escapeHtml(text);
    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${escapedQuery})`, 'ig');
    return escaped.replace(re, '<mark>$1</mark>');
  }

  function formatDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function startOfDay(d) {
    const nd = new Date(d);
    nd.setHours(0, 0, 0, 0);
    return nd;
  }

  function isToday(dateStr) {
    if (!dateStr) return false;
    const d = startOfDay(new Date(dateStr + 'T00:00:00'));
    return d.getTime() === startOfDay(new Date()).getTime();
  }

  function isThisWeek(dateStr) {
    if (!dateStr) return false;
    const d = startOfDay(new Date(dateStr + 'T00:00:00'));
    const today = startOfDay(new Date());
    const weekFromNow = new Date(today);
    weekFromNow.setDate(weekFromNow.getDate() + 7);
    return d.getTime() >= today.getTime() && d.getTime() <= weekFromNow.getTime();
  }

  function isOverdue(task) {
    if (!task.dueDate || task.completed) return false;
    const d = startOfDay(new Date(task.dueDate + 'T00:00:00'));
    return d.getTime() < startOfDay(new Date()).getTime();
  }

  function getCategory(id) {
    return categories.find((c) => c.id === id) || categories[0];
  }

  /* ------------------------------------------------------------------
     Toasts
     ------------------------------------------------------------------ */
  function showToast(message, type = 'info', opts = {}) {
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    const icons = {
      success: '<svg class="toast__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12l5 5L20 6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      error: '<svg class="toast__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01" stroke-linecap="round"/></svg>',
      info: '<svg class="toast__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5M12 8h.01" stroke-linecap="round"/></svg>',
    };
    toast.innerHTML = `${icons[type] || icons.info}<span>${escapeHtml(message)}</span>`;

    if (opts.undo) {
      const undoBtn = document.createElement('button');
      undoBtn.className = 'toast__undo';
      undoBtn.textContent = 'Undo';
      undoBtn.addEventListener('click', () => {
        opts.undo();
        dismissToast(toast);
      });
      toast.appendChild(undoBtn);
    }

    toastContainer.appendChild(toast);
    const timeout = setTimeout(() => dismissToast(toast), opts.duration || 3600);
    toast._timeout = timeout;
  }

  function dismissToast(toast) {
    if (!toast.isConnected) return;
    clearTimeout(toast._timeout);
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 300);
  }

  /* ------------------------------------------------------------------
     Ripple effect for buttons
     ------------------------------------------------------------------ */
  function attachRipple(el) {
    el.addEventListener('click', (e) => {
      const rect = el.getBoundingClientRect();
      const ripple = document.createElement('span');
      const size = Math.max(rect.width, rect.height);
      ripple.className = 'ripple';
      ripple.style.width = ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
      el.appendChild(ripple);
      setTimeout(() => ripple.remove(), 650);
    });
  }

  /* ------------------------------------------------------------------
     Seed data (first run only)
     ------------------------------------------------------------------ */
  function seedTasks() {
    const today = new Date();
    const iso = (offsetDays) => {
      const d = new Date(today);
      d.setDate(d.getDate() + offsetDays);
      return d.toISOString().slice(0, 10);
    };
    return [
      {
        id: uid(), title: 'Welcome to Flow', description: 'This is a sample task. Try checking it off, editing it, or dragging it to reorder.',
        category: 'personal', priority: 'medium', dueDate: iso(0), createdAt: Date.now() - 50000, completed: false, order: 0,
      },
      {
        id: uid(), title: 'Review quarterly roadmap', description: 'Align priorities with the design and engineering leads before Friday.',
        category: 'work', priority: 'high', dueDate: iso(2), createdAt: Date.now() - 40000, completed: false, order: 1,
      },
      {
        id: uid(), title: 'Renew passport', description: '', category: 'personal', priority: 'urgent', dueDate: iso(-1), createdAt: Date.now() - 30000, completed: false, order: 2,
      },
      {
        id: uid(), title: 'Finish reading chapter 4', description: 'Statistics course — probability distributions.',
        category: 'study', priority: 'low', dueDate: iso(5), createdAt: Date.now() - 20000, completed: false, order: 3,
      },
      {
        id: uid(), title: 'Morning run', description: '5k around the park.', category: 'health', priority: 'medium', dueDate: iso(0), createdAt: Date.now() - 10000, completed: true, order: 4,
      },
    ];
  }

  /* ------------------------------------------------------------------
     Init
     ------------------------------------------------------------------ */
  function init() {
    categories = loadFromStorage(CATEGORY_KEY, null) || DEFAULT_CATEGORIES;
    const storedTasks = loadFromStorage(STORAGE_KEY, null);
    tasks = storedTasks !== null ? storedTasks : seedTasks();
    if (storedTasks === null) saveTasks();
    saveCategories();

    renderCategoryOptions();
    renderCategoryNav();
    renderColorSwatches();
    bindEvents();
    generateParticles();
    render();

    // Reveal app after welcome screen
    setTimeout(() => {
      appEl.setAttribute('aria-hidden', 'false');
    }, 400);
    setTimeout(() => {
      const ws = $('#welcomeScreen');
      if (ws) ws.style.display = 'none';
    }, 2400);
  }

  function generateParticles() {
    const container = $('#particles');
    const count = window.innerWidth < 700 ? 10 : 22;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'particle';
      p.style.left = `${Math.random() * 100}%`;
      p.style.bottom = `${-10 - Math.random() * 20}px`;
      p.style.animationDuration = `${14 + Math.random() * 16}s`;
      p.style.animationDelay = `${Math.random() * 14}s`;
      container.appendChild(p);
    }
  }

  /* ------------------------------------------------------------------
     Rendering: category nav & selects & swatches
     ------------------------------------------------------------------ */
  function renderCategoryNav() {
    categoryListEl.innerHTML = categories.map((c) => {
      const count = tasks.filter((t) => t.category === c.id && !t.completed).length;
      const active = currentView === 'category' && currentCategoryFilter === c.id;
      return `
        <li>
          <button class="nav__item ${active ? 'is-active' : ''}" data-category="${c.id}">
            <span class="category-dot" style="background:${c.color};color:${c.color}"></span>
            <span>${escapeHtml(c.name)}</span>
            <span class="nav__count">${count}</span>
          </button>
        </li>`;
    }).join('');

    categoryListEl.querySelectorAll('[data-category]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentView = 'category';
        currentCategoryFilter = btn.dataset.category;
        setActiveNav();
        render();
      });
    });
  }

  function renderCategoryOptions() {
    const select = $('#taskCategory');
    select.innerHTML = categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  }

  function renderColorSwatches() {
    const container = $('#colorSwatches');
    container.innerHTML = SWATCH_COLORS.map((color) => `
      <button type="button" class="color-swatch ${color === selectedColor ? 'is-selected' : ''}"
        style="background:${color}" data-color="${color}" role="radio"
        aria-checked="${color === selectedColor}" aria-label="Color ${color}"></button>
    `).join('');
    container.querySelectorAll('.color-swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        selectedColor = sw.dataset.color;
        renderColorSwatches();
      });
    });
  }

  function setActiveNav() {
    $$('.nav__item[data-view]').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.view === currentView);
    });
    $$('.nav__item[data-category]').forEach((el) => {
      el.classList.toggle('is-active', currentView === 'category' && el.dataset.category === currentCategoryFilter);
    });
  }

  /* ------------------------------------------------------------------
     Filtering / sorting / searching
     ------------------------------------------------------------------ */
  function getFilteredTasks() {
    let list = [...tasks];

    switch (currentView) {
      case 'today':
        list = list.filter((t) => isToday(t.dueDate) && !t.completed);
        break;
      case 'week':
        list = list.filter((t) => isThisWeek(t.dueDate) && !t.completed);
        break;
      case 'active':
        list = list.filter((t) => !t.completed);
        break;
      case 'completed':
        list = list.filter((t) => t.completed);
        break;
      case 'overdue':
        list = list.filter((t) => isOverdue(t));
        break;
      case 'category':
        list = list.filter((t) => t.category === currentCategoryFilter);
        break;
      default:
        break;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((t) =>
        t.title.toLowerCase().includes(q) ||
        (t.description && t.description.toLowerCase().includes(q))
      );
    }

    list.sort((a, b) => {
      switch (sortMode) {
        case 'oldest': return a.createdAt - b.createdAt;
        case 'priority': return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
        case 'due': {
          if (!a.dueDate && !b.dueDate) return 0;
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;
          return a.dueDate.localeCompare(b.dueDate);
        }
        case 'alpha': return a.title.localeCompare(b.title);
        case 'recent':
        default: return (b.order ?? b.createdAt) - (a.order ?? a.createdAt);
      }
    });

    return list;
  }

  const VIEW_META = {
    all: ['All Tasks', 'Everything on your plate, in one place.'],
    today: ['Today', "What needs your attention before the day ends."],
    week: ['This Week', 'A short-range look at what\u2019s coming up.'],
    active: ['Active', 'Tasks still in motion.'],
    completed: ['Completed', 'Look at everything you\u2019ve gotten done.'],
    overdue: ['Overdue', 'Past due — worth a second look.'],
    category: ['', ''],
  };

  function updateViewHeading() {
    if (currentView === 'category') {
      const cat = getCategory(currentCategoryFilter);
      viewTitleEl.textContent = cat ? cat.name : 'Category';
      viewSubtitleEl.textContent = `Tasks filed under ${cat ? cat.name : 'this category'}.`;
    } else {
      const [title, sub] = VIEW_META[currentView] || VIEW_META.all;
      viewTitleEl.textContent = title;
      viewSubtitleEl.textContent = sub;
    }
  }

  /* ------------------------------------------------------------------
     Task card markup
     ------------------------------------------------------------------ */
  function taskCardHTML(task) {
    const cat = getCategory(task.category);
    const overdue = isOverdue(task);
    const dueLabel = task.dueDate ? formatDate(task.dueDate) : null;

    return `
      <article class="task-card ${task.completed ? 'is-completed' : ''}" data-id="${task.id}" draggable="true" tabindex="0">
        <span class="task-card__drag" aria-hidden="true">
          <svg class="icon" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg>
        </span>
        <button class="task-card__check ${task.completed ? 'is-checked' : ''}" data-action="toggle" aria-label="${task.completed ? 'Mark as not completed' : 'Mark as completed'}">
          <svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <div class="task-card__body">
          <h3 class="task-card__title">${highlightMatch(task.title, searchQuery)}</h3>
          ${task.description ? `<p class="task-card__desc">${highlightMatch(task.description, searchQuery)}</p>` : ''}
          <div class="task-card__meta">
            <span class="badge badge--priority-${task.priority}"><span class="badge__dot" style="background:${PRIORITY_COLOR[task.priority]}"></span>${task.priority}</span>
            <span class="badge badge--category"><span class="category-dot" style="background:${cat.color};color:${cat.color};width:7px;height:7px;"></span>${escapeHtml(cat.name)}</span>
            ${dueLabel ? `<span class="badge ${overdue ? 'badge--overdue' : 'badge--due'}">${overdue ? 'Overdue · ' : ''}${dueLabel}</span>` : ''}
          </div>
        </div>
        <div class="task-card__actions">
          <button class="task-card__action-btn" data-action="edit" aria-label="Edit task">
            <svg class="icon" viewBox="0 0 24 24"><path d="M12 20h9" stroke-linecap="round"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" stroke-linejoin="round"/></svg>
          </button>
          <button class="task-card__action-btn" data-action="duplicate" aria-label="Duplicate task">
            <svg class="icon" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/></svg>
          </button>
          <button class="task-card__action-btn danger" data-action="delete" aria-label="Delete task">
            <svg class="icon" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13a2 2 0 002 2h6a2 2 0 002-2l1-13" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </article>`;
  }

  /* ------------------------------------------------------------------
     Main render
     ------------------------------------------------------------------ */
  function render() {
    updateViewHeading();
    renderCategoryNav();

    const filtered = getFilteredTasks();

    if (filtered.length === 0) {
      taskListEl.innerHTML = '';
      emptyStateEl.hidden = false;
      const emptyTitle = $('#emptyTitle');
      const emptySubtitle = $('#emptySubtitle');
      if (searchQuery.trim()) {
        emptyTitle.textContent = 'No matches found';
        emptySubtitle.textContent = `Nothing matches "${searchQuery.trim()}". Try a different search.`;
      } else if (currentView === 'completed') {
        emptyTitle.textContent = 'Nothing completed yet';
        emptySubtitle.textContent = 'Finished tasks will show up here.';
      } else if (currentView === 'overdue') {
        emptyTitle.textContent = "You're all caught up";
        emptySubtitle.textContent = 'No overdue tasks. Nice work.';
      } else {
        emptyTitle.textContent = 'Nothing here yet';
        emptySubtitle.textContent = 'Add your first task and watch this space come to life.';
      }
    } else {
      emptyStateEl.hidden = true;
      taskListEl.innerHTML = filtered.map(taskCardHTML).join('');
      bindTaskCardEvents();
    }

    renderCounts();
    renderDashboard();
  }

  function renderCounts() {
    $('#count-all').textContent = tasks.length;
    $('#count-today').textContent = tasks.filter((t) => isToday(t.dueDate) && !t.completed).length;
    $('#count-week').textContent = tasks.filter((t) => isThisWeek(t.dueDate) && !t.completed).length;
    $('#count-active').textContent = tasks.filter((t) => !t.completed).length;
    $('#count-completed').textContent = tasks.filter((t) => t.completed).length;
    $('#count-overdue').textContent = tasks.filter((t) => isOverdue(t)).length;
  }

  /* ------------------------------------------------------------------
     Animated counters
     ------------------------------------------------------------------ */
  function animateCounter(el, target) {
    const start = parseInt(el.dataset.count || '0', 10);
    if (start === target) { el.textContent = target; return; }
    const duration = 500;
    const startTime = performance.now();
    function step(now) {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(start + (target - start) * eased);
      el.textContent = value;
      if (progress < 1) requestAnimationFrame(step);
      else el.dataset.count = target;
    }
    requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------------
     Dashboard
     ------------------------------------------------------------------ */
  function renderDashboard() {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const pending = total - completed;
    const overdue = tasks.filter((t) => isOverdue(t)).length;
    const dueToday = tasks.filter((t) => isToday(t.dueDate));
    const dueTodayCompleted = dueToday.filter((t) => t.completed).length;
    const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

    animateCounter($('#stat-total'), total);
    animateCounter($('#stat-completed'), completed);
    animateCounter($('#stat-pending'), pending);
    animateCounter($('#stat-overdue'), overdue);
    $('#stat-today').textContent = dueToday.length;

    // Focus ring
    const circumference = 427.2;
    const offset = circumference - (pct / 100) * circumference;
    const ring = $('#focusRingFill');
    const wasComplete = ring.classList.contains('is-complete');
    ring.style.strokeDashoffset = offset;
    $('#completionPercent').textContent = pct;

    if (pct === 100 && total > 0) {
      ring.classList.add('is-complete');
      if (!wasComplete) triggerCelebration();
    } else {
      ring.classList.remove('is-complete');
    }

    // Today progress bar
    const todayPct = dueToday.length === 0 ? 0 : Math.round((dueTodayCompleted / dueToday.length) * 100);
    $('#todayProgressFill').style.width = `${todayPct}%`;

    // Priority breakdown
    const priorities = ['urgent', 'high', 'medium', 'low'];
    const activeTasks = tasks.filter((t) => !t.completed);
    const maxCount = Math.max(1, ...priorities.map((p) => activeTasks.filter((t) => t.priority === p).length));
    $('#priorityBreakdown').innerHTML = priorities.map((p) => {
      const count = activeTasks.filter((t) => t.priority === p).length;
      const width = Math.round((count / maxCount) * 100);
      return `
        <div class="priority-row">
          <span class="priority-row__label"><span class="priority-row__dot" style="background:${PRIORITY_COLOR[p]};color:${PRIORITY_COLOR[p]}"></span>${p}</span>
          <span class="priority-row__bar"><span class="priority-row__bar-fill" style="width:${width}%;background:${PRIORITY_COLOR[p]}"></span></span>
          <span class="priority-row__count">${count}</span>
        </div>`;
    }).join('');
  }

  function triggerCelebration() {
    const burst = $('#focusBurst');
    burst.innerHTML = Array.from({ length: 16 }, (_, i) => {
      const angle = (360 / 16) * i;
      return `<span style="--angle:${angle}deg"></span>`;
    }).join('');
    burst.classList.add('is-active');
    setTimeout(() => burst.classList.remove('is-active'), 950);
    showToast('All tasks complete. Well done!', 'success');
  }

  /* ------------------------------------------------------------------
     Task CRUD
     ------------------------------------------------------------------ */
  function addTask(data) {
    const maxOrder = tasks.reduce((m, t) => Math.max(m, t.order ?? 0), 0);
    const newTask = {
      id: uid(),
      title: data.title.trim(),
      description: (data.description || '').trim(),
      category: data.category,
      priority: data.priority,
      dueDate: data.dueDate || null,
      createdAt: Date.now(),
      completed: false,
      order: maxOrder + 1,
    };
    tasks.push(newTask);
    saveTasks();
    render();
    showToast('Task added.', 'success');
  }

  function updateTask(id, data) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    Object.assign(task, {
      title: data.title.trim(),
      description: (data.description || '').trim(),
      category: data.category,
      priority: data.priority,
      dueDate: data.dueDate || null,
    });
    saveTasks();
    render();
    showToast('Task updated.', 'success');
  }

  function toggleComplete(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    saveTasks();
    render();
    if (task.completed) {
      showToast('Task completed.', 'success', {
        undo: () => { task.completed = false; saveTasks(); render(); },
      });
    }
  }

  function duplicateTask(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    const maxOrder = tasks.reduce((m, t) => Math.max(m, t.order ?? 0), 0);
    const copy = { ...task, id: uid(), title: `${task.title} (copy)`, createdAt: Date.now(), completed: false, order: maxOrder + 1 };
    tasks.push(copy);
    saveTasks();
    render();
    showToast('Task duplicated.', 'info');
  }

  function deleteTask(id) {
    const cardEl = taskListEl.querySelector(`[data-id="${id}"]`);
    const taskIndex = tasks.findIndex((t) => t.id === id);
    if (taskIndex === -1) return;
    const removedTask = tasks[taskIndex];

    const finish = () => {
      tasks = tasks.filter((t) => t.id !== id);
      saveTasks();
      render();
    };

    if (cardEl) {
      cardEl.classList.add('is-removing');
      setTimeout(finish, 280);
    } else {
      finish();
    }

    showToast('Task deleted.', 'info', {
      undo: () => {
        tasks.splice(taskIndex, 0, removedTask);
        saveTasks();
        render();
      },
    });
  }

  /* ------------------------------------------------------------------
     Task card event binding (delegated per render)
     ------------------------------------------------------------------ */
  function bindTaskCardEvents() {
    taskListEl.querySelectorAll('.task-card').forEach((card) => {
      const id = card.dataset.id;

      card.querySelector('[data-action="toggle"]').addEventListener('click', () => toggleComplete(id));
      card.querySelector('[data-action="edit"]').addEventListener('click', () => openTaskModal(id));
      card.querySelector('[data-action="duplicate"]').addEventListener('click', () => duplicateTask(id));
      card.querySelector('[data-action="delete"]').addEventListener('click', () => openConfirmDialog(id));

      // Drag and drop
      card.addEventListener('dragstart', (e) => {
        draggedTaskId = id;
        card.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('is-dragging');
        taskListEl.querySelectorAll('.task-card').forEach((c) => c.classList.remove('drag-over'));
      });
      card.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (draggedTaskId && draggedTaskId !== id) card.classList.add('drag-over');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        card.classList.remove('drag-over');
        if (!draggedTaskId || draggedTaskId === id) return;
        reorderTasks(draggedTaskId, id);
      });
    });
  }

  function reorderTasks(draggedId, targetId) {
    const filtered = getFilteredTasks();
    const draggedIndex = filtered.findIndex((t) => t.id === draggedId);
    const targetIndex = filtered.findIndex((t) => t.id === targetId);
    if (draggedIndex === -1 || targetIndex === -1) return;

    const [moved] = filtered.splice(draggedIndex, 1);
    filtered.splice(targetIndex, 0, moved);

    // Reassign order values (descending so first item has highest order, since 'recent' sort is descending)
    const n = filtered.length;
    filtered.forEach((t, i) => { t.order = n - i; });

    saveTasks();
    render();
  }

  /* ------------------------------------------------------------------
     Task Modal (add/edit)
     ------------------------------------------------------------------ */
  const taskModalOverlay = $('#taskModalOverlay');
  const taskForm = $('#taskForm');

  function openTaskModal(editId = null) {
    taskForm.reset();
    $('#taskId').value = editId || '';
    $('#modalTitle').textContent = editId ? 'Edit Task' : 'New Task';
    $('#submitTaskBtn span').textContent = editId ? 'Save Changes' : 'Add Task';

    if (editId) {
      const task = tasks.find((t) => t.id === editId);
      if (task) {
        $('#taskTitle').value = task.title;
        $('#taskDescription').value = task.description || '';
        $('#taskCategory').value = task.category;
        $('#taskPriority').value = task.priority;
        $('#taskDueDate').value = task.dueDate || '';
      }
    } else {
      $('#taskCategory').value = categories[0]?.id || '';
      $('#taskPriority').value = 'medium';
    }

    taskModalOverlay.hidden = false;
    setTimeout(() => $('#taskTitle').focus(), 50);
  }

  function closeTaskModal() {
    taskModalOverlay.hidden = true;
  }

  taskForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = $('#taskId').value;
    const data = {
      title: $('#taskTitle').value,
      description: $('#taskDescription').value,
      category: $('#taskCategory').value,
      priority: $('#taskPriority').value,
      dueDate: $('#taskDueDate').value,
    };
    if (!data.title.trim()) return;

    if (editId) updateTask(editId, data);
    else addTask(data);

    closeTaskModal();
  });

  /* ------------------------------------------------------------------
     Category Modal
     ------------------------------------------------------------------ */
  const categoryModalOverlay = $('#categoryModalOverlay');
  const categoryForm = $('#categoryForm');

  function openCategoryModal() {
    categoryForm.reset();
    selectedColor = SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)];
    renderColorSwatches();
    categoryModalOverlay.hidden = false;
    setTimeout(() => $('#categoryName').focus(), 50);
  }

  function closeCategoryModal() {
    categoryModalOverlay.hidden = true;
  }

  categoryForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#categoryName').value.trim();
    if (!name) return;
    const id = `custom_${uid()}`;
    categories.push({ id, name, color: selectedColor, builtIn: false });
    saveCategories();
    renderCategoryOptions();
    renderCategoryNav();
    closeCategoryModal();
    showToast(`Category "${name}" created.`, 'success');
  });

  /* ------------------------------------------------------------------
     Confirm Delete Dialog
     ------------------------------------------------------------------ */
  const confirmOverlay = $('#confirmOverlay');

  function openConfirmDialog(id) {
    pendingDeleteId = id;
    const task = tasks.find((t) => t.id === id);
    $('#confirmBody').textContent = task ? `"${task.title}" will be permanently removed.` : "This can't be undone.";
    confirmOverlay.hidden = false;
  }

  function closeConfirmDialog() {
    confirmOverlay.hidden = true;
    pendingDeleteId = null;
  }

  $('#confirmDeleteBtn').addEventListener('click', () => {
    if (pendingDeleteId) deleteTask(pendingDeleteId);
    closeConfirmDialog();
  });

  /* ------------------------------------------------------------------
     Shortcuts modal
     ------------------------------------------------------------------ */
  const shortcutsOverlay = $('#shortcutsOverlay');

  /* ------------------------------------------------------------------
     Global event binding
     ------------------------------------------------------------------ */
  function bindEvents() {
    // Nav view switching
    $$('.nav__item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentView = btn.dataset.view;
        currentCategoryFilter = null;
        setActiveNav();
        render();
      });
    });

    // Search
    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      render();
    });

    // Sort
    sortSelect.addEventListener('change', (e) => {
      sortMode = e.target.value;
      savePrefs({ sortMode });
      render();
    });

    // Add task buttons
    ['#openAddModal', '#emptyAddBtn', '#fabAdd'].forEach((sel) => {
      const btn = $(sel);
      btn.addEventListener('click', () => openTaskModal());
      attachRipple(btn);
    });

    $('#closeModalBtn').addEventListener('click', closeTaskModal);
    $('#cancelModalBtn').addEventListener('click', closeTaskModal);
    taskModalOverlay.addEventListener('click', (e) => { if (e.target === taskModalOverlay) closeTaskModal(); });

    // Category modal
    $('#addCategoryBtn').addEventListener('click', openCategoryModal);
    $('#closeCategoryModalBtn').addEventListener('click', closeCategoryModal);
    $('#cancelCategoryModalBtn').addEventListener('click', closeCategoryModal);
    categoryModalOverlay.addEventListener('click', (e) => { if (e.target === categoryModalOverlay) closeCategoryModal(); });

    // Confirm dialog
    $('#cancelConfirmBtn').addEventListener('click', closeConfirmDialog);
    confirmOverlay.addEventListener('click', (e) => { if (e.target === confirmOverlay) closeConfirmDialog(); });

    // Shortcuts modal
    $('#shortcutsBtn').addEventListener('click', () => { shortcutsOverlay.hidden = false; });
    $('#closeShortcutsBtn').addEventListener('click', () => { shortcutsOverlay.hidden = true; });
    shortcutsOverlay.addEventListener('click', (e) => { if (e.target === shortcutsOverlay) shortcutsOverlay.hidden = true; });

    // Sidebar / dashboard toggles
    $('#sidebarToggle').addEventListener('click', () => appEl.classList.toggle('sidebar-collapsed'));
    $('#dashboardToggle').addEventListener('click', () => appEl.classList.toggle('dashboard-collapsed'));

    // Primary buttons ripple
    $$('.btn').forEach(attachRipple);

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Escape') {
        if (!taskModalOverlay.hidden) closeTaskModal();
        else if (!categoryModalOverlay.hidden) closeCategoryModal();
        else if (!confirmOverlay.hidden) closeConfirmDialog();
        else if (!shortcutsOverlay.hidden) shortcutsOverlay.hidden = true;
        return;
      }

      if (isTyping) return;

      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openTaskModal(); }
      else if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
      else if (e.key === '[') { appEl.classList.toggle('sidebar-collapsed'); }
      else if (e.key === ']') { appEl.classList.toggle('dashboard-collapsed'); }
      else if (e.key === '?') { shortcutsOverlay.hidden = false; }
    });
  }

  /* ------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------ */
  document.addEventListener('DOMContentLoaded', init);
})();
