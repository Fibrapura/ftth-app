// ============================================================================
// FTTH STUDIO PRO v5.5 — APP.JS COMPLETO (PARTE 1 DE 3)
// Estado global, arranque, recepción de fotos compartidas APK v5.5,
// swipe horizontal sin tirones, Drag&Drop PC, pila Atrás, cámara, galería,
// Potencia y cierre individual de caja
// ============================================================================

const APP_DATA = {
  cajaCard: null,
  lotesCards: [],
  vistaPendienteInput: "Cerrada",
  proximaFotoEsExtra: false,
  targetScopeInput: "caja", // "caja" | "lotes"
  targetCardIdInput: null,
  addFotoCtx: null,
  reemplazoBorrosaCtx: null,
  cardPendienteDesbloqueoId: null,
  cardPendienteCerrarId: null,
  vaciarScopePendiente: "caja",
  ruletaAbiertaCardId: null,
  vistaMenuCtx: null,
  dotsMenuCtx: null,
  consolidacionPendienteOcr: false,
  tabAnimTimer: null,
  swipeTabsActive: false,
  blobCleanupTimer: null,
  blobUrls: new Map(),
  driveThumbUrls: new Map(),
  dupCache: new Map(),
  precheckTimer: null,
  precheckEnVuelo: false,
  precheckAgotado: false,
  precheckTimeoutTimer: null,
  ocrQueue: [],
  ocrRunning: false,
  subiendo: false,
  subiendoClaves: new Set(),
  confirmacionPendiente: null,
  colaOffline: [],
  historial: [],
  navStack: [],
  notifPendiente: null,
  appInicializada: false,
  sharedBatchPendiente: null,
  sharedImportando: false,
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

const ORDEN_TABS = ["caja", "lotes", "mapa"];

const VISTAS_CTO = [
  { val: "Abierta", short: "Abi", opcional: false },
  { val: "Cerrada", short: "Cer", opcional: false },
  { val: "Potencia", short: "Pot", opcional: false },
  { val: "Panorámica", short: "Pan", opcional: false }
];

const VISTAS_NO_CTO = [
  { val: "Abierta", short: "Abi", opcional: false },
  { val: "Panorámica", short: "Pan", opcional: false },
  { val: "Cerrada", short: "Cer", opcional: true }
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
  const arr = [];
  if (APP_DATA.cajaCard) arr.push(APP_DATA.cajaCard);
  if (Array.isArray(APP_DATA.lotesCards)) arr.push(...APP_DATA.lotesCards);
  return arr;
}

function buscarTarjetaPorId(cardId) {
  if (!cardId) return null;
  if (APP_DATA.cajaCard && APP_DATA.cajaCard.id === cardId) return APP_DATA.cajaCard;
  return APP_DATA.lotesCards.find(c => c.id === cardId) || null;
}

function esTarjetaEnCaja(cardId) {
  return Boolean(APP_DATA.cajaCard && APP_DATA.cajaCard.id === cardId);
}

function eliminarTarjetaPorId(cardId) {
  if (APP_DATA.cajaCard && APP_DATA.cajaCard.id === cardId) {
    APP_DATA.cajaCard = null;
  } else {
    APP_DATA.lotesCards = APP_DATA.lotesCards.filter(c => c.id !== cardId);
  }
}

function obtenerClaveElementoCard(card) {
  if (!card || !card.pueblo || !card.codigo) return "";
  return `${normTexto(card.pueblo)}|${String(card.codigo).trim().toUpperCase()}`;
}

function buscarDuplicadoEnOtraPestana(card) {
  const clave = obtenerClaveElementoCard(card);
  if (!clave) return null;
  if (esTarjetaEnCaja(card.id)) {
    const match = APP_DATA.lotesCards.find(c => obtenerClaveElementoCard(c) === clave);
    return match ? { card: match, scopeOtro: "lotes", nombreOtro: "Varias cajas" } : null;
  }
  if (APP_DATA.cajaCard && obtenerClaveElementoCard(APP_DATA.cajaCard) === clave) {
    return { card: APP_DATA.cajaCard, scopeOtro: "caja", nombreOtro: "Una caja" };
  }
  return null;
}

function fusionarTarjetaEnDestino(dest, origen) {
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
  if (origen.bloqueadaCompletar) dest.bloqueadaCompletar = true;
  if (origen.editadoManual) dest.editadoManual = true;
  if (origen.identidadFijada) dest.identidadFijada = true;
  if (origen.dxfAsignado) dest.dxfAsignado = true;
  if (origen.folderId && !dest.folderId) {
    dest.folderId = origen.folderId;
    dest.folderUrl = origen.folderUrl;
  }
  if (Array.isArray(origen.cloudFotos) && origen.cloudFotos.length > 0) {
    const existentes = new Set((dest.cloudFotos || []).map(x => x.fileId));
    if (!Array.isArray(dest.cloudFotos)) dest.cloudFotos = [];
    origen.cloudFotos.forEach(cf => {
      if (!existentes.has(cf.fileId)) dest.cloudFotos.push(cf);
    });
  }
  const idsExistentes = new Set(dest.fotos.map(x => x.id));
  origen.fotos.forEach(f => {
    if (!idsExistentes.has(f.id)) {
      f.ancladaEnCardId = esTarjetaEnCaja(dest.id) ? dest.id : null;
      dest.fotos.push(f);
    }
  });
  dest.separadaManual = false;
  recalcularIdentidadYAlertasTarjeta(dest);
}

function fusionarTarjetaEnVariasCajas(cardSaliente) {
  if (!cardSaliente) return;
  const clave = obtenerClaveElementoCard(cardSaliente);
  const existente = clave
    ? APP_DATA.lotesCards.find(c => obtenerClaveElementoCard(c) === clave)
    : null;

  if (existente) {
    fusionarTarjetaEnDestino(existente, cardSaliente);
  } else {
    cardSaliente.fotos.forEach(f => { f.ancladaEnCardId = null; });
    APP_DATA.lotesCards.unshift(cardSaliente);
  }
}

function hayAlgunModalAbierto() {
  const overlays = document.querySelectorAll(".modal-overlay");
  for (let i = 0; i < overlays.length; i++) {
    if (overlays[i].style.display === "flex") return true;
  }
  return false;
}

function resetearScrollVista(paneId) {
  const el = document.getElementById(paneId);
  if (el) {
    el.scrollTop = 0;
    requestAnimationFrame(() => { el.scrollTop = 0; });
  }
}

function esTarjetaLeyendoOcr(card) {
  if (!card) return false;
  return (card.fotos || []).some(f => !f.cargando && (f.ocrEstado === "leyendo" || f.rescateActivo || f.dbmLeyendo));
}

function actualizarIndicadorLecturaEnTarjetaDOM(card) {
  if (!card) return;
  const btn = document.getElementById(`btnReleer_${card.id}`);
  if (!btn) return;
  const leyendo = esTarjetaLeyendoOcr(card);
  btn.classList.toggle("is-reading", leyendo);
  btn.textContent = leyendo ? "⚡ Leyendo..." : "🔄 Releer";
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

function configurarCierreMenusFlotantesAlScroll() {
  const onScroll = () => {
    const vm = document.getElementById("vistaSelectorFloatMenu");
    if (vm && vm.style.display === "block" && typeof window.cerrarMenuSelectorVista === "function") {
      window.cerrarMenuSelectorVista();
    }
    const dm = document.getElementById("dotsFloatMenu");
    if (dm && dm.style.display === "block" && typeof window.cerrarMenuDotsFlotante === "function") {
      window.cerrarMenuDotsFlotante();
    }
  };
  ["vistaCaja", "vistaLotes", "vistaListado"].forEach(id => {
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
      programarPrecheckDuplicadosDrive(400);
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
  programarPrecheckDuplicadosDrive(400);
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
};

window.onGpsActualizado = function (gps) {
  if (typeof actualizarMarcadorUsuarioMapa === "function") {
    actualizarMarcadorUsuarioMapa(gps);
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
    programarPrecheckDuplicadosDrive(500);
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
    if (!esTarjetaEnCaja(cid)) {
      fusionarTarjetasLotesSiCorresponde(cid);
    }
    if (APP_DATA.consolidacionPendienteOcr) {
      APP_DATA.consolidacionPendienteOcr = false;
      consolidarTarjetasTrasOcr();
    }
    guardarSesionYRender();
    programarPrecheckDuplicadosDrive(400);
  }
};

// ==================== RECEPCIÓN FOTOS COMPARTIDAS ANDROID (APK v5.5) ====================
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

function setEstadoCargandoModalCompartidas(cargando, texto = "⏳ Importando fotos...") {
  const btnCaja = document.getElementById("btnSharedDestinoCaja");
  const btnLotes = document.getElementById("btnSharedDestinoLotes");
  const btnCancel = document.getElementById("btnSharedCancelar");
  const estadoEl = document.getElementById("estadoSharedPhotosModal");

  if (btnCaja) btnCaja.disabled = Boolean(cargando);
  if (btnLotes) btnLotes.disabled = Boolean(cargando);
  if (btnCancel) btnCancel.disabled = Boolean(cargando);
  if (estadoEl) {
    estadoEl.style.display = cargando ? "block" : "none";
    estadoEl.textContent = texto;
  }
}

function abrirModalFotosCompartidas(batch) {
  if (!batch || !Array.isArray(batch.files) || batch.files.length === 0) return;

  if (APP_DATA.sharedBatchPendiente && APP_DATA.sharedBatchPendiente.batchId && APP_DATA.sharedBatchPendiente.batchId !== batch.batchId) {
    limpiarLoteCompartidoNativo(APP_DATA.sharedBatchPendiente.batchId);
  }

  APP_DATA.sharedBatchPendiente = batch;
  APP_DATA.sharedImportando = false;

  cerrarFlotantes();
  if (document.getElementById("zoomModal")?.style.display === "flex" && typeof cerrarZoom === "function") {
    cerrarZoom();
  }

  const total = batch.files.length;
  const titEl = document.getElementById("tituloSharedPhotosModal");
  if (titEl) {
    titEl.textContent = total === 1
      ? "📥 Has compartido 1 foto"
      : `📥 Has compartido ${total} fotos`;
  }

  setEstadoCargandoModalCompartidas(false);
  abrirModalResetScroll("sharedPhotosModal");
}

function comprobarFotosCompartidasPendientes() {
  if (!APP_DATA.appInicializada || APP_DATA.sharedImportando) return;
  if (!FTTH_STATE.pin || esPinModalBloqueando()) return;
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.consumePendingSharedBatch !== "function") return;

  try {
    const raw = window.AndroidFTTH.consumePendingSharedBatch();
    if (!raw || typeof raw !== "string" || !raw.trim()) return;
    const batch = JSON.parse(raw);
    if (!batch || !batch.batchId || !Array.isArray(batch.files) || batch.files.length === 0) {
      if (batch && batch.batchId) limpiarLoteCompartidoNativo(batch.batchId);
      return;
    }
    abrirModalFotosCompartidas(batch);
  } catch (_) {}
}

window.onAndroidSharedPhotosReady = function () {
  comprobarFotosCompartidasPendientes();
};

function cerrarModalFondoCompartidas(event) {
  if (APP_DATA.sharedImportando) return;
  if (event && event.target !== event.currentTarget) return;
  if (Date.now() - (window.__ftthModalOpenedAt || 0) < 320) return;
  cancelarFotosCompartidas();
}

function cancelarFotosCompartidas() {
  if (APP_DATA.sharedImportando) return;
  const modal = document.getElementById("sharedPhotosModal");
  if (modal) modal.style.display = "none";

  const batch = APP_DATA.sharedBatchPendiente;
  APP_DATA.sharedBatchPendiente = null;
  setEstadoCargandoModalCompartidas(false);

  if (batch && batch.batchId) {
    limpiarLoteCompartidoNativo(batch.batchId);
  }
}
window.cancelarFotosCompartidas = cancelarFotosCompartidas;

async function elegirDestinoFotosCompartidas(destino) {
  if (APP_DATA.sharedImportando) return;
  const batch = APP_DATA.sharedBatchPendiente;
  if (!batch || !Array.isArray(batch.files) || batch.files.length === 0) {
    cancelarFotosCompartidas();
    return;
  }

  APP_DATA.sharedImportando = true;
  const total = batch.files.length;
  setEstadoCargandoModalCompartidas(
    true,
    total === 1 ? "⏳ Importando 1 foto..." : `⏳ Importando ${total} fotos...`
  );

  const filesDescargados = [];

  try {
    for (let i = 0; i < batch.files.length; i++) {
      const item = batch.files[i];
      if (!item || !item.url) continue;

      if (total >= 4) {
        setEstadoCargandoModalCompartidas(true, `⏳ Importando ${i + 1} de ${total}...`);
      }

      try {
        const resp = await fetch(item.url, { cache: "no-store" });
        if (!resp || !resp.ok) continue;
        const blob = await resp.blob();
        if (!blob || blob.size <= 0) continue;

        const mime = (item.type && item.type !== "image/*")
          ? item.type
          : (blob.type || "image/jpeg");
        const nombre = String(item.name || `compartida_${i + 1}.jpg`);
        const lastMod = Number(item.lastModified) > 0 ? Number(item.lastModified) : Date.now();

        const fileReal = new File([blob], nombre, {
          type: mime,
          lastModified: lastMod
        });
        filesDescargados.push(fileReal);
      } catch (_) {}
    }

    const modal = document.getElementById("sharedPhotosModal");
    if (modal) modal.style.display = "none";
    APP_DATA.sharedBatchPendiente = null;

    const esLotes = destino === "lotes";
    cambiarTab(esLotes ? "lotes" : "caja");

    if (filesDescargados.length === 0) {
      mostrarToast("⚠️ No se pudieron leer las fotos compartidas", 3400);
      return;
    }

    APP_DATA.reemplazoBorrosaCtx = null;
    APP_DATA.proximaFotoEsExtra = false;

    if (esLotes) {
      APP_DATA.targetScopeInput = "lotes";
      APP_DATA.targetCardIdInput = null;
      await procesarListaDeArchivos(filesDescargados, "PAQUETE", "Cerrada", null);
    } else {
      APP_DATA.targetScopeInput = "caja";
      APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
      await procesarListaDeArchivos(filesDescargados, "CARD_MULTI", "Cerrada", null);
    }
  } finally {
    limpiarLoteCompartidoNativo(batch.batchId);
    APP_DATA.sharedBatchPendiente = null;
    APP_DATA.sharedImportando = false;
    setEstadoCargandoModalCompartidas(false);
    const modalFinal = document.getElementById("sharedPhotosModal");
    if (modalFinal) modalFinal.style.display = "none";
    setTimeout(() => comprobarFotosCompartidasPendientes(), 120);
  }
}

// ==================== FIX DEFINITIVO SWIPE HORIZONTAL (CERO renderTarjetas EN touchmove) ====================
function configurarSwipeEntrePestanas() {
  const stage = document.getElementById("tabStage");
  if (!stage || stage._ftthSwipeBound) return;
  stage._ftthSwipeBound = true;

  let startX = 0;
  let startY = 0;
  let startTs = 0;
  let lastDx = 0;
  let eje = ""; // "" | "x" | "y"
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
    ["vistaCaja", "vistaLotes", "vistaMapa", "vistaListado"].forEach(id => {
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
    if (APP_DATA.swipeTabsActive || snapCleanupFn) {
      resetTotalArrastre();
    }

    tracking = false;
    eje = "";
    lastDx = 0;
    mapaPreparadoEnArrastre = false;

    if (e.touches.length !== 1) return;
    if (FTTH_STATE.tabActual === "mapa" || FTTH_STATE.tabActual === "listado") return;
    if (hayAlgunModalAbierto() || APP_DATA.ruletaAbiertaCardId) return;

    const target = e.target;
    if (target && typeof target.closest === "function") {
      if (target.closest(
        "#vistaMapa, #mapaCercanos, .wheel-drawer, #zoomModal, .modal-overlay, " +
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
      if (absX < 10 || absX <= absY * 1.4) {
        return;
      }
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
        if (nextIdx >= 0 && nextIdx < ORDEN_TABS.length) {
          cambiarTab(ORDEN_TABS[nextIdx]);
        }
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

        guardarPasoEnPilaNav();
        FTTH_STATE.tabActual = nTab;
        document.body.classList.toggle("mode-mapa", nTab === "mapa");

        ["vistaCaja", "vistaLotes", "vistaMapa", "vistaListado"].forEach(id => {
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
        nEl.scrollTop = 0;

        currEl = null;
        neighborEl = null;
        neighborTab = "";
        neighborDir = 0;
        eje = "";
        lastDx = 0;
        APP_DATA.swipeTabsActive = false;

        actualizarEstadoGpsSegunContexto();
        actualizarBotonesTopBar();
        if (nTab === "caja" || nTab === "lotes") {
          renderTarjetas();
        } else if (nTab === "mapa") {
          if (typeof iniciarOMostrarMapa === "function") iniciarOMostrarMapa();
          setTimeout(() => {
            if (typeof _leafletMap !== "undefined" && _leafletMap) _leafletMap.invalidateSize();
          }, 80);
        }
      };

      const onEndCambio = ev => {
        if (ev.target === nEl && ev.propertyName === "transform") completarCambio();
      };
      snapCleanupFn = () => {
        if (nEl) nEl.removeEventListener("transitionend", onEndCambio);
      };

      document.getElementById("tabCaja")?.classList.toggle("active", nTab === "caja");
      document.getElementById("tabLotes")?.classList.toggle("active", nTab === "lotes");
      document.getElementById("tabMapa")?.classList.toggle("active", nTab === "mapa");

      nEl.addEventListener("transitionend", onEndCambio);
      if (cEl) {
        cEl.classList.add("is-swipe-snap");
        cEl.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
        cEl.style.transform = `translate3d(${nDir > 0 ? -vw : vw}px, 0, 0)`;
      }
      nEl.classList.add("is-swipe-snap");
      nEl.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
      nEl.style.transform = "translate3d(0px, 0, 0)";

      clearTimeout(APP_DATA.tabAnimTimer);
      APP_DATA.tabAnimTimer = setTimeout(completarCambio, 235);
      safetyResetTimer = setTimeout(() => {
        if (!terminado) completarCambio();
      }, 320);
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
      snapCleanupFn = () => {
        if (cEl) cEl.removeEventListener("transitionend", onEndRetorno);
      };

      if (cEl) {
        cEl.addEventListener("transitionend", onEndRetorno);
        cEl.classList.add("is-swipe-snap");
        cEl.style.transition = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)";
        cEl.style.transform = "translate3d(0px, 0, 0)";
      }
      if (nEl) {
        nEl.classList.add("is-swipe-snap");
        nEl.style.transition = "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)";
        nEl.style.transform = `translate3d(${nDir > 0 ? vw : -vw}px, 0, 0)`;
      }

      clearTimeout(APP_DATA.tabAnimTimer);
      APP_DATA.tabAnimTimer = setTimeout(completarRetorno, 225);
      safetyResetTimer = setTimeout(() => {
        if (!retornado) completarRetorno();
      }, 300);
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

// ==================== PC: DRAG & DROP, CTRL+V Y ATAJO ENTER SEGURO ====================
function configurarDragDropYPortapapelesPC() {
  const dropZones = [
    { el: document.getElementById("vistaCaja"), scope: "caja" },
    { el: document.getElementById("vistaLotes"), scope: "lotes" }
  ];

  dropZones.forEach(z => {
    if (!z.el || z.el._ddBound) return;
    z.el._ddBound = true;

    const box = z.el.querySelector(".box");
    z.el.addEventListener("dragover", e => {
      e.preventDefault();
      if (box) box.classList.add("drop-active");
    });
    z.el.addEventListener("dragleave", e => {
      if (!z.el.contains(e.relatedTarget) && box) box.classList.remove("drop-active");
    });
    z.el.addEventListener("drop", async e => {
      e.preventDefault();
      if (box) box.classList.remove("drop-active");
      const files = Array.from(e.dataTransfer?.files || []).filter(f => /^image\//i.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
      if (!files.length) return;

      const cardDom = e.target && e.target.closest ? e.target.closest("[data-card-id]") : null;
      const targetCid = cardDom ? cardDom.getAttribute("data-card-id") : null;
      APP_DATA.reemplazoBorrosaCtx = null;

      if (z.scope === "caja") {
        APP_DATA.targetScopeInput = "caja";
        APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
        await procesarListaDeArchivos(files, "CARD_MULTI", "Cerrada", null);
      } else {
        APP_DATA.targetScopeInput = "lotes";
        APP_DATA.targetCardIdInput = targetCid || null;
        await procesarListaDeArchivos(files, targetCid ? "CARD_MULTI" : "PAQUETE", "Cerrada", null);
      }
    });
  });

  document.addEventListener("paste", async e => {
    if (FTTH_STATE.tabActual !== "caja" && FTTH_STATE.tabActual !== "lotes") return;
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

    if (FTTH_STATE.tabActual === "caja") {
      APP_DATA.targetScopeInput = "caja";
      APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
      await procesarListaDeArchivos(files, "CARD_MULTI", "Cerrada", null);
    } else {
      APP_DATA.targetScopeInput = "lotes";
      APP_DATA.targetCardIdInput = null;
      await procesarListaDeArchivos(files, "PAQUETE", "Cerrada", null);
    }
  });
}

function configurarAtajosTecladoModales() {
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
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

// ==================== PILA DE NAVEGACIÓN REAL (BOTÓN ATRÁS) ====================
function capturarEstadoNavActual() {
  return {
    tab: FTTH_STATE.tabActual,
    nivel: APP_DATA.listado.nivel,
    nodoSeleccionado: APP_DATA.listado.nodoSeleccionado
  };
}

function sonEstadosNavIguales(a, b) {
  if (!a || !b) return false;
  return (
    a.tab === b.tab &&
    a.nivel === b.nivel &&
    a.nodoSeleccionado === b.nodoSeleccionado
  );
}

function guardarPasoEnPilaNav() {
  const actual = capturarEstadoNavActual();
  const ultimo = APP_DATA.navStack[APP_DATA.navStack.length - 1];
  if (!sonEstadosNavIguales(actual, ultimo)) {
    APP_DATA.navStack.push(actual);
    if (APP_DATA.navStack.length > 40) APP_DATA.navStack.shift();
    if (typeof registrarPasoHistorialNavegador === "function") {
      registrarPasoHistorialNavegador();
    }
  }
}

function aplicarEstadoNav(st) {
  if (!st) return;
  const seguiaEnListado = FTTH_STATE.tabActual === "listado" && st.tab === "listado";
  APP_DATA.listado.nivel = st.nivel || "ROOT";
  APP_DATA.listado.nodoSeleccionado = st.nodoSeleccionado || null;
  APP_DATA.listado.expandidoCodigo = null;
  if (seguiaEnListado) APP_DATA.listado.animDir = "back";

  cambiarTab(st.tab || "caja", true);
  if (FTTH_STATE.tabActual === "listado") {
    resetearScrollVista("vistaListado");
    renderListadoExcel();
  }
}

window.retrocederPasoApp = function () {
  if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.busqueda) {
    APP_DATA.listado.busqueda = "";
    const inp = document.getElementById("inputBuscarListado");
    if (inp) inp.value = "";
    APP_DATA.listado.animDir = "back";
    resetearScrollVista("vistaListado");
    renderListadoExcel();
    return true;
  }

  if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.entradoPorGps && APP_DATA.listado.nivel === "NODO_DETALLE") {
    APP_DATA.listado.entradoPorGps = false;
    APP_DATA.listado.nivel = "NODOS";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.expandidoCodigo = null;
    APP_DATA.listado.animDir = "back";
    resetearScrollVista("vistaListado");
    renderListadoExcel();
    return true;
  }

  if (APP_DATA.navStack.length > 0) {
    const prev = APP_DATA.navStack.pop();
    aplicarEstadoNav(prev);
    return true;
  }

  if (FTTH_STATE.tabActual === "listado") {
    if (APP_DATA.listado.nivel === "NODO_DETALLE") {
      APP_DATA.listado.nivel = "NODOS";
      APP_DATA.listado.nodoSeleccionado = null;
      APP_DATA.listado.animDir = "back";
      resetearScrollVista("vistaListado");
      renderListadoExcel();
      return true;
    }
    if (APP_DATA.listado.nivel === "NODOS" || APP_DATA.listado.nivel === "RA") {
      APP_DATA.listado.nivel = "ROOT";
      APP_DATA.listado.animDir = "back";
      resetearScrollVista("vistaListado");
      renderListadoExcel();
      return true;
    }
  }

  if (FTTH_STATE.tabActual !== "caja") {
    cambiarTab("caja", true);
    return true;
  }
  return false;
};

// ==================== NAVEGACIÓN CON EMPUJE SIMULTÁNEO (DIRECTA EN MODO LIGERO) ====================
function abrirListadoDesdeAjustes() {
  const m = document.getElementById("pinAdminModal");
  if (m) m.style.display = "none";
  cambiarTab("listado");
}

function obtenerElementoVistaTab(tab) {
  if (tab === "lotes") return document.getElementById("vistaLotes");
  if (tab === "mapa") return document.getElementById("vistaMapa");
  if (tab === "listado") return document.getElementById("vistaListado");
  return document.getElementById("vistaCaja");
}

function limpiarClasesAnimPestanas() {
  ["vistaCaja", "vistaLotes", "vistaMapa", "vistaListado"].forEach(id => {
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
  if (tab === "rafaga") tab = "caja";
  const prevTab = FTTH_STATE.tabActual;
  const cambioReal = prevTab !== tab;

  if (!omitirHistorial && cambioReal) {
    guardarPasoEnPilaNav();
  }

  clearTimeout(APP_DATA.tabAnimTimer);
  APP_DATA.swipeTabsActive = false;
  limpiarClasesAnimPestanas();

  const prevIdx = ORDEN_TABS.indexOf(prevTab);
  const nextIdx = ORDEN_TABS.indexOf(tab);
  let animDir = 0;
  if (cambioReal && !FTTH_STATE.liteMode) {
    if (prevIdx !== -1 && nextIdx !== -1) animDir = nextIdx > prevIdx ? 1 : -1;
    else if (tab === "listado") animDir = 1;
    else if (prevTab === "listado") animDir = -1;
  }

  FTTH_STATE.tabActual = tab;
  document.body.classList.toggle("mode-mapa", tab === "mapa");

  document.getElementById("tabCaja")?.classList.toggle("active", tab === "caja");
  document.getElementById("tabLotes")?.classList.toggle("active", tab === "lotes");
  document.getElementById("tabMapa")?.classList.toggle("active", tab === "mapa");

  const prevEl = obtenerElementoVistaTab(prevTab);
  const nextEl = obtenerElementoVistaTab(tab);

  ["vistaCaja", "vistaLotes", "vistaMapa", "vistaListado"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el !== nextEl) el.classList.remove("is-active");
  });

  if (nextEl) {
    nextEl.classList.add("is-active");
    nextEl.scrollTop = 0;
    requestAnimationFrame(() => { nextEl.scrollTop = 0; });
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

  if (tab === "caja" || tab === "lotes") {
    renderTarjetas();
  } else if (tab === "mapa") {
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
window.cambiarTab = cambiarTab;

function actualizarBotonesTopBar() {
  const btnRest = document.getElementById("btnRestaurarEscondido");
  if (!btnRest) return;
  if (FTTH_STATE.tabActual === "caja" && APP_DATA.cajaCard) {
    btnRest.style.display = "inline-flex";
    btnRest.textContent = "↺ Vaciar caja";
  } else if (FTTH_STATE.tabActual === "lotes" && APP_DATA.lotesCards.length > 0) {
    btnRest.style.display = "inline-flex";
    btnRest.textContent = "↺ Vaciar cajas";
  } else {
    btnRest.style.display = "none";
  }
}

// ==================== DISPARO DE CÁMARA CON CONGELADO GPS + DELEGACIÓN HOLD MÚLTIPLE ====================
function lanzarCamaraConGps() {
  if (typeof congelarGpsAntesDeCamara === "function") {
    congelarGpsAntesDeCamara();
  }
  const cam = document.getElementById("camInput");
  if (cam) cam.click();
}

function configurarDelegacionCamaraConHold() {
  const root = document.getElementById("vistaCaja");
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

    holdTimer = setTimeout(() => {
      if (!activeBtn || canceladoPorScroll || APP_DATA.swipeTabsActive) return;
      holdDisparado = true;
      ignorarClickHasta = Date.now() + 500;
      activeBtn.classList.remove("holding");
      vibrarCorto(35);
      APP_DATA.reemplazoBorrosaCtx = null;
      APP_DATA.targetScopeInput = "caja";
      APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
      APP_DATA.proximaFotoEsExtra = true;
      abrirGaleriaMultiVista(vista, APP_DATA.targetCardIdInput);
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
    if (holdDisparado || canceladoPorScroll) {
      ignorarClickHasta = Date.now() + 450;
    }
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
    dispararBotonVistaCajaToqueCorto(vista);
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
    APP_DATA.reemplazoBorrosaCtx = null;
    APP_DATA.targetScopeInput = "caja";
    APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
    APP_DATA.proximaFotoEsExtra = true;
    abrirGaleriaMultiVista(vista, APP_DATA.targetCardIdInput);
  });
}

function dispararBotonVistaCajaToqueCorto(vista) {
  const card = APP_DATA.cajaCard;
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = "caja";
  APP_DATA.targetCardIdInput = card ? card.id : null;

  const yaTiene = Boolean(card && obtenerVistasHechasDeCard(card).has(vista));

  if (!yaTiene && vista === "Potencia") {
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
  APP_DATA.targetScopeInput = esTarjetaEnCaja(cardId) ? "caja" : "lotes";
  APP_DATA.targetCardIdInput = cardId;
  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.vistaPendienteInput = foto.vista;
  lanzarCamaraConGps();
}

function abrirCamaraEnTarjetaLote(cardId) {
  const card = APP_DATA.lotesCards.find(c => c.id === cardId);
  if (!card) return;
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = "lotes";
  APP_DATA.targetCardIdInput = card.id;
  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.vistaPendienteInput = "AUTO_LOTE";
  lanzarCamaraConGps();
}

function abrirGaleriaEnTarjetaLote(cardId) {
  const card = APP_DATA.lotesCards.find(c => c.id === cardId);
  if (!card) return;
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = "lotes";
  APP_DATA.targetCardIdInput = card.id;
  APP_DATA.proximaFotoEsExtra = false;
  sincronizarContextoGaleriaNativa(card.id);
  const inp = document.getElementById("cardGalMultiInput");
  if (inp) inp.click();
}

// ==================== PUENTE GALERÍA NATIVA (UNIFICADO: ✓ En Una caja / ✓ En Varias cajas) ====================
function sincronizarContextoGaleriaNativa(targetCardId = null) {
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.setLoadedPhotosContext !== "function") return;
  try {
    const items = [];
    todasLasTarjetas().forEach(c => {
      const esCaja = esTarjetaEnCaja(c.id);
      c.fotos.filter(f => !f.cargando && !f.esCopiaPotencia).forEach(f => {
        items.push({
          mediaId: Number(f.mediaId || 0),
          fileName: String(f.fileName || ""),
          dateMs: Number(f.dateMs || 0),
          cardId: c.id,
          inCaja: esCaja,
          inLotes: !esCaja,
          label: esCaja ? "✓ En Una caja" : "✓ En Varias cajas",
          toastMsg: esCaja ? "Ya está añadida en la pestaña Una caja" : "Ya está añadida en la pestaña Varias cajas",
          inTarget: Boolean(targetCardId && c.id === targetCardId)
        });
      });
    });
    window.AndroidFTTH.setLoadedPhotosContext(JSON.stringify({
      targetCardId: targetCardId || "",
      targetScope: APP_DATA.targetScopeInput || "caja",
      items
    }));
  } catch (_) {}
}

function abrirGaleriaMultiVista(vista, targetCardId = null) {
  APP_DATA.vistaPendienteInput = vista;
  APP_DATA.targetCardIdInput = targetCardId;
  sincronizarContextoGaleriaNativa(targetCardId);
  const inp = document.getElementById("vistaFileInput");
  if (inp) inp.click();
}

function abrirGaleriaUnaVista(vista, targetCardId = null) {
  abrirGaleriaMultiVista(vista, targetCardId);
}

function abrirGaleriaEnCajaActual() {
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = "caja";
  APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
  APP_DATA.proximaFotoEsExtra = false;
  sincronizarContextoGaleriaNativa(APP_DATA.targetCardIdInput);
  const inp = document.getElementById("cardGalMultiInput");
  if (inp) inp.click();
}

function abrirPaqueteFotos() {
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = "lotes";
  APP_DATA.targetCardIdInput = null;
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
    const exifOverride = {
      lat: typeof data.lat === "number" ? data.lat : null,
      lng: typeof data.lng === "number" ? data.lng : null,
      gpsAcc: typeof data.gpsAcc === "number" ? data.gpsAcc : null,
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
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.addFotoCtx = { mode: "EXTRA_VISTA", cardId, vista, scope: esTarjetaEnCaja(cardId) ? "caja" : "lotes" };
  document.getElementById("tituloAddFotoModal").textContent = `Añadir otra ${vista}`;
  abrirModalResetScroll("addFotoModal");
}

function elegirOrigenAddFoto(origen) {
  document.getElementById("addFotoModal").style.display = "none";
  const ctx = APP_DATA.addFotoCtx;
  APP_DATA.addFotoCtx = null;
  if (!ctx) return;

  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = ctx.scope;
  APP_DATA.targetCardIdInput = ctx.cardId;
  APP_DATA.proximaFotoEsExtra = true;
  APP_DATA.vistaPendienteInput = ctx.vista;

  if (origen === "CAMARA") {
    lanzarCamaraConGps();
  } else {
    abrirGaleriaMultiVista(ctx.vista, ctx.cardId);
  }
}

// ==================== OPCIÓN A: POTENCIA COMO MINIATURA INDEPENDIENTE (LOCAL Y ☁️ + LECTURA dBm) ====================
function esVistaAbiertaOCerrada(vistaRaw) {
  const v = normTexto(vistaRaw || "");
  return v.includes("abierta") || v.includes("cerrada");
}

function obtenerCandidatasPotencia(card) {
  if (!card || card.tipo !== "CTO") return [];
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
  if (!card || !Array.isArray(card.fotos) || !origenId) return null;
  return card.fotos.find(f =>
    !f.cargando &&
    f.vista === "Potencia" &&
    (origenTipo === "cloud" ? f.sourceCloudFileId === origenId : f.sourceFotoId === origenId)
  ) || null;
}

function toggleUsarFotoComoPotencia(cardId, origenTipo, origenId, cerrarModal = false) {
  const card = buscarTarjetaPorId(cardId);
  if (!card || card.tipo !== "CTO") return;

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
    programarPrecheckDuplicadosDrive(400);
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
      sourceFotoId: orig.id,
      sourceCloudFileId: "",
      esCopiaPotencia: true,
      cargando: false,
      vista: "Potencia",
      vistaFijadaManual: true,
      esExtraMismaVista: true,
      ancladaEnCardId: card.id,
      desajusteIgnorado: true,
      lat: orig.lat,
      lng: orig.lng,
      gpsAcc: orig.gpsAcc ?? null,
      dateMs: orig.dateMs || Date.now(),
      hasExifDate: Boolean(orig.hasExifDate),
      mediaId: 0,
      fileName: "",
      fileSize: 0,
      dHash: "",
      esBorrosa: false,
      releidaPorConflicto: false,
      ocrEstado: "sin_codigo",
      ocrCodigo: null,
      ocrTipo: null,
      lecturaDbm: orig.lecturaDbm || "",
      dbmEscaneado: Boolean(orig.lecturaDbm),
      ocrRawDescartado: "",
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
      sourceFotoId: "",
      sourceCloudFileId: cf.fileId,
      esCopiaPotencia: true,
      cargando: false,
      vista: "Potencia",
      vistaFijadaManual: true,
      esExtraMismaVista: true,
      ancladaEnCardId: card.id,
      desajusteIgnorado: true,
      lat: card.lat,
      lng: card.lng,
      gpsAcc: card.gpsAcc ?? null,
      dateMs: Date.now(),
      hasExifDate: false,
      mediaId: 0,
      fileName: "",
      fileSize: 0,
      dHash: "",
      esBorrosa: false,
      releidaPorConflicto: false,
      ocrEstado: "sin_codigo",
      ocrCodigo: null,
      ocrTipo: null,
      lecturaDbm: "",
      dbmEscaneado: false,
      ocrRawDescartado: "",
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
  programarPrecheckDuplicadosDrive(400);
  mostrarToast("⚡ Añadida como Potencia", 2000);

  if (!nuevaCopia.lecturaDbm) {
    solicitarLecturaDbmPotencia(card, nuevaCopia);
  }
}

function abrirModalPotenciaMinimalista(card) {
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
        <div class="text-[11px] font-bold mt-1 truncate ${yaEnPot ? "text-emerald-300" : "text-zinc-200"}">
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
  APP_DATA.reemplazoBorrosaCtx = null;
  APP_DATA.targetScopeInput = "caja";
  APP_DATA.targetCardIdInput = APP_DATA.cajaCard ? APP_DATA.cajaCard.id : null;
  APP_DATA.vistaPendienteInput = "Potencia";
  const yaTiene = APP_DATA.cajaCard && obtenerVistasHechasDeCard(APP_DATA.cajaCard).has("Potencia");
  APP_DATA.proximaFotoEsExtra = Boolean(yaTiene);
  if (opcion === "HACER_FOTO") {
    lanzarCamaraConGps();
  } else {
    abrirGaleriaMultiVista("Potencia", APP_DATA.targetCardIdInput);
  }
}

// ==================== CERRAR CAJA INDIVIDUAL CON CONFIRMACIÓN ====================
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
      ? `Se quitarán ${plural(nNuevas, "foto pendiente", "fotos pendientes")} (guardadas en Copias).`
      : "Se quitará esta caja.";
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

  if (APP_DATA.ruletaAbiertaCardId === cid) {
    APP_DATA.ruletaAbiertaCardId = null;
  }

  eliminarTarjetaPorId(cid);
  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast("Caja cerrada");
}

// ============================================================================
// FTTH STUDIO PRO v5.5 — APP.JS COMPLETO (PARTE 2 DE 3)
// Creación de tarjetas, tubería de fotos, OCR híbrido ML Kit + Gemini + dBm,
// incidencias, consolidación post-OCR, triangulación DXF, menús flotantes
// y renderizado de Una caja / Varias cajas
// ============================================================================

// ==================== CREACIÓN DE TARJETAS, VISTA PREVIA 0 MS Y TUBERÍA INTELIGENTE ====================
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
    if (f) return { card: c, foto: f };
  }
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

  for (const c of todasLasTarjetas()) {
    const enCaja = esTarjetaEnCaja(c.id);
    for (const f of c.fotos) {
      if (f.id === excluirId || f.cargando || f.esCopiaPotencia) continue;

      if (newMid > 0 && Number(f.mediaId || 0) === newMid) return { duplicada: true, enCaja, enLotes: !enCaja };

      const fName = normTexto(f.fileName);
      const fSize = Number(f.fileSize || 0);
      if (newName && fName === newName && newSize > 0 && fSize === newSize) {
        if (Math.abs((f.dateMs || 0) - (fotoNueva.dateMs || 0)) <= 5000) return { duplicada: true, enCaja, enLotes: !enCaja };
        if (fotoNueva.dHash && f.dHash && distanciaHammingHex(fotoNueva.dHash, f.dHash) <= 6) return { duplicada: true, enCaja, enLotes: !enCaja };
      }

      if (fotoNueva.dHash && f.dHash && typeof distanciaHammingHex === "function") {
        if (distanciaHammingHex(fotoNueva.dHash, f.dHash) <= 4) return { duplicada: true, enCaja, enLotes: !enCaja };
      }
    }
  }
  return { duplicada: false, enCaja: false, enLotes: false };
}

function mostrarAvisoDuplicadosSesion(dupEnCajaCount, dupEnLotesCount) {
  if (dupEnCajaCount > 0 && dupEnLotesCount === 0) {
    mostrarToast(
      dupEnCajaCount === 1
        ? "⚠️ Ya está añadida en la pestaña Una caja"
        : `⚠️ ${dupEnCajaCount} fotos ya están añadidas en la pestaña Una caja`,
      3600
    );
  } else if (dupEnLotesCount > 0 && dupEnCajaCount === 0) {
    mostrarToast(
      dupEnLotesCount === 1
        ? "⚠️ Ya está añadida en la pestaña Varias cajas"
        : `⚠️ ${dupEnLotesCount} fotos ya están añadidas en la pestaña Varias cajas`,
      3600
    );
  } else if (dupEnCajaCount > 0 && dupEnLotesCount > 0) {
    mostrarToast(`⚠️ Omitidas: ${dupEnCajaCount} en Una caja y ${dupEnLotesCount} en Varias cajas`, 3600);
  }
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
  await procesarListaDeArchivos(files, origen, APP_DATA.vistaPendienteInput || "Cerrada", null);
}

// TUBERÍA: 1) EXIF (o secuencia nombre para WhatsApp sin EXIF) -> 2) GPS -> 3) .DXF -> 4) Preview 0 ms -> 5) ML Kit (<0,2s) + Gemini 2º plano
async function procesarListaDeArchivos(files, origen, vistaFija, exifOverrides) {
  const esExtra = APP_DATA.proximaFotoEsExtra;
  const scope = APP_DATA.targetScopeInput || (FTTH_STATE.tabActual === "lotes" ? "lotes" : "caja");
  const targetCardId = APP_DATA.targetCardIdInput;
  const reemplazoCtx = origen === "CAMARA" ? APP_DATA.reemplazoBorrosaCtx : null;

  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.targetCardIdInput = null;
  APP_DATA.reemplazoBorrosaCtx = null;

  const esEnCaja = scope === "caja";
  const esPaqueteLotes = !esEnCaja && origen === "PAQUETE" && !targetCardId;
  const esCamaraEnLote = !esEnCaja && origen === "CAMARA" && Boolean(targetCardId) && !reemplazoCtx;
  const esAutoVista = vistaFija === "AUTO_LOTE" || esPaqueteLotes || origen === "CARD_MULTI";

  let gpsCamSnap = origen === "CAMARA" && typeof consumirGpsCongeladoCamara === "function"
    ? consumirGpsCongeladoCamara()
    : null;

  const entradas = await Promise.all(files.map(async (file, idx) => {
    const exif = (exifOverrides && exifOverrides[idx]) || await leerExifFoto(file);

    if (origen === "CAMARA") {
      if (exif.lat === null || exif.lng === null) {
        if (!gpsCamSnap && typeof pedirLecturaGpsRapidaTrasCamara === "function") {
          gpsCamSnap = await pedirLecturaGpsRapidaTrasCamara(3500);
        }
        if (gpsCamSnap) {
          exif.lat = gpsCamSnap.lat;
          exif.lng = gpsCamSnap.lng;
          exif.gpsAcc = gpsCamSnap.acc;
        }
      } else if (exif.gpsAcc === null && gpsCamSnap && distanciaMetros(exif.lat, exif.lng, gpsCamSnap.lat, gpsCamSnap.lng) <= 35) {
        exif.gpsAcc = gpsCamSnap.acc;
      }
    }

    const parsedName = extraerMetaNombreArchivo(exif.fileName || file.name);
    const sinExifReal = !exif.hasExifDate && exif.lat === null;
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
  let dupEnCajaCount = 0;
  let dupEnLotesCount = 0;

  for (const ent of entradas) {
    if (!reemplazoCtx) {
      const checkPre = buscarDuplicadoEnSesion({
        fileName: ent.fileName,
        fileSize: ent.exif.fileSize || ent.file.size || 0,
        dateMs: ent.exif.dateMs,
        mediaId: ent.mediaId,
        dHash: ""
      }, "");
      if (checkPre.duplicada) {
        if (checkPre.enCaja) dupEnCajaCount++;
        else dupEnLotesCount++;
        continue;
      }
    }
    entradasFiltradas.push(ent);
  }

  if (entradasFiltradas.length === 0) {
    mostrarAvisoDuplicadosSesion(dupEnCajaCount, dupEnLotesCount);
    return;
  }

  let cardAterrizaje = null;
  if (reemplazoCtx) {
    cardAterrizaje = buscarTarjetaPorId(reemplazoCtx.cardId);
  } else if (esEnCaja) {
    if (!APP_DATA.cajaCard) {
      APP_DATA.cajaCard = crearTarjetaNueva({
        lat: entradasFiltradas[0]?.exif?.lat ?? null,
        lng: entradasFiltradas[0]?.exif?.lng ?? null,
        gpsAcc: entradasFiltradas[0]?.exif?.gpsAcc ?? null
      });
    }
    cardAterrizaje = APP_DATA.cajaCard;
  } else if (targetCardId) {
    cardAterrizaje = APP_DATA.lotesCards.find(c => c.id === targetCardId) || null;
  }

  const cicloDefault = ["Cerrada", "Abierta", "Potencia", "Panorámica"];
  const libresEnCard = card => {
    if (!card) return cicloDefault;
    const orden = card.tipo === "CTO"
      ? ["Cerrada", "Abierta", "Potencia", "Panorámica"]
      : ["Abierta", "Panorámica", "Cerrada"];
    const usadas = obtenerVistasHechasDeCard(card);
    return orden.filter(v => !usadas.has(v));
  };
  const libresIni = libresEnCard(cardAterrizaje);

  const encajaEnCardPorGpsYHora = (card, ent) => {
    if (ent.sinExifReal) {
      return Boolean(card._esSecuenciaSinExifDeEsteLote);
    }
    if (card._esSecuenciaSinExifDeEsteLote) return false;
    const ref = card.fotos[card.fotos.length - 1];
    if (!ref) return true;
    const exif = ent.exif;
    const ambosGps = exif.lat !== null && ref.lat !== null;
    const ambosExif = exif.hasExifDate && ref.hasExifDate;
    if (ambosGps && distanciaMetros(exif.lat, exif.lng, ref.lat, ref.lng) > 25) return false;
    if (ambosExif && Math.abs((exif.dateMs || 0) - (ref.dateMs || 0)) > 5 * 60000) return false;
    if (!ambosGps && !ambosExif) return false;
    return true;
  };

  const seqBatchId = generarUid("seq");

  const placeholders = entradasFiltradas.map((ent, idx) => {
    let destCard = cardAterrizaje;

    if (esPaqueteLotes) {
      destCard = null;
      for (let i = APP_DATA.lotesCards.length - 1; i >= 0; i--) {
        const c = APP_DATA.lotesCards[i];
        if (c.bloqueadaCompletar || c.separadaManual) continue;
        if (encajaEnCardPorGpsYHora(c, ent)) { destCard = c; break; }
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
        APP_DATA.lotesCards.push(destCard);
      }
    } else if (!destCard) {
      destCard = crearTarjetaNueva({
        lat: ent.exif.lat,
        lng: ent.exif.lng,
        gpsAcc: ent.exif.gpsAcc ?? null
      });
      if (esEnCaja) APP_DATA.cajaCard = destCard;
      else APP_DATA.lotesCards.push(destCard);
    }

    let vistaIni = vistaFija === "AUTO_LOTE" ? (libresEnCard(destCard)[0] || "Cerrada") : vistaFija;
    if (reemplazoCtx) {
      vistaIni = reemplazoCtx.vista;
    } else if (esPaqueteLotes) {
      vistaIni = cicloDefault[destCard.fotos.length % cicloDefault.length];
    } else if (origen === "CARD_MULTI") {
      vistaIni = libresIni[idx] || cicloDefault[idx % cicloDefault.length];
    }

    let previewUrl = "";
    try { previewUrl = URL.createObjectURL(ent.file); } catch (_) {}

    const fotoObj = {
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: "",
      sourceFotoId: "",
      sourceCloudFileId: "",
      esCopiaPotencia: false,
      previewUrlTemp: previewUrl,
      cargando: true,
      vista: vistaIni,
      vistaFijadaManual: Boolean(reemplazoCtx) || (!esAutoVista && !esCamaraEnLote),
      esExtraMismaVista: esExtra,
      ancladaEnCardId: esEnCaja ? destCard.id : (targetCardId || null),
      desajusteIgnorado: false,
      lat: ent.exif.lat,
      lng: ent.exif.lng,
      gpsAcc: typeof ent.exif.gpsAcc === "number" ? ent.exif.gpsAcc : null,
      origenCamara: origen === "CAMARA",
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
      releidaPorConflicto: false,
      ocrEstado: "pendiente",
      ocrCodigo: null,
      ocrTipo: null,
      lecturaDbm: "",
      dbmEscaneado: false,
      ocrRawDescartado: "",
      ocrErrorDetalle: "",
      ocrMotor: "",
      ocrBase64Temp: null
    };

    if (reemplazoCtx && idx === 0) {
      const repIdx = destCard.fotos.findIndex(x => x.id === reemplazoCtx.fotoId);
      if (repIdx !== -1) {
        liberarPreviewTempFoto(destCard.fotos[repIdx]);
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

  APP_DATA.lotesCards.forEach(c => { delete c._esSecuenciaSinExifDeEsteLote; });

  renderTarjetas();
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  const fotosListas = [];
  let huboBorrosa = false;

  for (let i = 0; i < placeholders.length; i++) {
    const { ent, fotoObj, card } = placeholders[i];

    try {
      const comp = await comprimirImagenDoble(ent.file);
      fotoObj.dHash = comp.dHash || "";

      if (!reemplazoCtx) {
        const dupCheck = buscarDuplicadoEnSesion(fotoObj, fotoObj.id);
        if (dupCheck.duplicada) {
          if (dupCheck.enCaja) dupEnCajaCount++;
          else dupEnLotesCount++;
          liberarPreviewTempFoto(fotoObj);
          const locDup = buscarFotoEnTarjetas(fotoObj.id);
          if (locDup) locDup.card.fotos = locDup.card.fotos.filter(x => x.id !== fotoObj.id);
          const dupDom = document.getElementById(`thumbWrap_${fotoObj.id}`);
          if (dupDom) dupDom.remove();
          continue;
        }
      }

      const blobId = generarUid("blob");
      const guardadoOk = await idbSaveImageBlob(blobId, comp.bytes || comp.blob, "image/jpeg");
      if (!guardadoOk) throw new Error("No se pudo guardar imagen local");
      asegurarBlobUrl(blobId, comp.blob);
      liberarPreviewTempFoto(fotoObj);

      fotoObj.blobId = blobId;
      fotoObj.esBorrosa = Boolean(comp.esBorrosa);
      if (fotoObj.esBorrosa) huboBorrosa = true;
      fotoObj.ocrBase64Temp = comp.ocrBase64;
      fotoObj.cargando = false;

      completarGpsYPuebloDeCard(card, fotoObj);
      evaluarCruceDxfDeTarjeta(card);
      fotosListas.push(fotoObj);

      actualizarMiniaturaUnicaDOM(card, fotoObj);
    } catch (_) {
      liberarPreviewTempFoto(fotoObj);
      const loc = buscarFotoEnTarjetas(fotoObj.id);
      if (loc) loc.card.fotos = loc.card.fotos.filter(x => x.id !== fotoObj.id);
      const errDom = document.getElementById(`thumbWrap_${fotoObj.id}`);
      if (errDom) errDom.remove();
    }

    await new Promise(r => setTimeout(r, 0));
  }

  mostrarAvisoDuplicadosSesion(dupEnCajaCount, dupEnLotesCount);

  if (APP_DATA.cajaCard && APP_DATA.cajaCard.fotos.length === 0 && !(APP_DATA.cajaCard.cloudFotos && APP_DATA.cajaCard.cloudFotos.length > 0) && !APP_DATA.cajaCard.mantenerVacia) {
    APP_DATA.cajaCard = null;
  }
  APP_DATA.lotesCards = APP_DATA.lotesCards.filter(c =>
    c.fotos.length > 0 || (c.cloudFotos && c.cloudFotos.length > 0) || c.mantenerVacia
  );
  todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));

  if (fotosListas.length > 0) {
    if (huboBorrosa) vibrarAlerta();
    else vibrarCorto(22);
  }

  await guardarSnapshotHistorial();
  await guardarSesionYRender();

  if (fotosListas.length > 0) {
    const prioOcr = f => {
      if (f.vista === "Cerrada") return 0;
      if (f.vista === "Abierta") return 1;
      if (f.vista === "Potencia") return 2;
      return 3;
    };
    const ordenadasOcr = [...fotosListas].sort((a, b) => prioOcr(a) - prioOcr(b));
    const jobs = ordenadasOcr.map(f => ({
      fotoId: f.id,
      origen,
      esPaquete: esAutoVista || esCamaraEnLote
    }));
    encolarFotosParaOcr(jobs);
  }
}

function completarGpsYPuebloDeCard(card, fotoObj) {
  if (!card) return;
  if (fotoObj && fotoObj.lat !== null && fotoObj.lng !== null) {
    const fotoAcc = typeof fotoObj.gpsAcc === "number" ? fotoObj.gpsAcc : null;
    const cardAcc = typeof card.gpsAcc === "number" ? card.gpsAcc : null;
    if (card.lat === null || (fotoAcc !== null && (cardAcc === null || fotoAcc < cardAcc))) {
      card.lat = fotoObj.lat;
      card.lng = fotoObj.lng;
      card.gpsAcc = fotoAcc;
    }
  }
  if (card.lat === null) {
    const fConGps = (card.fotos || []).find(f => f.lat !== null && f.lng !== null);
    if (fConGps) {
      card.lat = fConGps.lat;
      card.lng = fConGps.lng;
      card.gpsAcc = typeof fConGps.gpsAcc === "number" ? fConGps.gpsAcc : null;
    }
  }
  if (!card.pueblo && card.lat !== null && card.lng !== null) {
    const match = buscarPuebloYCercanosPorGps(card.lat, card.lng);
    if (match && match.pueblo) {
      card.pueblo = match.pueblo;
      card.provincia = match.provincia;
      card.prefijoRA = obtenerPrefijoDePueblo(match.pueblo);
    }
  }
}

// ==================== MOTOR OCR HÍBRIDO (ML KIT INSTANTÁNEO <0,2s + GEMINI EN 2º PLANO + dBm) ====================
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
    }, 3500);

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

// Reanuda OCR pendiente y también lecturas dBm pendientes de fotos Potencia al recuperar cobertura
function reanudarOcrPendienteSiExiste() {
  const pendientes = [];
  const pendientesIds = new Set();
  const potenciasSinDbm = [];

  todasLasTarjetas().forEach(c => {
    c.fotos.forEach(f => {
      if (f.cargando) return;
      if (!f.esCopiaPotencia && (f.ocrEstado === "pendiente" || f.ocrEstado === "leyendo")) {
        pendientes.push({ fotoId: f.id, origen: "REANUDAR", esPaquete: !f.vistaFijadaManual });
        pendientesIds.add(f.id);
      } else if (f.vista === "Potencia" && !f.lecturaDbm && !f.dbmEscaneado && !f.dbmLeyendo) {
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

async function procesarColaOcr() {
  if (APP_DATA.ocrRunning) return;
  APP_DATA.ocrRunning = true;
  const tieneMlKit = Boolean(window.AndroidFTTH && typeof window.AndroidFTTH.ocrBase64 === "function");
  let primerErrorMostrado = false;

  while (APP_DATA.ocrQueue.length > 0) {
    const jobsTanda = APP_DATA.ocrQueue.splice(0, APP_DATA.ocrQueue.length);
    const paraGemini = [];
    let huboCambioMlInstantaneo = false;

    for (const job of jobsTanda) {
      const found = buscarFotoEnTarjetas(job.fotoId);
      if (!found) continue;
      const { card, foto } = found;
      if (foto.cargando || foto.esCopiaPotencia) continue;

      const forzarGemini = Boolean(job.forzarIA);
      const faltaVistaLocal = !foto.vistaFijadaManual;
      const esPotencia = foto.vista === "Potencia";

      if (!forzarGemini && !faltaVistaLocal && foto.vista === "Panorámica") {
        foto.ocrEstado = "sin_codigo";
        delete foto.ocrBase64Temp;
        recalcularIdentidadYAlertasTarjeta(card);
        continue;
      }

      let b64 = foto.ocrBase64Temp;
      if (!b64 && foto.blobId) {
        const blob = await idbGetImageBlob(foto.blobId);
        if (blob) {
          const c = await comprimirImagen(blob, 720, 0.68, true);
          b64 = c.base64;
        }
      }
      if (!b64) continue;

      foto.ocrErrorDetalle = "";

      // PASO 1: ML Kit instantáneo (<0,2 s, sin bloquear en "leyendo")
      let infoMl = null;
      if (tieneMlKit && !forzarGemini && !esPotencia) {
        const textoMl = await llamarMlKitNativo(b64);
        if (textoMl) infoMl = normalizarCodigoStrict(textoMl);
      }

      if (infoMl) {
        foto.ocrEstado = "ok";
        foto.ocrCodigo = infoMl.codigo;
        foto.ocrTipo = infoMl.tipo;
        foto.ocrMotor = "ML Kit";
        foto.ocrRawDescartado = "";
        recalcularIdentidadYAlertasTarjeta(card);
        huboCambioMlInstantaneo = true;

        if (!forzarGemini && !faltaVistaLocal && !esPotencia) {
          delete foto.ocrBase64Temp;
          continue;
        }
      }

      const necesitaGemini =
        navigator.onLine &&
        FTTH_STATE.pin &&
        (
          forzarGemini ||
          faltaVistaLocal ||
          (esPotencia && !foto.dbmEscaneado) ||
          (!infoMl && (foto.vista === "Cerrada" || foto.vista === "Abierta"))
        );

      if (necesitaGemini) {
        if (!infoMl) foto.ocrEstado = "leyendo";
        else if (esPotencia) foto.dbmLeyendo = true;
        paraGemini.push({ job, card, foto, b64, yaTieneMl: Boolean(infoMl) });
      } else {
        // Sin cobertura: NO marcar dbmEscaneado = true para que se reanude al volver la red
        if (!infoMl) foto.ocrEstado = "sin_codigo";
        delete foto.ocrBase64Temp;
        recalcularIdentidadYAlertasTarjeta(card);
      }
    }

    if ((huboCambioMlInstantaneo || paraGemini.length > 0) && !APP_DATA.ruletaAbiertaCardId) {
      renderTarjetas();
    } else {
      actualizarIndicadoresLecturaTodasTarjetas();
    }

    const BATCH_SIZE = 3;

    for (let b = 0; b < paraGemini.length; b += BATCH_SIZE) {
      if (b > 0) await new Promise(r => setTimeout(r, 900));

      const lote = paraGemini.slice(b, b + BATCH_SIZE);
      lote.forEach(item => actualizarIndicadorLecturaEnTarjetaDOM(item.card));

      const payload = lote.length === 1
        ? { action: "ocrDigitos", base64: lote[0].b64 }
        : { action: "ocrDigitos", imagenes: lote.map(x => ({ id: x.foto.id, base64: x.b64 })) };

      let res = null;
      let errMsg = "";

      try {
        res = await apiPost(payload, 35000);
        if (!res || !res.ok) errMsg = (res && (res.errorDetalle || res.error)) || "Error leyendo";
      } catch (err) {
        errMsg = err.message || "Error de red";
      }

      if (res && res.ok) {
        const resultados = Array.isArray(res.resultados)
          ? res.resultados
          : [{
            id: lote[0].foto.id,
            info: res.info,
            vista: res.vista_real || res.vista,
            lectura_dBm: res.lectura_dBm || "",
            rawDescartado: res.rawDescartado
          }];

        lote.forEach((item, idx) => {
          const r = resultados.find(x => x.id === item.foto.id) || resultados[idx] || {};
          const f = item.foto;
          delete f.dbmLeyendo;
          // Marcar dbmEscaneado = true únicamente tras respuesta válida de Gemini
          f.dbmEscaneado = true;

          const dbmLeido = r.lectura_dBm || "";
          if (dbmLeido) {
            f.lecturaDbm = dbmLeido;
          }

          const loc = buscarFotoEnTarjetas(f.id);
          const enCajaCard = loc ? esTarjetaEnCaja(loc.card.id) : false;
          const puedeCambiarVista = !f.vistaFijadaManual || (item.job.forzarIA && !enCajaCard);
          const vistaRes = dbmLeido ? "Potencia" : (r.vista_real || r.vista || "");
          if (vistaRes && puedeCambiarVista) {
            f.vista = vistaRes;
          }

          if (!item.yaTieneMl || item.job.forzarIA) {
            if (r.info) {
              f.ocrEstado = "ok";
              f.ocrCodigo = r.info.codigo;
              f.ocrTipo = r.info.tipo;
              f.ocrMotor = "Gemini";
              f.ocrRawDescartado = "";
            } else {
              f.ocrEstado = "sin_codigo";
              f.ocrRawDescartado = "";
            }
          } else {
            f.ocrMotor = "ML Kit + Gemini";
          }

          delete f.ocrBase64Temp;
          if (loc) recalcularIdentidadYAlertasTarjeta(loc.card);
        });
      } else {
        const es429 = Boolean(res && res.rateLimit);
        const msgFinal = es429
          ? "Límite temporal API (15 RPM). Reintenta en unos segundos."
          : errMsg;

        const afectados = es429 ? paraGemini.slice(b) : lote;
        afectados.forEach(item => {
          const f = item.foto;
          delete f.dbmLeyendo;
          // Nunca marcar dbmEscaneado = true ante error de red/API
          if (!item.yaTieneMl) {
            f.ocrEstado = "error";
            f.ocrErrorDetalle = msgFinal;
          }
          delete f.ocrBase64Temp;
          const locErr = buscarFotoEnTarjetas(f.id);
          if (locErr) recalcularIdentidadYAlertasTarjeta(locErr.card);
        });

        if (!primerErrorMostrado && msgFinal) {
          primerErrorMostrado = true;
          mostrarToast(es429 ? "⏳ " + msgFinal : "OCR: " + msgFinal, 4200);
        }

        if (es429) {
          if (!APP_DATA.ruletaAbiertaCardId) renderTarjetas();
          break;
        }
      }

      if (!APP_DATA.ruletaAbiertaCardId) renderTarjetas();
      else actualizarIndicadoresLecturaTodasTarjetas();
    }
  }

  APP_DATA.ocrRunning = false;

  const modalSubidaAbierto = document.getElementById("confirmarSubidaModal")?.style.display === "flex";
  if (APP_DATA.ruletaAbiertaCardId || modalSubidaAbierto) {
    APP_DATA.consolidacionPendienteOcr = true;
    await guardarSesionLocal();
  } else {
    consolidarTarjetasTrasOcr();
    await guardarSesionYRender();
  }

  const relecturasPend = recogerRelecturasAbiertaPorConflicto();
  if (relecturasPend.length > 0 && navigator.onLine && FTTH_STATE.pin) {
    encolarFotosParaOcr(relecturasPend);
    return;
  }

  programarPrecheckDuplicadosDrive(250);
}

// Extracción de lectura dBm en segundo plano cuando cualquier foto pasa a Potencia (local o ☁️ vía fileId)
async function solicitarLecturaDbmPotencia(card, foto) {
  if (!card || !foto || foto.cargando || foto.lecturaDbm || foto.dbmLeyendo) return;
  if (!navigator.onLine || !FTTH_STATE.pin) return;

  foto.dbmLeyendo = true;
  actualizarIndicadorLecturaEnTarjetaDOM(card);

  try {
    let payload = null;

    if (foto.blobId) {
      const blob = await idbGetImageBlob(foto.blobId);
      if (blob) {
        const comp = await comprimirImagen(blob, 1024, 0.78, true);
        if (comp && comp.base64) {
          payload = { action: "ocrDigitos", base64: comp.base64 };
        }
      }
    } else if (foto.sourceCloudFileId) {
      const b64Cache = await obtenerBase64CacheDriveSinPrefijo(foto.sourceCloudFileId);
      if (b64Cache && b64Cache.length >= 100) {
        payload = { action: "ocrDigitos", base64: b64Cache };
      } else {
        payload = { action: "ocrDigitos", fileId: foto.sourceCloudFileId };
      }
    }

    if (!payload) return;

    const res = await apiPost(payload, 35000);
    if (res && res.ok) {
      // Solo marcar dbmEscaneado tras respuesta válida de Gemini
      foto.dbmEscaneado = true;
      if (res.lectura_dBm) {
        foto.lecturaDbm = res.lectura_dBm;
        if (!APP_DATA.ruletaAbiertaCardId) {
          actualizarMiniaturaUnicaDOM(card, foto);
        }
      }
      await guardarSesionLocal();
    }
  } catch (_) {
  } finally {
    delete foto.dbmLeyendo;
    actualizarIndicadorLecturaEnTarjetaDOM(card);
  }
}

// Rescate individual al tocar ⚠️ Error OCR (solo esa foto, original IDB <=1280 px, Flash completo con cascada)
async function rescatarOcrFotoIndividual(cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto || foto.cargando || foto.esCopiaPotencia) return;

  const motivoPrevio = foto.ocrErrorDetalle ? `Fallo anterior: ${foto.ocrErrorDetalle}` : "Relanzando lectura de alta precisión...";

  if (!navigator.onLine) {
    mostrarToast(`⚠️ Sin cobertura · ${foto.ocrErrorDetalle || "Comprueba conexión y reintenta"}`, 4200);
    return;
  }
  if (!FTTH_STATE.pin) {
    mostrarToast("Inicia sesión con el PIN para leer", 3000);
    return;
  }
  if (foto.rescateActivo) return;

  mostrarToast(motivoPrevio, 2400);
  foto.rescateActivo = true;
  foto.ocrEstado = "leyendo";
  actualizarIndicadorLecturaEnTarjetaDOM(card);
  actualizarMiniaturaUnicaDOM(card, foto);

  try {
    const blob = foto.blobId ? await idbGetImageBlob(foto.blobId) : null;
    if (!blob) throw new Error("Imagen original no disponible en caché local");

    const comp = await comprimirImagen(blob, 1280, 0.84, true);
    if (!comp || !comp.base64) throw new Error("No se pudo preparar la imagen");

    const res = await apiPost({
      action: "ocrDigitos",
      base64: comp.base64,
      rescate: true
    }, 45000);

    if (!res || !res.ok) {
      throw new Error((res && (res.errorDetalle || res.error)) || "Error de lectura en rescate");
    }

    foto.dbmEscaneado = true;
    if (res.lectura_dBm) {
      foto.lecturaDbm = res.lectura_dBm;
    }

    const vistaRes = res.lectura_dBm ? "Potencia" : (res.vista_real || res.vista || "");
    if (vistaRes && !foto.vistaFijadaManual) {
      foto.vista = vistaRes;
    }

    if (res.info) {
      foto.ocrEstado = "ok";
      foto.ocrCodigo = res.info.codigo;
      foto.ocrTipo = res.info.tipo;
      foto.ocrMotor = `Rescate (${res.modelo || "Flash"})`;
      foto.ocrRawDescartado = "";
      foto.ocrErrorDetalle = "";

      if ((card.editadoManual || card.bloqueadaCompletar || card.identidadFijada) && card.codigo && card.codigo !== res.info.codigo) {
        const visAct = formatearCodigoVisible(card.tipo, card.codigo);
        const visNuevo = formatearCodigoVisible(res.info.tipo, res.info.codigo);
        if (confirm(`El rescate leyó ${visNuevo}, pero esta caja tiene ${visAct}. ¿Cambiar a ${visNuevo}?`)) {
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
      const sufDbm = res.lectura_dBm ? ` · ${res.lectura_dBm}` : "";
      mostrarToast(`✅ Rescate OK: ${formatearCodigoVisible(res.info.tipo, res.info.codigo)}${sufDbm}`, 3200);
    } else {
      foto.ocrEstado = "sin_codigo";
      foto.ocrRawDescartado = "";
      foto.ocrErrorDetalle = "";
      recalcularIdentidadYAlertasTarjeta(card);
      mostrarToast(res.lectura_dBm ? `✅ Lectura: ${res.lectura_dBm}` : "Sin código visible en esta foto", 2800);
    }

    evaluarCruceDxfDeTarjeta(card);
    if (!esTarjetaEnCaja(card.id)) fusionarTarjetasLotesSiCorresponde(card.id);
    await guardarSesionYRender();
    programarPrecheckDuplicadosDrive(400);
  } catch (err) {
    foto.ocrEstado = "error";
    foto.ocrErrorDetalle = (err && err.message) ? String(err.message) : "Error de red";
    recalcularIdentidadYAlertasTarjeta(card);
    vibrarAlerta();
    mostrarToast("OCR rescate: " + foto.ocrErrorDetalle, 4500);
    await guardarSesionYRender();
  } finally {
    delete foto.rescateActivo;
    actualizarIndicadorLecturaEnTarjetaDOM(card);
  }
}

// ==================== CONFLICTO CERRADA VS ABIERTA (≤25 m Y <5 MIN) ====================
function estanEnMismoSitioYRango5Min(f1, f2) {
  if (!f1 || !f2) return false;
  const ambosGps = f1.lat !== null && f1.lng !== null && f2.lat !== null && f2.lng !== null;
  const ambosExif = Boolean(f1.hasExifDate && f2.hasExifDate);
  if (!ambosGps && !ambosExif) return false;
  if (ambosGps && distanciaMetros(f1.lat, f1.lng, f2.lat, f2.lng) > 25) return false;
  if (ambosExif && Math.abs((f1.dateMs || 0) - (f2.dateMs || 0)) >= 5 * 60000) return false;
  return true;
}

function recogerRelecturasAbiertaPorConflicto() {
  const jobs = [];
  todasLasTarjetas().forEach(card => {
    if (!card || card.bloqueadaCompletar) return;
    const fCer = card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.vista === "Cerrada" && f.ocrCodigo);
    if (!fCer) return;
    card.fotos.forEach(fAbi => {
      if (
        !fAbi.cargando &&
        !fAbi.esCopiaPotencia &&
        fAbi.vista === "Abierta" &&
        fAbi.ocrCodigo &&
        fAbi.ocrCodigo !== fCer.ocrCodigo &&
        !fAbi.releidaPorConflicto &&
        estanEnMismoSitioYRango5Min(fCer, fAbi)
      ) {
        fAbi.releidaPorConflicto = true;
        jobs.push({
          fotoId: fAbi.id,
          origen: "CONFLICTO_ABIERTA",
          forzarIA: true,
          esPaquete: false
        });
      }
    });
  });
  return jobs;
}

// ==================== RESOLUCIÓN VISUAL DE CONFLICTOS EN UNA CAJA (PRIORIDAD ESTRICTA) ====================
function detectarFotosDesajustadasEnCaja(card) {
  if (!card || !esTarjetaEnCaja(card.id)) return [];
  const listas = card.fotos.filter(f => !f.cargando && !f.esCopiaPotencia && !f.desajusteIgnorado);
  if (listas.length === 0) return [];

  const fCer = card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.vista === "Cerrada" && f.ocrCodigo === card.codigo);
  const fRefGps = card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.lat !== null && f.lng !== null && (!card.codigo || !f.ocrCodigo || f.ocrCodigo === card.codigo));
  const desajustadas = [];

  listas.forEach(f => {
    let motivo = "";
    if (card.codigo && f.ocrCodigo && f.ocrCodigo !== card.codigo) {
      const esAbiertaMismoSitio =
        fCer && f.vista === "Abierta" && estanEnMismoSitioYRango5Min(fCer, f);
      if (!esAbiertaMismoSitio) {
        motivo = `Parece ${formatearCodigoVisible(f.ocrTipo || "CTO", f.ocrCodigo)}`;
      }
    }
    if (!motivo && f.lat !== null && f.lng !== null) {
      const refLat = card.lat !== null ? card.lat : (fRefGps ? fRefGps.lat : null);
      const refLng = card.lng !== null ? card.lng : (fRefGps ? fRefGps.lng : null);
      if (refLat !== null && refLng !== null) {
        const d = distanciaMetros(f.lat, f.lng, refLat, refLng);
        if (d > 45) motivo = `A ${formatearDistanciaHumana(d)} de esta caja`;
      }
    }
    if (motivo) desajustadas.push({ foto: f, motivo });
  });

  if (desajustadas.length > 0 && !card._vibradoIncidencia) {
    card._vibradoIncidencia = true;
    vibrarAlerta();
  } else if (desajustadas.length === 0) {
    card._vibradoIncidencia = false;
  }

  return desajustadas;
}

// Fallo #5 corregido: contar copias activas (esCopiaPotencia) para no dejar tarjeta huérfana "Sin código"
function verificarResetIdentidadSiSinFotosValidas(card) {
  if (!card || card.bloqueadaCompletar) return;
  const hayCloud = Array.isArray(card.cloudFotos) && card.cloudFotos.length > 0;
  if (hayCloud) return;

  const desajSet = new Set(detectarFotosDesajustadasEnCaja(card).map(d => d.foto.id));
  const fotosValidas = (card.fotos || []).filter(f => !f.cargando && !desajSet.has(f.id));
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

function incluirFotoDesajustadaDeTodosModos(cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!foto) return;
  foto.desajusteIgnorado = true;
  guardarSesionYRender();
}

async function pasarFotoDeCajaALotes(cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const idx = card.fotos.findIndex(f => f.id === fotoId);
  if (idx === -1) return;
  const [foto] = card.fotos.splice(idx, 1);

  foto.desajusteIgnorado = false;
  foto.ancladaEnCardId = null;

  const info = foto.ocrCodigo ? normalizarCodigoStrict(foto.ocrCodigo) : null;
  let dest = null;
  if (info) {
    dest = APP_DATA.lotesCards.find(c => c.codigo === info.codigo);
  }
  if (!dest) {
    dest = crearTarjetaNueva({
      tipo: info ? info.tipo : "CTO",
      numNodo: info ? info.numNodo : 1,
      numCaja: info ? info.numCaja : 1,
      prefijoRA: info ? info.prefijo : obtenerPrefijoDePueblo(card.pueblo),
      codigo: info ? info.codigo : "",
      pueblo: foto.lat !== null ? "" : card.pueblo,
      provincia: foto.lat !== null ? "" : card.provincia,
      lat: foto.lat,
      lng: foto.lng,
      gpsAcc: foto.gpsAcc ?? null
    });
    APP_DATA.lotesCards.push(dest);
  }
  dest.fotos.push(foto);
  completarGpsYPuebloDeCard(dest, foto);
  recalcularIdentidadYAlertasTarjeta(dest);

  if (card.fotos.length === 0 && !(card.cloudFotos && card.cloudFotos.length > 0) && !card.mantenerVacia) {
    eliminarTarjetaPorId(card.id);
  } else {
    verificarResetIdentidadSiSinFotosValidas(card);
    recalcularIdentidadYAlertasTarjeta(card);
  }

  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast("Pasada a Varias cajas");
}

async function descartarFotoDesajustada(cardId, fotoId) {
  await eliminarFotoLocal(cardId, fotoId);
  mostrarToast("Foto descartada");
}

// ==================== RESOLUCIÓN DE ALERTA MAL ROTULADA Y REGLA DE CAJA ÚNICA ====================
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
  evaluarCruceDxfDeTarjeta(card);
  if (!esTarjetaEnCaja(card.id)) fusionarTarjetasLotesSiCorresponde(card.id);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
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

async function traerFotosDesdeOtraPestana(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const dup = buscarDuplicadoEnOtraPestana(card);
  if (!dup || !dup.card) return;

  const otra = dup.card;
  fusionarTarjetaEnDestino(card, otra);
  eliminarTarjetaPorId(otra.id);
  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast(`🔗 Fotos unificadas en ${esTarjetaEnCaja(card.id) ? "Una caja" : "Varias cajas"}`, 2600);
}

function irAOtraPestanaPorDuplicado(scopeOtro) {
  cambiarTab(scopeOtro === "caja" ? "caja" : "lotes");
}

// ==================== CONSOLIDACIÓN POST-OCR (INCL. WHATSAPP SIN EXIF CON ASOCIACIÓN HACIA ADELANTE) ====================
function fusionarTarjetasLotesSiCorresponde(cardPrioritariaId = null) {
  let fusionadas = 0;

  for (let i = 0; i < APP_DATA.lotesCards.length; i++) {
    const base = APP_DATA.lotesCards[i];
    if (!base || !base.codigo) continue;

    for (let j = APP_DATA.lotesCards.length - 1; j > i; j--) {
      const otra = APP_DATA.lotesCards[j];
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

      fusionarTarjetaEnDestino(base, otra);
      APP_DATA.lotesCards.splice(j, 1);
      fusionadas++;
    }
  }

  if (fusionadas > 0 && cardPrioritariaId) {
    mostrarToast("🔗 Cajas unificadas en Varias cajas", 2200);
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
    if (f.ocrCodigo) anclas.push({ idx, codigo: f.ocrCodigo });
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
    if (f.ocrCodigo) {
      getGrupo(f.ocrCodigo).push(f);
      return;
    }

    let prev = null;
    let next = null;
    for (let i = 0; i < anclas.length; i++) {
      if (anclas[i].idx < idx) prev = anclas[i];
      if (anclas[i].idx > idx && !next) next = anclas[i];
    }

    if (!prev && next) {
      getGrupo(next.codigo).push(f);
    } else if (prev && !next) {
      getGrupo(prev.codigo).push(f);
    } else if (prev && next) {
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
    recalcularIdentidadYAlertasTarjeta(nueva);
    result.push(nueva);
  });

  return result;
}

function consolidarTarjetasTrasOcr() {
  if (APP_DATA.cajaCard) {
    APP_DATA.cajaCard.relecturaForzada = false;
    delete APP_DATA.cajaCard._codigoPrevioReleer;
    recalcularIdentidadYAlertasTarjeta(APP_DATA.cajaCard);
  }

  APP_DATA.lotesCards.forEach(c => recalcularIdentidadYAlertasTarjeta(c));

  const trasRelectura = [];
  for (const card of APP_DATA.lotesCards) {
    if (card && card.relecturaForzada && !card.bloqueadaCompletar) {
      card.relecturaForzada = false;
      const reales = card.fotos.filter(f => !f.esCopiaPotencia);
      const copiasPot = card.fotos.filter(f => f.esCopiaPotencia);
      const todasError = reales.length > 0 && reales.every(f => f.ocrEstado === "error");

      if (todasError) {
        if (!card.codigo && card._codigoPrevioReleer) {
          const prevInfo = normalizarCodigoStrict(card._codigoPrevioReleer);
          if (prevInfo) {
            card.tipo = prevInfo.tipo;
            card.numNodo = prevInfo.numNodo;
            card.numCaja = prevInfo.numCaja;
            if (prevInfo.prefijo) card.prefijoRA = prevInfo.prefijo;
            card.codigo = prevInfo.codigo;
          }
        }
        delete card._codigoPrevioReleer;
        recalcularIdentidadYAlertasTarjeta(card);
        trasRelectura.push(card);
        continue;
      }

      delete card._codigoPrevioReleer;

      const todasSinExif = reales.length > 1 && reales.every(f => f.sinExifReal);
      if (todasSinExif) {
        trasRelectura.push(...separarSecuenciaSinExifPorCodigo(card));
        continue;
      }

      if (reales.length > 1) {
        const ordenadas = [...reales].sort((a, b) => {
          if (a.hasExifDate && b.hasExifDate) return (a.dateMs || 0) - (b.dateMs || 0);
          if (a.hasExifDate) return -1;
          if (b.hasExifDate) return 1;
          return String(a.fileName || "").localeCompare(String(b.fileName || ""), undefined, { numeric: true });
        });

        const subCards = [];
        const puntuarEncajeSubCard = (sc, f) => {
          const codsSub = sc.fotos.map(x => x.ocrCodigo).filter(Boolean);
          if (f.ocrCodigo && codsSub.length > 0 && !codsSub.includes(f.ocrCodigo)) {
            const cerEnSub = sc.fotos.find(x => x.vista === "Cerrada" && x.ocrCodigo);
            const esConflictoMismoSitio =
              (f.vista === "Abierta" && cerEnSub && estanEnMismoSitioYRango5Min(cerEnSub, f)) ||
              (f.vista === "Cerrada" && sc.fotos.some(x => x.vista === "Abierta" && estanEnMismoSitioYRango5Min(f, x)));
            if (!esConflictoMismoSitio) return -1;
          }

          let minDist = Infinity, minTime = Infinity, hayCompGps = false, hayCompTime = false;
          for (const rf of sc.fotos) {
            if (f.lat !== null && rf.lat !== null) {
              hayCompGps = true;
              const d = distanciaMetros(f.lat, f.lng, rf.lat, rf.lng);
              if (d < minDist) minDist = d;
            }
            if (f.hasExifDate && rf.hasExifDate) {
              hayCompTime = true;
              const dt = Math.abs((f.dateMs || 0) - (rf.dateMs || 0));
              if (dt < minTime) minTime = dt;
            }
          }
          if (hayCompGps && minDist > 25) return -1;
          if (hayCompTime && minTime >= 5 * 60000) return -1;

          let score = 100;
          if (f.ocrCodigo && codsSub.includes(f.ocrCodigo)) score += 1000;
          if (hayCompGps) score += Math.max(0, 50 - minDist);
          if (hayCompTime) score += Math.max(0, 30 - (minTime / 10000));
          return score;
        };

        for (const f of ordenadas) {
          let mejorSc = null, mejorScore = -1;
          for (const sc of subCards) {
            const s = puntuarEncajeSubCard(sc, f);
            if (s > mejorScore) { mejorScore = s; mejorSc = sc; }
          }
          if (!mejorSc) {
            mejorSc = crearTarjetaNueva({ lat: f.lat, lng: f.lng, gpsAcc: f.gpsAcc ?? null });
            subCards.push(mejorSc);
          }
          mejorSc.fotos.push(f);
          completarGpsYPuebloDeCard(mejorSc, f);
        }

        copiasPot.forEach(cp => {
          const destSc = subCards.find(sc => sc.fotos.some(x => x.id === cp.sourceFotoId)) || subCards[0];
          if (destSc) destSc.fotos.push(cp);
        });

        if (subCards.length > 0) {
          subCards[0].id = card.id;
          if (Array.isArray(card.cloudFotos) && card.cloudFotos.length > 0) {
            subCards[0].cloudFotos = card.cloudFotos;
            subCards[0].folderId = card.folderId;
            subCards[0].folderUrl = card.folderUrl;
          }
          subCards.forEach(sc => {
            recalcularIdentidadYAlertasTarjeta(sc);
            if (!sc.pueblo && card.pueblo) {
              sc.pueblo = card.pueblo;
              sc.provincia = card.provincia;
              sc.prefijoRA = obtenerPrefijoDePueblo(card.pueblo);
              evaluarCruceDxfDeTarjeta(sc);
            }
          });
          trasRelectura.push(...subCards);
        } else {
          trasRelectura.push(card);
        }
      } else {
        recalcularIdentidadYAlertasTarjeta(card);
        trasRelectura.push(card);
      }
    } else if (card) {
      card.relecturaForzada = false;
      delete card._codigoPrevioReleer;
      trasRelectura.push(card);
    }
  }
  APP_DATA.lotesCards = trasRelectura;

  const trasSeparar = [];
  for (const card of APP_DATA.lotesCards) {
    if (!card || card.bloqueadaCompletar || card.separadaManual || card.fotos.length <= 1) {
      if (card) trasSeparar.push(card);
      continue;
    }

    const reales = card.fotos.filter(f => !f.esCopiaPotencia);
    if (card.secuenciaSinExif || (reales.length > 1 && reales.every(f => f.sinExifReal))) {
      card.secuenciaSinExif = false;
      trasSeparar.push(...separarSecuenciaSinExifPorCodigo(card));
      continue;
    }

    const tieneAncladas = reales.some(f => f.ancladaEnCardId === card.id);
    if (tieneAncladas) {
      trasSeparar.push(card);
      continue;
    }

    const fCerCard = card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.vista === "Cerrada" && f.ocrCodigo);
    const codigosEfectivos = new Set();
    card.fotos.forEach(f => {
      if (!f.ocrCodigo || f.esCopiaPotencia) return;
      if (fCerCard && f.vista === "Abierta" && f.ocrCodigo !== fCerCard.ocrCodigo && estanEnMismoSitioYRango5Min(fCerCard, f)) {
        codigosEfectivos.add(fCerCard.ocrCodigo);
      } else {
        codigosEfectivos.add(f.ocrCodigo);
      }
    });

    if (codigosEfectivos.size <= 1) {
      trasSeparar.push(card);
      continue;
    }

    const anclas = [];
    card.fotos.forEach((f, idx) => {
      if (!f.ocrCodigo || f.esCopiaPotencia) return;
      const codEf = (fCerCard && f.vista === "Abierta" && f.ocrCodigo !== fCerCard.ocrCodigo && estanEnMismoSitioYRango5Min(fCerCard, f))
        ? fCerCard.ocrCodigo
        : f.ocrCodigo;
      anclas.push({ idx, codigo: codEf, foto: f });
    });

    const grupos = new Map();
    const getGrupo = cod => {
      if (!grupos.has(cod)) grupos.set(cod, []);
      return grupos.get(cod);
    };

    const copiasDiferidas = [];
    card.fotos.forEach((f, idx) => {
      if (f.esCopiaPotencia) {
        copiasDiferidas.push(f);
        return;
      }

      if (f.ocrCodigo) {
        const codEf = (fCerCard && f.vista === "Abierta" && f.ocrCodigo !== fCerCard.ocrCodigo && estanEnMismoSitioYRango5Min(fCerCard, f))
          ? fCerCard.ocrCodigo
          : f.ocrCodigo;
        getGrupo(codEf).push(f);
        return;
      }

      if (f.lat !== null && f.lng !== null) {
        let mejor = null, mejorD = Infinity;
        for (const a of anclas) {
          if (a.foto.lat !== null && a.foto.lng !== null) {
            const d = distanciaMetros(f.lat, f.lng, a.foto.lat, a.foto.lng);
            if (d <= 30 && d < mejorD) { mejorD = d; mejor = a; }
          }
        }
        if (mejor) { getGrupo(mejor.codigo).push(f); return; }
      }

      if (f.hasExifDate && f.dateMs) {
        let mejor = null, mejorT = Infinity;
        for (const a of anclas) {
          if (a.foto.hasExifDate && a.foto.dateMs) {
            const diff = Math.abs(f.dateMs - a.foto.dateMs);
            if (diff <= 5 * 60000 && diff < mejorT) { mejorT = diff; mejor = a; }
          }
        }
        if (mejor) { getGrupo(mejor.codigo).push(f); return; }
      }

      let prev = null, next = null;
      for (const a of anclas) {
        if (a.idx < idx) prev = a;
        if (a.idx > idx && !next) next = a;
      }
      if (!prev && next) getGrupo(next.codigo).push(f);
      else if (prev && !next) getGrupo(prev.codigo).push(f);
      else if (prev && next) {
        const gPrev = getGrupo(prev.codigo);
        if (gPrev.some(x => x.vista === f.vista)) getGrupo(next.codigo).push(f);
        else gPrev.push(f);
      }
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
      const fGps = fotosGrupo.find(x => x.lat !== null && x.lng !== null);
      const nueva = crearTarjetaNueva({
        tipo: info ? info.tipo : card.tipo,
        numNodo: info ? info.numNodo : card.numNodo,
        numCaja: info ? info.numCaja : card.numCaja,
        prefijoRA: info ? info.prefijo : card.prefijoRA,
        codigo: info ? info.codigo : cod,
        pueblo: fGps ? "" : card.pueblo,
        provincia: fGps ? "" : card.provincia,
        lat: fGps ? fGps.lat : card.lat,
        lng: fGps ? fGps.lng : card.lng,
        gpsAcc: fGps ? (fGps.gpsAcc ?? null) : (card.gpsAcc ?? null)
      });
      nueva.fotos = fotosGrupo;
      if (primera) { nueva.id = card.id; primera = false; }
      recalcularIdentidadYAlertasTarjeta(nueva);
      if (!nueva.pueblo && card.pueblo) {
        nueva.pueblo = card.pueblo;
        nueva.provincia = card.provincia;
      }
      trasSeparar.push(nueva);
    });
  }

  APP_DATA.lotesCards = trasSeparar.filter(c =>
    c.fotos.length > 0 || (c.cloudFotos && c.cloudFotos.length > 0) || c.mantenerVacia
  );

  const confirmadas = APP_DATA.lotesCards.filter(c => Boolean(c.codigo) && !c.separadaManual);
  if (confirmadas.length > 0) {
    for (let i = APP_DATA.lotesCards.length - 1; i >= 0; i--) {
      const card = APP_DATA.lotesCards[i];
      if (card.codigo || card.separadaManual || card.bloqueadaCompletar || (card.cloudFotos && card.cloudFotos.length > 0)) continue;

      const sobran = [];
      for (const f of card.fotos) {
        if (f.ancladaEnCardId === card.id || f.esCopiaPotencia || f.sinExifReal) { sobran.push(f); continue; }
        let destino = null, mejorScore = Infinity;
        for (const dest of confirmadas) {
          for (const df of dest.fotos) {
            if (df.esCopiaPotencia) continue;
            const ambosGps = f.lat !== null && df.lat !== null;
            const ambosExif = f.hasExifDate && df.hasExifDate;
            const dist = ambosGps ? distanciaMetros(f.lat, f.lng, df.lat, df.lng) : null;
            const diffT = ambosExif ? Math.abs((f.dateMs || 0) - (df.dateMs || 0)) : null;

            const okGps = dist !== null && dist <= 25;
            const okTiempo = diffT !== null && diffT < 5 * 60000;

            if ((okGps && (diffT === null || okTiempo)) || (!ambosGps && okTiempo)) {
              const score = dist !== null ? dist : (diffT / 1000);
              if (score < mejorScore) { mejorScore = score; destino = dest; }
            }
          }
        }
        if (destino) destino.fotos.push(f);
        else sobran.push(f);
      }
      card.fotos = sobran;
      if (card.fotos.length === 0 && !card.mantenerVacia) APP_DATA.lotesCards.splice(i, 1);
    }
  }

  fusionarTarjetasLotesSiCorresponde(null);
  APP_DATA.lotesCards.forEach(c => recalcularIdentidadYAlertasTarjeta(c));
}

// Fallo #3 corregido: en Una caja, ninguna foto posterior fija identidad mientras la foto índice 0 siga pendiente/leyendo
function recalcularIdentidadYAlertasTarjeta(card) {
  const enCaja = esTarjetaEnCaja(card.id);
  const bloqueadaPorIdentidad = Boolean(
    card.editadoManual ||
    card.bloqueadaCompletar ||
    (enCaja && card.identidadFijada && card.codigo)
  );

  if (!bloqueadaPorIdentidad) {
    const fotosReales = (card.fotos || []).filter(f => !f.esCopiaPotencia);
    const fotoCero = enCaja ? (fotosReales[0] || null) : null;
    const fotoCeroEnCurso = Boolean(
      enCaja &&
      fotoCero &&
      (fotoCero.cargando || fotoCero.ocrEstado === "pendiente" || fotoCero.ocrEstado === "leyendo" || fotoCero.rescateActivo)
    );

    if (!fotoCeroEnCurso) {
      const fPrimeraValida = fotosReales.find(f => !f.cargando && f.ocrCodigo);
      const fCerrada = fotosReales.find(f => !f.cargando && f.vista === "Cerrada" && f.ocrCodigo);
      const fAbierta = fotosReales.find(f => !f.cargando && f.vista === "Abierta" && f.ocrCodigo);
      const ganadora = enCaja ? fPrimeraValida : (fCerrada || fAbierta || fPrimeraValida);

      if (ganadora) {
        const info = normalizarCodigoStrict(ganadora.ocrCodigo);
        if (info) {
          card.tipo = info.tipo;
          card.numNodo = info.numNodo;
          card.numCaja = info.numCaja;
          if (info.prefijo) card.prefijoRA = info.prefijo;
          card.codigo = info.codigo;
          card.dxfAsignado = false;
          if (enCaja) card.identidadFijada = true;

          if (info.tipo === "EMPALME_RA" && info.prefijo && !card.pueblo) {
            const pPorPref = obtenerPuebloPorPrefijo(info.prefijo);
            if (pPorPref) {
              card.pueblo = pPorPref;
              card.provincia = obtenerProvinciaDePueblo(pPorPref);
            }
          }
        }
      }
    }
  }

  if (card.lat === null || card.lng === null) {
    const fGps = card.fotos.find(f => f.lat !== null && f.lng !== null && (!card.codigo || !f.ocrCodigo || f.ocrCodigo === card.codigo));
    if (fGps) {
      card.lat = fGps.lat;
      card.lng = fGps.lng;
      card.gpsAcc = typeof fGps.gpsAcc === "number" ? fGps.gpsAcc : null;
    }
  }

  evaluarCruceDxfDeTarjeta(card);
}

// ==================== TRIANGULACIÓN OCR ↔ .DXF ↔ GPS (SIN AVISOS BASURA · RETRASO "VARIAS CAJAS CERCA") ====================
function obtenerPuntoGpsFiableDeCard(card, fotoPreferida = null) {
  if (fotoPreferida && fotoPreferida.lat !== null && fotoPreferida.lng !== null) {
    return {
      lat: fotoPreferida.lat,
      lng: fotoPreferida.lng,
      acc: typeof fotoPreferida.gpsAcc === "number" ? fotoPreferida.gpsAcc : null
    };
  }
  const conGps = (card.fotos || []).filter(f => !f.cargando && f.lat !== null && f.lng !== null && (!card.codigo || !f.ocrCodigo || f.ocrCodigo === card.codigo));
  if (conGps.length > 0) {
    conGps.sort((a, b) => {
      const aa = typeof a.gpsAcc === "number" ? a.gpsAcc : 9999;
      const ba = typeof b.gpsAcc === "number" ? b.gpsAcc : 9999;
      return aa - ba;
    });
    return {
      lat: conGps[0].lat,
      lng: conGps[0].lng,
      acc: typeof conGps[0].gpsAcc === "number" ? conGps[0].gpsAcc : null
    };
  }
  if (card.lat !== null && card.lng !== null) {
    return {
      lat: card.lat,
      lng: card.lng,
      acc: typeof card.gpsAcc === "number" ? card.gpsAcc : null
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

  const enCaja = esTarjetaEnCaja(card.id);
  const fCer = card.fotos.find(x => !x.cargando && !x.esCopiaPotencia && x.vista === "Cerrada" && x.ocrCodigo);
  const fAbi = card.fotos.find(x => !x.cargando && !x.esCopiaPotencia && x.vista === "Abierta" && x.ocrCodigo);
  if (fCer && fAbi && fCer.ocrCodigo !== fAbi.ocrCodigo && !enCaja) {
    if (!estanEnMismoSitioYRango5Min(fCer, fAbi)) {
      alertas.push(`Fotos mezcladas: Cerrada es ${fCer.ocrCodigo} y Abierta es ${fAbi.ocrCodigo}.`);
    }
  }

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

  const fotoOcrOrigen = card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && f.ocrCodigo === card.codigo)
    || card.fotos.find(f => !f.cargando && !f.esCopiaPotencia && Boolean(f.ocrCodigo));

  const gpsRef = obtenerPuntoGpsFiableDeCard(card, fotoOcrOrigen);
  if (gpsRef) {
    const { lat, lng, acc } = gpsRef;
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

      if (fotoOcrOrigen && card.codigo && tieneDxfPueblo) {
        const ptLeido = mapaPueblo[card.codigo];

        if (ptLeido && card.malRotuladaIgnoradaPara !== card.codigo) {
          const distAlLeido = distanciaMetros(lat, lng, ptLeido.lat, ptLeido.lng);
          const masCercDistinto = cercanosPueblo.find(c => c.codigo !== card.codigo) || null;

          let disparaMalRotulada = false;
          if (acc !== null) {
            if (acc <= 35) {
              const margen = Math.max(45, acc * 1.5);
              const radioCerca = Math.max(30, acc * 1.5);
              if (distAlLeido > margen && masCercDistinto && masCercDistinto.dist <= radioCerca) {
                disparaMalRotulada = true;
              }
            }
          } else {
            if (distAlLeido > 80 && masCercDistinto && masCercDistinto.dist <= 30) {
              disparaMalRotulada = true;
            }
          }

          if (disparaMalRotulada && masCercDistinto) {
            card.alertaMalRotulada = {
              fotoId: fotoOcrOrigen.id,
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
          const suf = masCerc ? ` Aquí marca ${textoConArticuloElemento(masCerc.tipo, masCerc.codigo)}.` : "";
          alertas.push(`${elemActualCap} no está en el plano de ${card.pueblo}.${suf}`);
        }
      } else if (!fotoOcrOrigen && !card.editadoManual && !card.bloqueadaCompletar && cercanos40.length > 0) {
        if (cercanos40.length === 1 && cercanos40[0].dist <= 35) {
          const unico = cercanos40[0];
          const info = normalizarCodigoStrict(unico.codigo);
          if (info) {
            card.tipo = info.tipo;
            card.numNodo = info.numNodo;
            card.numCaja = info.numCaja;
            if (info.prefijo) card.prefijoRA = info.prefijo;
            card.codigo = info.codigo;
            card.dxfAsignado = true;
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

// Fallo #4 corregido: en Una caja conserva vistaFijadaManual al pulsar Releer
async function leerTarjetaConIA(cardId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;

  const fotosNuevas = card.fotos.filter(f => !f.cargando && !f.esCopiaPotencia);
  if (!fotosNuevas.length) {
    mostrarToast("Sin fotos nuevas para releer");
    return;
  }
  if (!navigator.onLine) {
    mostrarToast("Sin internet para releer");
    return;
  }

  const enCaja = esTarjetaEnCaja(card.id);
  const fConGps = fotosNuevas.find(f => f.lat !== null && f.lng !== null);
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
    card.relecturaForzada = !enCaja;
    if (fConGps) {
      card.pueblo = "";
      card.provincia = "";
    }
    fotosNuevas.forEach(f => {
      if (!enCaja) {
        f.ancladaEnCardId = null;
        f.vistaFijadaManual = false;
      }
      f.releidaPorConflicto = false;
      f.desajusteIgnorado = false;
      f.ocrCodigo = null;
      f.ocrTipo = null;
      f.ocrRawDescartado = "";
      f.ocrErrorDetalle = "";
      f.dbmEscaneado = false;
    });
  }

  completarGpsYPuebloDeCard(card, fConGps);
  evaluarCruceDxfDeTarjeta(card);
  renderTarjetas();

  const jobs = fotosNuevas.map(f => ({
    fotoId: f.id,
    origen: "MANUAL_IA",
    forzarIA: true,
    esPaquete: fotosNuevas.length > 1
  }));
  encolarFotosParaOcr(jobs);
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
  evaluarCruceDxfDeTarjeta(card);
  if (!esTarjetaEnCaja(card.id)) fusionarTarjetasLotesSiCorresponde(card.id);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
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
  evaluarCruceDxfDeTarjeta(card);
  if (!esTarjetaEnCaja(card.id)) fusionarTarjetasLotesSiCorresponde(card.id);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

// ==================== JERARQUÍA ESTRICTA DE NUMERACIÓN DE VISTAS (1 vs 1, 2, 3... CON ☁️) ====================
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

// ==================== MENÚ FLOTANTE GLOBAL DE VISTAS Y DE ⋮ (position: fixed, BLINDADO VIEWPORT >= 8px) ====================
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

  posicionarMenuFlotanteEnViewport(menu, triggerBtn, 196, 240);
  APP_DATA.dotsMenuCtx = { key: triggerKey };
}

function abrirDotsFotoLocal(event, cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  const f = card && card.fotos.find(x => x.id === fotoId && !x.cargando);
  if (!card || !f) return;

  const enCaja = esTarjetaEnCaja(card.id);
  const items = [
    enCaja
      ? { label: "🗂️ Pasar a Varias cajas", onClick: () => pasarFotoDeCajaALotes(card.id, f.id) }
      : { label: `↪️ ${textoMoverElemento(card.tipo)}`, onClick: () => abrirMenuMoverFotoLocal(card.id, f.id) }
  ];

  if (!enCaja && card.fotos.length > 1) {
    items.push({ label: "✂️ Separar en caja nueva", onClick: () => separarFotoANuevaTarjeta(card.id, f.id) });
  }
  items.push({ label: `➕ Añadir otra ${f.vista}`, onClick: () => anadirOtraFotoMismaVista(card.id, f.vista) });
  items.push({ label: "🗑️ Eliminar foto", danger: true, onClick: () => eliminarFotoLocal(card.id, f.id) });

  abrirMenuDotsFlotante(event, `local_${card.id}_${f.id}`, items);
}

function abrirDotsFotoCloudCard(event, cardId, fileId) {
  const card = buscarTarjetaPorId(cardId);
  const cf = card && (card.cloudFotos || []).find(x => x.fileId === fileId);
  if (!card || !cf) return;

  abrirMenuDotsFlotante(event, `cloud_${card.id}_${cf.fileId}`, [
    { label: "✏️ Renombrar / Mover", onClick: () => abrirModalMoverFotoDrive(cf.fileId, cf.vista, card.pueblo, card.codigo) },
    { label: "🗑️ Borrar", danger: true, onClick: () => eliminarFotoDeDrive(cf.fileId, card.pueblo, card.codigo) }
  ]);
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

  let html = "";

  if (esCloud) {
    const cf = (card.cloudFotos || []).find(x => x.fileId === fotoId);
    if (!cf || card.tipo !== "CTO" || !esVistaAbiertaOCerrada(cf.vista || cf.nombre)) return;
    const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, "cloud", cf.fileId));
    html = `
      <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); toggleUsarFotoComoPotencia('${card.id}', 'cloud', '${escapeJsAttr(cf.fileId)}', false)">
        <span>${yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia"}</span>
      </button>
    `;
  } else {
    const foto = card.fotos.find(f => f.id === fotoId && !f.cargando);
    if (!foto) return;

    const vistasDisp = card.tipo === "CTO" ? VISTAS_CTO : VISTAS_NO_CTO;
    const conteoCard = contarFotosPorVistaEnCard(card);

    vistasDisp.forEach(v => {
      const esActual = foto.vista === v.val;
      const totalEnVista = conteoCard[v.val] || 0;
      const ocupadaPorOtra = !esActual && totalEnVista > 0;
      const numSiguiente = totalEnVista + 1;
      const lblOpcional = v.opcional ? ` <span class="vf-opt-tag">(opcional)</span>` : "";

      if (esActual) {
        html += `
          <div class="vf-row">
            <button type="button" class="vf-main is-current" onclick="event.stopPropagation(); cerrarMenuSelectorVista()">
              <span>✓ ${escapeHtml(v.val)}${lblOpcional}</span>
            </button>
          </div>
        `;
      } else if (ocupadaPorOtra) {
        html += `
          <div class="vf-row">
            <button type="button" class="vf-main" onclick="event.stopPropagation(); cambiarVistaDesdeSelector('${card.id}', '${foto.id}', '${v.val}', 'swap')">
              <span>${escapeHtml(v.val)}${lblOpcional}</span>
              <span class="vf-swap-tag">⇄</span>
            </button>
            <button type="button" class="vf-add-btn" title="Añadir como ${numSiguiente}ª foto de ${v.val}" onclick="event.stopPropagation(); cambiarVistaDesdeSelector('${card.id}', '${foto.id}', '${v.val}', 'add')">+${numSiguiente}ª</button>
          </div>
        `;
      } else {
        html += `
          <div class="vf-row">
            <button type="button" class="vf-main" onclick="event.stopPropagation(); cambiarVistaDesdeSelector('${card.id}', '${foto.id}', '${v.val}', 'set')">
              <span>${escapeHtml(v.val)}${lblOpcional}</span>
            </button>
          </div>
        `;
      }
    });

    if (card.tipo === "CTO" && !foto.esCopiaPotencia && (foto.vista === "Abierta" || foto.vista === "Cerrada")) {
      const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(card, "local", foto.id));
      html += `
        <div class="vf-sep"></div>
        <button type="button" class="vf-pot-btn" onclick="event.stopPropagation(); cerrarMenuSelectorVista(); toggleUsarFotoComoPotencia('${card.id}', 'local', '${foto.id}', false)">
          <span>${yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia"}</span>
        </button>
      `;
    }
  }

  menu.innerHTML = html;
  posicionarMenuFlotanteEnViewport(menu, triggerBtn, 214, 268);
  APP_DATA.vistaMenuCtx = { cardId, fotoId, esCloud };
}

function cambiarVistaDesdeSelector(cardId, fotoId, nuevaVista, modo) {
  cerrarMenuSelectorVista();
  const card = buscarTarjetaPorId(cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;

  const vistaAnterior = foto.vista;
  if (vistaAnterior === nuevaVista) return;

  if (modo === "swap") {
    const otraLocal = card.fotos.find(f => !f.cargando && f.id !== foto.id && f.vista === nuevaVista);
    if (otraLocal) {
      otraLocal.vista = vistaAnterior;
      otraLocal.vistaFijadaManual = true;
      if (otraLocal.esCopiaPotencia && vistaAnterior !== "Potencia") {
        otraLocal.esCopiaPotencia = false;
      }
    }
  }

  foto.vista = nuevaVista;
  foto.vistaFijadaManual = true;
  if (modo === "add") foto.esExtraMismaVista = true;
  if (foto.esCopiaPotencia && nuevaVista !== "Potencia") {
    foto.esCopiaPotencia = false;
  }

  recalcularIdentidadYAlertasTarjeta(card);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);

  if (nuevaVista === "Potencia" && !foto.lecturaDbm) {
    solicitarLecturaDbmPotencia(card, foto);
  }
}

// ==================== RENDERIZADO DE UNA CAJA Y VARIAS CAJAS ====================
function construirHtmlTituloBotonCard(card) {
  if (!card.codigo) {
    return `<span class="title-type-part">${escapeHtml(etiquetaTipoElemento(card.tipo))}  </span><span class="title-code-part !text-amber-300">Sin código</span>`;
  }
  if (card.tipo === "CTO") {
    return `<span class="title-code-part">${escapeHtml(formatearCodigoVisible("CTO", card.codigo))}</span>`;
  }
  return `<span class="title-type-part">${escapeHtml(etiquetaTipoElemento(card.tipo))}  </span><span class="title-code-part">${escapeHtml(card.codigo)}</span>`;
}

function construirHtmlThumbLocal(card, f) {
  const url = obtenerSrcFotoLocal(f);

  if (f.cargando) {
    if (url) {
      return `
        <div id="thumbWrap_${f.id}" class="thumb-card">
          <span class="prep-mini-badge">⏳ Opt.</span>
          <div class="thumb-media-wrap">
            <div class="thumb-img-box">
              <img id="thumbImg_${f.id}" src="${url}" />
            </div>
            <div class="vista-selector-btn cloud-strip">${escapeHtml(f.vista)}</div>
          </div>
        </div>
      `;
    }
    return `
      <div id="thumbWrap_${f.id}" class="thumb-card">
        <div class="thumb-skeleton">⏳ Opt.</div>
        <div class="text-[10px] text-zinc-400 text-center mt-1.5 font-mono truncate">${escapeHtml(f.fileName || "Cargando...")}</div>
      </div>
    `;
  }

  const esConfDxf = Boolean(card.alertaMalRotulada && card.alertaMalRotulada.fotoId === f.id);
  const codigoDistinto = Boolean(f.ocrEstado === "ok" && f.ocrCodigo && card.codigo && f.ocrCodigo !== card.codigo);
  const sinCodigoEnCard = Boolean(f.ocrEstado === "ok" && f.ocrCodigo && !card.codigo);

  let badgeTopLeft = "";
  if (f.ocrEstado === "leyendo") {
    badgeTopLeft = `<span class="ocr-badge">⚡ Leyendo...</span>`;
  } else if (f.ocrEstado === "error") {
    badgeTopLeft = `<button type="button" class="ocr-badge err clickable" title="Tocar para rescatar lectura OCR" onclick="event.stopPropagation(); rescatarOcrFotoIndividual('${card.id}', '${f.id}')">⚠️ Error OCR</button>`;
  } else if (codigoDistinto || sinCodigoEnCard) {
    const badgeTxt = formatearCodigoVisible(f.ocrTipo, f.ocrCodigo);
    badgeTopLeft = `<button type="button" class="ocr-badge warn clickable" title="Aplicar código" onclick="event.stopPropagation(); aplicarCodigoDesdeBadgeOcr('${card.id}', '${f.id}')">⚠️ ${escapeHtml(badgeTxt)}</button>`;
  }

  const blurBadgeHtml = f.esBorrosa ? `<span class="blur-badge">⚠️ Borrosa</span>` : "";
  const vistaLabel = obtenerEtiquetaVistaUnificada(card, f, false);

  const dbmHtml = f.lecturaDbm
    ? `<div class="dbm-info-line">${escapeHtml(f.lecturaDbm)}</div>`
    : "";

  const repetirBorrosaHtml = f.esBorrosa
    ? `<button type="button" class="btn-repetir-borrosa" onclick="event.stopPropagation(); repetirFotoBorrosa('${card.id}', '${f.id}')">📷 Repetir foto</button>`
    : "";

  const cardClasses = ["thumb-card"];
  if (f.esBorrosa) cardClasses.push("blurry-warn");
  if (esConfDxf) cardClasses.push("dxf-conflict");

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
}

function construirDomTarjeta(card, esEnCaja, cloudParaCargar, excludeFotoIdsSet = null) {
  const el = document.createElement("div");
  el.id = `cardDom_${card.id}`;
  el.className = "element-card";
  el.setAttribute("data-card-id", card.id);

  const ruletaOpen = APP_DATA.ruletaAbiertaCardId === card.id;
  const estadoPueblo = card.pueblo ? `📍 ${card.pueblo}` : "⚠️ Elegir pueblo";
  const clasePueblo = card.pueblo ? "pueblo-pill" : "pueblo-pill sin-gps";
  const menuPuebloId = `menuPueblo_${card.id}`;
  const reqTxt = evaluarProgresoLocalTarjeta(card);
  const fotosVisibles = excludeFotoIdsSet
    ? card.fotos.filter(f => !excludeFotoIdsSet.has(f.id))
    : card.fotos;
  const totalCardFotos = fotosVisibles.length + (card.cloudFotos ? card.cloudFotos.length : 0);
  const leyendoAhora = esTarjetaLeyendoOcr(card);

  const btnsLoteHtml = !esEnCaja
    ? `
      <button type="button" class="btn-lote-ico" onclick="event.stopPropagation(); abrirCamaraEnTarjetaLote('${card.id}')" title="Hacer foto para esta caja">📷</button>
      <button type="button" class="btn-lote-ico" onclick="event.stopPropagation(); abrirGaleriaEnTarjetaLote('${card.id}')" title="Añadir desde galería a esta caja">🖼️</button>
    `
    : "";

  let html = `
    <div class="element-header">
      <div class="eh-code">
        <button type="button" id="titleBtn_${card.id}" class="element-title-btn ${ruletaOpen ? "open" : ""}" onclick="event.stopPropagation(); toggleRuletaCodigo('${card.id}')">
          ${construirHtmlTituloBotonCard(card)}
        </button>
      </div>

      <div class="eh-pueblo relative">
        <button type="button" class="${clasePueblo}" onclick="abrirMenuPueblo(event, '${menuPuebloId}', 'CARD:${card.id}')">${escapeHtml(estadoPueblo)} ▾</button>
        <div id="${menuPuebloId}" class="custom-dd-menu" onclick="event.stopPropagation()"></div>
      </div>

      <div class="eh-releer flex items-center gap-1.5">
        ${btnsLoteHtml}
        <button type="button" id="btnReleer_${card.id}" class="btn-ia-mini ${leyendoAhora ? "is-reading" : ""}" onclick="event.stopPropagation(); leerTarjetaConIA('${card.id}')" title="Releer fotos nuevas">${leyendoAhora ? "⚡ Leyendo..." : "🔄 Releer"}</button>
      </div>

      <div class="eh-close">
        <button type="button" class="btn-close-card" onclick="event.stopPropagation(); pedirConfirmacionCerrarCaja('${card.id}')" title="Cerrar caja">✕</button>
      </div>
    </div>
  `;

  if (ruletaOpen && window.FTTH_WHEEL) {
    html += `<div class="mb-2.5">${window.FTTH_WHEEL.buildHtml(`card_${card.id}`)}</div>`;
  }

  const dupOtra = buscarDuplicadoEnOtraPestana(card);
  if (dupOtra) {
    html += `
      <div class="cross-tab-box">
        <div class="font-semibold leading-snug mb-2">
          🔗 Esta caja ya tiene fotos en <b>${escapeHtml(dupOtra.nombreOtro)}</b>. Unifícalas para evitar duplicados.
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" class="choice-btn selected" onclick="event.stopPropagation(); traerFotosDesdeOtraPestana('${card.id}')">Traer fotos aquí</button>
          <button type="button" class="choice-btn" onclick="event.stopPropagation(); irAOtraPestanaPorDuplicado('${dupOtra.scopeOtro}')">Ir a ${escapeHtml(dupOtra.nombreOtro)}</button>
        </div>
      </div>
    `;
  }

  if (card.alertas && card.alertas.length > 0) {
    html += `<div id="alerts_${card.id}" class="alert-incongruence">${card.alertas.map(a => `⚠️ ${escapeHtml(a)}`).join("<br>")}</div>`;
  } else {
    html += `<div id="alerts_${card.id}" class="alert-incongruence" style="display:none;"></div>`;
  }

  if (card.candidatosCercanos && card.candidatosCercanos.length > 0) {
    html += `
      <div class="candidates-bar">
        <div class="text-[10.5px] font-bold text-sky-300 mb-1.5">📍 Varias cajas cerca</div>
        <div class="flex flex-wrap gap-1.5">
          ${card.candidatosCercanos.map(c =>
            `<button type="button" class="cand-chip" onclick="event.stopPropagation(); aplicarCandidatoCercano('${card.id}', '${escapeJsAttr(c.codigo)}')">${escapeHtml(formatearCodigoVisible(c.tipo, c.codigo))} · ${c.dist}m</button>`
          ).join("")}
        </div>
      </div>
    `;
  }

  html += `
    <div class="status-row">
      <span class="status-line ${reqTxt.ok ? "ok" : "warn"}">${escapeHtml(reqTxt.texto)}</span>
      <span class="text-[10.5px] text-zinc-500 font-mono">${escapeHtml(plural(totalCardFotos, "foto", "fotos"))}</span>
    </div>
  `;

  if (card.alertaMalRotulada) {
    const al = card.alertaMalRotulada;
    const visOcr = formatearCodigoVisible(al.ocrTipo, al.ocrCodigo);
    const visDxf = formatearCodigoVisible(al.dxfTipo, al.dxfCodigo);
    html += `
      <div class="mal-rotulada-box">
        <div class="font-semibold leading-snug mb-2">
          ⚠️ Posible caja mal rotulada: La pegatina dice <b>${escapeHtml(visOcr)}</b> (a ${escapeHtml(formatearDistanciaHumana(al.distOcr))}), pero estás en <b>${escapeHtml(visDxf)}</b> (a ${escapeHtml(formatearDistanciaHumana(al.distDxf))}).
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" class="choice-btn selected" onclick="event.stopPropagation(); resolverMalRotuladaUsarPlano('${card.id}', '${escapeJsAttr(al.dxfCodigo)}')">Usar ${escapeHtml(visDxf)} (plano)</button>
          <button type="button" class="choice-btn" onclick="event.stopPropagation(); resolverMalRotuladaMantenerEtiqueta('${card.id}')">Mantener ${escapeHtml(visOcr)} (etiqueta)</button>
        </div>
      </div>
    `;
  }

  const cloudList = Array.isArray(card.cloudFotos) ? card.cloudFotos : [];
  html += `<div class="thumbs">`;
  if (fotosVisibles.length === 0 && cloudList.length === 0) {
    html += card.cloudCargando
      ? `<div class="col-span-2 text-center text-[11px] text-zinc-400 py-3">Cargando fotos...</div>`
      : `<div class="col-span-2 text-center text-[11px] text-zinc-500 py-2">Sin fotos todavía</div>`;
  }

  fotosVisibles.forEach(f => {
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
    const esCandPotCloud = card.tipo === "CTO" && esVistaAbiertaOCerrada(cf.vista || cf.nombre);
    const franjaCloudHtml = esCandPotCloud
      ? `<button type="button" class="vista-selector-btn" onclick="abrirMenuSelectorVista(event, '${card.id}', '${escapeJsAttr(cf.fileId)}', true)"><span class="truncate text-sky-300">${escapeHtml(vistaCloudLabel)}</span><span class="vista-selector-caret">▾</span></button>`
      : `<div class="vista-selector-btn cloud-strip"><span class="truncate">${escapeHtml(vistaCloudLabel)}</span></div>`;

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

function construirDomBloqueIncidenciaCaja(card, desajustadas) {
  const box = document.createElement("div");
  box.className = "incidencia-card";

  const itemsHtml = desajustadas.map(d => {
    const url = obtenerSrcFotoLocal(d.foto);
    return `
      <div class="incidencia-item">
        <div class="incidencia-row">
          <img class="incidencia-thumb" src="${url}" onclick="event.stopPropagation(); abrirZoomIncidenciaCaja('${card.id}', '${d.foto.id}')" />
          <div class="min-w-0 flex-1">
            <div class="text-[12.5px] font-bold text-red-200 truncate">${escapeHtml(d.motivo)}</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">${escapeHtml(d.foto.vista)} · No cuadra con esta caja</div>
          </div>
        </div>
        <div class="incidencia-actions">
          <button type="button" class="choice-btn" onclick="event.stopPropagation(); incluirFotoDesajustadaDeTodosModos('${card.id}', '${d.foto.id}')">Incluir aquí</button>
          <button type="button" class="choice-btn selected" onclick="event.stopPropagation(); pasarFotoDeCajaALotes('${card.id}', '${d.foto.id}')">Pasar a Varias cajas</button>
          <button type="button" class="choice-btn !text-red-300 !border-red-500/35" onclick="event.stopPropagation(); descartarFotoDesajustada('${card.id}', '${d.foto.id}')">Descartar</button>
        </div>
      </div>
    `;
  }).join("");

  box.innerHTML = `
    <div class="incidencia-head">⚠️ Incidencia (${plural(desajustadas.length, "foto de otra caja", "fotos de otra caja")})</div>
    ${itemsHtml}
  `;
  return box;
}

function actualizarBotonesCamaraCaja() {
  const conteo = contarFotosPorVistaEnCard(APP_DATA.cajaCard);
  const esNoCto = Boolean(APP_DATA.cajaCard && APP_DATA.cajaCard.tipo !== "CTO");
  let hayAlgunoEnVerde = false;

  document.querySelectorAll("#vistaCaja .js-cam-vista-btn[data-vista]").forEach(btn => {
    const v = btn.getAttribute("data-vista");
    const oculto = esNoCto && v === "Potencia";
    btn.style.display = oculto ? "none" : "flex";

    const n = conteo[v] || 0;
    const enVerde = !oculto && n > 0;
    btn.classList.toggle("loaded", enVerde);
    if (enVerde) hayAlgunoEnVerde = true;

    const lbl = btn.querySelector(".cam-lbl");
    if (lbl) {
      lbl.textContent = n >= 2 ? `${v} ×${n}` : v;
    }
  });

  const grid = document.getElementById("cam4GridCaja");
  if (grid) grid.style.gridTemplateColumns = esNoCto ? "repeat(3, 1fr)" : "repeat(4, 1fr)";

  const greenHint = document.getElementById("camGreenHint");
  if (greenHint) greenHint.style.display = hayAlgunoEnVerde ? "block" : "none";
}

function renderTarjetas() {
  const contCaja = document.getElementById("contenedorCaja");
  const contLotes = document.getElementById("contenedorLotes");
  const btnSubirCaja = document.getElementById("btnSubirCaja");
  const btnSubirLotes = document.getElementById("btnSubirLotes");
  const bannerMasivo = document.getElementById("bannerPuebloEnBloque");
  const badgeLotesTab = document.getElementById("badgeLotesCount");

  actualizarBotonesCamaraCaja();
  actualizarBotonesTopBar();

  const cloudParaCargar = [];

  if (contCaja) {
    contCaja.innerHTML = "";
    if (APP_DATA.cajaCard) {
      const desaj = detectarFotosDesajustadasEnCaja(APP_DATA.cajaCard);
      const excludeSet = desaj.length > 0 ? new Set(desaj.map(d => d.foto.id)) : null;
      contCaja.appendChild(construirDomTarjeta(APP_DATA.cajaCard, true, cloudParaCargar, excludeSet));
      if (desaj.length > 0) {
        contCaja.appendChild(construirDomBloqueIncidenciaCaja(APP_DATA.cajaCard, desaj));
      }
    } else {
      contCaja.innerHTML = `
        <div class="empty-state-box">
          <div class="empty-state-title">Documenta una caja paso a paso</div>
          <div class="empty-state-sub">Usa los botones superiores para hacer cada foto o añádelas desde galería</div>
        </div>
      `;
    }
  }
  const nNuevasCaja = APP_DATA.cajaCard ? APP_DATA.cajaCard.fotos.filter(f => !f.cargando).length : 0;
  const hayCloudCaja = Boolean(APP_DATA.cajaCard && APP_DATA.cajaCard.cloudFotos && APP_DATA.cajaCard.cloudFotos.length > 0);
  if (btnSubirCaja) {
    btnSubirCaja.style.display = nNuevasCaja > 0 ? "block" : "none";
    btnSubirCaja.textContent = `☁️ Subir ${hayCloudCaja ? plural(nNuevasCaja, "foto nueva", "fotos nuevas") : plural(nNuevasCaja, "foto", "fotos")}`;
  }

  if (contLotes) {
    contLotes.innerHTML = "";
    if (APP_DATA.lotesCards.length === 0) {
      contLotes.innerHTML = `
        <div class="empty-state-box">
          <div class="empty-state-title">Sube fotos de una o varias cajas a la vez</div>
          <div class="empty-state-sub">Selecciona varias fotos de galería y la app las agrupa automáticamente por caja, GPS y código.</div>
        </div>
      `;
    } else {
      APP_DATA.lotesCards.forEach(c => contLotes.appendChild(construirDomTarjeta(c, false, cloudParaCargar, null)));
    }
  }
  const nNuevasLotes = APP_DATA.lotesCards.reduce((acc, c) => acc + c.fotos.filter(f => !f.cargando).length, 0);
  if (btnSubirLotes) {
    btnSubirLotes.style.display = nNuevasLotes > 0 ? "block" : "none";
    btnSubirLotes.textContent = `☁️ Subir ${plural(nNuevasLotes, "foto", "fotos")} (${plural(APP_DATA.lotesCards.length, "caja", "cajas")})`;
  }
  if (badgeLotesTab) {
    badgeLotesTab.style.display = APP_DATA.lotesCards.length > 0 ? "inline-flex" : "none";
    badgeLotesTab.textContent = String(APP_DATA.lotesCards.length);
  }

  const sinPuebloCount = APP_DATA.lotesCards.filter(c => !c.pueblo && c.fotos.length > 0).length;
  if (bannerMasivo) {
    bannerMasivo.style.display = sinPuebloCount >= 2 ? "flex" : "none";
  }

  if (cloudParaCargar.length > 0) {
    cargarImagenesDriveProgresivamente(cloudParaCargar, it => document.getElementById(it.imgId));
  }

  if (APP_DATA.ruletaAbiertaCardId && window.FTTH_WHEEL) {
    montarRuletaTarjeta(APP_DATA.ruletaAbiertaCardId);
  }
}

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
      evaluarCruceDxfDeTarjeta(card);

      if (cambioTipo && changedCol === "tipo") {
        guardarSesionYRender();
      } else {
        actualizarSoloCabeceraTarjetaDOM(card);
        guardarSesionLocal();
      }
      programarPrecheckDuplicadosDrive(600);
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
    if (!esTarjetaEnCaja(cardId)) fusionarTarjetasLotesSiCorresponde(cardId);
    if (APP_DATA.consolidacionPendienteOcr) {
      APP_DATA.consolidacionPendienteOcr = false;
      consolidarTarjetasTrasOcr();
    }
    guardarSesionLocal();
    programarPrecheckDuplicadosDrive(400);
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

function evaluarProgresoLocalTarjeta(card) {
  const hechas = obtenerVistasHechasDeCard(card);
  if (card.tipo === "CTO") {
    const faltan = [];
    if (!hechas.has("Abierta")) faltan.push("Abierta");
    if (!hechas.has("Cerrada")) faltan.push("Cerrada");
    if (!hechas.has("Potencia")) faltan.push("Potencia");
    if (!hechas.has("Panorámica")) faltan.push("Panorámica");
    if (faltan.length === 0) return { ok: true, texto: "✅ Completa (4/4)" };
    return { ok: false, texto: `🟠 ${textoFaltanVistas(faltan)}` };
  }

  const faltan = [];
  if (!hechas.has("Abierta")) faltan.push("Abierta");
  if (!hechas.has("Panorámica")) faltan.push("Panorámica");
  if (faltan.length === 0) return { ok: true, texto: "✅ Completa (2/2)" };
  return { ok: false, texto: `🟠 ${textoFaltanVistas(faltan)}` };
}

// ============================================================================
// FTTH STUDIO PRO v5.5 — APP.JS COMPLETO (PARTE 3 DE 3)
// Zoom con aislamiento de incidencias, mover/separar/eliminar local,
// pueblos, precheck duplicados, subida iOS/Android, persistencia/copias,
// flujo Mapa/Listado, notificaciones y gestión de fotos en Drive
// ============================================================================

// ==================== ZOOM CON AISLAMIENTO ESTRICTO DE INCIDENCIAS ====================
function construirListaZoomTarjeta(card) {
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const lista = [];

  const desajSet = esTarjetaEnCaja(card.id)
    ? new Set(detectarFotosDesajustadasEnCaja(card).map(d => d.foto.id))
    : new Set();

  card.fotos.filter(f => !f.cargando && !desajSet.has(f.id)).forEach(f => {
    const src = obtenerSrcFotoLocal(f);
    if (!src) return;
    const vistaCap = obtenerEtiquetaVistaUnificada(card, f, false);
    const dbmCap = f.lecturaDbm ? ` · ${f.lecturaDbm}` : "";
    lista.push({
      key: `L:${f.id}`,
      src,
      caption: `${titulo} · ${vistaCap}${dbmCap}`,
      getActions: () => {
        const cNow = buscarTarjetaPorId(card.id);
        if (!cNow) return [];
        const fNow = cNow.fotos.find(x => x.id === f.id);
        if (!fNow) return [];
        const enCaja = esTarjetaEnCaja(cNow.id);
        const acts = [];

        if (cNow.tipo === "CTO" && !fNow.esCopiaPotencia && (fNow.vista === "Abierta" || fNow.vista === "Cerrada")) {
          const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(cNow, "local", fNow.id));
          acts.push({
            label: yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia",
            onClick: (_, curIdx) => {
              toggleUsarFotoComoPotencia(cNow.id, "local", fNow.id, false);
              refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
            }
          });
        }

        acts.push(
          enCaja
            ? { label: "🗂️ Pasar a Varias cajas", closeZoomFirst: true, onClick: () => pasarFotoDeCajaALotes(cNow.id, fNow.id) }
            : { label: `↪️ ${textoMoverElemento(cNow.tipo)}`, closeZoomFirst: true, onClick: () => abrirMenuMoverFotoLocal(cNow.id, fNow.id) }
        );

        if (!enCaja && cNow.fotos.length > 1) {
          acts.push({
            label: "✂️ Separar en caja nueva",
            onClick: (_, curIdx) => {
              separarFotoANuevaTarjeta(cNow.id, fNow.id);
              refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
            }
          });
        }

        acts.push({
          label: `➕ Añadir otra ${fNow.vista}`,
          closeZoomFirst: true,
          onClick: () => anadirOtraFotoMismaVista(cNow.id, fNow.vista)
        });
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
    const src = APP_DATA.driveThumbUrls.get(cf.fileId) || "";
    if (!src) return;
    const vistaCloudCap = obtenerEtiquetaVistaUnificada(card, cf, true);
    lista.push({
      key: `C:${cf.fileId}`,
      src,
      caption: `☁️ ${titulo} · ${vistaCloudCap}`,
      getActions: () => {
        const cNow = buscarTarjetaPorId(card.id);
        const acts = [];
        if (cNow && cNow.tipo === "CTO" && esVistaAbiertaOCerrada(cf.vista || cf.nombre)) {
          const yaEnPot = Boolean(buscarCopiaPotenciaDeOrigen(cNow, "cloud", cf.fileId));
          acts.push({
            label: yaEnPot ? "✓ Quitar copia de Potencia" : "⚡ Usar para Potencia",
            onClick: (_, curIdx) => {
              toggleUsarFotoComoPotencia(cNow.id, "cloud", cf.fileId, false);
              refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
            }
          });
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
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const lista = construirListaZoomTarjeta(card);
  if (!lista.length) return;
  const key = (esCloud ? "C:" : "L:") + targetId;
  const idx = Math.max(0, lista.findIndex(x => x.key === key));
  abrirZoomLista(lista, idx);
}

function abrirZoomIncidenciaCaja(cardId, fotoId) {
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const desaj = detectarFotosDesajustadasEnCaja(card);
  const lista = desaj
    .map(d => {
      const src = obtenerSrcFotoLocal(d.foto);
      if (!src) return null;
      return {
        key: `INC:${d.foto.id}`,
        src,
        caption: `⚠️ Incidencia · ${d.foto.vista} · ${d.motivo}`,
        getActions: () => [
          { label: "✓ Incluir en esta caja", closeZoomFirst: true, onClick: () => incluirFotoDesajustadaDeTodosModos(card.id, d.foto.id) },
          { label: "🗂️ Pasar a Varias cajas", closeZoomFirst: true, onClick: () => pasarFotoDeCajaALotes(card.id, d.foto.id) },
          { label: "🗑️ Descartar foto", danger: true, closeZoomFirst: true, onClick: () => descartarFotoDesajustada(card.id, d.foto.id) }
        ]
      };
    })
    .filter(Boolean);

  if (!lista.length) return;
  const idx = Math.max(0, lista.findIndex(x => x.key === `INC:${fotoId}`));
  abrirZoomLista(lista, idx);
}

// ==================== MENÚ MOVER / SEPARAR / ELIMINAR FOTO LOCAL ====================
function abrirMenuMoverFotoLocal(cardId, fotoId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const otras = APP_DATA.lotesCards.filter(c => c.id !== cardId);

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
    b.className = "small-btn justify-between !py-2.5 !px-3 w-full";
    b.innerHTML = `<span class="font-mono font-bold text-sky-300">${escapeHtml(formatearTituloElemento(dest.tipo, dest.codigo))}</span><span class="text-zinc-400 text-[11px]">${escapeHtml(dest.pueblo || "Sin pueblo")} · ${escapeHtml(plural(dest.fotos.length, "foto", "fotos"))}</span>`;
    b.onclick = () => {
      moverFotoLocalATarjeta(cardId, fotoId, dest.id);
      cerrarModalFotosDrive();
    };
    grid.appendChild(b);
  });

  const bNueva = document.createElement("button");
  bNueva.type = "button";
  bNueva.className = "small-btn justify-center !py-2.5 !bg-sky-600/30 !border-sky-400/40 !text-sky-200 w-full";
  bNueva.textContent = "➕ Nueva caja";
  bNueva.onclick = () => {
    separarFotoANuevaTarjeta(cardId, fotoId);
    cerrarModalFotosDrive();
  };
  grid.appendChild(bNueva);

  document.getElementById("accionesFotosDriveModal").innerHTML = "";
  abrirModalResetScroll("fotosDriveModal");
}

function moverFotoLocalATarjeta(origId, fotoId, destId) {
  const orig = buscarTarjetaPorId(origId);
  const dest = buscarTarjetaPorId(destId);
  if (!orig || !dest) return;
  const idx = orig.fotos.findIndex(f => f.id === fotoId);
  if (idx === -1) return;
  const [foto] = orig.fotos.splice(idx, 1);
  foto.ancladaEnCardId = dest.id;
  dest.fotos.push(foto);
  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    eliminarTarjetaPorId(origId);
  } else {
    verificarResetIdentidadSiSinFotosValidas(orig);
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(dest);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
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
  nueva.fotos.push(foto);
  APP_DATA.lotesCards.push(nueva);

  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    eliminarTarjetaPorId(cardId);
  } else {
    verificarResetIdentidadSiSinFotosValidas(orig);
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(nueva);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

async function eliminarFotoLocal(cardId, fotoId) {
  cerrarFlotantes();
  const card = buscarTarjetaPorId(cardId);
  if (!card) return;
  const target = card.fotos.find(f => f.id === fotoId);
  if (target) liberarPreviewTempFoto(target);
  card.fotos = card.fotos.filter(f => f.id !== fotoId);
  if (card.fotos.length === 0 && !(card.cloudFotos && card.cloudFotos.length > 0) && !card.mantenerVacia) {
    eliminarTarjetaPorId(card.id);
  } else {
    verificarResetIdentidadSiSinFotosValidas(card);
    recalcularIdentidadYAlertasTarjeta(card);
  }
  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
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
    APP_DATA.lotesCards.forEach(c => {
      if (!c.pueblo) {
        c.pueblo = pueblo;
        c.provincia = provincia;
        c.prefijoRA = obtenerPrefijoDePueblo(pueblo);
        evaluarCruceDxfDeTarjeta(c);
        n++;
      }
    });
    fusionarTarjetasLotesSiCorresponde("MASIVO");
    guardarSesionYRender();
    programarPrecheckDuplicadosDrive(400);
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
      if (!esTarjetaEnCaja(card.id)) fusionarTarjetasLotesSiCorresponde(card.id);
      guardarSesionYRender();
      programarPrecheckDuplicadosDrive(400);
    }
  }
};

// ==================== PRE-COMPROBACIÓN DE DUPLICADOS (CANDADO 5s + ANTI-SOBRESCRITURA A CIEGAS) ====================
function construirVistaRealFoto(card, foto) {
  return extraerVistaBaseLocal(foto?.vista || "Cerrada");
}

function claveDupCache(pueblo, codigo, vistaReal) {
  return `${normTexto(pueblo)}|${String(codigo).toUpperCase()}|${normTexto(vistaReal)}`;
}

function recogerConsultasPrecheckSinCache(listaTarjetas) {
  const ahora = Date.now();
  const consultas = [];
  const clavesEnLote = new Set();

  (listaTarjetas || []).forEach(c => {
    if (!c || !c.pueblo || !c.codigo) return;
    c.fotos.filter(f => !f.cargando).forEach(f => {
      const vistaReal = construirVistaRealFoto(c, f);
      const ck = claveDupCache(c.pueblo, c.codigo, vistaReal);
      const cached = APP_DATA.dupCache.get(ck);
      if (cached && (ahora - cached.ts) < 90000) return;
      if (clavesEnLote.has(ck)) return;
      clavesEnLote.add(ck);
      consultas.push({
        key: ck,
        provincia: c.provincia || obtenerProvinciaDePueblo(c.pueblo),
        pueblo: c.pueblo,
        codigo: c.codigo,
        vista: vistaReal
      });
    });
  });

  return consultas;
}

function programarPrecheckDuplicadosDrive(delayMs = 700) {
  clearTimeout(APP_DATA.precheckTimer);
  APP_DATA.precheckTimer = setTimeout(() => ejecutarPrecheckDuplicadosDrive(false), delayMs);
}

async function ejecutarPrecheckDuplicadosDrive(desdeModal = false) {
  const modal = document.getElementById("confirmarSubidaModal");
  const modalAbierto = Boolean(modal && modal.style.display === "flex");
  const fuente = desdeModal && APP_DATA.confirmacionPendiente
    ? APP_DATA.confirmacionPendiente.tarjetas
    : todasLasTarjetas();

  if (!navigator.onLine || !FTTH_STATE.pin) {
    if (desdeModal || modalAbierto) {
      clearTimeout(APP_DATA.precheckTimeoutTimer);
      APP_DATA.precheckEnVuelo = false;
      APP_DATA.precheckAgotado = recogerConsultasPrecheckSinCache(fuente).length > 0;
      if (modalAbierto) renderContenidoConfirmacionSubida();
    }
    return;
  }

  const consultas = recogerConsultasPrecheckSinCache(fuente);
  if (!consultas.length) {
    clearTimeout(APP_DATA.precheckTimeoutTimer);
    APP_DATA.precheckEnVuelo = false;
    APP_DATA.precheckAgotado = false;
    if (modalAbierto) renderContenidoConfirmacionSubida();
    return;
  }

  APP_DATA.precheckEnVuelo = true;
  APP_DATA.precheckAgotado = false;
  if (modalAbierto) renderContenidoConfirmacionSubida();

  clearTimeout(APP_DATA.precheckTimeoutTimer);
  APP_DATA.precheckTimeoutTimer = setTimeout(() => {
    if (APP_DATA.precheckEnVuelo) {
      APP_DATA.precheckEnVuelo = false;
      APP_DATA.precheckAgotado = true;
      const m = document.getElementById("confirmarSubidaModal");
      if (m && m.style.display === "flex") renderContenidoConfirmacionSubida();
    }
  }, 5000);

  try {
    const res = await apiPost({ action: "verificarDuplicados", consultas }, 12000);
    clearTimeout(APP_DATA.precheckTimeoutTimer);
    APP_DATA.precheckEnVuelo = false;

    if (res && res.duplicados) {
      const tsNow = Date.now();
      consultas.forEach(q => {
        const d = res.duplicados[q.key];
        APP_DATA.dupCache.set(q.key, {
          ts: tsNow,
          existe: Boolean(d && d.existe),
          fileId: (d && d.fileId) || "",
          fileName: (d && d.fileName) || ""
        });
      });
      APP_DATA.precheckAgotado = false;
    } else {
      APP_DATA.precheckAgotado = true;
    }
  } catch (_) {
    clearTimeout(APP_DATA.precheckTimeoutTimer);
    APP_DATA.precheckEnVuelo = false;
    APP_DATA.precheckAgotado = true;
  }

  const mAfter = document.getElementById("confirmarSubidaModal");
  if (mAfter && mAfter.style.display === "flex") {
    renderContenidoConfirmacionSubida();
  }
}

// ==================== SUBIDA BLINDADA iOS / ANDROID (NUMERACIÓN 1..N EXPLÍCITA PARA WEB Y APK) ====================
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
    txt.innerHTML = `📡 Pendientes sin red (${plural(pend + fail, "foto", "fotos")})`;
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

function abrirConfirmacionSubida(scope = null) {
  if (APP_DATA.subiendo) {
    mostrarToast("Ya hay una subida en curso...");
    return;
  }
  const sc = scope || (FTTH_STATE.tabActual === "lotes" ? "lotes" : "caja");
  const fuente = sc === "caja" ? (APP_DATA.cajaCard ? [APP_DATA.cajaCard] : []) : APP_DATA.lotesCards;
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
    scope: sc,
    tarjetas: tarjetasConFotos,
    decisionesDup: {}
  };

  const consultasPend = recogerConsultasPrecheckSinCache(tarjetasConFotos);
  if (consultasPend.length > 0 && navigator.onLine && FTTH_STATE.pin) {
    APP_DATA.precheckEnVuelo = true;
    APP_DATA.precheckAgotado = false;
  } else {
    APP_DATA.precheckEnVuelo = false;
    APP_DATA.precheckAgotado = consultasPend.length > 0;
  }

  renderContenidoConfirmacionSubida();
  abrirModalResetScroll("confirmarSubidaModal");

  if (consultasPend.length > 0 && navigator.onLine && FTTH_STATE.pin) {
    clearTimeout(APP_DATA.precheckTimer);
    ejecutarPrecheckDuplicadosDrive(true);
  }
}

async function verFotoActualDuplicado(fileId, fileName) {
  if (!fileId) {
    mostrarToast("Sin vista previa disponible");
    return;
  }
  mostrarToast("Cargando foto actual...", 1500);
  try {
    const b64 = await obtenerImagenDriveCacheada(fileId);
    if (!b64) {
      mostrarToast("No se pudo cargar la foto");
      return;
    }
    abrirZoomSimple(b64, `Actual en Drive · ${fileName || ""}`);
  } catch (_) {
    mostrarToast("Error cargando foto");
  }
}

function setModoDuplicadoSubida(dupKey, modo) {
  if (!APP_DATA.confirmacionPendiente) return;
  APP_DATA.confirmacionPendiente.decisionesDup[dupKey] = modo;
  renderContenidoConfirmacionSubida();
}

function formatearResumenVistasCard(card, fotosListas) {
  return fotosListas.map(f => obtenerEtiquetaVistaUnificada(card, f, false)).join(" · ");
}

function renderContenidoConfirmacionSubida() {
  if (!APP_DATA.confirmacionPendiente) return;
  const { tarjetas, decisionesDup } = APP_DATA.confirmacionPendiente;
  const faltanPueblo = tarjetas.filter(c => !c.pueblo);
  const faltanCodigo = tarjetas.filter(c => !c.codigo);
  const hayPreparando = tarjetas.some(c => c.fotos.some(f => f.cargando));
  const listaEl = document.getElementById("listaConfirmarSubida");
  const avisoBloq = document.getElementById("avisoBloqueoSubida");
  const btnOk = document.getElementById("btnEjecutarSubidaConfirmada");

  let totalASubir = 0;
  let dupSinResolver = 0;
  let ctosSinPotencia = 0;

  listaEl.innerHTML = "";

  tarjetas.forEach(c => {
    const fotosListas = c.fotos.filter(f => !f.cargando);
    const hechas = obtenerVistasHechasDeCard(c);
    if (c.tipo === "CTO" && !hechas.has("Potencia")) ctosSinPotencia++;

    const box = document.createElement("div");
    box.className = "bg-zinc-950 border border-white/10 rounded-xl p-2.5";

    const puebloTxt = c.pueblo ? `📍 ${escapeHtml(c.pueblo)}` : `⚠️ Sin pueblo`;
    const codTxt = c.codigo ? escapeHtml(formatearTituloElemento(c.tipo, c.codigo)) : `⚠️ Sin código`;
    let inner = `
      <div class="flex justify-between items-center mb-1.5">
        <span class="font-mono font-bold ${c.codigo ? "text-sky-300" : "text-red-400"} text-[13px]">${codTxt}</span>
        <span class="text-[11px] font-semibold ${c.pueblo ? "text-zinc-300" : "text-red-400"}">${puebloTxt}</span>
      </div>
      <div class="text-[11px] text-zinc-400">${escapeHtml(formatearResumenVistasCard(c, fotosListas))}</div>
    `;

    const gruposVista = new Map();
    fotosListas.forEach(f => {
      const vr = construirVistaRealFoto(c, f);
      if (!gruposVista.has(vr)) gruposVista.set(vr, []);
      gruposVista.get(vr).push(f);
    });

    gruposVista.forEach((fotosGrupo, vistaReal) => {
      const ck = (c.pueblo && c.codigo) ? claveDupCache(c.pueblo, c.codigo, vistaReal) : "";
      const dup = ck ? APP_DATA.dupCache.get(ck) : null;
      const esDupDrive = Boolean(dup && dup.existe);

      if (esDupDrive) {
        const dupKey = `${c.id}|${vistaReal}`;
        if (!decisionesDup[dupKey] && fotosGrupo.every(f => f.esExtraMismaVista)) {
          decisionesDup[dupKey] = "mantener";
        }
        const dec = decisionesDup[dupKey] || "";
        if (!dec) dupSinResolver++;
        if (dec && dec !== "omitir") totalASubir += fotosGrupo.length;

        const verBtn = dup.fileId
          ? `<button type="button" class="btn-ver-actual" onclick="verFotoActualDuplicado('${escapeJsAttr(dup.fileId)}', '${escapeJsAttr(dup.fileName)}')">👁️ Ver actual</button>`
          : "";
        const extraTxt = fotosGrupo.length > 1 ? ` (${fotosGrupo.length} nuevas)` : "";
        const txtMantener = fotosGrupo.length > 1 ? "Mantener todas" : "Mantener ambas";

        inner += `
          <div class="dup-box">
            <div class="flex justify-between items-center gap-2 mb-2">
              <span class="text-amber-200 font-semibold truncate">⚠️ Ya existe: ${escapeHtml(dup.fileName)}${extraTxt}</span>
              ${verBtn}
            </div>
            <div class="grid grid-cols-3 gap-1.5">
              <button type="button" class="choice-btn ${dec === "sustituir" ? "selected" : ""}" onclick="setModoDuplicadoSubida('${escapeJsAttr(dupKey)}', 'sustituir')">Sustituir</button>
              <button type="button" class="choice-btn ${dec === "mantener" ? "selected" : ""}" onclick="setModoDuplicadoSubida('${escapeJsAttr(dupKey)}', 'mantener')">${txtMantener}</button>
              <button type="button" class="choice-btn ${dec === "omitir" ? "selected" : ""}" onclick="setModoDuplicadoSubida('${escapeJsAttr(dupKey)}', 'omitir')">Omitir</button>
            </div>
          </div>
        `;
      } else {
        totalASubir += fotosGrupo.length;
      }
    });

    box.innerHTML = inner;
    listaEl.appendChild(box);
  });

  if (ctosSinPotencia > 0) {
    const nota = document.createElement("div");
    nota.className = "text-[11px] text-amber-300/90 px-1";
    nota.textContent = `ℹ️ ${plural(ctosSinPotencia, "CTO", "CTOs")} sin foto de Potencia.`;
    listaEl.appendChild(nota);
  }

  if (!APP_DATA.precheckEnVuelo && APP_DATA.precheckAgotado && faltanCodigo.length === 0 && faltanPueblo.length === 0) {
    const notaSinCheck = document.createElement("div");
    notaSinCheck.className = "text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/35 rounded-lg px-2.5 py-1.5";
    notaSinCheck.textContent = "⚠️ Sin comprobar Drive · Se conservarán las fotos previas si ya existía alguna vista.";
    listaEl.appendChild(notaSinCheck);
  }

  if (hayPreparando) {
    avisoBloq.textContent = "⏳ Espera a que terminen de optimizarse las fotos.";
    avisoBloq.style.display = "block";
    btnOk.disabled = true;
    btnOk.textContent = "Optimizando...";
  } else if (faltanCodigo.length > 0 || faltanPueblo.length > 0) {
    const msgs = [];
    if (faltanCodigo.length > 0) msgs.push(`${plural(faltanCodigo.length, "caja", "cajas")} sin código`);
    if (faltanPueblo.length > 0) msgs.push(`${plural(faltanPueblo.length, "caja", "cajas")} sin pueblo`);
    avisoBloq.textContent = `⚠️ Falta: ${msgs.join(" y ")}.`;
    avisoBloq.style.display = "block";
    btnOk.disabled = true;
    btnOk.textContent = "Faltan datos";
  } else if (APP_DATA.precheckEnVuelo) {
    avisoBloq.style.display = "none";
    btnOk.disabled = true;
    btnOk.textContent = "⏳ Comprobando Drive...";
  } else if (dupSinResolver > 0) {
    avisoBloq.style.display = "none";
    btnOk.disabled = true;
    btnOk.textContent = `Resuelve ${plural(dupSinResolver, "duplicado", "duplicados")}`;
  } else if (totalASubir === 0) {
    avisoBloq.style.display = "none";
    btnOk.disabled = true;
    btnOk.textContent = "Nada que subir";
  } else if (APP_DATA.precheckAgotado) {
    avisoBloq.style.display = "none";
    btnOk.disabled = false;
    btnOk.textContent = `☁️ Subir ${plural(totalASubir, "foto", "fotos")} (Sin comprobar Drive)`;
  } else {
    avisoBloq.style.display = "none";
    btnOk.disabled = false;
    btnOk.textContent = `☁️ Subir ${plural(totalASubir, "foto", "fotos")}`;
  }
}

async function ejecutarSubidaConfirmada() {
  if (!APP_DATA.confirmacionPendiente || APP_DATA.subiendo || APP_DATA.precheckEnVuelo) return;
  clearTimeout(APP_DATA.precheckTimeoutTimer);
  document.getElementById("confirmarSubidaModal").style.display = "none";

  const { tarjetas, decisionesDup } = APP_DATA.confirmacionPendiente;
  const cola = [];
  const omitidas = [];

  tarjetas.forEach(c => {
    const fotosListas = c.fotos.filter(f => !f.cargando);
    const gruposPorVista = new Map();
    fotosListas.forEach(f => {
      const vr = construirVistaRealFoto(c, f);
      if (!gruposPorVista.has(vr)) gruposPorVista.set(vr, []);
      gruposPorVista.get(vr).push(f);
    });

    gruposPorVista.forEach((fotosGrupo, vistaReal) => {
      const dupKey = `${c.id}|${vistaReal}`;
      const dec = decisionesDup[dupKey] || "";
      if (dec === "omitir") {
        fotosGrupo.forEach(f => omitidas.push({ cardId: c.id, fotoId: f.id }));
        return;
      }

      const ck = (c.pueblo && c.codigo) ? claveDupCache(c.pueblo, c.codigo, vistaReal) : "";
      const dupEntry = ck ? APP_DATA.dupCache.get(ck) : null;
      const fueComprobado = Boolean(dupEntry && (Date.now() - dupEntry.ts) < 120000);
      const existeEnDrive = Boolean(dupEntry && dupEntry.existe);
      const cloudCount = (c.cloudFotos || []).filter(cf => extraerVistaBaseLocal(cf.vista || cf.nombre) === vistaReal).length;
      const numDriveExistentes = dec === "mantener" ? Math.max(cloudCount, existeEnDrive ? 1 : 0) : 0;
      const totalResultante = numDriveExistentes + fotosGrupo.length;

      APP_DATA.dupCache.delete(claveDupCache(c.pueblo, c.codigo, vistaReal));

      // Matiz 1: si no se pudo comprobar Drive, nunca forzar "sustituir" a ciegas -> usar "mantener" seguro
      const sinComprobar = !fueComprobado && !dec;

      fotosGrupo.forEach((f, idx) => {
        let vistaEnvio = vistaReal;
        let modoFinal = "mantener";

        if (sinComprobar) {
          modoFinal = "mantener";
          vistaEnvio = fotosGrupo.length >= 2 ? `${vistaReal} ${idx + 1}` : vistaReal;
        } else if (dec === "mantener") {
          modoFinal = "mantener";
          if (totalResultante >= 2) {
            vistaEnvio = `${vistaReal} ${numDriveExistentes + idx + 1}`;
          }
        } else if (fotosGrupo.length >= 2) {
          modoFinal = idx === 0 ? "sustituir" : "mantener";
          vistaEnvio = `${vistaReal} ${idx + 1}`;
        } else {
          modoFinal = dec || "sustituir";
          vistaEnvio = vistaReal;
        }

        cola.push({
          cardId: c.id,
          fotoId: f.id,
          clientUploadId: f.clientUploadId || generarUid("up"),
          blobId: f.blobId || "",
          sourceCloudFileId: f.sourceCloudFileId || "",
          provincia: c.provincia || obtenerProvinciaDePueblo(c.pueblo),
          pueblo: c.pueblo,
          codigo: c.codigo,
          tipo: c.tipo,
          vista: vistaEnvio,
          modoDuplicado: modoFinal,
          lat: f.lat ?? c.lat,
          lng: f.lng ?? c.lng
        });
      });
    });
  });

  const limpiarOmitidas = () => {
    omitidas.forEach(om => {
      const card = buscarTarjetaPorId(om.cardId);
      if (card) {
        card.fotos = card.fotos.filter(f => f.id !== om.fotoId);
        if (card.fotos.length === 0) eliminarTarjetaPorId(card.id);
      }
    });
  };

  if (tieneSubidaNativaV4()) {
    await delegarColaAServicioNativoV4(cola, limpiarOmitidas);
    return;
  }

  await procesarColaDeSubida(cola, false, limpiarOmitidas);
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
              lat: item.lat,
              lng: item.lng,
              sourceFileId: item.sourceCloudFileId,
              base64: ""
            }, 35000);

            if (res && res.ok) {
              copiadasEnDrive++;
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
        const card = buscarTarjetaPorId(item.cardId);
        if (card) {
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
          lat: item.lat,
          lng: item.lng,
          sourceFileId: srcCloudId,
          base64: srcCloudId ? "" : b64
        }, 60000);

        if (!res || !res.ok) {
          throw new Error(res?.error || res?.mensaje || "Respuesta inválida del servidor");
        }

        subidasOk++;

        if (res.elementoActualizado) {
          await actualizarCacheLocalElementoDrive(item.pueblo, res.codigo, res.elementoActualizado);
        }

        if (!esDesdeOffline) {
          const card = buscarTarjetaPorId(item.cardId);
          if (card) {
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
      if (APP_DATA.cajaCard && APP_DATA.cajaCard.fotos.length === 0) {
        APP_DATA.cajaCard = null;
      }
      APP_DATA.lotesCards = APP_DATA.lotesCards.filter(c => c.fotos.length > 0);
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
      mostrarToast(`⚠️ ${plural(descartadasSinDatos, "foto expirada", "fotos expiradas")} en caché iOS; añádelas de nuevo`, 4800);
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

async function actualizarCacheLocalElementoDrive(pueblo, codigo, estadoElem) {
  if (!pueblo || !codigo) return;
  if (!FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
    const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
    FTTH_STATE.registrosDrivePorPueblo[pueblo] = cached || { pueblo, elementos: {}, coordenadas: {} };
  }
  const reg = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  if (!reg.elementos) reg.elementos = {};
  if (estadoElem) reg.elementos[codigo] = estadoElem;
  else delete reg.elementos[codigo];
  await idbSet("meta", "drive_reg_" + normTexto(pueblo), reg);
}

// ==================== PERSISTENCIA SESIÓN LOCAL (COMPATIBLE iOS + COPIAS ☁️) Y COPIAS 5/5 ====================
function serializarTarjetaUnica(c) {
  if (!c) return null;
  const { _codigoPrevioReleer, _esSecuenciaSinExifDeEsteLote, _vibradoIncidencia, cloudCargando, alertaMalRotulada, ...cleanCard } = c;
  return {
    ...cleanCard,
    fotos: (c.fotos || []).filter(f => !f.cargando).map(f => {
      const { ocrBase64Temp, previewUrlTemp, rescateActivo, dbmLeyendo, ...cleanFoto } = f;
      return cleanFoto;
    })
  };
}

function programarLimpiezaBlobsDebounced() {
  clearTimeout(APP_DATA.blobCleanupTimer);
  APP_DATA.blobCleanupTimer = setTimeout(() => {
    limpiarBlobsNoUsados();
  }, 5000);
}

async function guardarSesionLocal() {
  await idbSet("meta", "sesion_actual_v48", {
    cajaCard: serializarTarjetaUnica(APP_DATA.cajaCard),
    lotesCards: APP_DATA.lotesCards.map(serializarTarjetaUnica).filter(Boolean)
  });
  programarLimpiezaBlobsDebounced();
}

async function guardarSesionYRender() {
  renderTarjetas();
  await guardarSesionLocal();
}

async function hidratarTarjetaDesdeIDB(c) {
  if (!c) return null;
  const fotosValidas = [];
  for (const f of (c.fotos || [])) {
    if (f.blobId) {
      const blob = await idbGetImageBlob(f.blobId);
      if (blob) {
        asegurarBlobUrl(f.blobId, blob);
        f.cargando = false;
        delete f.previewUrlTemp;
        delete f.rescateActivo;
        delete f.dbmLeyendo;
        fotosValidas.push(f);
      }
    } else if (f.sourceCloudFileId) {
      if (!APP_DATA.driveThumbUrls.has(f.sourceCloudFileId) && typeof idbGetDriveThumbLRU === "function") {
        const cached = await idbGetDriveThumbLRU(f.sourceCloudFileId);
        if (cached) APP_DATA.driveThumbUrls.set(f.sourceCloudFileId, cached);
      }
      f.cargando = false;
      delete f.previewUrlTemp;
      delete f.rescateActivo;
      delete f.dbmLeyendo;
      fotosValidas.push(f);
    }
  }
  c.fotos = fotosValidas;
  if (!Array.isArray(c.cloudFotos)) c.cloudFotos = [];
  if (c.codigo && (c.editadoManual || c.bloqueadaCompletar || fotosValidas.some(f => f.ocrCodigo === c.codigo))) {
    c.identidadFijada = true;
  }
  return (c.fotos.length > 0 || c.cloudFotos.length > 0) ? c : null;
}

async function restaurarSesionLocal() {
  const savedV48 = await idbGet("meta", "sesion_actual_v48");
  if (savedV48 && typeof savedV48 === "object") {
    APP_DATA.cajaCard = await hidratarTarjetaDesdeIDB(savedV48.cajaCard);
    const lotes = [];
    for (const c of (savedV48.lotesCards || [])) {
      const h = await hidratarTarjetaDesdeIDB(c);
      if (h) lotes.push(h);
    }
    APP_DATA.lotesCards = lotes;
    todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
    renderTarjetas();
    return;
  }

  const savedOld = await idbGet("meta", "sesion_actual");
  if (Array.isArray(savedOld) && savedOld.length > 0) {
    const hidratadas = [];
    for (const c of savedOld) {
      const h = await hidratarTarjetaDesdeIDB(c);
      if (h) hidratadas.push(h);
    }
    if (hidratadas.length === 1) APP_DATA.cajaCard = hidratadas[0];
    else APP_DATA.lotesCards = hidratadas;
  }
  todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
  renderTarjetas();
}

async function cargarHistorialLocal() {
  const h = await idbGet("meta", "historial_5");
  APP_DATA.historial = Array.isArray(h) ? h : [];
  const cnt = document.getElementById("contadorHistorial");
  if (cnt) cnt.textContent = String(APP_DATA.historial.length);
}

async function guardarSnapshotHistorial() {
  const todas = todasLasTarjetas();
  if (!todas.length) return;
  const totalFotos = todas.reduce((a, c) => a + c.fotos.filter(f => !f.cargando).length, 0);
  if (totalFotos === 0) return;

  const snap = {
    id: generarUid("snap"),
    ts: Date.now(),
    resumen: todas.map(c => c.codigo ? formatearCodigoVisible(c.tipo, c.codigo) : "Sin código").slice(0, 4).join(", "),
    totalFotos,
    cajaCard: serializarTarjetaUnica(APP_DATA.cajaCard),
    lotesCards: APP_DATA.lotesCards.map(serializarTarjetaUnica).filter(Boolean)
  };
  APP_DATA.historial.unshift(snap);
  APP_DATA.historial = APP_DATA.historial.slice(0, 5);
  await idbSet("meta", "historial_5", APP_DATA.historial);
  const cnt = document.getElementById("contadorHistorial");
  if (cnt) cnt.textContent = String(APP_DATA.historial.length);
}

function abrirModalHistorial() {
  const cont = document.getElementById("listaSnapshotsHistorial");
  cont.innerHTML = "";
  if (!APP_DATA.historial.length) {
    cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-4">Sin copias todavía</div>`;
  } else {
    APP_DATA.historial.forEach(s => {
      const div = document.createElement("div");
      div.className = "bg-zinc-950 border border-white/10 rounded-xl p-2.5 flex justify-between items-center gap-2";
      const hora = new Date(s.ts).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
      div.innerHTML = `
        <div>
          <div class="font-mono font-bold text-sky-300 text-[12.5px]">${escapeHtml(s.resumen || "Sin código")}</div>
          <div class="text-[11px] text-zinc-400">${hora} · ${escapeHtml(plural(s.totalFotos, "foto", "fotos"))}</div>
        </div>
        <button type="button" class="btn-primary-inline !py-1.5 !px-3 !text-[11px]" onclick="restaurarSnapshotHistorial('${s.id}')">Restaurar</button>
      `;
      cont.appendChild(div);
    });
  }
  abrirModalResetScroll("historialModal");
}

async function restaurarSnapshotHistorial(snapId) {
  const snap = APP_DATA.historial.find(s => s.id === snapId);
  if (!snap) return;

  if (snap.cajaCard !== undefined || Array.isArray(snap.lotesCards)) {
    APP_DATA.cajaCard = await hidratarTarjetaDesdeIDB(snap.cajaCard ? JSON.parse(JSON.stringify(snap.cajaCard)) : null);
    const lotes = [];
    for (const c of (snap.lotesCards || [])) {
      const h = await hidratarTarjetaDesdeIDB(JSON.parse(JSON.stringify(c)));
      if (h) lotes.push(h);
    }
    APP_DATA.lotesCards = lotes;
  } else if (Array.isArray(snap.cards)) {
    const lotes = [];
    for (const c of snap.cards) {
      const h = await hidratarTarjetaDesdeIDB(JSON.parse(JSON.stringify(c)));
      if (h) lotes.push(h);
    }
    APP_DATA.cajaCard = lotes.length === 1 ? lotes[0] : null;
    APP_DATA.lotesCards = lotes.length > 1 ? lotes : [];
  }

  todasLasTarjetas().forEach(c => evaluarCruceDxfDeTarjeta(c));
  document.getElementById("historialModal").style.display = "none";
  await guardarSesionYRender();
  mostrarToast("Copia restaurada");
}

function pedirConfirmacionRestaurarPagina() {
  APP_DATA.vaciarScopePendiente = FTTH_STATE.tabActual === "lotes" ? "lotes" : "caja";
  const tit = document.getElementById("tituloVaciarModal");
  if (tit) tit.textContent = APP_DATA.vaciarScopePendiente === "lotes" ? "¿Vaciar todas las cajas?" : "¿Vaciar caja actual?";
  abrirModalResetScroll("confirmarRestaurarModal");
}

async function ejecutarRestauracionPaginaConfirmada() {
  document.getElementById("confirmarRestaurarModal").style.display = "none";
  await guardarSnapshotHistorial();
  if (APP_DATA.vaciarScopePendiente === "lotes") {
    APP_DATA.lotesCards = [];
    mostrarToast("Varias cajas vaciadas");
  } else {
    APP_DATA.cajaCard = null;
    mostrarToast("Caja vaciada");
  }
  await guardarSesionYRender();
}

async function limpiarBlobsNoUsados() {
  const activos = new Set();
  todasLasTarjetas().forEach(c => c.fotos.forEach(f => { if (f.blobId) activos.add(f.blobId); }));
  APP_DATA.colaOffline.forEach(x => { if (x.blobId) activos.add(x.blobId); });
  APP_DATA.historial.forEach(s => {
    if (s.cajaCard) (s.cajaCard.fotos || []).forEach(f => { if (f.blobId) activos.add(f.blobId); });
    (s.lotesCards || s.cards || []).forEach(c => (c.fotos || []).forEach(f => { if (f.blobId) activos.add(f.blobId); }));
  });

  APP_DATA.blobUrls.forEach((url, blobId) => {
    if (!activos.has(blobId)) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      APP_DATA.blobUrls.delete(blobId);
    }
  });

  await idbLimpiarBlobsHuerfanos(activos);
}

// ==================== FLUJO MAPA/LISTADO -> UNA CAJA (CON FUSIÓN AUTOMÁTICA EN VARIAS CAJAS) ====================
async function cargarFotosNubeEnTarjeta(card) {
  if (!card || !card.folderId || !FTTH_STATE.pin || !navigator.onLine) return;
  card.cloudCargando = true;
  renderTarjetas();
  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: card.folderId, codigo: card.codigo, soloMeta: "1" }, 18000);
    card.cloudFotos = (meta && meta.fotos) || [];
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

  if (
    APP_DATA.cajaCard &&
    (APP_DATA.cajaCard.pueblo !== pueblo || APP_DATA.cajaCard.codigo !== codigo) &&
    APP_DATA.cajaCard.fotos.some(f => !f.cargando)
  ) {
    const saliente = APP_DATA.cajaCard;
    APP_DATA.cajaCard = null;
    fusionarTarjetaEnVariasCajas(saliente);
    mostrarToast("Caja anterior movida a Varias cajas", 2600);
  }

  let card = null;
  if (APP_DATA.cajaCard && APP_DATA.cajaCard.pueblo === pueblo && APP_DATA.cajaCard.codigo === codigo) {
    card = APP_DATA.cajaCard;
    card.editadoManual = true;
    card.identidadFijada = true;
    card.bloqueadaCompletar = true;
    card.mantenerVacia = true;
    if (est && est.folderId) {
      card.folderId = est.folderId;
      card.folderUrl = est.folderUrl || "";
    }
  } else {
    const idxLote = APP_DATA.lotesCards.findIndex(c => c.pueblo === pueblo && c.codigo === codigo);
    if (idxLote !== -1) {
      card = APP_DATA.lotesCards.splice(idxLote, 1)[0];
      card.editadoManual = true;
      card.identidadFijada = true;
      card.bloqueadaCompletar = true;
      card.mantenerVacia = true;
      if (est && est.folderId) {
        card.folderId = est.folderId;
        card.folderUrl = est.folderUrl || "";
      }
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
    }
  }

  APP_DATA.cajaCard = card;
  cambiarTab("caja");
  resetearScrollVista("vistaCaja");
  await guardarSesionYRender();

  if (card.folderId) {
    cargarFotosNubeEnTarjeta(card);
  }
};

// ==================== CARGA PROGRESIVA DE MINIATURAS EN NUBE (LRU REAL) ====================
async function obtenerImagenDriveCacheada(fileId) {
  if (APP_DATA.driveThumbUrls.has(fileId)) return APP_DATA.driveThumbUrls.get(fileId);
  const cached = typeof idbGetDriveThumbLRU === "function"
    ? await idbGetDriveThumbLRU(fileId)
    : await idbGet("drive_thumbs", fileId);
  if (cached) {
    APP_DATA.driveThumbUrls.set(fileId, cached);
    return cached;
  }
  const res = await apiGet({ action: "getFotoIndividual", fileId }, 25000);
  if (res && res.base64) {
    APP_DATA.driveThumbUrls.set(fileId, res.base64);
    if (typeof idbSetDriveThumbLRU === "function") await idbSetDriveThumbLRU(fileId, res.base64);
    else await idbSet("drive_thumbs", fileId, res.base64);
    return res.base64;
  }
  return "";
}

async function cargarImagenesDriveProgresivamente(listaMeta, getImgElementFn) {
  let idx = 0;
  async function worker() {
    while (idx < listaMeta.length) {
      const f = listaMeta[idx++];
      try {
        const b64 = await obtenerImagenDriveCacheada(f.fileId);
        const img = getImgElementFn(f);
        if (img && b64) img.src = b64;
      } catch (_) {}
    }
  }
  await Promise.all([worker(), worker()]);
}

// ==================== MODAL VER FOTOS (DESDE MAPA · MENÚ ⋮ FLOTANTE FIXED) ====================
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
  const titulo = document.getElementById("tituloFotosDriveModal");
  const sub = document.getElementById("subtituloFotosDriveModal");
  const grid = document.getElementById("gridFotosDriveModal");
  const acc = document.getElementById("accionesFotosDriveModal");

  const titVis = formatearTituloElemento(tipo, codigo);
  const codVis = formatearCodigoVisible(tipo, codigo);

  grid.className = "thumbs mb-2.5";
  titulo.textContent = titVis;
  sub.textContent = "Cargando fotos...";
  grid.innerHTML = "";
  acc.innerHTML = "";
  abrirModalResetScroll("fotosDriveModal");

  let est = typeof obtenerEstadoElementoEnDrive === "function" ? obtenerEstadoElementoEnDrive(pueblo, codigo) : null;
  if (!est && typeof asegurarRegistroDriveParaMapa === "function") {
    await asegurarRegistroDriveParaMapa(pueblo);
    est = obtenerEstadoElementoEnDrive(pueblo, codigo);
  }

  const pt = FTTH_STATE.diccionarioGps?.porPueblo?.[pueblo]?.[codigo] || null;
  const latArg = pt && typeof pt.lat === "number" ? pt.lat : null;
  const lngArg = pt && typeof pt.lng === "number" ? pt.lng : null;

  if (!est || !est.folderId || !(est.archivos && est.archivos.length)) {
    sub.textContent = "Sin fotos todavía";
    acc.innerHTML = `<button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}', ${latArg}, ${lngArg})">📸 Añadir fotos</button>`;
    return;
  }

  const prog = typeof calcularProgresoElementoMapa === "function"
    ? calcularProgresoElementoMapa({ tipo }, est)
    : { hechas: est.hechas || 0, total: est.total || (tipo === "CTO" ? 4 : 2), completo: Boolean(est.completo) };

  const faltanCalc = [];
  if (est.vistas) {
    if (tipo === "CTO") {
      if (!est.vistas.Abierta) faltanCalc.push("Abierta");
      if (!est.vistas.Cerrada) faltanCalc.push("Cerrada");
      if (!est.vistas.Potencia) faltanCalc.push("Potencia");
      if (!est.vistas["Panorámica"]) faltanCalc.push("Panorámica");
    } else {
      if (!est.vistas.Abierta) faltanCalc.push("Abierta");
      if (!est.vistas["Panorámica"]) faltanCalc.push("Panorámica");
    }
  }

  sub.textContent = prog.completo
    ? `🟢 Completo (${prog.hechas}/${prog.total})`
    : `🟠 ${textoFaltanVistas(faltanCalc.length ? faltanCalc : est.faltan)}`;

  acc.innerHTML = `
    ${est.folderUrl ? `<a href="${est.folderUrl}" target="_blank" class="small-btn">📂 Carpeta</a>` : ""}
    <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}', ${latArg}, ${lngArg})">📸 Añadir más</button>
  `;

  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: est.folderId, codigo, soloMeta: "1" }, 18000);
    const fotos = normalizarEtiquetasListaNube((meta && meta.fotos) || []);
    _fotosDriveModalCtx = { pueblo, codigo, tipo, fotos };

    if (!fotos.length) {
      sub.textContent = "Sin fotos todavía";
      return;
    }

    fotos.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";
      card.innerHTML = `
        <button type="button" class="dots-btn" onclick="abrirDotsFotoDriveExterno(event, '${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', true)">⋮</button>
        <div class="thumb-media-wrap">
          <div class="thumb-img-box">
            <img id="drvModalImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(codVis)}', ${idx}, 'MODAL')" />
          </div>
          <div class="vista-selector-btn cloud-strip"><span class="truncate">${escapeHtml(f.vistaDisplay)}</span></div>
        </div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("drvModalImg_" + f.fileId));
  } catch (_) {
    sub.textContent = "Error cargando fotos.";
  }
};

function cerrarModalFotosDrive() {
  cerrarMenuDotsFlotante();
  document.getElementById("fotosDriveModal").style.display = "none";
}

function construirListaZoomNube(ctx, codigoVisible, origen) {
  return (ctx.fotos || [])
    .map(f => {
      const src = APP_DATA.driveThumbUrls.get(f.fileId) || "";
      if (!src) return null;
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
    })
    .filter(Boolean);
}

function abrirZoomFotosDriveLista(codigoVisible, idx, origen) {
  const ctx = origen === "MODAL" ? _fotosDriveModalCtx : _fotosListadoExpandidoCtx;
  const lista = construirListaZoomNube(ctx, codigoVisible, origen);
  if (lista.length) abrirZoomLista(lista, Math.min(idx, lista.length - 1));
}

// ==================== SALTO DIRECTO DESDE NOTIFICACIÓN ANDROID O LISTADO -> 📍 MAPA ====================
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

  const mAjustes = document.getElementById("pinAdminModal");
  if (mAjustes) mAjustes.style.display = "none";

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

// ==================== VISTA LISTADO (CON BOTÓN COMPACTO 📍 EN CADA FILA) ====================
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

  if (!forzarEscaneo && !FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
    const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
    if (cached && cached.elementos) {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = cached;
      renderListadoExcel();
    }
  } else if (FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
    renderListadoExcel();
  }

  if (!FTTH_STATE.pin || !navigator.onLine) return;

  if (forzarEscaneo) mostrarToast(`Actualizando ${pueblo}...`);

  try {
    const res = await apiGet({
      action: "getRegistroDrive",
      provincia,
      pueblo,
      forzar: forzarEscaneo ? "1" : "0"
    }, 35000);

    if (res && res.elementos) {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = res;
      await idbSet("meta", "drive_reg_" + normTexto(pueblo), res);
      renderListadoExcel();
      if (forzarEscaneo) mostrarToast("Listado actualizado");
    }
  } catch (err) {
    if (forzarEscaneo) mostrarToast("Error actualizando: " + (err.message || "Sin red"));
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

    const vistas = (est && est.vistas) || { Abierta: false, Cerrada: false, Potencia: false, "Panorámica": false };
    const total = tipo === "CTO" ? 4 : 2;
    let hechas = 0;
    let completo = false;
    const faltan = [];

    if (tipo === "CTO") {
      if (!vistas.Abierta) faltan.push("Abierta");
      if (!vistas.Cerrada) faltan.push("Cerrada");
      if (!vistas.Potencia) faltan.push("Potencia");
      if (!vistas["Panorámica"]) faltan.push("Panorámica");
      hechas = 4 - faltan.length;
      completo = faltan.length === 0;
    } else {
      if (!vistas.Abierta) faltan.push("Abierta");
      if (!vistas["Panorámica"]) faltan.push("Panorámica");
      hechas = 2 - faltan.length;
      completo = faltan.length === 0;
    }

    filas.push({
      pueblo,
      codigo,
      codigoVisible: formatearCodigoVisible(tipo, codigo),
      tipo,
      nodo,
      numNodo,
      numCaja,
      prefijo,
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
    exactNodo: null, strictTipo: null, nodeTarget: null, prefTarget: null, singleNum: null, singleNumStr: ""
  };
  if (!qSpace) return intent;

  let m;
  m = qSpace.match(/^(?:(?:empalme|emp|e)\s*(?:ra\s*)?)?([a-z]{3,4})\s*(\d{1,2})$/);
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
  m = qSpace.match(/^(?:empalme|emp|e|rd)\s*(?:rd\s*)?(\d{1,2})\s+(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      intent.exactRd = `E-${pad2(n1)}-${pad2(n2)}`;
      intent.nodeTarget = n1;
      intent.strictTipo = "EMPALME_RD";
      return intent;
    }
  }
  m = qSpace.match(/^e(\d{2})(\d{2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      intent.exactRd = `E-${pad2(n1)}-${pad2(n2)}`;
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
  if (intent.exactRd && fila.tipo === "EMPALME_RD" && codUpper === intent.exactRd) {
    return intent.strictTipo === "EMPALME_RD" ? 1120 : 1040;
  }
  if (intent.strictTipo && fila.tipo !== intent.strictTipo) return 0;
  if (intent.exactNodo && intent.nodeTarget !== null && fila.tipo !== "EMPALME_RA" && fila.numNodo === intent.nodeTarget) {
    return fila.tipo === "CTO" ? 640 : 610;
  }
  if (!intent.exactCto && !intent.exactRd && !intent.exactRa) {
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
  if (intent.exactCto || intent.exactRd || intent.exactRa) return 0;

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
    ...(fila.completo ? ["completa", "completada", "completadas", "ok", "verde"] : ["pendiente", "pendientes", "falta", "faltan", "naranja"]),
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
  guardarPasoEnPilaNav();
  APP_DATA.listado.entradoPorGps = false;
  APP_DATA.listado.nivel = nivel;
  APP_DATA.listado.nodoSeleccionado = nodoNombre;
  APP_DATA.listado.expandidoCodigo = null;
  APP_DATA.listado.animDir = "in";
  resetearScrollVista("vistaListado");
  renderListadoExcel();
}

function crearEncabezadoColumnasListado(conColNodo) {
  const cols = document.createElement("div");
  if (!conColNodo) {
    cols.className = "list-cols-head cols-2";
    cols.innerHTML = `<span>Elemento</span><span class="text-right">Vistas</span><span></span>`;
  } else {
    cols.className = "list-cols-head cols-3";
    cols.innerHTML = `<span>Elemento</span><span class="text-right">Vistas</span><span class="text-right">Nodo</span><span></span>`;
  }
  return cols;
}

function crearElementoFilaListado(f, conColNodo) {
  const wrap = document.createElement("div");
  wrap.className = "excel-row-wrap";
  wrap.id = `rowList_${f.codigo}`;

  const vLetras = f.tipo === "CTO"
    ? `
      <span class="ev-txt ${f.vistas.Abierta ? "ok" : "miss"}">A</span>
      <span class="ev-txt ${f.vistas.Cerrada ? "ok" : "miss"}">C</span>
      <span class="ev-txt ${f.vistas.Potencia ? "ok" : "miss"}">Pt</span>
      <span class="ev-txt ${f.vistas["Panorámica"] ? "ok" : "miss"}">Pn</span>
    `
    : `
      <span class="ev-txt ${f.vistas.Abierta ? "ok" : "miss"}">A</span>
      <span class="ev-txt ${f.vistas["Panorámica"] ? "ok" : "miss"}">Pn</span>
      ${f.vistas.Cerrada ? `<span class="ev-txt opt" title="Cerrada (opcional)">C</span>` : ""}
    `;

  const rowCls = conColNodo ? "excel-row cols-3" : "excel-row cols-2";
  const col3Html = conColNodo
    ? `<div class="text-right text-[11px] font-mono text-zinc-400">${escapeHtml(f.nodo === "Empalmes RA" ? "R.A." : `N-${String(f.numNodo).padStart(2, "0")}`)}</div>`
    : "";

  const tieneCoords = f.lat !== null && f.lng !== null;
  const latArg = tieneCoords ? f.lat : "null";
  const lngArg = tieneCoords ? f.lng : "null";

  const mapBtnHtml = `<button type="button" class="list-map-btn${tieneCoords ? "" : " is-disabled"}" title="${tieneCoords ? "Ver en Mapa" : "Sin coordenadas"}" onclick="event.stopPropagation(); saltarDesdeListadoAMapa('${escapeJsAttr(f.pueblo)}', '${escapeJsAttr(f.codigo)}', '${escapeJsAttr(f.tipo)}', ${latArg}, ${lngArg})">📍</button>`;

  const expandida = APP_DATA.listado.expandidoCodigo === f.codigo;

  wrap.innerHTML = `
    <div class="${rowCls}" onclick="toggleFilaListado('${escapeJsAttr(f.codigo)}')">
      <div class="${f.completo ? "excel-code-ok" : "excel-code-pend"}">
        ${f.completo ? "🟢" : "🟠"} ${escapeHtml(f.codigoVisible)}
      </div>
      <div class="excel-v-pills">
        ${vLetras}
        <span class="text-[10px] text-zinc-500 font-mono ml-0.5">${f.hechas}/${f.total}</span>
      </div>
      ${col3Html}
      ${mapBtnHtml}
    </div>
  `;

  if (expandida) {
    const exp = document.createElement("div");
    exp.className = "excel-row-expanded";
    const faltanTxt = f.completo
      ? `<span class="text-emerald-400 font-semibold">✅ Completo (${escapeHtml(plural(f.numArchivos, "foto", "fotos"))})</span>`
      : `<span class="text-amber-300 font-semibold">🟠 ${escapeHtml(textoFaltanVistas(f.faltan))}</span>`;

    const mapsLink = tieneCoords
      ? `<a href="https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}" target="_blank" class="small-btn">🗺️ Google Maps</a>`
      : "";
    const driveLink = f.folderUrl ? `<a href="${f.folderUrl}" target="_blank" class="small-btn">📂 Carpeta</a>` : "";
    const txtBtnFoto = f.numArchivos > 0 ? "📸 Añadir más" : "📸 Añadir fotos";

    exp.innerHTML = `
      <div class="text-[11.5px] mb-2">${faltanTxt}</div>
      <div id="expFotos_${escapeHtml(f.codigo)}" class="thumbs mb-2.5"></div>
      <div class="flex flex-wrap gap-2">
        ${mapsLink}
        ${driveLink}
        <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="iniciarCompletarElemento('${escapeJsAttr(f.pueblo)}', '${escapeJsAttr(f.codigo)}', '${escapeJsAttr(f.tipo)}', ${latArg}, ${lngArg})">${txtBtnFoto}</button>
      </div>
    `;
    wrap.appendChild(exp);
    setTimeout(() => cargarFotosFilaExpandida(f), 30);
  }

  return wrap;
}

function crearTarjetaGrupoListado(claseGrupo, icono, titulo, filas, esUnicoNodo = false) {
  const card = document.createElement("div");
  card.className = `list-group-card ${claseGrupo}`;

  const okCount = filas.filter(x => x.completo).length;
  const pendCount = filas.length - okCount;

  const metaHtml = esUnicoNodo
    ? (okCount > 0 ? `<span class="text-emerald-400">🟢 Completo</span>` : `<span class="text-amber-400">🟠 Pendiente</span>`)
    : `<span class="text-emerald-400">🟢 ${okCount}</span> · <span class="text-amber-400">🟠 ${pendCount}</span>`;

  const head = document.createElement("div");
  head.className = "list-group-head";
  head.innerHTML = `
    <span class="list-group-title">${icono} ${escapeHtml(titulo)}${!esUnicoNodo ? ` <span class="list-group-count">(${filas.length})</span>` : ""}</span>
    <span class="list-group-meta">${metaHtml}</span>
  `;
  card.appendChild(head);

  card.appendChild(crearEncabezadoColumnasListado(false));
  filas.forEach(f => card.appendChild(crearElementoFilaListado(f, false)));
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

function renderListadoExcel() {
  const cont = document.getElementById("contenedorListadoExcel");
  const tableWrap = cont ? cont.closest(".excel-table-wrap") : null;
  if (!cont) return;

  if (tableWrap) tableWrap.classList.remove("sectioned-mode");

  const todas = construirFilasListadoPueblo(APP_DATA.listado.pueblo);

  if (APP_DATA.listado.busqueda) {
    const intent = parsearIntencionBusqueda(APP_DATA.listado.busqueda);
    const puntuadas = [];
    todas.forEach(f => {
      if (!pasaFiltroEstado(f)) return;
      const score = puntuarBusquedaListado(f, intent);
      if (score > 0) puntuadas.push({ fila: f, score });
    });

    puntuadas.sort((a, b) =>
      (b.score - a.score) || (a.fila.numNodo - b.fila.numNodo) || (a.fila.numCaja - b.fila.numCaja) || a.fila.codigo.localeCompare(b.fila.codigo)
    );

    cont.innerHTML = "";
    if (!puntuadas.length) {
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">Sin resultados para «${escapeHtml(APP_DATA.listado.busqueda)}».</div>`;
      return;
    }

    cont.appendChild(crearEncabezadoColumnasListado(true));

    const vis = puntuadas.slice(0, APP_DATA.listado.limiteBusqueda);
    vis.forEach(x => cont.appendChild(crearElementoFilaListado(x.fila, true)));
    if (puntuadas.length > vis.length) {
      const btnMas = document.createElement("button");
      btnMas.type = "button";
      btnMas.className = "w-full py-2.5 text-[12px] font-bold text-sky-300 bg-zinc-900/70 hover:bg-zinc-800/80 border-t border-white/10";
      btnMas.textContent = `Ver más (${vis.length}/${puntuadas.length})`;
      btnMas.onclick = verMasEnListado;
      cont.appendChild(btnMas);
    }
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
      <div>
        <div class="elem-cat-title">🔗 Empalmes R.A.</div>
        <div class="elem-cat-meta">Total: <b class="text-white">${empalmesRA.length}</b> · <span class="text-emerald-400">🟢 ${vRA}</span> · <span class="text-amber-400">🟠 ${pRA}</span></div>
      </div>
      <span class="text-zinc-400 text-[18px] font-bold">›</span>
    `;
    wrap.appendChild(cRA);

    const vN = elementosRedDist.filter(x => x.completo).length;
    const pN = elementosRedDist.length - vN;
    const cN = document.createElement("div");
    cN.className = "elem-cat-card";
    cN.onclick = () => navegarNivelListado("NODOS");
    cN.innerHTML = `
      <div>
        <div class="elem-cat-title">🏢 Nodos</div>
        <div class="elem-cat-meta">${escapeHtml(plural(listaNodos.length, "nodo", "nodos"))} · <span class="text-emerald-400">🟢 ${vN}</span> · <span class="text-amber-400">🟠 ${pN}</span></div>
      </div>
      <span class="text-zinc-400 text-[18px] font-bold">›</span>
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
      <button type="button" class="small-btn !py-1 !px-2.5" onclick="window.retrocederPasoApp()">‹ Atrás</button>
      <span class="text-[12.5px] font-extrabold text-sky-300">🔗 Empalmes R.A. (${filas.length})</span>
      <span></span>
    `;
    cont.appendChild(bar);

    if (!filas.length) {
      const empty = document.createElement("div");
      empty.className = "text-center text-zinc-500 text-[12px] py-8";
      empty.textContent = "Sin empalmes R.A.";
      cont.appendChild(empty);
      aplicarAnimacionListado(cont);
      return;
    }

    cont.appendChild(crearEncabezadoColumnasListado(false));
    filas.forEach(f => cont.appendChild(crearElementoFilaListado(f, false)));
    aplicarAnimacionListado(cont);
    return;
  }

  if (APP_DATA.listado.nivel === "NODOS") {
    cont.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "list-subbar";
    bar.innerHTML = `
      <button type="button" class="small-btn !py-1 !px-2.5" onclick="window.retrocederPasoApp()">‹ Atrás</button>
      <span class="text-[12.5px] font-extrabold text-sky-300">🏢 Nodos (${listaNodos.length})</span>
      <span></span>
    `;
    cont.appendChild(bar);

    const nodosFiltrados = listaNodos.filter(n => {
      if (APP_DATA.listado.filtroEstado === "PENDIENTES") return n.items.some(x => !x.completo);
      if (APP_DATA.listado.filtroEstado === "COMPLETADAS") return n.items.some(x => x.completo);
      return true;
    });

    if (!nodosFiltrados.length) {
      const empty = document.createElement("div");
      empty.className = "text-center text-zinc-500 text-[12px] py-8";
      empty.textContent = "Sin nodos con este filtro.";
      cont.appendChild(empty);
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
        <div>
          <div class="elem-cat-title">${todoOk ? "🟢" : "🟠"} ${escapeHtml(n.nombre)}</div>
          <div class="elem-cat-meta">${okCount}/${n.items.length} completas · <span class="text-amber-400">🟠 ${escapeHtml(plural(pendCount, "pendiente", "pendientes"))}</span></div>
        </div>
        <span class="text-zinc-400 text-[18px] font-bold">›</span>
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
  const txtBack = APP_DATA.listado.entradoPorGps ? "‹ Ver todos" : "‹ Atrás";

  if (tableWrap) tableWrap.classList.add("sectioned-mode");
  cont.innerHTML = "";

  const bar = document.createElement("div");
  bar.className = "list-subbar-standalone";
  bar.innerHTML = `
    <button type="button" class="small-btn !py-1 !px-2.5" onclick="window.retrocederPasoApp()">${txtBack}</button>
    <span class="text-[13px] font-extrabold text-sky-300">🏢 ${escapeHtml(nodoObj.nombre)}</span>
    <span class="text-[11px] font-mono"><span class="text-emerald-400 font-bold">🟢 ${okNodoTotal}</span> · <span class="text-amber-400 font-bold">🟠 ${pendNodoTotal}</span></span>
  `;
  cont.appendChild(bar);

  if (!mostrarNodo && empNodo.length === 0 && ctoNodo.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-group-card text-center text-zinc-500 text-[12px] py-8";
    empty.textContent = "Sin elementos con este filtro.";
    cont.appendChild(empty);
    aplicarAnimacionListado(cont);
    return;
  }

  if (mostrarNodo) cont.appendChild(crearTarjetaGrupoListado("group-nodo", "🏢", "Nodo", [filaPropioNodo], true));
  if (empNodo.length > 0) cont.appendChild(crearTarjetaGrupoListado("group-emp", "🔀", "Empalmes R.D.", empNodo, false));
  if (ctoNodo.length > 0) cont.appendChild(crearTarjetaGrupoListado("group-cto", "📦", "CTO's", ctoNodo, false));
  aplicarAnimacionListado(cont);
}

function toggleFilaListado(codigo) {
  APP_DATA.listado.expandidoCodigo = APP_DATA.listado.expandidoCodigo === codigo ? null : codigo;
  renderListadoExcel();
}

async function cargarFotosFilaExpandida(fila) {
  const grid = document.getElementById("expFotos_" + fila.codigo);
  if (!grid) return;

  if (!fila.folderId || fila.numArchivos === 0) {
    grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-500">Sin fotos todavía</div>`;
    return;
  }

  grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-400">Cargando miniaturas...</div>`;
  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: fila.folderId, codigo: fila.codigo, soloMeta: "1" }, 18000);
    const fotos = normalizarEtiquetasListaNube((meta && meta.fotos) || []);
    _fotosListadoExpandidoCtx = { pueblo: fila.pueblo, codigo: fila.codigo, tipo: fila.tipo, fotos };

    if (!fotos.length) {
      grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-500">Sin fotos todavía</div>`;
      return;
    }

    grid.innerHTML = "";
    fotos.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";
      card.innerHTML = `
        <button type="button" class="dots-btn" onclick="abrirDotsFotoDriveExterno(event, '${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(fila.pueblo)}', '${escapeJsAttr(fila.codigo)}', false)">⋮</button>
        <div class="thumb-media-wrap">
          <div class="thumb-img-box">
            <img id="expImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(fila.codigoVisible)}', ${idx}, 'LISTADO')" />
          </div>
          <div class="vista-selector-btn cloud-strip"><span class="truncate">${escapeHtml(f.vistaDisplay)}</span></div>
        </div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("expImg_" + f.fileId));
  } catch (_) {
    grid.innerHTML = `<div class="col-span-2 text-[11px] text-amber-300">Error cargando fotos.</div>`;
  }
}

// ==================== MOVER / RENOMBRAR / BORRAR EN NUBE ====================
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
          if (ctx.tipo !== "CTO" && ctx.vista === "Potencia") ctx.vista = "Panorámica";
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

  const vistasDisp = ctx.tipo === "CTO" ? VISTAS_CTO : VISTAS_NO_CTO;
  const cls = ctx.tipo === "CTO" ? "view-chips-4" : "view-chips-3";

  const chips = vistasDisp.map(v => {
    const act = ctx.vista === v.val ? "active" : "";
    const txt = v.opcional ? `${v.val} (opc.)` : v.val;
    return `<div class="v-chip !py-2 !text-[10.5px] ${act}" onclick="elegirVistaModalMover('${v.val}')">${escapeHtml(txt)}</div>`;
  }).join("");

  cCont.innerHTML = `<div class="${cls} !mt-0">${chips}</div>`;
}

function elegirVistaModalMover(vista) {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;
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

  const codigoDestino = construirCodigoElemento(ctx.tipo, ctx.numNodo, ctx.numCaja, ctx.prefijoRA);
  const btn = document.getElementById("btnConfirmarMover");
  if (btn) { btn.disabled = true; btn.textContent = "Guardando..."; }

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

    await actualizarCacheLocalElementoDrive(ctx.puebloDestino, codigoDestino, res.elementoActualizado);
    if (ctx.puebloOrigen !== ctx.puebloDestino || ctx.codigoOrigen !== codigoDestino) {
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
  }
}

async function eliminarFotoDeDrive(fileId, pueblo, codigo) {
  cerrarFlotantes();
  if (!confirm("¿Borrar esta foto?")) return false;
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

    APP_DATA.driveThumbUrls.delete(fileId);
    await idbDelete("drive_thumbs", fileId);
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
  }
}
