// ============================================================================
// FTTH STUDIO PRO v4.1 — CORE.JS
// Red (/exec + fallback), PINs, Catálogo Oficial, CTO 99-999, EXIF, GPS y Zoom
// ============================================================================

const DEFAULT_EXEC_URL = "https://script.google.com/macros/s/AKfycby0LaOX4M3C6gn0HlKUQwYi4yAJKuBCh_hZfiJjLZDQplyRHy430c3F70hoeGHtudCI/exec";
const EXEC_URL_REV = "v4.1";

if (localStorage.getItem("ftth_exec_rev") !== EXEC_URL_REV) {
  localStorage.removeItem("ftth_script_url");
  localStorage.setItem("ftth_exec_rev", EXEC_URL_REV);
}

const PROVINCIAS_OFICIALES = ["Almería", "Murcia", "Granada"];

const PREFIJOS_OFICIALES = [
  "ANTS", "CAMH", "SISI", "VERA", "TURR", "GARR", "SJT", "VPLA", "GALL", "MOJC",
  "AGUI", "RNDA", "ALFC", "BEAS", "CNLS", "FLOR", "GJS", "HSAN", "SANJ", "ZAID"
];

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
  pin: localStorage.getItem("ftth_pin") || "",
  pinAdminTemp: "",
  scriptUrl: localStorage.getItem("ftth_script_url") || DEFAULT_EXEC_URL,
  tabActual: "rafaga",
  pueblosCatalogo: [...CATALOGO_PUEBLOS_BASE],
  diccionarioGps: { actualizado: null, porPueblo: {} },
  registrosDrivePorPueblo: {},
  gpsLive: { lat: null, lng: null, acc: null, ts: 0, ok: false },
  zoom: {
    lista: [],
    idx: 0,
    scale: 1,
    tx: 0,
    ty: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
    panStartX: 0,
    panStartY: 0,
    panOriginX: 0,
    panOriginY: 0,
    swipeStartX: 0,
    dragging: false,
    movedDuringDrag: false,
    justDragged: false,
    lastTapTs: 0,
    inited: false
  },
  online: navigator.onLine
};

// ==================== UTILIDADES GENERALES ====================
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

