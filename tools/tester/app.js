"use strict";

const BUTTON_DEFS = [
  { key: "A", bit: 1 << 0, pin: "D2", label: "A (Frente)" },
  { key: "B", bit: 1 << 1, pin: "D3", label: "B (Direita)" },
  { key: "C", bit: 1 << 2, pin: "D4", label: "C (Ré)" },
  { key: "D", bit: 1 << 3, pin: "D5", label: "D (Esquerda)" },
  { key: "E", bit: 1 << 4, pin: "D6", label: "E (Start)" },
  { key: "F", bit: 1 << 5, pin: "D7", label: "F (Select)" },
  { key: "K", bit: 1 << 6, pin: "D8", label: "K (Stick)" }
];

const L298N_TABLE = {
  STOP:  { label: "PARADO",   pins: { ENA: 0, IN1: 0, IN2: 0, IN3: 0, IN4: 0, ENB: 0 } },
  FWD:   { label: "FRENTE",   pins: { ENA: 1, IN1: 1, IN2: 0, IN3: 1, IN4: 0, ENB: 1 } },
  REV:   { label: "RÉ",       pins: { ENA: 1, IN1: 0, IN2: 1, IN3: 0, IN4: 1, ENB: 1 } },
  LEFT:  { label: "ESQUERDA", pins: { ENA: 1, IN1: 0, IN2: 1, IN3: 1, IN4: 0, ENB: 1 } },
  RIGHT: { label: "DIREITA",  pins: { ENA: 1, IN1: 1, IN2: 0, IN3: 0, IN4: 1, ENB: 1 } }
};

const KEYBOARD_MAP = {
  w: 1 << 0,
  d: 1 << 1,
  s: 1 << 2,
  a: 1 << 3,
  e: 1 << 4,
  f: 1 << 5,
  k: 1 << 6
};

const FILTER_ORDER = ["events", "all", "telem"];
const JOY_TRAVEL_PX = 54;

const state = {
  connected: false,
  connecting: false,
  simMode: false,
  bridgeAvailable: false,
  pioAvailable: false,
  uploading: false,
  uploadSource: null,
  connectionTransport: null,
  eventSource: null,
  boardType: null,
  port: null,
  reader: null,
  readableClosed: null,
  buttons: 0,
  joyX: 512,
  joyY: 512,
  simSeq: 0,
  lastSeq: null,
  motorCode: "STOP",
  servoAngle: 90,
  invertServoPreview: false,
  logPaused: false,
  logFilter: "events",
  logLines: [],
  verified: new Set(),
  checklistCompletedNotified: false,
  packetTimestamps: [],
  simDragging: false,
  activePointerId: null,
  pressedKeys: new Set()
};

const els = {
  bridgePortWrap: document.getElementById("bridge-port-wrap"),
  portSelect: document.getElementById("port-select"),
  btnRefreshPorts: document.getElementById("btn-refresh-ports"),
  btnConnect: document.getElementById("btn-connect"),
  btnFlash: document.getElementById("btn-flash"),
  btnSim: document.getElementById("btn-sim"),
  btnPinout: document.getElementById("btn-pinout"),
  btnFooterPinout: document.getElementById("btn-footer-pinout"),
  btnClosePinout: document.getElementById("btn-close-pinout"),
  flashDialog: document.getElementById("flash-dialog"),
  btnCloseFlash: document.getElementById("btn-close-flash"),
  flashPortSelect: document.getElementById("flash-port-select"),
  btnFlashRefresh: document.getElementById("btn-flash-refresh"),
  btnFlashTx: document.getElementById("btn-flash-tx"),
  btnFlashRx: document.getElementById("btn-flash-rx"),
  chkAutoReconnect: document.getElementById("chk-auto-reconnect"),
  flashStatus: document.getElementById("flash-status"),
  flashStatusTitle: document.getElementById("flash-status-title"),
  flashStatusDesc: document.getElementById("flash-status-desc"),
  flashOutput: document.getElementById("flash-output"),
  btnTheme: document.getElementById("btn-theme"),
  btnResetCheck: document.getElementById("btn-reset-check"),
  btnPauseLog: document.getElementById("btn-pause-log"),
  btnClearLog: document.getElementById("btn-clear-log"),
  logFilterThumb: document.getElementById("log-filter-thumb"),
  logFilterButtons: Array.from(document.querySelectorAll(".segmented-btn")),
  chkInvertServo: document.getElementById("chk-invert-servo"),
  pinoutDialog: document.getElementById("pinout-dialog"),
  stateBanner: document.getElementById("state-banner"),
  stateTitle: document.getElementById("state-title"),
  stateDesc: document.getElementById("state-desc"),
  metaBoard: document.getElementById("meta-board"),
  metaRadio: document.getElementById("meta-radio"),
  metaRate: document.getElementById("meta-rate"),
  metaSeq: document.getElementById("meta-seq"),
  modeIndicator: document.getElementById("mode-indicator"),
  shieldHint: document.getElementById("shield-hint"),
  joyPad: document.getElementById("joy-pad"),
  joyPuck: document.getElementById("joy-puck"),
  valJoyX: document.getElementById("val-joy-x"),
  valJoyY: document.getElementById("val-joy-y"),
  valMask: document.getElementById("val-mask"),
  valActiveList: document.getElementById("val-active-list"),
  valSource: document.getElementById("val-source"),
  checkSummary: document.getElementById("check-summary"),
  checkProgress: document.getElementById("check-progress"),
  checkProgressFill: document.getElementById("check-progress-fill"),
  actuatorSourceLabel: document.getElementById("actuator-source-label"),
  motorStateLabel: document.getElementById("motor-state-label"),
  servoAngleLabel: document.getElementById("servo-angle-label"),
  servoNeedle: document.getElementById("servo-needle"),
  serialOutput: document.getElementById("serial-output"),
  toastRegion: document.getElementById("toast-region"),
  pcbButtons: Array.from(document.querySelectorAll(".pcb-btn")),
  checkItems: Array.from(document.querySelectorAll(".check-item")),
  l298Cells: Array.from(document.querySelectorAll(".pin-cell"))
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function parseNumberOrDefault(raw, fallback) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function formatAxisReadout(raw) {
  const pct = Math.round(((raw - 512) / 512) * 100);
  const clampedPct = clamp(pct, -100, 100);
  const sign = clampedPct > 0 ? "+" : "";
  return raw + " (" + sign + clampedPct + "%)";
}

function showToast(message, variant) {
  if (!els.toastRegion) return;
  const toast = document.createElement("div");
  toast.className = "toast" + (variant ? " toast-" + variant : "");

  const text = document.createElement("span");
  text.textContent = message;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "toast-close";
  closeBtn.textContent = "OK";
  closeBtn.setAttribute("aria-label", "Fechar aviso");

  let timer = null;
  let remaining = 3800;
  let startedAt = Date.now();

  const dismiss = () => {
    if (timer) clearTimeout(timer);
    if (toast.classList.contains("is-leaving")) return;
    toast.classList.add("is-leaving");
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 190);
  };

  const startTimer = () => {
    startedAt = Date.now();
    timer = setTimeout(dismiss, remaining);
  };

  const pauseTimer = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(600, remaining - (Date.now() - startedAt));
  };

  closeBtn.addEventListener("click", dismiss);
  toast.addEventListener("pointerenter", pauseTimer);
  toast.addEventListener("pointerleave", startTimer);

  toast.appendChild(text);
  toast.appendChild(closeBtn);
  els.toastRegion.appendChild(toast);

  while (els.toastRegion.children.length > 3) {
    els.toastRegion.removeChild(els.toastRegion.firstChild);
  }

  startTimer();
}

