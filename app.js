const els = {
  safeSeated: document.getElementById("safeSeated"),
  safeStop: document.getElementById("safeStop"),
  safeNotCrisis: document.getElementById("safeNotCrisis"),
  minutes: document.getElementById("minutes"),
  minutesValue: document.getElementById("minutesValue"),
  rounds: document.getElementById("rounds"),
  roundsValue: document.getElementById("roundsValue"),
  pauseSeconds: document.getElementById("pauseSeconds"),
  pauseValue: document.getElementById("pauseValue"),
  sweep: document.getElementById("sweep"),
  sweepValue: document.getElementById("sweepValue"),
  intensity: document.getElementById("intensity"),
  intensityValue: document.getElementById("intensityValue"),
  soundMode: document.getElementById("soundMode"),
  masterVolume: document.getElementById("masterVolume"),
  audioEnabled: document.getElementById("audioEnabled"),
  hapticEnabled: document.getElementById("hapticEnabled"),
  startSession: document.getElementById("startSession"),
  pauseSession: document.getElementById("pauseSession"),
  stopSession: document.getElementById("stopSession"),
  sessionState: document.getElementById("sessionState"),
  roundState: document.getElementById("roundState"),
  timeState: document.getElementById("timeState"),
  trackerDot: document.getElementById("trackerDot"),
  stimArena: document.getElementById("stimArena"),
  openGrounding: document.getElementById("openGrounding"),
  closeGrounding: document.getElementById("closeGrounding"),
  groundingDialog: document.getElementById("groundingDialog"),
  logList: document.getElementById("logList"),
  installBtn: document.getElementById("installBtn")
};

const storageKeyLogs = "quietBilateral.logs.v1";

const session = {
  active: false,
  mode: "idle",
  pausedFrom: "idle",
  rounds: 0,
  currentRound: 0,
  roundStimMs: 0,
  breakMs: 0,
  totalStimMs: 0,
  stimElapsedMs: 0,
  roundElapsedMs: 0,
  breakRemainingMs: 0,
  sideDurationMs: 2200,
  currentSide: "left",
  nextBeatAtMs: 2200,
  lastBeatStamp: 0,
  lastTick: performance.now()
};

const audioState = {
  ctx: null,
  masterGain: null,
  noiseGain: null,
  noiseSource: null,
  noiseFilter: null,
  noiseMode: "none",
  whiteBuffer: null,
  brownBuffer: null
};

function asNumber(inputEl) {
  return Number(inputEl.value);
}

function updateControlValues() {
  els.minutesValue.textContent = String(asNumber(els.minutes));
  els.roundsValue.textContent = String(asNumber(els.rounds));
  els.pauseValue.textContent = String(asNumber(els.pauseSeconds));
  els.sweepValue.textContent = (asNumber(els.sweep) / 1000).toFixed(1);
  els.intensityValue.textContent = String(asNumber(els.intensity));
}

function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function setDepthVisual(now = performance.now()) {
  const base = asNumber(els.intensity) / 5;
  let pulse = 0;
  if (session.active && (session.mode === "running" || session.mode === "break")) {
    const elapsed = now - session.lastBeatStamp;
    pulse = Math.max(0, 1 - elapsed / 520) * 0.35;
  }
  if (session.mode === "paused") {
    pulse = 0;
  }
  const depth = Math.min(1, base * 0.64 + pulse);
  document.documentElement.style.setProperty("--depth", depth.toFixed(3));
}

function setDotPosition(normalizedX) {
  const arenaWidth = els.stimArena.clientWidth;
  const sidePadding = Math.min(44, arenaWidth * 0.08);
  const usable = arenaWidth - sidePadding * 2;
  const xPx = sidePadding + ((normalizedX + 1) / 2) * usable;
  els.trackerDot.style.left = `${xPx}px`;
}

function pulseDot() {
  els.trackerDot.classList.remove("pulse");
  void els.trackerDot.offsetWidth;
  els.trackerDot.classList.add("pulse");
}

function allSafetyChecksPassed() {
  return els.safeSeated.checked && els.safeStop.checked && els.safeNotCrisis.checked;
}

function initAudioIfNeeded() {
  if (audioState.ctx) return;

  const ctx = new AudioContext();
  const master = ctx.createGain();
  const noiseGain = ctx.createGain();

  master.gain.value = asNumber(els.masterVolume);
  noiseGain.gain.value = 0;
  noiseGain.connect(master);
  master.connect(ctx.destination);

  audioState.ctx = ctx;
  audioState.masterGain = master;
  audioState.noiseGain = noiseGain;
}

