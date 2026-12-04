const $ = (id) => document.getElementById(id);

let simulation = [];
let currentStep = 0;
let timer = null;
let lastAnimationTimer = null;
let referencePages = [];

function parseSequence(value) {
  return value
    .trim()
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((v) => {
      if (!/^\d+$/.test(v))
        throw new Error(`"${v}" is not a valid page number.`);
      return Number(v);
    });
}

function setAnimatedText(element, value, animate) {
  const text = String(value);
  const changed = element.textContent !== text;
  element.textContent = text;
  element.classList.remove("content-update");

  if (animate && changed) {
    void element.offsetWidth;
    element.classList.add("content-update");
  }
}

// MFU: evict the resident page with the highest frequency.
// FIFO tie-break: among tied pages, evict the one loaded earliest.
function buildSimulation(sequence, frameCount) {
  const frames = Array(frameCount).fill(null);
  const frequency = {};
  const totalFrequency = {};
  const loadedAt = {};
  const history = [];
  let hits = 0,
    faults = 0,
    replacements = 0;

  history.push({
    step: 0,
    requested: null,
    frames: [...frames],
    frequency: {},
    totalFrequency: {},
    hits,
    faults,
    replacements,
    type: "idle",
    evicted: null,
    victimSlot: null,
    comparison: null,
    explanation:
      "Start begins automatic playback. Watch the page requests and counts update as the simulation runs.",
    decision: "Waiting for simulation",
    tie: null,
  });

  sequence.forEach((page, index) => {
    totalFrequency[page] = (totalFrequency[page] ?? 0) + 1;
    const existing = frames.indexOf(page);
    let type,
      evicted = null,
      victimSlot = null,
      comparison = null,
      tie = null,
      explanation,
      decision;

    if (existing !== -1) {
      type = "hit";
      hits++;
      frequency[page]++;
      explanation = `Page ${page} is already in Frame ${existing + 1}. Its use count is now ${frequency[page]}; it stays in memory.`;
      decision = `Page ${page} found in memory`;
    } else {
      faults++;
      const empty = frames.indexOf(null);
      if (empty !== -1) {
        type = "fault";
        frames[empty] = page;
        frequency[page] = 1;
        loadedAt[page] = index;
        explanation = `Page ${page} is not in memory, so this is a page fault. Frame ${empty + 1} is empty, so load it; its use count starts at 1.`;
        decision = `Load page ${page} into an empty frame`;
      } else {
        type = "replace";
        const highest = Math.max(...frames.map((p) => frequency[p]));
        const candidates = frames.filter((p) => frequency[p] === highest);
        evicted = candidates.reduce(
          (oldest, p) => (loadedAt[p] < loadedAt[oldest] ? p : oldest),
          candidates[0],
        );
        comparison = {
          frequency: { ...frequency },
          pages: [...candidates],
          selected: evicted,
        };
        victimSlot = frames.indexOf(evicted);
        if (candidates.length > 1) tie = [...candidates];
        frames[victimSlot] = page;
        delete frequency[evicted];
        delete loadedAt[evicted];
        frequency[page] = 1;
        loadedAt[page] = index;
        replacements++;
        explanation = tie
          ? `Pages ${tie.join(", ")} are tied for the highest count (${highest}). MFU chooses between them; FIFO removes page ${evicted}, loaded first.`
          : `Memory is full. Page ${evicted} has the highest count (${highest}), so MFU removes it. Page ${page} takes its frame.`;
        decision = tie
          ? `FIFO tie-breaker selects page ${evicted}`
          : `MFU selects page ${evicted} (${highest} uses)`;
      }
    }

    history.push({
      step: index + 1,
      requested: page,
      frames: [...frames],
      frequency: { ...frequency },
      totalFrequency: { ...totalFrequency },
      hits,
      faults,
      replacements,
      type,
      evicted,
      victimSlot,
      comparison,
      explanation,
      decision,
      tie,
    });
  });
  return history;
}