function setBanner(variant, title, description) {
  els.stateBanner.className = "state-banner state-" + variant;
  els.stateTitle.textContent = title;
  els.stateDesc.textContent = description;
}

function setModeTag(variant, text) {
  els.modeIndicator.className = "status-tag tag-" + variant;
  els.modeIndicator.textContent = text;
}

function deriveMotorCode(mask) {
  if (mask & (1 << 0)) return "FWD";
  if (mask & (1 << 2)) return "REV";
  if (mask & (1 << 3)) return "LEFT";
  if (mask & (1 << 1)) return "RIGHT";
  return "STOP";
}

function deriveServoAngle(joyX, invert) {
  let angle = Math.round((clamp(joyX, 0, 1023) / 1023) * 180);
  if (invert) angle = 180 - angle;
  return clamp(angle, 0, 180);
}

function recordPacketRate() {
  const now = performance.now();
  state.packetTimestamps.push(now);
  const cutoff = now - 1000;
  while (state.packetTimestamps.length > 0 && state.packetTimestamps[0] < cutoff) {
    state.packetTimestamps.shift();
  }
  els.metaRate.textContent = state.packetTimestamps.length + " pkt/s";
}

function updateChecklist(mask, joyX, joyY) {
  for (const def of BUTTON_DEFS) {
    if (mask & def.bit) {
      state.verified.add(def.key);
    }
  }
  if (joyX < 200) state.verified.add("X_LEFT");
  if (joyX > 820) state.verified.add("X_RIGHT");
  if (joyY > 820) state.verified.add("Y_UP");
  if (joyY < 200) state.verified.add("Y_DOWN");

  for (const item of els.checkItems) {
    const id = item.dataset.check;
    const ok = state.verified.has(id);
    item.classList.toggle("is-verified", ok);
    const label = item.querySelector(".check-state");
    if (label) {
      label.textContent = ok ? "OK" : "Aguardando";
    }
  }

  const count = state.verified.size;
  els.checkSummary.textContent = count + " de 11 entradas testadas";
  if (els.checkProgress) {
    els.checkProgress.setAttribute("aria-valuenow", String(count));
  }
  if (els.checkProgressFill) {
    els.checkProgressFill.style.transform = "scaleX(" + (count / 11).toFixed(4) + ")";
  }

  if (count === 11 && !state.checklistCompletedNotified) {
    state.checklistCompletedNotified = true;
    showToast("Todas as 11 entradas do controle foram verificadas.", "ok");
  }
}

function renderShield(hasSignal) {
  for (const btn of els.pcbButtons) {
    const bit = Number(btn.dataset.bit);
    const pressed = Boolean(state.buttons & bit);
    btn.classList.toggle("is-pressed", pressed);
    btn.setAttribute("aria-pressed", pressed ? "true" : "false");
    const st = btn.querySelector(".pcb-btn-state");
    if (st) {
      st.textContent = pressed ? "ATIVO" : "Solto";
    }
  }

  // GPU translate3d restrito ao raio circular do poço do joystick.
  const nx = clamp((state.joyX - 512) / 512, -1, 1);
  const ny = clamp((512 - state.joyY) / 512, -1, 1);
  const mag = Math.hypot(nx, ny);
  const scale = mag > 1 ? 1 / mag : 1;
  const dx = (nx * scale * JOY_TRAVEL_PX).toFixed(1);
  const dy = (ny * scale * JOY_TRAVEL_PX).toFixed(1);
  els.joyPuck.style.transform = "translate3d(" + dx + "px, " + dy + "px, 0)";

  const moved = Math.abs(state.joyX - 512) > 40 || Math.abs(state.joyY - 512) > 40;
  els.joyPuck.classList.toggle("is-moved", hasSignal && moved);

  els.valJoyX.textContent = hasSignal ? formatAxisReadout(state.joyX) : "--";
  els.valJoyY.textContent = hasSignal ? formatAxisReadout(state.joyY) : "--";

  const hex = state.buttons.toString(16).toUpperCase().padStart(2, "0");
  els.valMask.textContent = "0x" + hex;

  const activeLabels = BUTTON_DEFS.filter((d) => state.buttons & d.bit).map((d) => d.label);
  els.valActiveList.textContent = activeLabels.length > 0 ? activeLabels.join(", ") : "Nenhum";
}