function buildWhiteBuffer(ctx) {
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function buildBrownBuffer(ctx) {
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.5;
  }
  return buffer;
}

function stopNoise() {
  if (audioState.noiseSource) {
    try {
      audioState.noiseSource.stop();
    } catch {
      // ignore stale stop
    }
    audioState.noiseSource.disconnect();
  }
  if (audioState.noiseFilter) {
    audioState.noiseFilter.disconnect();
  }
  audioState.noiseSource = null;
  audioState.noiseFilter = null;
  audioState.noiseMode = "none";
}

function ensureNoise() {
  if (!audioState.ctx) return;
  if (!els.audioEnabled.checked) {
    stopNoise();
    return;
  }

  const mode = els.soundMode.value;
  if (mode === "tones") {
    stopNoise();
    return;
  }

  if (audioState.noiseMode === mode && audioState.noiseSource) return;
  stopNoise();

  const ctx = audioState.ctx;
  if (!audioState.whiteBuffer) audioState.whiteBuffer = buildWhiteBuffer(ctx);
  if (!audioState.brownBuffer) audioState.brownBuffer = buildBrownBuffer(ctx);

  const source = ctx.createBufferSource();
  source.loop = true;
  source.buffer = mode === "brown" ? audioState.brownBuffer : audioState.whiteBuffer;

  if (mode === "green") {
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = 580;
    bandpass.Q.value = 0.75;
    source.connect(bandpass);
    bandpass.connect(audioState.noiseGain);
    audioState.noiseFilter = bandpass;
  } else {
    source.connect(audioState.noiseGain);
  }

  source.start();
  audioState.noiseSource = source;
  audioState.noiseMode = mode;
}

function updateAudioLevels() {
  if (!audioState.ctx) return;

  const now = audioState.ctx.currentTime;
  const masterVol = asNumber(els.masterVolume);
  audioState.masterGain.gain.setTargetAtTime(masterVol, now, 0.03);

  const shouldNoisePlay = session.active && session.mode === "running" && els.audioEnabled.checked;
  const intensity = asNumber(els.intensity);
  const targetNoise = shouldNoisePlay && els.soundMode.value !== "tones" ? 0.03 + intensity * 0.012 : 0;
  audioState.noiseGain.gain.setTargetAtTime(targetNoise, now, 0.05);
}

