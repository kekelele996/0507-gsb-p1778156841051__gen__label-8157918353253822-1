import './style.css';
import { MENU_DB } from './data.js';
import { storage } from './storage.js';

const state = {
  mode: "meal",
  people: 2,
  appetite: "normal",
  avoidRepeatLevel: "day",
  mealType: "午餐",
  plan: null,
  currentSavedPlanId: null
};

const el = {
  modeSeg: document.getElementById("modeSeg"),
  people: document.getElementById("people"),
  appetite: document.getElementById("appetite"),
  avoidRepeatLevel: document.getElementById("avoidRepeatLevel"),
  mealSelect: document.getElementById("mealSelect"),
  generateBtn: document.getElementById("generateBtn"),
  selectAllBtn: document.getElementById("selectAllBtn"),
  clearSelectionBtn: document.getElementById("clearSelectionBtn"),
  cards: document.getElementById("cards"),
  exportBox: document.getElementById("exportBox"),
  copyBtn: document.getElementById("copyBtn"),
  warnBox: document.getElementById("warnBox"),
  regenerateUnselectedBtn: document.getElementById("regenerateUnselectedBtn"),
  savePlanBtn: document.getElementById("savePlanBtn"),
  openProfileBtn: document.getElementById("openProfileBtn"),
  profileModal: document.getElementById("profileModal"),
  closeProfileBtn: document.getElementById("closeProfileBtn"),
  planList: document.getElementById("planList"),
  exportAllBtn: document.getElementById("exportAllBtn"),
  importBtn: document.getElementById("importBtn"),
  importFile: document.getElementById("importFile"),
  saveModal: document.getElementById("saveModal"),
  closeSaveBtn: document.getElementById("closeSaveBtn"),
  planNameInput: document.getElementById("planNameInput"),
  planDescriptionInput: document.getElementById("planDescriptionInput"),
  cancelSaveBtn: document.getElementById("cancelSaveBtn"),
  confirmSaveBtn: document.getElementById("confirmSaveBtn")
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createRng() {
  const seed = (Date.now() ^ (performance.now() * 1000)) >>> 0;
  return mulberry32(seed);
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function mealDishCount(people, appetite) {
  const base = people;
  const delta = appetite === "small" ? -1 : appetite === "big" ? 1 : 0;
  return clamp(base + delta, 1, 6);
}

function pickUniqueFromPool(pool, count, used, rng, preferFn) {
  const candidates = pool.filter((x) => !used.has(x.name));
  const ordered = preferFn ? preferFn(candidates, rng) : shuffle(candidates, rng);
  const chosen = [];
  for (const item of ordered) {
    if (chosen.length >= count) break;
    if (used.has(item.name)) continue;
    chosen.push(item);
    used.add(item.name);
  }
  if (chosen.length < count) {
    const fallback = shuffle(pool, rng);
    for (const item of fallback) {
      if (chosen.length >= count) break;
      if (chosen.some((c) => c.name === item.name)) continue;
      chosen.push(item);
    }
  }
  return chosen;
}

function diversifyCuisinePrefer(candidates, rng) {
  const byCuisine = new Map();
  for (const d of candidates) {
    const arr = byCuisine.get(d.cuisine) ?? [];
    arr.push(d);
    byCuisine.set(d.cuisine, arr);
  }
  const cuisines = shuffle(Array.from(byCuisine.keys()), rng);
  const out = [];
  while (out.length < candidates.length) {
    let progressed = false;
    for (const c of cuisines) {
      const arr = byCuisine.get(c);
      if (!arr || arr.length === 0) continue;
      out.push(arr.pop());
      progressed = true;
    }
    if (!progressed) break;
  }
  return out;
}

function createEmptyMeal(mealType) {
  return {
    mealType,
    items: []
  };
}

function makeItem(kind, data) {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `${kind}-${data.name}-${Math.random().toString(16).slice(2)}`,
    kind,
    name: data.name,
    cuisine: data.cuisine,
    tags: data.tags ?? [],
    selected: false
  };
}

function usedSetByLevel(plan, level) {
  const used = new Set();
  if (!plan) return used;
  const addMeal = (meal) => {
    for (const it of meal.items) {
      if (it.kind === "dish") used.add(it.name);
    }
  };
  if (level === "meal") return used;
  if (plan.type === "meal") {
    addMeal(plan.meal);
    return used;
  }
  if (plan.type === "day") {
    for (const meal of plan.meals) addMeal(meal);
    return used;
  }
  if (plan.type === "week") {
    for (const day of plan.days) {
      for (const meal of day.meals) addMeal(meal);
    }
    return used;
  }
  return used;
}

function generateMeal({ mealType, people, appetite, avoidRepeatLevel, planForUsed }) {
  const rng = createRng();
  const meal = createEmptyMeal(mealType);
  const used = avoidRepeatLevel === "meal" ? new Set() : usedSetByLevel(planForUsed, avoidRepeatLevel);
  const dishCount = mealDishCount(people, appetite);

  const dishes = pickUniqueFromPool(MENU_DB.dishes, dishCount, used, rng, diversifyCuisinePrefer);
  for (const d of dishes) meal.items.push(makeItem("dish", d));

  const staple = pickUniqueFromPool(MENU_DB.staples, 1, new Set(), rng)[0];
  meal.items.push(makeItem("staple", staple));

  const soup = pickUniqueFromPool(MENU_DB.soups, 1, new Set(), rng)[0];
  meal.items.push(makeItem("soup", soup));

  return meal;
}

function generateDay({ people, appetite, avoidRepeatLevel }) {
  const mealTypes = ["早餐", "午餐", "晚餐"];
  const plan = { type: "day", meals: [] };
  for (const mt of mealTypes) {
    const meal = generateMeal({ mealType: mt, people, appetite, avoidRepeatLevel, planForUsed: plan });
    plan.meals.push(meal);
  }
  return plan;
}

function generateWeek({ people, appetite }) {
  const dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const plan = { type: "week", days: [] };
  for (const dn of dayNames) {
    const day = { dayName: dn, meals: [] };
    plan.days.push(day);
    for (const mt of ["早餐", "午餐", "晚餐"]) {
      const meal = generateMeal({ mealType: mt, people, appetite, avoidRepeatLevel: "week", planForUsed: plan });
      day.meals.push(meal);
    }
  }
  return plan;
}

function currentSettings() {
  return {
    mode: state.mode,
    people: state.people,
    appetite: state.appetite,
    avoidRepeatLevel: state.avoidRepeatLevel,
    mealType: state.mealType
  };
}

function generatePlan() {
  const s = currentSettings();
  if (s.mode === "meal") {
    const meal = generateMeal({
      mealType: s.mealType,
      people: s.people,
      appetite: s.appetite,
      avoidRepeatLevel: s.avoidRepeatLevel,
      planForUsed: null
    });
    state.plan = { type: "meal", meal };
    return;
  }
  if (s.mode === "day") {
    state.plan = generateDay({ people: s.people, appetite: s.appetite, avoidRepeatLevel: s.avoidRepeatLevel });
    return;
  }
  if (s.mode === "week") {
    state.plan = generateWeek({ people: s.people, appetite: s.appetite });
  }
}

function formatPlanText(plan) {
  if (!plan) return "";
  const toLine = (it) => {
    const t = it.tags.length ? `（${it.tags.join(" / ")}）` : "";
    return `${it.name}${t}`;
  };

  const mealToText = (meal, prefix) => {
    const dishes = meal.items.filter((i) => i.kind === "dish");
    const staple = meal.items.find((i) => i.kind === "staple");
    const soup = meal.items.find((i) => i.kind === "soup");
    const lines = [];
    lines.push(`${prefix}${meal.mealType}`);
    for (const d of dishes) lines.push(`- 菜：${toLine(d)} [${d.selected ? "√" : " "}]`);
    if (staple) lines.push(`- 主食：${toLine(staple)} [${staple.selected ? "√" : " "}]`);
    if (soup) lines.push(`- 汤：${toLine(soup)} [${soup.selected ? "√" : " "}]`);
    return lines.join("\n");
  };

  const s = currentSettings();
  const header = `人数：${s.people} 人｜食量：${s.appetite === "small" ? "偏少" : s.appetite === "big" ? "偏多" : "正常"}`;

  if (plan.type === "meal") return `${header}\n\n${mealToText(plan.meal, "")}`;
  if (plan.type === "day") {
    return `${header}\n\n${plan.meals.map((m) => mealToText(m, "")).join("\n\n")}`;
  }
  if (plan.type === "week") {
    const parts = [header];
    for (const day of plan.days) {
      parts.push(`\n${day.dayName}`);
      parts.push(day.meals.map((m) => mealToText(m, "  ")).join("\n\n"));
    }
    return parts.join("\n");
  }
  return "";
}

function setWarn(message) {
  if (!message) {
    el.warnBox.style.display = "none";
    el.warnBox.textContent = "";
    return;
  }
  el.warnBox.style.display = "block";
  el.warnBox.textContent = message;
}

function render() {
  const plan = state.plan;
  el.cards.innerHTML = "";
  setWarn("");

  if (!plan) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.textContent = "点击左侧“生成”，这里会显示推荐菜单。";
    el.cards.appendChild(empty);
    el.exportBox.value = "";
    return;
  }

  if (plan.type === "meal") {
    el.cards.appendChild(renderMealCard(plan.meal, { dayName: null }));
  } else if (plan.type === "day") {
    const container = document.createElement("div");
    container.className = "splitMeals";
    for (const meal of plan.meals) container.appendChild(renderMealCard(meal, { dayName: null }));
    el.cards.appendChild(container);
  } else if (plan.type === "week") {
    for (const day of plan.days) el.cards.appendChild(renderDayCard(day));
  }

  el.exportBox.value = formatPlanText(plan);
}