function startSimulation(autoPlay = true) {
  stopAutoPlay();
  try {
    const sequence = parseSequence($("pageInput").value);
    const frameCount = Number($("frameInput").value);
    if (!sequence.length) throw new Error("Enter at least one page number.");
    if (!Number.isInteger(frameCount) || frameCount < 1 || frameCount > 8)
      throw new Error("Choose between 1 and 8 memory frames.");
    referencePages = [...new Set(sequence)].sort((a, b) => a - b);
    $("frequencyTracker").replaceChildren();
    simulation = buildSimulation(sequence, frameCount);
    currentStep = 0;
    $("inputError").textContent = "";
    $("nextBtn").disabled = false;
    $("autoBtn").disabled = false;
    renderStep(0, false);
    if (autoPlay) toggleAutoPlay();
  } catch (error) {
    $("inputError").textContent = error.message;
  }
}

function renderStep(step, animate = true) {
  if (!simulation.length) return;
  currentStep = Math.max(0, Math.min(step, simulation.length - 1));
  const state = simulation[currentStep];
  setAnimatedText(
    $("stepLabel"),
    `STEP ${state.step} / ${simulation.length - 1}`,
    animate,
  );
  setAnimatedText($("currentPage"), state.requested ?? "—", animate);
  setAnimatedText($("hits"), state.hits, animate);
  setAnimatedText($("faults"), state.faults, animate);
  setAnimatedText($("explanation"), state.explanation, animate);
  $("decisionState").innerHTML =
    `<span class="decision-icon">${state.type === "hit" ? "✓" : state.type === "fault" ? "+" : state.type === "replace" ? "↻" : "◎"}</span><span class="decision-label">${state.decision}</span>`;
  if (animate) {
    $("decisionState").querySelector(".decision-label").classList.add("content-update");
  }

  const status = $("statusLabel");
  status.className = `status-badge ${state.type === "hit" ? "status-hit" : state.type === "fault" ? "status-fault" : state.type === "replace" ? "status-replace" : "status-idle"}`;
  status.textContent =
    state.type === "hit"
      ? "PAGE HIT"
      : state.type === "fault"
        ? "PAGE FAULT"
        : state.type === "replace"
          ? "PAGE FAULT · REPLACEMENT"
          : "READY";

  const frames = $("frames");
  frames.innerHTML = "";
  state.frames.forEach((page, i) => {
    const frame = document.createElement("div");
    let effect = "";
    if (
      animate &&
      currentStep > 0 &&
      state.type === "hit" &&
      page === state.requested
    )
      effect = "hit";
    if (
      animate &&
      currentStep > 0 &&
      state.type === "fault" &&
      i === state.frames.indexOf(state.requested)
    )
      effect = "entering";
    if (
      animate &&
      currentStep > 0 &&
      state.type === "replace" &&
      i === state.victimSlot
    )
      effect = "replaced-in";
    if (state.tie && state.tie.includes(page)) effect += " tie";
    frame.className = `frame ${page === null ? "empty" : ""} ${effect}`.trim();
    const top = document.createElement("div");
    top.className = "frame-top";
    top.innerHTML = `<span>MEMORY SLOT</span><span>${String(i + 1).padStart(2, "0")}</span>`;
    frame.appendChild(top);
    const pageText = document.createElement("div");
    pageText.className = "frame-page";
    if (effect.includes("replaced-in")) {
      pageText.classList.add("is-replacing");
      const outgoingPage = document.createElement("span");
      outgoingPage.className = "page-motion page-motion-out";
      outgoingPage.textContent = String(state.evicted).padStart(2, "0");
      const incomingPage = document.createElement("span");
      incomingPage.className = "page-motion page-motion-in";
      incomingPage.textContent = String(page).padStart(2, "0");
      pageText.append(outgoingPage, incomingPage);
    } else {
      pageText.textContent = page === null ? "—" : String(page).padStart(2, "0");
    }
    frame.appendChild(pageText);
    const bottom = document.createElement("div");
    bottom.className = "frame-bottom";
    bottom.innerHTML =
      page === null
        ? `<span>EMPTY FRAME</span>`
        : `<span>FREQUENCY</span><span class="frequency-badge">×${state.frequency[page]}</span>`;
    frame.appendChild(bottom);
    if (
      effect.includes("hit") ||
      effect.includes("entering") ||
      effect.includes("replaced-in")
    ) {
      if (effect.includes("replaced-in")) {
        const outgoingTag = document.createElement("span");
        outgoingTag.className = "frame-tag frame-tag-out";
        outgoingTag.textContent = `OUT ${String(state.evicted).padStart(2, "0")}`;
        frame.appendChild(outgoingTag);
      }

      const tag = document.createElement("span");
      tag.className = "frame-tag";
      tag.textContent = effect.includes("hit") ? "HIT" : "IN";
      frame.appendChild(tag);
    }
    frames.appendChild(frame);
  });

  renderFrequency(state, animate);
  renderHistory();
  $("progressFill").style.width =
    `${(currentStep / (simulation.length - 1)) * 100}%`;
  $("progressText").textContent =
    `${currentStep} of ${simulation.length - 1} pages processed`;
  $("prevBtn").disabled = currentStep === 0;
  $("nextBtn").disabled = currentStep === simulation.length - 1;
  $("autoBtn").disabled = currentStep === simulation.length - 1;
  $("autoBtn").textContent = timer ? "Ⅱ Pause" : "▶ Auto play";

  $("tieNote").hidden = state.type !== "replace";
  setAnimatedText(
    $("tieNote"),
    state.type === "replace"
      ? state.tie
        ? `Tie: pages ${state.tie.join(", ")} each had ${state.comparison.frequency[state.evicted]} uses. FIFO removed ${state.evicted}; page ${state.requested} is loaded with 1 use.`
        : `MFU removed page ${state.evicted} (${state.comparison.frequency[state.evicted]} uses). Page ${state.requested} is loaded with 1 use.`
      : "",
    animate,
  );
  if (state.step === simulation.length - 1 && state.step > 0)
    showToast("Sequence complete — all page requests processed.");
}