function renderActuators(motorCode, servoAngle, isRealRx) {
  const entry = L298N_TABLE[motorCode] || L298N_TABLE.STOP;
  els.motorStateLabel.textContent = entry.label;
  els.motorStateLabel.classList.toggle("is-active", motorCode !== "STOP");

  for (const cell of els.l298Cells) {
    const pinName = cell.dataset.l298;
    const high = entry.pins[pinName] === 1;
    cell.classList.toggle("is-high", high);
    const strong = cell.querySelector("strong");
    if (strong) {
      strong.textContent = high ? "HIGH" : "LOW";
    }
  }

  const clampedAngle = clamp(servoAngle, 0, 180);
  els.servoAngleLabel.textContent = clampedAngle + "°";
  const rotation = clampedAngle - 90;
  els.servoNeedle.style.transform = "rotate(" + rotation + "deg)";

  els.actuatorSourceLabel.textContent = isRealRx
    ? "Saída RX real reportada pela placa"
    : "Prévia baseada na lógica do RX";
}

function setLogFilter(filterValue) {
  const index = Math.max(0, FILTER_ORDER.indexOf(filterValue));
  state.logFilter = FILTER_ORDER[index];
  for (const btn of els.logFilterButtons) {
    btn.setAttribute("aria-selected", btn.dataset.filter === state.logFilter ? "true" : "false");
  }
  if (els.logFilterThumb) {
    els.logFilterThumb.style.transform = "translateX(" + index * 100 + "%)";
  }
  renderLog();
}

function appendLog(line, isTelem) {
  const entry = {
    time: new Date().toLocaleTimeString("pt-BR", { hour12: false }),
    line,
    isTelem
  };
  state.logLines.push(entry);
  if (state.logLines.length > 250) {
    state.logLines.shift();
  }
  if (!state.logPaused) {
    renderLog();
  }
}

function renderLog() {
  const filtered = state.logLines.filter((item) => {
    if (state.logFilter === "all") return true;
    if (state.logFilter === "telem") return item.isTelem;
    return !item.isTelem;
  });

  if (filtered.length === 0) {
    if (state.logLines.length === 0) {
      els.serialOutput.textContent =
        "Nenhuma linha recebida ainda. Conecte a placa USB ou ative o Modo Simulação.";
    } else {
      els.serialOutput.textContent = "Nenhuma linha corresponde ao filtro selecionado.";
    }
    return;
  }

  els.serialOutput.textContent = filtered
    .map((item) => "[" + item.time + "] " + item.line)
    .join("\n");
  els.serialOutput.scrollTop = els.serialOutput.scrollHeight;
}

function handleTelemetryLine(line) {
  const parts = line.split(",");
  if (parts[0] !== "TELEM") return false;

  // TELEM,RX,ERR,NO_RADIO
  if (parts[1] === "RX" && parts[2] === "ERR" && parts[3] === "NO_RADIO") {
    state.boardType = "RX";
    els.metaBoard.textContent = "RX (Arduino Uno)";
    els.metaRadio.textContent = "ERRO (nRF24 ausente)";
    els.valSource.textContent = "RX USB (falha RF)";
    setModeTag("err", "Erro no rádio RX");
    setBanner(
      "err",
      "Rádio nRF24L01+ não detectado no RX",
      "O firmware RX reportou falha em radio.begin(). Confira CE=D9, CSN=D8, SPI (D11-D13) e alimentação regulada de 3,3 V."
    );
    return true;
  }

  // TELEM,TX,<seq>,<hex>,<joyX>,<joyY>,<radio_ready>,<ack_ok>
  if (parts[1] === "TX" && parts.length >= 8) {
    const seq = parseNumberOrDefault(parts[2], 0);
    const mask = parseInt(parts[3], 16) || 0;
    const joyX = clamp(parseNumberOrDefault(parts[4], 512), 0, 1023);
    const joyY = clamp(parseNumberOrDefault(parts[5], 512), 0, 1023);
    const radioReady = parts[6] === "1";
    const ackOk = parts[7] === "1";

    state.boardType = "TX";
    state.buttons = mask;
    state.joyX = joyX;
    state.joyY = joyY;
    state.lastSeq = seq;
    state.motorCode = deriveMotorCode(mask);
    state.servoAngle = deriveServoAngle(joyX, state.invertServoPreview);

    els.metaBoard.textContent = "TX (Joystick Shield)";
    els.metaSeq.textContent = "#" + seq;
    els.valSource.textContent = "TX USB (real)";
    recordPacketRate();

    if (!radioReady) {
      els.metaRadio.textContent = "Ausente (Serial)";
      setModeTag("warn", "TX sem rádio RF");
      setBanner(
        "warn",
        "TX conectado em modo diagnóstico Serial (sem nRF24)",
        "A leitura dos botões e do joystick está ativa pela USB. Conecte o módulo nRF24L01+ em 3,3 V para testar o enlace sem fio."
      );
    } else if (ackOk) {
      els.metaRadio.textContent = "ACK OK";
      setModeTag("ok", "TX ativo (ACK OK)");
      setBanner(
        "ok",
        "TX conectado com enlace RF confirmado",
        "Pacotes recebendo confirmação automática (ACK) do receptor RX. Pressione cada botão para validar todas as 11 entradas."
      );
    } else {
      els.metaRadio.textContent = "Sem ACK do RX";
      setModeTag("warn", "TX ativo (Sem ACK)");
      setBanner(
        "warn",
        "TX conectado, aguardando resposta do RX",
        "Os botões da shield estão sendo lidos normalmente pela USB, mas o RX não respondeu com ACK. Ligue o RX no canal 76 se quiser validar o rádio."
      );
    }

    updateChecklist(mask, joyX, joyY);
    renderShield(true);
    renderActuators(state.motorCode, state.servoAngle, false);
    return true;
  }

  // TELEM,RX,<seq>,<hex>,<joyX>,<joyY>,<motor>,<servo_deg>,<failsafe>
  if (parts[1] === "RX" && parts.length >= 9) {
    const seq = parseNumberOrDefault(parts[2], 0);
    const mask = parseInt(parts[3], 16) || 0;
    const joyX = clamp(parseNumberOrDefault(parts[4], 512), 0, 1023);
    const joyY = clamp(parseNumberOrDefault(parts[5], 512), 0, 1023);
    const motorCode = L298N_TABLE[parts[6]] ? parts[6] : "STOP";
    const servoDeg = clamp(parseNumberOrDefault(parts[7], 90), 0, 180);
    const inFailsafe = parts[8] === "1";

    state.boardType = "RX";
    state.buttons = mask;
    state.joyX = joyX;
    state.joyY = joyY;
    state.lastSeq = seq;
    state.motorCode = motorCode;
    state.servoAngle = servoDeg;

    els.metaBoard.textContent = "RX (Receptor)";
    els.metaSeq.textContent = seq > 0 ? "#" + seq : "--";
    els.valSource.textContent = "RX USB (via RF24)";
    recordPacketRate();

    if (inFailsafe) {
      els.metaRadio.textContent = "Failsafe ativo";
      setModeTag("warn", "RX em failsafe");
      setBanner(
        "warn",
        "RX conectado, aguardando sinal do TX",
        "Sem pacotes RF há mais de 1000 ms. Tração cortada e servo centralizado em 90° por segurança."
      );
    } else {
      els.metaRadio.textContent = "Link RF ativo";
      setModeTag("ok", "RX recebendo RF");
      setBanner(
        "ok",
        "RX conectado e recebendo comandos do controle TX",
        "As leituras abaixo refletem exatamente o que chegou pelo rádio nRF24L01+ e o estado real dos atuadores."
      );
      updateChecklist(mask, joyX, joyY);
    }

    renderShield(!inFailsafe);
    renderActuators(motorCode, servoDeg, true);
    return true;
  }

  return false;
}

