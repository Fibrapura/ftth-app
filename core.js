// ============================================================================
// FTTH STUDIO PRO v5.6.4 — CORE.JS (PARTE 1 DE 2)
// Estado global, APP_VERSION, Modo Ligero, Diseño 3 (3/3), parser estricto,
// IndexedDB v2 no destructivo (drive_dhash + upload_sigs), confirm modal, API y PIN
// ============================================================================

const DEFAULT_EXEC_URL = "https://script.google.com/macros/s/AKfycby0LaOX4M3C6gn0HlKUQwYi4yAJKuBCh_hZfiJjLZDQplyRHy430c3F70hoeGHtudCI/exec";
const EXEC_URL_REV = "v4.2";
const APP_VERSION = "5.6.4";
const INDEX_SCHEMA_VERSION = "5.6.2";

if (localStorage.getItem("ftth_exec_rev") !== EXEC_URL_REV) {
  localStorage.removeItem("ftth_script_url");
  localStorage.setItem("ftth_exec_rev", EXEC_URL_REV);
}

const PROVINCIAS_OFICIALES = ["Almería", "Murcia", "Granada"];

const PREFIJOS_OFICIALES = [
  "ANTS", "CAMH", "SISI", "VERA", "TURR", "GARR", "SJT", "VPLA", "GALL", "MOJC",
  "AGUI", "RNDA", "ALFC", "BEAS", "CNLS", "FLOR", "GJS", "HSAN", "SANJ", "ZAID"
];
window.PREFIJOS_OFICIALES = PREFIJOS_OFICIALES;

const CATALOGO_PUEBLOS_BASE = [
  { provincia: "Almería", pueblo: "Antas", prefijo: "ANTS", lat: 37.245, lng: -1.917 },
  { provincia: "Almería", pueblo: "Campo Hermoso", prefijo: "CAMH", lat: 36.939, lng: -2.133 },
  { provincia: "Almería", pueblo: "Garrucha", prefijo: "GARR", lat: 37.181, lng: -1.823 },
  { provincia: "Almería", pueblo: "Los Gallardos", prefijo: "GALL", lat: 37.167, lng: -1.939 },
  { provincia: "Almería", pueblo: "Mojácar", prefijo: "MOJC", lat: 37.141, lng: -1.851 },
  { provincia: "Almería", pueblo: "San Isidro", prefijo: "SISI", lat: 36.898, lng: -2.167 },
  { provincia: "Almería", pueblo: "San Juan de los Terreros", prefijo: "SJT", lat: 37.362, lng: -1.662 },
  { provincia: "Almería", pueblo: "Turre", prefijo: "TURR", lat: 37.152, lng: -1.894 },
  { provincia: "Almería", pueblo: "Vera Pueblo", prefijo: "VERA", lat: 37.247, lng: -1.868 },
  { provincia: "Almería", pueblo: "Vera Playa", prefijo: "VPLA", lat: 37.213, lng: -1.815 },
  { provincia: "Murcia", pueblo: "Águilas", prefijo: "AGUI", lat: 37.406, lng: -1.582 },
  { provincia: "Granada", pueblo: "Alfacar", prefijo: "ALFC", lat: 37.236, lng: -3.571 },
  { provincia: "Granada", pueblo: "Beas de Granada", prefijo: "BEAS", lat: 37.218, lng: -3.481 },
  { provincia: "Granada", pueblo: "Canales", prefijo: "CNLS", lat: 37.159, lng: -3.479 },
  { provincia: "Granada", pueblo: "El Florio", prefijo: "FLOR", lat: 37.180, lng: -3.600 },
  { provincia: "Granada", pueblo: "Güéjar Sierra", prefijo: "GJS", lat: 37.160, lng: -3.439 },
  { provincia: "Granada", pueblo: "Huétor Santillán", prefijo: "HSAN", lat: 37.214, lng: -3.517 },
  { provincia: "Granada", pueblo: "Ronda", prefijo: "RNDA", lat: 37.176, lng: -3.608 },
  { provincia: "Granada", pueblo: "San Jerónimo", prefijo: "SANJ", lat: 37.177, lng: -3.599 },
  { provincia: "Granada", pueblo: "Zaidín", prefijo: "ZAID", lat: 37.157, lng: -3.595 }
];

window.FTTH_STATE = {
  version: APP_VERSION,
  pin: localStorage.getItem("ftth_pin") || "",
  pinAdminTemp: "",
  scriptUrl: localStorage.getItem("ftth_script_url") || DEFAULT_EXEC_URL,
  tabActual: "cajas",
  liteMode: false,
  pueblosCatalogo: [...CATALOGO_PUEBLOS_BASE],
  diccionarioGps: { actualizado: null, porPueblo: {} },
  registrosDrivePorPueblo: {},
  registrosDriveFetchedAt: {},
  gpsLive: { lat: null, lng: null, acc: null, ts: 0, ok: false, highAcc: false },
  zoom: {
    lista: [],
    idx: 0,
    loadToken: 0,
    scale: 1,
    tx: 0,
    ty: 0,
    pinching: false,
    pinchStartDist: 0,
    pinchStartScale: 1,
    pinchStartMidX: 0,
    pinchStartMidY: 0,
    pinchOriginTx: 0,
    pinchOriginTy: 0,
    panning: false,
    panStartX: 0,
    panStartY: 0,
    panOriginX: 0,
    panOriginY: 0,
    swiping: false,
    swipeStartX: 0,
    swipeStartY: 0,
    swipeStartTs: 0,
    swipeDx: 0,
    snapping: false,
    snapTimer: null,
    dragging: false,
    movedDuringDrag: false,
    justDragged: false,
    tapStartX: 0,
    tapStartY: 0,
    tapOnImg: false,
    hadMultiTouch: false,
    lastTapTs: 0,
    lastTapX: 0,
    lastTapY: 0,
    lastTouchEndTs: 0,
    menuOpen: false,
    inited: false
  },
  online: navigator.onLine
};

// ==================== ⚡ MODO LIGERO ====================
function detectarDispositivoBasico() {
  try {
    const cores = Number(navigator.hardwareConcurrency || 0);
    const ram = Number(navigator.deviceMemory || 0);
    if (cores > 0 && cores <= 4) return true;
    if (ram > 0 && ram <= 3) return true;
  } catch (_) {}
  return false;
}

function aplicarModoLigero(activo, persistir = false) {
  const on = Boolean(activo);
  FTTH_STATE.liteMode = on;
  if (document.body) document.body.classList.toggle("lite-mode", on);
  const chk = document.getElementById("toggleModoLigero");
  if (chk) chk.checked = on;
  if (persistir) {
    localStorage.setItem("ftth_lite_mode", on ? "1" : "0");
  }
}

function inicializarModoLigero() {
  const saved = localStorage.getItem("ftth_lite_mode");
  if (saved === "1" || saved === "0") {
    aplicarModoLigero(saved === "1", false);
  } else {
    aplicarModoLigero(detectarDispositivoBasico(), false);
  }
  const vEl = document.getElementById("ajustesAppVersion");
  if (vEl) vEl.textContent = `FTTH Studio v${APP_VERSION}`;
}

function toggleModoLigeroUsuario(checked) {
  aplicarModoLigero(Boolean(checked), true);
  if (typeof refrescarMarcadoresMapa === "function" && FTTH_STATE.tabActual === "mapa") {
    refrescarMarcadoresMapa();
  }
  mostrarToast(checked ? "⚡ Modo ligero activado" : "Modo visual completo activado", 2000);
}