function renderFrequency(state, animate = false) {
  const container = $("frequencyTracker");
  const comparison = state.comparison;
  const frequency = state.frequency;
  const totalFrequency = state.totalFrequency ?? {};

  referencePages.forEach((page) => {
    let card = container.querySelector(`[data-page="${page}"]`);
    if (!card) {
      card = document.createElement("div");
      card.className = "frequency-card";
      card.dataset.page = page;
      card.innerHTML =
        '<span class="frequency-card-label"></span><span class="tally-marks"></span><strong class="tally-total"></strong>';
      container.appendChild(card);
    }

    const memoryCount = frequency[page] ?? 0;
    const totalCount = totalFrequency[page] ?? 0;
    const isResident = Object.hasOwn(frequency, page);
    const label = card.querySelector(".frequency-card-label");
    const marks = card.querySelector(".tally-marks");
    const total = card.querySelector(".tally-total");

    setAnimatedText(label, `PAGE ${page}`, animate);
    renderTallyMarks(marks, totalCount);
    setAnimatedText(total, `${memoryCount} / ${totalCount}`, animate);

    card.classList.toggle("not-resident", !isResident);
    card.classList.toggle("comparing", comparison?.pages.includes(page) ?? false);
    card.classList.toggle(
      "selected-for-eviction",
      comparison?.selected === page,
    );
    card.classList.toggle("current-page", state.requested === page);
    card.title =
      `Page ${page}: ${memoryCount} use(s) while resident, ${totalCount} total reference(s).` +
      (comparison?.selected === page
        ? " Selected for eviction by MFU."
        : comparison?.pages.includes(page)
          ? " Compared as an MFU replacement candidate."
          : "");
  });
}