function renderDayCard(day) {
  const wrap = document.createElement("div");
  wrap.className = "day";

  const head = document.createElement("div");
  head.className = "dayHead";
  const left = document.createElement("div");
  left.className = "titleLine";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = day.dayName;
  left.appendChild(title);
  const badge = document.createElement("div");
  badge.className = "badge";
  badge.textContent = "整天";
  left.appendChild(badge);
  head.appendChild(left);

  const toolbar = document.createElement("div");
  toolbar.className = "toolbar";
  const btn = document.createElement("button");
  btn.className = "ghost";
  btn.type = "button";
  btn.textContent = "重生成当天";
  btn.addEventListener("click", () => {
    const s = currentSettings();
    const newDay = { dayName: day.dayName, meals: [] };
    const plan = state.plan;
    if (!plan || plan.type !== "week") return;
    const idx = plan.days.findIndex((d) => d.dayName === day.dayName);
    if (idx < 0) return;
    const shadowPlan = { type: "week", days: plan.days.slice(0, idx) };
    const tempDay = { dayName: day.dayName, meals: [] };
    shadowPlan.days.push(tempDay);
    for (const mt of ["早餐", "午餐", "晚餐"]) {
      const meal = generateMeal({ mealType: mt, people: s.people, appetite: s.appetite, avoidRepeatLevel: "week", planForUsed: shadowPlan });
      tempDay.meals.push(meal);
      newDay.meals.push(meal);
    }
    plan.days[idx] = newDay;
    render();
  });
  toolbar.appendChild(btn);
  head.appendChild(toolbar);

  wrap.appendChild(head);

  const mealsWrap = document.createElement("div");
  mealsWrap.className = "splitMeals";
  for (const meal of day.meals) mealsWrap.appendChild(renderMealCard(meal, { dayName: day.dayName }));
  wrap.appendChild(mealsWrap);
  return wrap;
}