function generarUid(prefijo) {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefijo || "id"}_${Date.now().toString(36)}_${rnd}`;
}

let _toastTimer = null;
function mostrarToast(msg, ms = 2600) {
  const el = document.getElementById("toastBar");
  if (!el) return;
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.style.display = "none"; }, ms);
}

function vibrarCorto(ms = 28) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
}

// ==================== REGLAMENTO ESTRICTO DE CÓDIGOS (CTO 99-999, RESTO 99) ====================
function normalizarCodigoStrict(raw) {
  if (!raw) return null;
  const padded = " " + String(raw).trim().toUpperCase() + " ";

  // 1) Empalme RD: E-XX-XX (01..99)
  let m = padded.match(/(?:^|[^A-Z0-9-])E\s*-\s*(\d{2})\s*-\s*(\d{2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RD", codigo: `E-${m[1]}-${m[2]}`, nodo: `Nodo ${m[1]}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  // 2) Empalme RA: E-<PREFIJO_OFICIAL>-XX (01..99)
  m = padded.match(/(?:^|[^A-Z0-9-])E\s*-\s*([A-Z]{3,4})\s*-\s*(\d{2})(?=$|[^A-Z0-9-])/);
  if (m && PREFIJOS_OFICIALES.includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RA", codigo: `E-${m[1]}-${m[2]}`, nodo: "Empalmes RA", numNodo: 1, numCaja: n2, prefijo: m[1] };
    }
  }

  // 3) CTO: XX-XX (01..99) o XX-XXX (100..999)
  m = padded.match(/(?:^|[^A-Z0-9-])(\d{2})\s*-\s*(\d{2,3})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    const ok2 = m[2].length === 2 && n2 >= 1 && n2 <= 99;
    const ok3 = m[2].length === 3 && n2 >= 100 && n2 <= 999;
    if (n1 >= 1 && n1 <= 99 && (ok2 || ok3)) {
      return { tipo: "CTO", codigo: `${m[1]}-${m[2]}`, nodo: `Nodo ${m[1]}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  // 4) Nodo: N-XX (01..99)
  m = padded.match(/(?:^|[^A-Z0-9-])N\s*-\s*(\d{2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) {
      return { tipo: "NODO", codigo: `N-${m[1]}`, nodo: `Nodo ${m[1]}`, numNodo: n1, numCaja: 1, prefijo: "" };
    }
  }

  return null;
}

function etiquetaTipoElemento(tipo) {
  if (tipo === "EMPALME_RD") return "Empalme RD";
  if (tipo === "EMPALME_RA") return "Empalme RA";
  if (tipo === "NODO") return "Nodo";
  return "CTO";
}

function textoConArticuloElemento(tipo, codigo) {
  if (tipo === "EMPALME_RD") return `el Empalme RD ${codigo}`;
  if (tipo === "EMPALME_RA") return `el Empalme RA ${codigo}`;
  if (tipo === "NODO") return `el Nodo ${codigo}`;
  return `la CTO ${codigo}`;
}

function textoMoverElemento(tipo) {
  if (tipo === "EMPALME_RD" || tipo === "EMPALME_RA") return "Mover a otro Empalme";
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
  // CTO: 01..99 (2 dígitos), 100..999 (3 dígitos)
  const cNum = Math.max(1, Math.min(999, Number(numCaja) || 1));
  const cStr = cNum < 100 ? String(cNum).padStart(2, "0") : String(cNum);
  return `${n}-${cStr}`;
}

// ==================== CATÁLOGO OFICIAL DE PUEBLOS (SIN "OTROS") ====================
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

// ==================== INDEXEDDB (FTTH_DB_V3) ====================
const IDB_NAME = "FTTH_STUDIO_DB_V3";
const IDB_VERSION = 1;
let _idbPromise = null;

function idbInit() {
  if (_idbPromise) return _idbPromise;
  _idbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      if (!db.objectStoreNames.contains("drive_thumbs")) db.createObjectStore("drive_thumbs");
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

async function idbPurgarDriveThumbsSiExcede(maxItems = 150) {
  try {
    const db = await idbInit();
    const tx = db.transaction("drive_thumbs", "readwrite");
    const store = tx.objectStore("drive_thumbs");
    const req = store.getAllKeys();
    req.onsuccess = () => {
      const keys = req.result || [];
      if (keys.length > maxItems) {
        const sobran = keys.length - maxItems;
        for (let i = 0; i < sobran; i++) store.delete(keys[i]);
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

// ==================== COMUNICACIÓN SEGURA CON CÓDIGO.GS ====================
function getExecUrl() {
  return (FTTH_STATE.scriptUrl || DEFAULT_EXEC_URL).trim();
}

function interpretarRespuestaAppsScript(resp, textBody) {
  const trimmed = String(textBody || "").trim();
  if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html") || trimmed.includes("accounts.google.com")) {
    throw new Error("PERMISOS_GAS: Google Apps Script devolvió una pantalla de acceso en vez de JSON. Revisa que esté desplegado como 'Cualquier persona'.");
  }
  let data;
  try {
    data = JSON.parse(trimmed);
  } catch (_) {
    throw new Error(`HTTP ${resp.status}: Respuesta inesperada del servidor (${trimmed.slice(0, 90)})`);
  }
  if (data && data.error === "PIN_INVALIDO") {
    throw new Error("PIN_INVALIDO");
  }
  return data;
}

async function fetchConFallback(urlStr, options) {
  try {
    return await fetch(urlStr, { ...options, credentials: "omit", redirect: "follow" });
  } catch (err1) {
    if (err1 && err1.name === "AbortError") throw err1;
    return await fetch(urlStr, { ...options, redirect: "follow" });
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
    if (err.name === "AbortError") throw new Error("TIMEOUT: El servidor tardó demasiado en responder.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function apiPost(payloadObj, timeoutMs = 35000) {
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
    if (err.name === "AbortError") throw new Error("TIMEOUT: Tiempo de espera agotado al conectar con Drive.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// ==================== PIN EQUIPO Y PUERTA DESARROLLADOR ====================
function actualizarBadgeConexion(texto, ok) {
  const el = document.getElementById("badgeEstadoConexion");
  const dot = document.getElementById("dotEstadoConexion");
  if (dot) dot.style.backgroundColor = ok ? "#34d399" : "#fbbf24";
  if (el) {
    el.textContent = ok ? "Ajustes" : (texto || "Sin red");
    el.style.color = ok ? "#f4f4f5" : "#fbbf24";
  }
}

function mostrarModalPin(msgError) {
  const m = document.getElementById("pinModal");
  const errEl = document.getElementById("pinErrorMsg");
  if (errEl) {
    errEl.style.display = msgError ? "block" : "none";
    errEl.textContent = msgError || "";
  }
  if (m) m.style.display = "flex";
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
  btn.textContent = "Conectando...";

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
    else if (msg.includes("Failed to fetch") || msg.includes("NetworkError")) {
      msg = "Red/CORS bloqueado por el navegador o extensión (" + msg + ").";
    }
    errEl.textContent = msg;
    errEl.style.display = "block";
  } finally {
    btn.disabled = false;
    btn.textContent = "Desbloquear App";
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

function abrirGateAjustes() {
  FTTH_STATE.pinAdminTemp = "";
  const inp = document.getElementById("pinAdminInput");
  const errEl = document.getElementById("pinAdminErrorMsg");
  if (inp) inp.value = "";
  if (errEl) { errEl.style.display = "none"; errEl.textContent = ""; }
  document.getElementById("pinAdminModal").style.display = "flex";
  setTimeout(() => { inp?.focus(); }, 100);
}

async function validarPinDesarrollador() {
  const inp = document.getElementById("pinAdminInput");
  const errEl = document.getElementById("pinAdminErrorMsg");
  const btn = document.getElementById("btnEntrarAdmin");
  const pinAdmin = String(inp ? inp.value : "").trim();

  if (!pinAdmin) {
    errEl.textContent = "Introduce el PIN de desarrollador.";
    errEl.style.display = "block";
    return;
  }

  errEl.style.display = "none";
  btn.disabled = true;
  btn.textContent = "Validando...";

  try {
    const res = await apiPost({ action: "validarAdmin", pinAdmin: pinAdmin }, 15000);
    if (!res || !res.ok) {
      errEl.textContent = "PIN de desarrollador incorrecto.";
      errEl.style.display = "block";
      return;
    }

    FTTH_STATE.pinAdminTemp = pinAdmin;
    document.getElementById("pinAdminModal").style.display = "none";
    document.getElementById("scriptUrlInput").value = getExecUrl();
    if (typeof window.refrescarResumenAjustesDxf === "function") window.refrescarResumenAjustesDxf();
    document.getElementById("ajustesModal").style.display = "flex";
  } catch (err) {
    errEl.textContent = "Error validando PIN: " + (err.message || "Sin conexión");
    errEl.style.display = "block";
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar en Ajustes";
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

async function forzarRecargaPWA() {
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

// ==================== EXIF Y COMPRESIÓN DE IMÁGENES ====================
async function leerExifFoto(file) {
  let lat = null, lng = null, dateMs = null, hasCameraMeta = false, hasExifDate = false;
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

  if (!dateMs) dateMs = file.lastModified || Date.now();

  return { lat, lng, dateMs, hasExifDate, hasCameraMeta, fileName: file.name || "" };
}

function calcularNitidezCanvas(source, srcW, srcH) {
  try {
    const size = 128;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const gray = new Float32Array(size * size);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    let sum = 0, sumSq = 0, n = 0;
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const idx = y * size + x;
        const lap = (4 * gray[idx]) - gray[idx - 1] - gray[idx + 1] - gray[idx - size] - gray[idx + size];
        sum += lap;
        sumSq += lap * lap;
        n++;
      }
    }
    const mean = sum / n;
    return (sumSq / n) - (mean * mean);
  } catch (_) {
    return 999;
  }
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

async function comprimirImagen(fileOrBlob, maxDim = 1280, quality = 0.72, mejorarContraste = false) {
  const dec = await decodificarImagen(fileOrBlob);
  try {
    let w = dec.width;
    let h = dec.height;
    const ratio = Math.min(1, maxDim / Math.max(w, h));
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (mejorarContraste) ctx.filter = "contrast(1.16) saturate(1.06)";
    ctx.drawImage(dec.source, 0, 0, w, h);

    const blurScore = mejorarContraste ? 999 : calcularNitidezCanvas(dec.source, dec.width, dec.height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const base64 = dataUrl.split(",")[1];
    const blob = await new Promise(res => canvas.toBlob(b => res(b), "image/jpeg", quality));

    return { blob, base64, dataUrl, width: w, height: h, blurScore };
  } finally {
    dec.cleanup();
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result || "").split(",")[1] || "");
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// ==================== GPS EN VIVO Y GEOLOCALIZACIÓN ====================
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

function iniciarGpsVivo() {
  if (!navigator.geolocation) {
    const txt = document.getElementById("gpsLiveText");
    if (txt) txt.textContent = "GPS no disponible";
    return;
  }
  navigator.geolocation.watchPosition(
    pos => {
      FTTH_STATE.gpsLive = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        acc: Math.round(pos.coords.accuracy || 0),
        ts: Date.now(),
        ok: true
      };
      const dot = document.getElementById("gpsLiveDot");
      const txt = document.getElementById("gpsLiveText");
      if (dot) dot.style.backgroundColor = FTTH_STATE.gpsLive.acc <= 25 ? "#34d399" : "#fbbf24";
      if (txt) txt.textContent = `GPS ±${FTTH_STATE.gpsLive.acc} m`;
      if (typeof window.onGpsActualizado === "function") window.onGpsActualizado(FTTH_STATE.gpsLive);
    },
    () => {
      const dot = document.getElementById("gpsLiveDot");
      const txt = document.getElementById("gpsLiveText");
      if (dot) dot.style.backgroundColor = "#f87171";
      if (txt) txt.textContent = "Sin señal GPS";
    },
    { enableHighAccuracy: true, maximumAge: 6000, timeout: 15000 }
  );
}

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
      if (d <= 8000 && (!mejor || d < mejor.dist)) {
        mejor = { pueblo: p.pueblo, provincia: p.provincia, distMin: d, cercanos: [] };
      }
    }
  });
  return mejor;
}

// ==================== MENÚ JERÁRQUICO DE PUEBLOS (SOLO 3 PROVINCIAS OFICIALES) ====================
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
    row.innerHTML = `<span>📍 ${escapeHtml(prov)}</span><span class="text-zinc-500 text-[11px]">${porProv[prov].length} ›</span>`;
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
  document.querySelectorAll(".custom-dd-menu").forEach(m => {
    if (m.id !== exceptMenuId) m.style.display = "none";
  });
  document.querySelectorAll(".dots-menu").forEach(m => { m.style.display = "none"; });
  if (typeof window.onCerrarRuletasCabecera === "function") {
    window.onCerrarRuletasCabecera();
  }
}

// ==================== VISOR ZOOM UNIVERSAL (NO CIERRA AL SOLTAR ARRASTRE) ====================
function aplicarTransformZoom() {
  const z = FTTH_STATE.zoom;
  const img = document.getElementById("zoomImg");
  const pill = document.getElementById("zoomScalePill");
  if (!img) return;

  z.scale = Math.max(1, Math.min(5, z.scale));
  if (z.scale <= 1.02) {
    z.scale = 1;
    z.tx = 0;
    z.ty = 0;
  } else {
    const maxPanX = (window.innerWidth * (z.scale - 1)) * 0.65;
    const maxPanY = (window.innerHeight * (z.scale - 1)) * 0.65;
    z.tx = Math.max(-maxPanX, Math.min(maxPanX, z.tx));
    z.ty = Math.max(-maxPanY, Math.min(maxPanY, z.ty));
  }

  img.style.transform = `translate3d(${z.tx}px, ${z.ty}px, 0) scale(${z.scale})`;
  if (pill) {
    pill.style.display = z.scale > 1.05 ? "block" : "none";
    pill.textContent = `${z.scale.toFixed(1)}x ↺`;
  }
}

function resetZoomView() {
  FTTH_STATE.zoom.scale = 1;
  FTTH_STATE.zoom.tx = 0;
  FTTH_STATE.zoom.ty = 0;
  aplicarTransformZoom();
}

function iniciarEventosZoomUniversal() {
  const z = FTTH_STATE.zoom;
  if (z.inited) return;
  const vp = document.getElementById("zoomViewport");
  const img = document.getElementById("zoomImg");
  if (!vp || !img) return;
  z.inited = true;

  const dist2 = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

  // Clicar/soltar sobre la foto NUNCA cierra el zoom
  img.addEventListener("click", e => e.stopPropagation());

  // Clicar fuera de la foto (fondo negro) cierra SOLO si no acabas de arrastrar
  vp.addEventListener("click", e => {
    if (z.justDragged) {
      z.justDragged = false;
      return;
    }
    if (e.target === vp) cerrarZoom();
  });

  // Rueda del ratón en PC (zoom fluido)
  vp.addEventListener("wheel", e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 0.85;
    z.scale = Math.max(1, Math.min(5, z.scale * factor));
    aplicarTransformZoom();
  }, { passive: false });

  // Doble clic en PC
  img.addEventListener("dblclick", e => {
    e.stopPropagation();
    if (z.scale > 1.2) resetZoomView();
    else { z.scale = 2.5; aplicarTransformZoom(); }
  });

  // Arrastre con ratón en PC cuando hay zoom
  img.addEventListener("mousedown", e => {
    if (z.scale <= 1) return;
    e.preventDefault();
    e.stopPropagation();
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
    aplicarTransformZoom();
  });

  window.addEventListener("mouseup", () => {
    if (!z.dragging) return;
    z.dragging = false;
    img.classList.remove("dragging");
    if (z.movedDuringDrag) {
      z.justDragged = true;
      setTimeout(() => { z.justDragged = false; }, 140);
    }
    z.movedDuringDrag = false;
  });

  // Táctil móvil: pellizco (2 dedos), pan (1 dedo en >1x), swipe (1 dedo en 1x) y doble toque
  vp.addEventListener("touchstart", e => {
    if (e.touches.length === 2) {
      e.preventDefault();
      z.pinchStartDist = dist2(e.touches[0], e.touches[1]);
      z.pinchStartScale = z.scale;
      z.justDragged = true;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      const now = Date.now();
      if (e.target === img && now - z.lastTapTs < 280) {
        z.lastTapTs = 0;
        if (z.scale > 1.2) resetZoomView();
        else { z.scale = 2.5; aplicarTransformZoom(); }
        return;
      }
      z.lastTapTs = now;
      z.swipeStartX = t.clientX;
      z.panStartX = t.clientX;
      z.panStartY = t.clientY;
      z.panOriginX = z.tx;
      z.panOriginY = z.ty;
      z.movedDuringDrag = false;
    }
  }, { passive: false });

  vp.addEventListener("touchmove", e => {
    if (e.touches.length === 2 && z.pinchStartDist > 0) {
      e.preventDefault();
      const d = dist2(e.touches[0], e.touches[1]);
      z.scale = Math.max(1, Math.min(5, z.pinchStartScale * (d / z.pinchStartDist)));
      z.justDragged = true;
      aplicarTransformZoom();
    } else if (e.touches.length === 1 && z.scale > 1) {
      e.preventDefault();
      const t = e.touches[0];
      const dx = t.clientX - z.panStartX;
      const dy = t.clientY - z.panStartY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) z.movedDuringDrag = true;
      z.tx = z.panOriginX + dx;
      z.ty = z.panOriginY + dy;
      aplicarTransformZoom();
    }
  }, { passive: false });

  vp.addEventListener("touchend", e => {
    if (e.touches.length < 2) z.pinchStartDist = 0;
    if (z.movedDuringDrag) {
      z.justDragged = true;
      setTimeout(() => { z.justDragged = false; }, 160);
      z.movedDuringDrag = false;
    } else if (z.justDragged && e.touches.length === 0) {
      setTimeout(() => { z.justDragged = false; }, 160);
    }
    if (e.touches.length === 0 && e.changedTouches.length === 1 && z.scale === 1) {
      const dx = e.changedTouches[0].clientX - z.swipeStartX;
      if (Math.abs(dx) > 52) navegarZoom(dx < 0 ? 1 : -1);
    }
  });
}

function abrirZoomLista(lista, idxInicial = 0) {
  if (!lista || !lista.length) return;
  iniciarEventosZoomUniversal();
  FTTH_STATE.zoom.lista = lista;
  FTTH_STATE.zoom.idx = Math.max(0, Math.min(lista.length - 1, idxInicial));
  renderZoomActual();
  document.getElementById("zoomModal").style.display = "flex";
}

function abrirZoomSimple(src, caption = "") {
  abrirZoomLista([{ src, caption }], 0);
}

function renderZoomActual() {
  const z = FTTH_STATE.zoom;
  const item = z.lista[z.idx];
  if (!item) return;
  resetZoomView();
  document.getElementById("zoomImg").src = item.src;
  const cap = document.getElementById("zoomCaption");
  const textoCap = item.caption ? (z.lista.length > 1 ? `${item.caption} (${z.idx + 1}/${z.lista.length})` : item.caption) : "";
  cap.textContent = textoCap;
  cap.style.display = textoCap ? "block" : "none";
  document.getElementById("zoomPrevBtn").style.display = z.lista.length > 1 ? "flex" : "none";
  document.getElementById("zoomNextBtn").style.display = z.lista.length > 1 ? "flex" : "none";
}

function navegarZoom(dir) {
  const z = FTTH_STATE.zoom;
  if (z.lista.length <= 1) return;
  z.idx = (z.idx + dir + z.lista.length) % z.lista.length;
  renderZoomActual();
}

function cerrarZoom() {
  document.getElementById("zoomModal").style.display = "none";
  document.getElementById("zoomImg").src = "";
  resetZoomView();
}

document.addEventListener("keydown", e => {
  const zm = document.getElementById("zoomModal");
  if (zm && zm.style.display === "flex") {
    if (e.key === "Escape") cerrarZoom();
    else if (e.key === "ArrowLeft") navegarZoom(-1);
    else if (e.key === "ArrowRight") navegarZoom(1);
    else if (e.key === "+" || e.key === "=") { FTTH_STATE.zoom.scale *= 1.25; aplicarTransformZoom(); }
    else if (e.key === "-") { FTTH_STATE.zoom.scale *= 0.8; aplicarTransformZoom(); }
    else if (e.key === "0") resetZoomView();
  }
});

// ==================== BOTÓN ATRÁS NATIVO ANDROID (SIN BUCLES) ====================
window.handleAndroidBack = function () {
  if (document.getElementById("zoomModal")?.style.display === "flex") {
    cerrarZoom();
    return "HANDLED";
  }
  const modales = [
    "pinAdminModal", "ajustesModal", "confirmarSubidaModal",
    "confirmarRestaurarModal", "avisoCambioCompletarModal", "historialModal",
    "potenciaModal", "addFotoModal", "fotosDriveModal", "moverFotoModal"
  ];
  for (const id of modales) {
    const el = document.getElementById(id);
    if (el && el.style.display === "flex") {
      el.style.display = "none";
      return "HANDLED";
    }
  }
  const mp = document.getElementById("mapaPopupElemento");
  if (mp && mp.style.display === "block") {
    cerrarPopupMapa();
    return "HANDLED";
  }
  if (FTTH_STATE.tabActual !== "rafaga" && typeof window.cambiarTab === "function") {
    window.cambiarTab("rafaga");
    return "HANDLED";
  }
  return "EXIT";
};

// ==================== DETECCIÓN DE CONEXIÓN Y SERVICE WORKER ====================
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
}