function processSerialLine(rawLine) {
  const line = rawLine.trim();
  if (!line) return;
  const isTelem = line.startsWith("TELEM,");
  appendLog(line, isTelem);
  if (isTelem) {
    handleTelemetryLine(line);
  }
}

function populatePortSelect(selectEl, ports, preferred) {
  if (!selectEl) return;
  selectEl.textContent = "";
  if (!Array.isArray(ports) || ports.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Nenhuma porta USB detectada";
    selectEl.appendChild(opt);
    return;
  }
  for (const p of ports) {
    const opt = document.createElement("option");
    opt.value = p.device;
    opt.textContent = p.device + " (" + p.description + ")";
    selectEl.appendChild(opt);
  }
  if (preferred && ports.some((p) => p.device === preferred)) {
    selectEl.value = preferred;
  }
}

async function detectAndRefreshPorts(silent) {
  try {
    const res = await fetch("/api/ports", { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data || !data.bridge || !data.pyserial) return false;

    state.bridgeAvailable = true;
    state.pioAvailable = Boolean(data.pio);
    els.bridgePortWrap.hidden = false;

    const previous = els.portSelect.value || (els.flashPortSelect ? els.flashPortSelect.value : "");
    populatePortSelect(els.portSelect, data.ports, previous);
    populatePortSelect(els.flashPortSelect, data.ports, els.portSelect.value);

    if (!Array.isArray(data.ports) || data.ports.length === 0) {
      if (!silent && !state.connected && !state.simMode) {
        setBanner(
          "empty",
          "Nenhuma porta USB encontrada",
          "Conecte o Arduino Uno no cabo USB e clique em Atualizar, ou ative o Modo Simulação para testar o painel."
        );
      }
      return true;
    }

    return true;
  } catch (_) {
    state.bridgeAvailable = false;
    state.pioAvailable = false;
    els.bridgePortWrap.hidden = true;
    return false;
  }
}

async function connectViaBridge() {
  const selectedPort = els.portSelect.value;
  if (!selectedPort) {
    await detectAndRefreshPorts(false);
    if (!els.portSelect.value) {
      setModeTag("err", "Sem porta USB");
      setBanner(
        "err",
        "Nenhuma porta USB selecionada",
        "Conecte o Arduino Uno no cabo USB, clique em Atualizar para listar /dev/ttyACM0 ou /dev/ttyUSB0 e tente novamente."
      );
      return;
    }
  }

  const portPath = els.portSelect.value;
  if (state.simMode) {
    setSimulationMode(false);
  }

  state.connecting = true;
  els.btnConnect.disabled = true;
  els.portSelect.disabled = true;
  els.btnRefreshPorts.disabled = true;
  els.btnConnect.textContent = "Conectando...";
  setModeTag("warn", "Conectando...");
  setBanner(
    "empty",
    "Abrindo " + portPath + " a 115200 baud",
    "Conectando pela ponte serial local e aguardando inicialização do Arduino Uno."
  );

  const url = "/api/stream?port=" + encodeURIComponent(portPath) + "&baud=115200";
  const es = new EventSource(url);
  state.eventSource = es;
  state.connectionTransport = "bridge";

  es.addEventListener("status", () => {
    state.connecting = false;
    state.connected = true;
    state.packetTimestamps = [];
    els.btnConnect.disabled = false;
    els.btnConnect.textContent = "Desconectar";
    setModeTag("warn", "Aguardando telemetria");
    setBanner(
      "empty",
      "Porta " + portPath + " aberta a 115200 baud",
      "Aguardando telemetria do Arduino Uno. Se nada aparecer em 3 segundos, confirme se o firmware tx ou rx atualizado foi gravado."
    );
  });

  es.addEventListener("line", (event) => {
    processSerialLine(event.data);
  });

  es.addEventListener("serial_error", (event) => {
    let detail = "erro na leitura serial";
    try {
      const parsed = JSON.parse(event.data);
      if (parsed && parsed.error) detail = parsed.error;
    } catch (_) {
      // Mantem mensagem padrao.
    }
    cleanupBridge();
    setModeTag("err", "Erro na porta");
    setBanner(
      "err",
      "Conexão serial interrompida",
      "A porta " + portPath + " falhou (" + detail + "). Feche o PlatformIO monitor se estiver aberto, reconecte o cabo e tente novamente."
    );
    showToast("Conexão serial interrompida em " + portPath, "err");
  });

  es.onerror = () => {
    if (!state.eventSource) return;
    const wasConnecting = state.connecting;
    cleanupBridge();
    setModeTag("err", "Falha na porta");
    setBanner(
      "err",
      wasConnecting ? "Não foi possível abrir " + portPath : "Conexão com a ponte serial encerrada",
      "Verifique se o servidor python3 tools/tester/serve.py está ativo, se o PlatformIO monitor está fechado e se seu usuário tem permissão no grupo dialout."
    );
  };
}

function cleanupBridge() {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  state.connected = false;
  state.connecting = false;
  state.connectionTransport = null;
  els.btnConnect.disabled = false;
  els.portSelect.disabled = false;
  els.btnRefreshPorts.disabled = false;
  els.btnConnect.textContent = "Conectar Arduino (USB)";
}

async function connectSerial() {
  if (state.bridgeAvailable) {
    await connectViaBridge();
    return;
  }

  if (!("serial" in navigator)) {
    setModeTag("err", "Conexão indisponível");
    setBanner(
      "err",
      "Navegador sem Web Serial e ponte local desligada",
      "Inicie o servidor local com python3 tools/tester/serve.py e acesse http://127.0.0.1:8080 (funciona em Zen, Firefox, Chrome e Edge), ou ative o Modo Simulação."
    );
    return;
  }

  if (state.simMode) {
    setSimulationMode(false);
  }

  state.connecting = true;
  els.btnConnect.disabled = true;
  els.btnConnect.textContent = "Conectando...";
  setModeTag("warn", "Conectando...");
  setBanner(
    "empty",
    "Abrindo porta serial a 115200 baud",
    "Selecione a porta USB do Arduino Uno (/dev/ttyACM0, /dev/ttyUSB0 ou COMx) na janela do navegador."
  );

  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    state.port = port;
    state.connected = true;
    state.connecting = false;
    state.connectionTransport = "webserial";
    state.packetTimestamps = [];

    els.btnConnect.disabled = false;
    els.btnConnect.textContent = "Desconectar";
    setModeTag("warn", "Aguardando telemetria");
    setBanner(
      "empty",
      "Porta aberta a 115200 baud",
      "Aguardando inicialização do Arduino Uno. Se nada aparecer em 3 segundos, verifique se o firmware tx ou rx atualizado foi gravado."
    );

    readLoop(port);
  } catch (err) {
    state.connecting = false;
    els.btnConnect.disabled = false;
    els.btnConnect.textContent = "Conectar Arduino (USB)";

    if (err && err.name === "NotFoundError") {
      setModeTag("idle", "Aguardando porta");
      setBanner(
        "empty",
        "Seleção de porta cancelada",
        "Nenhuma porta serial foi escolhida. Clique em Conectar Arduino (USB) novamente quando a placa estiver plugada."
      );
      return;
    }

    setModeTag("err", "Falha na porta");
    setBanner(
      "err",
      "Não foi possível abrir a porta serial",
      "Erro: " + (err && err.message ? err.message : String(err)) + ". Feche o PlatformIO Serial Monitor (se estiver aberto) e confirme permissão no grupo dialout no Linux."
    );
  }
}