function renderMealCard(meal, ctx) {
  const wrap = document.createElement("div");
  wrap.className = "meal";

  const head = document.createElement("div");
  head.className = "mealHead";
  const left = document.createElement("div");
  left.className = "titleLine";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = meal.mealType;
  left.appendChild(title);
  const badge = document.createElement("div");
  badge.className = "badge";
  badge.textContent = `${state.people} 人·${state.appetite === "small" ? "偏少" : state.appetite === "big" ? "偏多" : "正常"}`;
  left.appendChild(badge);
  head.appendChild(left);

  const toolbar = document.createElement("div");
  toolbar.className = "toolbar";
  const btn = document.createElement("button");
  btn.className = "ghost";
  btn.type = "button";
  btn.textContent = "重生成本餐";
  btn.addEventListener("click", () => regenerateMeal(meal, ctx));
  toolbar.appendChild(btn);
  head.appendChild(toolbar);
  wrap.appendChild(head);

  const items = document.createElement("div");
  items.className = "items";
  for (const it of meal.items) items.appendChild(renderItemRow(it));
  wrap.appendChild(items);
  return wrap;
}

function renderItemRow(it) {
  const row = document.createElement("div");
  row.className = "itemRow";

  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = !!it.selected;
  cb.addEventListener("change", () => {
    it.selected = cb.checked;
    el.exportBox.value = formatPlanText(state.plan);
  });
  row.appendChild(cb);

  const meta = document.createElement("div");
  meta.className = "meta";
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = it.name;
  meta.appendChild(name);

  const hint = document.createElement("div");
  hint.className = "hint";
  const kindLabel = it.kind === "dish" ? "菜" : it.kind === "staple" ? "主食" : "汤";
  const tags = it.tags.length ? `｜${it.tags.join(" / ")}` : "";
  hint.textContent = `${kindLabel}｜${it.cuisine}${tags}`;
  meta.appendChild(hint);
  row.appendChild(meta);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "换一道";
  btn.addEventListener("click", () => replaceItem(it));
  row.appendChild(btn);

  return row;
}

