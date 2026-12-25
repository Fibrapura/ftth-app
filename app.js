// ============================================================================
// FTTH STUDIO PRO v5.6.4 — APP.JS (PARTE 1 DE 4)
// Dock superior limpio, FAB flotante Subir (N), ayuda vacía 3s + histéresis GPS,
// arranque, APK v5.5, compartir con foco arriba, swipe 3 pestañas, cámara y Potencia
// ============================================================================

const VENTANA_AGRUPACION_MS = 45 * 60000;
const DIST_MISMA_CAJA_M = 25;
const DIST_ELASTICA_TECHO_M = 30;
const DRIVE_REG_TTL_LISTADO_MS = 90000;
const OCR_TIMEOUT_SINGLE_MS = 10000;
const OCR_TIMEOUT_BATCH_MS = 16000;
const DRIVE_CAJA_TTL_MS = 120000;
const DHASH_MISMA_FOTO_MAX_BITS = 6;
const DRIVE_DHASH_MAX_CONCURRENCY = 2;
const GPS_BANNER_ENTER_M = 15;
const GPS_BANNER_EXIT_M = 25;
const GPS_BANNER_EXIT_HOLD_MS = 3000;
const DRIVE_THUMB_TIMEOUT_MS = 15000;
const DRIVE_THUMB_CONCURRENCY = 3;

const APP_DATA = {
  cards: [],
  expandedCardIds: new Set(),
  focusedCardId: null,
  dockObserver: null,
  dockScrollTimer: null,
  orphanPhotos: [],
  vistaPendienteInput: "Cerrada",
  proximaFotoEsExtra: false,
  targetCardIdInput: null,
  targetModeInput: "AUTO", // "CARD_VIEW" | "CARD_MULTI" | "IMPORT" | "NEW_CARD_VIEW"
  addFotoCtx: null,
  dupDriveModalCtx: null,
  ocrPopoverCtx: null,
  reemplazoBorrosaCtx: null,
  cardPendienteDesbloqueoId: null,
  cardPendienteCerrarId: null,
  ruletaAbiertaCardId: null,
  vistaMenuCtx: null,
  dotsMenuCtx: null,
  consolidacionPendienteOcr: false,
  tabAnimTimer: null,
  swipeTabsActive: false,
  blobCleanupTimer: null,
  blobUrls: new Map(),
  driveThumbUrls: new Map(),
  driveThumbInFlight: new Map(),
  driveDHashCache: new Map(),
  driveDHashInFlight: new Set(),
  driveDHashQueue: [],
  driveDHashActive: 0,
  uploadSigMatchCache: new Map(),
  driveCajaCache: new Map(),
  driveCajaInFlight: new Map(),
  driveCheckTimers: new Map(),
  bgCompressQueue: [],
  bgCompressRunning: false,
  ocrQueue: [],
  ocrRunning: false,
  subiendo: false,
  subiendoClaves: new Set(),
  deletingDriveIds: new Set(),
  confirmacionPendiente: null,
  colaOffline: [],
  historial: [],
  notifPendiente: null,
  appInicializada: false,
  sharedImportando: false,
  sharedFocusCardId: null,
  gpsEmptyCard: null,
  gpsHysteresis: { fueraCount: 0, fueraDesdeTs: 0 },
  emptyHelpTimer: null,
  emptyHelpHideTimer: null,
  emptyHelpShownCycle: false,
  listadoSyncing: false,
  listadoThumbGen: 0,
  listado: {
    pueblo: localStorage.getItem("ftth_last_pueblo") || "Águilas",
    provincia: localStorage.getItem("ftth_last_prov") || "Murcia",
    filtroEstado: "TODAS",
    busqueda: "",
    nivel: "ROOT", // ROOT | RA | NODOS | NODO_DETALLE
    nodoSeleccionado: null,
    expandidoCodigo: null,
    limiteBusqueda: 60,
    puebloElegidoManual: false,
    autoNodoAplicado: false,
    entradoPorGps: false,
    animDir: ""
  },
  moverModalCtx: null,
  mlKitCallbacks: new Map()
};

const ORDEN_TABS = ["cajas", "mapa", "listado"];

const VISTAS_CTO = [
  { val: "Abierta", short: "Abi", opcional: false },
  { val: "Cerrada", short: "Cer", opcional: false },
  { val: "Potencia", short: "Pot", opcional: false },
  { val: "Panorámica", short: "Pan", opcional: false }
];

const VISTAS_NO_CTO = [
  { val: "Abierta", short: "Abi", opcional: false },
  { val: "Cerrada", short: "Cer", opcional: false },
  { val: "Panorámica", short: "Pan", opcional: false }
];

function escapeJsAttr(str) {
  return escapeHtml(
    String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, " ")
  );
}

function todasLasTarjetas() {
  return Array.isArray(APP_DATA.cards) ? APP_DATA.cards : [];
}

function buscarTarjetaPorId(cardId) {
  if (!cardId) return null;
  return APP_DATA.cards.find(c => c.id === cardId) || null;
}

function moverTarjetaAlInicio(cardId) {
  if (!cardId) return null;
  const idx = APP_DATA.cards.findIndex(c => c.id === cardId);
  if (idx === -1) return null;
  if (idx > 0) {
    const [card] = APP_DATA.cards.splice(idx, 1);
    APP_DATA.cards.unshift(card);
  }
  return APP_DATA.cards[0] || null;
}

function esTarjetaDesplegada(cardId) {
  return Boolean(cardId && APP_DATA.expandedCardIds.has(cardId));
}

function obtenerTarjetaEnfocadaDock() {
  if (!APP_DATA.cards.length || APP_DATA.expandedCardIds.size === 0) {
    APP_DATA.focusedCardId = null;
    return null;
  }
  if (APP_DATA.focusedCardId && APP_DATA.expandedCardIds.has(APP_DATA.focusedCardId)) {
    const c = buscarTarjetaPorId(APP_DATA.focusedCardId);
    if (c) return c;
  }
  const primeraExp = APP_DATA.cards.find(c => APP_DATA.expandedCardIds.has(c.id)) || null;
  APP_DATA.focusedCardId = primeraExp ? primeraExp.id : null;
  return primeraExp;
}

function obtenerTarjetaActiva() {
  const foc = obtenerTarjetaEnfocadaDock();
  if (foc) return foc;
  return APP_DATA.cards.length ? APP_DATA.cards[0] : null;
}

function sincronizarEstadoVisualFocoDock() {
  const targetId = APP_DATA.focusedCardId;
  document.querySelectorAll("#contenedorCajas .element-card").forEach(dom => {
    const cid = dom.getAttribute("data-card-id");
    dom.classList.toggle("card-dock-focused", Boolean(targetId && cid === targetId && esTarjetaDesplegada(cid)));
  });
  renderCaptureDockSuperior();
}

function enfocarTarjetaEnDock(cardId) {
  if (!cardId || !esTarjetaDesplegada(cardId)) return;
  if (APP_DATA.focusedCardId === cardId) return;
  APP_DATA.focusedCardId = cardId;
  sincronizarEstadoVisualFocoDock();
}

// Plegado/desplegado libre con anclaje estricto en Y (sin saltos verticales)
function toggleExpandCard(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;

  const scrollEl = document.getElementById("cajasScrollArea");
  const cardDomBefore = document.getElementById(`cardDom_${cardId}`);
  const topBefore = cardDomBefore ? cardDomBefore.getBoundingClientRect().top : null;

  if (APP_DATA.expandedCardIds.has(cardId)) {
    if (APP_DATA.ruletaAbiertaCardId === cardId) {
      window.onCerrarRuletasCabecera();
    }
    APP_DATA.expandedCardIds.delete(cardId);
    if (APP_DATA.focusedCardId === cardId) {
      const otra = APP_DATA.cards.find(c => APP_DATA.expandedCardIds.has(c.id));
      APP_DATA.focusedCardId = otra ? otra.id : null;
    }
  } else {
    APP_DATA.expandedCardIds.add(cardId);
    APP_DATA.focusedCardId = cardId;
  }

  renderTarjetas();

  if (scrollEl && topBefore !== null) {
    const cardDomAfter = document.getElementById(`cardDom_${cardId}`);
    if (cardDomAfter) {
      const topAfter = cardDomAfter.getBoundingClientRect().top;
      const delta = topAfter - topBefore;
      if (Math.abs(delta) > 0.5) {
        scrollEl.scrollTop += delta;
      }
    }
  }

  guardarSesionLocal();
}

function expandirYEnfocarTarjeta(cardId) {
  if (!cardId || !buscarTarjetaPorId(cardId)) return;
  APP_DATA.expandedCardIds.add(cardId);
  APP_DATA.focusedCardId = cardId;
}

function eliminarTarjetaPorId(cardId) {
  APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== cardId);
  APP_DATA.expandedCardIds.delete(cardId);
  if (APP_DATA.focusedCardId === cardId) {
    const otra = APP_DATA.cards.find(c => APP_DATA.expandedCardIds.has(c.id));
    APP_DATA.focusedCardId = otra ? otra.id : null;
  }
}

function obtenerClaveElementoCard(card) {
  if (!card || !card.pueblo || !card.codigo) return "";
  return `${normTexto(card.pueblo)}|${String(card.codigo).trim().toUpperCase()}`;
}

function sanearVistasDeCardSegunTipo(card) {
  if (!card || esElementoConPotencia(card.tipo)) return false;
  let cambio = false;
  card.fotos = (card.fotos || []).filter(f => {
    if (f.esCopiaPotencia) {
      cambio = true;
      return false;
    }
    if (f.vista === "Potencia") {
      f.vista = "Abierta";
      f.lecturaDbm = "";
      cambio = true;
    }
    return true;
  });
  return cambio;
}

function fusionarTarjetaEnDestino(dest, origen, esUnionManual = false) {
  if (!dest || !origen || dest.id === origen.id) return;
  if (!dest.pueblo && origen.pueblo) {
    dest.pueblo = origen.pueblo;
    dest.provincia = origen.provincia;
    dest.prefijoRA = origen.prefijoRA;
  }
  if (dest.lat === null && origen.lat !== null) {
    dest.lat = origen.lat;
    dest.lng = origen.lng;
    dest.gpsAcc = origen.gpsAcc ?? null;
  }

  if (esUnionManual) {
    // Blindar la identidad de la caja destino para que nunca se renombre al recibir fotos
    if (dest.codigo) {
      dest.editadoManual = true;
      dest.identidadFijada = true;
    }
  } else {
    if (origen.bloqueadaCompletar) dest.bloqueadaCompletar = true;
    if (origen.editadoManual) dest.editadoManual = true;
    if (origen.identidadFijada) dest.identidadFijada = true;
    if (origen.dxfAsignado) dest.dxfAsignado = true;
  }

  if (origen.folderId && !dest.folderId && (!esUnionManual || !dest.codigo || dest.codigo === origen.codigo)) {
    dest.folderId = origen.folderId;
    dest.folderUrl = origen.folderUrl;
  }
  if (!esUnionManual && Array.isArray(origen.cloudFotos) && origen.cloudFotos.length > 0) {
    const existentes = new Set((dest.cloudFotos || []).map(x => x.fileId));
    if (!Array.isArray(dest.cloudFotos)) dest.cloudFotos = [];
    origen.cloudFotos.forEach(cf => {
      if (!existentes.has(cf.fileId)) dest.cloudFotos.push(cf);
    });
  }

  const idsExistentes = new Set(dest.fotos.map(x => x.id));
  origen.fotos.forEach(f => {
    if (!idsExistentes.has(f.id)) {
      f.ancladaEnCardId = dest.id;
      if (esUnionManual) {
        f.movidaManual = true;
        f.driveDecision = "";
        f.driveTargetNum = 0;
      }
      dest.fotos.push(f);
    }
  });
  dest.separadaManual = false;
  sanearVistasDeCardSegunTipo(dest);
  recalcularIdentidadYAlertasTarjeta(dest);
}

// ==================== AYUDA PLANA CENTRADA (FADE-OUT 3s) ====================
function cancelarTimersAyudaVacia() {
  clearTimeout(APP_DATA.emptyHelpTimer);
  clearTimeout(APP_DATA.emptyHelpHideTimer);
  APP_DATA.emptyHelpTimer = null;
  APP_DATA.emptyHelpHideTimer = null;
}

function ocultarAyudaVaciaCajas() {
  cancelarTimersAyudaVacia();
  APP_DATA.emptyHelpShownCycle = false;
  const el = document.getElementById("cajasEmptyState");
  if (el) {
    el.classList.remove("is-fading");
    el.style.display = "none";
    el.textContent = "";
  }
}

function programarAyudaVaciaCajas(forzarReinicio = false) {
  const el = document.getElementById("cajasEmptyState");
  if (!el) return;

  const estaVacia = APP_DATA.cards.length === 0 && APP_DATA.orphanPhotos.length === 0;
  if (!estaVacia || FTTH_STATE.tabActual !== "cajas") {
    ocultarAyudaVaciaCajas();
    return;
  }

  if (APP_DATA.emptyHelpShownCycle && !forzarReinicio) return;

  cancelarTimersAyudaVacia();
  APP_DATA.emptyHelpShownCycle = true;
  el.textContent = "Toca una vista arriba para abrir Cámara, mantén pulsado para Galería o importa varias cajas a la vez.";
  el.classList.remove("is-fading");
  el.style.display = "block";

  APP_DATA.emptyHelpTimer = setTimeout(() => {
    const node = document.getElementById("cajasEmptyState");
    if (!node || node.style.display === "none") return;
    node.classList.add("is-fading");
    APP_DATA.emptyHelpHideTimer = setTimeout(() => {
      const n2 = document.getElementById("cajasEmptyState");
      if (n2 && n2.classList.contains("is-fading")) {
        n2.style.display = "none";
      }
    }, 600);
  }, 3000);
}

// ==================== DOCK SUPERIOR LIMPIO (#cajasCaptureDock) Y FAB SUBIR ====================
function renderCaptureDockSuperior() {
  const dock = document.getElementById("cajasCaptureDock");
  if (!dock) return;

  const target = obtenerTarjetaEnfocadaDock();

  if (!target) {
    dock.innerHTML = `
      <div class="cajas-dock-inner">
        <div class="cajas-dock-head">
          <div class="cajas-dock-target">
            <span>📷</span>
            <span class="cajas-dock-code">Nueva caja</span>
          </div>
        </div>
        ${construirHtmlBarraVistas(null, "CTO")}
        <button type="button" class="btn-ui-capture btn-gal-dock" onclick="abrirImportarGaleriaCajas()">
          🖼️ Añadir desde galería
        </button>
      </div>
    `;
    return;
  }

  const prog = evaluarProgresoLocalTarjeta(target);
  const iconoHtml = construirIconoDiseno3Html(target.tipo, prog, { small: true });
  const titulo = formatearTituloElemento(target.tipo, target.codigo);

  dock.innerHTML = `
    <div class="cajas-dock-inner">
      <div class="cajas-dock-head">
        <div class="cajas-dock-target">
          ${iconoHtml}
          <span>📷</span>
          <span class="cajas-dock-code">${escapeHtml(titulo)}</span>
        </div>
      </div>
      ${construirHtmlBarraVistas(target, target.tipo)}
      <button type="button" class="btn-ui-capture btn-gal-dock" onclick="abrirGaleriaEnCard('${target.id}')">
        🖼️ Añadir desde galería
      </button>
    </div>
  `;
}

function renderDockContextual() {
  renderCaptureDockSuperior();
}

function renderUploadBarInferior() {
  const bar = document.getElementById("cajasUploadBar");
  const btn = document.getElementById("btnSubirGlobal");
  const scrollArea = document.getElementById("cajasScrollArea");
  if (!bar || !btn) return;

  const cards = APP_DATA.cards || [];
  const totalNuevasGlobal = cards.reduce((acc, c) => acc + c.fotos.filter(f => !f.cargando).length, 0);

  if (totalNuevasGlobal > 0) {
    bar.style.display = "flex";
    btn.textContent = `☁️ Subir (${totalNuevasGlobal})`;
    if (scrollArea) scrollArea.classList.add("has-fab");
  } else {
    bar.style.display = "none";
    if (scrollArea) scrollArea.classList.remove("has-fab");
  }
}

function recalcularTarjetaDominanteEnViewport() {
  if (APP_DATA.ruletaAbiertaCardId) return;
  if (APP_DATA.expandedCardIds.size <= 1) return;
  const scrollEl = document.getElementById("cajasScrollArea");
  if (!scrollEl) return;

  const vpRect = scrollEl.getBoundingClientRect();
  if (vpRect.height <= 0) return;

  let mejorId = null;
  let mejorScore = -Infinity;

  document.querySelectorAll("#contenedorCajas .element-card.is-expanded-card").forEach(el => {
    const cid = el.getAttribute("data-card-id");
    if (!cid || !APP_DATA.expandedCardIds.has(cid)) return;
    const r = el.getBoundingClientRect();
    const visTop = Math.max(vpRect.top, r.top);
    const visBot = Math.min(vpRect.bottom, r.bottom);
    const visH = Math.max(0, visBot - visTop);
    if (visH <= 0) return;

    const ratioVis = visH / Math.max(1, Math.min(r.height, vpRect.height));
    const distTop = Math.abs(r.top - (vpRect.top + 10));
    const bonusSuperior = Math.max(0, 1 - distTop / Math.max(1, vpRect.height)) * 180;
    const bonusCabeceraVisible = (r.top >= vpRect.top - 18 && r.top <= vpRect.top + vpRect.height * 0.45) ? 75 : 0;
    const score = (ratioVis * 110) + bonusSuperior + bonusCabeceraVisible;

    if (score > mejorScore) {
      mejorScore = score;
      mejorId = cid;
    }
  });

  if (mejorId && mejorId !== APP_DATA.focusedCardId) {
    APP_DATA.focusedCardId = mejorId;
    sincronizarEstadoVisualFocoDock();
  }
}

function configurarObservadorDockCajas() {
  if (APP_DATA.dockObserver) {
    try { APP_DATA.dockObserver.disconnect(); } catch (_) {}
    APP_DATA.dockObserver = null;
  }

  const scrollEl = document.getElementById("cajasScrollArea");
  if (!scrollEl) return;

  const cardsExp = scrollEl.querySelectorAll("#contenedorCajas .element-card.is-expanded-card");
  if (!cardsExp.length) return;

  if (typeof IntersectionObserver === "function") {
    APP_DATA.dockObserver = new IntersectionObserver(
      () => {
        recalcularTarjetaDominanteEnViewport();
      },
      {
        root: scrollEl,
        threshold: [0, 0.15, 0.35, 0.65, 1]
      }
    );
    cardsExp.forEach(el => APP_DATA.dockObserver.observe(el));
  }

  if (!scrollEl._ftthDockScrollBound) {
    scrollEl._ftthDockScrollBound = true;
    scrollEl.addEventListener("scroll", () => {
      clearTimeout(APP_DATA.dockScrollTimer);
      APP_DATA.dockScrollTimer = setTimeout(recalcularTarjetaDominanteEnViewport, 55);
    }, { passive: true });
  }
}

// ==================== DETECCIÓN GPS CON HISTÉRESIS REAL (<= 15 m / > 25 m SOSTENIDO) ====================
function detectarCajaUnicaGps15m() {
  const gps = FTTH_STATE.gpsLive;
  if (!gps || !gps.ok || typeof gps.lat !== "number" || typeof gps.lng !== "number") return null;
  if (typeof gps.acc === "number" && gps.acc > 35) return null;
  const res = buscarPuebloYCercanosPorGps(gps.lat, gps.lng);
  if (!res || !Array.isArray(res.cercanos) || res.cercanos.length === 0) return null;
  const dentro15 = res.cercanos.filter(c => typeof c.dist === "number" && c.dist <= GPS_BANNER_ENTER_M);
  if (dentro15.length !== 1) return null;
  const unica = dentro15[0];
  const info = normalizarCodigoStrict(unica.codigo);
  return {
    pueblo: unica.pueblo,
    provincia: obtenerProvinciaDePueblo(unica.pueblo),
    codigo: info ? info.codigo : unica.codigo,
    tipo: unica.tipo || (info ? info.tipo : "CTO"),
    numNodo: info ? info.numNodo : (unica.numNodo || 1),
    numCaja: info ? info.numCaja : (unica.numCaja || 1),
    prefijoRA: info ? info.prefijo : obtenerPrefijoDePueblo(unica.pueblo),
    emp: unica.emp || "",
    lat: unica.lat,
    lng: unica.lng,
    dist: Math.round(unica.dist)
  };
}

function evaluarCajaGpsConHisteresis() {
  const gps = FTTH_STATE.gpsLive;
  const prev = APP_DATA.gpsEmptyCard;
  const hist = APP_DATA.gpsHysteresis;
  const ahora = Date.now();

  const directa = detectarCajaUnicaGps15m();
  if (directa) {
    hist.fueraCount = 0;
    hist.fueraDesdeTs = 0;
    APP_DATA.gpsEmptyCard = directa;
    return directa;
  }

  if (!prev) {
    hist.fueraCount = 0;
    hist.fueraDesdeTs = 0;
    return null;
  }

  if (!gps || !gps.ok || typeof gps.lat !== "number" || typeof gps.lng !== "number") {
    return prev;
  }

  if (typeof gps.acc === "number" && gps.acc > 50) {
    return prev;
  }

  const dActual = (typeof prev.lat === "number" && typeof prev.lng === "number")
    ? distanciaMetros(gps.lat, gps.lng, prev.lat, prev.lng)
    : Infinity;

  if (dActual <= GPS_BANNER_EXIT_M) {
    hist.fueraCount = 0;
    hist.fueraDesdeTs = 0;
    APP_DATA.gpsEmptyCard = { ...prev, dist: Math.round(dActual) };
    return APP_DATA.gpsEmptyCard;
  }

  // Supera > 25 m: exigir confirmación sostenida (>= 2 lecturas o >= 3 s) antes de ocultar
  hist.fueraCount = (hist.fueraCount || 0) + 1;
  if (!hist.fueraDesdeTs) hist.fueraDesdeTs = ahora;

  if (hist.fueraCount >= 2 || (ahora - hist.fueraDesdeTs) >= GPS_BANNER_EXIT_HOLD_MS) {
    hist.fueraCount = 0;
    hist.fueraDesdeTs = 0;
    APP_DATA.gpsEmptyCard = null;
    return null;
  }

  return prev;
}

function saltarDesdeCajasAMapa(pueblo, codigo, tipo, lat, lng) {
  const tieneCoords = typeof lat === "number" && typeof lng === "number" && isFinite(lat) && isFinite(lng);
  cambiarTab("mapa");
  if (typeof window.enfocarElementoEnMapa === "function") {
    window.enfocarElementoEnMapa(pueblo, codigo, tipo, tieneCoords ? lat : null, tieneCoords ? lng : null);
  }
}

function hayAlgunModalAbierto() {
  const overlays = document.querySelectorAll(".modal-overlay");
  for (let i = 0; i < overlays.length; i++) {
    if (overlays[i].style.display === "flex") return true;
  }
  const op = document.getElementById("ocrMismatchPopover");
  if (op && op.style.display === "flex") return true;
  return false;
}

function resetearScrollVista(paneId) {
  const targetId = paneId === "vistaCajas" ? "cajasScrollArea" : paneId;
  const el = document.getElementById(targetId);
  if (el) {
    el.scrollTop = 0;
    requestAnimationFrame(() => { el.scrollTop = 0; });
  }
}

function tieneFotosLegiblesOcr(card) {
  if (!card) return false;
  return (card.fotos || []).some(f => !f.cargando && !f.esCopiaPotencia && f.vista !== "Panorámica");
}

function esTarjetaLeyendoOcr(card) {
  if (!card) return false;
  return (card.fotos || []).some(f => !f.cargando && (f.ocrEstado === "leyendo" || f.rescateActivo || f.dbmLeyendo));
}

function actualizarIndicadorLecturaEnTarjetaDOM(card) {
  if (!card) return;
  const btn = document.getElementById(`btnReleer_${card.id}`);
  if (!btn) return;
  const mostrar = tieneFotosLegiblesOcr(card);
  if (!mostrar) {
    btn.style.display = "none";
    return;
  }
  const leyendo = esTarjetaLeyendoOcr(card);
  btn.style.display = "inline-flex";
  btn.disabled = leyendo;
  btn.classList.toggle("is-reading", leyendo);
  btn.textContent = leyendo ? "⏳ Leyendo..." : "🔄 Releer";
}

function actualizarIndicadoresLecturaTodasTarjetas() {
  todasLasTarjetas().forEach(c => actualizarIndicadorLecturaEnTarjetaDOM(c));
}

// ==================== ARRANQUE INICIAL ====================
document.addEventListener("DOMContentLoaded", async () => {
  inicializarModoLigero();
  configurarDelegacionCamaraConHold();
  configurarDragDropYPortapapelesPC();
  configurarAtajosTecladoModales();
  configurarSwipeEntrePestanas();
  configurarCierreMenusFlotantesAlScroll();
  iniciarGpsVivo();

  await restaurarSesionLocal();
  await purgarRawBlobsHuerfanosAlInicio();
  await cargarHistorialLocal();
  await cargarColaOfflineLocal();
  if (typeof cargarDiccionarioGpsDesdeServidor === "function") {
    await cargarDiccionarioGpsDesdeServidor(false);
  }

  sincronizarEstadoColaNativa();
  APP_DATA.appInicializada = true;

  if (!FTTH_STATE.pin) {
    mostrarModalPin("");
  } else {
    actualizarBadgeConexion(navigator.onLine ? "Ajustes" : "Sin red", navigator.onLine);
    sincronizarInicioSilencioso();
    consumirNotificacionPendienteNativa();
    comprobarFotosCompartidasPendientes();
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    sincronizarEstadoColaNativa();
    if (FTTH_STATE.pin) {
      consumirNotificacionPendienteNativa();
      comprobarFotosCompartidasPendientes();
    }
    if (!tieneSubidaNativaV4() && navigator.onLine && FTTH_STATE.pin && APP_DATA.colaOffline.length > 0 && !APP_DATA.subiendo) {
      setTimeout(() => reintentarSubidaPendienteOffline(), 900);
    }
  }
});

let _scrollMenusBound = false;
function configurarCierreMenusFlotantesAlScroll() {
  if (_scrollMenusBound) return;
  _scrollMenusBound = true;
  const onScroll = () => {
    const vm = document.getElementById("vistaSelectorFloatMenu");
    if (vm && vm.style.display === "block" && typeof window.cerrarMenuSelectorVista === "function") {
      window.cerrarMenuSelectorVista();
    }
    const dm = document.getElementById("dotsFloatMenu");
    if (dm && dm.style.display === "block" && typeof window.cerrarMenuDotsFlotante === "function") {
      window.cerrarMenuDotsFlotante();
    }
    const op = document.getElementById("ocrMismatchPopover");
    if (op && op.style.display === "flex" && typeof window.cerrarOcrMismatchPopover === "function") {
      window.cerrarOcrMismatchPopover();
    }
  };
  ["cajasScrollArea", "vistaListado"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("scroll", onScroll, { passive: true });
  });
  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  window.addEventListener("resize", onScroll, { passive: true });
}

async function sincronizarInicioSilencioso() {
  if (!FTTH_STATE.pin || !navigator.onLine) return;
  try {
    const res = await apiGet({ action: "desbloquear" }, 15000);
    if (res && res.ok) {
      fusionarPueblosEnCatalogo();
      actualizarBadgeConexion("Ajustes", true);
      if (typeof cargarDiccionarioGpsDesdeServidor === "function") {
        cargarDiccionarioGpsDesdeServidor(true);
      }
      if (APP_DATA.colaOffline.length > 0 && !tieneSubidaNativaV4() && !APP_DATA.subiendo) {
        mostrarToast(`Reanudando ${plural(APP_DATA.colaOffline.length, "foto pendiente", "fotos pendientes")}...`);
        setTimeout(() => reintentarSubidaPendienteOffline(), 1000);
      }
      reanudarOcrPendienteSiExiste();
      todasLasTarjetas().forEach(c => programarConsultaDriveCard(c, 350));
    }
  } catch (err) {
    if (err.message === "PIN_INVALIDO") {
      cerrarSesionPin();
      mostrarModalPin("El PIN guardado ya no es válido.");
    } else {
      actualizarBadgeConexion("Sin red", false);
    }
  }
}

window.onAppDesbloqueada = async function () {
  if (typeof cargarDiccionarioGpsDesdeServidor === "function") {
    await cargarDiccionarioGpsDesdeServidor(true);
  }
  reanudarOcrPendienteSiExiste();
  todasLasTarjetas().forEach(c => programarConsultaDriveCard(c, 350));
  if (APP_DATA.notifPendiente) {
    const p = APP_DATA.notifPendiente;
    APP_DATA.notifPendiente = null;
    window.abrirElementoDesdeNotificacion(p);
    comprobarFotosCompartidasPendientes();
    return;
  }
  consumirNotificacionPendienteNativa();
  comprobarFotosCompartidasPendientes();
  if (FTTH_STATE.tabActual === "listado") {
    intentarAutoDetectarNodoEnListado();
    cargarRegistroDrivePueblo(false);
  }
  if (FTTH_STATE.tabActual === "mapa" && typeof iniciarOMostrarMapa === "function") iniciarOMostrarMapa();
  if (FTTH_STATE.tabActual === "cajas" && APP_DATA.cards.length === 0) renderTarjetas();
};

window.onGpsActualizado = function (gps) {
  if (typeof actualizarMarcadorUsuarioMapa === "function") {
    actualizarMarcadorUsuarioMapa(gps);
  }
  if (FTTH_STATE.tabActual === "cajas" && APP_DATA.cards.length === 0 && APP_DATA.orphanPhotos.length === 0) {
    const prev = APP_DATA.gpsEmptyCard;
    const prevSig = prev ? `${prev.pueblo}|${prev.codigo}|${prev.dist}` : "";
    const nueva = evaluarCajaGpsConHisteresis();
    const newSig = nueva ? `${nueva.pueblo}|${nueva.codigo}|${nueva.dist}` : "";
    if (prevSig !== newSig) {
      if (typeof renderSoloBannerGpsCajas === "function") renderSoloBannerGpsCajas();
      else renderTarjetas();
    }
  }
  if (
    FTTH_STATE.tabActual === "listado" &&
    !APP_DATA.listado.autoNodoAplicado &&
    !APP_DATA.listado.puebloElegidoManual &&
    APP_DATA.listado.nivel === "ROOT"
  ) {
    if (intentarAutoDetectarNodoEnListado()) {
      cargarRegistroDrivePueblo(false);
    }
  }
};

window.onRedRecuperada = function () {
  if (FTTH_STATE.pin && navigator.onLine) {
    reanudarOcrPendienteSiExiste();
    todasLasTarjetas().forEach(c => programarConsultaDriveCard(c, 450));
  }
  if (tieneSubidaNativaV4()) {
    try { window.AndroidFTTH.retryPendingUploads(); } catch (_) {}
    return;
  }
  if (APP_DATA.colaOffline.length > 0 && !APP_DATA.subiendo && FTTH_STATE.pin) {
    mostrarToast("Conexión recuperada · Subiendo cola...");
    setTimeout(() => reintentarSubidaPendienteOffline(), 1200);
  }
};

window.hayRuletaAbierta = function () {
  return Boolean(APP_DATA.ruletaAbiertaCardId);
};

window.onCerrarRuletasCabecera = function () {
  if (APP_DATA.ruletaAbiertaCardId) {
    if (window.FTTH_WHEEL && typeof window.FTTH_WHEEL.flush === "function") {
      window.FTTH_WHEEL.flush();
    }
    const cid = APP_DATA.ruletaAbiertaCardId;
    APP_DATA.ruletaAbiertaCardId = null;
    fusionarTarjetasSiCorresponde(cid);
    if (APP_DATA.consolidacionPendienteOcr) {
      APP_DATA.consolidacionPendienteOcr = false;
      consolidarTarjetasTrasOcr();
    }
    const card = buscarTarjetaPorId(cid);
    if (card) programarConsultaDriveCard(card, 300);
    guardarSesionYRender();
  }
};

// ==================== RECEPCIÓN DIRECTA DESDE COMPARTIR ANDROID (APK v5.5) ====================
function esPinModalBloqueando() {
  const pm = document.getElementById("pinModal");
  return Boolean(pm && pm.style.display === "flex");
}

function limpiarLoteCompartidoNativo(batchId) {
  if (!batchId) return;
  try {
    if (window.AndroidFTTH && typeof window.AndroidFTTH.clearSharedBatch === "function") {
      window.AndroidFTTH.clearSharedBatch(String(batchId));
    }
  } catch (_) {}
}

async function comprobarFotosCompartidasPendientes() {
  if (!APP_DATA.appInicializada || APP_DATA.sharedImportando) return;
  if (!FTTH_STATE.pin || esPinModalBloqueando()) return;
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.consumePendingSharedBatch !== "function") return;

  let batch = null;
  try {
    const raw = window.AndroidFTTH.consumePendingSharedBatch();
    if (!raw || typeof raw !== "string" || !raw.trim()) return;
    batch = JSON.parse(raw);
  } catch (_) {
    return;
  }

  if (!batch || !batch.batchId || !Array.isArray(batch.files) || batch.files.length === 0) {
    if (batch && batch.batchId) limpiarLoteCompartidoNativo(batch.batchId);
    return;
  }

  APP_DATA.sharedImportando = true;
  cerrarFlotantes();
  if (document.getElementById("zoomModal")?.style.display === "flex" && typeof cerrarZoom === "function") {
    cerrarZoom();
  }

  cambiarTab("cajas");
  resetearScrollVista("vistaCajas");
  const total = batch.files.length;
  mostrarToast(`📥 Importando ${plural(total, "foto compartida", "fotos compartidas")}...`, 2400);

  const filesDescargados = [];
  try {
    for (let i = 0; i < batch.files.length; i++) {
      const item = batch.files[i];
      if (!item || !item.url) continue;
      try {
        const resp = await fetch(item.url, { cache: "no-store" });
        if (!resp || !resp.ok) continue;
        const blob = await resp.blob();
        if (!blob || blob.size <= 0) continue;

        const mime = (item.type && item.type !== "image/*") ? item.type : (blob.type || "image/jpeg");
        const nombre = String(item.name || `compartida_${i + 1}.jpg`);
        const lastMod = Number(item.lastModified) > 0 ? Number(item.lastModified) : Date.now();
        filesDescargados.push(new File([blob], nombre, { type: mime, lastModified: lastMod }));
      } catch (_) {}
    }

    if (filesDescargados.length === 0) {
      mostrarToast("⚠️ No se pudieron leer las fotos compartidas", 3400);
      return;
    }

    APP_DATA.reemplazoBorrosaCtx = null;
    APP_DATA.proximaFotoEsExtra = false;
    APP_DATA.targetCardIdInput = null;
    APP_DATA.targetModeInput = "IMPORT";
    await procesarListaDeArchivos(filesDescargados, "COMPARTIR", "", null);
    resetearScrollVista("vistaCajas");
  } finally {
    limpiarLoteCompartidoNativo(batch.batchId);
    APP_DATA.sharedImportando = false;
    setTimeout(() => comprobarFotosCompartidasPendientes(), 120);
  }
}

window.onAndroidSharedPhotosReady = function () {
  comprobarFotosCompartidasPendientes();
};

// ==================== SWIPE HORIZONTAL 3 PESTAÑAS ====================
function configurarSwipeEntrePestanas() {
  const stage = document.getElementById("tabStage");
  if (!stage || stage._ftthSwipeBound) return;
  stage._ftthSwipeBound = true;

  let startX = 0;
  let startY = 0;
  let startTs = 0;
  let lastDx = 0;
  let eje = "";
  let tracking = false;
  let currTab = "";
  let currEl = null;
  let neighborTab = "";
  let neighborEl = null;
  let neighborDir = 0;
  let mapaPreparadoEnArrastre = false;
  let snapCleanupFn = null;
  let safetyResetTimer = null;

  const limpiarEstilosPanes = () => {
    ["vistaCajas", "vistaMapa", "vistaListado"].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.remove(
        "is-leaving", "is-swipe-neighbor", "is-swipe-dragging", "is-swipe-snap",
        "anim-in-right", "anim-out-left", "anim-in-left", "anim-out-right"
      );
      el.style.transform = "";
      el.style.transition = "";
      el.style.willChange = "";
    });
  };

  const resetTotalArrastre = () => {
    clearTimeout(APP_DATA.tabAnimTimer);
    clearTimeout(safetyResetTimer);
    safetyResetTimer = null;
    if (snapCleanupFn) {
      const fn = snapCleanupFn;
      snapCleanupFn = null;
      fn();
    }
    tracking = false;
    eje = "";
    lastDx = 0;
    mapaPreparadoEnArrastre = false;
    APP_DATA.swipeTabsActive = false;
    limpiarEstilosPanes();
    currEl = null;
    neighborEl = null;
    neighborTab = "";
    neighborDir = 0;
  };

  stage.addEventListener("touchstart", e => {
    if (APP_DATA.swipeTabsActive || snapCleanupFn) resetTotalArrastre();

    tracking = false;
    eje = "";
    lastDx = 0;
    mapaPreparadoEnArrastre = false;

    if (e.touches.length !== 1) return;
    if (FTTH_STATE.tabActual === "mapa") return;
    if (hayAlgunModalAbierto() || APP_DATA.ruletaAbiertaCardId) return;

    const target = e.target;
    if (target && typeof target.closest === "function") {
      if (target.closest(
        "#vistaMapa, #mapaCercanos, .wheel-drawer, #zoomModal, .modal-overlay, #ocrMismatchPopover, #cajasCaptureDock, #cajasUploadBar, " +
        ".custom-dd-menu, #dotsFloatMenu, #vistaSelectorFloatMenu, .app-nav, input, textarea, select"
      )) {
        return;
      }
    }

    currTab = FTTH_STATE.tabActual;
    currEl = obtenerElementoVistaTab(currTab);
    if (!currEl) return;

    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startTs = Date.now();
    tracking = true;
  }, { passive: true });

  stage.addEventListener("touchmove", e => {
    if (!tracking) return;

    if (e.touches.length !== 1) {
      if (eje === "x") finalizarArrastre(true);
      else resetTotalArrastre();
      return;
    }

    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (!eje) {
      if (absY >= 10 && absY >= absX) {
        eje = "y";
        tracking = false;
        return;
      }
      if (absX < 10 || absX <= absY * 1.4) return;
      eje = "x";
      clearTimeout(APP_DATA.tabAnimTimer);
      clearTimeout(safetyResetTimer);
      cerrarFlotantes();

      if (FTTH_STATE.liteMode) {
        lastDx = dx;
        return;
      }

      limpiarEstilosPanes();
      APP_DATA.swipeTabsActive = true;
      currEl.classList.add("is-swipe-dragging");
      currEl.style.transition = "none";
      currEl.style.willChange = "transform";
    }

    if (eje !== "x") return;

    if (FTTH_STATE.liteMode) {
      lastDx = dx;
      return;
    }

    if (e.cancelable) e.preventDefault();

    const vw = stage.clientWidth || window.innerWidth || 360;
    const curIdx = ORDEN_TABS.indexOf(currTab);
    const dir = dx < 0 ? 1 : -1;
    const nextIdx = curIdx + dir;

    if (nextIdx < 0 || nextIdx >= ORDEN_TABS.length) {
      if (neighborEl) {
        neighborEl.classList.remove("is-swipe-neighbor", "is-swipe-dragging", "is-swipe-snap");
        neighborEl.style.transform = "";
        neighborEl.style.transition = "";
        neighborEl.style.willChange = "";
        neighborEl = null;
        neighborTab = "";
        neighborDir = 0;
      }
      const resist = Math.max(-vw * 0.14, Math.min(vw * 0.14, dx * 0.18));
      lastDx = resist;
      currEl.style.transform = `translate3d(${resist}px, 0, 0)`;
      return;
    }

    const wantedTab = ORDEN_TABS[nextIdx];
    if (neighborTab !== wantedTab) {
      if (neighborEl) {
        neighborEl.classList.remove("is-swipe-neighbor", "is-swipe-dragging", "is-swipe-snap");
        neighborEl.style.transform = "";
        neighborEl.style.transition = "";
        neighborEl.style.willChange = "";
      }
      neighborTab = wantedTab;
      neighborDir = dir;
      neighborEl = obtenerElementoVistaTab(neighborTab);
      if (neighborEl) {
        neighborEl.scrollTop = 0;
        neighborEl.classList.add("is-swipe-neighbor", "is-swipe-dragging");
        neighborEl.style.transition = "none";
        neighborEl.style.willChange = "transform";
        if (neighborTab === "mapa" && !mapaPreparadoEnArrastre && typeof iniciarOMostrarMapa === "function") {
          mapaPreparadoEnArrastre = true;
          iniciarOMostrarMapa();
        }
      }
    }

    const clampedDx = Math.max(-vw, Math.min(vw, dx));
    lastDx = clampedDx;
    currEl.style.transform = `translate3d(${clampedDx}px, 0, 0)`;
    if (neighborEl) {
      const startOff = neighborDir > 0 ? vw : -vw;
      neighborEl.style.transform = `translate3d(${startOff + clampedDx}px, 0, 0)`;
    }
  }, { passive: false });

  function finalizarArrastre(forzarCancel = false) {
    if (!tracking && !APP_DATA.swipeTabsActive) return;

    if (FTTH_STATE.liteMode) {
      const fueX = eje === "x";
      const dx = lastDx;
      const dt = Math.max(1, Date.now() - startTs);
      tracking = false;
      eje = "";
      lastDx = 0;
      if (!forzarCancel && fueX && (Math.abs(dx) > 58 || (Math.abs(dx) > 36 && dt < 260))) {
        const curIdx = ORDEN_TABS.indexOf(currTab);
        const nextIdx = curIdx + (dx < 0 ? 1 : -1);
        if (nextIdx >= 0 && nextIdx < ORDEN_TABS.length) cambiarTab(ORDEN_TABS[nextIdx]);
      }
      return;
    }

    if (eje !== "x") {
      resetTotalArrastre();
      return;
    }
    tracking = false;

    const vw = stage.clientWidth || window.innerWidth || 360;
    const dt = Math.max(1, Date.now() - startTs);
    const dx = lastDx;
    const pasaUmbral = !forzarCancel &&
      Boolean(neighborEl && neighborTab) &&
      (Math.abs(dx) > vw * 0.24 || (Math.abs(dx) > 44 && dt < 280));

    const cEl = currEl;
    const nEl = neighborEl;
    const nTab = neighborTab;
    const nDir = neighborDir;

    if (pasaUmbral && nEl && nTab) {
      let terminado = false;
      const completarCambio = () => {
        if (terminado) return;
        terminado = true;
        clearTimeout(APP_DATA.tabAnimTimer);
        clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
        if (nEl) nEl.removeEventListener("transitionend", onEndCambio);
        snapCleanupFn = null;

        FTTH_STATE.tabActual = nTab;
        document.body.classList.toggle("mode-mapa", nTab === "mapa");

        ["vistaCajas", "vistaMapa", "vistaListado"].forEach(id => {
          const el = document.getElementById(id);
          if (!el) return;
          el.classList.remove(
            "is-active", "is-leaving", "is-swipe-neighbor", "is-swipe-dragging", "is-swipe-snap",
            "anim-in-right", "anim-out-left", "anim-in-left", "anim-out-right"
          );
          el.style.transform = "";
          el.style.transition = "";
          el.style.willChange = "";
        });

        nEl.classList.add("is-active");
        if (nTab !== "cajas") nEl.scrollTop = 0;

        currEl = null;
        neighborEl = null;
        neighborTab = "";
        neighborDir = 0;
        eje = "";
        lastDx = 0;
        APP_DATA.swipeTabsActive = false;

        actualizarEstadoGpsSegunContexto();
        actualizarBotonesTopBar();
        if (typeof actualizarIndicadorSyncMapa === "function") actualizarIndicadorSyncMapa();
        if (nTab === "cajas") {
          renderTarjetas();
          programarAyudaVaciaCajas(true);
        } else {
          ocultarAyudaVaciaCajas();
          if (nTab === "mapa") {
            if (typeof iniciarOMostrarMapa === "function") iniciarOMostrarMapa();
            setTimeout(() => {
              if (typeof _leafletMap !== "undefined" && _leafletMap) _leafletMap.invalidateSize();
            }, 80);
          } else if (nTab === "listado") {
            intentarAutoDetectarNodoEnListado();
            actualizarEtiquetaPuebloListado();
            cargarRegistroDrivePueblo(false);
          }
        }
      };

      const onEndCambio = ev => {
        if (ev.target === nEl && ev.propertyName === "transform") completarCambio();
      };
      snapCleanupFn = () => { if (nEl) nEl.removeEventListener("transitionend", onEndCambio); };

      document.getElementById("tabCajas")?.classList.toggle("active", nTab === "cajas");
      document.getElementById("tabMapa")?.classList.toggle("active", nTab === "mapa");
      document.getElementById("tabListado")?.classList.toggle("active", nTab === "listado");

      nEl.addEventListener("transitionend", onEndCambio);
      if (cEl) {
        cEl.classList.add("is-swipe-snap");
        cEl.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
        cEl.style.transform = `translate3d(${nDir > 0 ? -vw : vw}px, 0, 0)`;
      }
      nEl.classList.add("is-swipe-snap");
      nEl.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
      nEl.style.transform = `translate3d(0px, 0, 0)`;

      clearTimeout(APP_DATA.tabAnimTimer);
      APP_DATA.tabAnimTimer = setTimeout(completarCambio, 235);
      safetyResetTimer = setTimeout(() => { if (!terminado) completarCambio(); }, 320);
    } else {
      if (Math.abs(dx) < 2) {
        resetTotalArrastre();
        return;
      }
      let retornado = false;
      const completarRetorno = () => {
        if (retornado) return;
        retornado = true;
        clearTimeout(APP_DATA.tabAnimTimer);
        clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
        if (cEl) cEl.removeEventListener("transitionend", onEndRetorno);
        snapCleanupFn = null;
        resetTotalArrastre();
      };
      const onEndRetorno = ev => {
        if (ev.target === cEl && ev.propertyName === "transform") completarRetorno();
      };
      snapCleanupFn = () => { if (cEl) cEl.removeEventListener("transitionend", onEndRetorno); };

      if (cEl) {
        cEl.addEventListener("transitionend", onEndRetorno);
        cEl.classList.add("is-swipe-snap");
        cEl.style.transition = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)";
        cEl.style.transform = `translate3d(0px, 0, 0)`;
      }
      if (nEl) {
        nEl.classList.add("is-swipe-snap");
        nEl.style.transition = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)";
        nEl.style.transform = `translate3d(${nDir > 0 ? vw : -vw}px, 0, 0)`;
      }
      clearTimeout(APP_DATA.tabAnimTimer);
      APP_DATA.tabAnimTimer = setTimeout(completarRetorno, 225);
      safetyResetTimer = setTimeout(() => { if (!retornado) completarRetorno(); }, 300);
    }
  }

  window.addEventListener("touchend", () => {
    if (tracking || APP_DATA.swipeTabsActive) finalizarArrastre(false);
  }, { passive: true });
  window.addEventListener("touchcancel", () => {
    if (tracking || APP_DATA.swipeTabsActive) resetTotalArrastre();
  }, { passive: true });
  window.addEventListener("blur", () => {
    if (tracking || APP_DATA.swipeTabsActive) resetTotalArrastre();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (tracking || APP_DATA.swipeTabsActive)) resetTotalArrastre();
  });
}

// ==================== PC: DRAG & DROP, CTRL+V Y ATAJO ENTER ====================
let _ddPasteBound = false;
function configurarDragDropYPortapapelesPC() {
  if (_ddPasteBound) return;
  _ddPasteBound = true;

  const vista = document.getElementById("vistaCajas");
  if (vista) {
    const box = vista.querySelector(".box");
    vista.addEventListener("dragover", e => {
      e.preventDefault();
      if (box) box.classList.add("drop-active");
    });
    vista.addEventListener("dragleave", e => {
      if (!vista.contains(e.relatedTarget) && box) box.classList.remove("drop-active");
    });
    vista.addEventListener("drop", async e => {
      e.preventDefault();
      if (box) box.classList.remove("drop-active");
      const files = Array.from(e.dataTransfer?.files || []).filter(f => /^image\//i.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
      if (!files.length) return;

      const cardDom = e.target && e.target.closest ? e.target.closest("[data-card-id]") : null;
      const targetCid = cardDom ? cardDom.getAttribute("data-card-id") : null;
      APP_DATA.reemplazoBorrosaCtx = null;
      APP_DATA.targetCardIdInput = targetCid || null;
      APP_DATA.targetModeInput = targetCid ? "CARD_MULTI" : "IMPORT";
      await procesarListaDeArchivos(files, targetCid ? "CARD_MULTI" : "PAQUETE", "", null);
    });
  }

  document.addEventListener("paste", async e => {
    if (FTTH_STATE.tabActual !== "cajas") return;
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const items = Array.from(e.clipboardData?.items || []);
    const files = [];
    items.forEach(it => {
      if (it.kind === "file" && /^image\//i.test(it.type)) {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    });
    if (!files.length) return;
    e.preventDefault();
    APP_DATA.reemplazoBorrosaCtx = null;
    APP_DATA.targetCardIdInput = null;
    APP_DATA.targetModeInput = "IMPORT";
    await procesarListaDeArchivos(files, "PAQUETE", "", null);
  });
}

let _kbModalsBound = false;
function configurarAtajosTecladoModales() {
  if (_kbModalsBound) return;
  _kbModalsBound = true;

  document.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    if (document.getElementById("confirmDialogModal")?.style.display === "flex") return;
    const act = document.activeElement;
    if (act) {
      if (act.classList && act.classList.contains("wheel-inline-input")) return;
      if (act.tagName === "INPUT" || act.tagName === "TEXTAREA" || act.tagName === "SELECT") return;
    }

    if (document.getElementById("confirmarSubidaModal")?.style.display === "flex") {
      const btn = document.getElementById("btnEjecutarSubidaConfirmada");
      if (btn && !btn.disabled) { e.preventDefault(); ejecutarSubidaConfirmada(); }
    } else if (document.getElementById("confirmarRestaurarModal")?.style.display === "flex") {
      e.preventDefault(); ejecutarRestauracionPaginaConfirmada();
    } else if (document.getElementById("confirmarCerrarCajaModal")?.style.display === "flex") {
      e.preventDefault(); ejecutarCerrarCajaConfirmada();
    } else if (document.getElementById("avisoCambioCompletarModal")?.style.display === "flex") {
      e.preventDefault(); confirmarDesbloqueoCompletar();
    }
  });
}

// ==================== NAVEGACIÓN 3 PESTAÑAS Y «ATRÁS» DE LISTADO ====================
function retrocederNivelListado() {
  if (APP_DATA.listado.busqueda) {
    APP_DATA.listado.busqueda = "";
    const inp = document.getElementById("inputBuscarListado");
    if (inp) inp.value = "";
    APP_DATA.listado.expandidoCodigo = null;
    APP_DATA.listado.animDir = "back";
    resetearScrollVista("vistaListado");
    renderListadoExcel();
    return true;
  }

  if (APP_DATA.listado.nivel === "NODO_DETALLE") {
    APP_DATA.listado.entradoPorGps = false;
    APP_DATA.listado.nivel = "NODOS";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.expandidoCodigo = null;
    APP_DATA.listado.animDir = "back";
    resetearScrollVista("vistaListado");
    renderListadoExcel();
    return true;
  }

  if (APP_DATA.listado.nivel === "NODOS" || APP_DATA.listado.nivel === "RA") {
    APP_DATA.listado.entradoPorGps = false;
    APP_DATA.listado.nivel = "ROOT";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.expandidoCodigo = null;
    APP_DATA.listado.animDir = "back";
    resetearScrollVista("vistaListado");
    renderListadoExcel();
    return true;
  }

  return false;
}
window.retrocederNivelListado = retrocederNivelListado;

window.retrocederPasoApp = function () {
  if (FTTH_STATE.tabActual === "listado") {
    if (retrocederNivelListado()) return true;
    cambiarTab("cajas", true);
    return true;
  }

  if (FTTH_STATE.tabActual !== "cajas") {
    cambiarTab("cajas", true);
    return true;
  }
  return false;
};

function obtenerElementoVistaTab(tab) {
  if (tab === "mapa") return document.getElementById("vistaMapa");
  if (tab === "listado") return document.getElementById("vistaListado");
  return document.getElementById("vistaCajas");
}

function limpiarClasesAnimPestanas() {
  ["vistaCajas", "vistaMapa", "vistaListado"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove(
      "is-leaving", "is-swipe-neighbor", "is-swipe-dragging", "is-swipe-snap",
      "anim-in-right", "anim-out-left", "anim-in-left", "anim-out-right"
    );
    el.style.transform = "";
    el.style.transition = "";
    el.style.willChange = "";
  });
}

function cambiarTab(tab, omitirHistorial = false) {
  if (tab === "caja" || tab === "lotes" || tab === "rafaga") tab = "cajas";
  const prevTab = FTTH_STATE.tabActual;
  const cambioReal = prevTab !== tab;

  if (!omitirHistorial && cambioReal && typeof registrarPasoHistorialNavegador === "function") {
    registrarPasoHistorialNavegador();
  }

  clearTimeout(APP_DATA.tabAnimTimer);
  APP_DATA.swipeTabsActive = false;
  limpiarClasesAnimPestanas();

  const prevIdx = ORDEN_TABS.indexOf(prevTab);
  const nextIdx = ORDEN_TABS.indexOf(tab);
  let animDir = 0;
  if (cambioReal && !FTTH_STATE.liteMode && prevIdx !== -1 && nextIdx !== -1) {
    animDir = nextIdx > prevIdx ? 1 : -1;
  }

  FTTH_STATE.tabActual = tab;
  document.body.classList.toggle("mode-mapa", tab === "mapa");

  document.getElementById("tabCajas")?.classList.toggle("active", tab === "cajas");
  document.getElementById("tabMapa")?.classList.toggle("active", tab === "mapa");
  document.getElementById("tabListado")?.classList.toggle("active", tab === "listado");

  const prevEl = obtenerElementoVistaTab(prevTab);
  const nextEl = obtenerElementoVistaTab(tab);

  ["vistaCajas", "vistaMapa", "vistaListado"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el !== nextEl) el.classList.remove("is-active");
  });

  if (nextEl) {
    nextEl.classList.add("is-active");
    if (tab !== "cajas") {
      nextEl.scrollTop = 0;
      requestAnimationFrame(() => { nextEl.scrollTop = 0; });
    }
  }

  if (cambioReal && animDir !== 0 && prevEl && nextEl && prevEl !== nextEl) {
    prevEl.classList.add("is-leaving", animDir > 0 ? "anim-out-left" : "anim-out-right");
    nextEl.classList.add(animDir > 0 ? "anim-in-right" : "anim-in-left");
    APP_DATA.tabAnimTimer = setTimeout(() => {
      limpiarClasesAnimPestanas();
    }, 225);
  }

  cerrarFlotantes();
  actualizarEstadoGpsSegunContexto();
  actualizarBotonesTopBar();
  if (typeof actualizarIndicadorSyncMapa === "function") actualizarIndicadorSyncMapa();

  if (tab === "cajas") {
    renderTarjetas();
    if (cambioReal) programarAyudaVaciaCajas(true);
  } else {
    ocultarAyudaVaciaCajas();
    if (tab === "mapa") {
      if (typeof iniciarOMostrarMapa === "function") {
        iniciarOMostrarMapa();
        setTimeout(() => {
          if (typeof _leafletMap !== "undefined" && _leafletMap) _leafletMap.invalidateSize();
        }, FTTH_STATE.liteMode ? 60 : 240);
      }
    } else if (tab === "listado") {
      intentarAutoDetectarNodoEnListado();
      actualizarEtiquetaPuebloListado();
      cargarRegistroDrivePueblo(false);
    }
  }
}
window.cambiarTab = cambiarTab;

function actualizarBotonesTopBar() {
  const btnRest = document.getElementById("btnRestaurarEscondido");
  if (!btnRest) return;
  const hayContenido = APP_DATA.cards.length > 0 || APP_DATA.orphanPhotos.length > 0;
  if (FTTH_STATE.tabActual === "cajas" && hayContenido) {
    btnRest.style.display = "inline-flex";
    btnRest.textContent = APP_DATA.cards.length > 1 ? "↺ Vaciar cajas" : "↺ Vaciar";
  } else {
    btnRest.style.display = "none";
  }
}

// ==================== DISPARO DE CÁMARA + HOLD 600ms (UNIFICADO EN #vistaCajas) ====================
function lanzarCamaraConGps() {
  if (typeof congelarGpsAntesDeCamara === "function") {
    congelarGpsAntesDeCamara();
  }
  const cam = document.getElementById("camInput");
  if (cam) cam.click();
}

function configurarDelegacionCamaraConHold() {
  const root = document.getElementById("vistaCajas");
  if (!root || root._camHoldBound) return;
  root._camHoldBound = true;

  let activeBtn = null;
  let holdTimer = null;
  let holdDisparado = false;
  let canceladoPorScroll = false;
  let ignorarClickHasta = 0;
  let startX = 0;
  let startY = 0;

  const limpiar = () => {
    clearTimeout(holdTimer);
    holdTimer = null;
    if (activeBtn) activeBtn.classList.remove("holding");
    activeBtn = null;
  };

  root.addEventListener("pointerdown", e => {
    const btn = e.target && e.target.closest ? e.target.closest(".js-cam-vista-btn[data-vista]") : null;
    if (!btn || e.button === 2) return;

    limpiar();
    activeBtn = btn;
    holdDisparado = false;
    canceladoPorScroll = false;
    startX = e.clientX;
    startY = e.clientY;
    btn.classList.add("holding");

    const vista = btn.getAttribute("data-vista");
    const cid = btn.getAttribute("data-card-id") || null;

    holdTimer = setTimeout(() => {
      if (!activeBtn || canceladoPorScroll || APP_DATA.swipeTabsActive) return;
      holdDisparado = true;
      ignorarClickHasta = Date.now() + 500;
      activeBtn.classList.remove("holding");
      vibrarCorto(35);
      APP_DATA.reemplazoBorrosaCtx = null;
      APP_DATA.targetCardIdInput = cid;
      APP_DATA.targetModeInput = cid ? "CARD_VIEW" : "NEW_CARD_VIEW";
      APP_DATA.proximaFotoEsExtra = true;
      abrirGaleriaMultiVista(vista, cid);
    }, 600);
  });

  root.addEventListener("pointermove", e => {
    if (!activeBtn) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 14) {
      canceladoPorScroll = true;
      ignorarClickHasta = Date.now() + 300;
      limpiar();
    }
  });

  root.addEventListener("pointerup", () => {
    if (holdDisparado || canceladoPorScroll) ignorarClickHasta = Date.now() + 450;
    limpiar();
  });

  root.addEventListener("pointercancel", () => {
    ignorarClickHasta = Date.now() + 300;
    limpiar();
  });

  root.addEventListener("click", e => {
    const btn = e.target && e.target.closest ? e.target.closest(".js-cam-vista-btn[data-vista]") : null;
    if (!btn) return;
    e.stopPropagation();
    if (Date.now() < ignorarClickHasta || APP_DATA.swipeTabsActive) {
      e.preventDefault();
      return;
    }
    const vista = btn.getAttribute("data-vista");
    const cid = btn.getAttribute("data-card-id") || null;
    dispararBotonVistaCard(vista, cid);
  });

  root.addEventListener("contextmenu", e => {
    const btn = e.target && e.target.closest ? e.target.closest(".js-cam-vista-btn[data-vista]") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    limpiar();
    if (Date.now() < ignorarClickHasta) return;
    ignorarClickHasta = Date.now() + 500;
    const vista = btn.getAttribute("data-vista");
    const cid = btn.getAttribute("data-card-id") || null;
    APP_DATA.reemplazoBorrosaCtx = null;
    APP_DATA.targetCardIdInput = cid;
    APP_DATA.targetModeInput = cid ? "CARD_VIEW" : "NEW_CARD_VIEW";
    APP_DATA.proximaFotoEsExtra = true;
    abrirGaleriaMultiVista(vista, cid);
  });
}

function dispararBotonVistaCard(vista, cardId = null) {
  const card = cardId ? buscarTarjetaPorId(cardId) : null;
  if (card && !esElementoConPotencia(card.tipo) && vista === "Potencia") return;

  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetCardIdInput = card ? card.id : null;
  APP_DATA.targetModeInput = card ? "CARD_VIEW" : "NEW_CARD_VIEW";

  const yaTiene = Boolean(card && obtenerVistasHechasDeCard(card).has(vista));

  if (!yaTiene && vista === "Potencia" && card && esElementoConPotencia(card.tipo)) {
    const candidatas = obtenerCandidatasPotencia(card);
    if (candidatas.length > 0) {
      abrirModalPotenciaMinimalista(card);
      return;
    }
  }

  APP_DATA.proximaFotoEsExtra = yaTiene;
  APP_DATA.vistaPendienteInput = vista;
  lanzarCamaraConGps();
}

function repetirFotoBorrosa(cardId, fotoId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;

  APP_DATA.reemplazoBorrosaCtx = { cardId, fotoId, vista: foto.vista };
  APP_DATA.targetCardIdInput = cardId;
  APP_DATA.targetModeInput = "CARD_VIEW";
  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.vistaPendienteInput = foto.vista;
  lanzarCamaraConGps();
}

function abrirMenuNuevaCajaOImportar(event) {
  abrirMenuDotsFlotante(event, "top_new_box", [
    {
      label: "🖼️ Importar de galería (1 o varias)",
      onClick: () => abrirImportarGaleriaCajas()
    },
    {
      label: "➕ Nueva caja vacía",
      onClick: () => crearNuevaCajaManual()
    }
  ]);
}

function crearNuevaCajaManual() {
  const gpsDet = detectarCajaUnicaGps15m();
  const yaAbierta = gpsDet && APP_DATA.cards.find(c => c.pueblo === gpsDet.pueblo && c.codigo === gpsDet.codigo);
  const nueva = crearTarjetaNueva(
    (gpsDet && !yaAbierta)
      ? {
        tipo: gpsDet.tipo,
        numNodo: gpsDet.numNodo,
        numCaja: gpsDet.numCaja,
        prefijoRA: gpsDet.prefijoRA,
        codigo: gpsDet.codigo,
        pueblo: gpsDet.pueblo,
        provincia: gpsDet.provincia,
        lat: gpsDet.lat,
        lng: gpsDet.lng,
        dxfAsignado: true,
        mantenerVacia: true
      }
      : { mantenerVacia: true }
  );
  APP_DATA.cards.unshift(nueva);
  expandirYEnfocarTarjeta(nueva.id);
  resetearScrollVista("vistaCajas");
  guardarSesionYRender();
  if (nueva.pueblo && nueva.codigo) programarConsultaDriveCard(nueva, 200);
}

// ==================== PUENTE GALERÍA NATIVA (100 % COMPATIBLE APK v5.5) ====================
function sincronizarContextoGaleriaNativa(targetCardId = null) {
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.setLoadedPhotosContext !== "function") return;
  try {
    const items = [];
    todasLasTarjetas().forEach(c => {
      c.fotos.filter(f => !f.cargando && !f.esCopiaPotencia).forEach(f => {
        items.push({
          mediaId: Number(f.mediaId || 0),
          fileName: String(f.fileName || ""),
          dateMs: Number(f.dateMs || 0),
          cardId: c.id,
          inCaja: true,
          inLotes: false,
          label: "✓ En Cajas",
          toastMsg: "Ya está añadida en Cajas",
          inTarget: Boolean(targetCardId && c.id === targetCardId)
        });
      });
    });
    (APP_DATA.orphanPhotos || []).filter(f => !f.cargando).forEach(f => {
      items.push({
        mediaId: Number(f.mediaId || 0),
        fileName: String(f.fileName || ""),
        dateMs: Number(f.dateMs || 0),
        cardId: "ORPHAN",
        inCaja: true,
        inLotes: false,
        label: "✓ En Cajas",
        toastMsg: "Ya está añadida en Cajas",
        inTarget: false
      });
    });
    window.AndroidFTTH.setLoadedPhotosContext(JSON.stringify({
      targetCardId: targetCardId || "",
      targetScope: "caja",
      items
    }));
  } catch (_) {}
}

function abrirGaleriaMultiVista(vista, targetCardId = null) {
  APP_DATA.vistaPendienteInput = vista;
  APP_DATA.targetCardIdInput = targetCardId;
  APP_DATA.targetModeInput = targetCardId ? "CARD_VIEW" : "NEW_CARD_VIEW";
  sincronizarContextoGaleriaNativa(targetCardId);
  const inp = document.getElementById("vistaFileInput");
  if (inp) inp.click();
}

function abrirGaleriaEnCard(cardId) {
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetCardIdInput = cardId || null;
  APP_DATA.targetModeInput = cardId ? "CARD_MULTI" : "IMPORT";
  APP_DATA.proximaFotoEsExtra = false;
  sincronizarContextoGaleriaNativa(cardId);
  const inp = document.getElementById("cardGalMultiInput");
  if (inp) inp.click();
}

function abrirImportarGaleriaCajas() {
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetCardIdInput = null;
  APP_DATA.targetModeInput = "IMPORT";
  APP_DATA.proximaFotoEsExtra = false;
  sincronizarContextoGaleriaNativa(null);
  const inp = document.getElementById("paqueteInput");
  if (inp) inp.click();
}

window.onAndroidNativePhoto = async function (payloadJson) {
  try {
    const data = typeof payloadJson === "string" ? JSON.parse(payloadJson) : payloadJson;
    if (!data || !data.base64) return;
    const vista = data.vista || APP_DATA.vistaPendienteInput || "Cerrada";
    const bytes = base64ToBytes(data.base64);
    const blob = new Blob([bytes], { type: "image/jpeg" });
    const fileFake = new File([blob], data.fileName || `gal_${Date.now()}.jpg`, {
      type: "image/jpeg",
      lastModified: data.dateMs || Date.now()
    });
    const tieneLatLng = typeof data.lat === "number" && typeof data.lng === "number" && isFinite(data.lat) && isFinite(data.lng);
    const exifOverride = {
      lat: tieneLatLng ? data.lat : null,
      lng: tieneLatLng ? data.lng : null,
      gpsAcc: typeof data.gpsAcc === "number" ? data.gpsAcc : null,
      gpsFuente: tieneLatLng ? "EXIF" : "NONE",
      dateMs: data.dateMs || Date.now(),
      hasExifDate: Boolean(data.dateMs),
      hasCameraMeta: true,
      fileName: fileFake.name,
      fileSize: blob.size,
      mediaId: Number(data.mediaId || 0)
    };
    await procesarListaDeArchivos([fileFake], "ARCHIVO_VISTA", vista, [exifOverride]);
  } catch (err) {
    mostrarToast("Error leyendo foto: " + (err.message || err));
  }
};

// ==================== MINI-PANEL AÑADIR OTRA FOTO MISMA VISTA ====================
function anadirOtraFotoMismaVista(cardId, vista) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  if (!esElementoConPotencia(card.tipo) && vista === "Potencia") return;
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.addFotoCtx = { cardId, vista };
  document.getElementById("tituloAddFotoModal").textContent = `Añadir otra ${vista}`;
  abrirModalResetScroll("addFotoModal");
}

function elegirOrigenAddFoto(origen) {
  document.getElementById("addFotoModal").style.display = "none";
  const ctx = APP_DATA.addFotoCtx;
  APP_DATA.addFotoCtx = null;
  if (!ctx) return;

  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetCardIdInput = ctx.cardId;
  APP_DATA.targetModeInput = "CARD_VIEW";
  APP_DATA.proximaFotoEsExtra = true;
  APP_DATA.vistaPendienteInput = ctx.vista;

  if (origen === "CAMARA") {
    lanzarCamaraConGps();
  } else {
    abrirGaleriaMultiVista(ctx.vista, ctx.cardId);
  }
}

// ==================== POTENCIA BIDIRECCIONAL (SOLO CTO · CERO POTENCIA EN NODOS/EMPALMES) ====================
function esVistaAbiertaOCerrada(vistaRaw) {
  const v = normTexto(vistaRaw || "");
  return v.includes("abierta") || v.includes("cerrada");
}

function obtenerCandidatasPotencia(card) {
  if (!card || !esElementoConPotencia(card.tipo)) return [];
  const lista = [];

  (card.fotos || []).forEach(f => {
    if (f.cargando || f.esCopiaPotencia) return;
    if (f.vista === "Abierta" || f.vista === "Cerrada") {
      lista.push({
        origenTipo: "local",
        origenId: f.id,
        etiqueta: typeof obtenerEtiquetaVistaUnificada === "function" ? obtenerEtiquetaVistaUnificada(card, f, false) : f.vista,
        src: obtenerSrcFotoLocal(f),
        fileId: ""
      });
    }
  });

  (card.cloudFotos || []).forEach(cf => {
    if (esVistaAbiertaOCerrada(cf.vista || cf.nombre)) {
      lista.push({
        origenTipo: "cloud",
        origenId: cf.fileId,
        etiqueta: `☁️ ${typeof obtenerEtiquetaVistaUnificada === "function" ? obtenerEtiquetaVistaUnificada(card, cf, true) : (cf.vista || "Foto")}`,
        src: APP_DATA.driveThumbUrls.get(cf.fileId) || "",
        fileId: cf.fileId
      });
    }
  });

  return lista;
}

function buscarCopiaPotenciaDeOrigen(card, origenTipo, origenId) {
  if (!card || !esElementoConPotencia(card.tipo) || !Array.isArray(card.fotos) || !origenId) return null;
  return card.fotos.find(f =>
    !f.cargando &&
    f.vista === "Potencia" &&
    (origenTipo === "cloud" ? f.sourceCloudFileId === origenId : f.sourceFotoId === origenId)
  ) || null;
}

function toggleUsarFotoComoPotencia(cardId, origenTipo, origenId, cerrarModal = false) {
  const card = buscarTarjetaPorId(cardId);
  if (!card || !esElementoConPotencia(card.tipo)) return;

  const existente = buscarCopiaPotenciaDeOrigen(card, origenTipo, origenId);
  if (existente) {
    card.fotos = card.fotos.filter(f => f.id !== existente.id);
    if (cerrarModal) {
      const m = document.getElementById("potenciaModal");
      if (m) m.style.display = "none";
    }
    verificarResetIdentidadSiSinFotosValidas(card);
    recalcularIdentidadYAlertasTarjeta(card);
    guardarSesionYRender();
    mostrarToast("Copia de Potencia quitada", 2000);
    return;
  }

  let nuevaCopia = null;

  if (origenTipo === "local") {
    const orig = card.fotos.find(f => f.id === origenId && !f.cargando);
    if (!orig || !orig.blobId) return;
    nuevaCopia = {
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: orig.blobId,
      rawBlobId: "",
      perfilComprimido: orig.perfilComprimido || "ESTANDAR",
      sourceFotoId: orig.id,
      sourceCloudFileId: "",
      esCopiaPotencia: true,
      cargando: false,
      vista: "Potencia",
      vistaFijadaManual: true,
      esExtraMismaVista: true,
      ancladaEnCardId: card.id,
      movidaManual: true,
      origenCamara: Boolean(orig.origenCamara),
      lat: orig.lat,
      lng: orig.lng,
      gpsAcc: orig.gpsAcc ?? null,
      gpsFuente: orig.gpsFuente || "NONE",
      dateMs: orig.dateMs || Date.now(),
      hasExifDate: Boolean(orig.hasExifDate),
      mediaId: 0,
      fileName: "",
      fileSize: 0,
      dHash: orig.dHash || "",
      esBorrosa: false,
      ocrEstado: "sin_codigo",
      ocrCodigo: null,
      ocrTipo: null,
      mlCodigo: null,
      geminiCodigo: null,
      lecturaDbm: orig.lecturaDbm || "",
      dbmEscaneado: Boolean(orig.lecturaDbm),
      driveDecision: "",
      driveTargetNum: 0,
      ocrAvisoIgnoradoPara: "",
      ocrErrorDetalle: "",
      ocrMotor: ""
    };
  } else if (origenTipo === "cloud") {
    const cf = (card.cloudFotos || []).find(x => x.fileId === origenId);
    if (!cf) return;
    nuevaCopia = {
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: "",
      rawBlobId: "",
      perfilComprimido: "ESTANDAR",
      sourceFotoId: "",
      sourceCloudFileId: cf.fileId,
      esCopiaPotencia: true,
      cargando: false,
      vista: "Potencia",
      vistaFijadaManual: true,
      esExtraMismaVista: true,
      ancladaEnCardId: card.id,
      movidaManual: true,
      origenCamara: false,
      lat: card.lat,
      lng: card.lng,
      gpsAcc: card.gpsAcc ?? null,
      gpsFuente: "NONE",
      dateMs: Date.now(),
      hasExifDate: false,
      mediaId: 0,
      fileName: "",
      fileSize: 0,
      dHash: cf.dHash || APP_DATA.driveDHashCache.get(cf.fileId) || "",
      esBorrosa: false,
      ocrEstado: "sin_codigo",
      ocrCodigo: null,
      ocrTipo: null,
      mlCodigo: null,
      geminiCodigo: null,
      lecturaDbm: "",
      dbmEscaneado: false,
      driveDecision: "",
      driveTargetNum: 0,
      ocrAvisoIgnoradoPara: "",
      ocrErrorDetalle: "",
      ocrMotor: ""
    };
  }

  if (!nuevaCopia) return;

  card.fotos.push(nuevaCopia);
  vibrarCorto(22);
  if (cerrarModal) {
    const m = document.getElementById("potenciaModal");
    if (m) m.style.display = "none";
  }

  guardarSesionYRender();
  mostrarToast("⚡ Añadida como Potencia", 2000);

  if (!nuevaCopia.lecturaDbm) {
    solicitarLecturaDbmPotencia(card, nuevaCopia);
  }
}

function usarFotoPotenciaTambienComo(cardId, origenTipo, origenId, vistaDestino) {
  const card = buscarTarjetaPorId(cardId);
  if (!card || !esElementoConPotencia(card.tipo)) return;
  if (vistaDestino !== "Abierta" && vistaDestino !== "Cerrada") return;

  if (origenTipo === "local") {
    const orig = card.fotos.find(f => f.id === origenId && !f.cargando && !f.esCopiaPotencia);
    if (!orig || orig.vista !== "Potencia" || !orig.blobId) return;

    const dbmPrevio = orig.lecturaDbm || "";
    const escaneadoPrevio = Boolean(orig.dbmEscaneado || dbmPrevio);

    orig.vista = vistaDestino;
    orig.vistaFijadaManual = true;
    orig.driveDecision = "";
    orig.driveTargetNum = 0;
    orig.lecturaDbm = "";

    const yaTieneCopia = buscarCopiaPotenciaDeOrigen(card, "local", orig.id);
    if (!yaTieneCopia) {
      const copiaPot = {
        id: generarUid("f"),
        clientUploadId: generarUid("up"),
        blobId: orig.blobId,
        rawBlobId: "",
        perfilComprimido: orig.perfilComprimido || "ESTANDAR",
        sourceFotoId: orig.id,
        sourceCloudFileId: "",
        esCopiaPotencia: true,
        cargando: false,
        vista: "Potencia",
        vistaFijadaManual: true,
        esExtraMismaVista: true,
        ancladaEnCardId: card.id,
        movidaManual: true,
        origenCamara: Boolean(orig.origenCamara),
        lat: orig.lat,
        lng: orig.lng,
        gpsAcc: orig.gpsAcc ?? null,
        gpsFuente: orig.gpsFuente || "NONE",
        dateMs: orig.dateMs || Date.now(),
        hasExifDate: Boolean(orig.hasExifDate),
        mediaId: 0,
        fileName: "",
        fileSize: 0,
        dHash: orig.dHash || "",
        esBorrosa: false,
        ocrEstado: "sin_codigo",
        ocrCodigo: null,
        ocrTipo: null,
        mlCodigo: null,
        geminiCodigo: null,
        lecturaDbm: dbmPrevio,
        dbmEscaneado: escaneadoPrevio,
        driveDecision: "",
        driveTargetNum: 0,
        ocrAvisoIgnoradoPara: "",
        ocrErrorDetalle: "",
        ocrMotor: ""
      };
      const idxOrig = card.fotos.indexOf(orig);
      card.fotos.splice(idxOrig + 1, 0, copiaPot);
      if (!copiaPot.lecturaDbm && !copiaPot.dbmEscaneado) {
        solicitarLecturaDbmPotencia(card, copiaPot);
      }
    }

    vibrarCorto(22);
    recalcularIdentidadYAlertasTarjeta(card);
    guardarSesionYRender();
    mostrarToast(`⚡ Cubre ${vistaDestino} + Potencia`, 2200);
    return;
  }

  if (origenTipo === "cloud") {
    const cf = (card.cloudFotos || []).find(x => x.fileId === origenId);
    if (!cf) return;

    const yaExiste = card.fotos.find(f =>
      !f.cargando &&
      f.sourceCloudFileId === cf.fileId &&
      f.vista === vistaDestino
    );
    if (yaExiste) {
      mostrarToast(`Ya está añadida como ${vistaDestino}`, 2000);
      return;
    }

    card.fotos.push({
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: "",
      rawBlobId: "",
      perfilComprimido: "ESTANDAR",
      sourceFotoId: "",
      sourceCloudFileId: cf.fileId,
      esCopiaPotencia: false,
      cargando: false,
      vista: vistaDestino,
      vistaFijadaManual: true,
      esExtraMismaVista: true,
      ancladaEnCardId: card.id,
      movidaManual: true,
      origenCamara: false,
      lat: card.lat,
      lng: card.lng,
      gpsAcc: card.gpsAcc ?? null,
      gpsFuente: "NONE",
      dateMs: Date.now(),
      hasExifDate: false,
      mediaId: 0,
      fileName: "",
      fileSize: 0,
      dHash: cf.dHash || APP_DATA.driveDHashCache.get(cf.fileId) || "",
      esBorrosa: false,
      ocrEstado: "sin_codigo",
      ocrCodigo: null,
      ocrTipo: null,
      mlCodigo: null,
      geminiCodigo: null,
      lecturaDbm: "",
      dbmEscaneado: true,
      driveDecision: "",
      driveTargetNum: 0,
      ocrAvisoIgnoradoPara: "",
      ocrErrorDetalle: "",
      ocrMotor: ""
    });

    vibrarCorto(22);
    recalcularIdentidadYAlertasTarjeta(card);
    guardarSesionYRender();
    mostrarToast(`⚡ Añadida también como ${vistaDestino}`, 2200);
  }
}

let _potenciaModalCardId = null;
function abrirModalPotenciaMinimalista(card) {
  if (!card || !esElementoConPotencia(card.tipo)) return;
  _potenciaModalCardId = card.id;
  const wrap = document.getElementById("potThumbsWrap");
  const grid = document.getElementById("potThumbsGrid");
  if (!wrap || !grid) return;
  grid.innerHTML = "";

  const candidatas = obtenerCandidatasPotencia(card);
  const cloudParaCargar = [];

  if (candidatas.length > 0) {
    wrap.style.display = "block";
    candidatas.forEach((cand, idx) => {
      const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, cand.origenTipo, cand.origenId));
      const imgId = `potModalImg_${idx}_${cand.origenId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
      if (cand.origenTipo === "cloud" && !cand.src) {
        cloudParaCargar.push({ fileId: cand.fileId, imgId });
      }

      const btn = document.createElement("div");
      btn.className = "pot-thumb-btn" + (yaEnPot ? " active" : "");
      btn.innerHTML = `
        <img id="${imgId}" src="${cand.src}" />
        <div class="text-[11px] font-bold mt-1 truncate ${yaEnPot ? "ds-green" : "ds-soft"}">
          ${yaEnPot ? "✓ En Potencia · " : ""}${escapeHtml(cand.etiqueta)}
        </div>
      `;
      btn.onclick = () => toggleUsarFotoComoPotencia(card.id, cand.origenTipo, cand.origenId, true);
      grid.appendChild(btn);
    });
  } else {
    wrap.style.display = "none";
  }

  abrirModalResetScroll("potenciaModal");

  if (cloudParaCargar.length > 0) {
    cargarImagenesDriveProgresivamente(cloudParaCargar, it => document.getElementById(it.imgId));
  }
}

function elegirOpcionPotencia(opcion) {
  document.getElementById("potenciaModal").style.display = "none";
  const card = buscarTarjetaPorId(_potenciaModalCardId) || obtenerTarjetaActiva();
  if (card && !esElementoConPotencia(card.tipo)) return;

  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetCardIdInput = card ? card.id : null;
  APP_DATA.targetModeInput = card ? "CARD_VIEW" : "NEW_CARD_VIEW";
  APP_DATA.vistaPendienteInput = "Potencia";
  const yaTiene = Boolean(card && obtenerVistasHechasDeCard(card).has("Potencia"));
  APP_DATA.proximaFotoEsExtra = yaTiene;
  if (opcion === "HACER_FOTO") {
    lanzarCamaraConGps();
  } else {
    abrirGaleriaMultiVista("Potencia", APP_DATA.targetCardIdInput);
  }
}

// ==================== CERRAR CAJA INDIVIDUAL ====================
function pedirConfirmacionCerrarCaja(cardId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;

  APP_DATA.cardPendienteCerrarId = cardId;
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const nNuevas = card.fotos.filter(f => !f.cargando).length;

  const titEl = document.getElementById("tituloConfirmarCerrarCaja");
  const txtEl = document.getElementById("textoConfirmarCerrarCaja");
  if (titEl) titEl.textContent = `¿Cerrar ${titulo}?`;
  if (txtEl) {
    txtEl.textContent = nNuevas > 0
      ? `Se quitarán ${plural(nNuevas, "foto pendiente", "fotos pendientes")} (se guarda copia en Copias).`
      : "Se cerrará esta tarjeta.";
  }

  abrirModalResetScroll("confirmarCerrarCajaModal");
}

async function ejecutarCerrarCajaConfirmada() {
  const modal = document.getElementById("confirmarCerrarCajaModal");
  if (modal) modal.style.display = "none";

  const cid = APP_DATA.cardPendienteCerrarId;
  APP_DATA.cardPendienteCerrarId = null;
  if (!cid) return;

  const card = buscarTarjetaPorId(cid);
  if (!card) return;

  if (card.fotos.some(f => !f.cargando)) {
    await guardarSnapshotHistorial();
  }

  card.fotos.forEach(f => {
    liberarPreviewTempFoto(f);
    eliminarRawBlobDeFoto(f);
  });

  if (APP_DATA.ruletaAbiertaCardId === cid) {
    APP_DATA.ruletaAbiertaCardId = null;
  }

  eliminarTarjetaPorId(cid);
  await guardarSesionYRender();
  if (APP_DATA.cards.length === 0 && APP_DATA.orphanPhotos.length === 0) {
    programarAyudaVaciaCajas(true);
  }
  mostrarToast("Caja cerrada");
}

// ============================================================================
// FTTH STUDIO PRO v5.6.4 — APP.JS (PARTE 2 DE 4)
// Continuación directa de app.js (pegar inmediatamente debajo de Parte 1/4)
// Tarjetas, compresión silenciosa + rawBlobId, inserción arriba (unshift),
// barrera dura 25-30m / 45 min, OCR+GPS+DXF, motor dHash Drive y consolidación
// ============================================================================

// ==================== CREACIÓN DE TARJETAS, BLOBS Y COMPRESIÓN SILENCIOSA ====================
function crearTarjetaNueva(opts = {}) {
  const tipo = opts.tipo || "CTO";
  const numNodo = opts.numNodo || 1;
  const numCaja = opts.numCaja || 1;
  const pueblo = opts.pueblo || "";
  const provincia = opts.provincia || (pueblo ? obtenerProvinciaDePueblo(pueblo) : "");
  const prefijoRA = opts.prefijoRA || obtenerPrefijoDePueblo(pueblo);
  const codigo = opts.codigo ? String(opts.codigo).trim() : "";

  return {
    id: generarUid("card"),
    tipo,
    numNodo,
    numCaja,
    prefijoRA,
    codigo,
    pueblo,
    provincia,
    lat: typeof opts.lat === "number" ? opts.lat : null,
    lng: typeof opts.lng === "number" ? opts.lng : null,
    gpsAcc: typeof opts.gpsAcc === "number" ? opts.gpsAcc : null,
    editadoManual: Boolean(opts.editadoManual),
    bloqueadaCompletar: Boolean(opts.bloqueadaCompletar),
    identidadFijada: Boolean(opts.identidadFijada || (codigo && (opts.editadoManual || opts.bloqueadaCompletar))),
    mantenerVacia: Boolean(opts.mantenerVacia),
    dxfAsignado: Boolean(opts.dxfAsignado),
    separadaManual: Boolean(opts.separadaManual),
    relecturaForzada: false,
    malRotuladaIgnoradaPara: "",
    alertaMalRotulada: null,
    folderId: opts.folderId || "",
    folderUrl: opts.folderUrl || "",
    cloudCargando: false,
    cloudFotos: Array.isArray(opts.cloudFotos) ? opts.cloudFotos : [],
    candidatosCercanos: [],
    alertas: [],
    fotos: []
  };
}

function buscarFotoEnTarjetas(fotoId) {
  for (const c of todasLasTarjetas()) {
    const f = c.fotos.find(x => x.id === fotoId);
    if (f) return { card: c, foto: f, esHuerfana: false };
  }
  const h = (APP_DATA.orphanPhotos || []).find(x => x.id === fotoId);
  if (h) return { card: null, foto: h, esHuerfana: true };
  return null;
}

function asegurarBlobUrl(blobId, blob) {
  if (APP_DATA.blobUrls.has(blobId)) return APP_DATA.blobUrls.get(blobId);
  if (!blob) return "";
  const url = URL.createObjectURL(blob);
  APP_DATA.blobUrls.set(blobId, url);
  return url;
}

function obtenerSrcFotoLocal(f) {
  if (!f) return "";
  if (f.blobId && APP_DATA.blobUrls.has(f.blobId)) return APP_DATA.blobUrls.get(f.blobId);
  if (f.sourceCloudFileId && APP_DATA.driveThumbUrls.has(f.sourceCloudFileId)) {
    return APP_DATA.driveThumbUrls.get(f.sourceCloudFileId);
  }
  return f.previewUrlTemp || "";
}

function liberarPreviewTempFoto(f) {
  if (f && f.previewUrlTemp) {
    try { URL.revokeObjectURL(f.previewUrlTemp); } catch (_) {}
    delete f.previewUrlTemp;
  }
}

function eliminarRawBlobDeFoto(f) {
  if (!f || !f.rawBlobId) return;
  const rid = f.rawBlobId;
  f.rawBlobId = "";
  idbDelete("blobs", rid).catch(() => {});
}

async function purgarRawBlobsHuerfanosAlInicio() {
  const rawActivos = new Set();
  todasLasTarjetas().forEach(c => {
    (c.fotos || []).forEach(f => {
      if (f.rawBlobId) rawActivos.add(f.rawBlobId);
    });
  });
  (APP_DATA.orphanPhotos || []).forEach(f => {
    if (f.rawBlobId) rawActivos.add(f.rawBlobId);
  });
  if (typeof idbPurgarRawBlobsHuerfanos === "function") {
    await idbPurgarRawBlobsHuerfanos(rawActivos);
  }
}

function perfilRequeridoParaVista(vista) {
  return normTexto(vista || "").includes("panoram") ? "PANORAMICA" : "ESTANDAR";
}

function encolarCompresionFondo(fotoId) {
  if (!fotoId) return;
  if (!APP_DATA.bgCompressQueue.includes(fotoId)) {
    APP_DATA.bgCompressQueue.push(fotoId);
  }
  if (!APP_DATA.bgCompressRunning) {
    procesarColaCompresionFondo();
  }
}

async function comprimirFotoEnPerfilDefinitivo(foto) {
  if (!foto || foto.cargando || foto.esCopiaPotencia) return false;
  const perfilObjetivo = perfilRequeridoParaVista(foto.vista);
  if (foto.perfilComprimido === perfilObjetivo && !foto.rawBlobId) return true;

  const srcId = foto.rawBlobId || foto.blobId;
  if (!srcId) return false;

  const srcBlob = await idbGetImageBlob(srcId);
  if (!srcBlob) {
    eliminarRawBlobDeFoto(foto);
    return false;
  }

  const res = await comprimirPerfilFinal(srcBlob, foto.vista);
  if (!res || !res.bytes) return false;

  const oldBlobId = foto.blobId;
  const newBlobId = generarUid("blob");
  const okSave = await idbSaveImageBlob(newBlobId, res.bytes, "image/jpeg");
  if (!okSave) return false;

  asegurarBlobUrl(newBlobId, res.blob);
  foto.blobId = newBlobId;
  foto.perfilComprimido = res.perfil;
  eliminarRawBlobDeFoto(foto);

  if (oldBlobId && oldBlobId !== newBlobId) {
    const oldUrl = APP_DATA.blobUrls.get(oldBlobId);
    if (oldUrl) {
      try { URL.revokeObjectURL(oldUrl); } catch (_) {}
      APP_DATA.blobUrls.delete(oldBlobId);
    }
    idbDelete("blobs", oldBlobId).catch(() => {});
  }

  const imgEl = document.getElementById(`thumbImg_${foto.id}`);
  if (imgEl) imgEl.src = obtenerSrcFotoLocal(foto);
  return true;
}

async function procesarColaCompresionFondo() {
  if (APP_DATA.bgCompressRunning) return;
  APP_DATA.bgCompressRunning = true;
  try {
    while (APP_DATA.bgCompressQueue.length > 0) {
      const fid = APP_DATA.bgCompressQueue.shift();
      const found = buscarFotoEnTarjetas(fid);
      if (!found || !found.foto) continue;
      const f = found.foto;
      if (f.cargando || f.ocrEstado === "leyendo" || f.ocrEstado === "pendiente") continue;
      if (!f.vista) continue;

      try {
        await comprimirFotoEnPerfilDefinitivo(f);
      } catch (_) {}

      await new Promise(r => setTimeout(r, 25));
    }
    await guardarSesionLocal();
  } finally {
    APP_DATA.bgCompressRunning = false;
  }
}

async function asegurarBlobFinalParaSubida(foto) {
  if (!foto || foto.esCopiaPotencia) return foto ? foto.blobId : "";
  const perfilReq = perfilRequeridoParaVista(foto.vista);
  if (foto.rawBlobId || foto.perfilComprimido !== perfilReq) {
    try {
      await comprimirFotoEnPerfilDefinitivo(foto);
    } catch (_) {}
  }
  return foto.blobId || "";
}

// ==================== REGLAS DURAS DE PROXIMIDAD ESPACIAL (25 m ESTRICTOS · TECHO DURO 30 m · 45 MIN) ====================
function tieneGpsValidoObjeto(obj) {
  return Boolean(
    obj &&
    typeof obj.lat === "number" &&
    typeof obj.lng === "number" &&
    isFinite(obj.lat) &&
    isFinite(obj.lng)
  );
}

function calcularUmbralDistanciaM(acc1, acc2) {
  const a1 = (typeof acc1 === "number" && isFinite(acc1) && acc1 > 15) ? acc1 : 0;
  const a2 = (typeof acc2 === "number" && isFinite(acc2) && acc2 > 15) ? acc2 : 0;
  const maxAcc = Math.max(a1, a2);
  if (maxAcc <= 15) return DIST_MISMA_CAJA_M;
  return Math.min(DIST_ELASTICA_TECHO_M, Math.max(DIST_MISMA_CAJA_M, maxAcc));
}

function sonFotosCompatiblesEspacialmente(a, b) {
  if (!tieneGpsValidoObjeto(a) || !tieneGpsValidoObjeto(b)) return true;
  const d = distanciaMetros(a.lat, a.lng, b.lat, b.lng);
  const umbral = calcularUmbralDistanciaM(a.gpsAcc, b.gpsAcc);
  return d <= umbral;
}

function fotoEncajaEspacialmenteEnCard(card, ptLike) {
  if (!card || !tieneGpsValidoObjeto(ptLike)) return true;

  const fotosConGps = (card.fotos || []).filter(f => !f.esCopiaPotencia && tieneGpsValidoObjeto(f));
  if (fotosConGps.length > 0) {
    for (let i = 0; i < fotosConGps.length; i++) {
      if (!sonFotosCompatiblesEspacialmente(fotosConGps[i], ptLike)) return false;
    }
    return true;
  }

  if (tieneGpsValidoObjeto(card)) {
    return sonFotosCompatiblesEspacialmente(card, ptLike);
  }
  return true;
}

function tarjetasCompatiblesEspacialmente(c1, c2) {
  if (!c1 || !c2) return true;
  const g1 = (c1.fotos || []).filter(f => !f.esCopiaPotencia && tieneGpsValidoObjeto(f));
  const g2 = (c2.fotos || []).filter(f => !f.esCopiaPotencia && tieneGpsValidoObjeto(f));

  if (g1.length === 0 && tieneGpsValidoObjeto(c1)) g1.push({ lat: c1.lat, lng: c1.lng, gpsAcc: c1.gpsAcc });
  if (g2.length === 0 && tieneGpsValidoObjeto(c2)) g2.push({ lat: c2.lat, lng: c2.lng, gpsAcc: c2.gpsAcc });
  if (g1.length === 0 || g2.length === 0) return true;

  for (let i = 0; i < g1.length; i++) {
    for (let j = 0; j < g2.length; j++) {
      if (!sonFotosCompatiblesEspacialmente(g1[i], g2[j])) return false;
    }
  }
  return true;
}

function estanEnVentanaYProximidad(f1, f2) {
  if (!f1 || !f2) return false;
  const g1 = tieneGpsValidoObjeto(f1);
  const g2 = tieneGpsValidoObjeto(f2);
  const t1 = Boolean(f1.hasExifDate && f1.dateMs);
  const t2 = Boolean(f2.hasExifDate && f2.dateMs);

  if (g1 && g2) {
    if (!sonFotosCompatiblesEspacialmente(f1, f2)) return false;
    if (t1 && t2 && Math.abs(f1.dateMs - f2.dateMs) > VENTANA_AGRUPACION_MS) return false;
    return true;
  }

  if (g1 !== g2) return false;

  if (t1 && t2) {
    return Math.abs(f1.dateMs - f2.dateMs) <= VENTANA_AGRUPACION_MS;
  }
  return false;
}

function entradasTienenPuntosGpsSeparados(entradas) {
  const conGps = (entradas || []).filter(e => tieneGpsValidoObjeto(e.exif));
  for (let i = 0; i < conGps.length; i++) {
    for (let j = i + 1; j < conGps.length; j++) {
      if (!sonFotosCompatiblesEspacialmente(conGps[i].exif, conGps[j].exif)) return true;
    }
  }
  return false;
}

// ==================== UTILIDADES DE VISTAS Y DUPLICADOS EN SESIÓN ====================
function normalizarVistaCloud(vistaRaw) {
  const v = normTexto(vistaRaw || "");
  if (v.includes("abierta")) return "Abierta";
  if (v.includes("cerrada")) return "Cerrada";
  if (v.includes("potencia") || v.includes("medidor")) return "Potencia";
  if (v.includes("panoram")) return "Panorámica";
  return "";
}

function contarFotosPorVistaEnCard(card) {
  const conteo = { Abierta: 0, Cerrada: 0, Potencia: 0, "Panorámica": 0 };
  if (!card) return conteo;

  (card.fotos || []).forEach(f => {
    if (f.cargando) return;
    if (conteo[f.vista] !== undefined) conteo[f.vista]++;
  });

  (card.cloudFotos || []).forEach(cf => {
    const v = normalizarVistaCloud(cf.vista || cf.nombre);
    if (v && conteo[v] !== undefined) conteo[v]++;
  });

  return conteo;
}

function obtenerVistasHechasDeCard(card) {
  const conteo = contarFotosPorVistaEnCard(card);
  const hechas = new Set();
  Object.keys(conteo).forEach(v => {
    if (conteo[v] > 0) hechas.add(v);
  });
  return hechas;
}

function buscarDuplicadoEnSesion(fotoNueva, excluirId) {
  const newName = normTexto(fotoNueva.fileName);
  const newSize = Number(fotoNueva.fileSize || 0);
  const newMid = Number(fotoNueva.mediaId || 0);

  const revisarLista = lista => {
    for (const f of lista) {
      if (f.id === excluirId || f.cargando || f.esCopiaPotencia) continue;
      if (newMid > 0 && Number(f.mediaId || 0) === newMid) return true;

      const fName = normTexto(f.fileName);
      const fSize = Number(f.fileSize || 0);
      if (newName && fName === newName && newSize > 0 && fSize === newSize) {
        if (Math.abs((f.dateMs || 0) - (fotoNueva.dateMs || 0)) <= 5000) return true;
        if (fotoNueva.dHash && f.dHash && distanciaHammingDHash(fotoNueva.dHash, f.dHash) <= DHASH_MISMA_FOTO_MAX_BITS) return true;
      }

      if (fotoNueva.dHash && f.dHash && distanciaHammingDHash(fotoNueva.dHash, f.dHash) <= 4) return true;
    }
    return false;
  };

  for (const c of todasLasTarjetas()) {
    if (revisarLista(c.fotos || [])) return true;
  }
  return revisarLista(APP_DATA.orphanPhotos || []);
}

function extraerMetaNombreArchivo(rawName) {
  const s = String(rawName || "");
  const m = s.match(/^ftth_mid_(\d+)__(.+)$/);
  if (m) return { mediaId: Number(m[1]) || 0, fileName: m[2] };
  return { mediaId: 0, fileName: s };
}

async function archivosSeleccionados(event, origen) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) {
    APP_DATA.reemplazoBorrosaCtx = null;
    return;
  }
  const vistaFija = (origen === "CAMARA" || origen === "ARCHIVO_VISTA")
    ? (APP_DATA.vistaPendienteInput || "Cerrada")
    : "";
  await procesarListaDeArchivos(files, origen, vistaFija, null);
}

// ==================== TUBERÍA DE ENTRADA (EXIF · BARRERA 25-30 m · NUEVAS SIEMPRE ARRIBA) ====================
async function procesarListaDeArchivos(files, origen, vistaFija, exifOverrides) {
  const esExtra = APP_DATA.proximaFotoEsExtra;
  const targetCardId = APP_DATA.targetCardIdInput;
  const targetMode = APP_DATA.targetModeInput || "IMPORT";
  const reemplazoCtx = origen === "CAMARA" ? APP_DATA.reemplazoBorrosaCtx : null;

  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.targetCardIdInput = null;
  APP_DATA.reemplazoBorrosaCtx = null;

  const esVistaFijaReal = Boolean(vistaFija && vistaFija !== "AUTO_LOTE");
  const esPanoFija = esVistaFijaReal && normTexto(vistaFija).includes("panoram");

  let gpsCamSnap = origen === "CAMARA" && typeof consumirGpsCongeladoCamara === "function"
    ? consumirGpsCongeladoCamara()
    : null;

  const entradas = await Promise.all(files.map(async (file, idx) => {
    const exif = (exifOverrides && exifOverrides[idx])
      ? { ...exifOverrides[idx] }
      : await leerExifFoto(file);

    if (origen === "CAMARA") {
      if (!tieneGpsValidoObjeto(exif)) {
        if (!gpsCamSnap && typeof pedirLecturaGpsRapidaTrasCamara === "function") {
          gpsCamSnap = await pedirLecturaGpsRapidaTrasCamara(3500);
        }
        if (gpsCamSnap) {
          exif.lat = gpsCamSnap.lat;
          exif.lng = gpsCamSnap.lng;
          exif.gpsAcc = gpsCamSnap.acc;
          exif.gpsFuente = "CAMARA_VIVO";
        } else {
          exif.gpsFuente = "NONE";
        }
      } else {
        exif.gpsFuente = "EXIF";
        if (exif.gpsAcc === null && gpsCamSnap && distanciaMetros(exif.lat, exif.lng, gpsCamSnap.lat, gpsCamSnap.lng) <= 35) {
          exif.gpsAcc = gpsCamSnap.acc;
        }
      }
    } else {
      exif.gpsFuente = tieneGpsValidoObjeto(exif) ? "EXIF" : "NONE";
    }

    const parsedName = extraerMetaNombreArchivo(exif.fileName || file.name);
    const sinExifReal = !exif.hasExifDate && !tieneGpsValidoObjeto(exif);
    return {
      file,
      exif,
      sinExifReal,
      mediaId: Number((exifOverrides && exifOverrides[idx] && exifOverrides[idx].mediaId) || parsedName.mediaId || 0),
      fileName: parsedName.fileName || file.name || ""
    };
  }));

  if (entradas.length > 1) {
    const algunaConExif = entradas.some(e => e.exif.hasExifDate);
    if (algunaConExif) {
      entradas.sort((a, b) => {
        if (a.exif.hasExifDate && b.exif.hasExifDate) return (a.exif.dateMs || 0) - (b.exif.dateMs || 0);
        if (a.exif.hasExifDate) return -1;
        if (b.exif.hasExifDate) return 1;
        return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
      });
    } else {
      entradas.sort((a, b) => a.fileName.localeCompare(b.fileName, undefined, { numeric: true }));
    }
  }

  const entradasFiltradas = [];
  let dupCount = 0;

  for (const ent of entradas) {
    if (!reemplazoCtx) {
      const yaExiste = buscarDuplicadoEnSesion({
        fileName: ent.fileName,
        fileSize: ent.exif.fileSize || ent.file.size || 0,
        dateMs: ent.exif.dateMs,
        mediaId: ent.mediaId,
        dHash: ""
      }, "");
      if (yaExiste) {
        dupCount++;
        continue;
      }
    }
    entradasFiltradas.push(ent);
  }

  if (entradasFiltradas.length === 0) {
    if (dupCount > 0) {
      mostrarToast(dupCount === 1 ? "⚠️ Esa foto ya está añadida en Cajas" : `⚠️ ${dupCount} fotos ya estaban añadidas`, 3200);
    }
    return;
  }

  const targetCardObj = targetCardId ? buscarTarjetaPorId(targetCardId) : null;
  const hayDispersionEnLote = origen !== "CAMARA" && entradasTienenPuntosGpsSeparados(entradasFiltradas);
  const algunaLejanaATarget = Boolean(
    origen !== "CAMARA" &&
    origen !== "ARCHIVO_VISTA" &&
    targetCardObj &&
    entradasFiltradas.some(e => tieneGpsValidoObjeto(e.exif) && !fotoEncajaEspacialmenteEnCard(targetCardObj, e.exif))
  );

  const esImportEspacial = !reemplazoCtx && (
    origen === "PAQUETE" ||
    origen === "COMPARTIR" ||
    targetMode === "IMPORT" ||
    hayDispersionEnLote ||
    algunaLejanaATarget
  );

  const anclarEnTarget = Boolean(
    !esImportEspacial &&
    (reemplazoCtx || origen === "CAMARA" || origen === "ARCHIVO_VISTA" || (targetCardObj && !algunaLejanaATarget))
  );

  let cardAterrizaje = null;
  let seCreoTarjetaNueva = false;

  if (reemplazoCtx) {
    cardAterrizaje = buscarTarjetaPorId(reemplazoCtx.cardId);
  } else if (!esImportEspacial && targetCardObj) {
    cardAterrizaje = targetCardObj;
  } else if (!esImportEspacial) {
    const gpsDet = APP_DATA.gpsEmptyCard || detectarCajaUnicaGps15m();
    const yaAbiertaGps = gpsDet && APP_DATA.cards.some(c => c.pueblo === gpsDet.pueblo && c.codigo === gpsDet.codigo);
    const gpsPre = (gpsDet && !yaAbiertaGps) ? gpsDet : null;

    cardAterrizaje = crearTarjetaNueva(
      gpsPre
        ? {
          tipo: gpsPre.tipo,
          numNodo: gpsPre.numNodo,
          numCaja: gpsPre.numCaja,
          prefijoRA: gpsPre.prefijoRA,
          codigo: gpsPre.codigo,
          pueblo: gpsPre.pueblo,
          provincia: gpsPre.provincia,
          lat: gpsPre.lat,
          lng: gpsPre.lng,
          dxfAsignado: true
        }
        : {
          lat: entradasFiltradas[0]?.exif?.lat ?? null,
          lng: entradasFiltradas[0]?.exif?.lng ?? null,
          gpsAcc: entradasFiltradas[0]?.exif?.gpsAcc ?? null
        }
    );
    APP_DATA.cards.unshift(cardAterrizaje);
    seCreoTarjetaNueva = true;
    expandirYEnfocarTarjeta(cardAterrizaje.id);
  }

  const cicloCto = ["Abierta", "Cerrada", "Potencia", "Panorámica"];
  const cicloNoCto = ["Abierta", "Cerrada", "Panorámica"];

  const libresEnCard = card => {
    const orden = (!card || esElementoConPotencia(card.tipo)) ? cicloCto : cicloNoCto;
    if (!card) return orden;
    const usadas = obtenerVistasHechasDeCard(card);
    return orden.filter(v => !usadas.has(v));
  };
  const libresIni = libresEnCard(cardAterrizaje);

  const encajaEnCardStrict = (card, ent) => {
    if (ent.sinExifReal) {
      return Boolean(card._esSecuenciaSinExifDeEsteLote);
    }
    if (card._esSecuenciaSinExifDeEsteLote) return false;

    const fotosCard = (card.fotos || []).filter(f => !f.esCopiaPotencia);
    if (!fotosCard.length) {
      return fotoEncajaEspacialmenteEnCard(card, ent.exif);
    }

    const entGps = tieneGpsValidoObjeto(ent.exif);
    const cardTieneGps = fotosCard.some(f => tieneGpsValidoObjeto(f)) || tieneGpsValidoObjeto(card);

    if (entGps !== cardTieneGps) return false;

    if (entGps && cardTieneGps) {
      if (!fotoEncajaEspacialmenteEnCard(card, ent.exif)) return false;

      if (ent.exif.hasExifDate) {
        const fotosConFecha = fotosCard.filter(f => f.hasExifDate && f.dateMs);
        if (fotosConFecha.length > 0) {
          const minDiff = Math.min(...fotosConFecha.map(f => Math.abs((ent.exif.dateMs || 0) - f.dateMs)));
          if (minDiff > VENTANA_AGRUPACION_MS) return false;
        }
      }
      return true;
    }

    if (ent.exif.hasExifDate) {
      const fotosConFecha = fotosCard.filter(f => f.hasExifDate && f.dateMs);
      if (fotosConFecha.length > 0) {
        const minDiff = Math.min(...fotosConFecha.map(f => Math.abs((ent.exif.dateMs || 0) - f.dateMs)));
        return minDiff <= VENTANA_AGRUPACION_MS;
      }
    }
    return false;
  };

  const seqBatchId = generarUid("seq");
  const nuevasDelLote = [];

  const placeholders = entradasFiltradas.map((ent, idx) => {
    let destCard = cardAterrizaje;

    if (esImportEspacial) {
      destCard = null;
      if (targetCardObj && !targetCardObj.bloqueadaCompletar && !targetCardObj.separadaManual && encajaEnCardStrict(targetCardObj, ent)) {
        destCard = targetCardObj;
      }
      if (!destCard) {
        for (let i = nuevasDelLote.length - 1; i >= 0; i--) {
          const c = nuevasDelLote[i];
          if (encajaEnCardStrict(c, ent)) { destCard = c; break; }
        }
      }
      if (!destCard) {
        for (let i = 0; i < APP_DATA.cards.length; i++) {
          const c = APP_DATA.cards[i];
          if (c.bloqueadaCompletar || c.separadaManual) continue;
          if (encajaEnCardStrict(c, ent)) { destCard = c; break; }
        }
      }
      if (!destCard) {
        destCard = crearTarjetaNueva({
          lat: ent.exif.lat,
          lng: ent.exif.lng,
          gpsAcc: ent.exif.gpsAcc ?? null
        });
        if (ent.sinExifReal) {
          destCard._esSecuenciaSinExifDeEsteLote = true;
          destCard.secuenciaSinExif = true;
        }
        nuevasDelLote.push(destCard);
        seCreoTarjetaNueva = true;
      }
    } else if (!destCard) {
      destCard = crearTarjetaNueva({
        lat: ent.exif.lat,
        lng: ent.exif.lng,
        gpsAcc: ent.exif.gpsAcc ?? null
      });
      nuevasDelLote.push(destCard);
      seCreoTarjetaNueva = true;
    }

    const cicloDest = esElementoConPotencia(destCard.tipo) ? cicloCto : cicloNoCto;
    let vistaIni = esVistaFijaReal ? vistaFija : (libresIni[idx] || cicloDest[destCard.fotos.length % cicloDest.length]);
    if (reemplazoCtx) vistaIni = reemplazoCtx.vista;
    if (!esElementoConPotencia(destCard.tipo) && vistaIni === "Potencia") {
      vistaIni = "Abierta";
    }

    let previewUrl = "";
    try { previewUrl = URL.createObjectURL(ent.file); } catch (_) {}

    const fotoObj = {
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: "",
      rawBlobId: "",
      perfilComprimido: "",
      sourceFotoId: "",
      sourceCloudFileId: "",
      esCopiaPotencia: false,
      previewUrlTemp: previewUrl,
      cargando: true,
      vista: vistaIni,
      vistaFijadaManual: Boolean(reemplazoCtx) || esVistaFijaReal,
      esExtraMismaVista: esExtra,
      ancladaEnCardId: anclarEnTarget ? destCard.id : null,
      movidaManual: false,
      origenCamara: origen === "CAMARA",
      importadaLote: esImportEspacial,
      lat: ent.exif.lat,
      lng: ent.exif.lng,
      gpsAcc: typeof ent.exif.gpsAcc === "number" ? ent.exif.gpsAcc : null,
      gpsFuente: ent.exif.gpsFuente || (tieneGpsValidoObjeto(ent.exif) ? "EXIF" : "NONE"),
      dateMs: ent.exif.dateMs,
      hasExifDate: Boolean(ent.exif.hasExifDate),
      sinExifReal: Boolean(ent.sinExifReal),
      seqBatchId: ent.sinExifReal ? seqBatchId : "",
      seqIdx: idx,
      mediaId: ent.mediaId,
      fileName: ent.fileName,
      fileSize: ent.exif.fileSize || ent.file.size || 0,
      dHash: "",
      esBorrosa: false,
      ocrEstado: esPanoFija ? "sin_codigo" : "pendiente",
      ocrCodigo: null,
      ocrTipo: null,
      mlCodigo: null,
      mlTipo: null,
      geminiCodigo: null,
      geminiTipo: null,
      lecturaDbm: "",
      dbmEscaneado: false,
      driveDecision: "",
      driveTargetNum: 0,
      ocrAvisoIgnoradoPara: "",
      ocrRawDescartado: "",
      ocrErrorDetalle: "",
      ocrMotor: "",
      ocrBase64Temp: null
    };

    if (reemplazoCtx && idx === 0) {
      const repIdx = destCard.fotos.findIndex(x => x.id === reemplazoCtx.fotoId);
      if (repIdx !== -1) {
        liberarPreviewTempFoto(destCard.fotos[repIdx]);
        eliminarRawBlobDeFoto(destCard.fotos[repIdx]);
        destCard.fotos.splice(repIdx, 1, fotoObj);
      } else {
        destCard.fotos.push(fotoObj);
      }
    } else {
      destCard.fotos.push(fotoObj);
    }

    completarGpsYPuebloDeCard(destCard, fotoObj);
    evaluarCruceDxfDeTarjeta(destCard);
    return { ent, fotoObj, card: destCard };
  });

  if (nuevasDelLote.length > 0) {
    APP_DATA.cards.unshift(...nuevasDelLote);
  }
  APP_DATA.cards.forEach(c => { delete c._esSecuenciaSinExifDeEsteLote; });

  const primeraAfectada = placeholders.length > 0 ? placeholders[0].card : null;
  if (origen === "COMPARTIR" && primeraAfectada) {
    moverTarjetaAlInicio(primeraAfectada.id);
    APP_DATA.sharedFocusCardId = primeraAfectada.id;
    expandirYEnfocarTarjeta(primeraAfectada.id);
  } else if (nuevasDelLote.length > 0) {
    expandirYEnfocarTarjeta(nuevasDelLote[0].id);
  } else if (primeraAfectada) {
    expandirYEnfocarTarjeta(primeraAfectada.id);
  }

  renderTarjetas();
  if (origen === "COMPARTIR" || seCreoTarjetaNueva) {
    resetearScrollVista("vistaCajas");
  }
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  const fotosListas = [];
  let huboBorrosa = false;

  for (let i = 0; i < placeholders.length; i++) {
    const { ent, fotoObj, card } = placeholders[i];

    try {
      const vistaParaPreparar = fotoObj.vistaFijadaManual ? fotoObj.vista : "";
      const prep = await prepararImagenEntrada(ent.file, vistaParaPreparar);
      fotoObj.dHash = prep.dHash || "";

      if (!reemplazoCtx) {
        if (buscarDuplicadoEnSesion(fotoObj, fotoObj.id)) {
          dupCount++;
          liberarPreviewTempFoto(fotoObj);
          const locDup = buscarFotoEnTarjetas(fotoObj.id);
          if (locDup && locDup.card) {
            locDup.card.fotos = locDup.card.fotos.filter(x => x.id !== fotoObj.id);
          }
          document.getElementById(`thumbWrap_${fotoObj.id}`)?.remove();
          continue;
        }
      }

      const blobId = generarUid("blob");
      const guardadoOk = await idbSaveImageBlob(blobId, prep.bytes || prep.blob, "image/jpeg");
      if (!guardadoOk) throw new Error("No se pudo guardar imagen local");
      asegurarBlobUrl(blobId, prep.blob);
      liberarPreviewTempFoto(fotoObj);

      fotoObj.blobId = blobId;
      fotoObj.perfilComprimido = prep.perfilFinal || "";
      fotoObj.esBorrosa = Boolean(prep.esBorrosa);
      if (fotoObj.esBorrosa) huboBorrosa = true;
      fotoObj.ocrBase64Temp = prep.ocrBase64 || null;

      if (prep.necesitaRawTemporal) {
        const rawId = generarUid("raw");
        const okRaw = await idbSaveImageBlob(rawId, ent.file, ent.file.type || "image/jpeg");
        if (okRaw) fotoObj.rawBlobId = rawId;
      }

      fotoObj.cargando = false;

      completarGpsYPuebloDeCard(card, fotoObj);
      evaluarCruceDxfDeTarjeta(card);
      fotosListas.push(fotoObj);
      actualizarMiniaturaUnicaDOM(card, fotoObj);
    } catch (_) {
      liberarPreviewTempFoto(fotoObj);
      eliminarRawBlobDeFoto(fotoObj);
      const loc = buscarFotoEnTarjetas(fotoObj.id);
      if (loc && loc.card) loc.card.fotos = loc.card.fotos.filter(x => x.id !== fotoObj.id);
      document.getElementById(`thumbWrap_${fotoObj.id}`)?.remove();
    }

    await new Promise(r => setTimeout(r, 0));
  }

  if (dupCount > 0) {
    mostrarToast(dupCount === 1 ? "⚠️ 1 foto repetida omitida" : `⚠️ ${dupCount} fotos repetidas omitidas`, 3000);
  }

  APP_DATA.cards = APP_DATA.cards.filter(c =>
    c.fotos.length > 0 || (c.cloudFotos && c.cloudFotos.length > 0) || c.mantenerVacia
  );
  Array.from(APP_DATA.expandedCardIds).forEach(id => {
    if (!buscarTarjetaPorId(id)) APP_DATA.expandedCardIds.delete(id);
  });

  todasLasTarjetas().forEach(c => {
    evaluarCruceDxfDeTarjeta(c);
    if (c.pueblo && c.codigo) {
      programarConsultaDriveCard(c, 150);
      verificarDuplicadosDHashEnCard(c);
    }
  });

  if (fotosListas.length > 0) {
    if (huboBorrosa) vibrarAlerta();
    else vibrarCorto(22);
  }

  if (origen === "COMPARTIR" && APP_DATA.sharedFocusCardId && buscarTarjetaPorId(APP_DATA.sharedFocusCardId)) {
    moverTarjetaAlInicio(APP_DATA.sharedFocusCardId);
    expandirYEnfocarTarjeta(APP_DATA.sharedFocusCardId);
  }

  await guardarSnapshotHistorial();
  await guardarSesionYRender();
  if (origen === "COMPARTIR" || seCreoTarjetaNueva) {
    resetearScrollVista("vistaCajas");
  }

  const paraOcr = fotosListas.filter(f => !(f.vistaFijadaManual && f.vista === "Panorámica"));
  if (paraOcr.length > 0) {
    const prioOcr = f => {
      if (f.vista === "Cerrada") return 0;
      if (f.vista === "Abierta") return 1;
      if (f.vista === "Potencia") return 2;
      return 3;
    };
    const ordenadasOcr = [...paraOcr].sort((a, b) => prioOcr(a) - prioOcr(b));
    encolarFotosParaOcr(ordenadasOcr.map(f => ({
      fotoId: f.id,
      origen,
      esLote: !f.vistaFijadaManual
    })));
  } else {
    APP_DATA.sharedFocusCardId = null;
  }
}

function completarGpsYPuebloDeCard(card, fotoObj) {
  if (!card) return;
  if (fotoObj && tieneGpsValidoObjeto(fotoObj)) {
    const fotoAcc = typeof fotoObj.gpsAcc === "number" ? fotoObj.gpsAcc : null;
    const cardAcc = typeof card.gpsAcc === "number" ? card.gpsAcc : null;
    if (!tieneGpsValidoObjeto(card) || (fotoAcc !== null && (cardAcc === null || fotoAcc < cardAcc))) {
      card.lat = fotoObj.lat;
      card.lng = fotoObj.lng;
      card.gpsAcc = fotoAcc;
    }
  }
  if (!tieneGpsValidoObjeto(card)) {
    const fConGps = (card.fotos || []).find(f => tieneGpsValidoObjeto(f));
    if (fConGps) {
      card.lat = fConGps.lat;
      card.lng = fConGps.lng;
      card.gpsAcc = typeof fConGps.gpsAcc === "number" ? fConGps.gpsAcc : null;
    }
  }
  if (!card.pueblo && tieneGpsValidoObjeto(card)) {
    const match = buscarPuebloYCercanosPorGps(card.lat, card.lng);
    if (match && match.pueblo) {
      card.pueblo = match.pueblo;
      card.provincia = match.provincia;
      card.prefijoRA = obtenerPrefijoDePueblo(match.pueblo);
    }
  }
}

// ==================== VALIDACIÓN CRUZADA OCR (ML KIT + GEMINI) ↔ GPS ↔ DXF / OBRA NUEVA ====================
function validarCodigoContraDxfDeFoto(codigo, foto, card) {
  if (!codigo) return { tieneDxf: false, cuadra: true, dist: null };
  const gpsVal = tieneGpsValidoObjeto(foto) && (foto.gpsFuente === "EXIF" || foto.gpsFuente === "CAMARA_VIVO");
  if (!gpsVal) return { tieneDxf: false, cuadra: true, dist: null };
  if (typeof foto.gpsAcc === "number" && foto.gpsAcc > 35) return { tieneDxf: false, cuadra: true, dist: null };

  const resGps = buscarPuebloYCercanosPorGps(foto.lat, foto.lng);
  const pueblo = (card && card.pueblo) || (resGps && resGps.pueblo) || "";
  if (!pueblo) return { tieneDxf: false, cuadra: true, dist: null };

  const mapaPueblo = FTTH_STATE.diccionarioGps?.porPueblo?.[pueblo] || {};
  if (Object.keys(mapaPueblo).length === 0) return { tieneDxf: false, cuadra: true, dist: null };

  const pt = mapaPueblo[codigo];
  if (!pt || typeof pt.lat !== "number" || typeof pt.lng !== "number") {
    return { tieneDxf: true, cuadra: false, dist: Infinity };
  }
  const d = distanciaMetros(foto.lat, foto.lng, pt.lat, pt.lng);
  return { tieneDxf: true, cuadra: d <= 45, dist: d };
}

function resolverConsensoMlYGemini(foto, card, mlInfo, gemInfo) {
  if (!mlInfo && !gemInfo) return { info: null, motor: "" };
  if (mlInfo && !gemInfo) return { info: mlInfo, motor: "ML Kit" };
  if (!mlInfo && gemInfo) return { info: gemInfo, motor: "Gemini" };
  if (mlInfo.codigo === gemInfo.codigo) return { info: gemInfo, motor: "ML Kit + Gemini" };

  const vMl = validarCodigoContraDxfDeFoto(mlInfo.codigo, foto, card);
  const vGem = validarCodigoContraDxfDeFoto(gemInfo.codigo, foto, card);
  if (vMl.tieneDxf || vGem.tieneDxf) {
    const mlCerca = vMl.dist !== null && vMl.dist <= 35;
    const gemCerca = vGem.dist !== null && vGem.dist <= 35;
    if (mlCerca && !gemCerca) return { info: mlInfo, motor: "ML Kit (DXF)" };
    if (gemCerca && !mlCerca) return { info: gemInfo, motor: "Gemini (DXF)" };
    if (mlCerca && gemCerca) {
      return vMl.dist <= vGem.dist
        ? { info: mlInfo, motor: "ML Kit (DXF)" }
        : { info: gemInfo, motor: "Gemini (DXF)" };
    }
  }

  if (card && foto.vista !== "Cerrada") {
    const fCer = (card.fotos || []).find(x =>
      !x.cargando && !x.esCopiaPotencia && x.id !== foto.id && x.vista === "Cerrada" && x.ocrCodigo
    );
    if (fCer && fCer.ocrCodigo) {
      if (mlInfo.codigo === fCer.ocrCodigo) return { info: mlInfo, motor: "ML Kit (Cerrada)" };
      if (gemInfo.codigo === fCer.ocrCodigo) return { info: gemInfo, motor: "Gemini (Cerrada)" };
    }
  }

  return { info: gemInfo, motor: "Gemini" };
}

// ==================== MOTOR OCR PARALELO CON TIMEOUTS DUROS (10 s / 16 s) Y try/finally ====================
function llamarMlKitNativo(base64) {
  return new Promise(resolve => {
    if (!window.AndroidFTTH || typeof window.AndroidFTTH.ocrBase64 !== "function") {
      resolve(null);
      return;
    }
    const cbId = generarUid("ml");
    const timer = setTimeout(() => {
      APP_DATA.mlKitCallbacks.delete(cbId);
      resolve(null);
    }, 3000);

    APP_DATA.mlKitCallbacks.set(cbId, textoRaw => {
      clearTimeout(timer);
      resolve(String(textoRaw || ""));
    });

    try {
      window.AndroidFTTH.ocrBase64(base64, cbId);
    } catch (_) {
      clearTimeout(timer);
      APP_DATA.mlKitCallbacks.delete(cbId);
      resolve(null);
    }
  });
}

window.onAndroidOcrResult = function (cbId, textoRaw) {
  const fn = APP_DATA.mlKitCallbacks.get(cbId);
  if (fn) {
    APP_DATA.mlKitCallbacks.delete(cbId);
    fn(textoRaw);
  }
};

function reanudarOcrPendienteSiExiste() {
  const pendientes = [];
  const pendientesIds = new Set();
  const potenciasSinDbm = [];

  todasLasTarjetas().forEach(c => {
    c.fotos.forEach(f => {
      if (f.cargando) return;
      if (f.vistaFijadaManual && f.vista === "Panorámica") {
        f.ocrEstado = "sin_codigo";
        return;
      }
      if (!f.esCopiaPotencia && (f.ocrEstado === "pendiente" || f.ocrEstado === "leyendo")) {
        pendientes.push({ fotoId: f.id, origen: "REANUDAR", esLote: !f.vistaFijadaManual });
        pendientesIds.add(f.id);
      } else if (esElementoConPotencia(c.tipo) && f.vista === "Potencia" && !f.lecturaDbm && !f.dbmEscaneado && !f.dbmLeyendo) {
        potenciasSinDbm.push({ card: c, foto: f });
      }
    });
  });

  if (pendientes.length > 0) encolarFotosParaOcr(pendientes);

  if (navigator.onLine && FTTH_STATE.pin) {
    potenciasSinDbm.forEach(item => {
      if (!pendientesIds.has(item.foto.id)) {
        solicitarLecturaDbmPotencia(item.card, item.foto);
      }
    });
  }
}

function encolarFotosParaOcr(lista) {
  const enCola = new Set(APP_DATA.ocrQueue.map(x => x.fotoId));
  lista.forEach(item => {
    if (!enCola.has(item.fotoId)) APP_DATA.ocrQueue.push(item);
  });
  APP_DATA.ocrQueue.sort((a, b) => {
    const fa = buscarFotoEnTarjetas(a.fotoId)?.foto;
    const fb = buscarFotoEnTarjetas(b.fotoId)?.foto;
    const pa = fa?.vista === "Cerrada" ? 0 : (fa?.vista === "Abierta" ? 1 : (fa?.vista === "Potencia" ? 2 : 3));
    const pb = fb?.vista === "Cerrada" ? 0 : (fb?.vista === "Abierta" ? 1 : (fb?.vista === "Potencia" ? 2 : 3));
    return pa - pb;
  });
  if (!APP_DATA.ocrRunning) procesarColaOcr();
}

async function obtenerBase64ParaGeminiDeFoto(foto, esAltaPrecision) {
  if (!esAltaPrecision && foto.ocrBase64Temp) return foto.ocrBase64Temp;
  const srcId = foto.rawBlobId || foto.blobId;
  if (!srcId) return foto.ocrBase64Temp || "";
  const blob = await idbGetImageBlob(srcId);
  if (!blob) return foto.ocrBase64Temp || "";
  const comp = await comprimirParaGemini(blob, esAltaPrecision);
  return comp ? comp.base64 : "";
}

async function procesarColaOcr() {
  if (APP_DATA.ocrRunning) return;
  APP_DATA.ocrRunning = true;
  const tieneMlKit = Boolean(window.AndroidFTTH && typeof window.AndroidFTTH.ocrBase64 === "function");
  let primerErrorMostrado = false;

  try {
    while (APP_DATA.ocrQueue.length > 0) {
      const jobsTanda = APP_DATA.ocrQueue.splice(0, APP_DATA.ocrQueue.length);
      const colaGeminiNormal = [];
      const colaGeminiAltaPrec = [];
      let huboCambioInmediato = false;

      for (const job of jobsTanda) {
        const found = buscarFotoEnTarjetas(job.fotoId);
        if (!found || !found.foto) continue;
        const { card, foto } = found;
        if (foto.cargando || foto.esCopiaPotencia) continue;

        const forzarGemini = Boolean(job.forzarIA);
        const faltaVista = !foto.vistaFijadaManual;
        const esNodoOEmp = Boolean(card && !esElementoConPotencia(card.tipo));
        const esPotencia = !esNodoOEmp && foto.vista === "Potencia";

        if (!forzarGemini && !faltaVista && foto.vista === "Panorámica") {
          foto.ocrEstado = "sin_codigo";
          delete foto.ocrBase64Temp;
          if (card) recalcularIdentidadYAlertasTarjeta(card);
          continue;
        }

        const esFijaCerOAbi = !faltaVista && (foto.vista === "Cerrada" || foto.vista === "Abierta");
        const usarAltaPrec = esPotencia;
        const b64 = await obtenerBase64ParaGeminiDeFoto(foto, usarAltaPrec);
        if (!b64) {
          foto.ocrEstado = "sin_codigo";
          if (foto.rawBlobId) encolarCompresionFondo(foto.id);
          continue;
        }

        foto.ocrErrorDetalle = "";

        let mlInfoPrevio = null;
        if (esFijaCerOAbi && !forzarGemini && tieneMlKit) {
          const textoMl = await llamarMlKitNativo(b64);
          const infoMl = textoMl ? normalizarCodigoStrict(textoMl) : null;
          if (infoMl) {
            mlInfoPrevio = infoMl;
            foto.mlCodigo = infoMl.codigo;
            foto.mlTipo = infoMl.tipo;

            const validDxf = validarCodigoContraDxfDeFoto(infoMl.codigo, foto, card);
            const debeEscalarAGemini = validDxf.tieneDxf && !validDxf.cuadra && navigator.onLine && FTTH_STATE.pin;

            if (!debeEscalarAGemini) {
              foto.ocrEstado = "ok";
              foto.ocrCodigo = infoMl.codigo;
              foto.ocrTipo = infoMl.tipo;
              foto.ocrMotor = "ML Kit";
              foto.ocrRawDescartado = "";
              delete foto.ocrBase64Temp;
              if (card) {
                recalcularIdentidadYAlertasTarjeta(card);
                if (card.pueblo && card.codigo) programarConsultaDriveCard(card, 120);
              }
              huboCambioInmediato = true;
              continue;
            }
          }
        }

        if (!navigator.onLine || !FTTH_STATE.pin) {
          if (mlInfoPrevio) {
            foto.ocrEstado = "ok";
            foto.ocrCodigo = mlInfoPrevio.codigo;
            foto.ocrTipo = mlInfoPrevio.tipo;
            foto.ocrMotor = "ML Kit";
            huboCambioInmediato = true;
          } else if (tieneMlKit && !esFijaCerOAbi) {
            const textoMlOff = await llamarMlKitNativo(b64);
            const infoMlOff = textoMlOff ? normalizarCodigoStrict(textoMlOff) : null;
            if (infoMlOff) {
              foto.mlCodigo = infoMlOff.codigo;
              foto.mlTipo = infoMlOff.tipo;
              foto.ocrEstado = "ok";
              foto.ocrCodigo = infoMlOff.codigo;
              foto.ocrTipo = infoMlOff.tipo;
              foto.ocrMotor = "ML Kit";
              huboCambioInmediato = true;
            } else {
              foto.ocrEstado = "sin_codigo";
            }
          } else {
            foto.ocrEstado = "sin_codigo";
          }
          delete foto.ocrBase64Temp;
          if (card) recalcularIdentidadYAlertasTarjeta(card);
          if (foto.rawBlobId) encolarCompresionFondo(foto.id);
          continue;
        }

        foto.ocrEstado = "leyendo";
        if (esPotencia) foto.dbmLeyendo = true;
        const item = {
          job,
          card,
          foto,
          b64,
          mlInfo: mlInfoPrevio,
          tipoContexto: card ? card.tipo : "",
          correrMlEnParalelo: tieneMlKit && !esFijaCerOAbi && !forzarGemini
        };

        if (usarAltaPrec) colaGeminiAltaPrec.push(item);
        else colaGeminiNormal.push(item);
      }

      if ((huboCambioInmediato || colaGeminiNormal.length > 0 || colaGeminiAltaPrec.length > 0) && !APP_DATA.ruletaAbiertaCardId) {
        renderTarjetas();
      } else {
        actualizarIndicadoresLecturaTodasTarjetas();
      }

      const ejecutarTandaGemini = async (lote, timeoutMs) => {
        if (!lote.length) return { rateLimited: false };

        lote.forEach(it => actualizarIndicadorLecturaEnTarjetaDOM(it.card));

        const mlPromise = Promise.all(lote.map(async it => {
          if (!it.correrMlEnParalelo) return it.mlInfo || null;
          try {
            const txt = await llamarMlKitNativo(it.b64);
            const info = txt ? normalizarCodigoStrict(txt) : null;
            if (info && !it.foto.cargando) {
              it.mlInfo = info;
              it.foto.mlCodigo = info.codigo;
              it.foto.mlTipo = info.tipo;
              const valMl = validarCodigoContraDxfDeFoto(info.codigo, it.foto, it.card);
              if (!valMl.tieneDxf || valMl.cuadra) {
                it.foto.ocrCodigo = info.codigo;
                it.foto.ocrTipo = info.tipo;
                it.foto.ocrMotor = "ML Kit";
                if (it.card) {
                  recalcularIdentidadYAlertasTarjeta(it.card);
                  if (!APP_DATA.ruletaAbiertaCardId) actualizarSoloCabeceraTarjetaDOM(it.card);
                  if (it.card.pueblo && it.card.codigo) programarConsultaDriveCard(it.card, 150);
                }
              }
            }
            return info;
          } catch (_) {
            return it.mlInfo || null;
          }
        }));

        const payload = lote.length === 1
          ? {
            action: "ocrDigitos",
            base64: lote[0].b64,
            tipoContexto: lote[0].tipoContexto
          }
          : {
            action: "ocrDigitos",
            imagenes: lote.map(x => ({
              id: x.foto.id,
              base64: x.b64,
              tipoContexto: x.tipoContexto
            }))
          };

        let res = null;
        let errMsg = "";
        try {
          const [gemRes] = await Promise.all([
            apiPost(payload, timeoutMs).catch(err => ({ __err: err })),
            mlPromise
          ]);
          if (gemRes && gemRes.__err) {
            errMsg = gemRes.__err.message || "Tiempo de espera agotado";
          } else if (!gemRes || !gemRes.ok) {
            res = gemRes;
            errMsg = (gemRes && (gemRes.errorDetalle || gemRes.error)) || "Error leyendo";
          } else {
            res = gemRes;
          }
        } catch (err) {
          errMsg = (err && err.message) || "Error de red";
        } finally {
          lote.forEach(it => {
            delete it.foto.dbmLeyendo;
            delete it.foto.ocrBase64Temp;
          });
        }

        if (res && res.ok) {
          const resultados = Array.isArray(res.resultados)
            ? res.resultados
            : [{
              id: lote[0].foto.id,
              ok: true,
              info: res.info,
              vista: res.vista_real || res.vista,
              lectura_dBm: res.lectura_dBm || "",
              rawDescartado: res.rawDescartado
            }];

          lote.forEach((item, idx) => {
            const r = resultados.find(x => x.id === item.foto.id) || resultados[idx] || {};
            const f = item.foto;
            const loc = buscarFotoEnTarjetas(f.id);
            const cardAct = loc ? loc.card : item.card;

            if (r.ok === false) {
              if (item.mlInfo) {
                f.ocrEstado = "ok";
                f.ocrCodigo = item.mlInfo.codigo;
                f.ocrTipo = item.mlInfo.tipo;
                f.ocrMotor = "ML Kit";
              } else {
                f.ocrEstado = "error";
                f.ocrErrorDetalle = r.errorDetalle || "Error en OCR";
              }
              if (f.rawBlobId) encolarCompresionFondo(f.id);
              return;
            }

            f.dbmEscaneado = true;
            if (r.info) {
              f.geminiCodigo = r.info.codigo;
              f.geminiTipo = r.info.tipo;
            }

            const consenso = resolverConsensoMlYGemini(f, cardAct, item.job.forzarIA ? null : item.mlInfo, r.info || null);
            const tipoEfectivo = (consenso.info && consenso.info.tipo) || (cardAct ? cardAct.tipo : "CTO");
            const permitePot = esElementoConPotencia(tipoEfectivo);

            let dbmLeido = permitePot ? (r.lectura_dBm || "") : "";
            let vistaRes = dbmLeido ? "Potencia" : (r.vista_real || r.vista || "");
            if (!permitePot && vistaRes === "Potencia") {
              vistaRes = "";
              dbmLeido = "";
            }

            if (dbmLeido) f.lecturaDbm = dbmLeido;

            const puedeCambiarVista = !f.vistaFijadaManual || Boolean(item.job.forzarIA && !f.ancladaEnCardId);
            if (vistaRes && puedeCambiarVista) {
              f.vista = vistaRes;
            }

            if (f.vista === "Panorámica") {
              f.ocrEstado = "sin_codigo";
              f.ocrCodigo = null;
              f.ocrTipo = null;
              f.ocrRawDescartado = "";
              f.ocrMotor = "Gemini";
            } else if (consenso.info) {
              f.ocrEstado = "ok";
              f.ocrCodigo = consenso.info.codigo;
              f.ocrTipo = consenso.info.tipo;
              f.ocrMotor = consenso.motor || "Gemini";
              f.ocrRawDescartado = "";
            } else {
              f.ocrEstado = "sin_codigo";
              f.ocrCodigo = null;
              f.ocrTipo = null;
              f.ocrRawDescartado = "";
            }

            if (cardAct) {
              sanearVistasDeCardSegunTipo(cardAct);
              recalcularIdentidadYAlertasTarjeta(cardAct);
              if (cardAct.pueblo && cardAct.codigo) programarConsultaDriveCard(cardAct, 120);
            }
            if (f.rawBlobId) encolarCompresionFondo(f.id);
          });

          return { rateLimited: false };
        }

        const es429 = Boolean(res && res.rateLimit);
        const msgFinal = es429
          ? "Límite temporal API (15 RPM). Reintenta en unos segundos."
          : (errMsg || "Tiempo de espera agotado");

        lote.forEach(item => {
          const f = item.foto;
          if (item.mlInfo) {
            f.ocrEstado = "ok";
            f.ocrCodigo = item.mlInfo.codigo;
            f.ocrTipo = item.mlInfo.tipo;
            f.ocrMotor = "ML Kit";
          } else {
            f.ocrEstado = "error";
            f.ocrErrorDetalle = msgFinal;
          }
          if (f.rawBlobId) encolarCompresionFondo(f.id);
          const locErr = buscarFotoEnTarjetas(f.id);
          if (locErr && locErr.card) recalcularIdentidadYAlertasTarjeta(locErr.card);
        });

        if (!primerErrorMostrado && msgFinal) {
          primerErrorMostrado = true;
          mostrarToast(es429 ? "⏳ " + msgFinal : "OCR: " + msgFinal, 4000);
        }

        return { rateLimited: es429 };
      };

      for (let i = 0; i < colaGeminiAltaPrec.length; i++) {
        const st = await ejecutarTandaGemini([colaGeminiAltaPrec[i]], OCR_TIMEOUT_SINGLE_MS);
        if (!APP_DATA.ruletaAbiertaCardId) renderTarjetas();
        else actualizarIndicadoresLecturaTodasTarjetas();
        if (st.rateLimited) {
          colaGeminiAltaPrec.slice(i + 1).forEach(x => {
            x.foto.ocrEstado = x.mlInfo ? "ok" : "error";
            x.foto.ocrErrorDetalle = "Límite temporal API (15 RPM).";
            delete x.foto.dbmLeyendo;
            if (x.foto.rawBlobId) encolarCompresionFondo(x.foto.id);
          });
          break;
        }
      }

      const BATCH_SIZE = 4;
      for (let b = 0; b < colaGeminiNormal.length; b += BATCH_SIZE) {
        const lote = colaGeminiNormal.slice(b, b + BATCH_SIZE);
        const timeout = lote.length > 1 ? OCR_TIMEOUT_BATCH_MS : OCR_TIMEOUT_SINGLE_MS;
        const st = await ejecutarTandaGemini(lote, timeout);
        if (!APP_DATA.ruletaAbiertaCardId) renderTarjetas();
        else actualizarIndicadoresLecturaTodasTarjetas();

        if (st.rateLimited) {
          colaGeminiNormal.slice(b + BATCH_SIZE).forEach(x => {
            x.foto.ocrEstado = x.mlInfo ? "ok" : "error";
            x.foto.ocrErrorDetalle = "Límite temporal API (15 RPM).";
            delete x.foto.dbmLeyendo;
            if (x.foto.rawBlobId) encolarCompresionFondo(x.foto.id);
          });
          break;
        }
      }
    }
  } finally {
    todasLasTarjetas().forEach(c => {
      (c.fotos || []).forEach(f => {
        if (f.ocrEstado === "leyendo") {
          f.ocrEstado = f.ocrCodigo ? "ok" : "sin_codigo";
        }
        delete f.dbmLeyendo;
      });
    });
    APP_DATA.ocrRunning = false;
  }

  const modalSubidaAbierto = document.getElementById("confirmarSubidaModal")?.style.display === "flex";
  if (APP_DATA.ruletaAbiertaCardId || modalSubidaAbierto) {
    APP_DATA.consolidacionPendienteOcr = true;
    await guardarSesionLocal();
  } else {
    consolidarTarjetasTrasOcr();
    await guardarSesionYRender();
  }

  todasLasTarjetas().forEach(c => {
    if (c.pueblo && c.codigo) {
      programarConsultaDriveCard(c, 150);
      verificarDuplicadosDHashEnCard(c);
    }
  });
}

async function solicitarLecturaDbmPotencia(card, foto) {
  if (!card || !esElementoConPotencia(card.tipo) || !foto || foto.cargando || foto.lecturaDbm || foto.dbmLeyendo) return;
  if (!navigator.onLine || !FTTH_STATE.pin) return;

  foto.dbmLeyendo = true;
  actualizarIndicadorLecturaEnTarjetaDOM(card);

  try {
    let payload = null;
    const srcId = foto.rawBlobId || foto.blobId;
    if (srcId) {
      const blob = await idbGetImageBlob(srcId);
      if (blob) {
        const comp = await comprimirParaGemini(blob, true);
        if (comp && comp.base64) payload = { action: "ocrDigitos", base64: comp.base64, tipoContexto: card.tipo };
      }
    } else if (foto.sourceCloudFileId) {
      const b64Cache = await obtenerBase64CacheDriveSinPrefijo(foto.sourceCloudFileId);
      payload = (b64Cache && b64Cache.length >= 100)
        ? { action: "ocrDigitos", base64: b64Cache, tipoContexto: card.tipo }
        : { action: "ocrDigitos", fileId: foto.sourceCloudFileId, tipoContexto: card.tipo };
    }

    if (!payload) return;

    const res = await apiPost(payload, OCR_TIMEOUT_SINGLE_MS);
    if (res && res.ok) {
      foto.dbmEscaneado = true;
      if (res.lectura_dBm) {
        foto.lecturaDbm = res.lectura_dBm;
        if (!APP_DATA.ruletaAbiertaCardId) actualizarMiniaturaUnicaDOM(card, foto);
      }
      await guardarSesionLocal();
    }
  } catch (_) {
  } finally {
    delete foto.dbmLeyendo;
    actualizarIndicadorLecturaEnTarjetaDOM(card);
  }
}

async function rescatarOcrFotoIndividual(cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto || foto.cargando || foto.esCopiaPotencia) return;

  if (!navigator.onLine) {
    mostrarToast("⚠️ Sin cobertura · Comprueba conexión y reintenta", 3500);
    return;
  }
  if (!FTTH_STATE.pin) {
    mostrarToast("Inicia sesión con el PIN para leer", 3000);
    return;
  }
  if (foto.rescateActivo) return;

  mostrarToast("Relanzando lectura de alta precisión...", 2000);
  foto.rescateActivo = true;
  foto.ocrEstado = "leyendo";
  actualizarIndicadorLecturaEnTarjetaDOM(card);
  actualizarMiniaturaUnicaDOM(card, foto);

  try {
    const srcId = foto.rawBlobId || foto.blobId;
    const blob = srcId ? await idbGetImageBlob(srcId) : null;
    if (!blob) throw new Error("Imagen local no disponible");

    const comp = await comprimirParaGemini(blob, true);
    if (!comp || !comp.base64) throw new Error("No se pudo preparar la imagen");

    const res = await apiPost({
      action: "ocrDigitos",
      base64: comp.base64,
      rescate: true,
      tipoContexto: card.tipo
    }, OCR_TIMEOUT_BATCH_MS);

    if (!res || !res.ok) {
      throw new Error((res && (res.errorDetalle || res.error)) || "Error de lectura en rescate");
    }

    foto.dbmEscaneado = true;
    const permitePot = esElementoConPotencia((res.info && res.info.tipo) || card.tipo);
    const dbmRes = permitePot ? (res.lectura_dBm || "") : "";
    if (dbmRes) foto.lecturaDbm = dbmRes;

    let vistaRes = dbmRes ? "Potencia" : (res.vista_real || res.vista || "");
    if (!permitePot && vistaRes === "Potencia") vistaRes = "";
    if (vistaRes && !foto.vistaFijadaManual) foto.vista = vistaRes;

    if (foto.vista === "Panorámica") {
      foto.ocrEstado = "sin_codigo";
      foto.ocrCodigo = null;
      foto.ocrTipo = null;
      foto.ocrErrorDetalle = "";
      mostrarToast("Clasificada como Panorámica", 2200);
    } else if (res.info) {
      foto.geminiCodigo = res.info.codigo;
      foto.geminiTipo = res.info.tipo;
      foto.ocrEstado = "ok";
      foto.ocrCodigo = res.info.codigo;
      foto.ocrTipo = res.info.tipo;
      foto.ocrMotor = `Rescate (${res.modelo || "Flash"})`;
      foto.ocrErrorDetalle = "";
      foto.ocrAvisoIgnoradoPara = "";

      if ((card.editadoManual || card.bloqueadaCompletar) && card.codigo && card.codigo !== res.info.codigo) {
        const visAct = formatearCodigoVisible(card.tipo, card.codigo);
        const visNuevo = formatearCodigoVisible(res.info.tipo, res.info.codigo);
        const cambiar = await mostrarConfirmDialog({
          icon: "🔄",
          title: `¿Cambiar a ${visNuevo}?`,
          message: `El rescate leyó ${visNuevo}, pero esta caja tiene ${visAct}.`,
          cancelText: "Mantener actual",
          okText: `Usar ${visNuevo}`,
          okTone: "primary"
        });
        if (cambiar) {
          card.tipo = res.info.tipo;
          card.numNodo = res.info.numNodo;
          card.numCaja = res.info.numCaja;
          if (res.info.prefijo) card.prefijoRA = res.info.prefijo;
          card.codigo = res.info.codigo;
          card.editadoManual = true;
          card.identidadFijada = true;
        }
      } else {
        recalcularIdentidadYAlertasTarjeta(card);
      }

      vibrarCorto(22);
      const sufDbm = dbmRes ? ` · ${dbmRes}` : "";
      mostrarToast(`✅ Rescate OK: ${formatearCodigoVisible(res.info.tipo, res.info.codigo)}${sufDbm}`, 3000);
    } else {
      foto.ocrEstado = "sin_codigo";
      foto.ocrErrorDetalle = "";
      recalcularIdentidadYAlertasTarjeta(card);
      mostrarToast(dbmRes ? `✅ Lectura: ${dbmRes}` : "Sin código visible en esta foto", 2600);
    }

    sanearVistasDeCardSegunTipo(card);
    evaluarCruceDxfDeTarjeta(card);
    fusionarTarjetasSiCorresponde(card.id);
    if (foto.rawBlobId) encolarCompresionFondo(foto.id);
    if (card.pueblo && card.codigo) {
      programarConsultaDriveCard(card, 120);
      verificarDuplicadosDHashEnCard(card);
    }
    await guardarSesionYRender();
  } catch (err) {
    foto.ocrEstado = "error";
    foto.ocrErrorDetalle = (err && err.message) ? String(err.message) : "Error de red";
    recalcularIdentidadYAlertasTarjeta(card);
    vibrarAlerta();
    mostrarToast("OCR rescate: " + foto.ocrErrorDetalle, 4000);
    await guardarSesionYRender();
  } finally {
    delete foto.rescateActivo;
    if (foto.ocrEstado === "leyendo") foto.ocrEstado = foto.ocrCodigo ? "ok" : "error";
    actualizarIndicadorLecturaEnTarjetaDOM(card);
  }
}

// ==================== CONSULTA INMEDIATA EN DRIVE + DETECCIÓN VISUAL dHash (64 BITS) ====================
function claveCajaDrive(pueblo, codigo) {
  if (!pueblo || !codigo) return "";
  return `${normTexto(pueblo)}|${String(codigo).trim().toUpperCase()}`;
}

function obtenerInfoDriveCaja(pueblo, codigo) {
  const ck = claveCajaDrive(pueblo, codigo);
  if (!ck) return null;
  const entry = APP_DATA.driveCajaCache.get(ck);
  if (!entry) return null;
  if ((Date.now() - entry.ts) > DRIVE_CAJA_TTL_MS) return null;
  return entry;
}

function invalidarCacheDriveCaja(pueblo, codigo) {
  const ck = claveCajaDrive(pueblo, codigo);
  if (ck) APP_DATA.driveCajaCache.delete(ck);
}

function obtenerDupDriveParaFoto(card, foto) {
  if (!card || !foto || !card.pueblo || !card.codigo) return null;
  const info = obtenerInfoDriveCaja(card.pueblo, card.codigo);
  if (!info || !info.vistas) return null;
  const vistaBase = extraerVistaBaseLocal(foto.vista);
  const lista = info.vistas[vistaBase];
  if (!Array.isArray(lista) || lista.length === 0) return null;
  return {
    count: lista.length,
    primero: lista[0],
    archivos: lista,
    folderUrl: info.folderUrl || ""
  };
}

function claveUploadSigMatch(card, foto) {
  if (!card || !foto) return "";
  return `${claveCajaDrive(card.pueblo, card.codigo)}|${extraerVistaBaseLocal(foto.vista)}|${foto.id}`;
}

function evaluarTipoDuplicadoDrive(card, foto) {
  const dup = obtenerDupDriveParaFoto(card, foto);
  if (!dup) return null;

  const vistaBase = extraerVistaBaseLocal(foto.vista);
  const localHash = String(foto.dHash || "").trim().toLowerCase();
  const sigKey = claveUploadSigMatch(card, foto);
  const matchFirmaReciente = APP_DATA.uploadSigMatchCache.get(sigKey) === true;

  let esMismaFoto = matchFirmaReciente;
  let fileMatch = dup.primero;
  let mejorBits = matchFirmaReciente ? 0 : 99;
  let faltanHashesDrive = [];

  for (let i = 0; i < dup.archivos.length; i++) {
    const a = dup.archivos[i];
    const hDrive = String(a.dHash || APP_DATA.driveDHashCache.get(a.fileId) || "").trim().toLowerCase();
    if (hDrive) {
      if (localHash && hDrive) {
        const bits = distanciaHammingDHash(localHash, hDrive);
        if (bits < mejorBits) {
          mejorBits = bits;
          if (bits <= DHASH_MISMA_FOTO_MAX_BITS) {
            esMismaFoto = true;
            fileMatch = a;
          }
        }
      }
    } else if (a.fileId) {
      faltanHashesDrive.push(a.fileId);
    }
  }

  return {
    dup,
    vistaBase,
    esMismaFoto,
    bits: mejorBits,
    fileMatch: fileMatch || dup.primero,
    faltanHashesDrive,
    pendienteDHash: !esMismaFoto && faltanHashesDrive.length > 0
  };
}

function refrescarUIsTrasDHashActualizado() {
  if (!APP_DATA.ruletaAbiertaCardId && FTTH_STATE.tabActual === "cajas") {
    renderTarjetas();
  }
  const mDup = document.getElementById("dupDriveFotoModal");
  if (mDup && mDup.style.display === "flex" && APP_DATA.dupDriveModalCtx) {
    abrirModalDupDriveFoto(APP_DATA.dupDriveModalCtx.cardId, APP_DATA.dupDriveModalCtx.fotoId, true);
  }
  const mSub = document.getElementById("confirmarSubidaModal");
  if (mSub && mSub.style.display === "flex") {
    renderContenidoConfirmacionSubida();
  }
  if (typeof refrescarComparadorZoomSiAbierto === "function") {
    refrescarComparadorZoomSiAbierto();
  }
}

function encolarCalculoDHashDrive(fileId) {
  if (!fileId) return;
  if (APP_DATA.driveDHashCache.has(fileId) || APP_DATA.driveDHashInFlight.has(fileId)) return;
  if (!APP_DATA.driveDHashQueue.includes(fileId)) {
    APP_DATA.driveDHashQueue.push(fileId);
  }
  procesarColaDHashDrive();
}

async function asegurarDHashFotoDrive(fileId, b64YaDisponible = "") {
  if (!fileId) return "";
  if (APP_DATA.driveDHashCache.has(fileId)) return APP_DATA.driveDHashCache.get(fileId);

  const cachedIdb = await idbGetDriveDHash(fileId);
  if (cachedIdb) {
    APP_DATA.driveDHashCache.set(fileId, cachedIdb);
    return cachedIdb;
  }

  let dataUrl = b64YaDisponible || APP_DATA.driveThumbUrls.get(fileId) || "";
  if (!dataUrl && navigator.onLine && FTTH_STATE.pin) {
    dataUrl = await obtenerImagenDriveCacheada(fileId, { timeoutMs: DRIVE_THUMB_TIMEOUT_MS });
  }
  if (!dataUrl) return "";

  const h = await calcularDHashImagen(dataUrl);
  if (h) {
    APP_DATA.driveDHashCache.set(fileId, h);
    await idbSetDriveDHash(fileId, h);
  }
  return h;
}

function procesarColaDHashDrive() {
  while (APP_DATA.driveDHashActive < DRIVE_DHASH_MAX_CONCURRENCY && APP_DATA.driveDHashQueue.length > 0) {
    const fileId = APP_DATA.driveDHashQueue.shift();
    if (!fileId || APP_DATA.driveDHashCache.has(fileId) || APP_DATA.driveDHashInFlight.has(fileId)) continue;

    APP_DATA.driveDHashActive++;
    APP_DATA.driveDHashInFlight.add(fileId);

    (async () => {
      try {
        const h = await asegurarDHashFotoDrive(fileId);
        if (h) {
          APP_DATA.driveCajaCache.forEach(entry => {
            (entry.archivos || []).forEach(a => {
              if (a.fileId === fileId && !a.dHash) a.dHash = h;
            });
          });
          refrescarUIsTrasDHashActualizado();
        }
      } catch (_) {
      } finally {
        APP_DATA.driveDHashInFlight.delete(fileId);
        APP_DATA.driveDHashActive = Math.max(0, APP_DATA.driveDHashActive - 1);
        procesarColaDHashDrive();
      }
    })();
  }
}

async function verificarDuplicadosDHashEnCard(card) {
  if (!card || !card.pueblo || !card.codigo) return;
  const info = obtenerInfoDriveCaja(card.pueblo, card.codigo);
  if (!info || !info.archivos || !info.archivos.length) return;

  let huboCambio = false;

  for (const f of (card.fotos || [])) {
    if (f.cargando) continue;

    if (!f.dHash && f.blobId) {
      try {
        const blob = await idbGetImageBlob(f.blobId);
        if (blob) {
          const hLocal = await calcularDHashImagen(blob);
          if (hLocal) {
            f.dHash = hLocal;
            huboCambio = true;
          }
        }
      } catch (_) {}
    }

    const dup = obtenerDupDriveParaFoto(card, f);
    if (!dup) continue;

    const sigKey = claveUploadSigMatch(card, f);
    if (!APP_DATA.uploadSigMatchCache.has(sigKey)) {
      try {
        const matchSig = await idbBuscarFirmaUploadReciente(card.pueblo, card.codigo, f.vista, f);
        APP_DATA.uploadSigMatchCache.set(sigKey, Boolean(matchSig));
        if (matchSig) huboCambio = true;
      } catch (_) {}
    }

    for (const a of dup.archivos) {
      if (a.dHash) {
        APP_DATA.driveDHashCache.set(a.fileId, a.dHash);
        continue;
      }
      if (APP_DATA.driveDHashCache.has(a.fileId)) {
        a.dHash = APP_DATA.driveDHashCache.get(a.fileId);
        continue;
      }
      const fromIdb = await idbGetDriveDHash(a.fileId);
      if (fromIdb) {
        APP_DATA.driveDHashCache.set(a.fileId, fromIdb);
        a.dHash = fromIdb;
        huboCambio = true;
      } else if (navigator.onLine && FTTH_STATE.pin) {
        encolarCalculoDHashDrive(a.fileId);
      }
    }
  }

  if (huboCambio) refrescarUIsTrasDHashActualizado();
}

function calcularSiguienteNumeroLibreVista(card, foto) {
  const vistaBase = extraerVistaBaseLocal(foto.vista);
  const dup = obtenerDupDriveParaFoto(card, foto);
  const usados = new Set();

  if (dup && Array.isArray(dup.archivos)) {
    dup.archivos.forEach((a, idx) => {
      usados.add(a.num > 0 ? a.num : (idx + 1));
    });
  } else {
    const cloudSame = (card.cloudFotos || []).filter(cf => extraerVistaBaseLocal(cf.vista || cf.nombre) === vistaBase);
    cloudSame.forEach((_, idx) => usados.add(idx + 1));
  }

  (card.fotos || []).forEach(other => {
    if (other.id === foto.id || other.cargando) return;
    if (extraerVistaBaseLocal(other.vista) !== vistaBase) return;
    if (other.driveDecision === "mantener" && other.driveTargetNum > 0) {
      usados.add(other.driveTargetNum);
    }
  });

  let n = 2;
  while (usados.has(n)) n++;
  return n;
}

function programarConsultaDriveCard(card, delayMs = 250) {
  if (!card || !card.pueblo || !card.codigo) return;
  if (!navigator.onLine || !FTTH_STATE.pin) return;
  const ck = claveCajaDrive(card.pueblo, card.codigo);
  if (!ck || obtenerInfoDriveCaja(card.pueblo, card.codigo)) return;

  clearTimeout(APP_DATA.driveCheckTimers.get(ck));
  const t = setTimeout(() => {
    APP_DATA.driveCheckTimers.delete(ck);
    consultarCajaDriveInmediata(card.provincia || obtenerProvinciaDePueblo(card.pueblo), card.pueblo, card.codigo);
  }, delayMs);
  APP_DATA.driveCheckTimers.set(ck, t);
}

async function consultarCajaDriveInmediata(provincia, pueblo, codigo, forzar = false) {
  const ck = claveCajaDrive(pueblo, codigo);
  if (!ck || !navigator.onLine || !FTTH_STATE.pin) return null;
  if (!forzar) {
    const cached = obtenerInfoDriveCaja(pueblo, codigo);
    if (cached) return cached;
  }
  if (APP_DATA.driveCajaInFlight.has(ck)) {
    return await APP_DATA.driveCajaInFlight.get(ck);
  }

  const prom = (async () => {
    try {
      const res = await apiPost({
        action: "consultarCajaDrive",
        provincia: provincia || obtenerProvinciaDePueblo(pueblo),
        pueblo,
        codigo
      }, 9000);

      if (res && res.ok) {
        const archivos = Array.isArray(res.archivos) ? res.archivos : [];
        archivos.forEach(a => {
          if (a && a.fileId && a.dHash) {
            APP_DATA.driveDHashCache.set(a.fileId, a.dHash);
            idbSetDriveDHash(a.fileId, a.dHash).catch(() => {});
          }
        });

        const entry = {
          ts: Date.now(),
          pueblo: res.pueblo || pueblo,
          codigo: res.codigo || codigo,
          folderId: res.folderId || "",
          folderUrl: res.folderUrl || "",
          vistas: res.vistas || { Abierta: [], Cerrada: [], Potencia: [], "Panorámica": [] },
          archivos: archivos
        };
        APP_DATA.driveCajaCache.set(ck, entry);

        if ("elementoActualizado" in res) {
          await actualizarCacheLocalElementoDrive(entry.pueblo, entry.codigo, res.elementoActualizado || null);
          if (typeof refrescarMarcadoresMapa === "function" && FTTH_STATE.tabActual === "mapa") {
            refrescarMarcadoresMapa();
          }
          if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.pueblo === entry.pueblo) {
            renderListadoExcel();
          }
        }

        const idsVivos = new Set(archivos.map(a => a.fileId));
        todasLasTarjetas().forEach(c => {
          if (c.pueblo === entry.pueblo && c.codigo === entry.codigo) {
            if (Array.isArray(c.cloudFotos) && c.cloudFotos.length > 0) {
              c.cloudFotos = c.cloudFotos.filter(cf => idsVivos.has(cf.fileId));
            }
            verificarDuplicadosDHashEnCard(c);
          }
        });

        if (!APP_DATA.ruletaAbiertaCardId && FTTH_STATE.tabActual === "cajas") {
          renderTarjetas();
        }
        const mSub = document.getElementById("confirmarSubidaModal");
        if (mSub && mSub.style.display === "flex") {
          renderContenidoConfirmacionSubida();
        }
        return entry;
      }
    } catch (_) {
    } finally {
      APP_DATA.driveCajaInFlight.delete(ck);
      const mSub = document.getElementById("confirmarSubidaModal");
      if (mSub && mSub.style.display === "flex") {
        renderContenidoConfirmacionSubida();
      }
    }
    return null;
  })();

  APP_DATA.driveCajaInFlight.set(ck, prom);
  return await prom;
}

async function aplicarDecisionDupFotoEnMiniatura(cardId, fotoId, accion) {
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;

  if (accion === "descartar") {
    await eliminarFotoLocal(cardId, fotoId);
    mostrarToast("Foto descartada", 1800);
    return;
  }

  if (accion === "sustituir") {
    foto.driveDecision = "sustituir";
    foto.driveTargetNum = 0;
  } else if (accion === "mantener") {
    foto.driveDecision = "mantener";
    foto.driveTargetNum = calcularSiguienteNumeroLibreVista(card, foto);
    foto.esExtraMismaVista = true;
  }

  await guardarSesionYRender();
}

// ==================== CONSOLIDACIÓN POST-OCR (BARRERA 25-30 m · 45 MIN · FOCO COMPARTIR) ====================
function fusionarTarjetasSiCorresponde(cardPrioritariaId = null) {
  let fusionadas = 0;

  for (let i = 0; i < APP_DATA.cards.length; i++) {
    const base = APP_DATA.cards[i];
    if (!base || !base.codigo) continue;

    for (let j = APP_DATA.cards.length - 1; j > i; j--) {
      const otra = APP_DATA.cards[j];
      if (!otra || !otra.codigo) continue;
      if (base.codigo !== otra.codigo) continue;

      const pueblosCompatibles =
        (!base.pueblo && !otra.pueblo) ||
        !base.pueblo ||
        !otra.pueblo ||
        normTexto(base.pueblo) === normTexto(otra.pueblo);
      if (!pueblosCompatibles) continue;

      const involucraPrioritaria = cardPrioritariaId && (base.id === cardPrioritariaId || otra.id === cardPrioritariaId);
      if (!involucraPrioritaria && (base.separadaManual || otra.separadaManual)) continue;

      if (!involucraPrioritaria && !tarjetasCompatiblesEspacialmente(base, otra)) continue;

      const estabaExp = esTarjetaDesplegada(otra.id);
      fusionarTarjetaEnDestino(base, otra, false);
      if (estabaExp) APP_DATA.expandedCardIds.add(base.id);
      if (APP_DATA.focusedCardId === otra.id) APP_DATA.focusedCardId = base.id;
      if (APP_DATA.sharedFocusCardId === otra.id) APP_DATA.sharedFocusCardId = base.id;
      APP_DATA.expandedCardIds.delete(otra.id);
      APP_DATA.cards.splice(j, 1);
      fusionadas++;
    }
  }

  if (fusionadas > 0 && cardPrioritariaId) {
    mostrarToast("🔗 Cajas unificadas", 2000);
  }
}

function separarSecuenciaSinExifPorCodigo(card) {
  const reales = card.fotos.filter(f => !f.esCopiaPotencia);
  const copiasPot = card.fotos.filter(f => f.esCopiaPotencia);
  if (reales.length <= 1) return [card];

  const ordenadas = [...reales].sort((a, b) => {
    if (a.seqBatchId && a.seqBatchId === b.seqBatchId && typeof a.seqIdx === "number" && typeof b.seqIdx === "number") {
      return a.seqIdx - b.seqIdx;
    }
    return String(a.fileName || "").localeCompare(String(b.fileName || ""), undefined, { numeric: true });
  });

  const anclas = [];
  ordenadas.forEach((f, idx) => {
    if (f.ocrCodigo && f.vista !== "Panorámica") anclas.push({ idx, codigo: f.ocrCodigo });
  });

  const codsUnicos = new Set(anclas.map(a => a.codigo));
  if (codsUnicos.size <= 1) {
    card.fotos = [...ordenadas, ...copiasPot];
    recalcularIdentidadYAlertasTarjeta(card);
    return [card];
  }

  const grupos = new Map();
  const getGrupo = cod => {
    if (!grupos.has(cod)) grupos.set(cod, []);
    return grupos.get(cod);
  };

  ordenadas.forEach((f, idx) => {
    if (f.ocrCodigo && f.vista !== "Panorámica") {
      getGrupo(f.ocrCodigo).push(f);
      return;
    }
    let prev = null, next = null;
    for (let i = 0; i < anclas.length; i++) {
      if (anclas[i].idx < idx) prev = anclas[i];
      if (anclas[i].idx > idx && !next) next = anclas[i];
    }
    if (!prev && next) getGrupo(next.codigo).push(f);
    else if (prev && !next) getGrupo(prev.codigo).push(f);
    else if (prev && next) {
      const gPrev = getGrupo(prev.codigo);
      if (gPrev.some(x => x.vista === f.vista)) getGrupo(next.codigo).push(f);
      else gPrev.push(f);
    } else {
      getGrupo(anclas[0].codigo).push(f);
    }
  });

  copiasPot.forEach(cp => {
    let asignada = false;
    grupos.forEach(arr => {
      if (!asignada && arr.some(x => x.id === cp.sourceFotoId)) {
        arr.push(cp);
        asignada = true;
      }
    });
    if (!asignada) {
      const firstArr = grupos.values().next().value;
      if (firstArr) firstArr.push(cp);
    }
  });

  const result = [];
  let primera = true;
  grupos.forEach((fotosGrupo, cod) => {
    const info = normalizarCodigoStrict(cod);
    const nueva = crearTarjetaNueva({
      tipo: info ? info.tipo : card.tipo,
      numNodo: info ? info.numNodo : card.numNodo,
      numCaja: info ? info.numCaja : card.numCaja,
      prefijoRA: info ? info.prefijo : card.prefijoRA,
      codigo: info ? info.codigo : cod,
      pueblo: card.pueblo,
      provincia: card.provincia,
      lat: card.lat,
      lng: card.lng,
      gpsAcc: card.gpsAcc ?? null
    });
    nueva.fotos = fotosGrupo;
    if (primera) {
      nueva.id = card.id;
      if (Array.isArray(card.cloudFotos) && card.cloudFotos.length > 0) {
        nueva.cloudFotos = card.cloudFotos;
        nueva.folderId = card.folderId;
        nueva.folderUrl = card.folderUrl;
      }
      primera = false;
    }
    sanearVistasDeCardSegunTipo(nueva);
    recalcularIdentidadYAlertasTarjeta(nueva);
    result.push(nueva);
  });

  return result;
}

function consolidarTarjetasTrasOcr() {
  APP_DATA.cards.forEach(c => recalcularIdentidadYAlertasTarjeta(c));

  const trasSeparar = [];
  for (const card of APP_DATA.cards) {
    if (!card) continue;
    card.relecturaForzada = false;
    delete card._codigoPrevioReleer;

    if (card.bloqueadaCompletar || card.separadaManual || card.fotos.length <= 1) {
      trasSeparar.push(card);
      continue;
    }

    const reales = card.fotos.filter(f => !f.esCopiaPotencia);
    if (reales.some(f => f.movidaManual || f.ancladaEnCardId === card.id)) {
      trasSeparar.push(card);
      continue;
    }

    if (card.secuenciaSinExif || (reales.length > 1 && reales.every(f => f.sinExifReal))) {
      card.secuenciaSinExif = false;
      trasSeparar.push(...separarSecuenciaSinExifPorCodigo(card));
      continue;
    }

    const codigosUnicos = new Set();
    const anclas = [];
    card.fotos.forEach((f, idx) => {
      if (f.esCopiaPotencia || f.vista === "Panorámica" || !f.ocrCodigo) return;
      codigosUnicos.add(f.ocrCodigo);
      anclas.push({ idx, codigo: f.ocrCodigo, foto: f });
    });

    if (codigosUnicos.size <= 1) {
      trasSeparar.push(card);
      continue;
    }

    const grupos = new Map();
    const getGrupo = cod => {
      if (!grupos.has(cod)) grupos.set(cod, []);
      return grupos.get(cod);
    };

    const sinEncaje = [];
    const copiasDiferidas = [];

    card.fotos.forEach((f, idx) => {
      if (f.esCopiaPotencia) {
        copiasDiferidas.push(f);
        return;
      }

      if (f.ocrCodigo && f.vista !== "Panorámica") {
        getGrupo(f.ocrCodigo).push(f);
        return;
      }

      if (tieneGpsValidoObjeto(f)) {
        let mejor = null, mejorD = Infinity;
        for (const a of anclas) {
          if (tieneGpsValidoObjeto(a.foto) && estanEnVentanaYProximidad(f, a.foto)) {
            const d = distanciaMetros(f.lat, f.lng, a.foto.lat, a.foto.lng);
            if (d < mejorD) { mejorD = d; mejor = a; }
          }
        }
        if (mejor) getGrupo(mejor.codigo).push(f);
        else sinEncaje.push(f);
        return;
      }

      if (f.hasExifDate && f.dateMs) {
        let mejor = null, mejorT = Infinity;
        for (const a of anclas) {
          if (!tieneGpsValidoObjeto(a.foto) && a.foto.hasExifDate && a.foto.dateMs) {
            const diff = Math.abs(f.dateMs - a.foto.dateMs);
            if (diff <= VENTANA_AGRUPACION_MS && diff < mejorT) { mejorT = diff; mejor = a; }
          }
        }
        if (mejor) { getGrupo(mejor.codigo).push(f); return; }
      }

      if (f.sinExifReal) {
        let prev = null, next = null;
        for (const a of anclas) {
          if (a.idx < idx) prev = a;
          if (a.idx > idx && !next) next = a;
        }
        if (!prev && next) { getGrupo(next.codigo).push(f); return; }
        if (prev && !next) { getGrupo(prev.codigo).push(f); return; }
        if (prev && next) {
          const gPrev = getGrupo(prev.codigo);
          if (gPrev.some(x => x.vista === f.vista)) getGrupo(next.codigo).push(f);
          else gPrev.push(f);
          return;
        }
      }

      sinEncaje.push(f);
    });

    copiasDiferidas.forEach(cp => {
      let asignada = false;
      grupos.forEach(arr => {
        if (!asignada && arr.some(x => x.id === cp.sourceFotoId)) {
          arr.push(cp);
          asignada = true;
        }
      });
      if (!asignada) {
        const firstArr = grupos.values().next().value;
        if (firstArr) firstArr.push(cp);
      }
    });

    let primera = true;
    grupos.forEach((fotosGrupo, cod) => {
      const info = normalizarCodigoStrict(cod);
      const fGps = fotosGrupo.find(x => tieneGpsValidoObjeto(x));
      const nueva = crearTarjetaNueva({
        tipo: info ? info.tipo : card.tipo,
        numNodo: info ? info.numNodo : card.numNodo,
        numCaja: info ? info.numCaja : card.numCaja,
        prefijoRA: info ? info.prefijo : card.prefijoRA,
        codigo: info ? info.codigo : cod,
        pueblo: fGps ? "" : card.pueblo,
        provincia: fGps ? "" : card.provincia,
        lat: fGps ? fGps.lat : null,
        lng: fGps ? fGps.lng : null,
        gpsAcc: fGps ? (fGps.gpsAcc ?? null) : null
      });
      nueva.fotos = fotosGrupo;
      if (primera) { nueva.id = card.id; primera = false; }
      sanearVistasDeCardSegunTipo(nueva);
      recalcularIdentidadYAlertasTarjeta(nueva);
      if (!nueva.pueblo && card.pueblo) {
        nueva.pueblo = card.pueblo;
        nueva.provincia = card.provincia;
      }
      trasSeparar.push(nueva);
    });

    if (sinEncaje.length > 0) {
      sinEncaje.forEach(f => {
        if (tieneGpsValidoObjeto(f)) {
          const cardSuelta = crearTarjetaNueva({
            lat: f.lat,
            lng: f.lng,
            gpsAcc: f.gpsAcc ?? null
          });
          cardSuelta.fotos.push(f);
          completarGpsYPuebloDeCard(cardSuelta, f);
          evaluarCruceDxfDeTarjeta(cardSuelta);
          trasSeparar.push(cardSuelta);
        } else {
          APP_DATA.orphanPhotos.push(f);
        }
      });
    }
  }

  APP_DATA.cards = trasSeparar.filter(c =>
    c.fotos.length > 0 || (c.cloudFotos && c.cloudFotos.length > 0) || c.mantenerVacia
  );

  const confirmadas = APP_DATA.cards.filter(c => Boolean(c.codigo) && !c.separadaManual);
  if (confirmadas.length > 0) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const card = APP_DATA.cards[i];
      if (card.codigo || card.separadaManual || card.bloqueadaCompletar || (card.cloudFotos && card.cloudFotos.length > 0)) continue;

      const sobran = [];
      for (const f of card.fotos) {
        if (f.ancladaEnCardId === card.id || f.movidaManual || f.esCopiaPotencia) { sobran.push(f); continue; }
        let destino = null, mejorScore = Infinity;
        for (const dest of confirmadas) {
          if (tieneGpsValidoObjeto(f) && !fotoEncajaEspacialmenteEnCard(dest, f)) continue;
          for (const df of dest.fotos) {
            if (df.esCopiaPotencia) continue;
            if (!estanEnVentanaYProximidad(f, df)) continue;
            const score = (tieneGpsValidoObjeto(f) && tieneGpsValidoObjeto(df))
              ? distanciaMetros(f.lat, f.lng, df.lat, df.lng)
              : (Math.abs((f.dateMs || 0) - (df.dateMs || 0)) / 1000);
            if (score < mejorScore) { mejorScore = score; destino = dest; }
          }
        }
        if (destino) {
          if (!esElementoConPotencia(destino.tipo) && f.vista === "Potencia") f.vista = "Abierta";
          destino.fotos.push(f);
          if (APP_DATA.sharedFocusCardId === card.id) APP_DATA.sharedFocusCardId = destino.id;
        } else {
          sobran.push(f);
        }
      }
      card.fotos = sobran;
      if (card.fotos.length === 0 && !card.mantenerVacia) {
        APP_DATA.expandedCardIds.delete(card.id);
        APP_DATA.cards.splice(i, 1);
      }
    }
  }

  fusionarTarjetasSiCorresponde(null);

  const hayTarjetasConCodigo = APP_DATA.cards.some(c => Boolean(c.codigo));
  if (hayTarjetasConCodigo) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const card = APP_DATA.cards[i];
      if (card.codigo || card.editadoManual || card.bloqueadaCompletar || card.separadaManual || card.mantenerVacia) continue;
      if (card.cloudFotos && card.cloudFotos.length > 0) continue;
      if (card.fotos.some(f => f.ancladaEnCardId === card.id || f.movidaManual || f.cargando || f.ocrEstado === "leyendo" || f.ocrEstado === "pendiente")) continue;
      if (!card.fotos.every(f => f.importadaLote && !f.ocrCodigo)) continue;

      card.fotos.forEach(f => APP_DATA.orphanPhotos.push(f));
      APP_DATA.expandedCardIds.delete(card.id);
      APP_DATA.cards.splice(i, 1);
    }
  }

  APP_DATA.cards.forEach(c => {
    sanearVistasDeCardSegunTipo(c);
    recalcularIdentidadYAlertasTarjeta(c);
  });

  if (APP_DATA.sharedFocusCardId) {
    const sharedCard = buscarTarjetaPorId(APP_DATA.sharedFocusCardId);
    APP_DATA.sharedFocusCardId = null;
    if (sharedCard) {
      moverTarjetaAlInicio(sharedCard.id);
      expandirYEnfocarTarjeta(sharedCard.id);
      if (FTTH_STATE.tabActual === "cajas") resetearScrollVista("vistaCajas");
    }
  }

  Array.from(APP_DATA.expandedCardIds).forEach(id => {
    if (!buscarTarjetaPorId(id)) APP_DATA.expandedCardIds.delete(id);
  });
  if (APP_DATA.focusedCardId && !APP_DATA.expandedCardIds.has(APP_DATA.focusedCardId)) {
    const primeraExp = APP_DATA.cards.find(c => APP_DATA.expandedCardIds.has(c.id));
    APP_DATA.focusedCardId = primeraExp ? primeraExp.id : null;
  }
}

function recalcularIdentidadYAlertasTarjeta(card) {
  if (!card) return;
  const bloqueada = Boolean(card.editadoManual || card.bloqueadaCompletar);

  if (!bloqueada) {
    const fotosReales = (card.fotos || []).filter(f => !f.cargando && !f.esCopiaPotencia && f.vista !== "Panorámica");
    const fotosPropias = fotosReales.filter(f => !f.movidaManual);
    const poolIdentidad = (card.codigo || fotosPropias.some(f => f.ocrCodigo)) ? fotosPropias : fotosReales;

    const fCerrada = poolIdentidad.find(f => f.vista === "Cerrada" && f.ocrCodigo);
    const fAbierta = poolIdentidad.find(f => f.vista === "Abierta" && f.ocrCodigo);
    const fOtra = poolIdentidad.find(f => Boolean(f.ocrCodigo));

    const ganadora = fCerrada || fAbierta || fOtra;

    if (ganadora) {
      const info = normalizarCodigoStrict(ganadora.ocrCodigo);
      if (info) {
        const cambioCodigo = card.codigo !== info.codigo || card.tipo !== info.tipo;
        card.tipo = info.tipo;
        card.numNodo = info.numNodo;
        card.numCaja = info.numCaja;
        if (info.prefijo) card.prefijoRA = info.prefijo;
        card.codigo = info.codigo;
        card.dxfAsignado = false;
        card.identidadFijada = true;

        if (info.tipo === "EMPALME_RA" && info.prefijo && !card.pueblo) {
          const pPorPref = obtenerPuebloPorPrefijo(info.prefijo);
          if (pPorPref) {
            card.pueblo = pPorPref;
            card.provincia = obtenerProvinciaDePueblo(pPorPref);
          }
        }
        if (cambioCodigo) sanearVistasDeCardSegunTipo(card);
      }
    }
  }

  if (!tieneGpsValidoObjeto(card)) {
    const fGps = card.fotos.find(f => tieneGpsValidoObjeto(f) && (!card.codigo || !f.ocrCodigo || f.ocrCodigo === card.codigo));
    if (fGps) {
      card.lat = fGps.lat;
      card.lng = fGps.lng;
      card.gpsAcc = typeof fGps.gpsAcc === "number" ? fGps.gpsAcc : null;
    }
  }

  evaluarCruceDxfDeTarjeta(card);
}

function verificarResetIdentidadSiSinFotosValidas(card) {
  if (!card || card.bloqueadaCompletar) return;
  if (Array.isArray(card.cloudFotos) && card.cloudFotos.length > 0) return;

  const fotosValidas = (card.fotos || []).filter(f => !f.cargando);
  if (fotosValidas.length === 0) {
    card.identidadFijada = false;
    card.editadoManual = false;
    card.dxfAsignado = false;
    card.codigo = "";
    card.lat = null;
    card.lng = null;
    card.gpsAcc = null;
  }
}

// ==================== TRIANGULACIÓN OCR ↔ DXF ↔ GPS PROPIO DE LA FOTO ====================
function obtenerPuntoGpsFiableDeCard(card, fotoPreferida = null) {
  if (fotoPreferida && tieneGpsValidoObjeto(fotoPreferida) && (fotoPreferida.gpsFuente === "EXIF" || fotoPreferida.gpsFuente === "CAMARA_VIVO")) {
    return {
      lat: fotoPreferida.lat,
      lng: fotoPreferida.lng,
      acc: typeof fotoPreferida.gpsAcc === "number" ? fotoPreferida.gpsAcc : null,
      fuente: fotoPreferida.gpsFuente
    };
  }
  const conGps = (card.fotos || []).filter(f =>
    !f.cargando &&
    tieneGpsValidoObjeto(f) &&
    (f.gpsFuente === "EXIF" || f.gpsFuente === "CAMARA_VIVO") &&
    (!card.codigo || !f.ocrCodigo || f.ocrCodigo === card.codigo)
  );
  if (conGps.length > 0) {
    conGps.sort((a, b) => {
      const aa = typeof a.gpsAcc === "number" ? a.gpsAcc : 9999;
      const ba = typeof b.gpsAcc === "number" ? b.gpsAcc : 9999;
      return aa - ba;
    });
    return {
      lat: conGps[0].lat,
      lng: conGps[0].lng,
      acc: typeof conGps[0].gpsAcc === "number" ? conGps[0].gpsAcc : null,
      fuente: conGps[0].gpsFuente
    };
  }
  if (tieneGpsValidoObjeto(card)) {
    return {
      lat: card.lat,
      lng: card.lng,
      acc: typeof card.gpsAcc === "number" ? card.gpsAcc : null,
      fuente: "CARD"
    };
  }
  return null;
}

function hayOcrEnCursoEnCard(card) {
  if (!card) return false;
  return (card.fotos || []).some(f =>
    f.cargando ||
    (!f.esCopiaPotencia && (f.ocrEstado === "pendiente" || f.ocrEstado === "leyendo" || f.rescateActivo))
  );
}

function evaluarCruceDxfDeTarjeta(card) {
  const alertas = [];
  const prevMalRotKey = card.alertaMalRotulada ? `${card.alertaMalRotulada.ocrCodigo}|${card.alertaMalRotulada.dxfCodigo}` : "";
  card.candidatosCercanos = [];
  card.alertaMalRotulada = null;

  if (!card.pueblo && card.codigo) {
    const infoAct = normalizarCodigoStrict(card.codigo);
    if (infoAct && infoAct.prefijo) {
      const pPref = obtenerPuebloPorPrefijo(infoAct.prefijo);
      if (pPref) {
        card.pueblo = pPref;
        card.provincia = obtenerProvinciaDePueblo(pPref);
        card.prefijoRA = infoAct.prefijo;
      }
    }
  }

  const fotoOcrOrigen =
    card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.vista === "Cerrada" && f.ocrCodigo === card.codigo) ||
    card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.ocrCodigo === card.codigo) ||
    card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && !f.movidaManual && Boolean(f.ocrCodigo));

  const gpsRef = obtenerPuntoGpsFiableDeCard(card, fotoOcrOrigen);
  if (gpsRef) {
    const { lat, lng, acc, fuente } = gpsRef;
    const resGps = buscarPuebloYCercanosPorGps(lat, lng);

    if (resGps && resGps.pueblo) {
      if (!card.pueblo) {
        card.pueblo = resGps.pueblo;
        card.provincia = resGps.provincia;
        card.prefijoRA = obtenerPrefijoDePueblo(resGps.pueblo);
      }

      const mapaPueblo = FTTH_STATE.diccionarioGps.porPueblo?.[card.pueblo] || {};
      const tieneDxfPueblo = Object.keys(mapaPueblo).length > 0;
      const cercanosPueblo = (resGps.cercanos || []).filter(c => c.pueblo === card.pueblo);
      const cercanos40 = cercanosPueblo.filter(c => c.dist <= 40);

      const tieneGpsPropioFoto = Boolean(fotoOcrOrigen && (fuente === "EXIF" || fuente === "CAMARA_VIVO"));

      if (tieneGpsPropioFoto && card.codigo && tieneDxfPueblo) {
        const ptLeido = mapaPueblo[card.codigo];

        if (ptLeido && card.malRotuladaIgnoradaPara !== card.codigo) {
          const distAlLeido = distanciaMetros(lat, lng, ptLeido.lat, ptLeido.lng);
          const masCercDistinto = cercanosPueblo.find(c => c.codigo !== card.codigo) || null;

          let disparaDiscrepancia = false;
          if (acc !== null) {
            if (acc <= 35) {
              const margen = Math.max(45, acc * 1.5);
              const radioCerca = Math.max(30, acc * 1.5);
              if (distAlLeido > margen && masCercDistinto && masCercDistinto.dist <= radioCerca) {
                disparaDiscrepancia = true;
              }
            }
          } else if (distAlLeido > 80 && masCercDistinto && masCercDistinto.dist <= 30) {
            disparaDiscrepancia = true;
          }

          if (disparaDiscrepancia && masCercDistinto) {
            card.alertaMalRotulada = {
              fotoId: fotoOcrOrigen.id,
              esCamara: Boolean(fotoOcrOrigen.origenCamara),
              ocrCodigo: card.codigo,
              ocrTipo: card.tipo,
              distOcr: Math.round(distAlLeido),
              dxfCodigo: masCercDistinto.codigo,
              dxfTipo: masCercDistinto.tipo || "CTO",
              distDxf: Math.round(masCercDistinto.dist)
            };
          }
        } else if (!ptLeido && card.malRotuladaIgnoradaPara !== card.codigo) {
          const elemActual = textoConArticuloElemento(card.tipo, card.codigo);
          const elemActualCap = elemActual.charAt(0).toUpperCase() + elemActual.slice(1);
          const masCerc = cercanos40[0] || null;
          const suf = masCerc ? ` En ese punto marca ${textoConArticuloElemento(masCerc.tipo, masCerc.codigo)}.` : "";
          alertas.push(`${elemActualCap} no está en el plano de ${card.pueblo}.${suf}`);
        }
      } else if (!fotoOcrOrigen && !card.editadoManual && !card.bloqueadaCompletar && cercanos40.length > 0) {
        if (cercanos40.length === 1 && cercanos40[0].dist <= 30) {
          const unico = cercanos40[0];
          const info = normalizarCodigoStrict(unico.codigo);
          if (info) {
            card.tipo = info.tipo;
            card.numNodo = info.numNodo;
            card.numCaja = info.numCaja;
            if (info.prefijo) card.prefijoRA = info.prefijo;
            card.codigo = info.codigo;
            card.dxfAsignado = true;
            sanearVistasDeCardSegunTipo(card);
          }
        } else if (!card.codigo && !hayOcrEnCursoEnCard(card)) {
          card.candidatosCercanos = cercanos40.slice(0, 4).map(c => ({
            codigo: c.codigo,
            tipo: c.tipo || "CTO",
            dist: Math.round(c.dist)
          }));
        }
      }
    }
  }

  const newMalRotKey = card.alertaMalRotulada ? `${card.alertaMalRotulada.ocrCodigo}|${card.alertaMalRotulada.dxfCodigo}` : "";
  if (newMalRotKey && newMalRotKey !== prevMalRotKey) {
    vibrarAlerta();
  }

  card.alertas = alertas;
}

function resolverMalRotuladaUsarPlano(cardId, codigoDxf) {
  const card = buscarTarjetaPorId(cardId);
  const info = normalizarCodigoStrict(codigoDxf);
  if (!card || !info) return;

  card.tipo = info.tipo;
  card.numNodo = info.numNodo;
  card.numCaja = info.numCaja;
  if (info.prefijo) card.prefijoRA = info.prefijo;
  card.codigo = info.codigo;
  card.editadoManual = true;
  card.identidadFijada = true;
  card.malRotuladaIgnoradaPara = info.codigo;
  card.alertaMalRotulada = null;
  sanearVistasDeCardSegunTipo(card);
  evaluarCruceDxfDeTarjeta(card);
  fusionarTarjetasSiCorresponde(card.id);
  programarConsultaDriveCard(card, 120);
  verificarDuplicadosDHashEnCard(card);
  guardarSesionYRender();
  mostrarToast(`Cambiada a ${formatearCodigoVisible(info.tipo, info.codigo)}`);
}

function resolverMalRotuladaMantenerEtiqueta(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  card.malRotuladaIgnoradaPara = card.codigo || "";
  card.alertaMalRotulada = null;
  evaluarCruceDxfDeTarjeta(card);
  guardarSesionYRender();
}

async function leerTarjetaConIA(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  if (esTarjetaLeyendoOcr(card)) return;

  const fotosNuevas = card.fotos.filter(f => !f.cargando && !f.esCopiaPotencia && f.vista !== "Panorámica");
  if (!fotosNuevas.length) {
    mostrarToast("Sin fotos para releer");
    return;
  }
  if (!navigator.onLine) {
    mostrarToast("Sin internet para releer");
    return;
  }

  const fConGps = fotosNuevas.find(f => tieneGpsValidoObjeto(f));
  if (fConGps) {
    card.lat = fConGps.lat;
    card.lng = fConGps.lng;
    card.gpsAcc = typeof fConGps.gpsAcc === "number" ? fConGps.gpsAcc : null;
  }

  if (!card.bloqueadaCompletar) {
    card._codigoPrevioReleer = card.codigo || "";
    card.codigo = "";
    card.editadoManual = false;
    card.identidadFijada = false;
    card.separadaManual = false;
    card.dxfAsignado = false;
    card.malRotuladaIgnoradaPara = "";
    card.alertaMalRotulada = null;
    if (fConGps) {
      card.pueblo = "";
      card.provincia = "";
    }
    fotosNuevas.forEach(f => {
      f.ocrCodigo = null;
      f.ocrTipo = null;
      f.mlCodigo = null;
      f.mlTipo = null;
      f.geminiCodigo = null;
      f.geminiTipo = null;
      f.ocrAvisoIgnoradoPara = "";
      f.ocrRawDescartado = "";
      f.ocrErrorDetalle = "";
      f.dbmEscaneado = false;
      f.ocrEstado = "leyendo";
    });
  } else {
    fotosNuevas.forEach(f => {
      f.ocrAvisoIgnoradoPara = "";
      f.ocrEstado = "leyendo";
    });
  }

  completarGpsYPuebloDeCard(card, fConGps);
  evaluarCruceDxfDeTarjeta(card);
  renderTarjetas();
  actualizarIndicadorLecturaEnTarjetaDOM(card);

  encolarFotosParaOcr(fotosNuevas.map(f => ({
    fotoId: f.id,
    origen: "MANUAL_IA",
    forzarIA: true,
    esLote: fotosNuevas.length > 1
  })));
}

function aplicarCodigoDesdeBadgeOcr(cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto || !foto.ocrCodigo) return;

  if (card.bloqueadaCompletar) {
    mostrarToast("Esta caja viene del Mapa/Listado.", 2800);
    return;
  }

  const info = normalizarCodigoStrict(foto.ocrCodigo);
  if (!info) return;

  card.tipo = info.tipo;
  card.numNodo = info.numNodo;
  card.numCaja = info.numCaja;
  if (info.prefijo) {
    card.prefijoRA = info.prefijo;
    if (!card.pueblo) {
      const pPref = obtenerPuebloPorPrefijo(info.prefijo);
      if (pPref) {
        card.pueblo = pPref;
        card.provincia = obtenerProvinciaDePueblo(pPref);
      }
    }
  }
  card.codigo = info.codigo;
  card.editadoManual = true;
  card.identidadFijada = true;
  card.candidatosCercanos = [];
  sanearVistasDeCardSegunTipo(card);
  evaluarCruceDxfDeTarjeta(card);
  fusionarTarjetasSiCorresponde(card.id);
  programarConsultaDriveCard(card, 120);
  verificarDuplicadosDHashEnCard(card);
  guardarSesionYRender();
  mostrarToast(`Código: ${formatearCodigoVisible(info.tipo, info.codigo)}`);
}

function aplicarCandidatoCercano(cardId, codigo) {
  const card = buscarTarjetaPorId(cardId);
  const info = normalizarCodigoStrict(codigo);
  if (!card || !info) return;
  card.tipo = info.tipo;
  card.numNodo = info.numNodo;
  card.numCaja = info.numCaja;
  if (info.prefijo) card.prefijoRA = info.prefijo;
  card.codigo = info.codigo;
  card.editadoManual = true;
  card.identidadFijada = true;
  card.candidatosCercanos = [];
  sanearVistasDeCardSegunTipo(card);
  evaluarCruceDxfDeTarjeta(card);
  fusionarTarjetasSiCorresponde(card.id);
  programarConsultaDriveCard(card, 120);
  verificarDuplicadosDHashEnCard(card);
  guardarSesionYRender();
}

// ============================================================================
// FTTH STUDIO PRO v5.6.4 — APP.JS (PARTE 3 DE 4)
// Continuación directa de app.js (pegar inmediatamente debajo de Parte 2/4)
// Numeración vistas, menús ⋮, popover OCR, comparador swipe en #zoomModal,
// render limpio de 📸 Cajas, ruleta, Zoom y gestión de tarjetas/pueblos
// ============================================================================

// ==================== JERARQUÍA ESTRICTA DE NUMERACIÓN DE VISTAS (1 vs 1, 2, 3...) ====================
function extraerVistaBaseLocal(vistaRaw) {
  const base = String(vistaRaw || "").trim().replace(/\s+\d+$/, "").trim();
  const vNorm = normTexto(base);
  if (vNorm.includes("abierta")) return "Abierta";
  if (vNorm.includes("cerrada")) return "Cerrada";
  if (vNorm.includes("potencia") || vNorm.includes("medidor")) return "Potencia";
  if (vNorm.includes("panoram")) return "Panorámica";
  return base || "Cerrada";
}

function obtenerEtiquetaVistaUnificada(card, item, esCloud = false) {
  const baseVista = esCloud
    ? extraerVistaBaseLocal(item?.vista || item?.nombre)
    : extraerVistaBaseLocal(item?.vista);

  if (!card || !item) return baseVista;

  if (!esCloud && item.driveDecision === "mantener" && item.driveTargetNum >= 2) {
    return `${baseVista} ${item.driveTargetNum}`;
  }

  const cloudDelTipo = (card.cloudFotos || [])
    .filter(cf => extraerVistaBaseLocal(cf.vista || cf.nombre) === baseVista)
    .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), undefined, { numeric: true }));

  const localesDelTipo = (card.fotos || [])
    .filter(f => !f.cargando && extraerVistaBaseLocal(f.vista) === baseVista);

  const total = cloudDelTipo.length + localesDelTipo.length;
  if (total <= 1) return baseVista;

  if (esCloud) {
    const idx = cloudDelTipo.findIndex(cf => cf.fileId === item.fileId);
    return idx >= 0 ? `${baseVista} ${idx + 1}` : baseVista;
  }

  const idxLocal = localesDelTipo.findIndex(f => f.id === item.id);
  return idxLocal >= 0 ? `${baseVista} ${cloudDelTipo.length + idxLocal + 1}` : baseVista;
}

// ==================== MENÚS FLOTANTES GLOBALES (position: fixed, BLINDADOS EN VIEWPORT) ====================
function posicionarMenuFlotanteEnViewport(menu, triggerBtn, minWidth, maxWidth) {
  menu.style.visibility = "hidden";
  menu.style.display = "block";

  const rect = triggerBtn.getBoundingClientRect();
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const margin = 8;

  const mw = Math.max(minWidth, Math.min(maxWidth, vw - margin * 2, Math.max(rect.width + 20, menu.offsetWidth || minWidth)));
  menu.style.width = `${Math.round(mw)}px`;
  const mh = menu.offsetHeight || 170;

  let left = rect.right - mw;
  if (left < margin) left = rect.left;
  left = Math.max(margin, Math.min(vw - mw - margin, left));

  let top = rect.bottom + 6;
  if (top + mh > vh - margin) {
    const topAbove = rect.top - mh - 6;
    top = topAbove >= margin ? topAbove : Math.max(margin, vh - mh - margin);
  }

  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.style.visibility = "visible";
}

function cerrarMenuDotsFlotante() {
  const menu = document.getElementById("dotsFloatMenu");
  if (menu) {
    menu.style.display = "none";
    menu.innerHTML = "";
  }
  APP_DATA.dotsMenuCtx = null;
}
window.cerrarMenuDotsFlotante = cerrarMenuDotsFlotante;

function abrirMenuDotsFlotante(event, triggerKey, items) {
  if (event) event.stopPropagation();
  const triggerBtn = event ? event.currentTarget : null;
  const menu = document.getElementById("dotsFloatMenu");
  if (!menu || !triggerBtn || !Array.isArray(items) || !items.length) return;

  const yaMismo =
    menu.style.display === "block" &&
    APP_DATA.dotsMenuCtx &&
    APP_DATA.dotsMenuCtx.key === triggerKey;

  cerrarFlotantes("dotsFloatMenu");
  if (yaMismo) {
    cerrarMenuDotsFlotante();
    return;
  }

  menu.innerHTML = "";
  items.forEach(it => {
    if (it.separator) {
      const sep = document.createElement("div");
      sep.className = "dots-float-sep";
      menu.appendChild(sep);
      return;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dots-float-item" + (it.danger ? " is-danger" : "");
    btn.textContent = it.label;
    btn.onclick = ev => {
      ev.stopPropagation();
      cerrarMenuDotsFlotante();
      if (typeof it.onClick === "function") it.onClick();
    };
    menu.appendChild(btn);
  });

  posicionarMenuFlotanteEnViewport(menu, triggerBtn, 210, 262);
  APP_DATA.dotsMenuCtx = { key: triggerKey };
}

function abrirDotsFotoLocal(event, cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  const f = card && card.fotos.find(x => x.id === fotoId && !x.cargando);
  if (!card || !f) return;

  const permitePot = esElementoConPotencia(card.tipo);
  const otras = APP_DATA.cards.filter(c => c.id !== card.id);
  const items = [];

  if (permitePot && !f.esCopiaPotencia && f.vista === "Potencia") {
    items.push({
      label: "⚡ Usar también como Abierta",
      onClick: () => usarFotoPotenciaTambienComo(card.id, "local", f.id, "Abierta")
    });
    items.push({
      label: "⚡ Usar también como Cerrada",
      onClick: () => usarFotoPotenciaTambienComo(card.id, "local", f.id, "Cerrada")
    });
    items.push({ separator: true });
  } else if (permitePot && !f.esCopiaPotencia && (f.vista === "Abierta" || f.vista === "Cerrada")) {
    const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, "local", f.id));
    items.push({
      label: yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia",
      onClick: () => toggleUsarFotoComoPotencia(card.id, "local", f.id, false)
    });
    items.push({ separator: true });
  }

  if (otras.length > 0) {
    otras.slice(0, 3).forEach(dest => {
      const lblDest = formatearTituloElemento(dest.tipo, dest.codigo);
      items.push({
        label: `↪️ Mover a ${lblDest}`,
        onClick: () => moverFotoLocalATarjeta(card.id, f.id, dest.id)
      });
    });
    if (otras.length > 3) {
      items.push({
        label: "↪️ Mover a otra caja...",
        onClick: () => abrirMenuMoverFotoLocal(card.id, f.id)
      });
    }
  }

  if (card.fotos.length > 1) {
    items.push({
      label: "✂️ Separar en caja nueva",
      onClick: () => separarFotoANuevaTarjeta(card.id, f.id)
    });
  }

  if (items.length > 0 && !items[items.length - 1].separator) items.push({ separator: true });

  items.push({
    label: "🗑️ Eliminar foto",
    danger: true,
    onClick: () => eliminarFotoLocal(card.id, f.id)
  });

  abrirMenuDotsFlotante(event, `local_${card.id}_${f.id}`, items);
}

function abrirDotsTarjeta(event, cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;

  const otras = APP_DATA.cards.filter(c => c.id !== card.id);
  const nNuevas = card.fotos.filter(f => !f.cargando).length;
  const items = [];

  if (APP_DATA.cards.length >= 2 && nNuevas > 0) {
    items.push({
      label: `☁️ Subir solo esta caja (${nNuevas})`,
      onClick: () => abrirConfirmacionSubida(card.id)
    });
  }

  if (otras.length > 0) {
    if (items.length > 0) items.push({ separator: true });
    otras.slice(0, 3).forEach(dest => {
      const lblDest = formatearTituloElemento(dest.tipo, dest.codigo);
      items.push({
        label: `↪️ Pasar fotos a ${lblDest}`,
        onClick: () => unirTarjetasLocales(card.id, dest.id)
      });
    });
    if (otras.length > 3) {
      items.push({
        label: "↪️ Pasar fotos a otra caja...",
        onClick: () => abrirSelectorUnirTarjeta(card.id)
      });
    }
  }

  if (items.length > 0) items.push({ separator: true });
  items.push({
    label: "✕ Cerrar esta caja",
    danger: true,
    onClick: () => {
      if (nNuevas > 0) {
        pedirConfirmacionCerrarCaja(card.id);
      } else {
        APP_DATA.cardPendienteCerrarId = card.id;
        ejecutarCerrarCajaConfirmada();
      }
    }
  });

  abrirMenuDotsFlotante(event, `card_${card.id}`, items);
}

function abrirDotsFotoCloudCard(event, cardId, fileId) {
  const card = buscarTarjetaPorId(cardId);
  const cf = card && (card.cloudFotos || []).find(x => x.fileId === fileId);
  if (!card || !cf) return;

  const items = [];
  const vistaCloud = normalizarVistaCloud(cf.vista || cf.nombre);

  if (esElementoConPotencia(card.tipo)) {
    if (vistaCloud === "Potencia") {
      items.push({
        label: "⚡ Usar también como Abierta",
        onClick: () => usarFotoPotenciaTambienComo(card.id, "cloud", cf.fileId, "Abierta")
      });
      items.push({
        label: "⚡ Usar también como Cerrada",
        onClick: () => usarFotoPotenciaTambienComo(card.id, "cloud", cf.fileId, "Cerrada")
      });
      items.push({ separator: true });
    } else if (vistaCloud === "Abierta" || vistaCloud === "Cerrada") {
      const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, "cloud", cf.fileId));
      items.push({
        label: yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia",
        onClick: () => toggleUsarFotoComoPotencia(card.id, "cloud", cf.fileId, false)
      });
      items.push({ separator: true });
    }
  }

  items.push({ label: "✏️ Renombrar / Mover", onClick: () => abrirModalMoverFotoDrive(cf.fileId, cf.vista, card.pueblo, card.codigo) });
  items.push({ label: "🗑️ Borrar", danger: true, onClick: () => eliminarFotoDeDrive(cf.fileId, card.pueblo, card.codigo) });

  abrirMenuDotsFlotante(event, `cloud_${card.id}_${cf.fileId}`, items);
}

function abrirDotsFotoDriveExterno(event, fileId, vista, pueblo, codigo, cerrarModalAntes = false) {
  abrirMenuDotsFlotante(event, `ext_${fileId}`, [
    {
      label: "✏️ Renombrar / Mover",
      onClick: () => {
        if (cerrarModalAntes) cerrarModalFotosDrive();
        abrirModalMoverFotoDrive(fileId, vista, pueblo, codigo);
      }
    },
    {
      label: "🗑️ Borrar",
      danger: true,
      onClick: () => eliminarFotoDeDrive(fileId, pueblo, codigo)
    }
  ]);
}

// ==================== POPOVER COMPACTO AVISO OCR EN MINIATURA (100 % VISIBLE EN 360px) ====================
function cerrarOcrMismatchPopover() {
  const ov = document.getElementById("ocrMismatchPopover");
  const box = document.getElementById("ocrMismatchBox");
  if (ov) ov.style.display = "none";
  if (box) box.innerHTML = "";
  APP_DATA.ocrPopoverCtx = null;
}
window.cerrarOcrMismatchPopover = cerrarOcrMismatchPopover;

function abrirOcrMismatchPopover(cardId, fotoId) {
  cerrarFlotantes("ocrMismatchPopover");
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId && !f.cargando);
  if (!card || !foto || !foto.ocrCodigo) return;

  const ov = document.getElementById("ocrMismatchPopover");
  const box = document.getElementById("ocrMismatchBox");
  if (!ov || !box) return;

  const visOcr = formatearCodigoVisible(foto.ocrTipo, foto.ocrCodigo);
  const visCard = card.codigo ? formatearCodigoVisible(card.tipo, card.codigo) : "";
  const cajaExistente = APP_DATA.cards.find(c =>
    c.id !== card.id &&
    c.codigo === foto.ocrCodigo &&
    (!card.pueblo || !c.pueblo || normTexto(card.pueblo) === normTexto(c.pueblo))
  );

  const msgHtml = visCard
    ? `En esta foto se leyó <b>${escapeHtml(visOcr)}</b>, pero está asignada a <b>${escapeHtml(visCard)}</b>.`
    : `En esta foto se leyó <b>${escapeHtml(visOcr)}</b>, pero esta caja todavía no tiene código.`;

  const botones = [];

  if (cajaExistente) {
    botones.push(`
      <button type="button" class="btn-ui-secondary ocr-popover-btn" onclick="moverFotoAOcrCodigoDesdePopover('${card.id}', '${foto.id}')">
        ↪️ Mover a ${escapeHtml(visOcr)}
      </button>
    `);
  } else if (visCard || card.fotos.length > 1) {
    botones.push(`
      <button type="button" class="btn-ui-secondary ocr-popover-btn" onclick="moverFotoAOcrCodigoDesdePopover('${card.id}', '${foto.id}')">
        ↪️ Mover a ${escapeHtml(visOcr)} (caja nueva)
      </button>
    `);
  }

  if (!card.bloqueadaCompletar) {
    botones.push(`
      <button type="button" class="btn-ui-secondary ocr-popover-btn" onclick="renombrarCajaDesdePopoverOcr('${card.id}', '${foto.id}')">
        🏷️ Renombrar esta caja a ${escapeHtml(visOcr)}
      </button>
    `);
  }

  botones.push(`
    <button type="button" class="btn-ui-secondary ocr-popover-btn" onclick="ignorarAvisoOcrFoto('${card.id}', '${foto.id}')">
      Ignorar aviso
    </button>
  `);

  box.innerHTML = `
    <div class="ocr-popover-head">
      <span class="ocr-popover-title">⚠️ Código leído distinto</span>
      <button type="button" class="btn-ui-secondary btn-ui-icon mp-close-btn" onclick="cerrarOcrMismatchPopover()" title="Cerrar">✕</button>
    </div>
    <div class="ocr-popover-msg">${msgHtml}</div>
    <div class="ocr-popover-actions">${botones.join("")}</div>
  `;

  APP_DATA.ocrPopoverCtx = { cardId: card.id, fotoId: foto.id };
  ov.style.display = "flex";
}

function moverFotoAOcrCodigoDesdePopover(cardId, fotoId) {
  cerrarOcrMismatchPopover();
  const orig = buscarTarjetaPorId(cardId);
  const foto = orig && orig.fotos.find(f => f.id === fotoId && !f.cargando);
  if (!orig || !foto || !foto.ocrCodigo) return;

  const existente = APP_DATA.cards.find(c =>
    c.id !== orig.id &&
    c.codigo === foto.ocrCodigo &&
    (!orig.pueblo || !c.pueblo || normTexto(orig.pueblo) === normTexto(c.pueblo))
  );

  if (existente) {
    moverFotoLocalATarjeta(orig.id, foto.id, existente.id);
    moverTarjetaAlInicio(existente.id);
    expandirYEnfocarTarjeta(existente.id);
    resetearScrollVista("vistaCajas");
    guardarSesionYRender();
    return;
  }

  const idx = orig.fotos.findIndex(f => f.id === foto.id);
  if (idx === -1) return;
  const [fMov] = orig.fotos.splice(idx, 1);

  const info = normalizarCodigoStrict(fMov.ocrCodigo);
  const puebloPref = (info && info.prefijo && !orig.pueblo) ? (obtenerPuebloPorPrefijo(info.prefijo) || "") : orig.pueblo;
  const nueva = crearTarjetaNueva({
    tipo: info ? info.tipo : (fMov.ocrTipo || "CTO"),
    numNodo: info ? info.numNodo : 1,
    numCaja: info ? info.numCaja : 1,
    prefijoRA: info ? info.prefijo : orig.prefijoRA,
    codigo: info ? info.codigo : fMov.ocrCodigo,
    pueblo: puebloPref,
    provincia: puebloPref ? obtenerProvinciaDePueblo(puebloPref) : orig.provincia,
    lat: fMov.lat ?? orig.lat,
    lng: fMov.lng ?? orig.lng,
    gpsAcc: fMov.gpsAcc ?? orig.gpsAcc ?? null,
    editadoManual: true,
    identidadFijada: true,
    separadaManual: true
  });

  fMov.ancladaEnCardId = nueva.id;
  fMov.movidaManual = true;
  fMov.driveDecision = "";
  fMov.driveTargetNum = 0;
  fMov.ocrAvisoIgnoradoPara = "";
  nueva.fotos.push(fMov);
  sanearVistasDeCardSegunTipo(nueva);

  APP_DATA.cards.unshift(nueva);
  expandirYEnfocarTarjeta(nueva.id);

  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    eliminarTarjetaPorId(orig.id);
  } else {
    verificarResetIdentidadSiSinFotosValidas(orig);
    recalcularIdentidadYAlertasTarjeta(orig);
  }

  recalcularIdentidadYAlertasTarjeta(nueva);
  if (nueva.pueblo && nueva.codigo) {
    programarConsultaDriveCard(nueva, 120);
    verificarDuplicadosDHashEnCard(nueva);
  }
  resetearScrollVista("vistaCajas");
  guardarSesionYRender();
  mostrarToast(`↪️ Movida a ${formatearTituloElemento(nueva.tipo, nueva.codigo)}`);
}

function renombrarCajaDesdePopoverOcr(cardId, fotoId) {
  cerrarOcrMismatchPopover();
  aplicarCodigoDesdeBadgeOcr(cardId, fotoId);
}

function ignorarAvisoOcrFoto(cardId, fotoId) {
  cerrarOcrMismatchPopover();
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;
  foto.ocrAvisoIgnoradoPara = card.codigo || "__SIN_CODIGO__";
  guardarSesionYRender();
}

function cerrarMenuSelectorVista() {
  const menu = document.getElementById("vistaSelectorFloatMenu");
  if (menu) {
    menu.style.display = "none";
    menu.innerHTML = "";
  }
  APP_DATA.vistaMenuCtx = null;
}
window.cerrarMenuSelectorVista = cerrarMenuSelectorVista;

function abrirMenuSelectorVista(event, cardId, fotoId, esCloud = false) {
  if (event) event.stopPropagation();
  const triggerBtn = event ? event.currentTarget : null;
  const menu = document.getElementById("vistaSelectorFloatMenu");
  if (!menu || !triggerBtn) return;

  const yaMismo =
    menu.style.display === "block" &&
    APP_DATA.vistaMenuCtx &&
    APP_DATA.vistaMenuCtx.cardId === cardId &&
    APP_DATA.vistaMenuCtx.fotoId === fotoId &&
    APP_DATA.vistaMenuCtx.esCloud === esCloud;

  cerrarFlotantes("vistaSelectorFloatMenu");
  if (yaMismo) {
    cerrarMenuSelectorVista();
    return;
  }

  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const permitePotencia = esElementoConPotencia(card.tipo);

  let html = "";

  if (esCloud) {
    const cf = (card.cloudFotos || []).find(x => x.fileId === fotoId);
    if (!cf || !permitePotencia) return;
    const vistaC = normalizarVistaCloud(cf.vista || cf.nombre);
    if (vistaC === "Potencia") {
      html = `
        <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); usarFotoPotenciaTambienComo('${card.id}', 'cloud', '${escapeJsAttr(cf.fileId)}', 'Abierta')">
          <span>⚡ Usar también como Abierta</span>
        </button>
        <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); usarFotoPotenciaTambienComo('${card.id}', 'cloud', '${escapeJsAttr(cf.fileId)}', 'Cerrada')">
          <span>⚡ Usar también como Cerrada</span>
        </button>
      `;
    } else if (esVistaAbiertaOCerrada(cf.vista || cf.nombre)) {
      const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, "cloud", cf.fileId));
      html = `
        <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); toggleUsarFotoComoPotencia('${card.id}', 'cloud', '${escapeJsAttr(cf.fileId)}', false)">
          <span>${yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia"}</span>
        </button>
      `;
    } else {
      return;
    }
  } else {
    const foto = card.fotos.find(f => f.id === fotoId && !f.cargando);
    if (!foto) return;

    const vistasDisp = permitePotencia ? VISTAS_CTO : VISTAS_NO_CTO;
    const conteoCard = contarFotosPorVistaEnCard(card);

    vistasDisp.forEach(v => {
      const esActual = foto.vista === v.val;
      const totalEnVista = conteoCard[v.val] || 0;
      const ocupadaPorOtra = !esActual && totalEnVista > 0;
      const numSiguiente = totalEnVista + 1;

      if (esActual) {
        html += `
          <div class="vf-row">
            <button type="button" class="vf-main is-current" onclick="event.stopPropagation(); cerrarMenuSelectorVista()">
              <span>✓ ${escapeHtml(v.val)}</span>
            </button>
          </div>
        `;
      } else if (ocupadaPorOtra) {
        html += `
          <div class="vf-row">
            <button type="button" class="vf-main" onclick="event.stopPropagation(); cambiarVistaDesdeSelector('${card.id}', '${foto.id}', '${v.val}', 'swap')">
              <span>${escapeHtml(v.val)}</span>
              <span class="vf-swap-tag">⇄</span>
            </button>
            <button type="button" class="vf-add-btn" title="Añadir como ${numSiguiente}ª foto de ${v.val}" onclick="event.stopPropagation(); cambiarVistaDesdeSelector('${card.id}', '${foto.id}', '${v.val}', 'add')">+${numSiguiente}ª</button>
          </div>
        `;
      } else {
        html += `
          <div class="vf-row">
            <button type="button" class="vf-main" onclick="event.stopPropagation(); cambiarVistaDesdeSelector('${card.id}', '${foto.id}', '${v.val}', 'set')">
              <span>${escapeHtml(v.val)}</span>
            </button>
          </div>
        `;
      }
    });

    if (permitePotencia && !foto.esCopiaPotencia) {
      if (foto.vista === "Abierta" || foto.vista === "Cerrada") {
        const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, "local", foto.id));
        html += `
          <div class="vf-sep"></div>
          <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); toggleUsarFotoComoPotencia('${card.id}', 'local', '${foto.id}', false)">
            <span>${yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia"}</span>
          </button>
        `;
      } else if (foto.vista === "Potencia") {
        html += `
          <div class="vf-sep"></div>
          <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); usarFotoPotenciaTambienComo('${card.id}', 'local', '${foto.id}', 'Abierta')">
            <span>⚡ Usar también como Abierta</span>
          </button>
          <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); usarFotoPotenciaTambienComo('${card.id}', 'local', '${foto.id}', 'Cerrada')">
            <span>⚡ Usar también como Cerrada</span>
          </button>
        `;
      }
    }
  }

  menu.innerHTML = html;
  posicionarMenuFlotanteEnViewport(menu, triggerBtn, 224, 272);
  APP_DATA.vistaMenuCtx = { cardId, fotoId, esCloud };
}

function cambiarVistaDesdeSelector(cardId, fotoId, nuevaVista, modo) {
  cerrarMenuSelectorVista();
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;
  if (!esElementoConPotencia(card.tipo) && nuevaVista === "Potencia") return;

  const vistaAnterior = foto.vista;
  if (vistaAnterior === nuevaVista) return;

  if (modo === "swap") {
    const otraLocal = card.fotos.find(f => !f.cargando && f.id !== foto.id && f.vista === nuevaVista);
    if (otraLocal) {
      otraLocal.vista = vistaAnterior;
      otraLocal.vistaFijadaManual = true;
      otraLocal.driveDecision = "";
      otraLocal.driveTargetNum = 0;
      if (otraLocal.esCopiaPotencia && vistaAnterior !== "Potencia") {
        otraLocal.esCopiaPotencia = false;
      }
      if (otraLocal.rawBlobId || otraLocal.perfilComprimido !== perfilRequeridoParaVista(otraLocal.vista)) {
        encolarCompresionFondo(otraLocal.id);
      }
    }
  }

  foto.vista = nuevaVista;
  foto.vistaFijadaManual = true;
  foto.driveDecision = "";
  foto.driveTargetNum = 0;
  if (modo === "add") foto.esExtraMismaVista = true;
  if (foto.esCopiaPotencia && nuevaVista !== "Potencia") {
    foto.esCopiaPotencia = false;
  }
  if (nuevaVista === "Panorámica") {
    foto.ocrCodigo = null;
    foto.ocrTipo = null;
    foto.ocrEstado = "sin_codigo";
  }

  if (foto.rawBlobId || foto.perfilComprimido !== perfilRequeridoParaVista(nuevaVista)) {
    encolarCompresionFondo(foto.id);
  }

  recalcularIdentidadYAlertasTarjeta(card);
  verificarDuplicadosDHashEnCard(card);
  guardarSesionYRender();

  if (esElementoConPotencia(card.tipo) && nuevaVista === "Potencia" && !foto.lecturaDbm) {
    solicitarLecturaDbmPotencia(card, foto);
  }
}

// ==================== COMPARADOR DESLIZABLE EN #zoomModal (SWIPE DIRECTO NUEVA ↔ DRIVE) ====================
let _zoomComparadorCtx = null;

function construirDictamenDHashComparador(card, foto) {
  const ev = evaluarTipoDuplicadoDrive(card, foto);
  if (!ev) return { text: "", tone: "" };
  if (ev.esMismaFoto) return { text: "🔁 Idéntica a la de Drive", tone: "same" };
  if (ev.pendienteDHash) return { text: "⏳ Comprobando similitud...", tone: "" };
  return { text: "⚠️ Distinta a la de Drive", tone: "diff" };
}

function abrirZoomComparadorDrive(cardId, fotosNuevasIds, idxInicial = 0) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const ids = Array.isArray(fotosNuevasIds) ? fotosNuevasIds : [fotosNuevasIds];
  const fotosNuevas = ids
    .map(fid => card.fotos.find(f => f.id === fid && !f.cargando))
    .filter(Boolean);

  if (!fotosNuevas.length) return;

  const evalBase = evaluarTipoDuplicadoDrive(card, fotosNuevas[0]);
  if (!evalBase) {
    mostrarToast("Sin foto previa en Drive para comparar", 2200);
    return;
  }

  const fileDrive = evalBase.fileMatch || evalBase.dup.primero;
  const fidDrive = (fileDrive && fileDrive.fileId) || "";
  const fnameDrive = (fileDrive && fileDrive.fileName) || "";
  const vistaBase = evalBase.vistaBase;
  const tituloCard = formatearTituloElemento(card.tipo, card.codigo);
  const totalSlides = fotosNuevas.length + 1;

  _zoomComparadorCtx = {
    cardId: card.id,
    fotosNuevasIds: fotosNuevas.map(f => f.id),
    fidDrive
  };

  const slides = [];

  fotosNuevas.forEach((fNueva, i) => {
    const dictamen = construirDictamenDHashComparador(card, fNueva);
    const labelSup = fotosNuevas.length === 1
      ? `Nueva para subir (1/${totalSlides})`
      : `Nueva para subir ${i + 1} (${i + 1}/${totalSlides})`;

    slides.push({
      src: obtenerSrcFotoLocal(fNueva),
      caption: `${tituloCard} · ${vistaBase}`,
      topLabel: labelSup,
      topTone: "new",
      topSub: dictamen.text,
      topSubTone: dictamen.tone,
      actions: []
    });
  });

  const dictamenDrive = construirDictamenDHashComparador(card, fotosNuevas[0]);
  const cachedDrive = fidDrive ? (APP_DATA.driveThumbUrls.get(fidDrive) || "") : "";

  slides.push({
    src: cachedDrive,
    fileId: fidDrive,
    caption: fnameDrive ? `Drive: ${fnameDrive}` : `${tituloCard} · ${vistaBase} (Drive)`,
    topLabel: `Actual en Drive (${totalSlides}/${totalSlides})`,
    topTone: "drive",
    topSub: dictamenDrive.text,
    topSubTone: dictamenDrive.tone,
    onLoadedSrc: b64 => {
      if (fidDrive && b64) {
        asegurarDHashFotoDrive(fidDrive, b64).then(h => {
          if (h) refrescarUIsTrasDHashActualizado();
        }).catch(() => {});
      }
    },
    actions: []
  });

  const startIdx = Math.max(0, Math.min(slides.length - 1, Number(idxInicial) || 0));
  abrirZoomLista(slides, startIdx);
}

function refrescarComparadorZoomSiAbierto() {
  const zm = document.getElementById("zoomModal");
  if (!zm || zm.style.display !== "flex" || !_zoomComparadorCtx) return;
  const card = buscarTarjetaPorId(_zoomComparadorCtx.cardId);
  if (!card) return;
  const z = FTTH_STATE.zoom;
  if (!Array.isArray(z.lista) || z.lista.length < 2) return;

  const fotosNuevas = _zoomComparadorCtx.fotosNuevasIds
    .map(fid => card.fotos.find(f => f.id === fid && !f.cargando))
    .filter(Boolean);
  if (!fotosNuevas.length) return;

  fotosNuevas.forEach((f, i) => {
    if (z.lista[i]) {
      const d = construirDictamenDHashComparador(card, f);
      z.lista[i].topSub = d.text;
      z.lista[i].topSubTone = d.tone;
    }
  });
  const driveSlide = z.lista[z.lista.length - 1];
  if (driveSlide) {
    const d0 = construirDictamenDHashComparador(card, fotosNuevas[0]);
    driveSlide.topSub = d0.text;
    driveSlide.topSubTone = d0.tone;
  }

  if (typeof actualizarBarraSuperiorZoom === "function" && z.lista[z.idx]) {
    actualizarBarraSuperiorZoom(z.lista[z.idx], z.idx, z.lista.length);
  }
}

function abrirComparadorSubida(cardId, vistaReal) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const fotosNuevas = (card.fotos || []).filter(f => !f.cargando && construirVistaRealFoto(card, f) === vistaReal);
  if (!fotosNuevas.length) {
    mostrarToast("No se pudo abrir la comparativa", 2000);
    return;
  }
  abrirZoomComparadorDrive(card.id, fotosNuevas.map(f => f.id), 0);
}

// ==================== MODAL DEDICADO DUPLICADO EN DRIVE (dHash 64-BIT + REASIGNACIÓN 1 TOQUE) ====================
function reasignarVistaRapidaDesdeDupModal(cardId, fotoId, nuevaVista) {
  cerrarModalDupDriveFoto();
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId && !f.cargando);
  if (!card || !foto) return;
  if (!esElementoConPotencia(card.tipo) && nuevaVista === "Potencia") return;

  foto.vista = nuevaVista;
  foto.vistaFijadaManual = true;
  foto.driveDecision = "";
  foto.driveTargetNum = 0;
  if (foto.esCopiaPotencia && nuevaVista !== "Potencia") {
    foto.esCopiaPotencia = false;
  }
  if (nuevaVista === "Panorámica") {
    foto.ocrCodigo = null;
    foto.ocrTipo = null;
    foto.ocrEstado = "sin_codigo";
  }
  if (foto.rawBlobId || foto.perfilComprimido !== perfilRequeridoParaVista(nuevaVista)) {
    encolarCompresionFondo(foto.id);
  }

  recalcularIdentidadYAlertasTarjeta(card);
  verificarDuplicadosDHashEnCard(card);
  guardarSesionYRender();
  mostrarToast(`🏷️ Cambiada a ${nuevaVista}`, 2000);

  if (esElementoConPotencia(card.tipo) && nuevaVista === "Potencia" && !foto.lecturaDbm) {
    solicitarLecturaDbmPotencia(card, foto);
  }
}

function abrirModalDupDriveFoto(cardId, fotoId, esRefresco = false) {
  if (!esRefresco) cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId && !f.cargando);
  if (!card || !foto) return;

  const evalDup = evaluarTipoDuplicadoDrive(card, foto);
  if (!evalDup) {
    cerrarModalDupDriveFoto();
    renderTarjetas();
    return;
  }

  const { dup, vistaBase, esMismaFoto, fileMatch } = evalDup;
  const sigNum = (foto.driveDecision === "mantener" && foto.driveTargetNum >= 2)
    ? foto.driveTargetNum
    : calcularSiguienteNumeroLibreVista(card, foto);

  const fidDrive = (fileMatch && fileMatch.fileId) || (dup.primero && dup.primero.fileId) || "";
  const fnameDrive = (fileMatch && fileMatch.fileName) || (dup.primero && dup.primero.fileName) || "";

  APP_DATA.dupDriveModalCtx = {
    cardId: card.id,
    fotoId: foto.id,
    fileIdDrive: fidDrive,
    fileNameDrive: fnameDrive
  };

  const titEl = document.getElementById("dupModalTitle");
  const subEl = document.getElementById("dupModalSub");
  const boxNueva = document.getElementById("dupModalBoxNueva");
  const imgNueva = document.getElementById("dupModalImgNueva");
  const hintNueva = document.getElementById("dupModalZoomHintNueva");
  const boxActual = document.getElementById("dupModalBoxActual");
  const imgActual = document.getElementById("dupModalImgActual");
  const spinActual = document.getElementById("dupModalActualSpinner");
  const hintActual = document.getElementById("dupModalZoomHintActual");
  const phActual = document.getElementById("dupModalImgActualPlaceholder");
  const quickEl = document.getElementById("dupModalQuickViews");
  const actionsEl = document.getElementById("dupModalActions");

  const tituloCard = formatearTituloElemento(card.tipo, card.codigo);
  if (titEl) {
    if (esMismaFoto) {
      titEl.className = "text-[14.5px] font-extrabold ds-red-soft leading-snug";
      titEl.innerHTML = `Esta foto es <b>idéntica</b> a la <b>${escapeHtml(vistaBase)}</b> que ya está en Drive`;
    } else {
      titEl.className = "text-[14.5px] font-extrabold ds-amber-soft leading-snug";
      titEl.innerHTML = `Foto nueva, pero ya existe una <b>${escapeHtml(vistaBase)}</b> en Drive`;
    }
  }
  if (subEl) {
    subEl.textContent = `${tituloCard} · ${fnameDrive || vistaBase}${card.pueblo ? ` (${card.pueblo})` : ""}`;
  }

  const srcNueva = obtenerSrcFotoLocal(foto);
  if (imgNueva) imgNueva.src = srcNueva;
  if (boxNueva) {
    boxNueva.disabled = !srcNueva;
    boxNueva.onclick = srcNueva
      ? () => abrirZoomComparadorDrive(card.id, [foto.id], 0)
      : null;
  }
  if (hintNueva) hintNueva.style.display = srcNueva ? "inline-flex" : "none";

  const prog = evaluarProgresoLocalTarjeta(card);
  const vistasFaltantes = (prog.faltan || []).filter(v => v !== vistaBase && (esElementoConPotencia(card.tipo) || v !== "Potencia"));

  const construirQuickButtonsHtml = () => {
    if (!vistasFaltantes.length) return "";
    return vistasFaltantes.map(v =>
      `<button type="button" class="btn-ui-secondary btn-ui-xs" onclick="reasignarVistaRapidaDesdeDupModal('${card.id}', '${foto.id}', '${escapeJsAttr(v)}')">🏷️ Cambiar a ${escapeHtml(v)}</button>`
    ).join("");
  };

  if (quickEl && actionsEl) {
    const selSust = foto.driveDecision === "sustituir" ? " is-selected" : "";
    const selMant = foto.driveDecision === "mantener" ? " is-selected" : "";

    if (esMismaFoto) {
      quickEl.style.display = "none";
      quickEl.innerHTML = "";
      const quickExtraHtml = vistasFaltantes.length
        ? `<div class="dup-quick-chips pt-1">${construirQuickButtonsHtml()}</div>`
        : "";
      actionsEl.innerHTML = `
        <button type="button" class="btn-ui-danger dup-action-btn" onclick="resolverModalDupDriveFoto('descartar')">
          🗑️ Descartar duplicada
        </button>
        <button type="button" class="btn-ui-secondary dup-action-btn${selSust}" onclick="resolverModalDupDriveFoto('sustituir')">
          🔄 Sustituir la de Drive
        </button>
        <button type="button" class="btn-ui-secondary dup-action-btn${selMant}" onclick="resolverModalDupDriveFoto('mantener')">
          ➕ Guardar como ${sigNum}ª (siguiente libre)
        </button>
        ${quickExtraHtml}
      `;
    } else {
      if (vistasFaltantes.length > 0) {
        quickEl.style.display = "block";
        quickEl.innerHTML = `
          <div class="dup-quick-views-title">¿Era otra vista de esta caja?</div>
          <div class="dup-quick-chips">${construirQuickButtonsHtml()}</div>
        `;
      } else {
        quickEl.style.display = "none";
        quickEl.innerHTML = "";
      }
      actionsEl.innerHTML = `
        <button type="button" class="btn-ui-secondary dup-action-btn${selSust}" onclick="resolverModalDupDriveFoto('sustituir')">
          🔄 Sustituir la de Drive
        </button>
        <button type="button" class="btn-ui-secondary dup-action-btn${selMant}" onclick="resolverModalDupDriveFoto('mantener')">
          ➕ Guardar como ${sigNum}ª (siguiente libre)
        </button>
        <button type="button" class="btn-ui-danger dup-action-btn" onclick="resolverModalDupDriveFoto('descartar')">
          🗑️ Descartar esta foto
        </button>
      `;
    }
  }

  const aplicarDriveCargada = (b64) => {
    if (!imgActual || !phActual || !boxActual) return;
    imgActual.src = b64;
    imgActual.style.display = "block";
    if (spinActual) spinActual.style.display = "none";
    phActual.style.display = "none";
    boxActual.disabled = false;
    boxActual.onclick = () => abrirZoomComparadorDrive(card.id, [foto.id], 1);
    if (hintActual) hintActual.style.display = "inline-flex";
  };

  const aplicarDriveCargando = () => {
    if (!imgActual || !phActual || !boxActual) return;
    imgActual.src = "";
    imgActual.style.display = "none";
    phActual.style.display = "none";
    if (spinActual) spinActual.style.display = "flex";
    boxActual.disabled = !fidDrive;
    boxActual.onclick = fidDrive ? () => abrirZoomComparadorDrive(card.id, [foto.id], 1) : null;
    if (hintActual) hintActual.style.display = "none";
  };

  const aplicarDriveNoDisponible = (texto) => {
    if (!imgActual || !phActual || !boxActual) return;
    imgActual.src = "";
    imgActual.style.display = "none";
    if (spinActual) spinActual.style.display = "none";
    phActual.style.display = "block";
    phActual.textContent = texto;
    boxActual.disabled = true;
    boxActual.onclick = null;
    if (hintActual) hintActual.style.display = "none";
  };

  const cached = fidDrive ? (APP_DATA.driveThumbUrls.get(fidDrive) || "") : "";
  if (cached) {
    aplicarDriveCargada(cached);
    if (evalDup.pendienteDHash && fidDrive) {
      asegurarDHashFotoDrive(fidDrive, cached).then(h => {
        if (h) refrescarUIsTrasDHashActualizado();
      }).catch(() => {});
    }
  } else if (fidDrive && navigator.onLine) {
    aplicarDriveCargando();
    obtenerImagenDriveCacheada(fidDrive, { timeoutMs: DRIVE_THUMB_TIMEOUT_MS }).then(async b64 => {
      if (!APP_DATA.dupDriveModalCtx || APP_DATA.dupDriveModalCtx.fileIdDrive !== fidDrive) return;
      if (b64) {
        aplicarDriveCargada(b64);
        if (evalDup.pendienteDHash) {
          const h = await asegurarDHashFotoDrive(fidDrive, b64);
          if (h) refrescarUIsTrasDHashActualizado();
        }
      } else {
        aplicarDriveNoDisponible("Sin vista previa");
      }
    }).catch(() => {
      if (!APP_DATA.dupDriveModalCtx || APP_DATA.dupDriveModalCtx.fileIdDrive !== fidDrive) return;
      aplicarDriveNoDisponible("Sin vista previa");
    });
  } else {
    aplicarDriveNoDisponible(navigator.onLine ? "Sin vista previa" : "Sin vista previa (offline)");
  }

  if (!esRefresco) abrirModalResetScroll("dupDriveFotoModal");
}

function cerrarModalDupDriveFoto() {
  const m = document.getElementById("dupDriveFotoModal");
  if (m) m.style.display = "none";
  APP_DATA.dupDriveModalCtx = null;
}
window.cerrarModalDupDriveFoto = cerrarModalDupDriveFoto;

async function resolverModalDupDriveFoto(accion) {
  const ctx = APP_DATA.dupDriveModalCtx;
  cerrarModalDupDriveFoto();
  if (!ctx) return;
  await aplicarDecisionDupFotoEnMiniatura(ctx.cardId, ctx.fotoId, accion);
}

// ==================== RENDERIZADO LIMPIO DE 📸 CAJAS ====================
function evaluarProgresoLocalTarjeta(card) {
  const hechasSet = obtenerVistasHechasDeCard(card);
  if (esElementoConPotencia(card.tipo)) {
    const faltan = [];
    if (!hechasSet.has("Abierta")) faltan.push("Abierta");
    if (!hechasSet.has("Cerrada")) faltan.push("Cerrada");
    if (!hechasSet.has("Potencia")) faltan.push("Potencia");
    if (!hechasSet.has("Panorámica")) faltan.push("Panorámica");
    const hechas = 4 - faltan.length;
    const completo = faltan.length === 0;
    return {
      ok: completo,
      completo,
      hechas,
      total: 4,
      faltan
    };
  }

  const faltan = [];
  if (!hechasSet.has("Abierta")) faltan.push("Abierta");
  if (!hechasSet.has("Cerrada")) faltan.push("Cerrada");
  if (!hechasSet.has("Panorámica")) faltan.push("Panorámica");
  const hechas = 3 - faltan.length;
  const completo = faltan.length === 0;
  return {
    ok: completo,
    completo,
    hechas,
    total: 3,
    faltan
  };
}

function construirHtmlTituloBotonCard(card) {
  const tipoLbl = etiquetaTipoElemento(card.tipo);
  if (!card.codigo) {
    return `<span class="title-type-part">${escapeHtml(tipoLbl)} </span><span class="title-code-part is-missing">Sin código</span>`;
  }
  if (card.tipo === "CTO") {
    return `<span class="title-code-part">${escapeHtml(formatearCodigoVisible("CTO", card.codigo))}</span>`;
  }
  const parteCod = formatearParteCodigoCorto(card.tipo, card.codigo);
  return `<span class="title-type-part">${escapeHtml(tipoLbl)} </span><span class="title-code-part">${escapeHtml(parteCod)}</span>`;
}

function construirHtmlBarraVistas(cardOrNull, tipoFallback = "CTO") {
  const tipo = cardOrNull ? cardOrNull.tipo : tipoFallback;
  const esCto = esElementoConPotencia(tipo);
  const vistas = esCto ? VISTAS_CTO : VISTAS_NO_CTO;
  const conteo = cardOrNull ? contarFotosPorVistaEnCard(cardOrNull) : { Abierta: 0, Cerrada: 0, Potencia: 0, "Panorámica": 0 };
  const cidAttr = cardOrNull ? ` data-card-id="${cardOrNull.id}"` : "";

  const botonesHtml = vistas.map(v => {
    const n = conteo[v.val] || 0;
    const baseBtnCls = n > 0 ? "btn-ui-done loaded" : "btn-ui-capture";
    const lbl = n >= 2 ? `${v.val} ×${n}` : v.val;
    return `
      <button type="button" class="${baseBtnCls} btn-cam-direct js-cam-vista-btn" data-vista="${v.val}"${cidAttr} oncontextmenu="return false">
        <span class="hold-progress"></span>
        <span class="cam-icon">📷</span>
        <span class="cam-lbl">${escapeHtml(lbl)}</span>
      </button>
    `;
  }).join("");

  const gridCls = esCto ? "cam-4-grid" : "cam-4-grid cols-3";
  return `<div class="${gridCls}">${botonesHtml}</div>`;
}

function construirHtmlTiraDupDrive(card, f) {
  if (!card || !f || f.cargando) return "";
  const evalDup = evaluarTipoDuplicadoDrive(card, f);
  if (!evalDup) return "";

  const dec = f.driveDecision || "";
  const sigNum = (dec === "mantener" && f.driveTargetNum >= 2)
    ? f.driveTargetNum
    : calcularSiguienteNumeroLibreVista(card, f);

  let labelTxt = evalDup.esMismaFoto ? "🔁 Misma foto en Drive" : `⚠️ Ya hay ${evalDup.vistaBase}`;
  let toneCls = evalDup.esMismaFoto ? "btn-ui-danger" : "btn-ui-warn";

  if (dec === "sustituir") {
    labelTxt = "🔄 Sustituirá";
    toneCls = "btn-ui-secondary";
  } else if (dec === "mantener") {
    labelTxt = `➕ Como ${sigNum}ª`;
    toneCls = "btn-ui-secondary";
  }

  return `
    <button type="button" class="${toneCls} drive-dup-trigger" onclick="event.stopPropagation(); abrirModalDupDriveFoto('${card.id}', '${f.id}')">
      <span>${escapeHtml(labelTxt)}</span>
      <span class="drive-dup-trigger-caret">▾</span>
    </button>
  `;
}

function construirHtmlThumbLocal(card, f) {
  const url = obtenerSrcFotoLocal(f);

  if (f.cargando) {
    if (url) {
      return `
        <div id="thumbWrap_${f.id}" class="thumb-card">
          <span class="prep-mini-badge">⏳ Prep.</span>
          <div class="thumb-media-wrap">
            <div class="thumb-img-box">
              <img id="thumbImg_${f.id}" src="${url}" />
            </div>
            <div class="thumb-caption-plain">${escapeHtml(f.vista)}</div>
          </div>
        </div>
      `;
    }
    return `
      <div id="thumbWrap_${f.id}" class="thumb-card">
        <div class="thumb-skeleton">⏳ Preparando...</div>
        <div class="text-[10px] ds-muted text-center mt-1.5 font-mono truncate">${escapeHtml(f.fileName || "Preparando...")}</div>
      </div>
    `;
  }

  const esConfDxf = Boolean(card.alertaMalRotulada && card.alertaMalRotulada.fotoId === f.id);
  const evalDup = evaluarTipoDuplicadoDrive(card, f);
  const claveCardAviso = card.codigo || "__SIN_CODIGO__";
  const avisoIgnorado = Boolean(f.ocrAvisoIgnoradoPara && f.ocrAvisoIgnoradoPara === claveCardAviso);
  const codigoDistinto = Boolean(!avisoIgnorado && f.vista !== "Panorámica" && f.ocrEstado === "ok" && f.ocrCodigo && card.codigo && f.ocrCodigo !== card.codigo);
  const sinCodigoEnCard = Boolean(!avisoIgnorado && f.vista !== "Panorámica" && f.ocrEstado === "ok" && f.ocrCodigo && !card.codigo);

  let badgeTopLeft = "";
  if (f.ocrEstado === "leyendo" && !(f.vistaFijadaManual && f.vista === "Panorámica")) {
    badgeTopLeft = `<span class="ocr-badge">⚡ Leyendo...</span>`;
  } else if (f.ocrEstado === "error") {
    badgeTopLeft = `<button type="button" class="ocr-badge err clickable" title="Tocar para rescatar lectura OCR" onclick="event.stopPropagation(); rescatarOcrFotoIndividual('${card.id}', '${f.id}')">⚠️ Error OCR</button>`;
  } else if (codigoDistinto || sinCodigoEnCard) {
    const badgeTxt = formatearCodigoVisible(f.ocrTipo, f.ocrCodigo);
    badgeTopLeft = `<button type="button" class="ocr-badge warn clickable" title="Ver detalle del aviso OCR" onclick="event.stopPropagation(); abrirOcrMismatchPopover('${card.id}', '${f.id}')">⚠️ ${escapeHtml(badgeTxt)}</button>`;
  }

  const blurBadgeHtml = f.esBorrosa ? `<span class="blur-badge">⚠️ Borrosa</span>` : "";
  const vistaLabel = obtenerEtiquetaVistaUnificada(card, f, false);

  const dbmHtml = (esElementoConPotencia(card.tipo) && f.lecturaDbm)
    ? `<div class="dbm-info-line">${escapeHtml(f.lecturaDbm)}</div>`
    : "";

  const dupTriggerHtml = construirHtmlTiraDupDrive(card, f);

  const repetirBorrosaHtml = f.esBorrosa
    ? `<button type="button" class="btn-ui-warn btn-ui-xs btn-repetir-borrosa" onclick="event.stopPropagation(); repetirFotoBorrosa('${card.id}', '${f.id}')">📷 Repetir foto</button>`
    : "";

  const cardClasses = ["thumb-card"];
  if (f.esBorrosa) cardClasses.push("blurry-warn");
  if (esConfDxf) cardClasses.push("dxf-conflict");
  if (evalDup && !f.driveDecision) {
    cardClasses.push(evalDup.esMismaFoto ? "has-drive-same" : "has-drive-dup");
  }

  return `
    <div id="thumbWrap_${f.id}" class="${cardClasses.join(" ")}">
      ${badgeTopLeft}
      <button type="button" class="dots-btn" onclick="abrirDotsFotoLocal(event, '${card.id}', '${f.id}')">⋮</button>
      <div class="thumb-media-wrap">
        <div class="thumb-img-box">
          <img id="thumbImg_${f.id}" src="${url}" onclick="event.stopPropagation(); abrirZoomDeTarjeta('${card.id}', '${f.id}', false)" />
          ${blurBadgeHtml}
        </div>
        <button type="button" class="vista-selector-btn" onclick="abrirMenuSelectorVista(event, '${card.id}', '${f.id}', false)">
          <span class="truncate">${escapeHtml(vistaLabel)}</span>
          <span class="vista-selector-caret">▾</span>
        </button>
        ${dbmHtml}
      </div>
      ${dupTriggerHtml}
      ${repetirBorrosaHtml}
    </div>
  `;
}

function actualizarMiniaturaUnicaDOM(card, fotoObj) {
  const wrap = document.getElementById(`thumbWrap_${fotoObj.id}`);
  if (!wrap) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = construirHtmlThumbLocal(card, fotoObj).trim();
  const nuevo = tmp.firstElementChild;
  if (nuevo) wrap.replaceWith(nuevo);
  actualizarIndicadorLecturaEnTarjetaDOM(card);
}

function tarjetaTieneAvisoPlegada(card) {
  if (!card) return false;
  if (!card.codigo || !card.pueblo) return true;
  if (card.alertaMalRotulada) return true;
  if (Array.isArray(card.alertas) && card.alertas.length > 0) return true;
  return (card.fotos || []).some(f => {
    if (f.cargando) return false;
    if (f.esBorrosa || f.ocrEstado === "error") return true;
    const dup = obtenerDupDriveParaFoto(card, f);
    if (dup && !f.driveDecision) return true;
    return false;
  });
}

function construirDomTarjetaCompacta(card) {
  const el = document.createElement("div");
  el.id = `cardDom_${card.id}`;
  el.className = "element-card is-collapsed";
  el.setAttribute("data-card-id", card.id);
  el.onclick = () => toggleExpandCard(card.id);

  const prog = evaluarProgresoLocalTarjeta(card);
  const iconoHtml = construirIconoDiseno3Html(card.tipo, prog, { small: false });
  const codVis = formatearCodigoVisible(card.tipo, card.codigo);
  const puebloTxt = card.pueblo ? `📍 ${card.pueblo}` : "⚠️ Sin pueblo";
  const nNuevas = (card.fotos || []).filter(f => !f.cargando).length;
  const pendHtml = nNuevas > 0
    ? `<span class="card-compact-pending">${escapeHtml(plural(nNuevas, "foto", "fotos"))}</span>`
    : "";
  const warnHtml = tarjetaTieneAvisoPlegada(card)
    ? `<span class="card-compact-warn" title="Requiere atención">⚠️</span>`
    : "";

  el.innerHTML = `
    <div class="card-compact-row">
      ${iconoHtml}
      <div class="card-compact-main">
        <span class="card-compact-code${card.codigo ? "" : " is-missing"}">${escapeHtml(codVis)}</span>
        <span class="card-compact-summary">${escapeHtml(puebloTxt)}</span>
      </div>
      <div class="card-compact-right">
        ${pendHtml}
        ${warnHtml}
        <span class="card-compact-chev">▾</span>
      </div>
    </div>
  `;
  return el;
}

function construirDomTarjetaExpandida(card, cloudParaCargar) {
  const el = document.createElement("div");
  const esFocoDock = APP_DATA.focusedCardId === card.id;
  el.id = `cardDom_${card.id}`;
  el.className = "element-card is-expanded-card" + (esFocoDock ? " card-dock-focused" : "");
  el.setAttribute("data-card-id", card.id);
  el.onclick = () => enfocarTarjetaEnDock(card.id);

  const ruletaOpen = APP_DATA.ruletaAbiertaCardId === card.id;
  const estadoPueblo = card.pueblo ? `📍 ${card.pueblo}` : "⚠️ Elegir pueblo";
  const clasePueblo = card.pueblo ? "btn-ui-secondary pueblo-pill" : "btn-ui-warn pueblo-pill sin-gps";
  const menuPuebloId = `menuPueblo_${card.id}`;
  const reqTxt = evaluarProgresoLocalTarjeta(card);
  const iconoHtml = construirIconoDiseno3Html(card.tipo, reqTxt, { small: false });

  const nLocal = (card.fotos || []).length;
  const nCloud = Array.isArray(card.cloudFotos) ? card.cloudFotos.length : 0;
  let contadorFotosTxt = "";
  if (nLocal > 0 && nCloud > 0) {
    contadorFotosTxt = `${plural(nLocal, "nueva", "nuevas")} · ${nCloud} en Drive`;
  } else if (nLocal > 0) {
    contadorFotosTxt = plural(nLocal, "foto", "fotos");
  } else if (nCloud > 0) {
    contadorFotosTxt = `${nCloud} en Drive`;
  } else {
    contadorFotosTxt = "0 fotos";
  }

  const mostrarReleer = tieneFotosLegiblesOcr(card);
  const leyendoAhora = esTarjetaLeyendoOcr(card);

  let html = `
    <div class="element-header">
      <div class="eh-row-1">
        <button type="button" id="titleBtn_${card.id}" class="btn-ui-secondary element-title-btn ${ruletaOpen ? "open" : ""}" onclick="event.stopPropagation(); enfocarTarjetaEnDock('${card.id}'); toggleRuletaCodigo('${card.id}')">
          ${construirHtmlTituloBotonCard(card)}
        </button>

        <div class="eh-row-1-right">
          <button type="button" id="btnReleer_${card.id}" class="btn-ui-secondary btn-ia-mini ${leyendoAhora ? "is-reading" : ""}" style="display:${mostrarReleer ? "inline-flex" : "none"};" ${leyendoAhora ? "disabled" : ""} onclick="event.stopPropagation(); enfocarTarjetaEnDock('${card.id}'); leerTarjetaConIA('${card.id}')" title="Releer fotos nuevas">${leyendoAhora ? "⏳ Leyendo..." : "🔄 Releer"}</button>
          <button type="button" class="btn-ui-secondary btn-ui-icon js-dots-trigger" onclick="enfocarTarjetaEnDock('${card.id}'); abrirDotsTarjeta(event, '${card.id}')" title="Opciones de caja">⋮</button>
        </div>
      </div>

      <div class="eh-row-2">
        ${iconoHtml}

        <div class="eh-pueblo-wrap">
          <button type="button" class="${clasePueblo}" onclick="abrirMenuPueblo(event, '${menuPuebloId}', 'CARD:${card.id}')">${escapeHtml(estadoPueblo)} ▾</button>
          <div id="${menuPuebloId}" class="custom-dd-menu" onclick="event.stopPropagation()"></div>
        </div>

        <button type="button" class="btn-ui-secondary btn-ui-icon" onclick="event.stopPropagation(); toggleExpandCard('${card.id}')" title="Plegar caja">▴</button>
      </div>
    </div>
  `;

  if (ruletaOpen && window.FTTH_WHEEL) {
    html += `<div class="mb-2.5">${window.FTTH_WHEEL.buildHtml(`card_${card.id}`)}</div>`;
  }

  if (card.alertas && card.alertas.length > 0) {
    html += `<div id="alerts_${card.id}" class="alert-incongruence">${card.alertas.map(a => `⚠️ ${escapeHtml(a)}`).join("<br>")}</div>`;
  } else {
    html += `<div id="alerts_${card.id}" class="alert-incongruence" style="display:none;"></div>`;
  }

  if (card.candidatosCercanos && card.candidatosCercanos.length > 0) {
    html += `
      <div class="candidates-bar">
        <div class="text-[10.5px] font-bold ds-accent-soft mb-1.5">📍 Varias cajas cerca</div>
        <div class="flex flex-wrap gap-1.5">
          ${card.candidatosCercanos.map(c =>
            `<button type="button" class="btn-ui-secondary btn-ui-xs btn-pill font-mono" onclick="event.stopPropagation(); aplicarCandidatoCercano('${card.id}', '${escapeJsAttr(c.codigo)}')">${escapeHtml(formatearCodigoVisible(c.tipo, c.codigo))} · ${c.dist}m</button>`
          ).join("")}
        </div>
      </div>
    `;
  }

  html += `
    <div class="status-row">
      <span class="text-[10.5px] ds-muted font-mono">${escapeHtml(contadorFotosTxt)}</span>
    </div>
  `;

  if (card.alertaMalRotulada) {
    const al = card.alertaMalRotulada;
    const visOcr = formatearCodigoVisible(al.ocrTipo, al.ocrCodigo);
    const visDxf = formatearCodigoVisible(al.dxfTipo, al.dxfCodigo);
    const tituloAlerta = al.esCamara
      ? `⚠️ Posible caja mal rotulada: La pegatina dice <b>${escapeHtml(visOcr)}</b> (a ${escapeHtml(formatearDistanciaHumana(al.distOcr))}), pero estás en <b>${escapeHtml(visDxf)}</b> (a ${escapeHtml(formatearDistanciaHumana(al.distDxf))}).`
      : `⚠️ Discrepancia código vs plano (GPS foto): La etiqueta lee <b>${escapeHtml(visOcr)}</b> (a ${escapeHtml(formatearDistanciaHumana(al.distOcr))}), pero el GPS de la foto coincide con <b>${escapeHtml(visDxf)}</b> (a ${escapeHtml(formatearDistanciaHumana(al.distDxf))}).`;

    html += `
      <div class="mal-rotulada-box">
        <div class="font-semibold leading-snug mb-2">${tituloAlerta}</div>
        <div class="mal-rotulada-actions">
          <button type="button" class="btn-ui-secondary mal-rotulada-btn is-selected" onclick="event.stopPropagation(); resolverMalRotuladaUsarPlano('${card.id}', '${escapeJsAttr(al.dxfCodigo)}')">Usar ${escapeHtml(visDxf)} (plano)</button>
          <button type="button" class="btn-ui-secondary mal-rotulada-btn" onclick="event.stopPropagation(); resolverMalRotuladaMantenerEtiqueta('${card.id}')">Mantener ${escapeHtml(visOcr)} (etiqueta)</button>
        </div>
      </div>
    `;
  }

  const cloudList = Array.isArray(card.cloudFotos) ? card.cloudFotos : [];
  html += `<div class="thumbs">`;
  if (card.fotos.length === 0 && cloudList.length === 0) {
    html += card.cloudCargando
      ? `<div class="col-span-2 loading-inline-state"><span class="ftth-spinner"></span><span>Cargando fotos de Drive...</span></div>`
      : `<div class="col-span-2 empty-plain-state !py-3">Sin fotos todavía</div>`;
  }

  card.fotos.forEach(f => {
    if (!f.cargando && f.sourceCloudFileId && !obtenerSrcFotoLocal(f)) {
      cloudParaCargar.push({ fileId: f.sourceCloudFileId, imgId: `thumbImg_${f.id}` });
    }
    html += construirHtmlThumbLocal(card, f);
  });

  cloudList.forEach(cf => {
    const cachedSrc = APP_DATA.driveThumbUrls.get(cf.fileId) || "";
    const imgId = `cloudThumb_${card.id}_${cf.fileId}`;
    if (!cachedSrc) cloudParaCargar.push({ fileId: cf.fileId, imgId });

    const vistaCloudLabel = obtenerEtiquetaVistaUnificada(card, cf, true);
    const vistaCloudStd = normalizarVistaCloud(cf.vista || cf.nombre);
    const esInteractivoCloud = esElementoConPotencia(card.tipo) && (vistaCloudStd === "Abierta" || vistaCloudStd === "Cerrada" || vistaCloudStd === "Potencia");
    const franjaCloudHtml = esInteractivoCloud
      ? `<button type="button" class="vista-selector-btn" onclick="abrirMenuSelectorVista(event, '${card.id}', '${escapeJsAttr(cf.fileId)}', true)"><span class="truncate ds-accent-soft">${escapeHtml(vistaCloudLabel)}</span><span class="vista-selector-caret">▾</span></button>`
      : `<div class="thumb-caption-plain"><span class="truncate">${escapeHtml(vistaCloudLabel)}</span></div>`;

    html += `
      <div class="thumb-card thumb-card-cloud">
        <span class="cloud-badge" title="Ya subida">☁️</span>
        <button type="button" class="dots-btn" onclick="abrirDotsFotoCloudCard(event, '${card.id}', '${escapeJsAttr(cf.fileId)}')">⋮</button>
        <div class="thumb-media-wrap">
          <div class="thumb-img-box">
            <img id="${imgId}" src="${cachedSrc}" onclick="event.stopPropagation(); abrirZoomDeTarjeta('${card.id}', '${escapeJsAttr(cf.fileId)}', true)" />
          </div>
          ${franjaCloudHtml}
        </div>
      </div>
    `;
  });

  html += `</div>`;

  el.innerHTML = html;
  return el;
}

function construirDomBloqueHuerfanas() {
  const lista = APP_DATA.orphanPhotos || [];
  if (!lista.length) return null;

  const box = document.createElement("div");
  box.className = "orphan-card";

  const activa = obtenerTarjetaActiva();
  const bulkBtns = [];
  if (activa) {
    const titAct = formatearTituloElemento(activa.tipo, activa.codigo);
    bulkBtns.push(`<button type="button" class="btn-ui-secondary btn-ui-xs" onclick="asignarTodasHuerfanasACard('${activa.id}')">↪️ Todas a ${escapeHtml(titAct)}</button>`);
  }
  bulkBtns.push(`<button type="button" class="btn-ui-secondary btn-ui-xs" onclick="asignarTodasHuerfanasANuevaCaja()">➕ Nueva caja con todas</button>`);
  bulkBtns.push(`<button type="button" class="btn-ui-danger btn-ui-xs" onclick="descartarTodasHuerfanas()">🗑️ Descartar</button>`);

  const tilesHtml = lista.map(f => {
    const src = obtenerSrcFotoLocal(f);
    return `
      <div class="orphan-tile">
        <img src="${src}" onclick="abrirZoomHuerfanas('${f.id}')" />
        <div class="orphan-tile-bar">
          <button type="button" class="btn-ui-secondary orphan-tile-btn" onclick="abrirMenuAsignarHuerfana(event, '${f.id}')">↪️ Asignar</button>
          <button type="button" class="btn-ui-danger orphan-tile-del" title="Descartar" onclick="descartarHuerfana('${f.id}')">✕</button>
        </div>
      </div>
    `;
  }).join("");

  box.innerHTML = `
    <div class="orphan-head">
      <span class="orphan-title">Sin identificar (${plural(lista.length, "foto", "fotos")})</span>
    </div>
    <div class="orphan-bulk-bar">${bulkBtns.join("")}</div>
    <div class="orphan-strip">${tilesHtml}</div>
  `;
  return box;
}

function renderSoloBannerGpsCajas() {
  const gpsSlot = document.getElementById("cajasGpsBannerSlot");
  if (!gpsSlot) return;
  if (APP_DATA.cards.length > 0 || APP_DATA.orphanPhotos.length > 0) {
    gpsSlot.innerHTML = "";
    return;
  }

  const gpsDet = evaluarCajaGpsConHisteresis();
  if (!gpsDet) {
    gpsSlot.innerHTML = "";
    return;
  }

  const latArg = typeof gpsDet.lat === "number" && isFinite(gpsDet.lat) ? gpsDet.lat : "null";
  const lngArg = typeof gpsDet.lng === "number" && isFinite(gpsDet.lng) ? gpsDet.lng : "null";
  gpsSlot.innerHTML = `
    <div class="gps-detected-banner">
      <div class="gps-detected-top">
        ${construirIconoDiseno3Html(gpsDet.tipo, { hechas: 0, total: esElementoConPotencia(gpsDet.tipo) ? 4 : 3 }, { emp: gpsDet.emp })}
        <div class="min-w-0 flex-1">
          <div class="gps-detected-code truncate">${escapeHtml(formatearTituloElemento(gpsDet.tipo, gpsDet.codigo))}</div>
          <div class="gps-detected-meta truncate">📍 ${escapeHtml(gpsDet.pueblo)} · a ${gpsDet.dist} m</div>
        </div>
      </div>
      <div class="gps-detected-actions">
        <button type="button" class="btn-ui-secondary btn-ui-sm btn-block" onclick="saltarDesdeCajasAMapa('${escapeJsAttr(gpsDet.pueblo)}', '${escapeJsAttr(gpsDet.codigo)}', '${escapeJsAttr(gpsDet.tipo)}', ${latArg}, ${lngArg})">📍 Ver en Mapa</button>
        <button type="button" class="btn-ui-primary btn-ui-sm btn-block" onclick="iniciarCompletarElemento('${escapeJsAttr(gpsDet.pueblo)}', '${escapeJsAttr(gpsDet.codigo)}', '${escapeJsAttr(gpsDet.tipo)}', ${latArg}, ${lngArg})">📸 Abrir ficha</button>
      </div>
    </div>
  `;
}

function renderTarjetas() {
  const mainBox = document.getElementById("cajasMainBox");
  const gpsSlot = document.getElementById("cajasGpsBannerSlot");
  const topBar = document.getElementById("cajasTopActions");
  const topSum = document.getElementById("cajasTopSummary");
  const contCajas = document.getElementById("contenedorCajas");
  const contHuerf = document.getElementById("contenedorHuerfanas");
  const bannerMasivo = document.getElementById("bannerPuebloEnBloque");
  const txtBannerMasivo = document.getElementById("textoBannerPuebloBloque");
  const badgeTab = document.getElementById("badgeCajasCount");

  actualizarBotonesTopBar();

  const cards = APP_DATA.cards || [];
  const huerfanas = APP_DATA.orphanPhotos || [];
  const cloudParaCargar = [];

  if (badgeTab) {
    badgeTab.style.display = cards.length > 0 ? "inline-flex" : "none";
    badgeTab.textContent = String(cards.length);
  }

  if (cards.length === 0 && huerfanas.length === 0) {
    if (mainBox) mainBox.classList.add("is-empty-box");
    if (topBar) topBar.style.display = "none";
    if (contCajas) contCajas.innerHTML = "";
    if (contHuerf) contHuerf.innerHTML = "";
    if (bannerMasivo) bannerMasivo.style.display = "none";

    renderSoloBannerGpsCajas();
    renderCaptureDockSuperior();
    renderUploadBarInferior();
    configurarObservadorDockCajas();
    programarAyudaVaciaCajas(false);
    return;
  }

  if (mainBox) mainBox.classList.remove("is-empty-box");
  if (gpsSlot) gpsSlot.innerHTML = "";
  ocultarAyudaVaciaCajas();
  obtenerTarjetaEnfocadaDock();

  const totalNuevasGlobal = cards.reduce((acc, c) => acc + c.fotos.filter(f => !f.cargando).length, 0);

  if (topBar) {
    topBar.style.display = "flex";
    if (topSum) {
      const baseCajas = plural(cards.length, "caja abierta", "cajas abiertas");
      topSum.textContent = totalNuevasGlobal > 0
        ? `${baseCajas} · ${totalNuevasGlobal} por subir`
        : baseCajas;
    }
  }

  if (contCajas) {
    contCajas.innerHTML = "";
    cards.forEach(c => {
      const desplegada = esTarjetaDesplegada(c.id);
      const dom = desplegada
        ? construirDomTarjetaExpandida(c, cloudParaCargar)
        : construirDomTarjetaCompacta(c);
      contCajas.appendChild(dom);
    });
  }

  if (contHuerf) {
    contHuerf.innerHTML = "";
    const domH = construirDomBloqueHuerfanas();
    if (domH) contHuerf.appendChild(domH);
  }

  const sinPuebloCount = cards.filter(c => !c.pueblo && c.fotos.length > 0).length;
  if (bannerMasivo) {
    bannerMasivo.style.display = sinPuebloCount >= 2 ? "flex" : "none";
    if (txtBannerMasivo && sinPuebloCount >= 2) {
      txtBannerMasivo.textContent = `⚠️ ${plural(sinPuebloCount, "caja", "cajas")} sin pueblo`;
    }
  }

  renderCaptureDockSuperior();
  renderUploadBarInferior();
  configurarObservadorDockCajas();

  if (cloudParaCargar.length > 0) {
    cargarImagenesDriveProgresivamente(cloudParaCargar, it => document.getElementById(it.imgId));
  }

  if (APP_DATA.ruletaAbiertaCardId && window.FTTH_WHEEL) {
    montarRuletaTarjeta(APP_DATA.ruletaAbiertaCardId);
  }
}

// ==================== RULETA DE CÓDIGO ====================
function montarRuletaTarjeta(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card || !window.FTTH_WHEEL) return;

  window.FTTH_WHEEL.mount({
    prefixId: `card_${card.id}`,
    state: {
      tipo: card.tipo,
      numNodo: card.numNodo,
      numCaja: card.numCaja,
      prefijoRA: card.prefijoRA
    },
    onCommit: (nextState, changedCol) => {
      const cambioTipo = card.tipo !== nextState.tipo;
      card.tipo = nextState.tipo;
      card.numNodo = nextState.numNodo;
      card.numCaja = nextState.numCaja;
      card.prefijoRA = nextState.prefijoRA;
      card.editadoManual = true;
      card.identidadFijada = true;
      card.codigo = construirCodigoElemento(card.tipo, card.numNodo, card.numCaja, card.prefijoRA);
      if (cambioTipo) sanearVistasDeCardSegunTipo(card);
      evaluarCruceDxfDeTarjeta(card);

      if (cambioTipo && changedCol === "tipo") {
        guardarSesionYRender();
      } else {
        actualizarSoloCabeceraTarjetaDOM(card);
        renderCaptureDockSuperior();
        guardarSesionLocal();
      }
      if (card.pueblo && card.codigo) programarConsultaDriveCard(card, 500);
    }
  });
}

function actualizarSoloCabeceraTarjetaDOM(card) {
  const btn = document.getElementById(`titleBtn_${card.id}`);
  if (btn) btn.innerHTML = construirHtmlTituloBotonCard(card);

  const al = document.getElementById(`alerts_${card.id}`);
  if (al) {
    if (card.alertas && card.alertas.length > 0) {
      al.style.display = "block";
      al.innerHTML = card.alertas.map(a => `⚠️ ${escapeHtml(a)}`).join("<br>");
    } else {
      al.style.display = "none";
      al.innerHTML = "";
    }
  }
}

function toggleRuletaCodigo(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;

  if (card.bloqueadaCompletar && APP_DATA.ruletaAbiertaCardId !== cardId) {
    APP_DATA.cardPendienteDesbloqueoId = cardId;
    const elemTxt = textoConArticuloElemento(card.tipo, card.codigo);
    document.getElementById("textoAvisoCambioCompletar").innerHTML =
      `Si cambias el código, las fotos nuevas irán a otra caja y no se modificará <b>${escapeHtml(elemTxt)}</b>.`;
    abrirModalResetScroll("avisoCambioCompletarModal");
    return;
  }

  const cerrando = APP_DATA.ruletaAbiertaCardId === cardId;
  if (cerrando && window.FTTH_WHEEL && typeof window.FTTH_WHEEL.flush === "function") {
    window.FTTH_WHEEL.flush();
  }
  APP_DATA.ruletaAbiertaCardId = cerrando ? null : cardId;
  if (cerrando) {
    fusionarTarjetasSiCorresponde(cardId);
    if (APP_DATA.consolidacionPendienteOcr) {
      APP_DATA.consolidacionPendienteOcr = false;
      consolidarTarjetasTrasOcr();
    }
    guardarSesionLocal();
    const cNow = buscarTarjetaPorId(cardId);
    if (cNow && cNow.pueblo && cNow.codigo) {
      programarConsultaDriveCard(cNow, 200);
      verificarDuplicadosDHashEnCard(cNow);
    }
  }
  renderTarjetas();
}

function confirmarDesbloqueoCompletar() {
  document.getElementById("avisoCambioCompletarModal").style.display = "none";
  const cid = APP_DATA.cardPendienteDesbloqueoId;
  APP_DATA.cardPendienteDesbloqueoId = null;
  if (!cid) return;

  const card = buscarTarjetaPorId(cid);
  if (card) {
    card.bloqueadaCompletar = false;
    card.cloudFotos = [];
    card.folderId = "";
    card.folderUrl = "";
  }
  APP_DATA.ruletaAbiertaCardId = cid;
  renderTarjetas();
}

// ==================== ZOOM (CARGA BAJO DEMANDA CON SPINNER + POTENCIA BIDIRECCIONAL) ====================
function construirListaZoomTarjeta(card) {
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const lista = [];

  card.fotos.filter(f => !f.cargando).forEach(f => {
    const src = obtenerSrcFotoLocal(f);
    if (!src && !f.sourceCloudFileId) return;
    const vistaCap = obtenerEtiquetaVistaUnificada(card, f, false);
    const dbmCap = (esElementoConPotencia(card.tipo) && f.lecturaDbm) ? ` · ${f.lecturaDbm}` : "";
    lista.push({
      key: `L:${f.id}`,
      src,
      fileId: f.sourceCloudFileId || "",
      caption: `${titulo} · ${vistaCap}${dbmCap}`,
      getActions: () => {
        const cNow = buscarTarjetaPorId(card.id);
        if (!cNow) return [];
        const fNow = cNow.fotos.find(x => x.id === f.id);
        if (!fNow) return [];
        const acts = [];

        if (esElementoConPotencia(cNow.tipo) && !fNow.esCopiaPotencia) {
          if (fNow.vista === "Potencia") {
            acts.push({
              label: "⚡ Usar también como Abierta",
              onClick: (_, curIdx) => {
                usarFotoPotenciaTambienComo(cNow.id, "local", fNow.id, "Abierta");
                refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
              }
            });
            acts.push({
              label: "⚡ Usar también como Cerrada",
              onClick: (_, curIdx) => {
                usarFotoPotenciaTambienComo(cNow.id, "local", fNow.id, "Cerrada");
                refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
              }
            });
          } else if (fNow.vista === "Abierta" || fNow.vista === "Cerrada") {
            const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(cNow, "local", fNow.id));
            acts.push({
              label: yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia",
              onClick: (_, curIdx) => {
                toggleUsarFotoComoPotencia(cNow.id, "local", fNow.id, false);
                refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
              }
            });
          }
        }

        const otras = APP_DATA.cards.filter(c => c.id !== cNow.id);
        if (otras.length > 0) {
          acts.push({
            label: `↪️ ${textoMoverElemento(cNow.tipo)}`,
            closeZoomFirst: true,
            onClick: () => abrirMenuMoverFotoLocal(cNow.id, fNow.id)
          });
        }

        if (cNow.fotos.length > 1) {
          acts.push({
            label: "✂️ Separar en caja nueva",
            onClick: (_, curIdx) => {
              separarFotoANuevaTarjeta(cNow.id, fNow.id);
              refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
            }
          });
        }

        acts.push({
          label: "🗑️ Eliminar foto",
          danger: true,
          onClick: async (_, curIdx) => {
            await eliminarFotoLocal(cNow.id, fNow.id);
            refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
          }
        });
        return acts;
      }
    });
  });

  (card.cloudFotos || []).forEach(cf => {
    if (!cf.fileId) return;
    const src = APP_DATA.driveThumbUrls.get(cf.fileId) || "";
    const vistaCloudCap = obtenerEtiquetaVistaUnificada(card, cf, true);
    const vistaCloudStd = normalizarVistaCloud(cf.vista || cf.nombre);
    lista.push({
      key: `C:${cf.fileId}`,
      fileId: cf.fileId,
      src,
      caption: `☁️ ${titulo} · ${vistaCloudCap}`,
      getActions: () => {
        const cNow = buscarTarjetaPorId(card.id);
        const acts = [];
        if (cNow && esElementoConPotencia(cNow.tipo)) {
          if (vistaCloudStd === "Potencia") {
            acts.push({
              label: "⚡ Usar también como Abierta",
              onClick: (_, curIdx) => {
                usarFotoPotenciaTambienComo(cNow.id, "cloud", cf.fileId, "Abierta");
                refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
              }
            });
            acts.push({
              label: "⚡ Usar también como Cerrada",
              onClick: (_, curIdx) => {
                usarFotoPotenciaTambienComo(cNow.id, "cloud", cf.fileId, "Cerrada");
                refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
              }
            });
          } else if (esVistaAbiertaOCerrada(cf.vista || cf.nombre)) {
            const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(cNow, "cloud", cf.fileId));
            acts.push({
              label: yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia",
              onClick: (_, curIdx) => {
                toggleUsarFotoComoPotencia(cNow.id, "cloud", cf.fileId, false);
                refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
              }
            });
          }
        }
        acts.push({
          label: "✏️ Renombrar / Mover",
          closeZoomFirst: true,
          onClick: () => abrirModalMoverFotoDrive(cf.fileId, cf.vista, card.pueblo, card.codigo)
        });
        acts.push({
          label: "🗑️ Borrar",
          danger: true,
          onClick: async (_, curIdx) => {
            const ok = await eliminarFotoDeDrive(cf.fileId, card.pueblo, card.codigo);
            if (ok) refrescarZoomTarjetaTrasAccion(card.id, curIdx);
          }
        });
        return acts;
      }
    });
  });

  return lista;
}

function refrescarZoomTarjetaTrasAccion(cardId, prevIdx) {
  const cNow = buscarTarjetaPorId(cardId);
  if (!cNow) { cerrarZoom(); return; }
  const nuevaLista = construirListaZoomTarjeta(cNow);
  actualizarListaZoom(nuevaLista, Math.min(prevIdx, nuevaLista.length - 1));
}

function abrirZoomDeTarjeta(cardId, targetId, esCloud) {
  _zoomComparadorCtx = null;
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const lista = construirListaZoomTarjeta(card);
  if (!lista.length) {
    if (esCloud) mostrarToast("Cargando foto...", 1800);
    return;
  }
  const key = (esCloud ? "C:" : "L:") + targetId;
  const idx = lista.findIndex(x => x.key === key);
  if (idx === -1) {
    if (esCloud) mostrarToast("Cargando foto...", 1800);
    return;
  }
  abrirZoomLista(lista, idx);
}

function abrirZoomHuerfanas(fotoId) {
  _zoomComparadorCtx = null;
  const lista = (APP_DATA.orphanPhotos || [])
    .map(f => {
      const src = obtenerSrcFotoLocal(f);
      if (!src) return null;
      return {
        key: `H:${f.id}`,
        src,
        caption: `Sin identificar · ${f.vista || "Foto"}`,
        getActions: () => {
          const acts = APP_DATA.cards.slice(0, 3).map(c => ({
            label: `↪️ Asignar a ${formatearTituloElemento(c.tipo, c.codigo)}`,
            closeZoomFirst: true,
            onClick: () => asignarHuerfanaACard(f.id, c.id)
          }));
          acts.push({
            label: "➕ Crear caja nueva",
            closeZoomFirst: true,
            onClick: () => asignarHuerfanaANuevaCaja(f.id)
          });
          acts.push({
            label: "🗑️ Descartar",
            danger: true,
            closeZoomFirst: true,
            onClick: () => descartarHuerfana(f.id)
          });
          return acts;
        }
      };
    })
    .filter(Boolean);

  if (!lista.length) return;
  const idx = Math.max(0, lista.findIndex(x => x.key === `H:${fotoId}`));
  abrirZoomLista(lista, idx);
}

// ==================== MOVER, PASAR FOTOS, SEPARAR, HUÉRFANAS Y PUEBLOS ====================
function abrirMenuMoverFotoLocal(cardId, fotoId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const otras = APP_DATA.cards.filter(c => c.id !== cardId);

  if (otras.length === 0) {
    separarFotoANuevaTarjeta(cardId, fotoId);
    return;
  }

  document.getElementById("tituloFotosDriveModal").textContent = `↪️ ${textoMoverElemento(card.tipo)}`;
  document.getElementById("subtituloFotosDriveModal").textContent = "";
  const grid = document.getElementById("gridFotosDriveModal");
  grid.className = "flex flex-col gap-2 mb-3";
  grid.innerHTML = "";

  otras.forEach(dest => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn-ui-secondary btn-block justify-between";
    b.innerHTML = `<span class="font-mono font-bold ds-accent-soft">${escapeHtml(formatearTituloElemento(dest.tipo, dest.codigo))}</span><span class="ds-muted text-[11px]">${escapeHtml(dest.pueblo || "Sin pueblo")} · ${escapeHtml(plural(dest.fotos.length, "foto", "fotos"))}</span>`;
    b.onclick = () => {
      moverFotoLocalATarjeta(cardId, fotoId, dest.id);
      cerrarModalFotosDrive();
    };
    grid.appendChild(b);
  });

  const bNueva = document.createElement("button");
  bNueva.type = "button";
  bNueva.className = "btn-ui-secondary btn-block";
  bNueva.textContent = "➕ Nueva caja";
  bNueva.onclick = () => {
    separarFotoANuevaTarjeta(cardId, fotoId);
    cerrarModalFotosDrive();
  };
  grid.appendChild(bNueva);

  document.getElementById("accionesFotosDriveModal").innerHTML = "";
  abrirModalResetScroll("fotosDriveModal");
}

function abrirSelectorUnirTarjeta(cardId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const otras = APP_DATA.cards.filter(c => c.id !== cardId);
  if (!otras.length) return;

  document.getElementById("tituloFotosDriveModal").textContent = `↪️ Pasar fotos de ${formatearTituloElemento(card.tipo, card.codigo)} a...`;
  document.getElementById("subtituloFotosDriveModal").textContent = "";
  const grid = document.getElementById("gridFotosDriveModal");
  grid.className = "flex flex-col gap-2 mb-3";
  grid.innerHTML = "";

  otras.forEach(dest => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn-ui-secondary btn-block justify-between";
    b.innerHTML = `<span class="font-mono font-bold ds-accent-soft">${escapeHtml(formatearTituloElemento(dest.tipo, dest.codigo))}</span><span class="ds-muted text-[11px]">${escapeHtml(dest.pueblo || "Sin pueblo")} · ${escapeHtml(plural(dest.fotos.length, "foto", "fotos"))}</span>`;
    b.onclick = () => {
      unirTarjetasLocales(cardId, dest.id);
      cerrarModalFotosDrive();
    };
    grid.appendChild(b);
  });

  document.getElementById("accionesFotosDriveModal").innerHTML = "";
  abrirModalResetScroll("fotosDriveModal");
}

function unirTarjetasLocales(origId, destId) {
  const orig = buscarTarjetaPorId(origId);
  const dest = buscarTarjetaPorId(destId);
  if (!orig || !dest || orig.id === dest.id) return;

  fusionarTarjetaEnDestino(dest, orig, true);
  eliminarTarjetaPorId(orig.id);
  expandirYEnfocarTarjeta(dest.id);
  if (dest.pueblo && dest.codigo) {
    programarConsultaDriveCard(dest, 150);
    verificarDuplicadosDHashEnCard(dest);
  }
  guardarSesionYRender();
  mostrarToast(`↪️ Fotos pasadas a ${formatearTituloElemento(dest.tipo, dest.codigo)}`);
}

function moverFotoLocalATarjeta(origId, fotoId, destId) {
  const orig = buscarTarjetaPorId(origId);
  const dest = buscarTarjetaPorId(destId);
  if (!orig || !dest) return;
  const idx = orig.fotos.findIndex(f => f.id === fotoId);
  if (idx === -1) return;
  const [foto] = orig.fotos.splice(idx, 1);

  if (dest.codigo) {
    dest.editadoManual = true;
    dest.identidadFijada = true;
  }

  foto.ancladaEnCardId = dest.id;
  foto.movidaManual = true;
  foto.driveDecision = "";
  foto.driveTargetNum = 0;
  foto.ocrAvisoIgnoradoPara = "";
  if (!esElementoConPotencia(dest.tipo) && foto.vista === "Potencia") {
    foto.vista = "Abierta";
    foto.lecturaDbm = "";
  }
  dest.fotos.push(foto);

  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    eliminarTarjetaPorId(origId);
  } else {
    verificarResetIdentidadSiSinFotosValidas(orig);
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(dest);
  if (dest.pueblo && dest.codigo) {
    programarConsultaDriveCard(dest, 150);
    verificarDuplicadosDHashEnCard(dest);
  }
  guardarSesionYRender();
  mostrarToast(`Movida a ${formatearTituloElemento(dest.tipo, dest.codigo)}`);
}

function separarFotoANuevaTarjeta(cardId, fotoId) {
  cerrarFlotantes();
  const orig = buscarTarjetaPorId(cardId);
  if (!orig) return;
  const idx = orig.fotos.findIndex(f => f.id === fotoId);
  if (idx === -1) return;
  const [foto] = orig.fotos.splice(idx, 1);

  const info = foto.ocrCodigo ? normalizarCodigoStrict(foto.ocrCodigo) : null;
  const maxC = (info ? info.tipo : orig.tipo) === "CTO" ? 999 : 99;
  const nueva = crearTarjetaNueva({
    tipo: info ? info.tipo : orig.tipo,
    numNodo: info ? info.numNodo : orig.numNodo,
    numCaja: info ? info.numCaja : Math.min(maxC, orig.numCaja + 1),
    prefijoRA: info ? info.prefijo : orig.prefijoRA,
    codigo: info ? info.codigo : "",
    pueblo: orig.pueblo,
    provincia: orig.provincia,
    lat: foto.lat,
    lng: foto.lng,
    gpsAcc: foto.gpsAcc ?? null,
    separadaManual: true
  });
  foto.ancladaEnCardId = nueva.id;
  foto.movidaManual = true;
  foto.driveDecision = "";
  foto.driveTargetNum = 0;
  foto.ocrAvisoIgnoradoPara = "";
  nueva.fotos.push(foto);
  sanearVistasDeCardSegunTipo(nueva);
  APP_DATA.cards.unshift(nueva);
  expandirYEnfocarTarjeta(nueva.id);

  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    eliminarTarjetaPorId(cardId);
  } else {
    verificarResetIdentidadSiSinFotosValidas(orig);
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(nueva);
  if (nueva.pueblo && nueva.codigo) {
    programarConsultaDriveCard(nueva, 150);
    verificarDuplicadosDHashEnCard(nueva);
  }
  resetearScrollVista("vistaCajas");
  guardarSesionYRender();
}

async function eliminarFotoLocal(cardId, fotoId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const target = card.fotos.find(f => f.id === fotoId);
  if (target) {
    liberarPreviewTempFoto(target);
    eliminarRawBlobDeFoto(target);
  }
  card.fotos = card.fotos.filter(f => f.id !== fotoId);
  if (card.fotos.length === 0 && !(card.cloudFotos && card.cloudFotos.length > 0) && !card.mantenerVacia) {
    eliminarTarjetaPorId(card.id);
  } else {
    verificarResetIdentidadSiSinFotosValidas(card);
    recalcularIdentidadYAlertasTarjeta(card);
  }
  await guardarSesionYRender();
  if (APP_DATA.cards.length === 0 && APP_DATA.orphanPhotos.length === 0) {
    programarAyudaVaciaCajas(true);
  }
}

// Gestión del bloque único «Sin identificar»
function abrirMenuAsignarHuerfana(event, fotoId) {
  const items = APP_DATA.cards.slice(0, 4).map(c => ({
    label: `↪️ ${formatearTituloElemento(c.tipo, c.codigo)}`,
    onClick: () => asignarHuerfanaACard(fotoId, c.id)
  }));
  items.push({
    label: "➕ Crear caja nueva",
    onClick: () => asignarHuerfanaANuevaCaja(fotoId)
  });
  items.push({ separator: true });
  items.push({
    label: "🗑️ Descartar foto",
    danger: true,
    onClick: () => descartarHuerfana(fotoId)
  });
  abrirMenuDotsFlotante(event, `huerf_${fotoId}`, items);
}

function asignarHuerfanaACard(fotoId, cardId) {
  const dest = buscarTarjetaPorId(cardId);
  const idx = APP_DATA.orphanPhotos.findIndex(f => f.id === fotoId);
  if (!dest || idx === -1) return;
  const [f] = APP_DATA.orphanPhotos.splice(idx, 1);
  if (dest.codigo) {
    dest.editadoManual = true;
    dest.identidadFijada = true;
  }
  f.ancladaEnCardId = dest.id;
  f.movidaManual = true;
  f.importadaLote = false;
  if (!esElementoConPotencia(dest.tipo) && f.vista === "Potencia") f.vista = "Abierta";
  dest.fotos.push(f);
  recalcularIdentidadYAlertasTarjeta(dest);
  verificarDuplicadosDHashEnCard(dest);
  expandirYEnfocarTarjeta(dest.id);
  guardarSesionYRender();
}

function asignarHuerfanaANuevaCaja(fotoId) {
  const idx = APP_DATA.orphanPhotos.findIndex(f => f.id === fotoId);
  if (idx === -1) return;
  const [f] = APP_DATA.orphanPhotos.splice(idx, 1);
  const nueva = crearTarjetaNueva({
    lat: f.lat,
    lng: f.lng,
    gpsAcc: f.gpsAcc ?? null,
    separadaManual: true
  });
  f.ancladaEnCardId = nueva.id;
  f.movidaManual = true;
  f.importadaLote = false;
  nueva.fotos.push(f);
  completarGpsYPuebloDeCard(nueva, f);
  APP_DATA.cards.unshift(nueva);
  expandirYEnfocarTarjeta(nueva.id);
  resetearScrollVista("vistaCajas");
  guardarSesionYRender();
}

function asignarTodasHuerfanasACard(cardId) {
  const dest = buscarTarjetaPorId(cardId);
  if (!dest || !APP_DATA.orphanPhotos.length) return;
  const n = APP_DATA.orphanPhotos.length;
  if (dest.codigo) {
    dest.editadoManual = true;
    dest.identidadFijada = true;
  }
  APP_DATA.orphanPhotos.forEach(f => {
    f.ancladaEnCardId = dest.id;
    f.movidaManual = true;
    f.importadaLote = false;
    if (!esElementoConPotencia(dest.tipo) && f.vista === "Potencia") f.vista = "Abierta";
    dest.fotos.push(f);
  });
  APP_DATA.orphanPhotos = [];
  recalcularIdentidadYAlertasTarjeta(dest);
  verificarDuplicadosDHashEnCard(dest);
  expandirYEnfocarTarjeta(dest.id);
  guardarSesionYRender();
  mostrarToast(`${plural(n, "foto asignada", "fotos asignadas")} a ${formatearTituloElemento(dest.tipo, dest.codigo)}`);
}

function asignarTodasHuerfanasANuevaCaja() {
  if (!APP_DATA.orphanPhotos.length) return;
  const primera = APP_DATA.orphanPhotos[0];
  const nueva = crearTarjetaNueva({
    lat: primera.lat,
    lng: primera.lng,
    gpsAcc: primera.gpsAcc ?? null,
    separadaManual: true
  });
  APP_DATA.orphanPhotos.forEach(f => {
    f.ancladaEnCardId = nueva.id;
    f.movidaManual = true;
    f.importadaLote = false;
    nueva.fotos.push(f);
  });
  APP_DATA.orphanPhotos = [];
  completarGpsYPuebloDeCard(nueva, primera);
  APP_DATA.cards.unshift(nueva);
  expandirYEnfocarTarjeta(nueva.id);
  resetearScrollVista("vistaCajas");
  guardarSesionYRender();
}

async function descartarHuerfana(fotoId) {
  const f = APP_DATA.orphanPhotos.find(x => x.id === fotoId);
  if (f) {
    liberarPreviewTempFoto(f);
    eliminarRawBlobDeFoto(f);
  }
  APP_DATA.orphanPhotos = APP_DATA.orphanPhotos.filter(x => x.id !== fotoId);
  await guardarSesionYRender();
  if (APP_DATA.cards.length === 0 && APP_DATA.orphanPhotos.length === 0) {
    programarAyudaVaciaCajas(true);
  }
}

async function descartarTodasHuerfanas() {
  APP_DATA.orphanPhotos.forEach(f => {
    liberarPreviewTempFoto(f);
    eliminarRawBlobDeFoto(f);
  });
  APP_DATA.orphanPhotos = [];
  await guardarSesionYRender();
  if (APP_DATA.cards.length === 0 && APP_DATA.orphanPhotos.length === 0) {
    programarAyudaVaciaCajas(true);
  }
}

// ==================== SELECCIÓN DE PUEBLOS ====================
window.onPuebloSeleccionado = function (contexto, provincia, pueblo) {
  if (contexto === "ESTADO_RED") {
    APP_DATA.listado.pueblo = pueblo;
    APP_DATA.listado.provincia = provincia;
    APP_DATA.listado.puebloElegidoManual = true;
    APP_DATA.listado.autoNodoAplicado = true;
    APP_DATA.listado.entradoPorGps = false;
    APP_DATA.listado.nivel = "ROOT";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.expandidoCodigo = null;
    APP_DATA.listado.busqueda = "";
    APP_DATA.listado.limiteBusqueda = 60;
    APP_DATA.listado.animDir = "back";
    const inp = document.getElementById("inputBuscarListado");
    if (inp) inp.value = "";
    localStorage.setItem("ftth_last_pueblo", pueblo);
    localStorage.setItem("ftth_last_prov", provincia);
    actualizarEtiquetaPuebloListado();
    resetearScrollVista("vistaListado");
    cargarRegistroDrivePueblo(false);
    return;
  }

  if (contexto === "MASIVO_SIN_GPS") {
    let n = 0;
    APP_DATA.cards.forEach(c => {
      if (!c.pueblo) {
        c.pueblo = pueblo;
        c.provincia = provincia;
        c.prefijoRA = obtenerPrefijoDePueblo(pueblo);
        evaluarCruceDxfDeTarjeta(c);
        if (c.codigo) {
          programarConsultaDriveCard(c, 150);
          verificarDuplicadosDHashEnCard(c);
        }
        n++;
      }
    });
    fusionarTarjetasSiCorresponde("MASIVO");
    guardarSesionYRender();
    mostrarToast(`${pueblo} aplicado a ${plural(n, "caja", "cajas")}`);
    return;
  }

  if (contexto === "MODAL_MOVER" && APP_DATA.moverModalCtx) {
    APP_DATA.moverModalCtx.puebloDestino = pueblo;
    APP_DATA.moverModalCtx.provinciaDestino = provincia;
    APP_DATA.moverModalCtx.prefijoRA = obtenerPrefijoDePueblo(pueblo);
    document.getElementById("txtMoverPueblo").textContent = `${pueblo} (${provincia})`;
    renderizarControlesModalMover();
    return;
  }

  if (String(contexto).startsWith("CARD:")) {
    const cid = contexto.slice(5);
    const card = buscarTarjetaPorId(cid);
    if (card) {
      card.pueblo = pueblo;
      card.provincia = provincia;
      card.prefijoRA = obtenerPrefijoDePueblo(pueblo);
      evaluarCruceDxfDeTarjeta(card);
      fusionarTarjetasSiCorresponde(card.id);
      if (card.codigo) {
        programarConsultaDriveCard(card, 120);
        verificarDuplicadosDHashEnCard(card);
      }
      guardarSesionYRender();
    }
  }
};

// ============================================================================
// FTTH STUDIO PRO v5.6.4 — APP.JS (PARTE 4 DE 4 — FINAL)
// Continuación directa de app.js (pegar inmediatamente debajo de Parte 3/4)
// Confirmar subida compacto, subida APK/Web (dHash), Copias/Vaciar,
// Listado con carga post-DOM (concurrencia 3, cancelación, timeout 15s, IDB) y Drive
// ============================================================================

const _expFotosRecienCache = new Map();
let _fotosDriveModalGen = 0;

// ==================== MODAL CONFIRMAR SUBIDA (COMPACTO + SWIPE COMPARADOR) ====================
function construirVistaRealFoto(card, foto) {
  return extraerVistaBaseLocal(foto?.vista || "Cerrada");
}

function abrirConfirmacionSubida(targetCardId = null) {
  if (APP_DATA.subiendo) {
    mostrarToast("Ya hay una subida en curso...");
    return;
  }

  const fuente = targetCardId
    ? [buscarTarjetaPorId(targetCardId)].filter(Boolean)
    : APP_DATA.cards;
  const tarjetasConFotos = fuente.filter(c => c.fotos.some(f => !f.cargando));
  if (!tarjetasConFotos.length) return;

  const bloqueadaPorSemaforo = tarjetasConFotos.find(c => {
    const k = obtenerClaveElementoCard(c);
    return k && APP_DATA.subiendoClaves.has(k);
  });
  if (bloqueadaPorSemaforo) {
    mostrarToast(`⏳ ${formatearTituloElemento(bloqueadaPorSemaforo.tipo, bloqueadaPorSemaforo.codigo)} ya se está subiendo`, 3200);
    return;
  }

  APP_DATA.confirmacionPendiente = {
    targetCardId: targetCardId || null,
    tarjetas: tarjetasConFotos,
    decisionesDup: {}
  };

  if (navigator.onLine && FTTH_STATE.pin) {
    tarjetasConFotos.forEach(c => {
      if (c.pueblo && c.codigo && !obtenerInfoDriveCaja(c.pueblo, c.codigo)) {
        consultarCajaDriveInmediata(c.provincia || obtenerProvinciaDePueblo(c.pueblo), c.pueblo, c.codigo, false);
      } else if (c.pueblo && c.codigo) {
        verificarDuplicadosDHashEnCard(c);
      }
    });
  }

  renderContenidoConfirmacionSubida();
  abrirModalResetScroll("confirmarSubidaModal");
}

function setModoDuplicadoSubida(dupKey, modo) {
  if (!APP_DATA.confirmacionPendiente) return;
  APP_DATA.confirmacionPendiente.decisionesDup[dupKey] = modo;
  renderContenidoConfirmacionSubida();
}

function renderContenidoConfirmacionSubida() {
  if (!APP_DATA.confirmacionPendiente) return;
  const { tarjetas, decisionesDup } = APP_DATA.confirmacionPendiente;
  const faltanPueblo = tarjetas.filter(c => !c.pueblo);
  const faltanCodigo = tarjetas.filter(c => !c.codigo);
  const hayPreparando = tarjetas.some(c => c.fotos.some(f => f.cargando));
  const titEl = document.getElementById("tituloConfirmarSubida");
  const listaEl = document.getElementById("listaConfirmarSubida");
  const avisoBloq = document.getElementById("avisoBloqueoSubida");
  const btnOk = document.getElementById("btnEjecutarSubidaConfirmada");

  let totalASubir = 0;
  let totalOmitidas = 0;
  let dupSinResolver = 0;
  let cajasIncompletas = 0;
  let cajasComprobandoDrive = 0;
  let cajasSinCheckOffline = 0;

  listaEl.innerHTML = "";

  tarjetas.forEach(c => {
    const fotosListas = c.fotos.filter(f => !f.cargando);
    const prog = evaluarProgresoLocalTarjeta(c);
    if (!prog.completo) cajasIncompletas++;

    const ck = (c.pueblo && c.codigo) ? claveCajaDrive(c.pueblo, c.codigo) : "";
    const driveInfo = (c.pueblo && c.codigo) ? obtenerInfoDriveCaja(c.pueblo, c.codigo) : null;
    if (c.pueblo && c.codigo && !driveInfo) {
      if (navigator.onLine) {
        if (APP_DATA.driveCajaInFlight.has(ck)) cajasComprobandoDrive++;
      } else {
        cajasSinCheckOffline++;
      }
    }

    const box = document.createElement("div");
    box.className = "confirm-list-item";

    const iconoHtml = construirIconoDiseno3Html(c.tipo, prog, { small: true });
    const codTxt = c.codigo ? escapeHtml(formatearTituloElemento(c.tipo, c.codigo)) : "Sin código";
    const puebloTxt = c.pueblo ? escapeHtml(c.pueblo) : "Sin pueblo";

    const ordenVistas = ["Abierta", "Cerrada", "Potencia", "Panorámica"];
    const gruposVista = new Map();
    fotosListas.forEach(f => {
      const vr = construirVistaRealFoto(c, f);
      if (!gruposVista.has(vr)) gruposVista.set(vr, []);
      gruposVista.get(vr).push(f);
    });

    const vistasOrdenadas = Array.from(gruposVista.keys()).sort((a, b) => {
      const ia = ordenVistas.indexOf(a);
      const ib = ordenVistas.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const resumenPartes = [];
    const dupBlocksHtml = [];
    let fotosCardASubir = 0;

    vistasOrdenadas.forEach(vistaReal => {
      const fotosGrupo = gruposVista.get(vistaReal) || [];
      const dupInfo = driveInfo && driveInfo.vistas && Array.isArray(driveInfo.vistas[vistaReal]) && driveInfo.vistas[vistaReal].length > 0
        ? { count: driveInfo.vistas[vistaReal].length, primero: driveInfo.vistas[vistaReal][0] }
        : null;

      const labelAgrupado = n => (n > 1 ? `${vistaReal} ×${n}` : vistaReal);

      if (dupInfo) {
        const todasResueltasEnThumb = fotosGrupo.every(f => f.driveDecision === "sustituir" || f.driveDecision === "mantener");
        if (todasResueltasEnThumb) {
          totalASubir += fotosGrupo.length;
          fotosCardASubir += fotosGrupo.length;
          resumenPartes.push(labelAgrupado(fotosGrupo.length));
        } else {
          const dupKey = `${c.id}|${vistaReal}`;
          if (!decisionesDup[dupKey] && fotosGrupo.every(f => f.esExtraMismaVista)) {
            decisionesDup[dupKey] = "mantener";
          }
          const dec = decisionesDup[dupKey] || "";
          if (!dec) dupSinResolver++;
          if (dec === "omitir") {
            totalOmitidas += fotosGrupo.length;
          } else if (dec) {
            totalASubir += fotosGrupo.length;
            fotosCardASubir += fotosGrupo.length;
          }

          if (dec !== "omitir") {
            resumenPartes.push(labelAgrupado(fotosGrupo.length));
          }

          const algunaMisma = fotosGrupo.some(f => {
            const ev = evaluarTipoDuplicadoDrive(c, f);
            return Boolean(ev && ev.esMismaFoto);
          });
          const txtDup = algunaMisma
            ? `🔁 Idéntica · ${vistaReal}`
            : `☁️ Ya en Drive · ${vistaReal}`;

          const compararBtn = `<button type="button" class="btn-ui-secondary btn-ui-xs shrink-0" onclick="abrirComparadorSubida('${c.id}', '${escapeJsAttr(vistaReal)}')">👁️ Comparar</button>`;
          const sigLibre = dupInfo.count + 1;
          const txtPasar = fotosGrupo.length > 1 ? `Pasar a ${sigLibre}ª+` : `Pasar a ${sigLibre}ª`;

          dupBlocksHtml.push(`
            <div class="dup-box${algunaMisma ? " is-same" : ""}">
              <div class="dup-row-top">
                <span class="${algunaMisma ? "ds-red-soft" : "ds-amber-soft"} font-semibold truncate">${escapeHtml(txtDup)}</span>
                ${compararBtn}
              </div>
              <div class="grid grid-cols-3 gap-1.5">
                <button type="button" class="btn-ui-secondary btn-ui-xs btn-block ${dec === "sustituir" ? "is-selected" : ""}" onclick="setModoDuplicadoSubida('${escapeJsAttr(dupKey)}', 'sustituir')">Sustituir</button>
                <button type="button" class="btn-ui-secondary btn-ui-xs btn-block ${dec === "mantener" ? "is-selected" : ""}" onclick="setModoDuplicadoSubida('${escapeJsAttr(dupKey)}', 'mantener')">${escapeHtml(txtPasar)}</button>
                <button type="button" class="btn-ui-secondary btn-ui-xs btn-block ${dec === "omitir" ? "is-selected" : ""}" onclick="setModoDuplicadoSubida('${escapeJsAttr(dupKey)}', 'omitir')">Omitir</button>
              </div>
            </div>
          `);
        }
      } else {
        totalASubir += fotosGrupo.length;
        fotosCardASubir += fotosGrupo.length;
        resumenPartes.push(labelAgrupado(fotosGrupo.length));
      }
    });

    const resumenLinea = resumenPartes.length > 0
      ? `${resumenPartes.join(" · ")} (${plural(fotosCardASubir > 0 ? fotosCardASubir : fotosListas.length, "foto", "fotos")})`
      : "Omitidas (se descartarán)";

    const missHtml = !prog.completo && prog.faltan.length > 0
      ? `<div class="confirm-miss-note">Falta: ${escapeHtml(prog.faltan.join(", "))}</div>`
      : "";

    box.innerHTML = `
      <div class="confirm-list-head">
        <div class="confirm-list-id">
          ${iconoHtml}
          <span class="confirm-list-code${c.codigo ? "" : " is-err"}">${codTxt}</span>
          <span class="confirm-list-sep">·</span>
          <span class="confirm-list-pueblo${c.pueblo ? "" : " is-err"}">${puebloTxt}</span>
        </div>
      </div>
      <div class="confirm-views-summary">${escapeHtml(resumenLinea)}</div>
      ${missHtml}
      ${dupBlocksHtml.join("")}
    `;
    listaEl.appendChild(box);
  });

  if (titEl) {
    if (cajasIncompletas > 0) {
      titEl.classList.add("is-warn");
      titEl.textContent = `⚠️ ${plural(cajasIncompletas, "caja", "cajas")} sin todas las vistas`;
    } else {
      titEl.classList.remove("is-warn");
      titEl.textContent = "☁️ Confirmar subida";
    }
  }

  if (faltanCodigo.length === 0 && faltanPueblo.length === 0) {
    if (cajasComprobandoDrive > 0 && navigator.onLine) {
      const nota = document.createElement("div");
      nota.className = "info-plain-text is-accent px-1";
      nota.textContent = "⏳ Comprobando Drive...";
      listaEl.appendChild(nota);
    } else if (!navigator.onLine && cajasSinCheckOffline > 0) {
      const nota = document.createElement("div");
      nota.className = "info-plain-text is-warn px-1";
      nota.textContent = "Sin red: se conservarán las fotos previas.";
      listaEl.appendChild(nota);
    }
  }

  btnOk.className = "btn-ui-primary btn-block btn-lg";

  if (hayPreparando) {
    avisoBloq.textContent = "⏳ Espera a que terminen de prepararse las fotos.";
    avisoBloq.style.display = "block";
    btnOk.disabled = true;
    btnOk.textContent = "⏳ Preparando...";
  } else if (faltanCodigo.length > 0 || faltanPueblo.length > 0) {
    const msgs = [];
    if (faltanCodigo.length > 0) msgs.push(`${plural(faltanCodigo.length, "caja", "cajas")} sin código`);
    if (faltanPueblo.length > 0) msgs.push(`${plural(faltanPueblo.length, "caja", "cajas")} sin pueblo`);
    avisoBloq.textContent = `⚠️ Falta: ${msgs.join(" y ")}.`;
    avisoBloq.style.display = "block";
    btnOk.disabled = true;
    btnOk.textContent = "Faltan datos";
  } else if (dupSinResolver > 0) {
    avisoBloq.style.display = "none";
    btnOk.disabled = true;
    btnOk.textContent = `Resuelve ${plural(dupSinResolver, "conflicto", "conflictos")}`;
  } else if (totalASubir === 0 && totalOmitidas > 0) {
    avisoBloq.style.display = "none";
    btnOk.className = "btn-ui-danger btn-block btn-lg";
    btnOk.disabled = false;
    btnOk.textContent = "🗑️ Descartar omitidas";
  } else if (totalASubir === 0) {
    avisoBloq.style.display = "none";
    btnOk.disabled = true;
    btnOk.textContent = "Nada que subir";
  } else {
    avisoBloq.style.display = "none";
    btnOk.disabled = false;
    btnOk.textContent = `☁️ Subir ${plural(totalASubir, "foto", "fotos")}`;
  }
}

async function ejecutarSubidaConfirmada() {
  if (!APP_DATA.confirmacionPendiente || APP_DATA.subiendo) return;
  document.getElementById("confirmarSubidaModal").style.display = "none";

  const { tarjetas, decisionesDup } = APP_DATA.confirmacionPendiente;
  const cola = [];
  const omitidas = [];

  for (const c of tarjetas) {
    const fotosListas = c.fotos.filter(f => !f.cargando);
    const driveInfo = (c.pueblo && c.codigo) ? obtenerInfoDriveCaja(c.pueblo, c.codigo) : null;
    const fueComprobado = Boolean(driveInfo);

    const gruposPorVista = new Map();
    fotosListas.forEach(f => {
      const vr = construirVistaRealFoto(c, f);
      if (!gruposPorVista.has(vr)) gruposPorVista.set(vr, []);
      gruposPorVista.get(vr).push(f);
    });

    invalidarCacheDriveCaja(c.pueblo, c.codigo);

    for (const [vistaReal, fotosGrupo] of gruposPorVista.entries()) {
      if (!esElementoConPotencia(c.tipo) && vistaReal === "Potencia") continue;

      const dupKey = `${c.id}|${vistaReal}`;
      const decGrupo = decisionesDup[dupKey] || "";
      if (decGrupo === "omitir") {
        fotosGrupo.forEach(f => omitidas.push({ cardId: c.id, fotoId: f.id }));
        continue;
      }

      const existentesDrive = (driveInfo && driveInfo.vistas && Array.isArray(driveInfo.vistas[vistaReal]))
        ? driveInfo.vistas[vistaReal]
        : [];
      const cloudCount = (c.cloudFotos || []).filter(cf => extraerVistaBaseLocal(cf.vista || cf.nombre) === vistaReal).length;
      const baseExistentes = Math.max(existentesDrive.length, cloudCount);

      for (let idx = 0; idx < fotosGrupo.length; idx++) {
        const f = fotosGrupo[idx];
        const blobFinalId = await asegurarBlobFinalParaSubida(f);
        const decFoto = f.driveDecision || decGrupo;

        let vistaEnvio = vistaReal;
        let modoFinal = "mantener";

        if (!fueComprobado && !decFoto) {
          modoFinal = "mantener";
          vistaEnvio = fotosGrupo.length >= 2 ? `${vistaReal} ${idx + 1}` : vistaReal;
        } else if (decFoto === "mantener") {
          modoFinal = "mantener";
          const targetNum = f.driveTargetNum >= 2 ? f.driveTargetNum : (baseExistentes + idx + 1);
          vistaEnvio = (baseExistentes + fotosGrupo.length) >= 2 ? `${vistaReal} ${targetNum}` : vistaReal;
        } else if (decFoto === "sustituir") {
          modoFinal = idx === 0 ? "sustituir" : "mantener";
          vistaEnvio = fotosGrupo.length >= 2 ? `${vistaReal} ${idx + 1}` : vistaReal;
        } else if (fotosGrupo.length >= 2) {
          modoFinal = idx === 0 ? "sustituir" : "mantener";
          vistaEnvio = `${vistaReal} ${idx + 1}`;
        } else {
          modoFinal = "sustituir";
          vistaEnvio = vistaReal;
        }

        cola.push({
          cardId: c.id,
          fotoId: f.id,
          clientUploadId: f.clientUploadId || generarUid("up"),
          blobId: blobFinalId || f.blobId || "",
          sourceCloudFileId: f.sourceCloudFileId || "",
          provincia: c.provincia || obtenerProvinciaDePueblo(c.pueblo),
          pueblo: c.pueblo,
          codigo: c.codigo,
          tipo: c.tipo,
          vista: vistaEnvio,
          vistaBase: vistaReal,
          modoDuplicado: modoFinal,
          dHash: f.dHash || "",
          fileSize: Number(f.fileSize || 0),
          dateMs: Number(f.dateMs || 0),
          fileName: f.fileName || "",
          lat: f.lat ?? c.lat,
          lng: f.lng ?? c.lng
        });
      }
    }
  }

  const limpiarOmitidas = () => {
    omitidas.forEach(om => {
      const card = buscarTarjetaPorId(om.cardId);
      if (card) {
        const fTarget = card.fotos.find(f => f.id === om.fotoId);
        if (fTarget) {
          liberarPreviewTempFoto(fTarget);
          eliminarRawBlobDeFoto(fTarget);
        }
        card.fotos = card.fotos.filter(f => f.id !== om.fotoId);
        if (card.fotos.length === 0 && !(card.cloudFotos && card.cloudFotos.length > 0)) {
          eliminarTarjetaPorId(card.id);
        }
      }
    });
  };

  if (cola.length === 0 && omitidas.length > 0) {
    limpiarOmitidas();
    await guardarSesionYRender();
    mostrarToast(`🗑️ ${plural(omitidas.length, "foto omitida descartada", "fotos omitidas descartadas")}`, 2400);
    return;
  }

  if (tieneSubidaNativaV4()) {
    await delegarColaAServicioNativoV4(cola, limpiarOmitidas);
    return;
  }

  await procesarColaDeSubida(cola, false, limpiarOmitidas);
}

// ==================== SUBIDA BLINDADA APK v5.5 / WEB (SOPORTE dHash + makeCopy ☁️) ====================
function tieneSubidaNativaV4() {
  return Boolean(window.AndroidFTTH && typeof window.AndroidFTTH.enqueueUpload === "function");
}

function sincronizarEstadoColaNativa() {
  if (!tieneSubidaNativaV4() || typeof window.AndroidFTTH.getUploadQueueState !== "function") return;
  try {
    const raw = window.AndroidFTTH.getUploadQueueState();
    const st = typeof raw === "string" ? JSON.parse(raw) : raw;
    aplicarEstadoColaNativaUI(st);
  } catch (_) {}
}

window.onAndroidUploadProgress = function (payloadJson) {
  try {
    const st = typeof payloadJson === "string" ? JSON.parse(payloadJson) : payloadJson;
    aplicarEstadoColaNativaUI(st);
  } catch (_) {}
};

window.onAndroidUploadComplete = async function (payloadJson) {
  try {
    const data = typeof payloadJson === "string" ? JSON.parse(payloadJson) : payloadJson;
    if (data && data.pueblo && data.codigo && data.elementoActualizado) {
      invalidarCacheDriveCaja(data.pueblo, data.codigo);
      await actualizarCacheLocalElementoDrive(data.pueblo, data.codigo, data.elementoActualizado);
      if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
      if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
      const cardMatch = todasLasTarjetas().find(c => c.pueblo === data.pueblo && c.codigo === data.codigo);
      if (cardMatch && data.elementoActualizado.folderId) {
        cardMatch.folderId = data.elementoActualizado.folderId;
        cardMatch.folderUrl = data.elementoActualizado.folderUrl || "";
        cargarFotosNubeEnTarjeta(cardMatch);
      }
    }
    sincronizarEstadoColaNativa();
  } catch (_) {}
};

function aplicarEstadoColaNativaUI(st) {
  if (!st) return;
  const banner = document.getElementById("bannerColaOffline");
  const txt = document.getElementById("textoColaOffline");
  const btn = document.getElementById("btnReintentarColaOffline");
  if (!banner || !txt) return;

  const pend = Number(st.pending || 0);
  const fail = Number(st.failed || 0);
  const running = Boolean(st.running);

  if (running && pend > 0) {
    banner.style.display = "flex";
    txt.textContent = `☁️ Subiendo (${plural(pend, "restante", "restantes")})...`;
    if (btn) btn.style.display = "none";
  } else if (pend + fail > 0) {
    banner.style.display = "flex";
    txt.textContent = `📡 Pendientes sin red (${plural(pend + fail, "foto", "fotos")})`;
    if (btn) btn.style.display = "inline-flex";
  } else {
    banner.style.display = "none";
  }
}

async function obtenerBase64CacheDriveSinPrefijo(fileId) {
  if (!fileId) return "";
  let raw = APP_DATA.driveThumbUrls.get(fileId) || "";
  if (!raw && typeof idbGetDriveThumbLRU === "function") {
    raw = await idbGetDriveThumbLRU(fileId);
  }
  if (!raw) return "";
  return String(raw).replace(/^data:[^;]+;base64,/, "").trim();
}

function adquirirSemaforoClaves(colaItems) {
  const bloqueadas = [];
  colaItems.forEach(it => {
    if (it.pueblo && it.codigo) {
      const k = `${normTexto(it.pueblo)}|${String(it.codigo).trim().toUpperCase()}`;
      if (!APP_DATA.subiendoClaves.has(k)) {
        APP_DATA.subiendoClaves.add(k);
        bloqueadas.push(k);
      }
    }
  });
  return bloqueadas;
}

function liberarSemaforoClaves(claves) {
  claves.forEach(k => APP_DATA.subiendoClaves.delete(k));
}

async function delegarColaAServicioNativoV4(colaItems, onDoneExtra) {
  if (!colaItems.length) {
    if (typeof onDoneExtra === "function") onDoneExtra();
    await guardarSesionYRender();
    return;
  }
  APP_DATA.subiendo = true;
  const clavesLock = adquirirSemaforoClaves(colaItems);
  let encoladas = 0;
  let copiadasEnDrive = 0;
  let sinDatosCloud = 0;

  try {
    for (const item of colaItems) {
      let b64 = "";

      if (item.blobId) {
        b64 = await idbGetImageBase64(item.blobId);
      } else if (item.sourceCloudFileId) {
        if (navigator.onLine) {
          try {
            const res = await apiPost({
              action: "subirFotoIndividual",
              clientUploadId: item.clientUploadId,
              provincia: item.provincia,
              pueblo: item.pueblo,
              codigo: item.codigo,
              vista: item.vista,
              modoDuplicado: item.modoDuplicado,
              dHash: item.dHash || "",
              lat: item.lat,
              lng: item.lng,
              sourceFileId: item.sourceCloudFileId,
              base64: ""
            }, 35000);

            if (res && res.ok) {
              copiadasEnDrive++;
              if (res.fileId && (res.dHash || item.dHash)) {
                const hFinal = res.dHash || item.dHash;
                APP_DATA.driveDHashCache.set(res.fileId, hFinal);
                idbSetDriveDHash(res.fileId, hFinal).catch(() => {});
              }
              if (res.elementoActualizado) {
                await actualizarCacheLocalElementoDrive(item.pueblo, res.codigo || item.codigo, res.elementoActualizado);
              }
              const card = buscarTarjetaPorId(item.cardId);
              if (card) {
                card.fotos = card.fotos.filter(f => f.id !== item.fotoId);
                if (card.fotos.length === 0) eliminarTarjetaPorId(card.id);
              }
              continue;
            }
          } catch (_) {}
        }

        b64 = await obtenerBase64CacheDriveSinPrefijo(item.sourceCloudFileId);
        if (!b64) {
          sinDatosCloud++;
          continue;
        }
      }

      if (!b64) continue;

      const payload = JSON.stringify({
        execUrl: getExecUrl(),
        pin: FTTH_STATE.pin,
        clientUploadId: item.clientUploadId,
        provincia: item.provincia,
        pueblo: item.pueblo,
        codigo: item.codigo,
        tipo: item.tipo,
        vista: item.vista,
        modoDuplicado: item.modoDuplicado,
        lat: item.lat,
        lng: item.lng,
        base64: b64
      });
      const ok = window.AndroidFTTH.enqueueUpload(payload);
      if (ok) {
        encoladas++;
        idbGuardarFirmaUploadReciente(item.pueblo, item.codigo, item.vistaBase || item.vista, {
          fileSize: item.fileSize,
          dateMs: item.dateMs,
          fileName: item.fileName,
          dHash: item.dHash
        }).catch(() => {});

        const card = buscarTarjetaPorId(item.cardId);
        if (card) {
          const fRem = card.fotos.find(f => f.id === item.fotoId);
          if (fRem) eliminarRawBlobDeFoto(fRem);
          card.fotos = card.fotos.filter(f => f.id !== item.fotoId);
          if (card.fotos.length === 0) eliminarTarjetaPorId(card.id);
        }
      }
    }

    if (typeof onDoneExtra === "function") onDoneExtra();
    await guardarSesionYRender();
    sincronizarEstadoColaNativa();

    if (copiadasEnDrive > 0) {
      if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
      if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
    }

    if (sinDatosCloud > 0 && encoladas === 0 && copiadasEnDrive === 0) {
      mostrarToast("⚠️ Sin conexión para copiar la foto desde Drive", 3800);
    } else if (encoladas > 0 && copiadasEnDrive > 0) {
      mostrarToast(`✅ ${plural(copiadasEnDrive, "copia", "copias")} en Drive · ☁️ Subiendo ${plural(encoladas, "foto", "fotos")}`, 3400);
    } else if (copiadasEnDrive > 0) {
      mostrarToast(`✅ ${plural(copiadasEnDrive, "foto guardada", "fotos guardadas")} en Drive`, 3000);
    } else if (encoladas > 0) {
      mostrarToast(`☁️ Subiendo ${plural(encoladas, "foto", "fotos")} en segundo plano`);
    }
  } finally {
    liberarSemaforoClaves(clavesLock);
    APP_DATA.subiendo = false;
  }
}

async function procesarColaDeSubida(colaItems, esDesdeOffline, onDoneExtra) {
  if (!colaItems.length) {
    if (typeof onDoneExtra === "function") {
      onDoneExtra();
      await guardarSesionYRender();
    }
    return;
  }
  if (APP_DATA.subiendo) {
    mostrarToast("Subida ya en curso...");
    return;
  }

  APP_DATA.subiendo = true;
  const clavesLock = adquirirSemaforoClaves(colaItems);
  let wakeLock = null;
  const barBox = document.getElementById("barraProgresoSubida");
  const txtProg = document.getElementById("textoProgresoSubida");
  const pctProg = document.getElementById("pctProgresoSubida");
  const fillProg = document.getElementById("fillProgresoSubida");

  const fallidas = [];
  let subidasOk = 0;
  let descartadasSinDatos = 0;
  let primerErrorMsg = "";
  let pinInvalido = false;

  try {
    try {
      if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    } catch (_) {}

    if (barBox) barBox.style.display = "block";

    for (let i = 0; i < colaItems.length; i++) {
      const item = colaItems[i];
      const pct = Math.round((i / colaItems.length) * 100);
      const codVis = formatearCodigoVisible(item.tipo, item.codigo);
      if (txtProg) txtProg.textContent = `Subiendo ${i + 1} de ${colaItems.length} (${codVis} · ${item.vista})...`;
      if (pctProg) pctProg.textContent = `${pct}%`;
      if (fillProg) fillProg.style.width = `${pct}%`;

      try {
        let b64 = "";
        const srcCloudId = String(item.sourceCloudFileId || "").trim();

        if (item.blobId) {
          b64 = await idbGetImageBase64(item.blobId);
        } else if (srcCloudId) {
          b64 = await obtenerBase64CacheDriveSinPrefijo(srcCloudId);
        }

        if (!srcCloudId && (!b64 || b64.length < 100)) {
          descartadasSinDatos++;
          if (!esDesdeOffline) {
            const cardMiss = buscarTarjetaPorId(item.cardId);
            if (cardMiss) {
              cardMiss.fotos = cardMiss.fotos.filter(f => f.id !== item.fotoId);
              if (cardMiss.fotos.length === 0) eliminarTarjetaPorId(cardMiss.id);
            }
          }
          continue;
        }

        const res = await apiPost({
          action: "subirFotoIndividual",
          clientUploadId: item.clientUploadId,
          provincia: item.provincia,
          pueblo: item.pueblo,
          codigo: item.codigo,
          vista: item.vista,
          modoDuplicado: item.modoDuplicado,
          dHash: item.dHash || "",
          lat: item.lat,
          lng: item.lng,
          sourceFileId: srcCloudId,
          base64: srcCloudId ? "" : b64
        }, 60000);

        if (!res || !res.ok) {
          throw new Error(res?.error || res?.mensaje || "Respuesta inválida del servidor");
        }

        subidasOk++;

        if (res.fileId && (res.dHash || item.dHash)) {
          const hFinal = res.dHash || item.dHash;
          APP_DATA.driveDHashCache.set(res.fileId, hFinal);
          idbSetDriveDHash(res.fileId, hFinal).catch(() => {});
        }
        idbGuardarFirmaUploadReciente(item.pueblo, res.codigo || item.codigo, item.vistaBase || item.vista, {
          fileSize: item.fileSize,
          dateMs: item.dateMs,
          fileName: item.fileName,
          dHash: res.dHash || item.dHash
        }).catch(() => {});

        if (res.elementoActualizado) {
          await actualizarCacheLocalElementoDrive(item.pueblo, res.codigo, res.elementoActualizado);
        }

        if (!esDesdeOffline) {
          const card = buscarTarjetaPorId(item.cardId);
          if (card) {
            const fRem = card.fotos.find(f => f.id === item.fotoId);
            if (fRem) eliminarRawBlobDeFoto(fRem);
            card.fotos = card.fotos.filter(f => f.id !== item.fotoId);
            if (card.fotos.length === 0) eliminarTarjetaPorId(card.id);
          }
        }
      } catch (err) {
        const msgErr = (err && err.message) ? String(err.message) : "Error de red";
        if (!primerErrorMsg) primerErrorMsg = msgErr;
        fallidas.push(item);

        if (msgErr === "PIN_INVALIDO") {
          pinInvalido = true;
          for (let r = i + 1; r < colaItems.length; r++) fallidas.push(colaItems[r]);
          break;
        }
      }
    }

    if (fillProg) fillProg.style.width = "100%";
    if (pctProg) pctProg.textContent = "100%";

    if (esDesdeOffline) {
      APP_DATA.colaOffline = fallidas;
    } else if (fallidas.length > 0) {
      const idsFallidos = new Set(fallidas.map(x => x.fotoId));
      todasLasTarjetas().forEach(c => {
        c.fotos = c.fotos.filter(f => !idsFallidos.has(f.id));
      });
      APP_DATA.cards = APP_DATA.cards.filter(c => c.fotos.length > 0);
      Array.from(APP_DATA.expandedCardIds).forEach(id => {
        if (!buscarTarjetaPorId(id)) APP_DATA.expandedCardIds.delete(id);
      });
      if (APP_DATA.focusedCardId && !APP_DATA.expandedCardIds.has(APP_DATA.focusedCardId)) {
        const primeraExp = APP_DATA.cards.find(c => APP_DATA.expandedCardIds.has(c.id));
        APP_DATA.focusedCardId = primeraExp ? primeraExp.id : null;
      }
      APP_DATA.colaOffline = [...APP_DATA.colaOffline, ...fallidas];
    }

    if (typeof onDoneExtra === "function") onDoneExtra();

    await idbSet("meta", "cola_offline", APP_DATA.colaOffline);
    actualizarBannerColaOffline(primerErrorMsg);

    await guardarSesionYRender();
    if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
    if (FTTH_STATE.tabActual === "listado") renderListadoExcel();

    if (pinInvalido) {
      mostrarToast("⚠️ PIN inválido · Inicia sesión de nuevo", 4500);
      cerrarSesionPin();
    } else if (descartadasSinDatos > 0 && subidasOk === 0 && fallidas.length === 0) {
      mostrarToast(`⚠️ ${plural(descartadasSinDatos, "foto expirada", "fotos expiradas")} en caché; añádelas de nuevo`, 4800);
    } else if (fallidas.length === 0) {
      const suf = descartadasSinDatos > 0 ? ` (${descartadasSinDatos} sin datos en caché)` : "";
      mostrarToast(`✅ ${plural(subidasOk, "foto subida", "fotos subidas")}${suf}`, 3200);
    } else {
      const detalle = primerErrorMsg ? ` · ${primerErrorMsg.slice(0, 68)}` : "";
      mostrarToast(`⚠️ ${plural(fallidas.length, "pendiente", "pendientes")}${detalle}`, 4800);
    }
  } finally {
    setTimeout(() => { if (barBox) barBox.style.display = "none"; }, 1800);
    if (wakeLock) try { await wakeLock.release(); } catch (_) {}
    liberarSemaforoClaves(clavesLock);
    APP_DATA.subiendo = false;
  }
}

async function reintentarSubidaPendienteOffline() {
  if (tieneSubidaNativaV4()) {
    try {
      window.AndroidFTTH.retryPendingUploads();
      mostrarToast("Reintentando subida...");
    } catch (_) {}
    return;
  }
  if (!APP_DATA.colaOffline.length) {
    actualizarBannerColaOffline("");
    return;
  }
  if (APP_DATA.subiendo) {
    mostrarToast("Subida ya en curso...");
    return;
  }
  const copia = [...APP_DATA.colaOffline];
  await procesarColaDeSubida(copia, true);
}

async function cargarColaOfflineLocal() {
  const c = await idbGet("meta", "cola_offline");
  APP_DATA.colaOffline = Array.isArray(c) ? c : [];
  actualizarBannerColaOffline("");
}

function actualizarBannerColaOffline(motivoError = "") {
  if (tieneSubidaNativaV4()) return;
  const banner = document.getElementById("bannerColaOffline");
  const txt = document.getElementById("textoColaOffline");
  const btn = document.getElementById("btnReintentarColaOffline");
  if (!banner) return;
  if (APP_DATA.colaOffline.length > 0) {
    banner.style.display = "flex";
    const errCorto = motivoError ? ` · ${motivoError.slice(0, 42)}` : "";
    if (txt) txt.textContent = `📡 ${plural(APP_DATA.colaOffline.length, "pendiente", "pendientes")}${errCorto}`;
    if (btn) btn.style.display = "inline-flex";
  } else {
    banner.style.display = "none";
  }
}

function sonEstadosDriveLocalIguales(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (Boolean(a.completo) !== Boolean(b.completo)) return false;
  if (Number(a.hechas || 0) !== Number(b.hechas || 0)) return false;
  if (Number(a.total || 0) !== Number(b.total || 0)) return false;
  if (String(a.folderId || "") !== String(b.folderId || "")) return false;
  const aa = Array.isArray(a.archivos) ? a.archivos : [];
  const bb = Array.isArray(b.archivos) ? b.archivos : [];
  if (aa.length !== bb.length) return false;
  for (let i = 0; i < aa.length; i++) {
    if (aa[i] !== bb[i]) return false;
  }
  return true;
}

async function actualizarCacheLocalElementoDrive(pueblo, codigo, estadoElem) {
  if (!pueblo || !codigo) return false;
  if (!FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
    const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
    FTTH_STATE.registrosDrivePorPueblo[pueblo] = (cached && cached.schemaVersion === INDEX_SCHEMA_VERSION)
      ? cached
      : { pueblo, schemaVersion: INDEX_SCHEMA_VERSION, elementos: {}, coordenadas: {} };
  }
  const reg = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  if (!reg.elementos) reg.elementos = {};
  const prev = reg.elementos[codigo] || null;
  const next = estadoElem || null;
  if (sonEstadosDriveLocalIguales(prev, next)) return false;

  if (next) reg.elementos[codigo] = next;
  else delete reg.elementos[codigo];
  await idbSet("meta", "drive_reg_" + normTexto(pueblo), reg);
  return true;
}

// ==================== PERSISTENCIA SESIÓN v56, COPIAS (0) Y ↺ VACIAR HONESTO ====================
function serializarFotoUnica(f) {
  const { ocrBase64Temp, previewUrlTemp, rescateActivo, dbmLeyendo, ...cleanFoto } = f;
  return cleanFoto;
}

function serializarTarjetaUnica(c) {
  if (!c) return null;
  const { _codigoPrevioReleer, _esSecuenciaSinExifDeEsteLote, _vibradoIncidencia, cloudCargando, alertaMalRotulada, ...cleanCard } = c;
  return {
    ...cleanCard,
    fotos: (c.fotos || []).filter(f => !f.cargando).map(serializarFotoUnica)
  };
}

function programarLimpiezaBlobsDebounced() {
  clearTimeout(APP_DATA.blobCleanupTimer);
  APP_DATA.blobCleanupTimer = setTimeout(() => {
    limpiarBlobsNoUsados();
  }, 5000);
}

async function guardarSesionLocal() {
  await idbSet("meta", "sesion_actual_v56", {
    cards: APP_DATA.cards.map(serializarTarjetaUnica).filter(Boolean),
    expandedCardIds: Array.from(APP_DATA.expandedCardIds),
    focusedCardId: APP_DATA.focusedCardId || null,
    orphanPhotos: (APP_DATA.orphanPhotos || []).filter(f => !f.cargando).map(serializarFotoUnica)
  });
  programarLimpiezaBlobsDebounced();
}

async function guardarSesionYRender() {
  renderTarjetas();
  await guardarSesionLocal();
}

async function hidratarFotoDesdeIDB(f) {
  if (!f) return null;
  if (f.blobId) {
    const blob = await idbGetImageBlob(f.blobId);
    if (!blob) return null;
    asegurarBlobUrl(f.blobId, blob);
  } else if (f.sourceCloudFileId) {
    if (!APP_DATA.driveThumbUrls.has(f.sourceCloudFileId) && typeof idbGetDriveThumbLRU === "function") {
      const cached = await idbGetDriveThumbLRU(f.sourceCloudFileId);
      if (cached) APP_DATA.driveThumbUrls.set(f.sourceCloudFileId, cached);
    }
  } else {
    return null;
  }
  f.cargando = false;
  delete f.previewUrlTemp;
  delete f.rescateActivo;
  delete f.dbmLeyendo;
  if (!f.gpsFuente) {
    f.gpsFuente = tieneGpsValidoObjeto(f) ? (f.origenCamara ? "CAMARA_VIVO" : "EXIF") : "NONE";
  }
  if (f.ocrEstado === "leyendo") f.ocrEstado = f.ocrCodigo ? "ok" : "pendiente";
  return f;
}

async function hidratarTarjetaDesdeIDB(c) {
  if (!c) return null;
  const fotosValidas = [];
  for (const f of (c.fotos || [])) {
    const hf = await hidratarFotoDesdeIDB(f);
    if (hf) fotosValidas.push(hf);
  }
  c.fotos = fotosValidas;
  if (!Array.isArray(c.cloudFotos)) c.cloudFotos = [];
  if (c.codigo && (c.editadoManual || c.bloqueadaCompletar || fotosValidas.some(f => f.ocrCodigo === c.codigo))) {
    c.identidadFijada = true;
  }
  sanearVistasDeCardSegunTipo(c);
  return (c.fotos.length > 0 || c.cloudFotos.length > 0) ? c : null;
}

async function restaurarSesionLocal() {
  const savedV56 = await idbGet("meta", "sesion_actual_v56");
  if (savedV56 && typeof savedV56 === "object") {
    const cards = [];
    for (const c of (savedV56.cards || [])) {
      const h = await hidratarTarjetaDesdeIDB(c);
      if (h) cards.push(h);
    }
    const huerf = [];
    for (const f of (savedV56.orphanPhotos || [])) {
      const hf = await hidratarFotoDesdeIDB(f);
      if (hf) huerf.push(hf);
    }
    APP_DATA.cards = cards;
    APP_DATA.orphanPhotos = huerf;
    APP_DATA.expandedCardIds = new Set();

    const validIds = new Set(cards.map(c => c.id));
    if (Array.isArray(savedV56.expandedCardIds)) {
      savedV56.expandedCardIds.forEach(id => {
        if (validIds.has(id)) APP_DATA.expandedCardIds.add(id);
      });
    } else if (savedV56.activeCardId && validIds.has(savedV56.activeCardId)) {
      APP_DATA.expandedCardIds.add(savedV56.activeCardId);
    } else if (cards.length > 0) {
      APP_DATA.expandedCardIds.add(cards[0].id);
    }

    if (savedV56.focusedCardId && APP_DATA.expandedCardIds.has(savedV56.focusedCardId)) {
      APP_DATA.focusedCardId = savedV56.focusedCardId;
    } else {
      const primeraExp = cards.find(c => APP_DATA.expandedCardIds.has(c.id));
      APP_DATA.focusedCardId = primeraExp ? primeraExp.id : null;
    }

    todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
    renderTarjetas();
    return;
  }

  const savedV48 = await idbGet("meta", "sesion_actual_v48");
  if (savedV48 && typeof savedV48 === "object") {
    const migradas = [];
    if (savedV48.cajaCard) {
      const hc = await hidratarTarjetaDesdeIDB(savedV48.cajaCard);
      if (hc) migradas.push(hc);
    }
    for (const c of (savedV48.lotesCards || [])) {
      const hl = await hidratarTarjetaDesdeIDB(c);
      if (hl) migradas.push(hl);
    }
    APP_DATA.cards = migradas;
    APP_DATA.expandedCardIds = new Set(migradas[0] ? [migradas[0].id] : []);
    APP_DATA.focusedCardId = migradas[0] ? migradas[0].id : null;
    todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
    await guardarSesionYRender();
    return;
  }

  const savedOld = await idbGet("meta", "sesion_actual");
  if (Array.isArray(savedOld) && savedOld.length > 0) {
    const hidratadas = [];
    for (const c of savedOld) {
      const h = await hidratarTarjetaDesdeIDB(c);
      if (h) hidratadas.push(h);
    }
    APP_DATA.cards = hidratadas;
    APP_DATA.expandedCardIds = new Set(hidratadas[0] ? [hidratadas[0].id] : []);
    APP_DATA.focusedCardId = hidratadas[0] ? hidratadas[0].id : null;
  }
  todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
  renderTarjetas();
}

function actualizarEstadoBotonHistorial() {
  const n = APP_DATA.historial.length;
  const cnt = document.getElementById("contadorHistorial");
  const btn = document.getElementById("btnAbrirHistorial");
  if (cnt) cnt.textContent = String(n);
  if (btn) btn.setAttribute("aria-disabled", n === 0 ? "true" : "false");
}

async function cargarHistorialLocal() {
  const h = await idbGet("meta", "historial_5");
  APP_DATA.historial = Array.isArray(h) ? h : [];
  actualizarEstadoBotonHistorial();
}

async function guardarSnapshotHistorial() {
  const todas = todasLasTarjetas();
  const totalFotos = todas.reduce((a, c) => a + c.fotos.filter(f => !f.cargando).length, 0) + (APP_DATA.orphanPhotos || []).length;
  if (totalFotos === 0) return;

  const snap = {
    id: generarUid("snap"),
    ts: Date.now(),
    resumen: todas.map(c => c.codigo ? formatearCodigoVisible(c.tipo, c.codigo) : "Sin código").slice(0, 4).join(", ") || "Sin identificar",
    totalFotos,
    cards: todas.map(serializarTarjetaUnica).filter(Boolean),
    expandedCardIds: Array.from(APP_DATA.expandedCardIds),
    orphanPhotos: (APP_DATA.orphanPhotos || []).filter(f => !f.cargando).map(serializarFotoUnica)
  };
  APP_DATA.historial.unshift(snap);
  APP_DATA.historial = APP_DATA.historial.slice(0, 5);
  await idbSet("meta", "historial_5", APP_DATA.historial);
  actualizarEstadoBotonHistorial();
}

function abrirModalHistorial() {
  if (!APP_DATA.historial.length) {
    mostrarToast("Sin copias guardadas", 2200);
    return;
  }

  const cont = document.getElementById("listaSnapshotsHistorial");
  cont.innerHTML = "";
  APP_DATA.historial.forEach(s => {
    const div = document.createElement("div");
    div.className = "confirm-list-item flex justify-between items-center gap-2";
    const hora = new Date(s.ts).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    div.innerHTML = `
      <div class="min-w-0">
        <div class="font-mono font-bold ds-accent-soft text-[12.5px] truncate">${escapeHtml(s.resumen || "Sin código")}</div>
        <div class="text-[11px] ds-muted">${hora} · ${escapeHtml(plural(s.totalFotos, "foto", "fotos"))}</div>
      </div>
      <button type="button" class="btn-ui-primary btn-ui-sm shrink-0" onclick="restaurarSnapshotHistorial('${s.id}')">Restaurar</button>
    `;
    cont.appendChild(div);
  });
  abrirModalResetScroll("historialModal");
}

async function restaurarSnapshotHistorial(snapId) {
  const snap = APP_DATA.historial.find(s => s.id === snapId);
  if (!snap) return;

  const nuevasCards = [];
  const rawCards = Array.isArray(snap.cards)
    ? snap.cards
    : [snap.cajaCard, ...(snap.lotesCards || [])].filter(Boolean);

  for (const c of rawCards) {
    const h = await hidratarTarjetaDesdeIDB(JSON.parse(JSON.stringify(c)));
    if (h) nuevasCards.push(h);
  }

  const nuevasHuerf = [];
  for (const f of (snap.orphanPhotos || [])) {
    const hf = await hidratarFotoDesdeIDB(JSON.parse(JSON.stringify(f)));
    if (hf) nuevasHuerf.push(hf);
  }

  APP_DATA.cards = nuevasCards;
  APP_DATA.orphanPhotos = nuevasHuerf;
  const validIds = new Set(nuevasCards.map(c => c.id));
  APP_DATA.expandedCardIds = new Set();
  if (Array.isArray(snap.expandedCardIds) && snap.expandedCardIds.length > 0) {
    snap.expandedCardIds.forEach(id => { if (validIds.has(id)) APP_DATA.expandedCardIds.add(id); });
  }
  if (APP_DATA.expandedCardIds.size === 0 && nuevasCards[0]) {
    APP_DATA.expandedCardIds.add(nuevasCards[0].id);
  }
  const primeraExp = nuevasCards.find(c => APP_DATA.expandedCardIds.has(c.id));
  APP_DATA.focusedCardId = primeraExp ? primeraExp.id : null;

  todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
  document.getElementById("historialModal").style.display = "none";
  cambiarTab("cajas");
  resetearScrollVista("vistaCajas");
  await guardarSesionYRender();
  mostrarToast("Copia restaurada");
}

async function pedirConfirmacionRestaurarPagina() {
  const totalFotos =
    todasLasTarjetas().reduce((a, c) => a + c.fotos.filter(f => !f.cargando).length, 0) +
    (APP_DATA.orphanPhotos || []).length;

  if (totalFotos === 0) {
    APP_DATA.cards.forEach(c => c.fotos.forEach(f => { liberarPreviewTempFoto(f); eliminarRawBlobDeFoto(f); }));
    APP_DATA.cards = [];
    APP_DATA.orphanPhotos = [];
    APP_DATA.expandedCardIds.clear();
    APP_DATA.focusedCardId = null;
    APP_DATA.ruletaAbiertaCardId = null;
    await guardarSesionYRender();
    programarAyudaVaciaCajas(true);
    mostrarToast("Fichas cerradas", 2000);
    return;
  }

  const tit = document.getElementById("tituloVaciarModal");
  if (tit) tit.textContent = APP_DATA.cards.length > 1 ? "¿Vaciar todas las cajas?" : "¿Vaciar caja actual?";
  abrirModalResetScroll("confirmarRestaurarModal");
}

async function ejecutarRestauracionPaginaConfirmada() {
  document.getElementById("confirmarRestaurarModal").style.display = "none";
  await guardarSnapshotHistorial();
  APP_DATA.cards.forEach(c => c.fotos.forEach(f => { liberarPreviewTempFoto(f); eliminarRawBlobDeFoto(f); }));
  APP_DATA.orphanPhotos.forEach(f => { liberarPreviewTempFoto(f); eliminarRawBlobDeFoto(f); });
  APP_DATA.cards = [];
  APP_DATA.orphanPhotos = [];
  APP_DATA.expandedCardIds.clear();
  APP_DATA.focusedCardId = null;
  APP_DATA.ruletaAbiertaCardId = null;
  await guardarSesionYRender();
  programarAyudaVaciaCajas(true);
  mostrarToast("Cajas vaciadas");
}

async function limpiarBlobsNoUsados() {
  const activos = new Set();
  const registrarFoto = f => {
    if (!f) return;
    if (f.blobId) activos.add(f.blobId);
    if (f.rawBlobId) activos.add(f.rawBlobId);
  };

  todasLasTarjetas().forEach(c => (c.fotos || []).forEach(registrarFoto));
  (APP_DATA.orphanPhotos || []).forEach(registrarFoto);
  APP_DATA.colaOffline.forEach(x => { if (x.blobId) activos.add(x.blobId); });
  APP_DATA.historial.forEach(s => {
    if (s.cajaCard) (s.cajaCard.fotos || []).forEach(registrarFoto);
    (s.lotesCards || s.cards || []).forEach(c => (c.fotos || []).forEach(registrarFoto));
    (s.orphanPhotos || []).forEach(registrarFoto);
  });

  APP_DATA.blobUrls.forEach((url, blobId) => {
    if (!activos.has(blobId)) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      APP_DATA.blobUrls.delete(blobId);
    }
  });

  await idbLimpiarBlobsHuerfanos(activos);
}

// ==================== FLUJO MAPA/LISTADO/GPS -> 📸 CAJAS (SIEMPRE ARRIBA DEL TODO) ====================
async function cargarFotosNubeEnTarjeta(card) {
  if (!card || !card.folderId || !FTTH_STATE.pin || !navigator.onLine) return;
  card.cloudCargando = true;
  renderTarjetas();
  try {
    const meta = await apiGet({
      action: "getFotosElemento",
      folderId: card.folderId,
      codigo: card.codigo,
      soloMeta: "1",
      provincia: card.provincia || obtenerProvinciaDePueblo(card.pueblo),
      pueblo: card.pueblo || ""
    }, 18000);
    const fotosCloud = (meta && meta.fotos) || [];
    fotosCloud.forEach(cf => {
      if (cf && cf.fileId && cf.dHash) {
        APP_DATA.driveDHashCache.set(cf.fileId, cf.dHash);
        idbSetDriveDHash(cf.fileId, cf.dHash).catch(() => {});
      }
    });
    card.cloudFotos = fotosCloud;

    if (meta && "elementoActualizado" in meta && card.pueblo && card.codigo) {
      const cambio = await actualizarCacheLocalElementoDrive(card.pueblo, card.codigo, meta.elementoActualizado || null);
      if (cambio) {
        if (typeof refrescarMarcadoresMapa === "function" && FTTH_STATE.tabActual === "mapa") refrescarMarcadoresMapa();
        if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.pueblo === card.pueblo) renderListadoExcel();
      }
    }
  } catch (_) {
  } finally {
    card.cloudCargando = false;
    await guardarSesionYRender();
  }
}

window.iniciarCompletarElemento = async function (pueblo, codigo, tipo, lat, lng) {
  const info = normalizarCodigoStrict(codigo);
  const tipoFinal = tipo || (info ? info.tipo : "CTO");
  const provincia = obtenerProvinciaDePueblo(pueblo);
  const est = typeof obtenerEstadoElementoEnDrive === "function" ? obtenerEstadoElementoEnDrive(pueblo, codigo) : null;

  let card = APP_DATA.cards.find(c => c.pueblo === pueblo && c.codigo === codigo);
  if (card) {
    card.editadoManual = true;
    card.identidadFijada = true;
    card.bloqueadaCompletar = true;
    card.mantenerVacia = true;
    if (est && est.folderId) {
      card.folderId = est.folderId;
      card.folderUrl = est.folderUrl || "";
    }
    sanearVistasDeCardSegunTipo(card);
    moverTarjetaAlInicio(card.id);
  } else {
    card = crearTarjetaNueva({
      tipo: tipoFinal,
      numNodo: info ? info.numNodo : 1,
      numCaja: info ? info.numCaja : 1,
      prefijoRA: info ? info.prefijo : obtenerPrefijoDePueblo(pueblo),
      codigo: codigo,
      pueblo: pueblo,
      provincia: provincia,
      lat: typeof lat === "number" ? lat : null,
      lng: typeof lng === "number" ? lng : null,
      editadoManual: true,
      identidadFijada: true,
      bloqueadaCompletar: true,
      mantenerVacia: true,
      folderId: est ? est.folderId : "",
      folderUrl: est ? est.folderUrl : ""
    });
    APP_DATA.cards.unshift(card);
  }

  expandirYEnfocarTarjeta(card.id);
  cambiarTab("cajas");
  resetearScrollVista("vistaCajas");
  await guardarSesionYRender();

  if (card.folderId) {
    cargarFotosNubeEnTarjeta(card);
  }
  programarConsultaDriveCard(card, 150);
};

// ==================== CARGA PROGRESIVA MINIATURAS DRIVE (IDB PRIMERO · CONCURRENCIA 3 · TIMEOUT 15s) ====================
async function obtenerImagenDriveCacheada(fileId, opts = {}) {
  if (!fileId) return "";
  const forzarRed = Boolean(opts && opts.forzarRed);
  const timeoutMs = Number((opts && opts.timeoutMs) || DRIVE_THUMB_TIMEOUT_MS);

  if (!forzarRed && APP_DATA.driveThumbUrls.has(fileId)) {
    return APP_DATA.driveThumbUrls.get(fileId);
  }

  if (!forzarRed && APP_DATA.driveThumbInFlight.has(fileId)) {
    return await APP_DATA.driveThumbInFlight.get(fileId);
  }

  const prom = (async () => {
    try {
      if (!forzarRed) {
        const cached = typeof idbGetDriveThumbLRU === "function"
          ? await idbGetDriveThumbLRU(fileId)
          : await idbGet("drive_thumbs", fileId);
        if (cached) {
          APP_DATA.driveThumbUrls.set(fileId, cached);
          return cached;
        }
      }

      if (!navigator.onLine || !FTTH_STATE.pin) return "";

      const res = await apiGet({ action: "getFotoIndividual", fileId }, timeoutMs);
      if (res && res.deleted) {
        APP_DATA.driveThumbUrls.delete(fileId);
        await idbDelete("drive_thumbs", fileId);
        return "";
      }
      if (res && res.dHash) {
        APP_DATA.driveDHashCache.set(fileId, res.dHash);
        idbSetDriveDHash(fileId, res.dHash).catch(() => {});
      }
      if (res && res.base64) {
        APP_DATA.driveThumbUrls.set(fileId, res.base64);
        if (typeof idbSetDriveThumbLRU === "function") await idbSetDriveThumbLRU(fileId, res.base64);
        else await idbSet("drive_thumbs", fileId, res.base64);
        return res.base64;
      }
      return "";
    } catch (_) {
      return "";
    } finally {
      APP_DATA.driveThumbInFlight.delete(fileId);
    }
  })();

  APP_DATA.driveThumbInFlight.set(fileId, prom);
  return await prom;
}
window.obtenerImagenDriveCacheada = obtenerImagenDriveCacheada;

async function reintentarMiniaturaDrive(fileId, imgId, loadId, errId) {
  const img = document.getElementById(imgId);
  const load = document.getElementById(loadId);
  const err = document.getElementById(errId);
  if (!fileId || !img) return;
  if (err) err.style.display = "none";
  if (load) load.style.display = "flex";
  try {
    const b64 = await obtenerImagenDriveCacheada(fileId, { timeoutMs: DRIVE_THUMB_TIMEOUT_MS, forzarRed: true });
    const imgNow = document.getElementById(imgId);
    const loadNow = document.getElementById(loadId);
    const errNow = document.getElementById(errId);
    if (b64 && imgNow) {
      imgNow.src = b64;
      imgNow.style.display = "block";
      if (loadNow) loadNow.style.display = "none";
      if (errNow) errNow.style.display = "none";
    } else {
      if (loadNow) loadNow.style.display = "none";
      if (errNow) errNow.style.display = "flex";
    }
  } catch (_) {
    const loadNow = document.getElementById(loadId);
    const errNow = document.getElementById(errId);
    if (loadNow) loadNow.style.display = "none";
    if (errNow) errNow.style.display = "flex";
  }
}

async function cargarImagenesDriveProgresivamente(listaMeta, getImgElementFn, opts = {}) {
  const items = Array.isArray(listaMeta) ? listaMeta : [];
  if (!items.length) return;

  const isCancelled = typeof opts.isCancelled === "function" ? opts.isCancelled : () => false;
  const onSuccess = typeof opts.onSuccess === "function" ? opts.onSuccess : null;
  const onError = typeof opts.onError === "function" ? opts.onError : null;
  const timeoutMs = Number(opts.timeoutMs || DRIVE_THUMB_TIMEOUT_MS);
  const concurrency = Math.max(1, Math.min(DRIVE_THUMB_CONCURRENCY, Number(opts.concurrency || DRIVE_THUMB_CONCURRENCY)));

  const pendientesRed = [];

  // Paso 1: Hidratación prioritaria e instantánea desde RAM o IndexedDB (drive_thumbs)
  await Promise.all(items.map(async f => {
    if (isCancelled() || !f || !f.fileId) return;
    let cached = APP_DATA.driveThumbUrls.get(f.fileId) || "";
    if (!cached && typeof idbGetDriveThumbLRU === "function") {
      cached = await idbGetDriveThumbLRU(f.fileId);
      if (cached) APP_DATA.driveThumbUrls.set(f.fileId, cached);
    }
    if (isCancelled()) return;
    if (cached) {
      const img = getImgElementFn(f);
      if (img) {
        img.src = cached;
        img.style.display = "block";
      }
      if (onSuccess) onSuccess(f, cached);
    } else {
      pendientesRed.push(f);
    }
  }));

  if (!pendientesRed.length || isCancelled()) return;

  // Paso 2: Pool controlado de descargas de red (máx. 3 simultáneas, timeout 15 s)
  let idx = 0;
  async function worker() {
    while (idx < pendientesRed.length) {
      if (isCancelled()) return;
      const f = pendientesRed[idx++];
      try {
        const b64 = await obtenerImagenDriveCacheada(f.fileId, { timeoutMs });
        if (isCancelled()) return;
        const img = getImgElementFn(f);
        if (b64) {
          if (img) {
            img.src = b64;
            img.style.display = "block";
          }
          if (onSuccess) onSuccess(f, b64);
        } else {
          if (onError) onError(f);
        }
      } catch (_) {
        if (!isCancelled() && onError) onError(f);
      }
    }
  }

  const workers = [];
  const totalWorkers = Math.min(concurrency, pendientesRed.length);
  for (let i = 0; i < totalWorkers; i++) workers.push(worker());
  await Promise.all(workers);
}

// ==================== MODAL VER FOTOS (CONCURRENCIA 3 · FALLBACK · AUTO-CURACIÓN) ====================
let _fotosDriveModalCtx = { pueblo: "", codigo: "", tipo: "CTO", fotos: [] };
let _fotosListadoExpandidoCtx = { pueblo: "", codigo: "", tipo: "CTO", fotos: [] };

function normalizarEtiquetasListaNube(fotos) {
  const conteo = {};
  (fotos || []).forEach(f => {
    const base = extraerVistaBaseLocal(f.vista || f.nombre);
    conteo[base] = (conteo[base] || 0) + 1;
  });
  const usados = {};
  return (fotos || []).map(f => {
    const base = extraerVistaBaseLocal(f.vista || f.nombre);
    if (conteo[base] <= 1) return { ...f, vistaDisplay: base };
    usados[base] = (usados[base] || 0) + 1;
    return { ...f, vistaDisplay: `${base} ${usados[base]}` };
  });
}

window.abrirModalFotosDrive = async function (pueblo, codigo, tipo) {
  const myGen = ++_fotosDriveModalGen;
  const titulo = document.getElementById("tituloFotosDriveModal");
  const sub = document.getElementById("subtituloFotosDriveModal");
  const grid = document.getElementById("gridFotosDriveModal");
  const acc = document.getElementById("accionesFotosDriveModal");

  const titVis = formatearTituloElemento(tipo, codigo);
  const codVis = formatearCodigoVisible(tipo, codigo);

  grid.className = "thumbs mb-2.5";
  titulo.textContent = titVis;
  sub.textContent = pueblo;
  grid.innerHTML = `<div class="col-span-2 loading-inline-state"><span class="ftth-spinner"></span><span>Cargando fotos de Drive...</span></div>`;
  acc.innerHTML = "";
  abrirModalResetScroll("fotosDriveModal");

  let est = typeof obtenerEstadoElementoEnDrive === "function" ? obtenerEstadoElementoEnDrive(pueblo, codigo) : null;
  if (!est && typeof asegurarRegistroDriveParaMapa === "function") {
    await asegurarRegistroDriveParaMapa(pueblo, false);
    if (_fotosDriveModalGen !== myGen) return;
    est = obtenerEstadoElementoEnDrive(pueblo, codigo);
  }

  const pt = FTTH_STATE.diccionarioGps?.porPueblo?.[pueblo]?.[codigo] || null;
  const latArg = pt && typeof pt.lat === "number" ? pt.lat : null;
  const lngArg = pt && typeof pt.lng === "number" ? pt.lng : null;

  if (!est || !est.folderId || !(est.archivos && est.archivos.length)) {
    sub.textContent = `Sin fotos · ${pueblo}`;
    grid.innerHTML = `<div class="col-span-2 empty-plain-state !py-4">Sin fotos todavía</div>`;
    acc.innerHTML = `<button type="button" class="btn-ui-primary btn-ui-sm" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}', ${latArg}, ${lngArg})">📸 Añadir fotos</button>`;
    return;
  }

  const pintarSubtituloYBotones = (estadoObj, totalFotosReal = null) => {
    const nFotos = typeof totalFotosReal === "number"
      ? totalFotosReal
      : ((estadoObj && Array.isArray(estadoObj.archivos)) ? estadoObj.archivos.length : 0);

    if (!estadoObj || nFotos === 0) {
      sub.textContent = `Sin fotos · ${pueblo}`;
      acc.innerHTML = `<button type="button" class="btn-ui-primary btn-ui-sm" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}', ${latArg}, ${lngArg})">📸 Añadir fotos</button>`;
      return;
    }

    const prog = typeof calcularProgresoElementoMapa === "function"
      ? calcularProgresoElementoMapa({ tipo }, estadoObj)
      : { hechas: estadoObj.hechas || 0, total: estadoObj.total || (esElementoConPotencia(tipo) ? 4 : 3), completo: Boolean(estadoObj.completo), faltan: estadoObj.faltan || [] };

    const faltanTxt = textoFaltanVistas(prog.faltan);
    sub.textContent = prog.completo
      ? `${plural(nFotos, "foto", "fotos")} · ${pueblo}`
      : `${plural(nFotos, "foto", "fotos")}${faltanTxt ? ` · ${faltanTxt}` : ""} · ${pueblo}`;

    acc.innerHTML = `
      ${estadoObj.folderUrl ? `<a href="${estadoObj.folderUrl}" target="_blank" class="btn-ui-secondary btn-ui-sm">📂 Carpeta</a>` : ""}
      <button type="button" class="btn-ui-primary btn-ui-sm" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}', ${latArg}, ${lngArg})">📸 Añadir más</button>
    `;
  };

  pintarSubtituloYBotones(est);

  try {
    const meta = await apiGet({
      action: "getFotosElemento",
      folderId: est.folderId,
      codigo,
      soloMeta: "1",
      provincia: obtenerProvinciaDePueblo(pueblo),
      pueblo
    }, 18000);
    if (_fotosDriveModalGen !== myGen) return;

    const fotos = normalizarEtiquetasListaNube((meta && meta.fotos) || []);
    _fotosDriveModalCtx = { pueblo, codigo, tipo, fotos };

    if (meta && "elementoActualizado" in meta) {
      const estadoReal = meta.elementoActualizado || null;
      const cambio = await actualizarCacheLocalElementoDrive(pueblo, codigo, estadoReal);
      pintarSubtituloYBotones(estadoReal || est, fotos.length);
      if (cambio) {
        invalidarCacheDriveCaja(pueblo, codigo);
        if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
        if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.pueblo === pueblo) renderListadoExcel();
      }
    } else {
      pintarSubtituloYBotones(est, fotos.length);
    }

    if (!fotos.length) {
      sub.textContent = `Sin fotos · ${pueblo}`;
      grid.innerHTML = `<div class="col-span-2 empty-plain-state !py-4">Sin fotos todavía</div>`;
      return;
    }

    grid.innerHTML = "";
    fotos.forEach((f, idx) => {
      const cachedSrc = APP_DATA.driveThumbUrls.get(f.fileId) || "";
      const imgId = `drvModalImg_${f.fileId}`;
      const loadId = `drvModalLoad_${f.fileId}`;
      const errId = `drvModalErr_${f.fileId}`;

      const card = document.createElement("div");
      card.className = "thumb-card";
      card.innerHTML = `
        <button type="button" class="dots-btn" onclick="abrirDotsFotoDriveExterno(event, '${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', true)">⋮</button>
        <div class="thumb-media-wrap">
          <div class="thumb-img-box">
            <img id="${imgId}" src="${cachedSrc}" style="display:${cachedSrc ? "block" : "none"};" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(codVis)}', ${idx}, 'MODAL')" />
            <div id="${loadId}" class="thumb-img-loading" style="display:${cachedSrc ? "none" : "flex"};"><span class="ftth-spinner ftth-spinner-xs"></span></div>
            <button type="button" id="${errId}" class="thumb-img-error" style="display:none;" onclick="event.stopPropagation(); reintentarMiniaturaDrive('${escapeJsAttr(f.fileId)}', '${imgId}', '${loadId}', '${errId}')">
              <span>⚠️ Error</span>
              <span>Reintentar</span>
            </button>
          </div>
          <div class="thumb-caption-plain"><span class="truncate">${escapeHtml(f.vistaDisplay)}</span></div>
        </div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(
      fotos,
      f => document.getElementById("drvModalImg_" + f.fileId),
      {
        concurrency: DRIVE_THUMB_CONCURRENCY,
        timeoutMs: DRIVE_THUMB_TIMEOUT_MS,
        isCancelled: () => _fotosDriveModalGen !== myGen,
        onSuccess: f => {
          const ld = document.getElementById("drvModalLoad_" + f.fileId);
          const er = document.getElementById("drvModalErr_" + f.fileId);
          if (ld) ld.style.display = "none";
          if (er) er.style.display = "none";
        },
        onError: f => {
          const ld = document.getElementById("drvModalLoad_" + f.fileId);
          const er = document.getElementById("drvModalErr_" + f.fileId);
          if (ld) ld.style.display = "none";
          if (er) er.style.display = "flex";
        }
      }
    );
  } catch (_) {
    if (_fotosDriveModalGen !== myGen) return;
    sub.textContent = `Error cargando fotos · ${pueblo}`;
    grid.innerHTML = `<div class="col-span-2 empty-plain-state !py-4">No se pudieron cargar las fotos.</div>`;
  }
};

function cerrarModalFotosDrive() {
  _fotosDriveModalGen++;
  cerrarMenuDotsFlotante();
  document.getElementById("fotosDriveModal").style.display = "none";
}

function construirListaZoomNube(ctx, codigoVisible, origen) {
  return (ctx.fotos || [])
    .filter(f => Boolean(f && f.fileId))
    .map(f => {
      const src = APP_DATA.driveThumbUrls.get(f.fileId) || "";
      return {
        fileId: f.fileId,
        src,
        caption: `${codigoVisible} · ${f.vistaDisplay || f.vista}`,
        getActions: () => [
          {
            label: "✏️ Renombrar / Mover",
            closeZoomFirst: true,
            onClick: () => {
              if (origen === "MODAL") cerrarModalFotosDrive();
              abrirModalMoverFotoDrive(f.fileId, f.vista, ctx.pueblo, ctx.codigo);
            }
          },
          {
            label: "🗑️ Borrar",
            danger: true,
            onClick: async (_, curIdx) => {
              const ok = await eliminarFotoDeDrive(f.fileId, ctx.pueblo, ctx.codigo);
              if (ok) {
                ctx.fotos = normalizarEtiquetasListaNube((ctx.fotos || []).filter(x => x.fileId !== f.fileId));
                const nueva = construirListaZoomNube(ctx, codigoVisible, origen);
                actualizarListaZoom(nueva, Math.min(curIdx, nueva.length - 1));
              }
            }
          }
        ]
      };
    });
}

function abrirZoomFotosDriveLista(codigoVisible, idx, origen) {
  _zoomComparadorCtx = null;
  const ctx = origen === "MODAL" ? _fotosDriveModalCtx : _fotosListadoExpandidoCtx;
  const lista = construirListaZoomNube(ctx, codigoVisible, origen);
  if (!lista.length) {
    mostrarToast("Cargando foto...", 1800);
    return;
  }
  abrirZoomLista(lista, Math.max(0, Math.min(idx, lista.length - 1)));
}

// ==================== SALTO DESDE NOTIFICACIÓN ANDROID O LISTADO -> 📍 MAPA ====================
function consumirNotificacionPendienteNativa() {
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.consumePendingNotificationTarget !== "function") return;
  try {
    const raw = window.AndroidFTTH.consumePendingNotificationTarget();
    if (raw && String(raw).trim()) window.abrirElementoDesdeNotificacion(raw);
  } catch (_) {}
}

function saltarDesdeListadoAMapa(pueblo, codigo, tipo, lat, lng) {
  const tieneCoords = typeof lat === "number" && typeof lng === "number" && isFinite(lat) && isFinite(lng);
  const ptDic = FTTH_STATE.diccionarioGps?.porPueblo?.[pueblo]?.[codigo];
  if (!tieneCoords && !ptDic) {
    mostrarToast("Sin coordenadas en el plano", 2400);
    return;
  }

  cambiarTab("mapa");
  if (typeof window.enfocarElementoEnMapa === "function") {
    window.enfocarElementoEnMapa(pueblo, codigo, tipo, lat, lng);
  }
}

window.abrirElementoDesdeNotificacion = async function (payload) {
  try {
    const data = typeof payload === "string" ? JSON.parse(payload) : payload;
    if (!data || !data.pueblo || !data.codigo) return;

    if (!FTTH_STATE.pin) {
      APP_DATA.notifPendiente = data;
      return;
    }

    const puebloReal = obtenerPuebloOficialExacto(data.pueblo) || data.pueblo;
    const provReal = obtenerProvinciaDePueblo(puebloReal);
    const info = normalizarCodigoStrict(data.codigo);
    const codFinal = info ? info.codigo : String(data.codigo).trim();
    const tipoFinal = data.tipo || (info ? info.tipo : "CTO");

    if (!Object.keys(FTTH_STATE.diccionarioGps?.porPueblo || {}).length && typeof cargarDiccionarioGpsDesdeServidor === "function") {
      await cargarDiccionarioGpsDesdeServidor(false);
    }

    cambiarTab("mapa", true);

    const centradoEnMapa = typeof window.enfocarElementoEnMapa === "function"
      ? window.enfocarElementoEnMapa(puebloReal, codFinal, tipoFinal)
      : false;

    if (!centradoEnMapa) {
      APP_DATA.listado.pueblo = puebloReal;
      APP_DATA.listado.provincia = provReal;
      APP_DATA.listado.puebloElegidoManual = true;
      APP_DATA.listado.autoNodoAplicado = true;
      APP_DATA.listado.entradoPorGps = false;
      APP_DATA.listado.filtroEstado = "TODAS";
      APP_DATA.listado.busqueda = "";
      APP_DATA.listado.nivel = (info && info.tipo === "EMPALME_RA") ? "RA" : "NODO_DETALLE";
      APP_DATA.listado.nodoSeleccionado = (info && info.tipo !== "EMPALME_RA") ? info.nodo : null;
      APP_DATA.listado.expandidoCodigo = codFinal;
      cambiarTab("listado", true);
      actualizarEtiquetaPuebloListado();
      await cargarRegistroDrivePueblo(false);
    }
  } catch (_) {}
};

// ==================== PESTAÑA 3: 📋 LISTADO (CARGA POST-DOM · CANCELACIÓN · CONCURRENCIA 3) ====================
window.renderListadoSiCoincidePueblo = function (pueblo) {
  if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.pueblo === pueblo) {
    renderListadoExcel();
  }
};

function setSyncIndicatorListado(activo) {
  APP_DATA.listadoSyncing = Boolean(activo);
  const badge = document.getElementById("listadoSyncBadge");
  if (badge) badge.style.display = activo ? "flex" : "none";
  const btnRef = document.getElementById("btnRefrescarListado");
  if (btnRef) {
    btnRef.disabled = Boolean(activo);
    btnRef.textContent = activo ? "⏳" : "🔄";
  }
}

function actualizarEtiquetaPuebloListado() {
  const el = document.getElementById("txtEstadoPueblo");
  if (el) el.textContent = `📍 ${APP_DATA.listado.pueblo} (${APP_DATA.listado.provincia})`;
}

function intentarAutoDetectarNodoEnListado() {
  if (APP_DATA.listado.autoNodoAplicado || APP_DATA.listado.puebloElegidoManual) return false;
  if (!FTTH_STATE.gpsLive || !FTTH_STATE.gpsLive.ok) return false;

  const match = buscarPuebloYCercanosPorGps(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng);
  if (!match || !match.pueblo || typeof match.distMin !== "number" || match.distMin > 300) return false;
  if (!Array.isArray(match.cercanos) || match.cercanos.length === 0) return false;

  const masCercano = match.cercanos[0];
  const info = normalizarCodigoStrict(masCercano.codigo);
  const tipo = masCercano.tipo || (info ? info.tipo : "CTO");

  APP_DATA.listado.pueblo = match.pueblo;
  APP_DATA.listado.provincia = match.provincia || obtenerProvinciaDePueblo(match.pueblo);
  APP_DATA.listado.autoNodoAplicado = true;
  APP_DATA.listado.expandidoCodigo = null;

  if (tipo === "EMPALME_RA") {
    APP_DATA.listado.nivel = "RA";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.entradoPorGps = false;
  } else {
    const nodoNombre = masCercano.nodo || (info ? info.nodo : "Nodo 01");
    APP_DATA.listado.nivel = "NODO_DETALLE";
    APP_DATA.listado.nodoSeleccionado = nodoNombre;
    APP_DATA.listado.entradoPorGps = true;
  }

  localStorage.setItem("ftth_last_pueblo", APP_DATA.listado.pueblo);
  localStorage.setItem("ftth_last_prov", APP_DATA.listado.provincia);
  actualizarEtiquetaPuebloListado();
  return true;
}

async function cargarRegistroDrivePueblo(forzarEscaneo = false) {
  const pueblo = APP_DATA.listado.pueblo;
  const provincia = APP_DATA.listado.provincia || obtenerProvinciaDePueblo(pueblo);

  const regMem = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  const memActualizado = Boolean(regMem && regMem.schemaVersion === INDEX_SCHEMA_VERSION);

  if (!forzarEscaneo && !memActualizado) {
    const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
    if (cached && cached.elementos && cached.schemaVersion === INDEX_SCHEMA_VERSION) {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = cached;
      renderListadoExcel();
    } else if (regMem) {
      renderListadoExcel();
    }
  } else if (regMem) {
    renderListadoExcel();
  }

  if (!FTTH_STATE.pin || !navigator.onLine) {
    setSyncIndicatorListado(false);
    renderListadoExcel();
    return;
  }

  const lastFetch = Number((FTTH_STATE.registrosDriveFetchedAt && FTTH_STATE.registrosDriveFetchedAt[pueblo]) || 0);
  const regAct = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  const vigente = !forzarEscaneo &&
    Boolean(regAct && regAct.schemaVersion === INDEX_SCHEMA_VERSION) &&
    lastFetch > 0 &&
    (Date.now() - lastFetch) < DRIVE_REG_TTL_LISTADO_MS;
  if (vigente) return;

  setSyncIndicatorListado(true);

  try {
    const res = await apiGet({
      action: "getRegistroDrive",
      provincia,
      pueblo,
      forzar: forzarEscaneo ? "1" : "0"
    }, 35000);

    if (res && res.elementos && typeof res.elementos === "object") {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = {
        pueblo: res.pueblo || pueblo,
        schemaVersion: res.schemaVersion || INDEX_SCHEMA_VERSION,
        puebloUrl: res.puebloUrl || "",
        actualizado: res.actualizado || new Date().toISOString(),
        elementos: { ...res.elementos },
        coordenadas: res.coordenadas || {}
      };
      if (!FTTH_STATE.registrosDriveFetchedAt) FTTH_STATE.registrosDriveFetchedAt = {};
      FTTH_STATE.registrosDriveFetchedAt[pueblo] = Date.now();

      await idbSet("meta", "drive_reg_" + normTexto(pueblo), FTTH_STATE.registrosDrivePorPueblo[pueblo]);
      renderListadoExcel();
      if (typeof refrescarMarcadoresMapa === "function" && FTTH_STATE.tabActual === "mapa") {
        refrescarMarcadoresMapa();
      }
      if (forzarEscaneo) mostrarToast("Listado actualizado");
    }
  } catch (err) {
    if (forzarEscaneo) mostrarToast("Error actualizando: " + (err.message || "Sin red"));
  } finally {
    setSyncIndicatorListado(false);
  }
}

function construirFilasListadoPueblo(pueblo) {
  const reg = FTTH_STATE.registrosDrivePorPueblo[pueblo] || { elementos: {}, coordenadas: {} };
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
  const dicPueblo = { ...(reg.coordenadas || {}), ...(porPueblo[pueblo] || {}) };

  Object.keys(porPueblo).forEach(clave => {
    if (esPuebloOficial(clave)) return;
    const mapa = porPueblo[clave] || {};
    Object.keys(mapa).forEach(cod => {
      if (dicPueblo[cod]) return;
      const pt = mapa[cod];
      if (resolverPuebloDePuntoDxf(clave, cod, pt) === pueblo) dicPueblo[cod] = pt;
    });
  });

  const elemsDrive = reg.elementos || {};
  const codigos = new Set([...Object.keys(dicPueblo), ...Object.keys(elemsDrive)]);
  const filas = [];

  codigos.forEach(codigo => {
    const pt = dicPueblo[codigo] || null;
    const est = elemsDrive[codigo] || null;
    const info = normalizarCodigoStrict(codigo);
    const tipo = (est && est.tipo) || (pt && pt.tipo) || (info ? info.tipo : "CTO");
    const nodo = (pt && pt.nodo) || (info ? info.nodo : "Nodo 01");
    const numNodo = (pt && pt.numNodo) || (info ? info.numNodo : 99);
    const numCaja = (pt && pt.numCaja) || (info ? info.numCaja : 99);
    const prefijo = (info && info.prefijo) || "";
    const emp = (pt && pt.emp) || "";

    const vistasRaw = (est && est.vistas) || {};
    const vistas = {
      Abierta: Boolean(vistasRaw.Abierta),
      Cerrada: Boolean(vistasRaw.Cerrada),
      Potencia: esElementoConPotencia(tipo) && Boolean(vistasRaw.Potencia),
      "Panorámica": Boolean(vistasRaw["Panorámica"])
    };

    const total = esElementoConPotencia(tipo) ? 4 : 3;
    const faltan = [];
    if (esElementoConPotencia(tipo)) {
      if (!vistas.Abierta) faltan.push("Abierta");
      if (!vistas.Cerrada) faltan.push("Cerrada");
      if (!vistas.Potencia) faltan.push("Potencia");
      if (!vistas["Panorámica"]) faltan.push("Panorámica");
    } else {
      if (!vistas.Abierta) faltan.push("Abierta");
      if (!vistas.Cerrada) faltan.push("Cerrada");
      if (!vistas["Panorámica"]) faltan.push("Panorámica");
    }
    const hechas = total - faltan.length;
    const completo = faltan.length === 0;

    filas.push({
      pueblo,
      codigo,
      codigoVisible: formatearCodigoVisible(tipo, codigo),
      tipo,
      nodo,
      numNodo,
      numCaja,
      prefijo,
      emp,
      completo,
      vistas,
      hechas,
      total,
      faltan,
      lat: pt ? pt.lat : null,
      lng: pt ? pt.lng : null,
      folderId: est ? est.folderId : "",
      folderUrl: est ? est.folderUrl : "",
      numArchivos: est && est.archivos ? est.archivos.length : 0
    });
  });

  return filas;
}

function parsearIntencionBusqueda(queryRaw) {
  const qNorm = normTexto(queryRaw);
  const qSpace = qNorm.replace(/[^a-z0-9]+/g, " ").trim();
  const tokens = qSpace ? qSpace.split(/\s+/) : [];
  const pad2 = n => String(n).padStart(2, "0");
  const padCaja = n => (n < 100 ? pad2(n) : String(n));
  const prefijos = (Array.isArray(window.PREFIJOS_OFICIALES) ? window.PREFIJOS_OFICIALES : []).map(p => p.toLowerCase());

  const intent = {
    qNorm, qSpace, tokens, exactCto: null, exactRd: null, exactRa: null,
    exactRaNum: null, exactNodo: null, strictTipo: null, nodeTarget: null,
    prefTarget: null, singleNum: null, singleNumStr: ""
  };
  if (!qSpace) return intent;

  let m;
  m = qSpace.match(/^(?:(?:empalme|emp|e|ra)\s*(?:ra\s*|e\s*)?)?([a-z]{3,4})\s*(\d{1,2})$/);
  if (m && prefijos.includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) {
      intent.exactRa = `E-${m[1].toUpperCase()}-${pad2(n2)}`;
      intent.prefTarget = m[1].toUpperCase();
      intent.strictTipo = "EMPALME_RA";
      return intent;
    }
  }
  m = qSpace.match(/^e([a-z]{3,4})(\d{1,2})$/);
  if (m && prefijos.includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) {
      intent.exactRa = `E-${m[1].toUpperCase()}-${pad2(n2)}`;
      intent.prefTarget = m[1].toUpperCase();
      intent.strictTipo = "EMPALME_RA";
      return intent;
    }
  }
  m = qSpace.match(/^ra\s*(?:e\s*)?(\d{1,2})$/);
  if (m) {
    const n2 = Number(m[1]);
    if (n2 >= 1 && n2 <= 99) {
      intent.exactRaNum = n2;
      intent.strictTipo = "EMPALME_RA";
      return intent;
    }
  }
  m = qSpace.match(/^(?:empalme|emp|e|rd)\s*(?:rd\s*|e\s*)?(\d{1,2})\s+(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      intent.exactRd = `E-${pad2(n1)}-${pad2(n2)}`;
      intent.nodeTarget = n1;
      intent.strictTipo = "EMPALME_RD";
      return intent;
    }
  }
  m = qSpace.match(/^(?:rd\s*)?e(\d{2})(\d{2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      intent.exactRd = `E-${m[1]}-${m[2]}`;
      intent.nodeTarget = n1;
      intent.strictTipo = "EMPALME_RD";
      return intent;
    }
  }
  m = qSpace.match(/^(cto|caja)?\s*(\d{1,2})\s+(\d{1,3})$/);
  if (m) {
    const n1 = Number(m[2]), n2 = Number(m[3]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      intent.exactCto = `${pad2(n1)}-${padCaja(n2)}`;
      intent.nodeTarget = n1;
      if (m[1]) intent.strictTipo = "CTO";
      else if (n2 <= 99) intent.exactRd = `E-${pad2(n1)}-${pad2(n2)}`;
      return intent;
    }
  }
  m = qSpace.match(/^(?:(cto)\s*)?(\d{2})(\d{2,3})$/);
  if (m) {
    const n1 = Number(m[2]), n2 = Number(m[3]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      intent.exactCto = `${m[2]}-${padCaja(n2)}`;
      intent.nodeTarget = n1;
      if (m[1]) intent.strictTipo = "CTO";
      else if (n2 <= 99) intent.exactRd = `E-${m[2]}-${pad2(n2)}`;
      return intent;
    }
  }
  m = qSpace.match(/^(?:nodo|nodos|n)\s*(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) {
      intent.exactNodo = `N-${pad2(n1)}`;
      intent.nodeTarget = n1;
      return intent;
    }
  }
  m = qSpace.match(/^(cto|ctos|caja)\s*(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99) {
      intent.strictTipo = "CTO";
      intent.nodeTarget = n1;
      return intent;
    }
  }
  m = qSpace.match(/^(?:empalme|empalmes|emp|e|rd)\s*(?:rd\s*)?(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) {
      intent.strictTipo = "EMPALME_RD";
      intent.nodeTarget = n1;
      return intent;
    }
  }
  m = qSpace.match(/^(?:empalme|empalmes|emp|e|ra)\s*(?:ra\s*)?([a-z]{2,4})$/);
  if (m && prefijos.some(p => p.startsWith(m[1]))) {
    intent.strictTipo = "EMPALME_RA";
    intent.prefTarget = m[1].toUpperCase();
    return intent;
  }
  if (/^\d{1,3}$/.test(qSpace)) {
    intent.singleNum = Number(qSpace);
    intent.singleNumStr = qSpace;
    if (intent.singleNum >= 1 && intent.singleNum <= 99) intent.nodeTarget = intent.singleNum;
    return intent;
  }
  if (/^[a-z]{2,4}$/.test(qSpace) && prefijos.some(p => p.startsWith(qSpace))) {
    intent.prefTarget = qSpace.toUpperCase();
  }
  return intent;
}

function puntuarBusquedaListado(fila, intent) {
  if (!intent || !intent.qSpace) return 1;
  const codUpper = String(fila.codigo || "").toUpperCase();
  const codNorm = normTexto(fila.codigo);
  const visNorm = normTexto(fila.codigoVisible);

  if (intent.qNorm === codNorm || intent.qNorm === visNorm) return 1150;
  if (intent.exactCto && fila.tipo === "CTO" && codUpper === intent.exactCto) return 1120;
  if (intent.exactNodo && fila.tipo === "NODO" && codUpper === intent.exactNodo) return 1120;
  if (intent.exactRa && fila.tipo === "EMPALME_RA" && codUpper === intent.exactRa) return 1120;
  if (intent.exactRaNum !== null && fila.tipo === "EMPALME_RA" && fila.numCaja === intent.exactRaNum) return 1120;
  if (intent.exactRd && fila.tipo === "EMPALME_RD" && codUpper === intent.exactRd) {
    return intent.strictTipo === "EMPALME_RD" ? 1120 : 1040;
  }
  if (intent.strictTipo && fila.tipo !== intent.strictTipo) return 0;
  if (intent.exactNodo && intent.nodeTarget !== null && fila.tipo !== "EMPALME_RA" && fila.numNodo === intent.nodeTarget) {
    return fila.tipo === "CTO" ? 640 : 610;
  }
  if (!intent.exactCto && !intent.exactRd && !intent.exactRa && intent.exactRaNum === null) {
    if (intent.prefTarget && fila.tipo === "EMPALME_RA" && fila.prefijo) {
      if (fila.prefijo === intent.prefTarget) return 720;
      if (fila.prefijo.startsWith(intent.prefTarget)) return 660;
    }
    if (intent.nodeTarget !== null && fila.tipo !== "EMPALME_RA" && fila.numNodo === intent.nodeTarget) {
      if (fila.tipo === "NODO") return 710;
      if (fila.tipo === "CTO") return 680;
      if (fila.tipo === "EMPALME_RD") return 650;
    }
    if (intent.qNorm.includes("-") && codNorm.startsWith(intent.qNorm)) return 640;
  }
  if (intent.exactCto || intent.exactRd || intent.exactRa || intent.exactRaNum !== null) return 0;

  if (intent.singleNum !== null) {
    const cStr = String(fila.numCaja);
    const cPad = fila.numCaja < 100 ? String(fila.numCaja).padStart(2, "0") : cStr;
    if (fila.tipo !== "NODO" && fila.numCaja === intent.singleNum) return 280;
    if (fila.tipo !== "NODO" && intent.singleNumStr.length >= 2 && (cStr.startsWith(intent.singleNumStr) || cPad.startsWith(intent.singleNumStr))) {
      return 180;
    }
    return 0;
  }

  const nPad = String(fila.numNodo).padStart(2, "0");
  const nSin = String(fila.numNodo);
  const cSin = String(fila.numCaja);
  const cPad = fila.numCaja < 100 ? String(fila.numCaja).padStart(2, "0") : cSin;

  const numSegs = fila.tipo === "NODO" ? [nPad, nSin] : (fila.tipo === "EMPALME_RA" ? [cPad, cSin] : [nPad, nSin, cPad, cSin]);
  const wordTokens = [
    ...normTexto(fila.pueblo).split(/\s+/),
    ...(fila.completo ? ["completa", "completada", "completadas", "verde"] : ["pendiente", "pendientes", "falta", "faltan"]),
    ...normTexto((fila.faltan || []).join(" ")).replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/)
  ].filter(Boolean);

  if (fila.tipo === "CTO") wordTokens.push("cto", "ctos", "caja", "cajas");
  else if (fila.tipo === "NODO") wordTokens.push("nodo", "nodos", "n");
  else if (fila.tipo === "EMPALME_RD") wordTokens.push("empalme", "empalmes", "emp", "rd", "e", "distribucion");
  else if (fila.tipo === "EMPALME_RA") wordTokens.push("empalme", "empalmes", "emp", "ra", "e", "alimentacion", normTexto(fila.prefijo));

  const todosEncajan = intent.tokens.every(tk => {
    if (/^\d+$/.test(tk)) {
      const tkPad = tk.length === 1 ? "0" + tk : tk;
      return numSegs.some(seg => seg === tk || seg === tkPad || (tk.length >= 2 && seg.startsWith(tk)));
    }
    return wordTokens.some(w => w === tk || w.startsWith(tk));
  });

  return todosEncajan ? 160 : 0;
}

function pasaFiltroEstado(fila) {
  const est = APP_DATA.listado.filtroEstado;
  if (est === "PENDIENTES") return !fila.completo;
  if (est === "COMPLETADAS") return Boolean(fila.completo);
  return true;
}

function cambiarFiltroEstadoListado(estado) {
  APP_DATA.listado.filtroEstado = estado || "TODAS";
  APP_DATA.listado.expandidoCodigo = null;
  APP_DATA.listado.limiteBusqueda = 60;

  document.getElementById("btnEstadoTodas")?.classList.toggle("active", estado === "TODAS");
  document.getElementById("btnEstadoPendientes")?.classList.toggle("active", estado === "PENDIENTES");
  document.getElementById("btnEstadoCompletadas")?.classList.toggle("active", estado === "COMPLETADAS");

  resetearScrollVista("vistaListado");
  renderListadoExcel();
}

function cambiarBusquedaListado(val) {
  APP_DATA.listado.busqueda = String(val || "").trim();
  APP_DATA.listado.expandidoCodigo = null;
  APP_DATA.listado.limiteBusqueda = 60;
  resetearScrollVista("vistaListado");
  renderListadoExcel();
}

function verMasEnListado() {
  APP_DATA.listado.limiteBusqueda += 60;
  renderListadoExcel();
}

function navegarNivelListado(nivel, nodoNombre = null) {
  if (typeof registrarPasoHistorialNavegador === "function") registrarPasoHistorialNavegador();
  APP_DATA.listado.entradoPorGps = false;
  APP_DATA.listado.nivel = nivel;
  APP_DATA.listado.nodoSeleccionado = nodoNombre;
  APP_DATA.listado.expandidoCodigo = null;
  APP_DATA.listado.animDir = "in";
  resetearScrollVista("vistaListado");
  renderListadoExcel();
}

function crearEstadoVacioListadoEl(totalSinFiltro, textoVacioPorDefecto = "Sin elementos") {
  const empty = document.createElement("div");
  if (totalSinFiltro > 0 && APP_DATA.listado.filtroEstado === "PENDIENTES") {
    empty.className = "empty-plain-state is-ok";
    empty.textContent = "✅ Todo completo · No quedan pendientes";
  } else if (totalSinFiltro > 0 && APP_DATA.listado.filtroEstado === "COMPLETADAS") {
    empty.className = "empty-plain-state";
    empty.textContent = "Todavía no hay elementos completos";
  } else {
    empty.className = "empty-plain-state";
    empty.textContent = textoVacioPorDefecto;
  }
  return empty;
}

function crearElementoFilaListado(f, mostrarTagNodo, filasExpandidasOut = null) {
  const wrap = document.createElement("div");
  const expandida = APP_DATA.listado.expandidoCodigo === f.codigo;
  wrap.className = "list-row-wrap" + (expandida ? " is-open" : "");
  wrap.id = `rowList_${f.codigo}`;

  const iconoHtml = construirIconoDiseno3Html(
    f.tipo,
    { hechas: f.hechas, total: f.total, completo: f.completo },
    { emp: f.emp }
  );

  const tagNodoHtml = mostrarTagNodo
    ? `<span class="list-row-nodo-tag">${escapeHtml(f.nodo === "Empalmes RA" ? "R.A." : `N-${String(f.numNodo).padStart(2, "0")}`)}</span>`
    : "";

  const esParcial = f.hechas > 0 && !f.completo;
  let linea2Html = "";
  if (esParcial) {
    const pastillasHtml = esElementoConPotencia(f.tipo)
      ? `
        <span class="view-pill ${f.vistas.Abierta ? "is-done" : "is-miss"}">Abierta</span>
        <span class="view-pill ${f.vistas.Cerrada ? "is-done" : "is-miss"}">Cerrada</span>
        <span class="view-pill ${f.vistas.Potencia ? "is-done" : "is-miss"}">Potencia</span>
        <span class="view-pill ${f.vistas["Panorámica"] ? "is-done" : "is-miss"}">Panorámica</span>
      `
      : `
        <span class="view-pill ${f.vistas.Abierta ? "is-done" : "is-miss"}">Abierta</span>
        <span class="view-pill ${f.vistas.Cerrada ? "is-done" : "is-miss"}">Cerrada</span>
        <span class="view-pill ${f.vistas["Panorámica"] ? "is-done" : "is-miss"}">Panorámica</span>
      `;
    linea2Html = `<div class="list-row-l2">${pastillasHtml}</div>`;
  }

  wrap.innerHTML = `
    <div class="list-row-2l" onclick="toggleFilaListado('${escapeJsAttr(f.codigo)}')">
      <div class="list-row-l1">
        ${iconoHtml}
        <span class="list-row-code${f.completo ? " is-ok" : ""}">${escapeHtml(f.codigoVisible)}</span>
        ${tagNodoHtml}
        <span class="list-row-chev">▾</span>
      </div>
      ${linea2Html}
    </div>
  `;

  if (expandida) {
    const exp = document.createElement("div");
    exp.className = "list-row-expanded";
    const tieneCoords = f.lat !== null && f.lng !== null;
    const latArg = tieneCoords ? f.lat : "null";
    const lngArg = tieneCoords ? f.lng : "null";
    const txtBtnFoto = f.numArchivos > 0 ? "📸 Añadir más" : "📸 Añadir fotos";
    const tieneFotos = f.numArchivos > 0 && Boolean(f.folderId);

    let bloqueFotosHtml = "";
    if (tieneFotos) {
      const linkCarpetaTop = f.folderUrl
        ? `<a href="${f.folderUrl}" target="_blank" class="btn-ui-secondary btn-ui-xs">📂 Carpeta</a>`
        : "";
      bloqueFotosHtml = `
        <div class="list-exp-head">
          <span class="text-[11.5px] font-bold ds-soft">${escapeHtml(plural(f.numArchivos, "foto", "fotos"))} en Drive</span>
          ${linkCarpetaTop}
        </div>
        <div id="expFotos_${escapeHtml(f.codigo)}" class="thumbs mb-2.5">
          <div class="col-span-2 loading-inline-state"><span class="ftth-spinner"></span><span>Cargando fotos...</span></div>
        </div>
      `;
    }

    const addBtn = `<button type="button" class="btn-ui-primary list-exp-btn" onclick="event.stopPropagation(); iniciarCompletarElemento('${escapeJsAttr(f.pueblo)}', '${escapeJsAttr(f.codigo)}', '${escapeJsAttr(f.tipo)}', ${latArg}, ${lngArg})">${txtBtnFoto}</button>`;

    let bloqueAccionesHtml = "";
    if (tieneCoords) {
      const mapsBtn = `<a href="https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}" target="_blank" class="btn-ui-secondary list-exp-btn">🗺️ Google Maps</a>`;
      const verMapaBtn = `<button type="button" class="btn-ui-secondary list-exp-btn" onclick="event.stopPropagation(); saltarDesdeListadoAMapa('${escapeJsAttr(f.pueblo)}', '${escapeJsAttr(f.codigo)}', '${escapeJsAttr(f.tipo)}', ${latArg}, ${lngArg})">📍 Ver en Mapa</button>`;
      bloqueAccionesHtml = `
        <div class="list-exp-actions-3">
          ${mapsBtn}
          ${addBtn}
          ${verMapaBtn}
        </div>
      `;
    } else {
      const carpetaBtn = f.folderUrl && !tieneFotos
        ? `<a href="${f.folderUrl}" target="_blank" class="btn-ui-secondary list-exp-btn">📂 Carpeta</a>`
        : "";
      const clsGrid = carpetaBtn ? "list-exp-actions-2" : "list-exp-actions-1";
      bloqueAccionesHtml = `
        <div class="${clsGrid}">
          ${addBtn}
          ${carpetaBtn}
        </div>
        <div class="list-exp-note-plain">Sin coordenadas en plano</div>
      `;
    }

    exp.innerHTML = `${bloqueFotosHtml}${bloqueAccionesHtml}`;
    wrap.appendChild(exp);

    if (tieneFotos && Array.isArray(filasExpandidasOut)) {
      filasExpandidasOut.push(f);
    }
  }

  return wrap;
}

function crearTarjetaGrupoListado(claseGrupo, icono, titulo, filas, esUnicoNodo = false, filasExpandidasOut = null) {
  const card = document.createElement("div");
  card.className = `list-group-card ${claseGrupo}`;

  const okCount = filas.filter(x => x.completo).length;
  const pendCount = filas.length - okCount;

  const metaHtml = esUnicoNodo
    ? (okCount > 0 ? `<span class="ds-green">Completa</span>` : `<span class="ds-muted">Pendiente</span>`)
    : `<span class="ds-green">${escapeHtml(plural(okCount, "completa", "completas"))}</span> · <span class="ds-muted">${escapeHtml(plural(pendCount, "pendiente", "pendientes"))}</span>`;

  const head = document.createElement("div");
  head.className = "list-group-head";
  head.innerHTML = `
    <span class="list-group-title">${icono} ${escapeHtml(titulo)}${!esUnicoNodo ? ` <span class="list-group-count">(${filas.length})</span>` : ""}</span>
    <span class="list-group-meta">${metaHtml}</span>
  `;
  card.appendChild(head);

  filas.forEach(f => card.appendChild(crearElementoFilaListado(f, false, filasExpandidasOut)));
  return card;
}

function aplicarAnimacionListado(cont) {
  if (!cont || !APP_DATA.listado.animDir || FTTH_STATE.liteMode) {
    APP_DATA.listado.animDir = "";
    return;
  }
  const cls = APP_DATA.listado.animDir === "back" ? "list-anim-back" : "list-anim-in";
  APP_DATA.listado.animDir = "";
  cont.classList.remove("list-anim-in", "list-anim-back");
  void cont.offsetWidth;
  cont.classList.add(cls);
  setTimeout(() => cont.classList.remove("list-anim-in", "list-anim-back"), 210);
}

function lanzarCargaFilasExpandidasListado(filasExpandidas, gen) {
  if (!Array.isArray(filasExpandidas) || !filasExpandidas.length) return;
  filasExpandidas.forEach(fila => {
    cargarFotosFilaExpandida(fila, gen);
  });
}

function renderListadoExcel() {
  const cont = document.getElementById("contenedorListadoExcel");
  const tableWrap = cont ? cont.closest(".excel-table-wrap") : null;
  const filtroBar = document.getElementById("listadoFiltroEstadoBar");
  if (!cont) return;

  // Invalida inmediatamente cualquier carga obsoleta de miniaturas de filas anteriores
  const myGen = ++APP_DATA.listadoThumbGen;
  const filasExpandidas = [];

  if (tableWrap) tableWrap.classList.remove("sectioned-mode");

  const mostrarFiltroEstado = Boolean(APP_DATA.listado.busqueda || APP_DATA.listado.nivel !== "ROOT");
  if (filtroBar) filtroBar.style.display = mostrarFiltroEstado ? "grid" : "none";

  const todas = construirFilasListadoPueblo(APP_DATA.listado.pueblo);

  if (APP_DATA.listado.busqueda) {
    const intent = parsearIntencionBusqueda(APP_DATA.listado.busqueda);
    const puntuadasSinFiltro = [];
    const puntuadas = [];
    todas.forEach(f => {
      const score = puntuarBusquedaListado(f, intent);
      if (score > 0) {
        puntuadasSinFiltro.push({ fila: f, score });
        if (pasaFiltroEstado(f)) puntuadas.push({ fila: f, score });
      }
    });

    puntuadas.sort((a, b) =>
      (b.score - a.score) || (a.fila.numNodo - b.fila.numNodo) || (a.fila.numCaja - b.fila.numCaja) || a.fila.codigo.localeCompare(b.fila.codigo)
    );

    cont.innerHTML = "";
    if (!puntuadas.length) {
      if (puntuadasSinFiltro.length > 0) {
        cont.appendChild(crearEstadoVacioListadoEl(puntuadasSinFiltro.length, `Sin resultados para «${APP_DATA.listado.busqueda}»`));
      } else {
        const empty = document.createElement("div");
        empty.className = "empty-plain-state";
        empty.textContent = `Sin resultados para «${APP_DATA.listado.busqueda}»`;
        cont.appendChild(empty);
      }
      return;
    }

    const vis = puntuadas.slice(0, APP_DATA.listado.limiteBusqueda);
    vis.forEach(x => cont.appendChild(crearElementoFilaListado(x.fila, true, filasExpandidas)));
    if (puntuadas.length > vis.length) {
      const btnMas = document.createElement("button");
      btnMas.type = "button";
      btnMas.className = "btn-ui-secondary btn-block !rounded-none !border-0 !border-t !border-[var(--border)]";
      btnMas.textContent = `Ver más (${vis.length}/${puntuadas.length})`;
      btnMas.onclick = verMasEnListado;
      cont.appendChild(btnMas);
    }
    lanzarCargaFilasExpandidasListado(filasExpandidas, myGen);
    return;
  }

  if (todas.length === 0) {
    if (tableWrap) tableWrap.classList.add("sectioned-mode");
    cont.innerHTML = `<div class="empty-plain-state">Sin plano ni fotos en este pueblo</div>`;
    return;
  }

  const empalmesRA = todas.filter(f => f.tipo === "EMPALME_RA");
  const elementosRedDist = todas.filter(f => f.tipo !== "EMPALME_RA");

  const mapaNodos = new Map();
  elementosRedDist.forEach(f => {
    const key = f.nodo || `Nodo ${String(f.numNodo).padStart(2, "0")}`;
    if (!mapaNodos.has(key)) mapaNodos.set(key, { nombre: key, numNodo: f.numNodo, items: [] });
    mapaNodos.get(key).items.push(f);
  });
  const listaNodos = Array.from(mapaNodos.values()).sort((a, b) => (a.numNodo - b.numNodo) || a.nombre.localeCompare(b.nombre));

  if (APP_DATA.listado.nivel === "ROOT") {
    cont.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "elem-cat-list";

    const vRA = empalmesRA.filter(x => x.completo).length;
    const pRA = empalmesRA.length - vRA;
    const cRA = document.createElement("div");
    cRA.className = "elem-cat-card";
    cRA.onclick = () => navegarNivelListado("RA");
    cRA.innerHTML = `
      <div class="elem-cat-left">
        ${construirIconoDiseno3Html("EMPALME_RA", { hechas: vRA, total: Math.max(1, empalmesRA.length), completo: empalmesRA.length > 0 && pRA === 0 })}
        <div class="min-w-0">
          <div class="elem-cat-title">Empalmes R.A.</div>
          <div class="elem-cat-meta">${empalmesRA.length} total · <span class="ds-green">${escapeHtml(plural(vRA, "completa", "completas"))}</span> · ${escapeHtml(plural(pRA, "pendiente", "pendientes"))}</div>
        </div>
      </div>
      <span class="ds-muted text-[18px] font-bold">›</span>
    `;
    wrap.appendChild(cRA);

    const vN = elementosRedDist.filter(x => x.completo).length;
    const pN = elementosRedDist.length - vN;
    const cN = document.createElement("div");
    cN.className = "elem-cat-card";
    cN.onclick = () => navegarNivelListado("NODOS");
    cN.innerHTML = `
      <div class="elem-cat-left">
        ${construirIconoDiseno3Html("NODO", { hechas: vN, total: Math.max(1, elementosRedDist.length), completo: elementosRedDist.length > 0 && pN === 0 })}
        <div class="min-w-0">
          <div class="elem-cat-title">Nodos</div>
          <div class="elem-cat-meta">${escapeHtml(plural(listaNodos.length, "nodo", "nodos"))} · <span class="ds-green">${escapeHtml(plural(vN, "completa", "completas"))}</span> · ${escapeHtml(plural(pN, "pendiente", "pendientes"))}</div>
        </div>
      </div>
      <span class="ds-muted text-[18px] font-bold">›</span>
    `;
    wrap.appendChild(cN);

    cont.appendChild(wrap);
    aplicarAnimacionListado(cont);
    return;
  }

  if (APP_DATA.listado.nivel === "RA") {
    const filas = empalmesRA.filter(f => pasaFiltroEstado(f)).sort((a, b) => (a.numCaja - b.numCaja) || a.codigo.localeCompare(b.codigo));
    cont.innerHTML = "";

    const bar = document.createElement("div");
    bar.className = "list-subbar";
    bar.innerHTML = `
      <button type="button" class="btn-ui-secondary btn-ui-sm" onclick="retrocederNivelListado()">‹ Atrás</button>
      <span class="text-[12.5px] font-extrabold ds-accent-soft">Empalmes R.A. (${filas.length})</span>
      <span></span>
    `;
    cont.appendChild(bar);

    if (!filas.length) {
      cont.appendChild(crearEstadoVacioListadoEl(empalmesRA.length, "Sin empalmes R.A. en este pueblo"));
      aplicarAnimacionListado(cont);
      return;
    }

    filas.forEach(f => cont.appendChild(crearElementoFilaListado(f, false, filasExpandidas)));
    aplicarAnimacionListado(cont);
    lanzarCargaFilasExpandidasListado(filasExpandidas, myGen);
    return;
  }

  if (APP_DATA.listado.nivel === "NODOS") {
    cont.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "list-subbar";
    bar.innerHTML = `
      <button type="button" class="btn-ui-secondary btn-ui-sm" onclick="retrocederNivelListado()">‹ Atrás</button>
      <span class="text-[12.5px] font-extrabold ds-accent-soft">Nodos (${listaNodos.length})</span>
      <span></span>
    `;
    cont.appendChild(bar);

    const nodosFiltrados = listaNodos.filter(n => {
      if (APP_DATA.listado.filtroEstado === "PENDIENTES") return n.items.some(x => !x.completo);
      if (APP_DATA.listado.filtroEstado === "COMPLETADAS") return n.items.some(x => x.completo);
      return true;
    });

    if (!nodosFiltrados.length) {
      cont.appendChild(crearEstadoVacioListadoEl(listaNodos.length, "Sin nodos en este pueblo"));
      aplicarAnimacionListado(cont);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "elem-cat-list";
    nodosFiltrados.forEach(n => {
      const okCount = n.items.filter(x => x.completo).length;
      const pendCount = n.items.length - okCount;
      const todoOk = pendCount === 0 && n.items.length > 0;
      const card = document.createElement("div");
      card.className = "elem-cat-card";
      card.onclick = () => navegarNivelListado("NODO_DETALLE", n.nombre);
      card.innerHTML = `
        <div class="elem-cat-left">
          ${construirIconoDiseno3Html("NODO", { hechas: okCount, total: Math.max(1, n.items.length), completo: todoOk })}
          <div class="min-w-0">
            <div class="elem-cat-title">${escapeHtml(n.nombre)}</div>
            <div class="elem-cat-meta"><span class="ds-green">${escapeHtml(plural(okCount, "completa", "completas"))}</span> · ${escapeHtml(plural(pendCount, "pendiente", "pendientes"))}</div>
          </div>
        </div>
        <span class="ds-muted text-[18px] font-bold">›</span>
      `;
      wrap.appendChild(card);
    });
    cont.appendChild(wrap);
    aplicarAnimacionListado(cont);
    return;
  }

  const nodoObj = listaNodos.find(n => n.nombre === APP_DATA.listado.nodoSeleccionado);
  if (!nodoObj) {
    APP_DATA.listado.nivel = "NODOS";
    APP_DATA.listado.entradoPorGps = false;
    renderListadoExcel();
    return;
  }

  const filaPropioNodo = nodoObj.items.find(x => x.tipo === "NODO") || null;
  const mostrarNodo = Boolean(filaPropioNodo && pasaFiltroEstado(filaPropioNodo));
  const empNodo = nodoObj.items.filter(x => x.tipo === "EMPALME_RD" && pasaFiltroEstado(x)).sort((a, b) => a.numCaja - b.numCaja);
  const ctoNodo = nodoObj.items.filter(x => x.tipo === "CTO" && pasaFiltroEstado(x)).sort((a, b) => a.numCaja - b.numCaja);

  const okNodoTotal = nodoObj.items.filter(x => x.completo).length;
  const pendNodoTotal = nodoObj.items.length - okNodoTotal;
  const txtBack = APP_DATA.listado.entradoPorGps ? "‹ Todos los nodos" : "‹ Atrás";

  if (tableWrap) tableWrap.classList.add("sectioned-mode");
  cont.innerHTML = "";

  const bar = document.createElement("div");
  bar.className = "list-subbar-standalone";
  bar.innerHTML = `
    <button type="button" class="btn-ui-secondary btn-ui-sm" onclick="retrocederNivelListado()">${txtBack}</button>
    <span class="text-[13px] font-extrabold ds-accent-soft">${escapeHtml(nodoObj.nombre)}</span>
    <span class="text-[10.5px] font-mono"><span class="ds-green font-bold">${escapeHtml(plural(okNodoTotal, "completa", "completas"))}</span> · <span class="ds-muted font-bold">${escapeHtml(plural(pendNodoTotal, "pendiente", "pendientes"))}</span></span>
  `;
  cont.appendChild(bar);

  if (!mostrarNodo && empNodo.length === 0 && ctoNodo.length === 0) {
    cont.appendChild(crearEstadoVacioListadoEl(nodoObj.items.length, "Sin elementos en este nodo"));
    aplicarAnimacionListado(cont);
    return;
  }

  if (mostrarNodo) cont.appendChild(crearTarjetaGrupoListado("group-nodo", "🏢", "Nodo", [filaPropioNodo], true, filasExpandidas));
  if (empNodo.length > 0) cont.appendChild(crearTarjetaGrupoListado("group-emp", "🔀", "Empalmes R.D.", empNodo, false, filasExpandidas));
  if (ctoNodo.length > 0) cont.appendChild(crearTarjetaGrupoListado("group-cto", "📦", "CTOs", ctoNodo, false, filasExpandidas));
  aplicarAnimacionListado(cont);
  lanzarCargaFilasExpandidasListado(filasExpandidas, myGen);
}

function toggleFilaListado(codigo) {
  APP_DATA.listado.expandidoCodigo = APP_DATA.listado.expandidoCodigo === codigo ? null : codigo;
  renderListadoExcel();
}

function pintarMiniaturasFilaExpandida(grid, fila, fotos, gen) {
  if (APP_DATA.listadoThumbGen !== gen) return;
  _fotosListadoExpandidoCtx = { pueblo: fila.pueblo, codigo: fila.codigo, tipo: fila.tipo, fotos };
  if (!fotos.length) {
    grid.innerHTML = `<div class="col-span-2 empty-plain-state !py-2">Sin fotos en Drive</div>`;
    return;
  }
  grid.innerHTML = "";
  fotos.forEach((f, idx) => {
    const cachedSrc = APP_DATA.driveThumbUrls.get(f.fileId) || "";
    const imgId = `expImg_${f.fileId}`;
    const loadId = `expLoad_${f.fileId}`;
    const errId = `expErr_${f.fileId}`;

    const card = document.createElement("div");
    card.className = "thumb-card";
    card.innerHTML = `
      <button type="button" class="dots-btn" onclick="abrirDotsFotoDriveExterno(event, '${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(fila.pueblo)}', '${escapeJsAttr(fila.codigo)}', false)">⋮</button>
      <div class="thumb-media-wrap">
        <div class="thumb-img-box">
          <img id="${imgId}" src="${cachedSrc}" style="display:${cachedSrc ? "block" : "none"};" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(fila.codigoVisible)}', ${idx}, 'LISTADO')" />
          <div id="${loadId}" class="thumb-img-loading" style="display:${cachedSrc ? "none" : "flex"};"><span class="ftth-spinner ftth-spinner-xs"></span></div>
          <button type="button" id="${errId}" class="thumb-img-error" style="display:none;" onclick="event.stopPropagation(); reintentarMiniaturaDrive('${escapeJsAttr(f.fileId)}', '${imgId}', '${loadId}', '${errId}')">
            <span>⚠️ Error</span>
            <span>Reintentar</span>
          </button>
        </div>
        <div class="thumb-caption-plain"><span class="truncate">${escapeHtml(f.vistaDisplay)}</span></div>
      </div>
    `;
    grid.appendChild(card);
  });

  cargarImagenesDriveProgresivamente(
    fotos,
    f => document.getElementById("expImg_" + f.fileId),
    {
      concurrency: DRIVE_THUMB_CONCURRENCY,
      timeoutMs: DRIVE_THUMB_TIMEOUT_MS,
      isCancelled: () => (
        APP_DATA.listadoThumbGen !== gen ||
        FTTH_STATE.tabActual !== "listado" ||
        APP_DATA.listado.expandidoCodigo !== fila.codigo
      ),
      onSuccess: f => {
        const ld = document.getElementById("expLoad_" + f.fileId);
        const er = document.getElementById("expErr_" + f.fileId);
        if (ld) ld.style.display = "none";
        if (er) er.style.display = "none";
      },
      onError: f => {
        const ld = document.getElementById("expLoad_" + f.fileId);
        const er = document.getElementById("expErr_" + f.fileId);
        if (ld) ld.style.display = "none";
        if (er) er.style.display = "flex";
      }
    }
  );
}

async function cargarFotosFilaExpandida(fila, gen = APP_DATA.listadoThumbGen) {
  if (!fila || APP_DATA.listadoThumbGen !== gen) return;
  const grid = document.getElementById("expFotos_" + fila.codigo);
  if (!grid) return;

  const ckRec = `${fila.pueblo}|${fila.codigo}`;
  const rec = _expFotosRecienCache.get(ckRec);
  if (rec && (Date.now() - rec.ts) < 20000) {
    pintarMiniaturasFilaExpandida(grid, fila, rec.fotos, gen);
    return;
  }

  if (!fila.folderId || fila.numArchivos === 0) return;

  if (!navigator.onLine) {
    grid.innerHTML = `<div class="col-span-2 info-plain-text is-warn text-center py-2">Sin conexión para cargar fotos.</div>`;
    return;
  }

  try {
    const meta = await apiGet({
      action: "getFotosElemento",
      folderId: fila.folderId,
      codigo: fila.codigo,
      soloMeta: "1",
      provincia: obtenerProvinciaDePueblo(fila.pueblo),
      pueblo: fila.pueblo
    }, 15000);

    if (APP_DATA.listadoThumbGen !== gen || APP_DATA.listado.expandidoCodigo !== fila.codigo) return;

    const fotos = normalizarEtiquetasListaNube((meta && meta.fotos) || []);
    _expFotosRecienCache.set(ckRec, { ts: Date.now(), fotos });

    if (meta && "elementoActualizado" in meta) {
      const estadoReal = meta.elementoActualizado || null;
      const cambio = await actualizarCacheLocalElementoDrive(fila.pueblo, fila.codigo, estadoReal);
      if (cambio) {
        invalidarCacheDriveCaja(fila.pueblo, fila.codigo);
        if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
        if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.pueblo === fila.pueblo) {
          renderListadoExcel();
          return;
        }
      }
    }

    const gridNow = document.getElementById("expFotos_" + fila.codigo);
    if (gridNow && APP_DATA.listadoThumbGen === gen) {
      pintarMiniaturasFilaExpandida(gridNow, fila, fotos, gen);
    }
  } catch (_) {
    if (APP_DATA.listadoThumbGen !== gen) return;
    const gridNow = document.getElementById("expFotos_" + fila.codigo);
    if (gridNow) {
      gridNow.innerHTML = `
        <div class="col-span-2 flex flex-col items-center gap-2 py-2">
          <span class="info-plain-text is-warn">No se pudieron cargar las fotos.</span>
          <button type="button" class="btn-ui-secondary btn-ui-xs" onclick="event.stopPropagation(); renderListadoExcel()">🔄 Reintentar</button>
        </div>
      `;
    }
  }
}

// ==================== MOVER / RENOMBRAR / BORRAR EN DRIVE (SIN confirm() NATIVO) ====================
function abrirModalMoverFotoDrive(fileId, vistaActual, puebloOrigen, codigoOrigen) {
  cerrarFlotantes();
  const info = normalizarCodigoStrict(codigoOrigen) || { tipo: "CTO", numNodo: 1, numCaja: 1, prefijo: "" };
  const provOrigen = obtenerProvinciaDePueblo(puebloOrigen);

  const vNorm = normTexto(vistaActual || "Cerrada");
  let vistaBase = "Cerrada";
  if (vNorm.includes("abierta")) vistaBase = "Abierta";
  else if (vNorm.includes("cerrada")) vistaBase = "Cerrada";
  else if (vNorm.includes("potencia")) vistaBase = "Potencia";
  else if (vNorm.includes("panoram")) vistaBase = "Panorámica";

  if (!esElementoConPotencia(info.tipo) && vistaBase === "Potencia") {
    vistaBase = "Abierta";
  }

  APP_DATA.moverModalCtx = {
    fileId,
    puebloOrigen,
    provinciaOrigen: provOrigen,
    codigoOrigen,
    puebloDestino: puebloOrigen,
    provinciaDestino: provOrigen,
    tipo: info.tipo || "CTO",
    numNodo: info.numNodo || 1,
    numCaja: info.numCaja || 1,
    prefijoRA: info.prefijo || obtenerPrefijoDePueblo(puebloOrigen),
    vista: vistaBase
  };

  document.getElementById("txtMoverPueblo").textContent = `${puebloOrigen} (${provOrigen})`;
  document.getElementById("cajaColisionMover").style.display = "none";
  document.getElementById("botonesMoverNormal").style.display = "block";
  document.getElementById("botonesMoverColision").style.display = "none";

  renderizarControlesModalMover();
  abrirModalResetScroll("moverFotoModal");
}

function renderizarControlesModalMover() {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;

  actualizarPreviewModalMover();

  const wCont = document.getElementById("moverWheelContainer");
  if (wCont && window.FTTH_WHEEL) {
    wCont.innerHTML = window.FTTH_WHEEL.buildHtml("mover");
    window.FTTH_WHEEL.mount({
      prefixId: "mover",
      state: { tipo: ctx.tipo, numNodo: ctx.numNodo, numCaja: ctx.numCaja, prefijoRA: ctx.prefijoRA },
      onCommit: (nextState, changedCol) => {
        ctx.tipo = nextState.tipo;
        ctx.numNodo = nextState.numNodo;
        ctx.numCaja = nextState.numCaja;
        ctx.prefijoRA = nextState.prefijoRA;
        if (changedCol === "tipo") {
          if (!esElementoConPotencia(ctx.tipo) && ctx.vista === "Potencia") ctx.vista = "Abierta";
          renderizarChipsVistaModalMover();
        }
        actualizarPreviewModalMover();
      }
    });
  }

  renderizarChipsVistaModalMover();
}

function actualizarPreviewModalMover() {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;
  const cod = construirCodigoElemento(ctx.tipo, ctx.numNodo, ctx.numCaja, ctx.prefijoRA);
  const prevEl = document.getElementById("moverPreviewCodigo");
  if (prevEl) prevEl.textContent = formatearTituloElemento(ctx.tipo, cod);
}

function renderizarChipsVistaModalMover() {
  const ctx = APP_DATA.moverModalCtx;
  const cCont = document.getElementById("moverChipsContainer");
  if (!ctx || !cCont) return;

  const esCto = esElementoConPotencia(ctx.tipo);
  if (!esCto && ctx.vista === "Potencia") ctx.vista = "Abierta";
  const vistasDisp = esCto ? VISTAS_CTO : VISTAS_NO_CTO;
  const cls = esCto ? "view-chips-4" : "view-chips-3";

  const chips = vistasDisp.map(v => {
    const act = ctx.vista === v.val ? " active" : "";
    return `<button type="button" class="btn-ui-secondary v-chip${act}" onclick="elegirVistaModalMover('${v.val}')">${escapeHtml(v.val)}</button>`;
  }).join("");

  cCont.innerHTML = `<div class="${cls} !mt-0">${chips}</div>`;
}

function elegirVistaModalMover(vista) {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;
  if (!esElementoConPotencia(ctx.tipo) && vista === "Potencia") return;
  ctx.vista = vista;
  renderizarChipsVistaModalMover();
}

function cerrarModalMover() {
  document.getElementById("moverFotoModal").style.display = "none";
  APP_DATA.moverModalCtx = null;
}
window.cerrarModalMover = cerrarModalMover;

async function confirmarAccionModalMover(modo) {
  if (window.FTTH_WHEEL && typeof window.FTTH_WHEEL.flush === "function") window.FTTH_WHEEL.flush();
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;

  if (!esElementoConPotencia(ctx.tipo) && ctx.vista === "Potencia") {
    ctx.vista = "Abierta";
  }

  const codigoDestino = construirCodigoElemento(ctx.tipo, ctx.numNodo, ctx.numCaja, ctx.prefijoRA);
  const btn = document.getElementById("btnConfirmarMover");
  const botonesCol = Array.from(document.querySelectorAll("#botonesMoverColision button"));
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Guardando..."; }
  botonesCol.forEach(b => { b.disabled = true; });

  try {
    const res = await apiPost({
      action: "gestionarFotoRed",
      subAction: "mover",
      fileId: ctx.fileId,
      puebloOrigen: ctx.puebloOrigen,
      provinciaOrigen: ctx.provinciaOrigen,
      puebloDestino: ctx.puebloDestino,
      provinciaDestino: ctx.provinciaDestino,
      codigoDestino,
      vistaDestino: ctx.vista,
      forzarSustitucion: modo === "sustituir",
      modoDuplicado: modo === "mantener" ? "mantener" : "sustituir"
    }, 25000);

    if (res && res.colision) {
      document.getElementById("textoColisionMover").textContent = res.mensaje;
      document.getElementById("imgColisionMover").src = res.fotoExistente?.base64 || "";
      document.getElementById("linkDriveColision").href = res.fotoExistente?.folderUrl || "#";
      document.getElementById("cajaColisionMover").style.display = "block";
      document.getElementById("botonesMoverNormal").style.display = "none";
      document.getElementById("botonesMoverColision").style.display = "grid";
      return;
    }

    if (!res || !res.ok) throw new Error(res?.error || "Error al guardar");

    invalidarCacheDriveCaja(ctx.puebloOrigen, ctx.codigoOrigen);
    invalidarCacheDriveCaja(ctx.puebloDestino, codigoDestino);
    _expFotosRecienCache.delete(`${ctx.puebloOrigen}|${ctx.codigoOrigen}`);
    _expFotosRecienCache.delete(`${ctx.puebloDestino}|${codigoDestino}`);

    await actualizarCacheLocalElementoDrive(ctx.puebloDestino, codigoDestino, res.elementoActualizado);
    if (ctx.puebloOrigen !== ctx.puebloDestino || ctx.codigoOrigen !== codigoDestino) {
      if (FTTH_STATE.registrosDriveFetchedAt) delete FTTH_STATE.registrosDriveFetchedAt[ctx.puebloOrigen];
      await cargarRegistroDrivePueblo(false);
    }

    todasLasTarjetas().forEach(c => {
      if (
        (c.pueblo === ctx.puebloOrigen && c.codigo === ctx.codigoOrigen) ||
        (c.pueblo === ctx.puebloDestino && c.codigo === codigoDestino)
      ) {
        if (c.folderId) cargarFotosNubeEnTarjeta(c);
      }
    });

    cerrarModalMover();
    mostrarToast(`✅ Guardado: ${res.nuevoNombre}`);
    if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
    if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
  } catch (err) {
    mostrarToast("Error: " + (err.message || err), 3500);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "💾 Guardar cambios"; }
    botonesCol.forEach(b => { b.disabled = false; });
  }
}

async function eliminarFotoDeDrive(fileId, pueblo, codigo) {
  cerrarFlotantes();
  if (!fileId || APP_DATA.deletingDriveIds.has(fileId)) return false;

  const confirmado = await mostrarConfirmDialog({
    icon: "🗑️",
    title: "¿Borrar esta foto de Drive?",
    message: "Se enviará a la papelera de Google Drive.",
    cancelText: "Cancelar",
    okText: "Borrar",
    okTone: "danger"
  });
  if (!confirmado) return false;

  APP_DATA.deletingDriveIds.add(fileId);
  mostrarToast("⏳ Borrando foto de Drive...", 2600);

  try {
    const copiasAfectadas = [];
    todasLasTarjetas().forEach(c => {
      c.fotos.forEach(f => {
        if (f.sourceCloudFileId === fileId && !f.blobId) copiasAfectadas.push(f);
      });
    });
    if (copiasAfectadas.length > 0) {
      const b64Cache = await obtenerBase64CacheDriveSinPrefijo(fileId);
      if (b64Cache) {
        const bytes = base64ToBytes(b64Cache);
        const blobId = generarUid("blob");
        const okSave = await idbSaveImageBlob(blobId, bytes, "image/jpeg");
        if (okSave) {
          asegurarBlobUrl(blobId, new Blob([bytes], { type: "image/jpeg" }));
          copiasAfectadas.forEach(f => {
            f.blobId = blobId;
            f.sourceCloudFileId = "";
          });
        }
      }
    }

    const res = await apiPost({
      action: "gestionarFotoRed",
      subAction: "eliminar",
      fileId,
      puebloOrigen: pueblo,
      provinciaOrigen: obtenerProvinciaDePueblo(pueblo)
    }, 20000);

    if (!res || !res.ok) throw new Error(res?.error || "No se pudo borrar");

    invalidarCacheDriveCaja(pueblo, codigo);
    _expFotosRecienCache.delete(`${pueblo}|${codigo}`);
    APP_DATA.driveThumbUrls.delete(fileId);
    APP_DATA.driveDHashCache.delete(fileId);
    await idbDelete("drive_thumbs", fileId);
    await idbDelete("drive_dhash", fileId);
    await actualizarCacheLocalElementoDrive(pueblo, codigo, res.elementoActualizado);

    let cambioCaptura = copiasAfectadas.length > 0;
    todasLasTarjetas().forEach(c => {
      if (Array.isArray(c.cloudFotos) && c.cloudFotos.some(cf => cf.fileId === fileId)) {
        c.cloudFotos = c.cloudFotos.filter(cf => cf.fileId !== fileId);
        if (c.folderId) cargarFotosNubeEnTarjeta(c);
        cambioCaptura = true;
      }
    });
    if (cambioCaptura) await guardarSesionYRender();

    const fm = document.getElementById("fotosDriveModal");
    if (fm && fm.style.display === "flex" && _fotosDriveModalCtx.codigo === codigo) {
      window.abrirModalFotosDrive(pueblo, codigo, _fotosDriveModalCtx.tipo);
    }

    mostrarToast("🗑️ Foto borrada");
    if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
    if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
    return true;
  } catch (err) {
    mostrarToast("Error borrando: " + (err.message || err), 3500);
    return false;
  } finally {
    APP_DATA.deletingDriveIds.delete(fileId);
  }
}