async function readLoop(port) {
  const decoder = new TextDecoderStream();
  state.readableClosed = port.readable.pipeTo(decoder.writable);
  const reader = decoder.readable.getReader();
  state.reader = reader;

  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      buffer += value;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        processSerialLine(line);
      }
    }
  } catch (err) {
    if (state.connected) {
      setModeTag("err", "Cabo desconectado");
      setBanner(
        "err",
        "Conexão serial interrompida",
        "A comunicação foi perdida (" + (err && err.message ? err.message : "dispositivo removido") + "). Reconecte o cabo USB e clique em Conectar Arduino (USB)."
      );
    }
  } finally {
    await cleanupSerial();
  }
}

async function disconnectSerial() {
  if (state.connectionTransport === "bridge") {
    cleanupBridge();
    resetToDisconnectedView();
    return;
  }

  state.connected = false;
  if (state.reader) {
    try {
      await state.reader.cancel();
    } catch (_) {
      // Ignora erro de cancelamento se o cabo ja foi removido.
    }
  }
  await cleanupSerial();
  resetToDisconnectedView();
}

async function cleanupSerial() {
  if (state.reader) {
    try {
      state.reader.releaseLock();
    } catch (_) {
      // Leitor ja liberado.
    }
    state.reader = null;
  }
  if (state.readableClosed) {
    try {
      await state.readableClosed;
    } catch (_) {
      // Fluxo encerrado por cancelamento intencional.
    }
    state.readableClosed = null;
  }
  if (state.port) {
    try {
      await state.port.close();
    } catch (_) {
      // Porta ja fechada.
    }
    state.port = null;
  }
  state.connected = false;
  els.btnConnect.disabled = false;
  els.btnConnect.textContent = "Conectar Arduino (USB)";
}