function renderTallyMarks(container, count) {
  container.replaceChildren();

  if (count === 0) {
    container.textContent = "—";
    return;
  }

  const visibleMarks = Math.min(count, 20);
  for (let index = 0; index < visibleMarks; index += 5) {
    const group = document.createElement("span");
    const marksInGroup = Math.min(5, visibleMarks - index);
    group.className = `tally-group${marksInGroup === 5 ? " complete" : ""}`;

    for (let mark = 0; mark < Math.min(marksInGroup, 4); mark++) {
      const stroke = document.createElement("i");
      stroke.className = "tally-stroke";
      group.appendChild(stroke);
    }

    container.appendChild(group);
  }

  if (count > visibleMarks) {
    const more = document.createElement("span");
    more.className = "tally-overflow";
    more.textContent = "…";
    container.appendChild(more);
  }
}

function renderHistory() {
  const container = $("historyBody");
  container.innerHTML = "";
  simulation.slice(1).forEach((state) => {
    const item = document.createElement("button");
    item.type = "button";
    item.dataset.step = state.step;
    item.className = `history-item ${state.type} ${state.step === currentStep ? "current" : ""}`;
    if (state.step === currentStep) item.setAttribute("aria-current", "step");
    const label =
      state.type === "hit"
        ? "PAGE HIT"
        : state.type === "replace"
          ? "REPLACED"
          : "PAGE FAULT";
    item.innerHTML = `<span class="history-step">STEP ${state.step}</span><strong>${String(state.requested).padStart(2, "0")}</strong><small>${label}</small>`;
    item.title = state.explanation;
    container.appendChild(item);
  });
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(lastAnimationTimer);
  lastAnimationTimer = setTimeout(() => toast.classList.remove("show"), 1800);
}
function stopAutoPlay() {
  if (timer) clearInterval(timer);
  timer = null;
  if ($("autoBtn")) $("autoBtn").textContent = "▶ Auto play";
}
function nextStep() {
  if (currentStep < simulation.length - 1) renderStep(currentStep + 1);
  if (currentStep === simulation.length - 1) stopAutoPlay();
}
function previousStep() {
  stopAutoPlay();
  if (currentStep > 0) renderStep(currentStep - 1, false);
}
function toggleAutoPlay() {
  if (timer) {
    stopAutoPlay();
    return;
  }
  if (currentStep >= simulation.length - 1) return;
  timer = setInterval(() => {
    if (currentStep < simulation.length - 1) nextStep();
    else stopAutoPlay();
  }, 1150);
  $("autoBtn").textContent = "Ⅱ Pause";
}
function resetSimulation() {
  stopAutoPlay();
  simulation = [];
  currentStep = 0;
  referencePages = [];
  $("frames").innerHTML = "";
  $("frequencyTracker").replaceChildren();
  $("historyBody").innerHTML =
    '<div class="history-empty">Your page-by-page history will appear here.</div>';
  $("currentPage").textContent = "—";
  $("stepLabel").textContent = "STEP 0 / 0";
  $("statusLabel").className = "status-badge status-idle";
  $("statusLabel").textContent = "READY";
  $("decisionState").innerHTML =
    '<span class="decision-icon">◎</span><span class="decision-label">Waiting for simulation</span>';
  $("explanation").textContent =
    "Press Start simulation to begin. The simulator will explain each page access as it happens.";
  $("hits").textContent = "0";
  $("faults").textContent = "0";
  $("progressFill").style.width = "0%";
  $("progressText").textContent = "0 of 0 pages processed";
  $("prevBtn").disabled = true;
  $("nextBtn").disabled = true;
  $("autoBtn").disabled = true;
  $("tieNote").hidden = true;
  $("inputError").textContent = "";
}

$("startBtn").addEventListener("click", startSimulation);
$("resetBtn").addEventListener("click", resetSimulation);
$("nextBtn").addEventListener("click", nextStep);
$("prevBtn").addEventListener("click", previousStep);
$("autoBtn").addEventListener("click", toggleAutoPlay);
$("historyBody").addEventListener("click", (event) => {
  const item = event.target.closest(".history-item[data-step]");
  if (!item) return;
  stopAutoPlay();
  renderStep(Number(item.dataset.step), false);
});
$("pageInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") startSimulation();
});
$("frameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") startSimulation();
});
startSimulation(false);
