import './style.css';
import { MENU_DB } from './data.js';
import {
  saveScheme, deleteScheme, listSchemes, loadScheme, renameScheme, updateSchemeNote,
  saveCurrent, loadCurrent, clearCurrent,
  exportAllData, importAllData,
  planToShareUrl, parseShareUrl, clearShareHash,
  onSyncChange
} from './storage.js';

const state = {
  mode: "meal",
  people: 2,
  appetite: "normal",
  avoidRepeatLevel: "day",
  mealType: "午餐",
  plan: null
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
  profileToggle: document.getElementById("profileToggle"),
  profilePanel: document.getElementById("profilePanel"),
  profileClose: document.getElementById("profileClose"),
  schemeNameInput: document.getElementById("schemeNameInput"),
  schemeNoteInput: document.getElementById("schemeNoteInput"),
  saveSchemeBtn: document.getElementById("saveSchemeBtn"),
  schemeList: document.getElementById("schemeList"),
  shareBtn: document.getElementById("shareBtn"),
  exportDataBtn: document.getElementById("exportDataBtn"),
  importDataBtn: document.getElementById("importDataBtn"),
  importFileInput: document.getElementById("importFileInput")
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

function autoSave() {
  saveCurrent(state, state.plan);
}

function render() {
  const plan = state.plan;
  el.cards.innerHTML = "";
  setWarn("");

  if (!plan) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.textContent = "点击左侧「生成」，这里会显示推荐菜单。";
    el.cards.appendChild(empty);
    el.exportBox.value = "";
    autoSave();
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
  autoSave();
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
    autoSave();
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

function applyStateToUi() {
  for (const btn of el.modeSeg.querySelectorAll("button[data-mode]")) {
    btn.classList.toggle("active", btn.dataset.mode === state.mode);
  }
  el.people.value = String(state.people);
  el.appetite.value = state.appetite;
  el.avoidRepeatLevel.value = state.avoidRepeatLevel;
  el.mealSelect.value = state.mealType;
}

function renderSchemeList() {
  const schemes = listSchemes();
  el.schemeList.innerHTML = "";
  if (schemes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted";
    empty.textContent = "暂无保存方案";
    el.schemeList.appendChild(empty);
    return;
  }
  for (const s of schemes) {
    const card = document.createElement("div");
    card.className = "schemeCard";

    const info = document.createElement("div");
    info.className = "schemeInfo";

    const nameEl = document.createElement("div");
    nameEl.className = "schemeName";
    nameEl.textContent = s.name;

    const meta = document.createElement("div");
    meta.className = "schemeMeta";
    const modeLabel = s.mode === "meal" ? `单餐·${s.mealType || "午餐"}` : s.mode === "day" ? "整天" : "整周";
    const dateStr = new Date(s.updatedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    meta.textContent = `${modeLabel}｜${s.people || 2}人｜${dateStr}`;

    info.appendChild(nameEl);
    const noteEl = document.createElement("div");
    if (s.note) {
      noteEl.className = "schemeNote";
      noteEl.textContent = s.note;
      info.appendChild(noteEl);
    }
    info.appendChild(meta);
    card.appendChild(info);

    const actions = document.createElement("div");
    actions.className = "schemeActions";

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "primary";
    loadBtn.textContent = "加载";
    loadBtn.addEventListener("click", () => {
      const data = loadScheme(s.name);
      if (!data) return;
      Object.assign(state, data.state);
      state.plan = data.plan || null;
      applyStateToUi();
      updateModeUi();
      render();
      setWarn(`已加载方案"${s.name}"`);
    });
    actions.appendChild(loadBtn);

    const editNoteBtn = document.createElement("button");
    editNoteBtn.type = "button";
    editNoteBtn.className = "secondary";
    editNoteBtn.textContent = "备注";
    editNoteBtn.addEventListener("click", () => {
      const existing = noteEl.textContent;
      const noteRow = card.querySelector(".schemeNoteEditRow");
      if (noteRow) {
        noteRow.remove();
        return;
      }
      const row = document.createElement("div");
      row.className = "schemeNoteEditRow";
      const input = document.createElement("input");
      input.type = "text";
      input.value = existing;
      input.placeholder = "输入备注…";
      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "primary";
      okBtn.textContent = "确定";
      okBtn.addEventListener("click", () => {
        updateSchemeNote(s.name, input.value);
        renderSchemeList();
      });
      row.appendChild(input);
      row.appendChild(okBtn);
      card.insertBefore(row, actions);
      input.focus();
    });
    actions.appendChild(editNoteBtn);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "ghost";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => {
      deleteScheme(s.name);
      renderSchemeList();
    });
    actions.appendChild(delBtn);

    card.appendChild(actions);
    el.schemeList.appendChild(card);
  }
}

function toggleProfile(show) {
  if (show === undefined) {
    show = el.profilePanel.style.display === "none";
  }
  el.profilePanel.style.display = show ? "block" : "none";
  if (show) renderSchemeList();
}

function wireProfileEvents() {
  el.profileToggle.addEventListener("click", () => toggleProfile());
  el.profileClose.addEventListener("click", () => toggleProfile(false));

  el.saveSchemeBtn.addEventListener("click", () => {
    const name = el.schemeNameInput.value.trim();
    if (!name) {
      setWarn("请输入方案名称。");
      return;
    }
    if (!state.plan) {
      setWarn("请先生成菜单再保存方案。");
      return;
    }
    const note = el.schemeNoteInput.value.trim();
    saveScheme(name, state, state.plan, note);
    el.schemeNameInput.value = "";
    el.schemeNoteInput.value = "";
    renderSchemeList();
    setWarn(`方案"${name}"已保存。`);
  });

  el.shareBtn.addEventListener("click", async () => {
    if (!state.plan) {
      setWarn("请先生成菜单再分享。");
      return;
    }
    const url = planToShareUrl(state.plan, state);
    if (!url) {
      setWarn("生成分享链接失败。");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setWarn("分享链接已复制到剪贴板。");
    } catch {
      setWarn("复制失败，请手动复制地址栏链接。");
    }
  });

  el.exportDataBtn.addEventListener("click", () => {
    const data = exportAllData();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `菜单方案_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setWarn("数据已导出。");
  });

  el.importDataBtn.addEventListener("click", () => {
    el.importFileInput.click();
  });

  el.importFileInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const ok = importAllData(data);
        if (ok) {
          renderSchemeList();
          setWarn("数据导入成功。");
        } else {
          setWarn("导入失败：数据格式不正确。");
        }
      } catch {
        setWarn("导入失败：文件解析出错。");
      }
    };
    reader.readAsText(file);
    el.importFileInput.value = "";
  });
}

function wireEvents() {
  el.modeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    state.mode = btn.dataset.mode;
    updateModeUi();
    render();
  });

  el.people.addEventListener("change", () => {
    state.people = Number(el.people.value);
    render();
  });

  el.appetite.addEventListener("change", () => {
    state.appetite = el.appetite.value;
    render();
  });

  el.avoidRepeatLevel.addEventListener("change", () => {
    state.avoidRepeatLevel = el.avoidRepeatLevel.value;
    render();
  });

  el.mealSelect.addEventListener("change", () => {
    state.mealType = el.mealSelect.value;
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
}

function restoreFromStorage() {
  const saved = loadCurrent();
  if (saved) {
    if (saved.state) {
      Object.assign(state, saved.state);
      state.plan = null;
    }
    if (saved.plan) {
      state.plan = saved.plan;
    }
  }
}

function tryRestoreFromShare() {
  const shared = parseShareUrl();
  if (shared) {
    Object.assign(state, shared.state);
    state.plan = shared.plan;
    clearShareHash();
    return true;
  }
  return false;
}

function init() {
  const fromShare = tryRestoreFromShare();
  if (!fromShare) {
    restoreFromStorage();
  }
  applyStateToUi();
  wireEvents();
  wireProfileEvents();
  updateModeUi();
  render();

  onSyncChange(() => {
    if (el.profilePanel.style.display !== "none") {
      renderSchemeList();
    }
  });
}

init();