// ==================== UTILIDADES GENERALES, DISEÑO 3 (3/3) Y MODALES ====================
function normTexto(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function plural(n, singular, pluralWord) {
  const num = Number(n) || 0;
  return `${num} ${num === 1 ? singular : pluralWord}`;
}

function textoFaltanVistas(faltanArr) {
  const arr = Array.isArray(faltanArr) ? faltanArr.filter(Boolean) : [];
  if (!arr.length) return "";
  return arr.length === 1 ? `Falta ${arr[0]}` : `Faltan ${arr.join(", ")}`;
}

function esElementoConPotencia(tipo) {
  return String(tipo || "CTO").trim().toUpperCase() === "CTO";
}

function etiquetaEmplazamiento(emp) {
  const k = String(emp || "").trim().toUpperCase();
  if (k === "A") return "Arqueta";
  if (k === "F") return "Fachada";
  if (k === "R") return "Registro";
  if (k === "P") return "Poste";
  if (k === "G") return "Garaje";
  if (k === "T") return "Tejado";
  return "";
}

function construirIconoDiseno3Html(tipo, prog, opts = {}) {
  const t = String(tipo || "CTO").toUpperCase();
  const shapeClass = (t === "CTO") ? "shape-circle" : "shape-square";
  const sizeClass = opts.small ? " size-sm" : "";

  const hechas = Math.max(0, Number(prog && prog.hechas) || 0);
  const total = Math.max(1, Number(prog && prog.total) || (t === "CTO" ? 4 : 3));
  const completo = Boolean((prog && prog.completo) || hechas >= total);

  let progClass = "prog-zero";
  let progStyle = "";
  if (completo) {
    progClass = "prog-full";
  } else if (hechas > 0) {
    progClass = "prog-part";
    const deg = Math.max(24, Math.min(345, Math.round((hechas / total) * 360)));
    progStyle = ` style="--prog-deg:${deg}deg;"`;
  }

  let letra = "";
  if (t === "NODO") letra = "N";
  else if (t === "EMPALME_RD" || t === "EMPALME_RA") letra = "E";
  else if (opts.emp) {
    const eUp = String(opts.emp).trim().toUpperCase();
    if (["A", "F", "R", "P", "G", "T"].includes(eUp)) letra = eUp;
  }

  return `<span class="d3-icon${sizeClass} ${shapeClass} ${progClass}"${progStyle}><span class="d3-icon-core">${escapeHtml(letra)}</span></span>`;
}

function generarUid(prefijo) {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefijo || "id"}_${Date.now().toString(36)}_${rnd}`;
}

function abrirModalResetScroll(modalId) {
  const m = document.getElementById(modalId);
  if (!m) return null;
  window.__ftthModalOpenedAt = Date.now();
  m.style.display = "flex";
  const box = m.querySelector(".modal-box");
  if (box) box.scrollTop = 0;
  return m;
}

function cerrarModalFondoSeguro(event, modalId) {
  if (event && event.target !== event.currentTarget) return;
  if (Date.now() - (window.__ftthModalOpenedAt || 0) < 320) return;
  const m = document.getElementById(modalId);
  if (m) m.style.display = "none";
}

// ==================== MODAL DE CONFIRMACIÓN REUTILIZABLE (#confirmDialogModal) ====================
let _confirmDialogResolver = null;

function mostrarConfirmDialog(opts = {}) {
  const modal = document.getElementById("confirmDialogModal");
  if (!modal) return Promise.resolve(false);

  if (_confirmDialogResolver) {
    const prev = _confirmDialogResolver;
    _confirmDialogResolver = null;
    prev(false);
  }

  const iconEl = document.getElementById("confirmDialogIcon");
  const titEl = document.getElementById("confirmDialogTitle");
  const msgEl = document.getElementById("confirmDialogMsg");
  const btnCancel = document.getElementById("confirmDialogBtnCancel");
  const btnOk = document.getElementById("confirmDialogBtnOk");

  const tone = opts.okTone === "primary" ? "primary" : (opts.okTone === "warn" ? "warn" : "danger");
  const iconTone = opts.iconTone || (tone === "primary" ? "accent" : (tone === "warn" ? "amber" : "danger"));

  if (iconEl) {
    iconEl.className = `modal-icon-badge is-${iconTone}`;
    iconEl.textContent = opts.icon || (tone === "primary" ? "❓" : "⚠️");
  }
  if (titEl) titEl.textContent = opts.title || "¿Confirmar acción?";
  if (msgEl) {
    const msg = opts.message || "";
    msgEl.textContent = msg;
    msgEl.style.display = msg ? "block" : "none";
  }
  if (btnCancel) btnCancel.textContent = opts.cancelText || "Cancelar";
  if (btnOk) {
    btnOk.className = `btn-ui-${tone} btn-block`;
    btnOk.textContent = opts.okText || "Confirmar";
  }

  abrirModalResetScroll("confirmDialogModal");

  return new Promise(resolve => {
    _confirmDialogResolver = resolve;
  });
}

function cerrarConfirmDialog(resultado) {
  const modal = document.getElementById("confirmDialogModal");
  if (modal) modal.style.display = "none";
  const fn = _confirmDialogResolver;
  _confirmDialogResolver = null;
  if (typeof fn === "function") fn(Boolean(resultado));
}
window.mostrarConfirmDialog = mostrarConfirmDialog;
window.cerrarConfirmDialog = cerrarConfirmDialog;

let _toastTimer = null;
function mostrarToast(msg, ms = 2600) {
  const el = document.getElementById("toastBar");
  if (!el) return;
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.style.display = "none"; }, ms);
}

function vibrarCorto(ms = 24) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
}

function vibrarAlerta() {
  try { if (navigator.vibrate) navigator.vibrate([38, 65, 38]); } catch (_) {}
}

function obtenerVarCss(nombre, fallback = "") {
  try {
    const val = getComputedStyle(document.documentElement).getPropertyValue(nombre);
    return (val && val.trim()) || fallback;
  } catch (_) {
    return fallback;
  }
}

// ==================== CONVERSIÓN BINARIA / BASE64 ====================
function base64ToBytes(b64) {
  const clean = String(b64 || "").replace(/^data:[^;]+;base64,/, "");
  const bin = atob(clean);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToBase64(uint8OrBuf) {
  const bytes = uint8OrBuf instanceof Uint8Array ? uint8OrBuf : new Uint8Array(uint8OrBuf);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

async function blobToBase64(blob) {
  if (!blob) return "";
  if (typeof blob === "string") {
    return blob.replace(/^data:[^;]+;base64,/, "");
  }
  if (blob instanceof Uint8Array || blob instanceof ArrayBuffer) {
    return bytesToBase64(blob);
  }
  if (typeof blob.arrayBuffer === "function") {
    try {
      const ab = await blob.arrayBuffer();
      if (ab && ab.byteLength > 0) return bytesToBase64(ab);
    } catch (_) {}
  }
  return await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result || "").split(",")[1] || "");
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// ==================== PARSER ESTRICTO Y NOMENCLATURA CORTA SEGURA ====================
function normalizarCodigoStrict(raw) {
  if (!raw) return null;
  const limpio = String(raw)
    .toUpperCase()
    .replace(/#\s*\d{1,2}\s*-\s*\d{1,2}/g, " ");
  const padded = " " + limpio.trim() + " ";
  const pad2 = n => String(n).padStart(2, "0");

  let m = padded.match(/(?:^|[^A-Z0-9-#])(?:(?:EMPALME|EMP)(?:\s*R\.?A\.?)?[\s-]+|E[\s-]*)([A-Z]{3,4})[\s-]*(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m && PREFIJOS_OFICIALES.includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RA", codigo: `E-${m[1]}-${pad2(n2)}`, nodo: "Empalmes RA", numNodo: 1, numCaja: n2, prefijo: m[1] };
    }
  }

  m = padded.match(/(?:^|[^A-Z0-9-#])(?:(?:EMPALME|EMP)(?:\s*R\.?D\.?)?[\s-]+|E[\s-]*)(\d{1,2})(?:\s*-\s*|\s+)(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RD", codigo: `E-${pad2(n1)}-${pad2(n2)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  m = padded.match(/(?:^|[^A-Z0-9-#])CTO[\s-]*(\d{1,2})(?:\s*-\s*|\s+)(\d{1,3})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      const cStr = n2 < 100 ? pad2(n2) : String(n2);
      return { tipo: "CTO", codigo: `${pad2(n1)}-${cStr}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  m = padded.match(/(?:^|[^A-Z0-9-#])(\d{1,2})\s*-\s*(\d{1,3})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999 && (m[1].length >= 2 || m[2].length >= 2)) {
      const cStr = n2 < 100 ? pad2(n2) : String(n2);
      return { tipo: "CTO", codigo: `${pad2(n1)}-${cStr}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  m = padded.match(/(?:^|[^A-Z0-9-#])(?:NODO[\s-]*(\d{1,2})|N(?:\s*-\s*|\s+)(\d{1,2})|N(\d{2}))(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1] || m[2] || m[3]);
    if (n1 >= 1 && n1 <= 99) {
      return { tipo: "NODO", codigo: `N-${pad2(n1)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: 1, prefijo: "" };
    }
  }

  return null;
}

function etiquetaTipoElemento(tipo) {
  if (tipo === "EMPALME_RD") return "RD";
  if (tipo === "EMPALME_RA") return "RA";
  if (tipo === "NODO") return "Nodo";
  return "CTO";
}

function formatearParteCodigoCorto(tipo, codigo) {
  const cod = String(codigo || "").trim();
  if (!cod) return "";
  const tipoReal = tipo || (normalizarCodigoStrict(cod)?.tipo) || "CTO";
  const up = cod.toUpperCase();

  if (tipoReal === "EMPALME_RA") {
    const m = up.match(/^E-[A-Z]{2,5}-(\d+[A-Z0-9]*)$/);
    return m ? `E-${m[1]}` : cod;
  }
  if (tipoReal === "EMPALME_RD") {
    return up.replace(/^RD\s+/i, "");
  }
  if (tipoReal === "NODO") {
    const m = up.match(/^N-(\d+[A-Z0-9]*)$/);
    return m ? m[1] : cod.replace(/^NODO\s+/i, "");
  }
  return up.replace(/^CTO\s+/i, "");
}

function formatearCodigoVisible(tipo, codigo) {
  const cod = String(codigo || "").trim();
  const tipoReal = tipo || (normalizarCodigoStrict(cod)?.tipo) || "CTO";
  if (!cod) return `${etiquetaTipoElemento(tipoReal)} Sin código`;

  if (tipoReal === "CTO") {
    return /^CTO\s+/i.test(cod) ? cod.toUpperCase() : `CTO ${cod}`;
  }
  if (tipoReal === "EMPALME_RD") {
    const sinPref = cod.replace(/^RD\s+/i, "");
    return `RD ${sinPref}`;
  }
  if (tipoReal === "EMPALME_RA") {
    const sinPref = cod.replace(/^RA\s+/i, "");
    const m = sinPref.toUpperCase().match(/^E-[A-Z]{2,5}-(\d+[A-Z0-9]*)$/);
    if (m) return `RA E-${m[1]}`;
    return `RA ${sinPref}`;
  }
  if (tipoReal === "NODO") {
    const sinPref = cod.replace(/^NODO\s+/i, "");
    const m = sinPref.toUpperCase().match(/^N-(\d+[A-Z0-9]*)$/);
    if (m) return `Nodo ${m[1]}`;
    return `Nodo ${sinPref}`;
  }
  return cod;
}

function formatearTituloElemento(tipo, codigo) {
  return formatearCodigoVisible(tipo, codigo);
}

function textoConArticuloElemento(tipo, codigo) {
  const vis = formatearCodigoVisible(tipo, codigo);
  if (tipo === "EMPALME_RD" || tipo === "EMPALME_RA" || tipo === "NODO") {
    return `el ${vis}`;
  }
  return `la ${vis}`;
}

function textoMoverElemento(tipo) {
  if (tipo === "EMPALME_RD" || tipo === "EMPALME_RA") return "Mover a otro empalme";
  if (tipo === "NODO") return "Mover a otro Nodo";
  return "Mover a otra CTO";
}

function construirCodigoElemento(tipo, numNodo, numCaja, prefijoRA) {
  const n = String(Math.max(1, Math.min(99, Number(numNodo) || 1))).padStart(2, "0");
  if (tipo === "NODO") return `N-${n}`;
  if (tipo === "EMPALME_RD") {
    const c = String(Math.max(1, Math.min(99, Number(numCaja) || 1))).padStart(2, "0");
    return `E-${n}-${c}`;
  }
  if (tipo === "EMPALME_RA") {
    const c = String(Math.max(1, Math.min(99, Number(numCaja) || 1))).padStart(2, "0");
    const pref = PREFIJOS_OFICIALES.includes(prefijoRA) ? prefijoRA : "VPLA";
    return `E-${pref}-${c}`;
  }
  const cNum = Math.max(1, Math.min(999, Number(numCaja) || 1));
  const cStr = cNum < 100 ? String(cNum).padStart(2, "0") : String(cNum);
  return `${n}-${cStr}`;
}

// ==================== CATÁLOGO OFICIAL DE PUEBLOS ====================
function esPuebloOficial(nombre) {
  if (!nombre) return false;
  const clave = normTexto(nombre).replace(/\s+/g, "");
  return CATALOGO_PUEBLOS_BASE.some(p => normTexto(p.pueblo).replace(/\s+/g, "") === clave);
}

function obtenerPuebloOficialExacto(nombre) {
  if (!nombre) return null;
  const clave = normTexto(nombre).replace(/\s+/g, "");
  const found = CATALOGO_PUEBLOS_BASE.find(p => normTexto(p.pueblo).replace(/\s+/g, "") === clave);
  return found ? found.pueblo : null;
}

function obtenerPuebloPorPrefijo(prefijo) {
  if (!prefijo) return null;
  const up = String(prefijo).trim().toUpperCase();
  const found = CATALOGO_PUEBLOS_BASE.find(p => p.prefijo === up);
  return found ? found.pueblo : null;
}

function resolverPuebloOficialPorCoordenadas(lat, lng, pistaTexto = "") {
  const pista = normTexto(pistaTexto);
  let candidatos = CATALOGO_PUEBLOS_BASE;

  if (pista.includes("almeria")) {
    candidatos = CATALOGO_PUEBLOS_BASE.filter(p => p.provincia === "Almería");
  } else if (pista.includes("granada")) {
    candidatos = CATALOGO_PUEBLOS_BASE.filter(p => p.provincia === "Granada");
  } else if (pista.includes("murcia") || pista.includes("aguilas")) {
    candidatos = CATALOGO_PUEBLOS_BASE.filter(p => p.provincia === "Murcia");
  }

  if (typeof lat !== "number" || typeof lng !== "number" || isNaN(lat) || isNaN(lng)) {
    return candidatos[0] ? candidatos[0].pueblo : "Vera Pueblo";
  }

  let mejor = null;
  let minD = Infinity;
  candidatos.forEach(p => {
    if (typeof p.lat === "number" && typeof p.lng === "number") {
      const d = distanciaMetros(lat, lng, p.lat, p.lng);
      if (d < minD) { minD = d; mejor = p.pueblo; }
    }
  });
  return mejor || (candidatos[0] ? candidatos[0].pueblo : "Vera Pueblo");
}

function resolverPuebloDePuntoDxf(clavePueblo, codigo, pt) {
  const exacto = obtenerPuebloOficialExacto(clavePueblo);
  if (exacto) return exacto;

  const info = normalizarCodigoStrict(codigo);
  if (info && info.prefijo) {
    const porPref = obtenerPuebloPorPrefijo(info.prefijo);
    if (porPref) return porPref;
  }

  if (pt && pt.layer) {
    const lNorm = normTexto(pt.layer);
    const ordenados = [...CATALOGO_PUEBLOS_BASE].sort((a, b) => b.pueblo.length - a.pueblo.length);
    for (const p of ordenados) {
      if (lNorm.includes(normTexto(p.pueblo))) return p.pueblo;
      if (p.prefijo && new RegExp(`\\b${normTexto(p.prefijo)}\\b`).test(lNorm)) return p.pueblo;
    }
  }

  return resolverPuebloOficialPorCoordenadas(pt ? pt.lat : null, pt ? pt.lng : null, clavePueblo);
}

function obtenerPrefijoDePueblo(nombrePueblo) {
  const target = normTexto(nombrePueblo).replace(/\s+/g, "");
  const found = CATALOGO_PUEBLOS_BASE.find(p => normTexto(p.pueblo).replace(/\s+/g, "") === target && p.prefijo);
  return found ? found.prefijo : "VPLA";
}

function obtenerProvinciaDePueblo(nombrePueblo) {
  const target = normTexto(nombrePueblo).replace(/\s+/g, "");
  const found = CATALOGO_PUEBLOS_BASE.find(p => normTexto(p.pueblo).replace(/\s+/g, "") === target);
  return found && found.provincia ? found.provincia : "Almería";
}

function fusionarPueblosEnCatalogo() {
  FTTH_STATE.pueblosCatalogo = [...CATALOGO_PUEBLOS_BASE];
}

// ==================== INDEXEDDB v2 (NO DESTRUCTIVO) + LRU DRIVE + dHash + FIRMAS ====================
const IDB_NAME = "FTTH_STUDIO_DB_V3";
const IDB_VERSION = 2;
const DRIVE_THUMBS_LRU_MAX = 300;
const DRIVE_DHASH_LRU_MAX = 1500;
const UPLOAD_SIGS_TTL_MS = 30 * 24 * 3600 * 1000;

let _idbPromise = null;
let _driveThumbsPurgeTimer = null;
let _driveDHashPurgeTimer = null;

function idbInit() {
  if (_idbPromise) return _idbPromise;
  _idbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      if (!db.objectStoreNames.contains("drive_thumbs")) db.createObjectStore("drive_thumbs");
      if (!db.objectStoreNames.contains("drive_dhash")) db.createObjectStore("drive_dhash");
      if (!db.objectStoreNames.contains("upload_sigs")) db.createObjectStore("upload_sigs");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _idbPromise;
}

async function idbGet(storeName, key) {
  try {
    const db = await idbInit();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (_) {
    return null;
  }
}

async function idbSet(storeName, key, value) {
  try {
    const db = await idbInit();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {
    return false;
  }
}

async function idbDelete(storeName, key) {
  try {
    const db = await idbInit();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {
    return false;
  }
}

async function idbSaveImageBlob(blobId, bytesOrBlob, mimeType = "image/jpeg") {
  if (!blobId || !bytesOrBlob) return false;
  let bytes = null;
  if (bytesOrBlob instanceof Uint8Array) {
    bytes = bytesOrBlob;
  } else if (bytesOrBlob instanceof ArrayBuffer) {
    bytes = new Uint8Array(bytesOrBlob);
  } else if (typeof bytesOrBlob === "string") {
    bytes = base64ToBytes(bytesOrBlob);
  } else if (typeof bytesOrBlob.arrayBuffer === "function") {
    try {
      bytes = new Uint8Array(await bytesOrBlob.arrayBuffer());
    } catch (_) {
      const b64 = await blobToBase64(bytesOrBlob);
      bytes = base64ToBytes(b64);
    }
  } else {
    const b64 = await blobToBase64(bytesOrBlob);
    bytes = base64ToBytes(b64);
  }
  if (!bytes || bytes.byteLength === 0) return false;
  return await idbSet("blobs", blobId, {
    __ftthImg: 1,
    type: mimeType || "image/jpeg",
    data: bytes
  });
}

async function idbGetImageBlob(blobId) {
  if (!blobId) return null;
  const raw = await idbGet("blobs", blobId);
  if (!raw) return null;
  if (raw instanceof Blob) return raw.size > 0 ? raw : null;
  if (raw && raw.__ftthImg && raw.data) {
    const bytes = raw.data instanceof Uint8Array ? raw.data : new Uint8Array(raw.data);
    return bytes.byteLength > 0 ? new Blob([bytes], { type: raw.type || "image/jpeg" }) : null;
  }
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    const b = new Blob([raw], { type: "image/jpeg" });
    return b.size > 0 ? b : null;
  }
  if (typeof raw === "string" && raw.length > 50) {
    const bytes = base64ToBytes(raw);
    return bytes.byteLength > 0 ? new Blob([bytes], { type: "image/jpeg" }) : null;
  }
  return null;
}

async function idbGetImageBase64(blobId) {
  if (!blobId) return "";
  const raw = await idbGet("blobs", blobId);
  if (!raw) return "";
  if (raw && raw.__ftthImg && raw.data) {
    const bytes = raw.data instanceof Uint8Array ? raw.data : new Uint8Array(raw.data);
    return bytes.byteLength > 0 ? bytesToBase64(bytes) : "";
  }
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    return bytesToBase64(raw);
  }
  if (typeof raw === "string") {
    return raw.replace(/^data:[^;]+;base64,/, "");
  }
  if (raw instanceof Blob) {
    return await blobToBase64(raw);
  }
  return "";
}

async function idbGetDriveThumbLRU(fileId) {
  const val = await idbGet("drive_thumbs", fileId);
  if (!val) return "";
  const now = Date.now();
  if (typeof val === "string") {
    idbSet("drive_thumbs", fileId, { data: val, ts: now });
    return val;
  }
  if (val && typeof val.data === "string") {
    if (!val.ts || (now - val.ts) > 60000) {
      idbSet("drive_thumbs", fileId, { data: val.data, ts: now });
    }
    return val.data;
  }
  return "";
}

function idbProgramarPurgaDriveThumbs(maxItems = DRIVE_THUMBS_LRU_MAX) {
  clearTimeout(_driveThumbsPurgeTimer);
  _driveThumbsPurgeTimer = setTimeout(() => {
    idbPurgarStoreLRUSiExcede("drive_thumbs", maxItems);
  }, 2500);
}

async function idbSetDriveThumbLRU(fileId, base64Data) {
  if (!fileId || !base64Data) return;
  await idbSet("drive_thumbs", fileId, { data: base64Data, ts: Date.now() });
  idbProgramarPurgaDriveThumbs(DRIVE_THUMBS_LRU_MAX);
}

async function idbGetDriveDHash(fileId) {
  if (!fileId) return "";
  const val = await idbGet("drive_dhash", fileId);
  if (!val) return "";
  if (typeof val === "string") return /^[0-9a-f]{16}$/i.test(val) ? val.toLowerCase() : "";
  if (val && typeof val.dHash === "string" && /^[0-9a-f]{16}$/i.test(val.dHash)) {
    return val.dHash.toLowerCase();
  }
  return "";
}

async function idbSetDriveDHash(fileId, dHash) {
  const h = String(dHash || "").trim().toLowerCase();
  if (!fileId || !/^[0-9a-f]{16}$/.test(h)) return;
  await idbSet("drive_dhash", fileId, { dHash: h, ts: Date.now() });
  clearTimeout(_driveDHashPurgeTimer);
  _driveDHashPurgeTimer = setTimeout(() => {
    idbPurgarStoreLRUSiExcede("drive_dhash", DRIVE_DHASH_LRU_MAX);
  }, 3000);
}

async function idbGuardarFirmaUploadReciente(pueblo, codigo, vista, sigObj) {
  if (!pueblo || !codigo || !sigObj) return;
  const key = `${normTexto(pueblo)}|${String(codigo).trim().toUpperCase()}`;
  const prev = await idbGet("upload_sigs", key);
  const now = Date.now();
  const arr = Array.isArray(prev) ? prev.filter(x => x && (now - (x.ts || 0)) <= UPLOAD_SIGS_TTL_MS) : [];
  const entry = {
    vista: normTexto(vista || ""),
    fileSize: Number(sigObj.fileSize || 0),
    dateMs: Number(sigObj.dateMs || 0),
    fileName: normTexto(sigObj.fileName || ""),
    dHash: String(sigObj.dHash || "").trim().toLowerCase(),
    ts: now
  };
  if (!entry.dHash && !(entry.fileSize > 0 && entry.dateMs > 0)) return;
  arr.unshift(entry);
  await idbSet("upload_sigs", key, arr.slice(0, 30));
}

async function idbBuscarFirmaUploadReciente(pueblo, codigo, vista, foto) {
  if (!pueblo || !codigo || !foto) return false;
  const key = `${normTexto(pueblo)}|${String(codigo).trim().toUpperCase()}`;
  const prev = await idbGet("upload_sigs", key);
  if (!Array.isArray(prev) || prev.length === 0) return false;

  const now = Date.now();
  const vNorm = normTexto(vista || "");
  const fSize = Number(foto.fileSize || 0);
  const fDate = Number(foto.dateMs || 0);
  const fHash = String(foto.dHash || "").trim().toLowerCase();

  for (let i = 0; i < prev.length; i++) {
    const it = prev[i];
    if (!it || (now - (it.ts || 0)) > UPLOAD_SIGS_TTL_MS) continue;
    if (vNorm && it.vista && it.vista !== vNorm) continue;

    if (fSize > 0 && it.fileSize === fSize && fDate > 0 && it.dateMs > 0 && Math.abs(fDate - it.dateMs) <= 3000) {
      return true;
    }
    if (fHash && it.dHash && typeof distanciaHammingDHash === "function" && distanciaHammingDHash(fHash, it.dHash) <= 6) {
      return true;
    }
  }
  return false;
}

async function idbPurgarStoreLRUSiExcede(storeName, maxItems) {
  try {
    const db = await idbInit();
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const entries = [];
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = e => {
      const cur = e.target.result;
      if (cur) {
        const v = cur.value;
        const ts = (v && typeof v === "object" && typeof v.ts === "number") ? v.ts : 0;
        entries.push({ key: cur.key, ts });
        cur.continue();
      } else if (entries.length > maxItems) {
        entries.sort((a, b) => a.ts - b.ts);
        const sobran = entries.length - maxItems;
        for (let i = 0; i < sobran; i++) store.delete(entries[i].key);
      }
    };
  } catch (_) {}
}

async function idbLimpiarBlobsHuerfanos(idsActivosSet) {
  try {
    const db = await idbInit();
    const tx = db.transaction("blobs", "readwrite");
    const store = tx.objectStore("blobs");
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      (keysReq.result || []).forEach(k => {
        if (!idsActivosSet.has(k)) store.delete(k);
      });
    };
  } catch (_) {}
}

async function idbPurgarRawBlobsHuerfanos(rawActivosSet) {
  try {
    const db = await idbInit();
    const tx = db.transaction("blobs", "readwrite");
    const store = tx.objectStore("blobs");
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      (keysReq.result || []).forEach(k => {
        if (String(k).startsWith("raw_") && (!rawActivosSet || !rawActivosSet.has(k))) {
          store.delete(k);
        }
      });
    };
  } catch (_) {}
}

// ==================== COMUNICACIÓN SEGURA CON CÓDIGO.GS ====================
function getExecUrl() {
  return (FTTH_STATE.scriptUrl || DEFAULT_EXEC_URL).trim();
}

function interpretarRespuestaAppsScript(resp, textBody) {
  const trimmed = String(textBody || "").trim();
  if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html") || trimmed.includes("accounts.google.com")) {
    throw new Error("Permisos Apps Script: revisa despliegue 'Cualquier persona'.");
  }
  let data;
  try {
    data = JSON.parse(trimmed);
  } catch (_) {
    throw new Error(`HTTP ${resp.status}: Respuesta inesperada (${trimmed.slice(0, 75)})`);
  }
  if (data && data.error === "PIN_INVALIDO") {
    throw new Error("PIN_INVALIDO");
  }
  return data;
}

async function fetchConFallback(urlStr, options) {
  try {
    return await fetch(urlStr, { ...options, credentials: "omit", redirect: "follow", cache: "no-store" });
  } catch (err1) {
    if (err1 && err1.name === "AbortError") throw err1;
    return await fetch(urlStr, { ...options, redirect: "follow", cache: "no-store" });
  }
}

async function apiGet(paramsObj, timeoutMs = 25000) {
  const url = new URL(getExecUrl());
  const params = { ...paramsObj, pin: paramsObj.pin !== undefined ? paramsObj.pin : FTTH_STATE.pin };
  Object.keys(params).forEach(k => {
    if (params[k] !== undefined && params[k] !== null) url.searchParams.set(k, String(params[k]));
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchConFallback(url.toString(), { method: "GET", signal: ctrl.signal });
    const text = await resp.text();
    return interpretarRespuestaAppsScript(resp, text);
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Tiempo de espera agotado");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function apiPost(payloadObj, timeoutMs = 55000) {
  const body = JSON.stringify({ ...payloadObj, pin: payloadObj.pin !== undefined ? payloadObj.pin : FTTH_STATE.pin });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchConFallback(getExecUrl(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: body,
      signal: ctrl.signal
    });
    const text = await resp.text();
    return interpretarRespuestaAppsScript(resp, text);
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Tiempo de espera agotado");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// ==================== PIN EQUIPO Y PUERTA DESARROLLADOR ====================
function actualizarBadgeConexion(texto, ok) {
  const el = document.getElementById("badgeEstadoConexion");
  const dot = document.getElementById("dotEstadoConexion");
  if (dot) dot.classList.toggle("is-offline", !ok);
  if (el) {
    el.textContent = ok ? "Ajustes" : (texto || "Sin red");
    el.classList.toggle("ds-amber", !ok);
    el.classList.toggle("ds-soft", Boolean(ok));
  }
}

function mostrarModalPin(msgError) {
  const errEl = document.getElementById("pinErrorMsg");
  if (errEl) {
    errEl.style.display = msgError ? "block" : "none";
    errEl.textContent = msgError || "";
  }
  abrirModalResetScroll("pinModal");
  setTimeout(() => { document.getElementById("pinInput")?.focus(); }, 100);
}

async function enviarPinDesbloqueo() {
  const inp = document.getElementById("pinInput");
  const errEl = document.getElementById("pinErrorMsg");
  const btn = document.getElementById("btnDesbloquearPin");
  const pinVal = String(inp ? inp.value : "").trim();

  if (!pinVal) {
    errEl.textContent = "Introduce el PIN.";
    errEl.style.display = "block";
    return;
  }

  errEl.style.display = "none";
  btn.disabled = true;
  btn.textContent = "⏳ Conectando...";

  try {
    const res = await apiGet({ action: "desbloquear", pin: pinVal }, 18000);
    if (!res || !res.ok) throw new Error(res?.mensaje || "PIN incorrecto.");

    FTTH_STATE.pin = pinVal;
    localStorage.setItem("ftth_pin", pinVal);
    fusionarPueblosEnCatalogo();

    document.getElementById("pinModal").style.display = "none";
    actualizarBadgeConexion("Ajustes", true);
    if (typeof window.onAppDesbloqueada === "function") window.onAppDesbloqueada(res);
  } catch (err) {
    let msg = err.message || "Error de conexión.";
    if (msg === "PIN_INVALIDO") msg = "PIN incorrecto.";
    else if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("Load failed")) {
      msg = "Red bloqueada (" + msg + ").";
    }
    errEl.textContent = msg;
    errEl.style.display = "block";
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar";
  }
}

function cerrarSesionPin() {
  FTTH_STATE.pin = "";
  FTTH_STATE.pinAdminTemp = "";
  localStorage.removeItem("ftth_pin");
  document.getElementById("ajustesModal").style.display = "none";
  document.getElementById("pinAdminModal").style.display = "none";
  const inp = document.getElementById("pinInput");
  if (inp) inp.value = "";
  mostrarModalPin("");
}

function mostrarGatePinDesarrollador() {
  const btnShow = document.getElementById("btnMostrarPinDev");
  const gateBox = document.getElementById("devPinGateBox");
  const inp = document.getElementById("pinAdminInput");
  const errEl = document.getElementById("pinAdminErrorMsg");
  if (btnShow) btnShow.style.display = "none";
  if (gateBox) gateBox.style.display = "block";
  if (errEl) { errEl.style.display = "none"; errEl.textContent = ""; }
  if (inp) {
    inp.value = "";
    setTimeout(() => inp.focus(), 60);
  }
}

function ocultarGatePinDesarrollador() {
  const btnShow = document.getElementById("btnMostrarPinDev");
  const gateBox = document.getElementById("devPinGateBox");
  const inp = document.getElementById("pinAdminInput");
  const errEl = document.getElementById("pinAdminErrorMsg");
  if (gateBox) gateBox.style.display = "none";
  if (btnShow) btnShow.style.display = "flex";
  if (inp) inp.value = "";
  if (errEl) { errEl.style.display = "none"; errEl.textContent = ""; }
}

function abrirGateAjustes() {
  FTTH_STATE.pinAdminTemp = "";
  ocultarGatePinDesarrollador();
  const chk = document.getElementById("toggleModoLigero");
  if (chk) chk.checked = Boolean(FTTH_STATE.liteMode);
  const vEl = document.getElementById("ajustesAppVersion");
  if (vEl) vEl.textContent = `FTTH Studio v${APP_VERSION}`;
  abrirModalResetScroll("pinAdminModal");
}

async function validarPinDesarrollador() {
  const inp = document.getElementById("pinAdminInput");
  const errEl = document.getElementById("pinAdminErrorMsg");
  const btn = document.getElementById("btnEntrarAdmin");
  const pinAdmin = String(inp ? inp.value : "").trim();

  if (!pinAdmin) {
    errEl.textContent = "Introduce el PIN.";
    errEl.style.display = "block";
    return;
  }

  errEl.style.display = "none";
  btn.disabled = true;
  btn.textContent = "⏳ Validando...";

  try {
    const res = await apiPost({ action: "validarAdmin", pinAdmin: pinAdmin }, 15000);
    if (!res || !res.ok) {
      errEl.textContent = "PIN incorrecto.";
      errEl.style.display = "block";
      return;
    }

    FTTH_STATE.pinAdminTemp = pinAdmin;
    document.getElementById("pinAdminModal").style.display = "none";
    ocultarGatePinDesarrollador();
    document.getElementById("scriptUrlInput").value = getExecUrl();
    if (typeof window.refrescarResumenAjustesDxf === "function") window.refrescarResumenAjustesDxf();
    abrirModalResetScroll("ajustesModal");
  } catch (err) {
    errEl.textContent = "Error: " + (err.message || "Sin conexión");
    errEl.style.display = "block";
  } finally {
    btn.disabled = false;
    btn.textContent = "Acceder";
  }
}

function guardarEndpointPersonalizado() {
  const val = String(document.getElementById("scriptUrlInput")?.value || "").trim();
  if (!val || !val.startsWith("https://script.google.com/")) {
    mostrarToast("URL /exec no válida");
    return;
  }
  FTTH_STATE.scriptUrl = val;
  localStorage.setItem("ftth_script_url", val);
  mostrarToast("URL /exec guardada");
}

async function forzarRecargaPWA(btnEl) {
  const targetBtn = btnEl || document.getElementById("btnActualizarAppAjustes");
  if (targetBtn) {
    if (targetBtn.disabled) return;
    targetBtn.disabled = true;
    const titleSpan = targetBtn.querySelector(".settings-row-title");
    if (titleSpan) titleSpan.textContent = "⏳ Actualizando app...";
  }
  mostrarToast("⏳ Actualizando app...", 2500);
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) await r.unregister();
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      for (const k of keys) await caches.delete(k);
    }
  } catch (_) {}
  window.location.reload(true);
}

// ============================================================================
// FTTH STUDIO PRO v5.6.4 — CORE.JS (PARTE 2 DE 2)
// Continuación directa de core.js (pegar inmediatamente debajo de Parte 1/2)
// EXIF 512 KB, motor dHash 64 bits (< 2 ms), compresión diferenciada,
// GPS fino, menús, visor Zoom comparador con precarga y navegación Atrás v5.6.4
// ============================================================================

const PANORAMICA_MAX_DIM = 2560;
const PANORAMICA_INIT_Q = 0.88;
const PANORAMICA_MAX_BYTES = 700 * 1024;
const ESTANDAR_MAX_DIM = 1600;
const ESTANDAR_Q = 0.79;
const GEMINI_LIGHT_DIM = 800;
const GEMINI_LIGHT_Q = 0.65;
const GEMINI_HD_DIM = 1280;
const GEMINI_HD_Q = 0.78;

// ==================== EXIF (512 KB FALLBACK + GPS + GPSHPositioningError + gpsFuente) ====================
function parsearFechaExifAscii(str) {
  const m = String(str || "").trim().match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return isNaN(d.getTime()) ? null : d.getTime();
}

async function leerExifJpegFallback(file) {
  try {
    const buf = await file.slice(0, 524288).arrayBuffer();
    const view = new DataView(buf);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xFFD8) return null;

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      if (view.getUint8(offset) !== 0xFF) break;
      while (offset < view.byteLength && view.getUint8(offset) === 0xFF) offset++;
      if (offset >= view.byteLength) break;
      const markerLow = view.getUint8(offset);
      offset++;

      if (markerLow === 0xDA || markerLow === 0xD9) break;
      if ((markerLow >= 0xD0 && markerLow <= 0xD8) || markerLow === 0x01 || markerLow === 0x00) continue;

      if (offset + 2 > view.byteLength) break;
      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > view.byteLength) break;

      if (markerLow === 0xE1 && segLen >= 16 && view.getUint32(offset + 2, false) === 0x45786966) {
        const tiffStart = offset + 8;
        const little = view.getUint16(tiffStart, false) === 0x4949;
        const firstIfd = view.getUint32(tiffStart + 4, little);
        const ifd0 = tiffStart + firstIfd;
        if (ifd0 + 2 > view.byteLength) return null;

        const leerAscii = (off, count) => {
          if (off < 0 || off + count > view.byteLength) return "";
          let out = "";
          for (let i = 0; i < count; i++) {
            const ch = view.getUint8(off + i);
            if (ch === 0) break;
            out += String.fromCharCode(ch);
          }
          return out;
        };

        const leerRacional1 = (off) => {
          if (off < 0 || off + 8 > view.byteLength) return null;
          const num = view.getUint32(off, little);
          const den = view.getUint32(off + 4, little);
          if (!den) return null;
          const v = num / den;
          return isFinite(v) && v > 0 ? v : null;
        };

        const leerRacionales3 = (off) => {
          if (off < 0 || off + 24 > view.byteLength) return null;
          const out = [];
          for (let k = 0; k < 3; k++) {
            const num = view.getUint32(off + k * 8, little);
            const den = view.getUint32(off + k * 8 + 4, little);
            out.push(den ? num / den : 0);
          }
          return out;
        };

        const entries = view.getUint16(ifd0, little);
        let gpsIfdOffset = null;
        let exifIfdOffset = null;
        let dateMs = null;

        for (let i = 0; i < entries; i++) {
          const ent = ifd0 + 2 + i * 12;
          if (ent + 12 > view.byteLength) break;
          const tag = view.getUint16(ent, little);
          if (tag === 0x8825) {
            gpsIfdOffset = tiffStart + view.getUint32(ent + 8, little);
          } else if (tag === 0x8769) {
            exifIfdOffset = tiffStart + view.getUint32(ent + 8, little);
          } else if (tag === 0x0132 && !dateMs) {
            const cnt = view.getUint32(ent + 4, little);
            const valOff = cnt > 4 ? (tiffStart + view.getUint32(ent + 8, little)) : (ent + 8);
            dateMs = parsearFechaExifAscii(leerAscii(valOff, cnt));
          }
        }

        if (exifIfdOffset && exifIfdOffset + 2 <= view.byteLength) {
          const exifEntries = view.getUint16(exifIfdOffset, little);
          for (let i = 0; i < exifEntries; i++) {
            const ent = exifIfdOffset + 2 + i * 12;
            if (ent + 12 > view.byteLength) break;
            const tag = view.getUint16(ent, little);
            if (tag === 0x9003 || tag === 0x9004) {
              const cnt = view.getUint32(ent + 4, little);
              const valOff = cnt > 4 ? (tiffStart + view.getUint32(ent + 8, little)) : (ent + 8);
              const parsed = parsearFechaExifAscii(leerAscii(valOff, cnt));
              if (parsed) {
                dateMs = parsed;
                if (tag === 0x9003) break;
              }
            }
          }
        }

        let lat = null, lng = null, gpsAcc = null;
        if (gpsIfdOffset && gpsIfdOffset + 2 <= view.byteLength) {
          const gpsEntries = view.getUint16(gpsIfdOffset, little);
          let latRef = "N", lngRef = "E", latArr = null, lngArr = null;
          for (let i = 0; i < gpsEntries; i++) {
            const ent = gpsIfdOffset + 2 + i * 12;
            if (ent + 12 > view.byteLength) break;
            const tag = view.getUint16(ent, little);
            if (tag === 1) latRef = String.fromCharCode(view.getUint8(ent + 8)).toUpperCase();
            else if (tag === 2) latArr = leerRacionales3(tiffStart + view.getUint32(ent + 8, little));
            else if (tag === 3) lngRef = String.fromCharCode(view.getUint8(ent + 8)).toUpperCase();
            else if (tag === 4) lngArr = leerRacionales3(tiffStart + view.getUint32(ent + 8, little));
            else if (tag === 0x001F) {
              gpsAcc = leerRacional1(tiffStart + view.getUint32(ent + 8, little));
            }
          }
          if (latArr && lngArr) {
            let la = latArr[0] + latArr[1] / 60 + latArr[2] / 3600;
            let lo = lngArr[0] + lngArr[1] / 60 + lngArr[2] / 3600;
            if (latRef === "S") la = -la;
            if (lngRef === "W") lo = -lo;
            if (isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (Math.abs(la) > 0.01 || Math.abs(lo) > 0.01)) {
              lat = la;
              lng = lo;
            }
          }
        }

        if (lat !== null || dateMs !== null || gpsAcc !== null) {
          return { lat, lng, gpsAcc, dateMs };
        }
      }

      offset += segLen;
    }
  } catch (_) {}
  return null;
}

async function leerExifFoto(file) {
  let lat = null, lng = null, gpsAcc = null, dateMs = null, hasCameraMeta = false, hasExifDate = false;
  try {
    if (window.exifr) {
      const meta = await window.exifr.parse(file, { gps: true, tiff: true, exif: true });
      if (meta) {
        if (typeof meta.latitude === "number" && typeof meta.longitude === "number" && !isNaN(meta.latitude) && !isNaN(meta.longitude)) {
          if (Math.abs(meta.latitude) > 0.01 || Math.abs(meta.longitude) > 0.01) {
            lat = meta.latitude;
            lng = meta.longitude;
          }
        }
        const rawErr = meta.GPSHPositioningError;
        if (typeof rawErr === "number" && isFinite(rawErr) && rawErr > 0) {
          gpsAcc = Number(rawErr.toFixed(1));
        }
        const dt = meta.DateTimeOriginal || meta.CreateDate || meta.ModifyDate;
        if (dt instanceof Date && !isNaN(dt.getTime())) {
          dateMs = dt.getTime();
          hasExifDate = true;
        }
        if (meta.Make || meta.Model || meta.ExposureTime || meta.FNumber) {
          hasCameraMeta = true;
        }
      }
    }
  } catch (_) {}

  if (lat === null || lng === null || !hasExifDate || gpsAcc === null) {
    const fb = await leerExifJpegFallback(file);
    if (fb) {
      if (lat === null && fb.lat !== null && fb.lng !== null) {
        lat = fb.lat;
        lng = fb.lng;
      }
      if (gpsAcc === null && typeof fb.gpsAcc === "number" && isFinite(fb.gpsAcc) && fb.gpsAcc > 0) {
        gpsAcc = Number(fb.gpsAcc.toFixed(1));
      }
      if (!hasExifDate && fb.dateMs) {
        dateMs = fb.dateMs;
        hasExifDate = true;
      }
    }
  }

  if (!dateMs) dateMs = file.lastModified || Date.now();
  const gpsFuente = (lat !== null && lng !== null) ? "EXIF" : "NONE";

  return {
    lat,
    lng,
    gpsAcc,
    gpsFuente,
    dateMs,
    hasExifDate,
    hasCameraMeta,
    fileName: file.name || "",
    fileSize: file.size || 0
  };
}

// ==================== MOTOR dHash 64 BITS (< 2 ms) Y DETECCIÓN DE BORROSA ====================
function calcularDHashCanvasSync(source, srcW, srcH) {
  if (!source) return "";
  try {
    const w = Number(srcW || source.naturalWidth || source.videoWidth || source.width || 0);
    const h = Number(srcH || source.naturalHeight || source.videoHeight || source.height || 0);
    if (w <= 0 || h <= 0) return "";

    const hc = document.createElement("canvas");
    hc.width = 9;
    hc.height = 8;
    const hctx = hc.getContext("2d", { willReadFrequently: true });
    hctx.drawImage(source, 0, 0, w, h, 0, 0, 9, 8);
    const hdata = hctx.getImageData(0, 0, 9, 8).data;

    let nibble = 0;
    let bitPos = 0;
    const hexChars = [];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const i1 = (y * 9 + x) * 4;
        const i2 = (y * 9 + x + 1) * 4;
        const g1 = 0.299 * hdata[i1] + 0.587 * hdata[i1 + 1] + 0.114 * hdata[i1 + 2];
        const g2 = 0.299 * hdata[i2] + 0.587 * hdata[i2 + 1] + 0.114 * hdata[i2 + 2];
        nibble = (nibble << 1) | (g1 > g2 ? 1 : 0);
        bitPos++;
        if (bitPos === 4) {
          hexChars.push(nibble.toString(16));
          nibble = 0;
          bitPos = 0;
        }
      }
    }
    return hexChars.join("");
  } catch (_) {
    return "";
  }
}

async function calcularDHashImagen(source) {
  if (!source) return "";
  try {
    if (typeof source === "string") {
      const srcStr = source.trim();
      if (!srcStr) return "";
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = srcStr;
      });
      return calcularDHashCanvasSync(img, img.naturalWidth, img.naturalHeight);
    }

    if (typeof Blob !== "undefined" && source instanceof Blob) {
      const dec = await decodificarImagen(source);
      try {
        return calcularDHashCanvasSync(dec.source, dec.width, dec.height);
      } finally {
        dec.cleanup();
      }
    }

    return calcularDHashCanvasSync(
      source,
      source.naturalWidth || source.width,
      source.naturalHeight || source.height
    );
  } catch (_) {
    return "";
  }
}

function distanciaHammingDHash(h1, h2) {
  const a = String(h1 || "").trim().toLowerCase();
  const b = String(h2 || "").trim().toLowerCase();
  if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) return 99;
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { dist += x & 1; x >>= 1; }
  }
  return dist;
}

function distanciaHammingHex(h1, h2) {
  return distanciaHammingDHash(h1, h2);
}

function analizarNitidezYHuellaCanvas(source, srcW, srcH) {
  let blurScore = 999;
  let esBorrosa = false;
  let dHash = "";
  try {
    const size = 160;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const totalPx = size * size;
    const gray = new Float32Array(totalPx);

    let sumLuma = 0;
    let sumLumaSq = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      gray[p] = g;
      sumLuma += g;
      sumLumaSq += g * g;
    }

    const meanLuma = sumLuma / totalPx;
    const stdLuma = Math.sqrt(Math.max(0, (sumLumaSq / totalPx) - (meanLuma * meanLuma)));

    let sumLap = 0;
    let sumLapSq = 0;
    let n = 0;
    for (let y = 1; y < size - 1; y++) {
      const row = y * size;
      for (let x = 1; x < size - 1; x++) {
        const idx = row + x;
        const lap = (4 * gray[idx]) - gray[idx - 1] - gray[idx + 1] - gray[idx - size] - gray[idx + size];
        sumLap += lap;
        sumLapSq += lap * lap;
        n++;
      }
    }
    const meanLap = sumLap / n;
    blurScore = Math.max(0, (sumLapSq / n) - (meanLap * meanLap));

    const escenaOscuraOLisa = meanLuma < 40 || stdLuma < 22;
    if (escenaOscuraOLisa) {
      esBorrosa = blurScore < 26;
    } else {
      const ratioContraste = blurScore / Math.max(1, stdLuma);
      esBorrosa = blurScore < 135 || (blurScore < 175 && ratioContraste < 2.8);
    }

    dHash = calcularDHashCanvasSync(source, srcW, srcH);
  } catch (_) {}
  return { blurScore, esBorrosa, dHash };
}

function aplicarFiltroCanvasSeguro(ctx, filterStr) {
  try {
    if (ctx && "filter" in ctx) ctx.filter = filterStr;
  } catch (_) {}
}

async function decodificarImagen(fileOrBlob) {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(fileOrBlob);
      return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close() };
    } catch (_) {}
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, cleanup: () => URL.revokeObjectURL(url) });
    img.onerror = e => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function codificarCanvasJpegConTecho(canvas, qualityInit, maxBytes) {
  const pasos = maxBytes > 0
    ? [qualityInit, Math.max(0.62, qualityInit - 0.06), Math.max(0.58, qualityInit - 0.12), Math.max(0.52, qualityInit - 0.18), 0.48]
    : [qualityInit];

  let bestBytes = null;
  let bestB64 = "";
  let qUsada = qualityInit;

  for (let i = 0; i < pasos.length; i++) {
    const q = Number(pasos[i].toFixed(2));
    const dataUrl = canvas.toDataURL("image/jpeg", q);
    const b64 = dataUrl.split(",")[1] || "";
    const bytes = base64ToBytes(b64);
    bestBytes = bytes;
    bestB64 = b64;
    qUsada = q;
    if (!maxBytes || bytes.byteLength <= maxBytes) break;
  }

  return {
    bytes: bestBytes,
    base64: bestB64,
    blob: new Blob([bestBytes], { type: "image/jpeg" }),
    quality: qUsada
  };
}

function renderizarCanvasEscalado(source, srcW, srcH, maxDim, mejorarContraste = false) {
  const maxSrc = Math.max(srcW, srcH) || 1;
  const ratio = Math.min(1, maxDim / maxSrc);
  const w = Math.max(1, Math.round(srcW * ratio));
  const h = Math.max(1, Math.round(srcH * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (mejorarContraste) aplicarFiltroCanvasSeguro(ctx, "contrast(1.14) saturate(1.05)");
  ctx.drawImage(source, 0, 0, w, h);
  return { canvas, width: w, height: h };
}

async function comprimirPerfilFinal(fileOrBlob, vista) {
  const esPano = normTexto(vista || "").includes("panoram");
  const maxDim = esPano ? PANORAMICA_MAX_DIM : ESTANDAR_MAX_DIM;
  const qInit = esPano ? PANORAMICA_INIT_Q : ESTANDAR_Q;
  const techoBytes = esPano ? PANORAMICA_MAX_BYTES : 0;

  const dec = await decodificarImagen(fileOrBlob);
  try {
    const { canvas, width, height } = renderizarCanvasEscalado(dec.source, dec.width, dec.height, maxDim, false);
    const enc = codificarCanvasJpegConTecho(canvas, qInit, techoBytes);
    return {
      blob: enc.blob,
      bytes: enc.bytes,
      base64: enc.base64,
      width,
      height,
      perfil: esPano ? "PANORAMICA" : "ESTANDAR"
    };
  } finally {
    dec.cleanup();
  }
}

async function comprimirParaGemini(fileOrBlob, esAltaPrecision = false) {
  const maxDim = esAltaPrecision ? GEMINI_HD_DIM : GEMINI_LIGHT_DIM;
  const q = esAltaPrecision ? GEMINI_HD_Q : GEMINI_LIGHT_Q;
  const dec = await decodificarImagen(fileOrBlob);
  try {
    const { canvas, width, height } = renderizarCanvasEscalado(dec.source, dec.width, dec.height, maxDim, true);
    const dataUrl = canvas.toDataURL("image/jpeg", q);
    const base64 = dataUrl.split(",")[1] || "";
    return { base64, width, height };
  } finally {
    dec.cleanup();
  }
}

async function prepararImagenEntrada(fileOrBlob, vistaFija = "") {
  const dec = await decodificarImagen(fileOrBlob);
  try {
    const esVistaFija = Boolean(vistaFija);
    const esPanoFija = esVistaFija && normTexto(vistaFija).includes("panoram");
    const esPotFija = esVistaFija && normTexto(vistaFija).includes("potencia");

    const analisis = analizarNitidezYHuellaCanvas(dec.source, dec.width, dec.height);

    let ocrBase64 = "";
    if (!esPanoFija) {
      const oDim = esPotFija ? GEMINI_HD_DIM : GEMINI_LIGHT_DIM;
      const oQ = esPotFija ? GEMINI_HD_Q : GEMINI_LIGHT_Q;
      const cOcr = renderizarCanvasEscalado(dec.source, dec.width, dec.height, oDim, true);
      ocrBase64 = cOcr.canvas.toDataURL("image/jpeg", oQ).split(",")[1] || "";
    }

    if (esVistaFija) {
      const maxDim = esPanoFija ? PANORAMICA_MAX_DIM : ESTANDAR_MAX_DIM;
      const qInit = esPanoFija ? PANORAMICA_INIT_Q : ESTANDAR_Q;
      const techo = esPanoFija ? PANORAMICA_MAX_BYTES : 0;
      const cFin = renderizarCanvasEscalado(dec.source, dec.width, dec.height, maxDim, false);
      const enc = codificarCanvasJpegConTecho(cFin.canvas, qInit, techo);

      return {
        blob: enc.blob,
        bytes: enc.bytes,
        ocrBase64,
        blurScore: analisis.blurScore,
        esBorrosa: analisis.esBorrosa,
        dHash: analisis.dHash,
        width: cFin.width,
        height: cFin.height,
        perfilFinal: esPanoFija ? "PANORAMICA" : "ESTANDAR",
        necesitaRawTemporal: false
      };
    }

    const cPrev = renderizarCanvasEscalado(dec.source, dec.width, dec.height, 960, false);
    const encPrev = codificarCanvasJpegConTecho(cPrev.canvas, 0.72, 0);

    return {
      blob: encPrev.blob,
      bytes: encPrev.bytes,
      ocrBase64,
      blurScore: analisis.blurScore,
      esBorrosa: analisis.esBorrosa,
      dHash: analisis.dHash,
      width: dec.width,
      height: dec.height,
      perfilFinal: "",
      necesitaRawTemporal: true
    };
  } finally {
    dec.cleanup();
  }
}

async function comprimirImagen(fileOrBlob, maxDim = ESTANDAR_MAX_DIM, quality = ESTANDAR_Q, mejorarContraste = false) {
  const dec = await decodificarImagen(fileOrBlob);
  try {
    const { canvas, width, height } = renderizarCanvasEscalado(dec.source, dec.width, dec.height, maxDim, mejorarContraste);
    const analisis = mejorarContraste ? { blurScore: 999, esBorrosa: false, dHash: "" } : analizarNitidezYHuellaCanvas(canvas, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const base64 = dataUrl.split(",")[1] || "";
    const bytes = base64ToBytes(base64);
    const blob = new Blob([bytes], { type: "image/jpeg" });

    return {
      blob,
      bytes,
      base64,
      dataUrl,
      width,
      height,
      blurScore: analisis.blurScore,
      esBorrosa: analisis.esBorrosa,
      dHash: analisis.dHash
    };
  } finally {
    dec.cleanup();
  }
}

// ==================== GPS DE ALTA PRECISIÓN GLOBAL ====================
function distanciaMetros(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatearDistanciaHumana(metros) {
  if (typeof metros !== "number" || !isFinite(metros)) return "";
  if (metros >= 1000) return `${(metros / 1000).toFixed(1).replace(".", ",")} km`;
  return `${Math.round(metros)} m`;
}

const GPS_BUFFER_WINDOW_MS = 5000;
const GPS_FINE_MAX_ACC_M = 25;

let _gpsWatchId = null;
let _gpsRetryTimer = null;
let _gpsPermisoDenegado = false;
let _gpsForzadoCamaraHasta = 0;
let _gpsBuffer = [];
let _gpsCongeladoCamara = null;

function purgarBufferGps(ahora = Date.now(), ventanaMs = GPS_BUFFER_WINDOW_MS) {
  _gpsBuffer = _gpsBuffer.filter(r => (ahora - r.ts) <= ventanaMs);
}

function obtenerMejorGpsFino(ventanaMs = GPS_BUFFER_WINDOW_MS) {
  const ahora = Date.now();
  const validas = _gpsBuffer.filter(r => (ahora - r.ts) <= ventanaMs && r.acc > 0 && r.acc <= GPS_FINE_MAX_ACC_M);
  if (!validas.length) return null;

  let mejor = validas[0];
  for (let i = 1; i < validas.length; i++) {
    if (validas[i].acc < mejor.acc || (validas[i].acc === mejor.acc && validas[i].ts > mejor.ts)) {
      mejor = validas[i];
    }
  }

  let sumW = 0, sumLat = 0, sumLng = 0;
  for (let i = 0; i < validas.length; i++) {
    const r = validas[i];
    if (distanciaMetros(mejor.lat, mejor.lng, r.lat, r.lng) <= 25) {
      const w = 1 / Math.max(1, r.acc * r.acc);
      sumW += w;
      sumLat += r.lat * w;
      sumLng += r.lng * w;
    }
  }

  if (sumW > 0) {
    return { lat: sumLat / sumW, lng: sumLng / sumW, acc: mejor.acc, ts: mejor.ts };
  }
  return { lat: mejor.lat, lng: mejor.lng, acc: mejor.acc, ts: mejor.ts };
}

function aplicarPosicionGpsVivo(pos, esAltaPrecision) {
  if (!pos || !pos.coords) return;
  const lat = pos.coords.latitude;
  const lng = pos.coords.longitude;
  const accRaw = Number(pos.coords.accuracy || 0);
  if (!isFinite(lat) || !isFinite(lng) || accRaw <= 0) return;

  const acc = Number(accRaw.toFixed(1));
  const ahora = Date.now();

  if (acc <= GPS_FINE_MAX_ACC_M) {
    _gpsBuffer.push({ lat, lng, acc, ts: ahora });
    purgarBufferGps(ahora, GPS_BUFFER_WINDOW_MS);
  } else {
    purgarBufferGps(ahora, GPS_BUFFER_WINDOW_MS);
  }

  const fino = obtenerMejorGpsFino(GPS_BUFFER_WINDOW_MS);
  const prev = FTTH_STATE.gpsLive;

  if (fino) {
    FTTH_STATE.gpsLive = {
      lat: fino.lat,
      lng: fino.lng,
      acc: fino.acc,
      ts: ahora,
      ok: true,
      highAcc: true
    };
  } else {
    if (!esAltaPrecision && prev.ok && prev.highAcc && (ahora - prev.ts) < 15000 && acc > Math.max(60, prev.acc * 2)) {
      return;
    }
    FTTH_STATE.gpsLive = {
      lat,
      lng,
      acc,
      ts: ahora,
      ok: true,
      highAcc: esAltaPrecision || acc <= 35
    };
  }

  if (typeof window.onGpsActualizado === "function") {
    window.onGpsActualizado(FTTH_STATE.gpsLive);
  }
}

function debeMantenerGpsAltaPrecision() {
  if (document.hidden || _gpsPermisoDenegado) return false;
  if (Date.now() < _gpsForzadoCamaraHasta) return true;
  return FTTH_STATE.tabActual === "cajas" || FTTH_STATE.tabActual === "mapa";
}

function pausarGpsVivo() {
  clearTimeout(_gpsRetryTimer);
  _gpsRetryTimer = null;
  if (_gpsWatchId !== null && navigator.geolocation) {
    try { navigator.geolocation.clearWatch(_gpsWatchId); } catch (_) {}
    _gpsWatchId = null;
  }
}

function iniciarWatchAltaPrecisionGps() {
  if (!navigator.geolocation || _gpsPermisoDenegado || document.hidden) return;
  if (_gpsWatchId !== null) return;

  _gpsWatchId = navigator.geolocation.watchPosition(
    pos => aplicarPosicionGpsVivo(pos, true),
    err => {
      if (err && err.code === 1) {
        _gpsPermisoDenegado = true;
        pausarGpsVivo();
        return;
      }
      clearTimeout(_gpsRetryTimer);
      _gpsRetryTimer = setTimeout(() => {
        pausarGpsVivo();
        if (debeMantenerGpsAltaPrecision()) iniciarWatchAltaPrecisionGps();
      }, 8000);
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 14000 }
  );
}

function activarGpsAltaPrecision(duracionExtraMs = 0) {
  if (duracionExtraMs > 0) {
    _gpsForzadoCamaraHasta = Math.max(_gpsForzadoCamaraHasta, Date.now() + duracionExtraMs);
  }
  if (!navigator.geolocation || _gpsPermisoDenegado || document.hidden) return;
  iniciarWatchAltaPrecisionGps();
}

function actualizarEstadoGpsSegunContexto() {
  if (debeMantenerGpsAltaPrecision()) {
    iniciarWatchAltaPrecisionGps();
  } else {
    pausarGpsVivo();
  }
}

function iniciarGpsVivo() {
  if (!navigator.geolocation) return;
  _gpsPermisoDenegado = false;
  actualizarEstadoGpsSegunContexto();
}

function congelarGpsAntesDeCamara() {
  activarGpsAltaPrecision(25000);
  const fino = obtenerMejorGpsFino(GPS_BUFFER_WINDOW_MS);
  if (fino) {
    _gpsCongeladoCamara = { lat: fino.lat, lng: fino.lng, acc: fino.acc, ts: Date.now(), fino: true };
    return _gpsCongeladoCamara;
  }
  const live = FTTH_STATE.gpsLive;
  if (live && live.ok && (Date.now() - live.ts) <= 12000 && live.acc !== null && live.acc <= 35) {
    _gpsCongeladoCamara = { lat: live.lat, lng: live.lng, acc: live.acc, ts: Date.now(), fino: live.acc <= GPS_FINE_MAX_ACC_M };
    return _gpsCongeladoCamara;
  }
  _gpsCongeladoCamara = null;
  return null;
}

function consumirGpsCongeladoCamara(maxAgeMs = 120000) {
  const snap = _gpsCongeladoCamara;
  _gpsCongeladoCamara = null;
  if (!snap) return null;
  if ((Date.now() - snap.ts) > maxAgeMs) return null;
  return snap;
}

function pedirLecturaGpsRapidaTrasCamara(timeoutMs = 3800) {
  return new Promise(resolve => {
    const finoYa = obtenerMejorGpsFino(GPS_BUFFER_WINDOW_MS);
    if (finoYa) {
      resolve(finoYa);
      return;
    }
    if (!navigator.geolocation || _gpsPermisoDenegado) {
      resolve(null);
      return;
    }
    let resuelto = false;
    const timer = setTimeout(() => {
      if (!resuelto) {
        resuelto = true;
        resolve(obtenerMejorGpsFino(GPS_BUFFER_WINDOW_MS));
      }
    }, timeoutMs);

    navigator.geolocation.getCurrentPosition(
      pos => {
        if (resuelto) return;
        resuelto = true;
        clearTimeout(timer);
        aplicarPosicionGpsVivo(pos, true);
        const acc = Number(pos.coords.accuracy || 999);
        if (acc <= 35) {
          resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Number(acc.toFixed(1)), ts: Date.now() });
        } else {
          resolve(obtenerMejorGpsFino(GPS_BUFFER_WINDOW_MS));
        }
      },
      () => {
        if (resuelto) return;
        resuelto = true;
        clearTimeout(timer);
        resolve(obtenerMejorGpsFino(GPS_BUFFER_WINDOW_MS));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs }
    );
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pausarGpsVivo();
  } else {
    actualizarEstadoGpsSegunContexto();
  }
});

function buscarPuebloYCercanosPorGps(lat, lng) {
  if (typeof lat !== "number" || typeof lng !== "number") return null;

  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
  const vistos = new Map();

  Object.keys(porPueblo).forEach(clave => {
    const mapa = porPueblo[clave] || {};
    Object.keys(mapa).forEach(codigo => {
      const pt = mapa[codigo];
      if (pt && typeof pt.lat === "number" && typeof pt.lng === "number") {
        const d = distanciaMetros(lat, lng, pt.lat, pt.lng);
        if (d <= 6000) {
          const puebloReal = resolverPuebloDePuntoDxf(clave, codigo, pt);
          const k = `${puebloReal}|${codigo}`;
          if (!vistos.has(k) || d < vistos.get(k).dist) {
            vistos.set(k, { pueblo: puebloReal, codigo, dist: d, ...pt });
          }
        }
      }
    });
  });

  const candidatos = Array.from(vistos.values());
  if (candidatos.length > 0) {
    candidatos.sort((a, b) => a.dist - b.dist);
    const primero = candidatos[0];
    return {
      pueblo: primero.pueblo,
      provincia: obtenerProvinciaDePueblo(primero.pueblo),
      distMin: primero.dist,
      cercanos: candidatos.slice(0, 10)
    };
  }

  let mejor = null;
  CATALOGO_PUEBLOS_BASE.forEach(p => {
    if (typeof p.lat === "number" && typeof p.lng === "number") {
      const d = distanciaMetros(lat, lng, p.lat, p.lng);
      if (d <= 18000 && (!mejor || d < mejor.dist)) {
        mejor = { pueblo: p.pueblo, provincia: p.provincia, distMin: d, cercanos: [] };
      }
    }
  });
  return mejor;
}

// ==================== MENÚ JERÁRQUICO DE PUEBLOS Y CIERRE UNIVERSAL ====================
function abrirMenuPueblo(event, menuId, contexto) {
  if (event) event.stopPropagation();
  cerrarFlotantes(menuId);
  const menu = document.getElementById(menuId);
  if (!menu) return;
  if (menu.style.display === "block") {
    menu.style.display = "none";
    return;
  }
  renderizarProvinciasEnMenu(menu, contexto);
  menu.style.display = "block";
  menu.scrollTop = 0;
}

function renderizarProvinciasEnMenu(menu, contexto) {
  const porProv = {};
  CATALOGO_PUEBLOS_BASE.forEach(p => {
    if (!PROVINCIAS_OFICIALES.includes(p.provincia)) return;
    if (!porProv[p.provincia]) porProv[p.provincia] = [];
    porProv[p.provincia].push(p.pueblo);
  });

  menu.innerHTML = "";
  PROVINCIAS_OFICIALES.forEach(prov => {
    if (!porProv[prov] || !porProv[prov].length) return;
    const row = document.createElement("div");
    row.className = "dd-item";
    row.innerHTML = `<span>📍 ${escapeHtml(prov)}</span><span class="ds-muted text-[11px]">${porProv[prov].length} ›</span>`;
    row.onclick = ev => {
      ev.stopPropagation();
      renderizarPueblosEnMenu(menu, prov, porProv[prov].sort((a, b) => a.localeCompare(b)), contexto);
    };
    menu.appendChild(row);
  });
}

function renderizarPueblosEnMenu(menu, provincia, pueblos, contexto) {
  menu.innerHTML = "";
  const back = document.createElement("div");
  back.className = "dd-back";
  back.textContent = `‹ ${provincia}`;
  back.onclick = ev => {
    ev.stopPropagation();
    renderizarProvinciasEnMenu(menu, contexto);
  };
  menu.appendChild(back);

  pueblos.forEach(pueblo => {
    const row = document.createElement("div");
    row.className = "dd-item";
    row.textContent = pueblo;
    row.onclick = ev => {
      ev.stopPropagation();
      menu.style.display = "none";
      if (typeof window.onPuebloSeleccionado === "function") {
        window.onPuebloSeleccionado(contexto, provincia, pueblo);
      }
    };
    menu.appendChild(row);
  });
}

function cerrarFlotantes(exceptMenuId) {
  if (window.__ftthWheelJustInteracted) return;

  document.querySelectorAll(".custom-dd-menu").forEach(m => {
    if (m.id !== exceptMenuId) m.style.display = "none";
  });

  if (exceptMenuId !== "dotsFloatMenu") {
    if (typeof window.cerrarMenuDotsFlotante === "function") {
      window.cerrarMenuDotsFlotante();
    } else {
      const dm = document.getElementById("dotsFloatMenu");
      if (dm) dm.style.display = "none";
    }
  }

  if (exceptMenuId !== "vistaSelectorFloatMenu") {
    if (typeof window.cerrarMenuSelectorVista === "function") {
      window.cerrarMenuSelectorVista();
    } else {
      const vm = document.getElementById("vistaSelectorFloatMenu");
      if (vm) vm.style.display = "none";
    }
  }

  if (exceptMenuId !== "ocrMismatchPopover") {
    if (typeof window.cerrarOcrMismatchPopover === "function") {
      window.cerrarOcrMismatchPopover();
    } else {
      const op = document.getElementById("ocrMismatchPopover");
      if (op) op.style.display = "none";
    }
  }

  if (typeof window.onCerrarRuletasCabecera === "function") {
    window.onCerrarRuletasCabecera();
  }
}

const DOTS_TRIGGER_SELECTOR =
  "#dotsFloatMenu, .dots-btn, .js-dots-trigger, .orphan-tile-btn, [onclick*='abrirDots'], [onclick*='abrirMenuNuevaCajaOImportar'], [onclick*='abrirMenuAsignarHuerfana']";

document.addEventListener("pointerdown", e => {
  if (window.__ftthWheelJustInteracted) return;
  const t = e.target;
  if (!t || typeof t.closest !== "function") return;

  const dm = document.getElementById("dotsFloatMenu");
  if (dm && dm.style.display === "block" && !t.closest(DOTS_TRIGGER_SELECTOR)) {
    if (typeof window.cerrarMenuDotsFlotante === "function") window.cerrarMenuDotsFlotante();
    else dm.style.display = "none";
  }

  const vm = document.getElementById("vistaSelectorFloatMenu");
  if (vm && vm.style.display === "block" && !t.closest("#vistaSelectorFloatMenu, .vista-selector-btn")) {
    if (typeof window.cerrarMenuSelectorVista === "function") window.cerrarMenuSelectorVista();
    else vm.style.display = "none";
  }
}, true);

document.addEventListener("click", e => {
  if (window.__ftthWheelJustInteracted) return;
  const t = e.target;
  if (t && typeof t.closest === "function") {
    if (t.closest(".zoom-dots-btn, .zoom-dots-menu")) return;
    if (t.closest(`#ocrMismatchPopover, .ocr-badge, .wheel-drawer, .custom-dd-menu, #vistaSelectorFloatMenu, .vista-selector-btn, .element-title-btn, .pueblo-pill, ${DOTS_TRIGGER_SELECTOR}`)) {
      return;
    }
  }
  cerrarMenuZoom();
  cerrarFlotantes();
});

// ==================== VISOR ZOOM CARRUSEL FOCAL + COMPARADOR DESLIZABLE ====================
function setZoomLoading(activo, texto = "Cargando imagen...") {
  const ov = document.getElementById("zoomLoadingOverlay");
  const txt = document.getElementById("zoomLoadingText");
  if (txt && texto) txt.textContent = texto;
  if (ov) ov.style.display = activo ? "flex" : "none";
}

function cerrarMenuZoom() {
  const menu = document.getElementById("zoomDotsMenu");
  if (menu) menu.style.display = "none";
  FTTH_STATE.zoom.menuOpen = false;
}

function toggleMenuZoom(event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById("zoomDotsMenu");
  if (!menu) return;
  const abrir = menu.style.display !== "block";
  menu.style.display = abrir ? "block" : "none";
  FTTH_STATE.zoom.menuOpen = abrir;
}

function clampZoomPan() {
  const z = FTTH_STATE.zoom;
  const img = document.getElementById("zoomImg");
  if (z.scale <= 1.01) {
    z.scale = 1;
    z.tx = 0;
    z.ty = 0;
    return;
  }
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const baseW = (img && img.offsetWidth > 20) ? img.offsetWidth : vw * 0.92;
  const baseH = (img && img.offsetHeight > 20) ? img.offsetHeight : vh * 0.78;
  const scaledW = baseW * z.scale;
  const scaledH = baseH * z.scale;
  const maxPanX = Math.max(0, (scaledW - vw) / 2 + 24);
  const maxPanY = Math.max(0, (scaledH - vh) / 2 + 24);

  z.tx = Math.max(-maxPanX, Math.min(maxPanX, z.tx));
  z.ty = Math.max(-maxPanY, Math.min(maxPanY, z.ty));
}

function aplicarTransformZoom(animado = false) {
  const z = FTTH_STATE.zoom;
  const img = document.getElementById("zoomImg");
  const pill = document.getElementById("zoomScalePill");
  if (!img) return;

  z.scale = Math.max(1, Math.min(5, z.scale));
  clampZoomPan();

  if (animado && !FTTH_STATE.liteMode) {
    img.classList.add("is-zoom-smooth");
    setTimeout(() => img.classList.remove("is-zoom-smooth"), 200);
  } else {
    img.classList.remove("is-zoom-smooth");
  }

  img.style.transform = `translate3d(${z.tx}px, ${z.ty}px, 0) scale(${z.scale})`;
  if (pill) {
    pill.style.display = z.scale > 1.05 ? "inline-flex" : "none";
    pill.textContent = `${z.scale.toFixed(1)}x ↺`;
  }
}

function aplicarZoomFocalEnPunto(nuevoScale, clientX, clientY, animado = false) {
  const z = FTTH_STATE.zoom;
  const oldScale = z.scale;
  const clampedScale = Math.max(1, Math.min(5, nuevoScale));
  if (clampedScale <= 1.02) {
    resetZoomView(animado);
    return;
  }
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const ox = clientX - cx;
  const oy = clientY - cy;
  const ratio = clampedScale / oldScale;

  z.scale = clampedScale;
  z.tx = ox - (ox - z.tx) * ratio;
  z.ty = oy - (oy - z.ty) * ratio;
  aplicarTransformZoom(animado);
}

function resetZoomView(animado = false) {
  const z = FTTH_STATE.zoom;
  z.scale = 1;
  z.tx = 0;
  z.ty = 0;
  aplicarTransformZoom(animado);
}

function setZoomTrackOffset(px, snapping = false) {
  const track = document.getElementById("zoomTrack");
  if (!track) return;
  if (snapping && !FTTH_STATE.liteMode) track.classList.add("is-snapping");
  else track.classList.remove("is-snapping");
  track.style.transform = `translate3d(${px}px, 0, 0)`;
}

function iniciarEventosZoomUniversal() {
  const z = FTTH_STATE.zoom;
  if (z.inited) return;
  const vp = document.getElementById("zoomViewport");
  const img = document.getElementById("zoomImg");
  if (!vp || !img) return;
  z.inited = true;

  const dist2 = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  img.addEventListener("click", e => {
    e.stopPropagation();
    if (z.menuOpen) cerrarMenuZoom();
  });

  vp.addEventListener("click", e => {
    if (z.menuOpen) { cerrarMenuZoom(); return; }
    if (z.justDragged || ((Date.now() - z.lastTouchEndTs) < 350 && e.target === img)) {
      z.justDragged = false;
      return;
    }
    if (e.target === vp || e.target.id === "zoomSlideCurr" || e.target.id === "zoomTrack") {
      cerrarZoom();
    }
  });

  vp.addEventListener("wheel", e => {
    e.preventDefault();
    if (z.menuOpen) cerrarMenuZoom();
    if (z.snapping) return;
    const factor = e.deltaY < 0 ? 1.2 : 0.84;
    aplicarZoomFocalEnPunto(z.scale * factor, e.clientX, e.clientY, false);
  }, { passive: false });

  img.addEventListener("dblclick", e => {
    e.preventDefault();
    e.stopPropagation();
    if ((Date.now() - z.lastTouchEndTs) < 600) return;
    if (z.menuOpen) { cerrarMenuZoom(); return; }
    if (z.scale > 1.2) resetZoomView(true);
    else aplicarZoomFocalEnPunto(2.6, e.clientX, e.clientY, true);
  });

  img.addEventListener("mousedown", e => {
    if (z.scale <= 1) return;
    e.preventDefault();
    e.stopPropagation();
    if (z.menuOpen) cerrarMenuZoom();
    z.dragging = true;
    z.movedDuringDrag = false;
    z.panStartX = e.clientX;
    z.panStartY = e.clientY;
    z.panOriginX = z.tx;
    z.panOriginY = z.ty;
    img.classList.add("dragging");
  });

  window.addEventListener("mousemove", e => {
    if (!z.dragging) return;
    const dx = e.clientX - z.panStartX;
    const dy = e.clientY - z.panStartY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) z.movedDuringDrag = true;
    z.tx = z.panOriginX + dx;
    z.ty = z.panOriginY + dy;
    aplicarTransformZoom(false);
  });

  window.addEventListener("mouseup", () => {
    if (!z.dragging) return;
    z.dragging = false;
    img.classList.remove("dragging");
    if (z.movedDuringDrag) {
      z.justDragged = true;
      setTimeout(() => { z.justDragged = false; }, 160);
    }
    z.movedDuringDrag = false;
  });

  vp.addEventListener("touchstart", e => {
    if (e.target && e.target.closest && e.target.closest("#zoomDotsBtn, #zoomDotsMenu")) return;
    if (z.menuOpen) {
      cerrarMenuZoom();
      z.justDragged = true;
      setTimeout(() => { z.justDragged = false; }, 180);
      return;
    }
    if (z.snapping) return;

    if (e.touches.length === 2) {
      e.preventDefault();
      z.hadMultiTouch = true;
      z.lastTapTs = 0;
      if (z.swiping) {
        z.swiping = false;
        z.swipeDx = 0;
        setZoomTrackOffset(0, false);
      }
      const t0 = e.touches[0], t1 = e.touches[1];
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      z.pinching = true;
      z.panning = false;
      z.justDragged = true;
      z.pinchStartDist = Math.max(10, dist2(t0, t1));
      z.pinchStartScale = z.scale;
      z.pinchStartMidX = (t0.clientX + t1.clientX) / 2 - cx;
      z.pinchStartMidY = (t0.clientY + t1.clientY) / 2 - cy;
      z.pinchOriginTx = z.tx;
      z.pinchOriginTy = z.ty;
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      z.hadMultiTouch = false;
      z.movedDuringDrag = false;
      z.tapStartX = t.clientX;
      z.tapStartY = t.clientY;
      z.tapOnImg = (e.target === img);

      if (z.scale > 1.02) {
        z.panning = true;
        z.swiping = false;
        z.panStartX = t.clientX;
        z.panStartY = t.clientY;
        z.panOriginX = z.tx;
        z.panOriginY = z.ty;
      } else if (z.lista.length > 1) {
        z.swiping = true;
        z.panning = false;
        z.swipeStartX = t.clientX;
        z.swipeStartY = t.clientY;
        z.swipeStartTs = Date.now();
        z.swipeDx = 0;
        setZoomTrackOffset(0, false);
      }
    }
  }, { passive: false });

  vp.addEventListener("touchmove", e => {
    if (z.snapping) return;

    if (e.touches.length === 2 && z.pinching) {
      e.preventDefault();
      const t0 = e.touches[0], t1 = e.touches[1];
      const d = dist2(t0, t1);
      const newScale = Math.max(1, Math.min(5, z.pinchStartScale * (d / z.pinchStartDist)));
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const curMidX = (t0.clientX + t1.clientX) / 2 - cx;
      const curMidY = (t0.clientY + t1.clientY) / 2 - cy;
      const ratio = newScale / z.pinchStartScale;

      z.scale = newScale;
      z.tx = curMidX - (z.pinchStartMidX - z.pinchOriginTx) * ratio;
      z.ty = curMidY - (z.pinchStartMidY - z.pinchOriginTy) * ratio;
      z.justDragged = true;
      aplicarTransformZoom(false);
      return;
    }

    if (e.touches.length === 1 && z.panning && z.scale > 1.02) {
      e.preventDefault();
      const t = e.touches[0];
      const dx = t.clientX - z.panStartX;
      const dy = t.clientY - z.panStartY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) z.movedDuringDrag = true;
      z.tx = z.panOriginX + dx;
      z.ty = z.panOriginY + dy;
      aplicarTransformZoom(false);
      return;
    }

    if (e.touches.length === 1 && z.swiping && z.scale <= 1.02) {
      const t = e.touches[0];
      const dx = t.clientX - z.swipeStartX;
      const dy = t.clientY - z.swipeStartY;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) z.movedDuringDrag = true;
      if (Math.abs(dx) >= Math.abs(dy) * 0.75 || Math.abs(z.swipeDx) > 8) {
        e.preventDefault();
        z.swipeDx = dx;
        setZoomTrackOffset(dx, false);
      }
    }
  }, { passive: false });

  vp.addEventListener("touchend", e => {
    z.lastTouchEndTs = Date.now();

    if (z.pinching && e.touches.length === 1) {
      z.pinching = false;
      z.justDragged = true;
      const rem = e.touches[0];
      if (z.scale > 1.04) {
        z.panning = true;
        z.panStartX = rem.clientX;
        z.panStartY = rem.clientY;
        z.panOriginX = z.tx;
        z.panOriginY = z.ty;
      } else {
        z.panning = false;
        resetZoomView(true);
      }
      return;
    }

    if (e.touches.length === 0) {
      const fueToqueLimpio = !z.hadMultiTouch && !z.pinching && !z.movedDuringDrag && Math.abs(z.swipeDx) < 10;

      if (z.pinching) {
        z.pinching = false;
        if (z.scale <= 1.04) resetZoomView(true);
      }

      if (z.panning) z.panning = false;

      if (z.swiping) {
        z.swiping = false;
        const dx = z.swipeDx;
        const dt = Date.now() - z.swipeStartTs;
        const vw = window.innerWidth || 360;
        z.swipeDx = 0;

        const disparaCambio = Math.abs(dx) > Math.min(95, vw * 0.22) || (Math.abs(dx) > 36 && dt < 240);
        if (disparaCambio && z.lista.length > 1) {
          navegarZoom(dx < 0 ? 1 : -1);
          z.lastTapTs = 0;
        } else {
          setZoomTrackOffset(0, true);
        }
      }

      if (fueToqueLimpio && z.tapOnImg && e.changedTouches && e.changedTouches.length > 0) {
        const ct = e.changedTouches[0];
        const mov = Math.hypot(ct.clientX - z.tapStartX, ct.clientY - z.tapStartY);
        if (mov < 18) {
          const now = Date.now();
          const cercaPrevTap = Math.hypot(ct.clientX - z.lastTapX, ct.clientY - z.lastTapY) < 46;
          if (z.lastTapTs > 0 && (now - z.lastTapTs) < 310 && cercaPrevTap) {
            if (e.cancelable) e.preventDefault();
            z.lastTapTs = 0;
            z.justDragged = true;
            setTimeout(() => { z.justDragged = false; }, 240);
            if (z.scale > 1.2) resetZoomView(true);
            else aplicarZoomFocalEnPunto(2.6, ct.clientX, ct.clientY, true);
            return;
          }
          z.lastTapTs = now;
          z.lastTapX = ct.clientX;
          z.lastTapY = ct.clientY;
        }
      }

      if (z.movedDuringDrag || z.justDragged) {
        z.justDragged = true;
        z.movedDuringDrag = false;
        setTimeout(() => { z.justDragged = false; }, 180);
      }
    }
  }, { passive: false });

  vp.addEventListener("touchcancel", () => {
    z.pinching = false;
    z.panning = false;
    z.swiping = false;
    z.swipeDx = 0;
    z.lastTapTs = 0;
    setZoomTrackOffset(0, false);
  });
}

function resolverLoaderZoomItem(item) {
  if (!item) return null;
  if (typeof item.loadSrc === "function") return item.loadSrc();
  if (item.fileId && typeof window.obtenerImagenDriveCacheada === "function") {
    return window.obtenerImagenDriveCacheada(item.fileId, { timeoutMs: 15000 });
  }
  return null;
}

function precargarVecinoZoom(item, imgEl, myToken) {
  if (!item || !imgEl) return;
  if (item.src) {
    imgEl.src = item.src;
    imgEl.style.display = "block";
    return;
  }
  imgEl.src = "";
  imgEl.style.display = "none";
  if (item._preloading) return;
  const loader = resolverLoaderZoomItem(item);
  if (!loader) return;

  item._preloading = true;
  Promise.resolve(loader).then(resSrc => {
    item._preloading = false;
    if (!resSrc) return;
    item.src = resSrc;
    const z = FTTH_STATE.zoom;
    const zm = document.getElementById("zoomModal");
    if (!zm || zm.style.display !== "flex" || z.loadToken !== myToken) return;
    imgEl.src = resSrc;
    imgEl.style.display = "block";
  }).catch(() => {
    item._preloading = false;
  });
}

function abrirZoomLista(lista, idxInicial = 0) {
  if (!lista || !lista.length) return;
  iniciarEventosZoomUniversal();
  const z = FTTH_STATE.zoom;
  clearTimeout(z.snapTimer);
  z.snapping = false;
  z.lastTapTs = 0;
  z.lista = lista;
  z.idx = Math.max(0, Math.min(lista.length - 1, idxInicial));
  document.getElementById("zoomModal").style.display = "flex";
  renderZoomActual();
}

function abrirZoomSimple(src, caption = "", fileIdOpcional = "") {
  abrirZoomLista([{ src: src || "", fileId: fileIdOpcional || "", caption, actions: [] }], 0);
}

function actualizarListaZoom(nuevaLista, nuevoIdx) {
  const zm = document.getElementById("zoomModal");
  if (!zm || zm.style.display !== "flex") return;
  if (!Array.isArray(nuevaLista) || nuevaLista.length === 0) {
    cerrarZoom();
    return;
  }
  const z = FTTH_STATE.zoom;
  clearTimeout(z.snapTimer);
  z.snapping = false;
  z.lista = nuevaLista;
  z.idx = Math.max(0, Math.min(nuevaLista.length - 1, Number(nuevoIdx) || 0));
  renderZoomActual();
}

function actualizarBarraSuperiorZoom(item, idx, len) {
  const zm = document.getElementById("zoomModal");
  const topBar = document.getElementById("zoomTopBar");
  const topBadge = document.getElementById("zoomTopBadge");
  const topSub = document.getElementById("zoomTopSub");
  if (!topBar || !topBadge || !topSub) return;

  const lbl = typeof item.getTopLabel === "function" ? item.getTopLabel(idx, len) : (item.topLabel || "");
  const sub = typeof item.getTopSub === "function" ? item.getTopSub(idx, len) : (item.topSub || "");
  const tone = item.topTone || "";
  const subTone = item.topSubTone || "";

  if (lbl) {
    topBar.style.display = "flex";
    topBadge.className = "zoom-top-badge" + (tone === "new" ? " is-new" : (tone === "drive" ? " is-drive" : ""));
    topBadge.textContent = lbl;
    if (sub) {
      topSub.style.display = "inline-flex";
      topSub.className = "zoom-top-sub" + (subTone === "same" ? " is-same" : (subTone === "diff" ? " is-diff" : ""));
      topSub.textContent = sub;
    } else {
      topSub.style.display = "none";
      topSub.textContent = "";
    }
    if (zm) zm.classList.add("has-top-bar");
  } else {
    topBar.style.display = "none";
    topBadge.textContent = "";
    topSub.style.display = "none";
    topSub.textContent = "";
    if (zm) zm.classList.remove("has-top-bar");
  }
}

function renderZoomActual() {
  const z = FTTH_STATE.zoom;
  const len = z.lista.length;
  const item = z.lista[z.idx];
  if (!item) return;

  const myToken = ++z.loadToken;
  cerrarMenuZoom();
  setZoomTrackOffset(0, false);
  resetZoomView(false);
  actualizarBarraSuperiorZoom(item, z.idx, len);

  const imgCurr = document.getElementById("zoomImg");
  const imgPrev = document.getElementById("zoomImgPrev");
  const imgNext = document.getElementById("zoomImgNext");

  if (imgCurr) {
    imgCurr.onload = null;
    imgCurr.onerror = null;
    if (item.src) {
      setZoomLoading(false);
      imgCurr.style.visibility = "visible";
      imgCurr.src = item.src;
    } else if (typeof item.loadSrc === "function" || item.fileId) {
      imgCurr.src = "";
      imgCurr.style.visibility = "hidden";
      setZoomLoading(true, "Cargando imagen...");
      const loaderPromise = resolverLoaderZoomItem(item);

      Promise.resolve(loaderPromise).then(resSrc => {
        if (z.loadToken !== myToken) return;
        const zm = document.getElementById("zoomModal");
        if (!zm || zm.style.display !== "flex") return;
        if (resSrc) {
          item.src = resSrc;
          if (typeof item.onLoadedSrc === "function") {
            try { item.onLoadedSrc(resSrc); } catch (_) {}
          }
          actualizarBarraSuperiorZoom(item, z.idx, len);
          imgCurr.onload = () => {
            if (z.loadToken !== myToken) return;
            imgCurr.style.visibility = "visible";
            setZoomLoading(false);
          };
          imgCurr.onerror = () => {
            if (z.loadToken !== myToken) return;
            setZoomLoading(false);
            mostrarToast("No se pudo mostrar la imagen", 2400);
          };
          imgCurr.src = resSrc;
          if (imgCurr.complete && imgCurr.naturalWidth > 0) {
            imgCurr.style.visibility = "visible";
            setZoomLoading(false);
          }
        } else {
          setZoomLoading(false);
          mostrarToast("No se pudo cargar la imagen", 2600);
        }
      }).catch(() => {
        if (z.loadToken !== myToken) return;
        setZoomLoading(false);
        mostrarToast("Error cargando la imagen", 2600);
      });
    } else {
      setZoomLoading(false);
      imgCurr.src = "";
      imgCurr.style.visibility = "hidden";
    }
  }

  if (len > 1) {
    const prevItem = z.lista[(z.idx - 1 + len) % len];
    const nextItem = z.lista[(z.idx + 1) % len];
    precargarVecinoZoom(prevItem, imgPrev, myToken);
    if (nextItem === prevItem) {
      if (imgNext) {
        imgNext.src = (nextItem && nextItem.src) ? nextItem.src : "";
        imgNext.style.display = (nextItem && nextItem.src) ? "block" : "none";
      }
    } else {
      precargarVecinoZoom(nextItem, imgNext, myToken);
    }
  } else {
    if (imgPrev) { imgPrev.src = ""; imgPrev.style.display = "none"; }
    if (imgNext) { imgNext.src = ""; imgNext.style.display = "none"; }
  }

  const cap = document.getElementById("zoomCaption");
  const ocultarContador = Boolean(item.topLabel);
  const textoCap = item.caption
    ? ((len > 1 && !ocultarContador) ? `${item.caption} (${z.idx + 1}/${len})` : item.caption)
    : "";
  if (cap) {
    cap.textContent = textoCap;
    cap.style.display = textoCap ? "block" : "none";
  }

  const prevBtn = document.getElementById("zoomPrevBtn");
  const nextBtn = document.getElementById("zoomNextBtn");
  if (prevBtn) prevBtn.style.display = len > 1 ? "inline-flex" : "none";
  if (nextBtn) nextBtn.style.display = len > 1 ? "inline-flex" : "none";

  const dotsBtn = document.getElementById("zoomDotsBtn");
  const dotsMenu = document.getElementById("zoomDotsMenu");
  const actions = typeof item.getActions === "function"
    ? item.getActions()
    : (Array.isArray(item.actions) ? item.actions : []);

  if (dotsBtn && dotsMenu) {
    if (actions.length > 0) {
      dotsBtn.style.display = "inline-flex";
      dotsMenu.innerHTML = "";
      actions.forEach(act => {
        const div = document.createElement("div");
        if (act.danger) div.className = "is-danger";
        div.textContent = act.label;
        div.addEventListener("pointerdown", ev => ev.stopPropagation());
        div.addEventListener("touchstart", ev => ev.stopPropagation(), { passive: true });
        div.addEventListener("click", ev => {
          ev.stopPropagation();
          cerrarMenuZoom();
          if (act.closeZoomFirst) cerrarZoom();
          if (typeof act.onClick === "function") act.onClick(item, z.idx);
        });
        dotsMenu.appendChild(div);
      });
    } else {
      dotsBtn.style.display = "none";
      dotsMenu.style.display = "none";
      dotsMenu.innerHTML = "";
    }
  }
}

function navegarZoom(dir) {
  const z = FTTH_STATE.zoom;
  if (z.lista.length <= 1 || z.snapping) return;
  cerrarMenuZoom();

  if (FTTH_STATE.liteMode) {
    z.idx = (z.idx + dir + z.lista.length) % z.lista.length;
    renderZoomActual();
    return;
  }

  z.snapping = true;
  const vw = window.innerWidth || 360;
  setZoomTrackOffset(dir > 0 ? -vw : vw, true);

  clearTimeout(z.snapTimer);
  z.snapTimer = setTimeout(() => {
    z.snapping = false;
    z.idx = (z.idx + dir + z.lista.length) % z.lista.length;
    renderZoomActual();
  }, 215);
}

function cerrarZoom() {
  const z = FTTH_STATE.zoom;
  z.loadToken++;
  clearTimeout(z.snapTimer);
  z.snapping = false;
  z.pinching = false;
  z.panning = false;
  z.swiping = false;
  z.lastTapTs = 0;
  setZoomLoading(false);
  cerrarMenuZoom();
  const zm = document.getElementById("zoomModal");
  if (zm) {
    zm.style.display = "none";
    zm.classList.remove("has-top-bar");
  }
  const topBar = document.getElementById("zoomTopBar");
  if (topBar) topBar.style.display = "none";
  setZoomTrackOffset(0, false);
  const imgCurr = document.getElementById("zoomImg");
  const imgPrev = document.getElementById("zoomImgPrev");
  const imgNext = document.getElementById("zoomImgNext");
  if (imgCurr) { imgCurr.onload = null; imgCurr.onerror = null; imgCurr.src = ""; imgCurr.style.visibility = "visible"; }
  if (imgPrev) imgPrev.src = "";
  if (imgNext) imgNext.src = "";
  resetZoomView(false);
}

document.addEventListener("keydown", e => {
  const cd = document.getElementById("confirmDialogModal");
  if (cd && cd.style.display === "flex") {
    if (e.key === "Escape") {
      e.preventDefault();
      cerrarConfirmDialog(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      cerrarConfirmDialog(true);
    }
    return;
  }

  const zm = document.getElementById("zoomModal");
  if (zm && zm.style.display === "flex") {
    if (e.key === "Escape") {
      if (FTTH_STATE.zoom.menuOpen) cerrarMenuZoom();
      else cerrarZoom();
    } else if (e.key === "ArrowLeft") navegarZoom(-1);
    else if (e.key === "ArrowRight") navegarZoom(1);
    else if (e.key === "+" || e.key === "=") {
      aplicarZoomFocalEnPunto(FTTH_STATE.zoom.scale * 1.25, window.innerWidth / 2, window.innerHeight / 2, true);
    } else if (e.key === "-") {
      aplicarZoomFocalEnPunto(FTTH_STATE.zoom.scale * 0.8, window.innerWidth / 2, window.innerHeight / 2, true);
    } else if (e.key === "0") {
      resetZoomView(true);
    }
    return;
  }

  if (e.key === "Escape") {
    window.handleAndroidBack(false);
  }
});

// ==================== NAVEGACIÓN ATRÁS REAL (100 % COMPATIBLE APK v5.5) ====================
function registrarPasoHistorialNavegador() {
  try {
    if (window.history && typeof window.history.pushState === "function") {
      window.history.pushState({ ftthStep: Date.now() }, "");
    }
  } catch (_) {}
}

window.addEventListener("popstate", () => {
  window.handleAndroidBack(true);
});

window.handleAndroidBack = function (desdePopstate) {
  // Prioridad 1: Modal de confirmación propio (#confirmDialogModal) -> resuelve false
  const confirmEl = document.getElementById("confirmDialogModal");
  if (confirmEl && confirmEl.style.display === "flex") {
    cerrarConfirmDialog(false);
    return "HANDLED";
  }

  // Prioridad 2: Visor Zoom (vuelve limpiamente a Confirmar subida / Duplicado / Cajas)
  if (document.getElementById("zoomModal")?.style.display === "flex") {
    if (FTTH_STATE.zoom.menuOpen) {
      cerrarMenuZoom();
      return "HANDLED";
    }
    cerrarZoom();
    return "HANDLED";
  }

  // Prioridad 3: Popover compacto de discrepancia OCR en miniatura
  const ocrPop = document.getElementById("ocrMismatchPopover");
  if (ocrPop && ocrPop.style.display === "flex") {
    if (typeof window.cerrarOcrMismatchPopover === "function") window.cerrarOcrMismatchPopover();
    else ocrPop.style.display = "none";
    return "HANDLED";
  }

  const dotsFloat = document.getElementById("dotsFloatMenu");
  if (dotsFloat && dotsFloat.style.display === "block") {
    if (typeof window.cerrarMenuDotsFlotante === "function") window.cerrarMenuDotsFlotante();
    else dotsFloat.style.display = "none";
    return "HANDLED";
  }

  const vistaFloat = document.getElementById("vistaSelectorFloatMenu");
  if (vistaFloat && vistaFloat.style.display === "block") {
    if (typeof window.cerrarMenuSelectorVista === "function") window.cerrarMenuSelectorVista();
    else vistaFloat.style.display = "none";
    return "HANDLED";
  }

  const ddAbiertos = Array.from(document.querySelectorAll(".custom-dd-menu")).filter(m => m.style.display === "block");
  if (ddAbiertos.length > 0) {
    ddAbiertos.forEach(m => { m.style.display = "none"; });
    return "HANDLED";
  }

  const dupEl = document.getElementById("dupDriveFotoModal");
  if (dupEl && dupEl.style.display === "flex") {
    if (typeof window.cerrarModalDupDriveFoto === "function") window.cerrarModalDupDriveFoto();
    else dupEl.style.display = "none";
    return "HANDLED";
  }

  const moverEl = document.getElementById("moverFotoModal");
  if (moverEl && moverEl.style.display === "flex") {
    if (typeof window.cerrarModalMover === "function") window.cerrarModalMover();
    else moverEl.style.display = "none";
    return "HANDLED";
  }

  const modales = [
    "pinAdminModal", "ajustesModal", "confirmarSubidaModal",
    "confirmarRestaurarModal", "confirmarCerrarCajaModal",
    "avisoCambioCompletarModal", "historialModal",
    "potenciaModal", "addFotoModal", "fotosDriveModal"
  ];
  for (const id of modales) {
    const el = document.getElementById(id);
    if (el && el.style.display === "flex") {
      el.style.display = "none";
      return "HANDLED";
    }
  }

  if (FTTH_STATE.tabActual === "mapa") {
    const mp = document.getElementById("mapaPopupElemento");
    if (mp && mp.style.display === "block") {
      if (typeof cerrarPopupMapa === "function") cerrarPopupMapa();
      else mp.style.display = "none";
      return "HANDLED";
    }
    if (typeof window.estaNodoAisladoMapa === "function" && window.estaNodoAisladoMapa()) {
      if (typeof window.salirAislamientoNodo === "function") window.salirAislamientoNodo();
      return "HANDLED";
    }
  }

  if (typeof window.hayRuletaAbierta === "function" && window.hayRuletaAbierta()) {
    window.__ftthWheelJustInteracted = false;
    window.onCerrarRuletasCabecera();
    return "HANDLED";
  }

  if (typeof window.retrocederPasoApp === "function") {
    const consumido = window.retrocederPasoApp();
    if (consumido) return "HANDLED";
  }

  if (desdePopstate) return "EXIT";
  return "EXIT";
};

// ==================== CONEXIÓN Y SERVICE WORKER ====================
window.addEventListener("online", () => {
  FTTH_STATE.online = true;
  actualizarBadgeConexion("Ajustes", true);
  if (typeof window.onRedRecuperada === "function") window.onRedRecuperada();
});

window.addEventListener("offline", () => {
  FTTH_STATE.online = false;
  actualizarBadgeConexion("Sin red", false);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
  navigator.serviceWorker.addEventListener("message", ev => {
    if (ev && ev.data && ev.data.type === "FTTH_SW_UPDATED") {
      mostrarToast("🔄 Nueva versión lista · Pulsa Actualizar app en Ajustes", 4500);
    }
  });
}