function resetToDisconnectedView() {
  state.boardType = null;
  state.buttons = 0;
  state.joyX = 512;
  state.joyY = 512;
  state.packetTimestamps = [];
  els.metaBoard.textContent = "--";
  els.metaRadio.textContent = "--";
  els.metaRate.textContent = "--";
  els.metaSeq.textContent = "--";
  els.valSource.textContent = "Sem sinal";
  els.shieldHint.textContent = "Pressione os botões físicos na shield para confirmar a leitura em tempo real.";
  els.joyPad.classList.remove("sim-interactive");
  setModeTag("idle", "Aguardando porta");
  setBanner(
    "empty",
    "Desconectado",
    "Conecte o Arduino Uno TX (Joystick Shield) ou RX pela porta USB e clique em Conectar Arduino (USB) a 115200 baud, ou ative o Modo Simulação para validar a interface sem a placa."
  );
  renderShield(false);
  renderActuators("STOP", 90, false);
}

function emitSimulatedFrame(eventText) {
  if (!state.simMode) return;
  state.simSeq += 1;
  const hex = state.buttons.toString(16).toUpperCase().padStart(2, "0");
  const telemLine = "TELEM,SIM," + state.simSeq + "," + hex + "," + state.joyX + "," + state.joyY;
  if (eventText) {
    appendLog("[SIM] " + eventText, false);
  }
  appendLog(telemLine, true);

  els.metaBoard.textContent = "Simulação";
  els.metaRadio.textContent = "Simulado";
  els.metaSeq.textContent = "#" + state.simSeq;
  els.valSource.textContent = "Modo Simulação (sem placa)";
  recordPacketRate();

  state.motorCode = deriveMotorCode(state.buttons);
  state.servoAngle = deriveServoAngle(state.joyX, state.invertServoPreview);
  updateChecklist(state.buttons, state.joyX, state.joyY);
  renderShield(true);
  renderActuators(state.motorCode, state.servoAngle, false);
}

function setSimulationMode(enabled) {
  if (enabled && state.connected) {
    disconnectSerial();
  }
  state.simMode = enabled;
  els.btnSim.setAttribute("aria-pressed", enabled ? "true" : "false");
  els.btnSim.textContent = enabled ? "Sair da Simulação" : "Modo Simulação";

  if (enabled) {
    state.buttons = 0;
    state.joyX = 512;
    state.joyY = 512;
    els.joyPad.classList.add("sim-interactive");
    els.shieldHint.textContent =
      "Simulação ativa: clique nos botões da placa, arraste o stick ou use as teclas W/A/S/D/E/F/K e setas.";
    setModeTag("warn", "Modo Simulação");
    setBanner(
      "warn",
      "Modo Simulação ativo (dados simulados, sem placa USB)",
      "Use o mouse na placa abaixo ou as teclas W (A), D (B), S (C), A (D), E, F, K e setas direcionais para testar o reconhecimento visual."
    );
    emitSimulatedFrame("Modo Simulação iniciado");
  } else {
    state.pressedKeys.clear();
    resetToDisconnectedView();
  }
}

function updateJoyFromPointer(clientX, clientY) {
  const rect = els.joyPad.getBoundingClientRect();
  const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
  const ny = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
  state.joyX = Math.round(nx * 1023);
  state.joyY = Math.round(ny * 1023);
  emitSimulatedFrame(null);
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  els.btnTheme.setAttribute("aria-pressed", isDark ? "true" : "false");
  els.btnTheme.textContent = isDark ? "Tema Claro" : "Tema Escuro";
  try {
    localStorage.setItem("ctrl-arduino-theme", theme);
  } catch (_) {
    // Armazenamento local pode estar bloqueado em contexto file://.
  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem("ctrl-arduino-theme");
  } catch (_) {
    saved = null;
  }
  applyTheme(saved === "dark" ? "dark" : "light");
}

function setFlashStatus(variant, title, desc) {
  els.flashStatus.className = "flash-status state-" + variant;
  els.flashStatusTitle.textContent = title;
  els.flashStatusDesc.textContent = desc;
}

function setFlashBusy(busy) {
  state.uploading = busy;
  els.btnFlashTx.disabled = busy;
  els.btnFlashRx.disabled = busy;
  els.btnFlashRefresh.disabled = busy;
  els.flashPortSelect.disabled = busy;
  els.btnCloseFlash.disabled = busy;
}

async function openFlashModal(triggerEl) {
  els.flashDialog.dataset.returnFocus = triggerEl ? triggerEl.id : "";
  await detectAndRefreshPorts(true);

  if (!state.bridgeAvailable) {
    setFlashStatus(
      "err",
      "Servidor local não detectado",
      "A gravação pela interface exige iniciar python3 tools/tester/serve.py e abrir http://127.0.0.1:8080."
    );
    els.btnFlashTx.disabled = true;
    els.btnFlashRx.disabled = true;
  } else if (!state.pioAvailable) {
    setFlashStatus(
      "err",
      "PlatformIO (pio) não encontrado",
      "Instale o PlatformIO Core (pio) ou adicione ~/.platformio/penv/bin ao PATH e reinicie o servidor."
    );
    els.btnFlashTx.disabled = true;
    els.btnFlashRx.disabled = true;
  } else if (!state.uploading) {
    els.btnFlashTx.disabled = false;
    els.btnFlashRx.disabled = false;
    setFlashStatus(
      "empty",
      "Pronto para gravar",
      "Selecione a porta USB do Arduino Uno e escolha se deseja enviar o código do Controle (TX) ou do Receptor (RX)."
    );
  }

  if (typeof els.flashDialog.showModal === "function") {
    els.flashDialog.showModal();
  } else {
    els.flashDialog.setAttribute("open", "");
  }
  els.btnCloseFlash.focus();
}