function playPulse(side) {
  if (!audioState.ctx || !els.audioEnabled.checked || session.mode !== "running") return;
  const ctx = audioState.ctx;
  const now = ctx.currentTime;
  const intensity = asNumber(els.intensity);
  const pulseAmp = 0.03 + intensity * 0.013;
  const panValue = side === "left" ? -0.87 : 0.87;

  const panner = ctx.createStereoPanner();
  const gain = ctx.createGain();
  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();

  osc.type = "sine";
  osc.frequency.value = side === "left" ? 210 : 240;
  osc2.type = "triangle";
  osc2.frequency.value = side === "left" ? 420 : 480;

  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(pulseAmp, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

  osc.connect(gain);
  osc2.connect(gain);
  gain.connect(panner);
  panner.connect(audioState.masterGain);
  panner.pan.value = panValue;

  osc.start(now);
  osc2.start(now);
  osc.stop(now + 0.21);
  osc2.stop(now + 0.21);
}

function vibratePulse(side) {
  if (!els.hapticEnabled.checked || !("vibrate" in navigator) || session.mode !== "running") return;
  const intensity = asNumber(els.intensity);
  const duration = side === "left" ? 10 + intensity * 3 : 14 + intensity * 3;
  navigator.vibrate(duration);
}

function triggerBeat(side) {
  session.lastBeatStamp = performance.now();
  playPulse(side);
  vibratePulse(side);
  pulseDot();
}

function loadLogs() {
  try {
    const raw = localStorage.getItem(storageKeyLogs);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLog(completed) {
  const logs = loadLogs();
  logs.unshift({
    date: new Date().toISOString(),
    completed,
    minutes: asNumber(els.minutes),
    rounds: asNumber(els.rounds),
    sound: els.soundMode.value,
    intensity: asNumber(els.intensity)
  });
  localStorage.setItem(storageKeyLogs, JSON.stringify(logs.slice(0, 24)));
}

function renderLogs() {
  const logs = loadLogs();
  els.logList.innerHTML = "";
  if (!logs.length) {
    const li = document.createElement("li");
    li.textContent = "No sessions saved yet.";
    els.logList.appendChild(li);
    return;
  }

  logs.forEach((log) => {
    const li = document.createElement("li");
    const date = new Date(log.date).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const status = log.completed ? "Completed" : "Stopped";
    li.textContent = `${date}: ${status}, ${log.minutes} min, ${log.rounds} rounds, ${log.sound}, intensity ${log.intensity}`;
    els.logList.appendChild(li);
  });
}

function openGroundingDialog() {
  if (typeof els.groundingDialog.showModal === "function") {
    els.groundingDialog.showModal();
    return;
  }
  alert("Grounding: Name 5 things you can see, 4 feel, 3 hear, 2 smell, 1 kind thing to tell yourself.");
}

function closeGroundingDialog() {
  if (typeof els.groundingDialog.close === "function") {
    els.groundingDialog.close();
  }
}

function updateButtons() {
  if (!session.active && session.mode !== "paused") {
    els.startSession.disabled = !allSafetyChecksPassed();
    els.pauseSession.disabled = true;
    els.stopSession.disabled = true;
    els.pauseSession.textContent = "Pause";
    return;
  }

  if (session.mode === "paused") {
    els.startSession.disabled = true;
    els.pauseSession.disabled = false;
    els.pauseSession.textContent = "Resume";
    els.stopSession.disabled = false;
    return;
  }

  els.startSession.disabled = true;
  els.pauseSession.disabled = false;
  els.pauseSession.textContent = "Pause";
  els.stopSession.disabled = false;
}

function updateStatus() {
  const configuredMs = asNumber(els.minutes) * 60 * 1000;
  const remainingStim = Math.max(0, session.totalStimMs - session.stimElapsedMs);
  if (!session.active && session.mode === "idle") {
    els.sessionState.textContent = "Ready";
    els.roundState.textContent = "Round 0 / 0";
    els.timeState.textContent = formatClock(configuredMs);
    return;
  }

  if (session.mode === "running") {
    els.sessionState.textContent = "Running";
    els.roundState.textContent = `Round ${session.currentRound} / ${session.rounds}`;
    els.timeState.textContent = formatClock(remainingStim);
    return;
  }

  if (session.mode === "break") {
    els.sessionState.textContent = "Pause Between Rounds";
    els.roundState.textContent = `Round ${session.currentRound} / ${session.rounds}`;
    els.timeState.textContent = formatClock(session.breakRemainingMs);
    return;
  }

  if (session.mode === "paused") {
    els.sessionState.textContent = "Paused";
    els.roundState.textContent = `Round ${session.currentRound} / ${session.rounds}`;
    els.timeState.textContent = formatClock(remainingStim);
    return;
  }

  if (session.mode === "done") {
    els.sessionState.textContent = "Session Complete";
    els.roundState.textContent = `Round ${session.rounds} / ${session.rounds}`;
    els.timeState.textContent = "00:00";
  }
}

function beginRound(roundNumber) {
  session.currentRound = roundNumber;
  session.roundElapsedMs = 0;
  session.nextBeatAtMs = session.sideDurationMs;
  session.currentSide = "left";
  session.mode = "running";
  setDotPosition(-1);
  triggerBeat("left");
  ensureNoise();
  updateAudioLevels();
}

function completeSession() {
  session.active = false;
  session.mode = "done";
  updateAudioLevels();
  stopNoise();
  saveLog(true);
  renderLogs();
  openGroundingDialog();
  updateButtons();
  updateStatus();
}

function startSession() {
  if (!allSafetyChecksPassed()) {
    alert("Please complete all safety checks first.");
    return;
  }

  initAudioIfNeeded();
  audioState.ctx.resume();

  session.active = true;
  session.mode = "running";
  session.rounds = asNumber(els.rounds);
  session.currentRound = 1;
  session.breakMs = asNumber(els.pauseSeconds) * 1000;
  session.totalStimMs = asNumber(els.minutes) * 60 * 1000;
  session.roundStimMs = session.totalStimMs / session.rounds;
  session.stimElapsedMs = 0;
  session.roundElapsedMs = 0;
  session.breakRemainingMs = session.breakMs;
  session.sideDurationMs = asNumber(els.sweep);
  session.currentSide = "left";
  session.nextBeatAtMs = session.sideDurationMs;
  session.lastTick = performance.now();

  setDotPosition(-1);
  triggerBeat("left");
  ensureNoise();
  updateAudioLevels();
  updateButtons();
  updateStatus();
}

function togglePause() {
  if (!session.active && session.mode !== "paused") return;

  if (session.mode === "paused") {
    session.mode = session.pausedFrom;
    session.lastTick = performance.now();
    if (session.mode === "running") ensureNoise();
    updateAudioLevels();
    updateButtons();
    updateStatus();
    return;
  }

  if (session.mode === "running" || session.mode === "break") {
    session.pausedFrom = session.mode;
    session.mode = "paused";
    updateAudioLevels();
    updateButtons();
    updateStatus();
  }
}

function stopSession(openGrounding = true) {
  const hadProgress = session.stimElapsedMs > 0;
  session.active = false;
  session.mode = "idle";
  session.currentRound = 0;
  session.rounds = 0;
  session.stimElapsedMs = 0;
  session.roundElapsedMs = 0;
  session.breakRemainingMs = 0;
  stopNoise();
  updateAudioLevels();
  setDotPosition(0);
  if (hadProgress) {
    saveLog(false);
    renderLogs();
  }
  if (openGrounding) openGroundingDialog();
  updateButtons();
  updateStatus();
}

function tick(now) {
  const dt = Math.max(0, now - session.lastTick);
  session.lastTick = now;

  if (session.active && session.mode === "running") {
    session.roundElapsedMs += dt;
    session.stimElapsedMs += dt;

    while (session.roundElapsedMs >= session.nextBeatAtMs) {
      session.currentSide = session.currentSide === "left" ? "right" : "left";
      triggerBeat(session.currentSide);
      session.nextBeatAtMs += session.sideDurationMs;
    }

    const sideProgress = (session.roundElapsedMs / session.sideDurationMs) % 2;
    let normalizedX;
    if (sideProgress < 1) {
      normalizedX = -1 + sideProgress * 2;
    } else {
      normalizedX = 1 - (sideProgress - 1) * 2;
    }
    setDotPosition(normalizedX);

    if (session.roundElapsedMs >= session.roundStimMs) {
      if (session.currentRound >= session.rounds) {
        completeSession();
      } else {
        session.mode = "break";
        session.breakRemainingMs = session.breakMs;
        setDotPosition(0);
        updateAudioLevels();
      }
    }
  } else if (session.active && session.mode === "break") {
    session.breakRemainingMs -= dt;
    if (session.breakRemainingMs <= 0) {
      beginRound(session.currentRound + 1);
    }
  }

  setDepthVisual(now);
  updateStatus();
  requestAnimationFrame(tick);
}

els.startSession.addEventListener("click", startSession);
els.pauseSession.addEventListener("click", togglePause);
els.stopSession.addEventListener("click", () => stopSession(true));

els.openGrounding.addEventListener("click", () => {
  if (session.active || session.mode === "paused") {
    stopSession(false);
  }
  openGroundingDialog();
});
els.closeGrounding.addEventListener("click", closeGroundingDialog);

[els.minutes, els.rounds, els.pauseSeconds, els.sweep, els.intensity].forEach((input) => {
  input.addEventListener("input", () => {
    updateControlValues();
    setDepthVisual();
  });
});

[els.safeSeated, els.safeStop, els.safeNotCrisis].forEach((input) => {
  input.addEventListener("input", updateButtons);
});

[els.masterVolume, els.soundMode, els.audioEnabled, els.hapticEnabled].forEach((input) => {
  input.addEventListener("input", () => {
    if (!audioState.ctx) return;
    if (session.active && session.mode === "running") {
      ensureNoise();
    } else if (!els.audioEnabled.checked || els.soundMode.value === "tones") {
      stopNoise();
    }
    updateAudioLevels();
  });
});

let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredPrompt = event;
  els.installBtn.hidden = false;
});

els.installBtn.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  els.installBtn.hidden = true;
});

window.addEventListener("appinstalled", () => {
  els.installBtn.hidden = true;
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // App still runs if service worker registration fails.
    });
  });
}

updateControlValues();
renderLogs();
setDotPosition(0);
setDepthVisual();
updateButtons();
updateStatus();
requestAnimationFrame(tick);