function locateItem(itemId) {
  const plan = state.plan;
  if (!plan) return null;

  const searchMeal = (meal) => {
    const idx = meal.items.findIndex((i) => i.id === itemId);
    if (idx < 0) return null;
    return { meal, idx };
  };

  if (plan.type === "meal") return searchMeal(plan.meal);
  if (plan.type === "day") {
    for (const meal of plan.meals) {
      const found = searchMeal(meal);
      if (found) return found;
    }
  }
  if (plan.type === "week") {
    for (const day of plan.days) {
      for (const meal of day.meals) {
        const found = searchMeal(meal);
        if (found) return found;
      }
    }
  }
  return null;
}

function replaceItem(item) {
  const loc = locateItem(item.id);
  if (!loc) return;
  const { meal, idx } = loc;

  const rng = createRng();
  const plan = state.plan;
  const used = new Set();
  if (item.kind === "dish") {
    const avoidLevel = state.mode === "week" ? "week" : state.avoidRepeatLevel;
    const usedGlobal = avoidLevel === "meal" ? new Set() : usedSetByLevel(plan, avoidLevel);
    for (const n of usedGlobal) used.add(n);
    used.delete(item.name);
    for (const it of meal.items) if (it.kind === "dish") used.add(it.name);
    used.delete(item.name);
    const next = pickUniqueFromPool(MENU_DB.dishes, 1, used, rng, diversifyCuisinePrefer)[0];
    const nextItem = makeItem("dish", next);
    nextItem.selected = item.selected;
    meal.items[idx] = nextItem;
    render();
    return;
  }

  if (item.kind === "staple") {
    const pool = MENU_DB.staples.filter((s) => s.name !== item.name);
    const next = shuffle(pool, rng)[0] ?? MENU_DB.staples[0];
    const nextItem = makeItem("staple", next);
    nextItem.selected = item.selected;
    meal.items[idx] = nextItem;
    render();
    return;
  }

  const pool = MENU_DB.soups.filter((s) => s.name !== item.name);
  const next = shuffle(pool, rng)[0] ?? MENU_DB.soups[0];
  const nextItem = makeItem("soup", next);
  nextItem.selected = item.selected;
  meal.items[idx] = nextItem;
  render();
}

function regenerateMeal(meal, ctx) {
  const plan = state.plan;
  if (!plan) return;
  const s = currentSettings();
  const replaceWith = generateMeal({
    mealType: meal.mealType,
    people: s.people,
    appetite: s.appetite,
    avoidRepeatLevel: s.mode === "week" ? "week" : s.avoidRepeatLevel,
    planForUsed: plan
  });
  for (const oldItem of meal.items) {
    const keep = oldItem.selected;
    if (!keep) continue;
    const match = replaceWith.items.find((x) => x.kind === oldItem.kind && x.name === oldItem.name);
    if (match) match.selected = true;
  }
  meal.items = replaceWith.items;
  render();
}