function closeFlashModal() {
  if (state.uploading) return;
  if (typeof els.flashDialog.close === "function" && els.flashDialog.open) {
    els.flashDialog.close();
  } else {
    els.flashDialog.removeAttribute("open");
  }
  const triggerId = els.flashDialog.dataset.returnFocus;
  const trigger = triggerId ? document.getElementById(triggerId) : els.btnFlash;
  if (trigger) trigger.focus();
}

async function startFirmwareUpload(envName) {
  if (state.uploading) return;
  const portPath = els.flashPortSelect.value || els.portSelect.value;
  if (!portPath) {
    setFlashStatus(
      "err",
      "Nenhuma porta USB selecionada",
      "Conecte o Arduino Uno no cabo USB, clique em Atualizar portas e tente novamente."
    );
    return;
  }

  const label = envName === "tx" ? "Controle (TX)" : "Receptor (RX)";
  els.portSelect.value = portPath;

  if (state.connected) {
    await disconnectSerial();
  }
  if (state.simMode) {
    setSimulationMode(false);
  }

  setFlashBusy(true);
  els.flashOutput.textContent = "Iniciando PlatformIO: pio run -e " + envName + " -t upload --upload-port " + portPath + "\n";
  setFlashStatus(
    "warn",
    "Gravando " + label + " em " + portPath + "...",
    "Compilando e enviando o firmware para o Arduino Uno. Não desconecte o cabo USB."
  );

  const url =
    "/api/upload?env=" +
    encodeURIComponent(envName) +
    "&port=" +
    encodeURIComponent(portPath);
  const es = new EventSource(url);
  state.uploadSource = es;

  const appendFlashLine = (line) => {
    els.flashOutput.textContent += line + "\n";
    els.flashOutput.scrollTop = els.flashOutput.scrollHeight;
  };

  es.addEventListener("log", (event) => {
    appendFlashLine(event.data);
  });

  es.addEventListener("done", (event) => {
    es.close();
    state.uploadSource = null;
    setFlashBusy(false);

    let payload = { ok: false, code: 1 };
    try {
      payload = JSON.parse(event.data);
    } catch (_) {
      // Mantem falha padrao se JSON vier truncado.
    }

    if (payload.ok) {
      setFlashStatus(
        "ok",
        "Firmware " + label + " gravado com sucesso em " + portPath,
        "O Arduino Uno foi reiniciado com o novo código."
      );
      appendLog("[UPLOAD] Firmware " + envName.toUpperCase() + " gravado com sucesso em " + portPath, false);
      showToast("Firmware " + label + " gravado em " + portPath, "ok");

      if (els.chkAutoReconnect.checked) {
        closeFlashModal();
        setTimeout(() => {
          connectViaBridge();
        }, 600);
      }
    } else {
      setFlashStatus(
        "err",
        "Falha ao gravar " + label + " (código " + payload.code + ")",
        "Confira o log abaixo. Verifique se o cabo USB suporta dados, se o Uno está bem encaixado e se nenhuma outra janela usa a porta."
      );
      showToast("Falha ao gravar " + label, "err");
    }
  });

  es.addEventListener("upload_error", (event) => {
    es.close();
    state.uploadSource = null;
    setFlashBusy(false);
    let detail = "erro ao executar PlatformIO";
    try {
      const parsed = JSON.parse(event.data);
      if (parsed && parsed.error) detail = parsed.error;
    } catch (_) {
      // Mantem mensagem padrao.
    }
    setFlashStatus("err", "Erro durante a gravação", detail);
    showToast("Erro na gravação: " + detail, "err");
  });

  es.onerror = () => {
    if (!state.uploadSource) return;
    es.close();
    state.uploadSource = null;
    setFlashBusy(false);
    setFlashStatus(
      "err",
      "Conexão com o servidor de gravação interrompida",
      "Verifique se python3 tools/tester/serve.py está em execução e se a porta " + portPath + " continua conectada."
    );
  };
}

function openPinoutModal(triggerEl) {
  els.pinoutDialog.dataset.returnFocus = triggerEl ? triggerEl.id : "";
  if (typeof els.pinoutDialog.showModal === "function") {
    els.pinoutDialog.showModal();
  } else {
    els.pinoutDialog.setAttribute("open", "");
  }
  els.btnClosePinout.focus();
}

function closePinoutModal() {
  if (typeof els.pinoutDialog.close === "function" && els.pinoutDialog.open) {
    els.pinoutDialog.close();
  } else {
    els.pinoutDialog.removeAttribute("open");
  }
  const triggerId = els.pinoutDialog.dataset.returnFocus;
  const trigger = triggerId ? document.getElementById(triggerId) : els.btnPinout;
  if (trigger) trigger.focus();
}