function selectAll() {
  const plan = state.plan;
  if (!plan) return;
  const setSelected = (meal) => {
    for (const it of meal.items) it.selected = true;
  };
  if (plan.type === "meal") setSelected(plan.meal);
  if (plan.type === "day") for (const meal of plan.meals) setSelected(meal);
  if (plan.type === "week") for (const day of plan.days) for (const meal of day.meals) setSelected(meal);
  render();
}

function clearSelection() {
  const plan = state.plan;
  if (!plan) return;
  const clear = (meal) => {
    for (const it of meal.items) it.selected = false;
  };
  if (plan.type === "meal") clear(plan.meal);
  if (plan.type === "day") for (const meal of plan.meals) clear(meal);
  if (plan.type === "week") for (const day of plan.days) for (const meal of day.meals) clear(meal);
  render();
}

function regenerateOnlyUnselected() {
  const plan = state.plan;
  if (!plan) return;
  const s = currentSettings();
  const rng = createRng();

  const regenMeal = (meal) => {
    const avoidLevel = s.mode === "week" ? "week" : s.avoidRepeatLevel;
    const used = avoidLevel === "meal" ? new Set() : usedSetByLevel(plan, avoidLevel);
    const dishesNeed = mealDishCount(s.people, s.appetite);

    const kept = meal.items.filter((i) => i.selected);
    const nextItems = [];

    const keptDishes = kept.filter((i) => i.kind === "dish");
    for (const k of keptDishes) used.add(k.name);

    const needMoreDishes = Math.max(0, dishesNeed - keptDishes.length);
    const picked = pickUniqueFromPool(MENU_DB.dishes, needMoreDishes, used, rng, diversifyCuisinePrefer);

    for (const d of keptDishes) nextItems.push(d);
    for (const d of picked) nextItems.push(makeItem("dish", d));

    const keptStaple = kept.find((i) => i.kind === "staple");
    const staple = keptStaple ? keptStaple : makeItem("staple", shuffle(MENU_DB.staples, rng)[0]);
    nextItems.push(staple);

    const keptSoup = kept.find((i) => i.kind === "soup");
    const soup = keptSoup ? keptSoup : makeItem("soup", shuffle(MENU_DB.soups, rng)[0]);
    nextItems.push(soup);

    meal.items = nextItems;
  };

  if (plan.type === "meal") regenMeal(plan.meal);
  if (plan.type === "day") for (const meal of plan.meals) regenMeal(meal);
  if (plan.type === "week") for (const day of plan.days) for (const meal of day.meals) regenMeal(meal);
  render();
}

function updateModeUi() {
  for (const btn of el.modeSeg.querySelectorAll("button[data-mode]")) {
    btn.classList.toggle("active", btn.dataset.mode === state.mode);
  }
  el.mealSelect.disabled = state.mode !== "meal";
  el.avoidRepeatLevel.disabled = state.mode === "week";
  el.regenerateUnselectedBtn.disabled = !state.plan;
  el.savePlanBtn.disabled = !state.plan;
}

function formatDate(timestamp) {
  const d = new Date(timestamp);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function planTypeLabel(type) {
  if (type === "meal") return "单餐";
  if (type === "day") return "整天";
  if (type === "week") return "整周";
  return type;
}

function openModal(modal) {
  modal.style.display = "flex";
}

function closeModal(modal) {
  modal.style.display = "none";
}

async function refreshPlanList() {
  if (!el.planList) return;
  el.planList.innerHTML = '<div class="muted">正在加载方案...</div>';

  try {
    const plans = await storage.getAllPlans();
    if (!plans || plans.length === 0) {
      el.planList.innerHTML =
        '<div class="emptyState">暂无保存的方案。生成菜单后点击“保存方案”即可保存。</div>';
      return;
    }

    el.planList.innerHTML = "";
    for (const p of plans) {
      el.planList.appendChild(renderPlanCard(p));
    }
  } catch (e) {
    console.error("Failed to load plans:", e);
    el.planList.innerHTML = '<div class="warn">加载方案失败，请刷新页面重试。</div>';
  }
}

function renderPlanCard(plan) {
  const card = document.createElement("div");
  card.className = "planCard";

  const head = document.createElement("div");
  head.className = "planCardHead";
  const name = document.createElement("div");
  name.className = "planCardName";
  name.textContent = plan.name || "未命名方案";
  head.appendChild(name);
  card.appendChild(head);

  const meta = document.createElement("div");
  meta.className = "planCardMeta";

  const typeBadge = document.createElement("span");
  typeBadge.className = "badge";
  typeBadge.textContent = planTypeLabel(plan.planData?.type || "unknown");
  meta.appendChild(typeBadge);

  if (plan.settings) {
    const settings = plan.settings;
    const peopleBadge = document.createElement("span");
    peopleBadge.className = "badge";
    peopleBadge.textContent = `${settings.people}人`;
    meta.appendChild(peopleBadge);

    const appetiteBadge = document.createElement("span");
    appetiteBadge.className = "badge";
    appetiteBadge.textContent =
      settings.appetite === "small" ? "食量偏少" : settings.appetite === "big" ? "食量偏多" : "食量正常";
    meta.appendChild(appetiteBadge);
  }

  const timeBadge = document.createElement("span");
  timeBadge.className = "badge";
  timeBadge.textContent = `更新于 ${formatDate(plan.updatedAt || plan.createdAt)}`;
  meta.appendChild(timeBadge);
  card.appendChild(meta);

  if (plan.description) {
    const desc = document.createElement("div");
    desc.className = "planCardDesc";
    desc.textContent = plan.description;
    card.appendChild(desc);
  }

  const actions = document.createElement("div");
  actions.className = "planCardActions";

  const loadBtn = document.createElement("button");
  loadBtn.type = "button";
  loadBtn.className = "primary";
  loadBtn.textContent = "加载方案";
  loadBtn.addEventListener("click", async () => {
    await loadPlanToState(plan);
    closeModal(el.profileModal);
  });
  actions.appendChild(loadBtn);

  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "secondary";
  exportBtn.textContent = "导出本方案";
  exportBtn.addEventListener("click", () => exportSinglePlan(plan));
  actions.appendChild(exportBtn);

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "ghost";
  deleteBtn.textContent = "删除";
  deleteBtn.addEventListener("click", async () => {
    if (confirm(`确定删除方案「${plan.name || "未命名方案"}」吗？此操作不可撤销。`)) {
      await storage.deletePlan(plan.id);
      await refreshPlanList();
      setWarn("方案已删除。");
      setTimeout(() => setWarn(""), 1500);
    }
  });
  actions.appendChild(deleteBtn);

  card.appendChild(actions);
  return card;
}

async function loadPlanToState(savedPlan) {
  if (!savedPlan || !savedPlan.planData) {
    setWarn("方案数据不完整，无法加载。");
    return;
  }

  if (savedPlan.settings) {
    const s = savedPlan.settings;
    state.mode = s.mode || state.mode;
    state.people = s.people ?? state.people;
    state.appetite = s.appetite || state.appetite;
    state.avoidRepeatLevel = s.avoidRepeatLevel || state.avoidRepeatLevel;
    state.mealType = s.mealType || state.mealType;
    el.people.value = String(state.people);
    el.appetite.value = state.appetite;
    el.avoidRepeatLevel.value = state.avoidRepeatLevel;
    el.mealSelect.value = state.mealType;
  }

  state.plan = savedPlan.planData;
  state.currentSavedPlanId = savedPlan.id;
  updateModeUi();
  render();
  setWarn(`已加载方案：${savedPlan.name || "未命名方案"}`);
  setTimeout(() => setWarn(""), 2000);
}

function openSaveModal() {
  if (!state.plan) {
    setWarn("请先生成菜单后再保存。");
    return;
  }

  const saveActions = document.getElementById("saveActions");
  const saveModalTitle = document.getElementById("saveModalTitle");

  el.planNameInput.value = "";
  el.planDescriptionInput.value = "";

  const typeLabel = planTypeLabel(state.plan.type);
  const defaultName = `${typeLabel}方案 · ${state.people}人 · ${formatDate(Date.now())}`;
  el.planNameInput.value = defaultName;

  const existingButtons = saveActions.querySelectorAll("button:not(#cancelSaveBtn)");
  existingButtons.forEach((btn) => btn.remove());

  if (state.currentSavedPlanId) {
    saveModalTitle.textContent = "保存方案";
    const updateBtn = document.createElement("button");
    updateBtn.type = "button";
    updateBtn.className = "primary";
    updateBtn.textContent = "更新原方案";
    updateBtn.addEventListener("click", () => saveCurrentPlan(false));
    saveActions.appendChild(updateBtn);

    const saveAsBtn = document.createElement("button");
    saveAsBtn.type = "button";
    saveAsBtn.className = "secondary";
    saveAsBtn.textContent = "另存为新方案";
    saveAsBtn.addEventListener("click", () => saveCurrentPlan(true));
    saveActions.appendChild(saveAsBtn);
  } else {
    saveModalTitle.textContent = "保存方案";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "primary";
    saveBtn.textContent = "保存为新方案";
    saveBtn.addEventListener("click", () => saveCurrentPlan(true));
    saveActions.appendChild(saveBtn);
  }

  openModal(el.saveModal);
  el.planNameInput.focus();
  el.planNameInput.select();
}

async function saveCurrentPlan(asNew) {
  const name = el.planNameInput.value.trim();
  if (!name) {
    setWarn("请输入方案名称。");
    return;
  }

  const planToSave = {
    id: asNew ? null : state.currentSavedPlanId,
    name,
    description: el.planDescriptionInput.value.trim() || "",
    settings: currentSettings(),
    planData: JSON.parse(JSON.stringify(state.plan))
  };

  try {
    const saved = await storage.savePlan(planToSave);
    state.currentSavedPlanId = saved.id;
    closeModal(el.saveModal);
    if (asNew) {
      setWarn(`已另存为新方案：${saved.name}`);
    } else {
      setWarn(`已更新方案：${saved.name}`);
    }
    setTimeout(() => setWarn(""), 2000);
  } catch (e) {
    console.error("Save failed:", e);
    setWarn("保存失败，请重试。");
  }
}

async function exportAllPlans() {
  try {
    const json = await storage.exportAllPlans();
    downloadJson(json, `menu-plans-${Date.now()}.json`);
    setWarn("已导出全部方案。");
    setTimeout(() => setWarn(""), 1500);
  } catch (e) {
    console.error("Export failed:", e);
    setWarn("导出失败。");
  }
}

function exportSinglePlan(plan) {
  const data = {
    version: 1,
    exportedAt: Date.now(),
    plans: [plan]
  };
  const json = JSON.stringify(data, null, 2);
  const safeName = (plan.name || "menu-plan").replace(/[\\/:*?"<>|]/g, "_");
  downloadJson(json, `${safeName}-${Date.now()}.json`);
}

function downloadJson(content, filename) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function triggerImport() {
  el.importFile.click();
}

async function handleImportFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const count = await storage.importPlans(text);
    await refreshPlanList();
    setWarn(`成功导入 ${count} 个方案。`);
    setTimeout(() => setWarn(""), 2000);
  } catch (err) {
    console.error("Import failed:", err);
    setWarn("导入失败：文件格式不正确或已损坏。");
  } finally {
    el.importFile.value = "";
  }
}

function loadSavedSettings() {
  const saved = storage.loadSettings();
  if (!saved) return;
  state.mode = saved.mode || state.mode;
  state.people = saved.people ?? state.people;
  state.appetite = saved.appetite || state.appetite;
  state.avoidRepeatLevel = saved.avoidRepeatLevel || state.avoidRepeatLevel;
  state.mealType = saved.mealType || state.mealType;

  el.people.value = String(state.people);
  el.appetite.value = state.appetite;
  el.avoidRepeatLevel.value = state.avoidRepeatLevel;
  el.mealSelect.value = state.mealType;

  for (const btn of el.modeSeg.querySelectorAll("button[data-mode]")) {
    btn.classList.toggle("active", btn.dataset.mode === state.mode);
  }
}

function countDishUniquenessWarnings(plan) {
  if (!plan) return null;
  const seen = new Map();
  const addMeal = (meal, label) => {
    for (const it of meal.items) {
      if (it.kind !== "dish") continue;
      const arr = seen.get(it.name) ?? [];
      arr.push(label);
      seen.set(it.name, arr);
    }
  };
  if (plan.type === "meal") addMeal(plan.meal, plan.meal.mealType);
  if (plan.type === "day") for (const m of plan.meals) addMeal(m, m.mealType);
  if (plan.type === "week")
    for (const d of plan.days) for (const m of d.meals) addMeal(m, `${d.dayName}-${m.mealType}`);
  const repeated = Array.from(seen.entries()).filter(([, locs]) => locs.length > 1);
  if (repeated.length === 0) return null;
  const head = repeated
    .slice(0, 6)
    .map(([name, locs]) => `${name}（${locs.slice(0, 3).join("、")}${locs.length > 3 ? "…" : ""}）`)
    .join("；");
  return `提示：出现重复菜品（已尽量避免）。例如：${head}`;
}

function autoSaveSettings() {
  storage.saveSettings(currentSettings());
}

function wireEvents() {
  el.modeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    state.mode = btn.dataset.mode;
    updateModeUi();
    autoSaveSettings();
    render();
  });

  el.people.addEventListener("change", () => {
    state.people = Number(el.people.value);
    autoSaveSettings();
    render();
  });

  el.appetite.addEventListener("change", () => {
    state.appetite = el.appetite.value;
    autoSaveSettings();
    render();
  });

  el.avoidRepeatLevel.addEventListener("change", () => {
    state.avoidRepeatLevel = el.avoidRepeatLevel.value;
    autoSaveSettings();
    render();
  });

  el.mealSelect.addEventListener("change", () => {
    state.mealType = el.mealSelect.value;
    autoSaveSettings();
    render();
  });

  el.generateBtn.addEventListener("click", () => {
    generatePlan();
    updateModeUi();
    render();
    setWarn(countDishUniquenessWarnings(state.plan) ?? "");
  });

  el.selectAllBtn.addEventListener("click", () => selectAll());
  el.clearSelectionBtn.addEventListener("click", () => clearSelection());

  el.copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(el.exportBox.value);
      setWarn("已复制到剪贴板。");
      setTimeout(() => setWarn(countDishUniquenessWarnings(state.plan) ?? ""), 1200);
    } catch {
      el.exportBox.focus();
      el.exportBox.select();
      setWarn("复制失败：已自动选中文本，请手动复制。");
    }
  });

  el.regenerateUnselectedBtn.addEventListener("click", () => {
    regenerateOnlyUnselected();
    setWarn(countDishUniquenessWarnings(state.plan) ?? "");
  });

  el.savePlanBtn.addEventListener("click", openSaveModal);

  el.openProfileBtn.addEventListener("click", async () => {
    openModal(el.profileModal);
    await refreshPlanList();
  });

  el.closeProfileBtn.addEventListener("click", () => closeModal(el.profileModal));
  el.profileModal.addEventListener("click", (e) => {
    if (e.target === el.profileModal) closeModal(el.profileModal);
  });

  el.closeSaveBtn.addEventListener("click", () => closeModal(el.saveModal));
  el.cancelSaveBtn.addEventListener("click", () => closeModal(el.saveModal));
  el.saveModal.addEventListener("click", (e) => {
    if (e.target === el.saveModal) closeModal(el.saveModal);
  });
  el.planNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      saveCurrentPlan(!state.currentSavedPlanId);
    }
  });

  el.exportAllBtn.addEventListener("click", exportAllPlans);
  el.importBtn.addEventListener("click", triggerImport);
  el.importFile.addEventListener("change", handleImportFile);

  storage.addListener((msg) => {
    if (msg.type === "planSaved" || msg.type === "planDeleted" || msg.type === "plansImported") {
      if (el.profileModal.style.display === "flex") {
        refreshPlanList();
      }
    }
    if (msg.type === "settingsChanged") {
      if (!document.hasFocus()) {
        const s = msg.payload.settings;
        if (s) {
          state.mode = s.mode || state.mode;
          state.people = s.people ?? state.people;
          state.appetite = s.appetite || state.appetite;
          state.avoidRepeatLevel = s.avoidRepeatLevel || state.avoidRepeatLevel;
          state.mealType = s.mealType || state.mealType;
          el.people.value = String(state.people);
          el.appetite.value = state.appetite;
          el.avoidRepeatLevel.value = state.avoidRepeatLevel;
          el.mealSelect.value = state.mealType;
          updateModeUi();
          render();
        }
      }
    }
  });
}

async function init() {
  loadSavedSettings();
  wireEvents();
  updateModeUi();
  render();
}

init();