function bindEvents() {
  els.btnRefreshPorts.addEventListener("click", () => {
    detectAndRefreshPorts(false);
  });

  els.btnConnect.addEventListener("click", () => {
    if (state.connected) {
      disconnectSerial();
    } else if (!state.connecting) {
      connectSerial();
    }
  });

  els.btnSim.addEventListener("click", () => {
    setSimulationMode(!state.simMode);
  });

  els.btnFlash.addEventListener("click", () => openFlashModal(els.btnFlash));
  els.btnCloseFlash.addEventListener("click", closeFlashModal);
  els.btnFlashRefresh.addEventListener("click", () => detectAndRefreshPorts(false));
  els.btnFlashTx.addEventListener("click", () => startFirmwareUpload("tx"));
  els.btnFlashRx.addEventListener("click", () => startFirmwareUpload("rx"));

  els.portSelect.addEventListener("change", () => {
    if (els.flashPortSelect) els.flashPortSelect.value = els.portSelect.value;
  });
  els.flashPortSelect.addEventListener("change", () => {
    els.portSelect.value = els.flashPortSelect.value;
  });

  els.flashDialog.addEventListener("click", (event) => {
    if (event.target === els.flashDialog) {
      closeFlashModal();
    }
  });

  els.flashDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeFlashModal();
  });

  els.btnPinout.addEventListener("click", () => openPinoutModal(els.btnPinout));
  els.btnFooterPinout.addEventListener("click", () => openPinoutModal(els.btnFooterPinout));
  els.btnClosePinout.addEventListener("click", closePinoutModal);

  els.pinoutDialog.addEventListener("click", (event) => {
    if (event.target === els.pinoutDialog) {
      closePinoutModal();
    }
  });

  els.pinoutDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closePinoutModal();
  });

  els.btnTheme.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  els.btnResetCheck.addEventListener("click", () => {
    state.verified.clear();
    state.checklistCompletedNotified = false;
    updateChecklist(0, 512, 512);
    appendLog("[BANCADA] Checklist de verificação reiniciado.", false);
    showToast("Checklist de entradas reiniciado.", "");
  });

  els.chkInvertServo.addEventListener("change", () => {
    state.invertServoPreview = els.chkInvertServo.checked;
    if (state.boardType !== "RX") {
      state.servoAngle = deriveServoAngle(state.joyX, state.invertServoPreview);
      renderActuators(state.motorCode, state.servoAngle, false);
    }
  });

  for (const btn of els.logFilterButtons) {
    btn.addEventListener("click", () => {
      setLogFilter(btn.dataset.filter);
    });
  }

  els.btnPauseLog.addEventListener("click", () => {
    state.logPaused = !state.logPaused;
    els.btnPauseLog.setAttribute("aria-pressed", state.logPaused ? "true" : "false");
    els.btnPauseLog.textContent = state.logPaused ? "Retomar log" : "Pausar log";
    if (!state.logPaused) {
      renderLog();
    }
  });

  els.btnClearLog.addEventListener("click", () => {
    state.logLines = [];
    renderLog();
  });

  // Interação direta nos botões da PCB durante o Modo Simulação
  for (const btn of els.pcbButtons) {
    const bit = Number(btn.dataset.bit);
    const key = btn.dataset.btn;

    const press = () => {
      if (!state.simMode) return;
      if (!(state.buttons & bit)) {
        state.buttons |= bit;
        emitSimulatedFrame("Botão " + key + " pressionado");
      }
    };

    const release = () => {
      if (!state.simMode) return;
      if (state.buttons & bit) {
        state.buttons &= ~bit;
        emitSimulatedFrame("Botão " + key + " liberado");
      }
    };

    btn.addEventListener("pointerdown", (e) => {
      if (state.connected) return;
      if (!state.simMode) {
        setSimulationMode(true);
      }
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      press();
    });
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        if (state.connected) return;
        e.preventDefault();
        if (!state.simMode) setSimulationMode(true);
        press();
      }
    });
    btn.addEventListener("keyup", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        release();
      }
    });
  }

  // Arrastar o stick analógico com proteção contra multi-toque (emil-design-eng)
  els.joyPad.addEventListener("pointerdown", (e) => {
    if (state.connected || state.simDragging) return;
    if (!state.simMode) {
      setSimulationMode(true);
    }
    state.simDragging = true;
    state.activePointerId = e.pointerId;
    els.joyPuck.classList.add("is-dragging");
    els.joyPad.setPointerCapture(e.pointerId);
    updateJoyFromPointer(e.clientX, e.clientY);
  });

  els.joyPad.addEventListener("pointermove", (e) => {
    if (!state.simDragging || e.pointerId !== state.activePointerId || !state.simMode) return;
    updateJoyFromPointer(e.clientX, e.clientY);
  });

  const endDrag = (e) => {
    if (!state.simDragging || (e && e.pointerId !== state.activePointerId)) return;
    state.simDragging = false;
    state.activePointerId = null;
    els.joyPuck.classList.remove("is-dragging");
    state.joyX = 512;
    state.joyY = 512;
    emitSimulatedFrame(null);
  };
  els.joyPad.addEventListener("pointerup", endDrag);
  els.joyPad.addEventListener("pointercancel", endDrag);

  // Atalhos de teclado no Modo Simulação (sem animação extra em ações de teclado)
  window.addEventListener("keydown", (e) => {
    if (!state.simMode) return;
    if (els.pinoutDialog.open || els.flashDialog.open) return;
    if (e.target && (e.target.tagName === "SELECT" || e.target.tagName === "INPUT")) return;

    const k = e.key.toLowerCase();
    if (k in KEYBOARD_MAP && !state.pressedKeys.has(k)) {
      state.pressedKeys.add(k);
      state.buttons |= KEYBOARD_MAP[k];
      emitSimulatedFrame("Tecla " + k.toUpperCase() + " pressionada");
      return;
    }

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.joyX = 60;
      emitSimulatedFrame(null);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      state.joyX = 964;
      emitSimulatedFrame(null);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.joyY = 964;
      emitSimulatedFrame(null);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      state.joyY = 60;
      emitSimulatedFrame(null);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (!state.simMode) return;
    const k = e.key.toLowerCase();
    if (k in KEYBOARD_MAP && state.pressedKeys.has(k)) {
      state.pressedKeys.delete(k);
      state.buttons &= ~KEYBOARD_MAP[k];
      emitSimulatedFrame("Tecla " + k.toUpperCase() + " liberada");
      return;
    }

    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      state.joyX = 512;
      emitSimulatedFrame(null);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      state.joyY = 512;
      emitSimulatedFrame(null);
    }
  });
}

initTheme();
bindEvents();
setLogFilter("events");
resetToDisconnectedView();
detectAndRefreshPorts(true);
