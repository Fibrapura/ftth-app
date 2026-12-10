// ============================================================================
// FTTH STUDIO PRO v4.7 — APP.JS
// Ordenación previa EXIF (hora/GPS), compresión doble rápida, prioridad
// Cerrada sobre Abierta con relectura automática, Zoom con ⋮ y Listado v4.6
// ============================================================================

const APP_DATA = {
  cards: [],
  activeCardId: null,
  vistaPendienteInput: "Cerrada",
  proximaFotoEsExtra: false,
  targetCardIdInput: null,
  addFotoCtx: null,
  cardPendienteDesbloqueoId: null,
  cardPendienteCerrarId: null,
  ruletaAbiertaCardId: null,
  blobUrls: new Map(),
  driveThumbUrls: new Map(),
  dupCache: new Map(),
  precheckTimer: null,
  ocrQueue: [],
  ocrRunning: false,
  subiendo: false,
  confirmacionPendiente: null,
  colaOffline: [],
  historial: [],
  navStack: [],
  ultimoRefreshGpsListado: 0,
  notifPendiente: null,
  listado: {
    pueblo: localStorage.getItem("ftth_last_pueblo") || "Águilas",
    provincia: localStorage.getItem("ftth_last_prov") || "Murcia",
    orden: "NODO",
    filtroEstado: "TODAS", // TODAS | PENDIENTES | COMPLETADAS
    busqueda: "",
    nivel: "ROOT",         // ROOT | RA | NODOS | NODO_DETALLE
    nodoSeleccionado: null,
    filtroCercanas: "TODAS",
    expandidoCodigo: null
  },
  moverModalCtx: null,
  mlKitCallbacks: new Map()
};

const VISTAS_CTO = [
  { val: "Abierta", short: "Abi" },
  { val: "Cerrada", short: "Cer" },
  { val: "Potencia", short: "Pot" },
  { val: "Panorámica", short: "Pan" }
];

const VISTAS_NO_CTO = [
  { val: "Abierta", short: "Abi" },
  { val: "Cerrada", short: "Cer" },
  { val: "Panorámica", short: "Pan" }
];

const FILTROS_CERCANAS = [
  { key: "TODAS", label: "Todas" },
  { key: "EMPALME_RA", label: "R.A." },
  { key: "NODO", label: "Nodos" },
  { key: "EMPALME_RD", label: "R.D." },
  { key: "CTO", label: "CTO's" }
];

function escapeJsAttr(str) {
  return escapeHtml(
    String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r?\n/g, " ")
  );
}

// ==================== ARRANQUE INICIAL ====================
document.addEventListener("DOMContentLoaded", async () => {
  configurarDelegacionCamaraConHold();
  iniciarGpsVivo();

  await restaurarSesionLocal();
  await cargarHistorialLocal();
  await cargarColaOfflineLocal();
  if (typeof cargarDiccionarioGpsDesdeServidor === "function") {
    await cargarDiccionarioGpsDesdeServidor(false);
  }

  sincronizarEstadoColaNativa();

  if (!FTTH_STATE.pin) {
    mostrarModalPin("");
  } else {
    actualizarBadgeConexion(navigator.onLine ? "Ajustes" : "Sin red", navigator.onLine);
    sincronizarInicioSilencioso();
    consumirNotificacionPendienteNativa();
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    sincronizarEstadoColaNativa();
    if (FTTH_STATE.pin) consumirNotificacionPendienteNativa();
  }
});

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
      if (APP_DATA.colaOffline.length > 0 && !tieneSubidaNativaV4()) {
        mostrarToast(`${plural(APP_DATA.colaOffline.length, "foto pendiente", "fotos pendientes")} en cola`);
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
    return;
  }
  consumirNotificacionPendienteNativa();
  if (FTTH_STATE.tabActual === "listado") cargarRegistroDrivePueblo(false);
  if (FTTH_STATE.tabActual === "mapa" && typeof iniciarOMostrarMapa === "function") iniciarOMostrarMapa();
};

window.onGpsActualizado = function (gps) {
  if (typeof actualizarMarcadorUsuarioMapa === "function") {
    actualizarMarcadorUsuarioMapa(gps);
  }
  if (
    FTTH_STATE.tabActual === "listado" &&
    APP_DATA.listado.orden === "CERCA" &&
    !APP_DATA.listado.expandidoCodigo
  ) {
    const now = Date.now();
    if (now - APP_DATA.ultimoRefreshGpsListado >= 10000) {
      APP_DATA.ultimoRefreshGpsListado = now;
      renderListadoExcel();
    }
  }
};

window.onRedRecuperada = function () {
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
    fusionarTarjetasDuplicadasSiCorresponde(cid);
    guardarSesionYRender();
    programarPrecheckDuplicadosDrive(400);
  }
};

// ==================== PILA DE NAVEGACIÓN REAL (BOTÓN ATRÁS) ====================
function capturarEstadoNavActual() {
  return {
    tab: FTTH_STATE.tabActual,
    orden: APP_DATA.listado.orden,
    nivel: APP_DATA.listado.nivel,
    nodoSeleccionado: APP_DATA.listado.nodoSeleccionado
  };
}

function sonEstadosNavIguales(a, b) {
  if (!a || !b) return false;
  return (
    a.tab === b.tab &&
    a.orden === b.orden &&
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
  APP_DATA.listado.orden = st.orden || "NODO";
  APP_DATA.listado.nivel = st.nivel || "ROOT";
  APP_DATA.listado.nodoSeleccionado = st.nodoSeleccionado || null;
  APP_DATA.listado.expandidoCodigo = null;

  document.getElementById("btnOrdenNodo")?.classList.toggle("active", APP_DATA.listado.orden === "NODO");
  document.getElementById("btnOrdenCerca")?.classList.toggle("active", APP_DATA.listado.orden === "CERCA");
  const col3 = document.getElementById("col3HeaderListado");
  if (col3) col3.textContent = APP_DATA.listado.orden === "CERCA" ? "Dist." : "Nodo";

  cambiarTab(st.tab || "rafaga", true);
  if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
}

window.retrocederPasoApp = function () {
  if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.busqueda) {
    APP_DATA.listado.busqueda = "";
    const inp = document.getElementById("inputBuscarListado");
    if (inp) inp.value = "";
    renderListadoExcel();
    return true;
  }

  if (APP_DATA.navStack.length > 0) {
    const prev = APP_DATA.navStack.pop();
    aplicarEstadoNav(prev);
    return true;
  }

  if (FTTH_STATE.tabActual === "listado") {
    if (APP_DATA.listado.orden === "CERCA") {
      APP_DATA.listado.orden = "NODO";
      document.getElementById("btnOrdenNodo")?.classList.add("active");
      document.getElementById("btnOrdenCerca")?.classList.remove("active");
      const col3 = document.getElementById("col3HeaderListado");
      if (col3) col3.textContent = "Nodo";
      renderListadoExcel();
      return true;
    }
    if (APP_DATA.listado.nivel === "NODO_DETALLE") {
      APP_DATA.listado.nivel = "NODOS";
      APP_DATA.listado.nodoSeleccionado = null;
      renderListadoExcel();
      return true;
    }
    if (APP_DATA.listado.nivel === "NODOS" || APP_DATA.listado.nivel === "RA") {
      APP_DATA.listado.nivel = "ROOT";
      renderListadoExcel();
      return true;
    }
  }

  if (FTTH_STATE.tabActual !== "rafaga") {
    cambiarTab("rafaga", true);
    return true;
  }
  return false;
};

// ==================== NAVEGACIÓN 3 PESTAÑAS ====================
function cambiarTab(tab, omitirHistorial = false) {
  if (!omitirHistorial && FTTH_STATE.tabActual !== tab) {
    guardarPasoEnPilaNav();
  }

  FTTH_STATE.tabActual = tab;
  document.body.classList.toggle("mode-mapa", tab === "mapa");

  document.getElementById("tabRafaga").classList.toggle("active", tab === "rafaga");
  document.getElementById("tabMapa").classList.toggle("active", tab === "mapa");
  document.getElementById("tabListado").classList.toggle("active", tab === "listado");

  document.getElementById("vistaRafaga").style.display = tab === "rafaga" ? "block" : "none";
  document.getElementById("vistaMapa").style.display = tab === "mapa" ? "block" : "none";
  document.getElementById("vistaListado").style.display = tab === "listado" ? "block" : "none";

  cerrarFlotantes();

  if (tab === "mapa") {
    if (typeof iniciarOMostrarMapa === "function") iniciarOMostrarMapa();
  } else if (tab === "listado") {
    actualizarEtiquetaPuebloListado();
    cargarRegistroDrivePueblo(false);
  }
}
window.cambiarTab = cambiarTab;

// ==================== DELEGACIÓN CÁMARA (1 TOQUE) / GALERÍA (MANTENER 0,6s) ====================
function configurarDelegacionCamaraConHold() {
  const root = document.getElementById("vistaRafaga");
  if (!root || root._camHoldBound) return;
  root._camHoldBound = true;

  let activeBtn = null;
  let holdTimer = null;
  let holdDisparado = false;
  let canceladoPorScroll = false;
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
    e.stopPropagation();

    limpiar();
    activeBtn = btn;
    holdDisparado = false;
    canceladoPorScroll = false;
    startX = e.clientX;
    startY = e.clientY;
    btn.classList.add("holding");

    const vista = btn.getAttribute("data-vista");
    const cardId = btn.getAttribute("data-card-id") || null;

    holdTimer = setTimeout(() => {
      if (!activeBtn || canceladoPorScroll) return;
      holdDisparado = true;
      activeBtn.classList.remove("holding");
      vibrarCorto(35);
      APP_DATA.targetCardIdInput = cardId;
      APP_DATA.proximaFotoEsExtra = false;
      abrirGaleriaUnaVista(vista, cardId);
    }, 600);
  });

  root.addEventListener("pointermove", e => {
    if (!activeBtn) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 14) {
      canceladoPorScroll = true;
      limpiar();
    }
  });

  root.addEventListener("pointerup", e => {
    if (!activeBtn || e.button === 2) return;
    e.stopPropagation();
    const btn = activeBtn;
    const fueHold = holdDisparado;
    const fueScroll = canceladoPorScroll;
    limpiar();

    if (!fueHold && !fueScroll) {
      const vista = btn.getAttribute("data-vista");
      const cardId = btn.getAttribute("data-card-id") || null;
      APP_DATA.targetCardIdInput = cardId;
      APP_DATA.proximaFotoEsExtra = false;
      dispararBotonVistaToqueCorto(vista, cardId);
    }
  });

  root.addEventListener("pointercancel", limpiar);

  root.addEventListener("contextmenu", e => {
    const btn = e.target && e.target.closest ? e.target.closest(".js-cam-vista-btn[data-vista]") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    limpiar();
    const vista = btn.getAttribute("data-vista");
    const cardId = btn.getAttribute("data-card-id") || null;
    APP_DATA.targetCardIdInput = cardId;
    APP_DATA.proximaFotoEsExtra = false;
    abrirGaleriaUnaVista(vista, cardId);
  });
}

function dispararBotonVistaToqueCorto(vista, cardId = null) {
  if (cardId) APP_DATA.activeCardId = cardId;
  if (vista === "Potencia") {
    const card = cardId ? APP_DATA.cards.find(c => c.id === cardId) : obtenerTarjetaActiva();
    const tieneAbiOCer = card && card.fotos.some(f => !f.cargando && (f.vista === "Abierta" || f.vista === "Cerrada"));
    if (tieneAbiOCer) {
      abrirModalPotenciaMinimalista(card);
      return;
    }
  }
  APP_DATA.vistaPendienteInput = vista;
  const cam = document.getElementById("camInput");
  if (cam) cam.click();
}

// ==================== PUENTE GALERÍA NATIVA CON FOTOS YA CARGADAS MARCADAS ====================
function sincronizarContextoGaleriaNativa(targetCardId = null) {
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.setLoadedPhotosContext !== "function") return;
  try {
    const items = [];
    APP_DATA.cards.forEach(c => {
      const etiqueta = c.codigo ? formatearCodigoVisible(c.tipo, c.codigo) : "Otra caja";
      c.fotos.filter(f => !f.cargando).forEach(f => {
        items.push({
          mediaId: Number(f.mediaId || 0),
          fileName: String(f.fileName || ""),
          dateMs: Number(f.dateMs || 0),
          cardId: c.id,
          label: targetCardId && c.id === targetCardId ? "En esta caja" : etiqueta,
          inTarget: Boolean(targetCardId && c.id === targetCardId)
        });
      });
    });
    window.AndroidFTTH.setLoadedPhotosContext(JSON.stringify({
      targetCardId: targetCardId || "",
      items
    }));
  } catch (_) {}
}

function abrirGaleriaUnaVista(vista, targetCardId = null) {
  APP_DATA.vistaPendienteInput = vista;
  APP_DATA.targetCardIdInput = targetCardId;
  sincronizarContextoGaleriaNativa(targetCardId);
  if (window.AndroidFTTH && typeof window.AndroidFTTH.openGallerySingle === "function") {
    window.AndroidFTTH.openGallerySingle(vista);
    return;
  }
  const inp = document.getElementById("vistaFileInput");
  if (inp) inp.click();
}

function abrirPaqueteFotos() {
  APP_DATA.targetCardIdInput = null;
  APP_DATA.proximaFotoEsExtra = false;
  sincronizarContextoGaleriaNativa(null);
  const inp = document.getElementById("paqueteInput");
  if (inp) inp.click();
}

function abrirGaleriaMultiEnCaja(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  APP_DATA.activeCardId = card.id;
  APP_DATA.targetCardIdInput = card.id;
  APP_DATA.proximaFotoEsExtra = false;
  sincronizarContextoGaleriaNativa(card.id);
  const inp = document.getElementById("cardGalMultiInput");
  if (inp) inp.click();
}

function crearNuevaCajaVaciaActiva() {
  const yaHayVacia = APP_DATA.cards.find(c => c.fotos.length === 0 && (!c.cloudFotos || c.cloudFotos.length === 0));
  if (yaHayVacia) {
    APP_DATA.activeCardId = yaHayVacia.id;
    renderTarjetas();
    return;
  }
  const refPueblo = APP_DATA.cards.find(c => c.pueblo);
  const nueva = crearTarjetaNueva({
    pueblo: refPueblo ? refPueblo.pueblo : "",
    provincia: refPueblo ? refPueblo.provincia : "",
    separadaManual: true,
    mantenerVacia: true
  });
  APP_DATA.cards.unshift(nueva);
  APP_DATA.activeCardId = nueva.id;
  renderTarjetas();
}

window.onAndroidNativePhoto = async function (payloadJson) {
  try {
    const data = typeof payloadJson === "string" ? JSON.parse(payloadJson) : payloadJson;
    if (!data || !data.base64) return;
    const vista = data.vista || APP_DATA.vistaPendienteInput || "Cerrada";
    const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: "image/jpeg" });
    const fileFake = new File([blob], data.fileName || `gal_${Date.now()}.jpg`, {
      type: "image/jpeg",
      lastModified: data.dateMs || Date.now()
    });
    const exifOverride = {
      lat: typeof data.lat === "number" ? data.lat : null,
      lng: typeof data.lng === "number" ? data.lng : null,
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

// ==================== MINI-PANEL AÑADIR OTRA FOTO MISMA VISTA (DESDE MENÚ ⋮) ====================
function anadirOtraFotoMismaVista(cardId, vista) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  APP_DATA.activeCardId = cardId;
  APP_DATA.addFotoCtx = { mode: "EXTRA_VISTA", cardId, vista };
  document.getElementById("tituloAddFotoModal").textContent = `Añadir otra ${vista}`;
  document.getElementById("addFotoModal").style.display = "flex";
}

function elegirOrigenAddFoto(origen) {
  document.getElementById("addFotoModal").style.display = "none";
  const ctx = APP_DATA.addFotoCtx;
  APP_DATA.addFotoCtx = null;
  if (!ctx) return;

  const card = APP_DATA.cards.find(c => c.id === ctx.cardId);
  if (!card) return;

  APP_DATA.activeCardId = card.id;
  APP_DATA.targetCardIdInput = card.id;
  APP_DATA.proximaFotoEsExtra = true;
  APP_DATA.vistaPendienteInput = ctx.vista;

  if (origen === "CAMARA") {
    document.getElementById("camInput")?.click();
  } else {
    abrirGaleriaUnaVista(ctx.vista, card.id);
  }
}

// ==================== MODAL POTENCIA MINIMALISTA ====================
function abrirModalPotenciaMinimalista(card) {
  const wrap = document.getElementById("potThumbsWrap");
  const grid = document.getElementById("potThumbsGrid");
  grid.innerHTML = "";

  const candidatas = card.fotos.filter(f => !f.cargando && (f.vista === "Abierta" || f.vista === "Cerrada"));
  if (candidatas.length > 0) {
    wrap.style.display = "block";
    candidatas.forEach(f => {
      const url = APP_DATA.blobUrls.get(f.blobId) || "";
      const btn = document.createElement("div");
      btn.className = "pot-thumb-btn" + (f.usarParaPotencia ? " active" : "");
      btn.innerHTML = `
        <img src="${url}" />
        <div class="text-[11px] font-bold mt-1 ${f.usarParaPotencia ? "text-emerald-300" : "text-zinc-200"}">
          ${f.usarParaPotencia ? "✓ " : ""}${escapeHtml(f.vista)}
        </div>
      `;
      btn.onclick = () => {
        const nuevoEstado = !f.usarParaPotencia;
        card.fotos.forEach(x => { x.usarParaPotencia = false; });
        f.usarParaPotencia = nuevoEstado;
        document.getElementById("potenciaModal").style.display = "none";
        guardarSesionYRender();
        programarPrecheckDuplicadosDrive(400);
      };
      grid.appendChild(btn);
    });
  } else {
    wrap.style.display = "none";
  }

  document.getElementById("potenciaModal").style.display = "flex";
}

function elegirOpcionPotencia(opcion) {
  document.getElementById("potenciaModal").style.display = "none";
  const cid = APP_DATA.targetCardIdInput || APP_DATA.activeCardId;
  APP_DATA.vistaPendienteInput = "Potencia";
  if (opcion === "HACER_FOTO") {
    document.getElementById("camInput")?.click();
  } else {
    abrirGaleriaUnaVista("Potencia", cid);
  }
}

// ==================== CERRAR CAJA INDIVIDUAL CON CONFIRMACIÓN ====================
function pedirConfirmacionCerrarCaja(cardId) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  APP_DATA.cardPendienteCerrarId = cardId;
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const nNuevas = card.fotos.filter(f => !f.cargando).length;

  const titEl = document.getElementById("tituloConfirmarCerrarCaja");
  const txtEl = document.getElementById("textoConfirmarCerrarCaja");
  if (titEl) titEl.textContent = `¿Cerrar ${titulo}?`;
  if (txtEl) {
    txtEl.textContent = nNuevas > 0
      ? `Se quitarán ${plural(nNuevas, "foto pendiente", "fotos pendientes")} de Captura (guardadas en Copias).`
      : "Se quitará esta caja de Captura.";
  }

  const modal = document.getElementById("confirmarCerrarCajaModal");
  if (modal) modal.style.display = "flex";
}

async function ejecutarCerrarCajaConfirmada() {
  const modal = document.getElementById("confirmarCerrarCajaModal");
  if (modal) modal.style.display = "none";

  const cid = APP_DATA.cardPendienteCerrarId;
  APP_DATA.cardPendienteCerrarId = null;
  if (!cid) return;

  const card = APP_DATA.cards.find(c => c.id === cid);
  if (!card) return;

  if (card.fotos.some(f => !f.cargando)) {
    await guardarSnapshotHistorial();
  }

  if (APP_DATA.ruletaAbiertaCardId === cid) {
    APP_DATA.ruletaAbiertaCardId = null;
  }

  APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== cid);
  if (APP_DATA.activeCardId === cid) {
    APP_DATA.activeCardId = APP_DATA.cards[0]?.id || null;
  }

  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast("Caja cerrada");
}

// ==================== CREACIÓN DE TARJETAS, ANTI-DUPLICADOS E INSERCIÓN ====================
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
    editadoManual: Boolean(opts.editadoManual),
    bloqueadaCompletar: Boolean(opts.bloqueadaCompletar),
    mantenerVacia: Boolean(opts.mantenerVacia),
    dxfAsignado: Boolean(opts.dxfAsignado),
    separadaManual: Boolean(opts.separadaManual),
    relecturaForzada: false,
    folderId: opts.folderId || "",
    folderUrl: opts.folderUrl || "",
    cloudCargando: false,
    cloudFotos: Array.isArray(opts.cloudFotos) ? opts.cloudFotos : [],
    candidatosCercanos: [],
    alertas: [],
    fotos: []
  };
}

function obtenerTarjetaActiva() {
  if (APP_DATA.activeCardId) {
    const c = APP_DATA.cards.find(x => x.id === APP_DATA.activeCardId);
    if (c) return c;
  }
  return APP_DATA.cards[0] || null;
}

function buscarFotoEnTarjetas(fotoId) {
  for (const c of APP_DATA.cards) {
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

function obtenerVistasHechasDeCard(card) {
  const hechas = new Set();
  if (!card) return hechas;

  (card.fotos || []).forEach(f => {
    if (f.cargando) return;
    hechas.add(f.vista);
    if (f.usarParaPotencia) hechas.add("Potencia");
  });

  (card.cloudFotos || []).forEach(cf => {
    const v = normTexto(cf.vista || cf.nombre);
    if (v.includes("abierta")) hechas.add("Abierta");
    if (v.includes("cerrada")) hechas.add("Cerrada");
    if (v.includes("potencia") || v.includes("medidor")) hechas.add("Potencia");
    if (v.includes("panoram")) hechas.add("Panorámica");
  });

  return hechas;
}

function esFotoDuplicadaEnSesion(fotoNueva, excluirId) {
  const newName = normTexto(fotoNueva.fileName);
  const newSize = Number(fotoNueva.fileSize || 0);
  const newMid = Number(fotoNueva.mediaId || 0);

  for (const c of APP_DATA.cards) {
    for (const f of c.fotos) {
      if (f.id === excluirId || f.cargando) continue;

      if (newMid > 0 && Number(f.mediaId || 0) === newMid) {
        return true;
      }

      const fName = normTexto(f.fileName);
      const fSize = Number(f.fileSize || 0);
      if (newName && fName === newName && newSize > 0 && fSize === newSize) {
        if (Math.abs((f.dateMs || 0) - (fotoNueva.dateMs || 0)) <= 5000) return true;
        if (fotoNueva.dHash && f.dHash && distanciaHammingHex(fotoNueva.dHash, f.dHash) <= 6) return true;
      }

      if (fotoNueva.dHash && f.dHash && typeof distanciaHammingHex === "function") {
        if (distanciaHammingHex(fotoNueva.dHash, f.dHash) <= 4) {
          return true;
        }
      }
    }
  }
  return false;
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
  if (!files.length) return;
  await procesarListaDeArchivos(files, origen, APP_DATA.vistaPendienteInput || "Cerrada", null);
}

// 1º Lee EXIF en paralelo -> 2º Ordena y agrupa por hora y GPS -> 3º Comprime en 1 sola pasada -> 4º Lanza OCR
async function procesarListaDeArchivos(files, origen, vistaFija, exifOverrides) {
  const esExtra = APP_DATA.proximaFotoEsExtra;
  const targetCardId = APP_DATA.targetCardIdInput;
  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.targetCardIdInput = null;

  const esPaqueteLibre = origen === "PAQUETE" && !targetCardId;
  const esMultiEnCaja = origen === "CARD_MULTI" && Boolean(targetCardId);
  const ancladaCardId = targetCardId || null;
  const hint = document.getElementById("ocrStatusHint");

  if (hint && files.length > 1) hint.textContent = "⏳ Leyendo hora y GPS...";

  // PASO 1: Leer EXIF (hora + GPS) de todo el lote en paralelo (<50 ms)
  const entradas = await Promise.all(files.map(async (file, idx) => {
    const exif = (exifOverrides && exifOverrides[idx]) || await leerExifFoto(file);
    if (origen === "CAMARA" && exif.lat === null && FTTH_STATE.gpsLive.ok) {
      exif.lat = FTTH_STATE.gpsLive.lat;
      exif.lng = FTTH_STATE.gpsLive.lng;
    }
    const parsedName = extraerMetaNombreArchivo(exif.fileName || file.name);
    return {
      file,
      exif,
      mediaId: Number((exifOverrides && exifOverrides[idx] && exifOverrides[idx].mediaId) || parsedName.mediaId || 0),
      fileName: parsedName.fileName || file.name || ""
    };
  }));

  // PASO 2: Ordenar el lote por hora EXIF (o nombre natural si no hay EXIF) ANTES de crear cajas
  if (esPaqueteLibre && entradas.length > 1) {
    const tienenExifReal = entradas.some(e => e.exif.hasExifDate);
    if (tienenExifReal) {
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

  let cardAterrizaje = null;
  if (ancladaCardId) {
    cardAterrizaje = APP_DATA.cards.find(c => c.id === ancladaCardId) || null;
  }
  if (!cardAterrizaje && !esPaqueteLibre) {
    cardAterrizaje = obtenerTarjetaActiva();
  }
  if (!cardAterrizaje && !esPaqueteLibre) {
    cardAterrizaje = crearTarjetaNueva({});
    APP_DATA.cards.push(cardAterrizaje);
  }

  const cicloDefault = ["Cerrada", "Abierta", "Potencia", "Panorámica"];
  const libresEnCaja = (() => {
    if (!cardAterrizaje) return cicloDefault;
    const orden = cardAterrizaje.tipo === "CTO"
      ? ["Cerrada", "Abierta", "Potencia", "Panorámica"]
      : ["Cerrada", "Abierta", "Panorámica"];
    const usadas = obtenerVistasHechasDeCard(cardAterrizaje);
    return orden.filter(v => !usadas.has(v));
  })();

  const encajaEnCardPorGpsYHora = (card, exif) => {
    const ref = card.fotos[card.fotos.length - 1];
    if (!ref) return true;
    const ambosGps = exif.lat !== null && ref.lat !== null;
    const ambosExif = exif.hasExifDate && ref.hasExifDate;
    if (ambosGps && distanciaMetros(exif.lat, exif.lng, ref.lat, ref.lng) > 25) return false;
    if (ambosExif && Math.abs((exif.dateMs || 0) - (ref.dateMs || 0)) > 5 * 60000) return false;
    if (!ambosGps && !ambosExif && !card._esDeEsteLote) return false;
    return true;
  };

  // Crear placeholders ya repartidos en sus cajas ordenadas por hora/GPS
  const placeholders = entradas.map((ent, idx) => {
    let destCard = cardAterrizaje;

    if (esPaqueteLibre) {
      destCard = null;
      for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
        const c = APP_DATA.cards[i];
        if (c.bloqueadaCompletar || c.separadaManual) continue;
        if (encajaEnCardPorGpsYHora(c, ent.exif)) { destCard = c; break; }
      }
      if (!destCard) {
        destCard = crearTarjetaNueva({ lat: ent.exif.lat, lng: ent.exif.lng });
        destCard._esDeEsteLote = true;
        APP_DATA.cards.push(destCard);
      }
    }

    let vistaIni = vistaFija;
    if (esPaqueteLibre) {
      vistaIni = cicloDefault[destCard.fotos.length % cicloDefault.length];
    } else if (esMultiEnCaja) {
      vistaIni = libresEnCaja[idx] || cicloDefault[idx % cicloDefault.length];
    }

    const fotoObj = {
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: "",
      cargando: true,
      vista: vistaIni,
      vistaFijadaManual: !esPaqueteLibre && !esMultiEnCaja,
      esExtraMismaVista: esExtra,
      ancladaEnCardId: ancladaCardId,
      usarParaPotencia: false,
      lat: ent.exif.lat,
      lng: ent.exif.lng,
      dateMs: ent.exif.dateMs,
      hasExifDate: Boolean(ent.exif.hasExifDate),
      mediaId: ent.mediaId,
      fileName: ent.fileName,
      fileSize: ent.exif.fileSize || ent.file.size || 0,
      dHash: "",
      esBorrosa: false,
      releidaPorConflicto: false,
      ocrEstado: "pendiente",
      ocrCodigo: null,
      ocrTipo: null,
      ocrRawDescartado: "",
      ocrErrorDetalle: "",
      ocrMotor: "",
      ocrBase64Temp: null
    };

    destCard.fotos.push(fotoObj);
    completarGpsYPuebloDeCard(destCard, fotoObj);
    return { ent, fotoObj, card: destCard };
  });

  APP_DATA.cards.forEach(c => { delete c._esDeEsteLote; });
  if (placeholders.length > 0) {
    APP_DATA.activeCardId = placeholders[placeholders.length - 1].card.id;
  }

  if (hint) hint.textContent = `⏳ Preparando 1/${placeholders.length}...`;
  renderTarjetas();
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  // PASO 3: Compresión rápida en 1 sola decodificación por foto
  const fotosListas = [];
  let duplicadasOmitidas = 0;

  for (let i = 0; i < placeholders.length; i++) {
    const { ent, fotoObj, card } = placeholders[i];
    if (hint) hint.textContent = `⏳ Preparando ${i + 1}/${placeholders.length}...`;

    try {
      const comp = await comprimirImagenDoble(ent.file);
      fotoObj.dHash = comp.dHash || "";

      if (esFotoDuplicadaEnSesion(fotoObj, fotoObj.id)) {
        duplicadasOmitidas++;
        const locDup = buscarFotoEnTarjetas(fotoObj.id);
        if (locDup) locDup.card.fotos = locDup.card.fotos.filter(x => x.id !== fotoObj.id);
        renderTarjetas();
        continue;
      }

      const blobId = generarUid("blob");
      await idbSet("blobs", blobId, comp.blob);
      asegurarBlobUrl(blobId, comp.blob);

      fotoObj.blobId = blobId;
      fotoObj.esBorrosa = comp.blurScore < 35;
      fotoObj.ocrBase64Temp = comp.ocrBase64;
      fotoObj.cargando = false;

      if (!esPaqueteLibre && !ancladaCardId) {
        reubicarFotoSueltaPorGpsYHora(card, fotoObj);
      } else {
        completarGpsYPuebloDeCard(card, fotoObj);
        evaluarCruceDxfDeTarjeta(card);
      }

      fotosListas.push(fotoObj);
    } catch (_) {
      const loc = buscarFotoEnTarjetas(fotoObj.id);
      if (loc) loc.card.fotos = loc.card.fotos.filter(x => x.id !== fotoObj.id);
    }

    renderTarjetas();
    await new Promise(r => setTimeout(r, 0));
  }

  if (duplicadasOmitidas > 0) {
    mostrarToast(`⚠️ ${plural(duplicadasOmitidas, "foto repetida omitida", "fotos repetidas omitidas")}`, 3400);
  }

  APP_DATA.cards = APP_DATA.cards.filter(c =>
    c.fotos.length > 0 ||
    (c.cloudFotos && c.cloudFotos.length > 0) ||
    c.mantenerVacia
  );
  APP_DATA.cards.forEach(c => evaluarCruceDxfDeTarjeta(c));

  await guardarSnapshotHistorial();
  await guardarSesionYRender();

  // PASO 4: Una vez ordenadas por hora/GPS y preparadas, entra el OCR interno
  if (fotosListas.length > 0) {
    const jobs = fotosListas.map(f => ({
      fotoId: f.id,
      origen,
      esPaquete: esPaqueteLibre || esMultiEnCaja
    }));
    encolarFotosParaOcr(jobs);
  } else if (hint) {
    hint.textContent = "";
  }
}

function completarGpsYPuebloDeCard(card, fotoObj) {
  if (!card) return;
  if (fotoObj && fotoObj.lat !== null && fotoObj.lng !== null && card.lat === null) {
    card.lat = fotoObj.lat;
    card.lng = fotoObj.lng;
  }
  if (card.lat === null) {
    const fConGps = (card.fotos || []).find(f => !f.cargando && f.lat !== null && f.lng !== null);
    if (fConGps) {
      card.lat = fConGps.lat;
      card.lng = fConGps.lng;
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

function reubicarFotoSueltaPorGpsYHora(cardActual, fotoObj) {
  const otrasFotos = cardActual.fotos.filter(f => f.id !== fotoObj.id && !f.cargando);
  if (otrasFotos.length === 0) {
    completarGpsYPuebloDeCard(cardActual, fotoObj);
    evaluarCruceDxfDeTarjeta(cardActual);
    return;
  }
  const ref = otrasFotos[otrasFotos.length - 1];
  let esOtraCaja = false;
  if (fotoObj.lat !== null && ref.lat !== null && distanciaMetros(fotoObj.lat, fotoObj.lng, ref.lat, ref.lng) > 25) {
    esOtraCaja = true;
  }
  if (!esOtraCaja && fotoObj.hasExifDate && ref.hasExifDate && Math.abs(fotoObj.dateMs - ref.dateMs) > 5 * 60000) {
    esOtraCaja = true;
  }
  if (esOtraCaja) {
    cardActual.fotos = cardActual.fotos.filter(f => f.id !== fotoObj.id);
    const nueva = crearTarjetaNueva({ lat: fotoObj.lat, lng: fotoObj.lng });
    nueva.fotos.push(fotoObj);
    completarGpsYPuebloDeCard(nueva, fotoObj);
    evaluarCruceDxfDeTarjeta(nueva);
    APP_DATA.cards.push(nueva);
    APP_DATA.activeCardId = nueva.id;
  } else {
    completarGpsYPuebloDeCard(cardActual, fotoObj);
    evaluarCruceDxfDeTarjeta(cardActual);
  }
}

// ==================== MOTOR OCR SECUENCIAL (ML KIT + GEMINI 3.5 FLASH LITE x3) ====================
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

function reanudarOcrPendienteSiExiste() {
  const pendientes = [];
  APP_DATA.cards.forEach(c => {
    c.fotos.forEach(f => {
      if (!f.cargando && (f.ocrEstado === "pendiente" || f.ocrEstado === "leyendo")) {
        pendientes.push({ fotoId: f.id, origen: "REANUDAR", esPaquete: !f.vistaFijadaManual });
      }
    });
  });
  if (pendientes.length > 0) encolarFotosParaOcr(pendientes);
}

function encolarFotosParaOcr(lista) {
  const enCola = new Set(APP_DATA.ocrQueue.map(x => x.fotoId));
  lista.forEach(item => {
    if (!enCola.has(item.fotoId)) APP_DATA.ocrQueue.push(item);
  });
  if (!APP_DATA.ocrRunning) procesarColaOcr();
}

async function procesarColaOcr() {
  if (APP_DATA.ocrRunning) return;
  APP_DATA.ocrRunning = true;
  const hint = document.getElementById("ocrStatusHint");
  const tieneMlKit = Boolean(window.AndroidFTTH && typeof window.AndroidFTTH.ocrBase64 === "function");
  let primerErrorMostrado = false;

  while (APP_DATA.ocrQueue.length > 0) {
    const jobsTanda = APP_DATA.ocrQueue.splice(0, APP_DATA.ocrQueue.length);
    const paraGemini = [];

    for (const job of jobsTanda) {
      const found = buscarFotoEnTarjetas(job.fotoId);
      if (!found) continue;
      const { card, foto } = found;
      if (foto.cargando) continue;

      const forzarGemini = Boolean(job.forzarIA);
      const faltaVistaLocal = !foto.vistaFijadaManual;

      if (!forzarGemini && !faltaVistaLocal && (foto.vista === "Panorámica" || foto.vista === "Potencia")) {
        foto.ocrEstado = "sin_codigo";
        delete foto.ocrBase64Temp;
        continue;
      }

      let b64 = foto.ocrBase64Temp;
      if (!b64) {
        const blob = await idbGet("blobs", foto.blobId);
        if (blob) {
          const c = await comprimirImagen(blob, 720, 0.68, true);
          b64 = c.base64;
        }
      }
      if (!b64) continue;

      foto.ocrEstado = "leyendo";
      foto.ocrErrorDetalle = "";

      let infoMl = null;
      if (tieneMlKit && !forzarGemini) {
        const textoMl = await llamarMlKitNativo(b64);
        if (textoMl) {
          infoMl = normalizarCodigoStrict(textoMl);
        }
      }

      if (infoMl) {
        foto.ocrEstado = "ok";
        foto.ocrCodigo = infoMl.codigo;
        foto.ocrTipo = infoMl.tipo;
        foto.ocrMotor = "ML Kit";
        foto.ocrRawDescartado = "";
        recalcularIdentidadYAlertasTarjeta(card);

        if (!forzarGemini && !faltaVistaLocal) {
          delete foto.ocrBase64Temp;
          continue;
        }
      }

      const necesitaGemini =
        navigator.onLine &&
        FTTH_STATE.pin &&
        (forzarGemini || faltaVistaLocal || !tieneMlKit || (!infoMl && (foto.vista === "Cerrada" || foto.vista === "Abierta")));

      if (necesitaGemini) {
        paraGemini.push({ job, foto, b64, yaTieneMl: Boolean(infoMl) });
      } else {
        if (!infoMl) foto.ocrEstado = "sin_codigo";
        delete foto.ocrBase64Temp;
      }
    }

    renderTarjetas();

    const BATCH_SIZE = 3;
    const totalLotes = Math.ceil(paraGemini.length / BATCH_SIZE);

    for (let b = 0; b < paraGemini.length; b += BATCH_SIZE) {
      if (b > 0) {
        await new Promise(r => setTimeout(r, 1100));
      }

      const lote = paraGemini.slice(b, b + BATCH_SIZE);
      const numLote = Math.floor(b / BATCH_SIZE) + 1;
      if (hint) {
        hint.textContent = totalLotes > 1
          ? `⚡ Leyendo ${numLote}/${totalLotes}...`
          : "⚡ Leyendo...";
      }

      const payload = lote.length === 1
        ? { action: "ocrDigitos", base64: lote[0].b64 }
        : { action: "ocrDigitos", imagenes: lote.map(x => ({ id: x.foto.id, base64: x.b64 })) };

      let res = null;
      let errMsg = "";

      try {
        res = await apiPost(payload, 32000);
        if (!res || !res.ok) {
          errMsg = (res && (res.errorDetalle || res.error)) || "Error leyendo";
        }
      } catch (err) {
        errMsg = err.message || "Error de red";
      }

      if (res && res.ok) {
        const resultados = Array.isArray(res.resultados)
          ? res.resultados
          : [{ id: lote[0].foto.id, info: res.info, vista: res.vista, rawDescartado: res.rawDescartado }];

        lote.forEach((item, idx) => {
          const r = resultados.find(x => x.id === item.foto.id) || resultados[idx] || {};
          const f = item.foto;

          if (r.vista && (!f.vistaFijadaManual || item.job.forzarIA)) {
            f.vista = r.vista;
          }

          if (!item.yaTieneMl || item.job.forzarIA) {
            if (r.info) {
              f.ocrEstado = "ok";
              f.ocrCodigo = r.info.codigo;
              f.ocrTipo = r.info.tipo;
              f.ocrMotor = "Gemini";
              f.ocrRawDescartado = "";
            } else if (r.rawDescartado) {
              f.ocrEstado = "descartado";
              f.ocrRawDescartado = r.rawDescartado;
              f.ocrMotor = "Gemini";
            } else {
              f.ocrEstado = "sin_codigo";
            }
          } else {
            f.ocrMotor = "ML Kit + Gemini";
          }

          delete f.ocrBase64Temp;
          const loc = buscarFotoEnTarjetas(f.id);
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
          if (!item.yaTieneMl) {
            f.ocrEstado = "error";
            f.ocrErrorDetalle = msgFinal;
          }
          delete f.ocrBase64Temp;
        });

        if (!primerErrorMostrado && msgFinal) {
          primerErrorMostrado = true;
          mostrarToast(es429 ? "⏳ " + msgFinal : "OCR: " + msgFinal, 4200);
        }

        if (es429) {
          renderTarjetas();
          break;
        }
      }

      renderTarjetas();
    }
  }

  consolidarTarjetasTrasOcr();

  await guardarSesionYRender();
  APP_DATA.ocrRunning = false;
  if (hint) hint.textContent = "";

  // Si alguna foto Abierta entró en conflicto con Cerrada (mismo sitio y <5 min), releerla automáticamente 1 vez
  const relecturasPend = recogerRelecturasAbiertaPorConflicto();
  if (relecturasPend.length > 0 && navigator.onLine && FTTH_STATE.pin) {
    encolarFotosParaOcr(relecturasPend);
    return;
  }

  programarPrecheckDuplicadosDrive(250);
}
// === FIN PARTE 1 DE APP.JS ===

// === INICIO PARTE 2 DE APP.JS ===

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
  APP_DATA.cards.forEach(card => {
    if (!card || card.bloqueadaCompletar) return;
    const fCer = card.fotos.find(f => !f.cargando && f.vista === "Cerrada" && f.ocrCodigo);
    if (!fCer) return;
    card.fotos.forEach(fAbi => {
      if (
        !fAbi.cargando &&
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

// ==================== CONSOLIDACIÓN POST-OCR, RELEER (GPS/RA/DXF) Y FUSIÓN ====================
function fusionarTarjetasDuplicadasSiCorresponde(cardPrioritariaId = null) {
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

      if (!base.pueblo && otra.pueblo) {
        base.pueblo = otra.pueblo;
        base.provincia = otra.provincia;
        base.prefijoRA = otra.prefijoRA;
      }
      if (base.lat === null && otra.lat !== null) {
        base.lat = otra.lat;
        base.lng = otra.lng;
      }
      if (otra.bloqueadaCompletar) base.bloqueadaCompletar = true;
      if (otra.editadoManual) base.editadoManual = true;
      if (otra.dxfAsignado) base.dxfAsignado = true;
      if (otra.folderId && !base.folderId) {
        base.folderId = otra.folderId;
        base.folderUrl = otra.folderUrl;
      }
      if (Array.isArray(otra.cloudFotos) && otra.cloudFotos.length > 0) {
        const existentes = new Set((base.cloudFotos || []).map(x => x.fileId));
        if (!Array.isArray(base.cloudFotos)) base.cloudFotos = [];
        otra.cloudFotos.forEach(cf => {
          if (!existentes.has(cf.fileId)) base.cloudFotos.push(cf);
        });
      }
      base.separadaManual = false;

      base.fotos.push(...otra.fotos);
      if (APP_DATA.activeCardId === otra.id) APP_DATA.activeCardId = base.id;
      APP_DATA.cards.splice(j, 1);
      recalcularIdentidadYAlertasTarjeta(base);
      evitarVistasDuplicadasEnCto(base);
      fusionadas++;
    }
  }

  if (fusionadas > 0 && cardPrioritariaId) {
    const act = APP_DATA.cards.find(c => c.id === APP_DATA.activeCardId);
    if (act) {
      mostrarToast(`🔗 Unificadas en ${formatearCodigoVisible(act.tipo, act.codigo)}`, 2400);
    }
  }
}

function consolidarTarjetasTrasOcr() {
  APP_DATA.cards.forEach(c => recalcularIdentidadYAlertasTarjeta(c));

  const trasRelectura = [];
  for (const card of APP_DATA.cards) {
    if (card && card.relecturaForzada && !card.bloqueadaCompletar) {
      card.relecturaForzada = false;
      const todasError = card.fotos.length > 0 && card.fotos.every(f => f.ocrEstado === "error");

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

      if (card.fotos.length > 1) {
        const ordenadas = [...card.fotos].sort((a, b) => {
          if (a.hasExifDate && b.hasExifDate) return (a.dateMs || 0) - (b.dateMs || 0);
          if (a.hasExifDate) return -1;
          if (b.hasExifDate) return 1;
          return 0;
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

          let minDist = Infinity;
          let minTime = Infinity;
          let hayCompGps = false;
          let hayCompTime = false;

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
          let mejorSc = null;
          let mejorScore = -1;
          for (const sc of subCards) {
            const s = puntuarEncajeSubCard(sc, f);
            if (s > mejorScore) {
              mejorScore = s;
              mejorSc = sc;
            }
          }
          if (!mejorSc) {
            mejorSc = crearTarjetaNueva({
              lat: f.lat,
              lng: f.lng
            });
            subCards.push(mejorSc);
          }
          mejorSc.fotos.push(f);
          completarGpsYPuebloDeCard(mejorSc, f);
        }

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
  APP_DATA.cards = trasRelectura;

  // PASO 1: Partir tarjetas con 2+ códigos OCR distintos (sin partir si es Cerrada vs Abierta en mismo sitio y <5 min)
  const trasSeparar = [];
  for (const card of APP_DATA.cards) {
    if (!card || card.bloqueadaCompletar || card.separadaManual || card.fotos.length <= 1) {
      if (card) trasSeparar.push(card);
      continue;
    }

    const tieneAncladas = card.fotos.some(f => f.ancladaEnCardId === card.id);
    if (tieneAncladas) {
      trasSeparar.push(card);
      continue;
    }

    const fCerCard = card.fotos.find(f => !f.cargando && f.vista === "Cerrada" && f.ocrCodigo);
    const codigosEfectivos = new Set();
    card.fotos.forEach(f => {
      if (!f.ocrCodigo) return;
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
      if (!f.ocrCodigo) return;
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

    card.fotos.forEach((f, idx) => {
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
      if (prev && !next) getGrupo(prev.codigo).push(f);
      else if (!prev && next) getGrupo(next.codigo).push(f);
      else if (prev && next) {
        const gPrev = getGrupo(prev.codigo);
        if (gPrev.some(x => x.vista === f.vista)) getGrupo(next.codigo).push(f);
        else gPrev.push(f);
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
        lng: fGps ? fGps.lng : card.lng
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
  APP_DATA.cards = trasSeparar.filter(c =>
    c.fotos.length > 0 ||
    (c.cloudFotos && c.cloudFotos.length > 0) ||
    c.mantenerVacia
  );

  // PASO 2: Recoger fotos huérfanas en tarjetas "Sin código" si coinciden en <=25 m o <5 min con tarjeta confirmada
  const confirmadas = APP_DATA.cards.filter(c => Boolean(c.codigo) && !c.separadaManual);
  if (confirmadas.length > 0) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const card = APP_DATA.cards[i];
      if (card.codigo || card.separadaManual || card.bloqueadaCompletar || (card.cloudFotos && card.cloudFotos.length > 0)) continue;

      const sobran = [];
      for (const f of card.fotos) {
        if (f.ancladaEnCardId === card.id) { sobran.push(f); continue; }
        let destino = null, mejorScore = Infinity;
        for (const dest of confirmadas) {
          for (const df of dest.fotos) {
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
      if (card.fotos.length === 0 && !card.mantenerVacia) APP_DATA.cards.splice(i, 1);
    }
  }

  fusionarTarjetasDuplicadasSiCorresponde(null);

  APP_DATA.cards.forEach(c => {
    recalcularIdentidadYAlertasTarjeta(c);
    evitarVistasDuplicadasEnCto(c);
  });

  if (APP_DATA.cards.length > 0 && !APP_DATA.cards.some(c => c.id === APP_DATA.activeCardId)) {
    APP_DATA.activeCardId = APP_DATA.cards[0].id;
  }
}

function evitarVistasDuplicadasEnCto(card) {
  if (!card || card.tipo !== "CTO" || card.fotos.length <= 1) return;
  const ordenVistas = ["Cerrada", "Abierta", "Potencia", "Panorámica"];
  const usadas = new Set();

  card.fotos.forEach(f => {
    if (f.esExtraMismaVista) return;
    if (!usadas.has(f.vista)) {
      usadas.add(f.vista);
    } else if (!f.vistaFijadaManual) {
      const libre = ordenVistas.find(v => !usadas.has(v));
      if (libre) {
        f.vista = libre;
        if (libre !== "Abierta" && libre !== "Cerrada") f.usarParaPotencia = false;
        usadas.add(libre);
      }
    }
  });
}

function recalcularIdentidadYAlertasTarjeta(card) {
  const fCerrada = card.fotos.find(f => f.vista === "Cerrada" && f.ocrCodigo);
  const fAbierta = card.fotos.find(f => f.vista === "Abierta" && f.ocrCodigo);
  const fCualquiera = card.fotos.find(f => f.ocrCodigo);

  // Cerrada (pegatina) siempre manda sobre Abierta (rotulador manual)
  const ganadora = fCerrada || fAbierta || fCualquiera;

  if (ganadora && !card.editadoManual && !card.bloqueadaCompletar) {
    const info = normalizarCodigoStrict(ganadora.ocrCodigo);
    if (info) {
      card.tipo = info.tipo;
      card.numNodo = info.numNodo;
      card.numCaja = info.numCaja;
      if (info.prefijo) card.prefijoRA = info.prefijo;
      card.codigo = info.codigo;

      if (info.tipo === "EMPALME_RA" && info.prefijo && !card.pueblo) {
        const pPorPref = obtenerPuebloPorPrefijo(info.prefijo);
        if (pPorPref) {
          card.pueblo = pPorPref;
          card.provincia = obtenerProvinciaDePueblo(pPorPref);
        }
      }
    }
  }

  if (card.lat === null || card.lng === null) {
    const fGps = card.fotos.find(f => !f.cargando && f.lat !== null && f.lng !== null);
    if (fGps) {
      card.lat = fGps.lat;
      card.lng = fGps.lng;
    }
  }

  evaluarCruceDxfDeTarjeta(card);
}

function evaluarCruceDxfDeTarjeta(card) {
  const alertas = [];
  card.candidatosCercanos = [];

  const fCer = card.fotos.find(x => !x.cargando && x.vista === "Cerrada" && x.ocrCodigo);
  const fAbi = card.fotos.find(x => !x.cargando && x.vista === "Abierta" && x.ocrCodigo);
  if (fCer && fAbi && fCer.ocrCodigo !== fAbi.ocrCodigo) {
    // Si están en la misma ubicación (<=25 m) y <5 min, manda Cerrada sin mostrar alerta de fotos mezcladas
    if (!estanEnMismoSitioYRango5Min(fCer, fAbi)) {
      alertas.push(`Fotos mezcladas: Cerrada es ${fCer.ocrCodigo} y Abierta es ${fAbi.ocrCodigo}.`);
    }
  }

  const desc = card.fotos.filter(f => f.ocrRawDescartado).map(f => `"${f.ocrRawDescartado}"`);
  if (desc.length > 0) {
    alertas.push(`Texto descartado: ${desc.join(", ")}.`);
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

  const lat = card.lat;
  const lng = card.lng;
  if (lat !== null && lng !== null) {
    const resGps = buscarPuebloYCercanosPorGps(lat, lng);
    if (resGps && resGps.pueblo) {
      if (!card.pueblo) {
        card.pueblo = resGps.pueblo;
        card.provincia = resGps.provincia;
        card.prefijoRA = obtenerPrefijoDePueblo(resGps.pueblo);
      }

      const mapaPueblo = FTTH_STATE.diccionarioGps.porPueblo?.[card.pueblo] || {};
      const tieneDxfPueblo = Object.keys(mapaPueblo).length > 0;
      const cercanos40 = (resGps.cercanos || []).filter(c => c.pueblo === card.pueblo && c.dist <= 40);
      const hayOcrValido = card.fotos.some(f => Boolean(f.ocrCodigo));

      if (hayOcrValido && card.codigo && tieneDxfPueblo) {
        const ptLeido = mapaPueblo[card.codigo];
        const elemActual = textoConArticuloElemento(card.tipo, card.codigo);
        const elemActualCap = elemActual.charAt(0).toUpperCase() + elemActual.slice(1);

        if (!ptLeido) {
          const masCerc = cercanos40[0];
          const suf = masCerc
            ? ` Aquí marca ${textoConArticuloElemento(masCerc.tipo, masCerc.codigo)}.`
            : "";
          alertas.push(`${elemActualCap} no está en el plano de ${card.pueblo}.${suf}`);
        } else {
          const distAlLeido = distanciaMetros(lat, lng, ptLeido.lat, ptLeido.lng);
          if (distAlLeido > 80) {
            const masCerc = cercanos40[0];
            const suf = masCerc
              ? ` Aquí debería estar ${textoConArticuloElemento(masCerc.tipo, masCerc.codigo)} (a ${formatearDistanciaHumana(masCerc.dist)}).`
              : "";
            alertas.push(`Según plano ${elemActual} está a ${formatearDistanciaHumana(distAlLeido)}.${suf}`);
          }
        }
      } else if (!hayOcrValido && !card.editadoManual && !card.bloqueadaCompletar && cercanos40.length > 0) {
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
        } else if (!card.codigo) {
          card.candidatosCercanos = cercanos40.slice(0, 4).map(c => ({
            codigo: c.codigo,
            tipo: c.tipo || "CTO",
            dist: Math.round(c.dist)
          }));
        }
      }
    }
  }

  card.alertas = alertas;
}

async function leerTarjetaConIA(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  const fotosNuevas = card.fotos.filter(f => !f.cargando);
  if (!fotosNuevas.length) {
    mostrarToast("Sin fotos nuevas para releer");
    return;
  }
  if (!navigator.onLine) {
    mostrarToast("Sin internet para releer");
    return;
  }

  const fConGps = fotosNuevas.find(f => f.lat !== null && f.lng !== null);
  if (fConGps) {
    card.lat = fConGps.lat;
    card.lng = fConGps.lng;
  }

  if (!card.bloqueadaCompletar) {
    card._codigoPrevioReleer = card.codigo || "";
    card.codigo = "";
    card.editadoManual = false;
    card.separadaManual = false;
    card.dxfAsignado = false;
    card.relecturaForzada = true;
    if (fConGps) {
      card.pueblo = "";
      card.provincia = "";
    }
    fotosNuevas.forEach(f => {
      f.ancladaEnCardId = null;
      f.vistaFijadaManual = false;
      f.releidaPorConflicto = false;
      f.ocrCodigo = null;
      f.ocrTipo = null;
      f.ocrRawDescartado = "";
      f.ocrErrorDetalle = "";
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
  mostrarToast(`Releyendo ${plural(jobs.length, "foto", "fotos")}...`);
}

function mostrarDetalleOcrFoto(cardId, fotoId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!foto) return;
  if (foto.ocrEstado === "descartado") {
    mostrarToast(`Descartado: ${foto.ocrRawDescartado || "formato inválido"}`, 4000);
  } else if (foto.ocrEstado === "error") {
    mostrarToast(foto.ocrErrorDetalle || "Error de lectura", 5000);
  }
}

function aplicarCodigoDesdeBadgeOcr(cardId, fotoId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto || !foto.ocrCodigo) return;

  if (card.bloqueadaCompletar) {
    mostrarToast("Usa «Separar» si esta foto es de otra caja.", 3200);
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
  card.candidatosCercanos = [];
  evaluarCruceDxfDeTarjeta(card);
  fusionarTarjetasDuplicadasSiCorresponde(card.id);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast(`Código: ${formatearCodigoVisible(info.tipo, info.codigo)}`);
}

function aplicarCandidatoCercano(cardId, codigo) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const info = normalizarCodigoStrict(codigo);
  if (!card || !info) return;
  card.tipo = info.tipo;
  card.numNodo = info.numNodo;
  card.numCaja = info.numCaja;
  if (info.prefijo) card.prefijoRA = info.prefijo;
  card.codigo = info.codigo;
  card.editadoManual = true;
  card.candidatosCercanos = [];
  evaluarCruceDxfDeTarjeta(card);
  fusionarTarjetasDuplicadasSiCorresponde(card.id);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

// ==================== RENDERIZADO DE CAPTURA (BARRA VIAJERA + CABECERA 2x2 / 1x4) ====================
function activarCajaYBarraViajera(cardId) {
  if (APP_DATA.activeCardId === cardId) return;
  APP_DATA.activeCardId = cardId;
  renderTarjetas();
}

function construirHtmlBarraViajera(card) {
  const hechas = obtenerVistasHechasDeCard(card);
  const vistas = card.tipo === "CTO"
    ? [
        { val: "Abierta", short: "Abi" },
        { val: "Cerrada", short: "Cer" },
        { val: "Potencia", short: "Pot" },
        { val: "Panorámica", short: "Pan" }
      ]
    : [
        { val: "Abierta", short: "Abi" },
        { val: "Cerrada", short: "Cer" },
        { val: "Panorámica", short: "Pan" }
      ];

  const clsGrid = card.tipo === "CTO" ? "travel-bar-grid cols-5" : "travel-bar-grid cols-4";

  const btnsHtml = vistas.map(v => {
    const ok = hechas.has(v.val);
    return `
      <button type="button" class="travel-cam-btn js-cam-vista-btn ${ok ? "loaded" : ""}" data-vista="${v.val}" data-card-id="${card.id}" oncontextmenu="return false">
        <span class="hold-progress"></span>
        <span class="t-ico">📷</span>
        <span>${v.short}</span>
      </button>
    `;
  }).join("");

  return `
    <div class="travel-bar-wrap" onclick="event.stopPropagation()">
      <div class="${clsGrid}">
        ${btnsHtml}
        <button type="button" class="travel-gal-btn" onclick="event.stopPropagation(); abrirGaleriaMultiEnCaja('${card.id}')" title="Añadir varias fotos desde galería">
          <span>🖼️</span>
        </button>
      </div>
    </div>
  `;
}

function construirHtmlTituloBotonCard(card) {
  if (!card.codigo) {
    return `<span class="title-type-part">${escapeHtml(etiquetaTipoElemento(card.tipo))}  </span><span class="title-code-part !text-amber-300">Sin código</span>`;
  }
  if (card.tipo === "CTO") {
    return `<span class="title-code-part">${escapeHtml(formatearCodigoVisible("CTO", card.codigo))}</span>`;
  }
  return `<span class="title-type-part">${escapeHtml(etiquetaTipoElemento(card.tipo))}  </span><span class="title-code-part">${escapeHtml(card.codigo)}</span>`;
}

function renderTarjetas() {
  const cont = document.getElementById("contenedorTarjetas");
  const btnSubir = document.getElementById("btnSubirTodas");
  const btnRest = document.getElementById("btnRestaurarEscondido");
  const bannerMasivo = document.getElementById("bannerPuebloEnBloque");
  const topEmpty = document.getElementById("capturaTopEmpty");
  const topHasCards = document.getElementById("capturaTopHasCards");
  if (!cont) return;

  const hayCajas = APP_DATA.cards.length > 0;
  if (topEmpty) topEmpty.style.display = hayCajas ? "none" : "block";
  if (topHasCards) topHasCards.style.display = hayCajas ? "grid" : "none";

  const totalNuevas = APP_DATA.cards.reduce((acc, c) => acc + c.fotos.filter(f => !f.cargando).length, 0);
  const hayAlgunaCloud = APP_DATA.cards.some(c => Array.isArray(c.cloudFotos) && c.cloudFotos.length > 0);

  if (btnSubir) {
    btnSubir.style.display = totalNuevas > 0 ? "block" : "none";
    const etiquetaFoto = hayAlgunaCloud
      ? plural(totalNuevas, "foto nueva", "fotos nuevas")
      : plural(totalNuevas, "foto", "fotos");
    btnSubir.textContent = `☁️ Subir ${etiquetaFoto}`;
  }
  if (btnRest) btnRest.style.display = hayCajas ? "inline-flex" : "none";

  const sinPuebloCount = APP_DATA.cards.filter(c => !c.pueblo && c.fotos.length > 0).length;
  if (bannerMasivo) {
    bannerMasivo.style.display = sinPuebloCount >= 2 ? "flex" : "none";
  }

  if (!hayCajas) {
    cont.innerHTML = "";
    return;
  }

  const activa = obtenerTarjetaActiva();
  cont.innerHTML = "";
  const cloudParaCargar = [];

  APP_DATA.cards.forEach(card => {
    const esActiva = activa && activa.id === card.id;
    const el = document.createElement("div");
    el.id = `cardDom_${card.id}`;
    el.className = "element-card";
    el.onclick = () => {
      if (window.__ftthWheelJustInteracted) return;
      if (APP_DATA.activeCardId !== card.id) {
        APP_DATA.activeCardId = card.id;
        renderTarjetas();
      }
    };

    const ruletaOpen = APP_DATA.ruletaAbiertaCardId === card.id;
    const estadoPueblo = card.pueblo ? `📍 ${card.pueblo}` : "⚠️ Elegir pueblo";
    const clasePueblo = card.pueblo ? "pueblo-pill" : "pueblo-pill sin-gps";
    const menuPuebloId = `menuPueblo_${card.id}`;
    const reqTxt = evaluarProgresoLocalTarjeta(card);
    const totalCardFotos = card.fotos.length + (card.cloudFotos ? card.cloudFotos.length : 0);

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

        <div class="eh-releer">
          <button type="button" class="btn-ia-mini" onclick="event.stopPropagation(); leerTarjetaConIA('${card.id}')" title="Releer fotos nuevas">🔄 Releer</button>
        </div>

        <div class="eh-close">
          <button type="button" class="btn-close-card" onclick="event.stopPropagation(); pedirConfirmacionCerrarCaja('${card.id}')" title="Cerrar caja">✕</button>
        </div>
      </div>
    `;

    if (ruletaOpen && window.FTTH_WHEEL) {
      html += `<div class="mb-2.5">${window.FTTH_WHEEL.buildHtml(`card_${card.id}`)}</div>`;
    }

    if (card.bloqueadaCompletar && card.codigo) {
      const fotosOtraCaja = card.fotos.filter(f => !f.cargando && f.ocrCodigo && f.ocrCodigo !== card.codigo);
      if (fotosOtraCaja.length > 0) {
        const fErr = fotosOtraCaja[0];
        const elemObj = textoConArticuloElemento(card.tipo, card.codigo);
        const elemFoto = textoConArticuloElemento(fErr.ocrTipo || "CTO", fErr.ocrCodigo);
        html += `
          <div class="alert-danger-box">
            <div>⚠️ Esta foto parece de <b>${escapeHtml(elemFoto)}</b>, no de <b>${escapeHtml(elemObj)}</b>.</div>
            <div class="mt-2">
              <button type="button" class="small-btn !py-1 !text-[11px] !bg-red-500/25 !border-red-400/50 !text-red-100" onclick="event.stopPropagation(); separarFotoANuevaTarjeta('${card.id}', '${fErr.id}')">✂️ Separar en caja aparte</button>
            </div>
          </div>
        `;
      }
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

    if (esActiva) {
      html += construirHtmlBarraViajera(card);
    }

    html += `
      <div class="status-row">
        <span class="status-line ${reqTxt.ok ? "ok" : "warn"}">${escapeHtml(reqTxt.texto)}</span>
        <div class="flex items-center gap-2">
          <span class="text-[10.5px] text-zinc-500 font-mono">${escapeHtml(plural(totalCardFotos, "foto", "fotos"))}</span>
          ${!esActiva ? `<button type="button" class="btn-activate-card" onclick="event.stopPropagation(); activarCajaYBarraViajera('${card.id}')">📷 Añadir fotos</button>` : ""}
        </div>
      </div>
    `;

    const vistasDisp = card.tipo === "CTO" ? VISTAS_CTO : VISTAS_NO_CTO;
    const gridChipClass = card.tipo === "CTO" ? "view-chips-4" : "view-chips-3";
    const cloudList = Array.isArray(card.cloudFotos) ? card.cloudFotos : [];

    html += `<div class="thumbs">`;
    if (card.fotos.length === 0 && cloudList.length === 0) {
      html += card.cloudCargando
        ? `<div class="col-span-2 text-center text-[11px] text-zinc-400 py-3">Cargando fotos...</div>`
        : `<div class="col-span-2 text-center text-[11px] text-zinc-500 py-2">Sin fotos todavía</div>`;
    }

    card.fotos.forEach(f => {
      if (f.cargando) {
        html += `
          <div class="thumb-card">
            <div class="thumb-skeleton">⏳ Prep.</div>
            <div class="text-[10px] text-zinc-400 text-center mt-1.5 font-mono truncate">${escapeHtml(f.fileName || "Cargando...")}</div>
          </div>
        `;
        return;
      }

      const url = APP_DATA.blobUrls.get(f.blobId) || "";
      let badgeOcr = "";
      if (f.ocrEstado === "leyendo") {
        badgeOcr = `<span class="ocr-badge">⏳ OCR</span>`;
      } else if (f.ocrEstado === "ok" && f.ocrCodigo) {
        const badgeTxt = formatearCodigoVisible(f.ocrTipo, f.ocrCodigo);
        badgeOcr = `<button type="button" class="ocr-badge clickable" title="Aplicar código" onclick="event.stopPropagation(); aplicarCodigoDesdeBadgeOcr('${card.id}', '${f.id}')">${escapeHtml(badgeTxt)}</button>`;
      } else if (f.ocrEstado === "descartado") {
        badgeOcr = `<span class="ocr-badge err" onclick="event.stopPropagation(); mostrarDetalleOcrFoto('${card.id}', '${f.id}')">⚠️ Inválido</span>`;
      } else if (f.ocrEstado === "error") {
        badgeOcr = `<span class="ocr-badge err" onclick="event.stopPropagation(); mostrarDetalleOcrFoto('${card.id}', '${f.id}')">⚠️ Error OCR</span>`;
      }

      const badgeBlur = f.esBorrosa ? `<span class="blur-badge">⚠️ Borrosa</span>` : "";
      const menuDotsId = `dots_${card.id}_${f.id}`;

      const chipsHtml = vistasDisp.map(v => {
        const active = f.vista === v.val ? "active" : "";
        return `<div class="v-chip ${active}" onclick="event.stopPropagation(); cambiarVistaFotoChip('${card.id}', '${f.id}', '${v.val}')">${v.short}</div>`;
      }).join("");

      const potBtnHtml = (card.tipo === "CTO" && (f.vista === "Abierta" || f.vista === "Cerrada"))
        ? `<button type="button" class="btn-potencia-mini ${f.usarParaPotencia ? "active" : ""}" onclick="event.stopPropagation(); togglePotenciaEnFoto('${card.id}', '${f.id}')">${f.usarParaPotencia ? "✓ Con potencia" : "+ Con potencia"}</button>`
        : "";

      html += `
        <div class="thumb-card ${f.esBorrosa ? "blurry-warn" : ""}">
          ${badgeOcr}
          ${badgeBlur}
          <button type="button" class="dots-btn" onclick="event.stopPropagation(); toggleMenuDotsFoto('${menuDotsId}')">⋮</button>
          <div id="${menuDotsId}" class="dots-menu" style="display:none;" onclick="event.stopPropagation()">
            <div onclick="abrirMenuMoverFotoLocal('${card.id}', '${f.id}')">↪️ ${escapeHtml(textoMoverElemento(card.tipo))}</div>
            ${card.fotos.length > 1 ? `<div onclick="separarFotoANuevaTarjeta('${card.id}', '${f.id}')">✂️ Separar en caja nueva</div>` : ""}
            <div onclick="anadirOtraFotoMismaVista('${card.id}', '${escapeJsAttr(f.vista)}')">➕ Añadir otra ${escapeHtml(f.vista)}</div>
            <div class="!text-red-400" onclick="eliminarFotoLocal('${card.id}', '${f.id}')">🗑️ Eliminar foto</div>
          </div>
          <img src="${url}" onclick="event.stopPropagation(); abrirZoomDeTarjeta('${card.id}', '${f.id}', false)" />
          <div class="${gridChipClass}">${chipsHtml}</div>
          ${potBtnHtml}
        </div>
      `;
    });

    cloudList.forEach(cf => {
      const cachedSrc = APP_DATA.driveThumbUrls.get(cf.fileId) || "";
      const imgId = `cloudThumb_${card.id}_${cf.fileId}`;
      const menuId = `cloudDots_${card.id}_${cf.fileId}`;
      if (!cachedSrc) cloudParaCargar.push({ fileId: cf.fileId, imgId });

      html += `
        <div class="thumb-card thumb-card-cloud">
          <span class="cloud-badge" title="Ya subida">☁️</span>
          <button type="button" class="dots-btn" onclick="event.stopPropagation(); toggleMenuDotsFoto('${menuId}')">⋮</button>
          <div id="${menuId}" class="dots-menu" style="display:none;" onclick="event.stopPropagation()">
            <div onclick="abrirModalMoverFotoDrive('${escapeJsAttr(cf.fileId)}', '${escapeJsAttr(cf.vista)}', '${escapeJsAttr(card.pueblo)}', '${escapeJsAttr(card.codigo)}')">✏️ Renombrar / Mover</div>
            <div class="!text-red-400" onclick="eliminarFotoDeDrive('${escapeJsAttr(cf.fileId)}', '${escapeJsAttr(card.pueblo)}', '${escapeJsAttr(card.codigo)}')">🗑️ Borrar</div>
          </div>
          <img id="${imgId}" src="${cachedSrc}" onclick="event.stopPropagation(); abrirZoomDeTarjeta('${card.id}', '${escapeJsAttr(cf.fileId)}', true)" />
          <div class="text-[10.5px] font-bold text-center text-sky-300 mt-1.5 truncate">${escapeHtml(cf.vista)}</div>
        </div>
      `;
    });

    html += `</div>`;

    el.innerHTML = html;
    cont.appendChild(el);
  });

  if (cloudParaCargar.length > 0) {
    cargarImagenesDriveProgresivamente(cloudParaCargar, it => document.getElementById(it.imgId));
  }

  if (APP_DATA.ruletaAbiertaCardId && window.FTTH_WHEEL) {
    montarRuletaTarjeta(APP_DATA.ruletaAbiertaCardId);
  }
}

function montarRuletaTarjeta(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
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
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  if (card.bloqueadaCompletar && APP_DATA.ruletaAbiertaCardId !== cardId) {
    APP_DATA.cardPendienteDesbloqueoId = cardId;
    const elemTxt = textoConArticuloElemento(card.tipo, card.codigo);
    document.getElementById("textoAvisoCambioCompletar").innerHTML =
      `Si cambias el código, las fotos nuevas irán a otra caja y no se modificará <b>${escapeHtml(elemTxt)}</b>.`;
    document.getElementById("avisoCambioCompletarModal").style.display = "flex";
    return;
  }

  const cerrando = APP_DATA.ruletaAbiertaCardId === cardId;
  if (cerrando && window.FTTH_WHEEL && typeof window.FTTH_WHEEL.flush === "function") {
    window.FTTH_WHEEL.flush();
  }
  APP_DATA.ruletaAbiertaCardId = cerrando ? null : cardId;
  if (cerrando) {
    fusionarTarjetasDuplicadasSiCorresponde(cardId);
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

  const card = APP_DATA.cards.find(c => c.id === cid);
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
  const ok = hechas.has("Abierta") && (hechas.has("Cerrada") || hechas.has("Panorámica"));
  if (ok) return { ok: true, texto: "✅ Completa (2/2)" };
  const faltan = [];
  if (!hechas.has("Abierta")) faltan.push("Abierta");
  if (!hechas.has("Cerrada") && !hechas.has("Panorámica")) faltan.push("Cerrada o Panorámica");
  return { ok: false, texto: `🟠 ${textoFaltanVistas(faltan)}` };
}

function cambiarVistaFotoChip(cardId, fotoId, nuevaVista) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;

  const vistaAnterior = foto.vista;
  if (vistaAnterior === nuevaVista) return;

  if (card.tipo === "CTO" && !foto.esExtraMismaVista) {
    const otraConMismaVista = card.fotos.find(
      f => f.id !== foto.id && !f.cargando && f.vista === nuevaVista && !f.esExtraMismaVista
    );
    if (otraConMismaVista) {
      otraConMismaVista.vista = vistaAnterior;
      otraConMismaVista.vistaFijadaManual = true;
      if (vistaAnterior !== "Abierta" && vistaAnterior !== "Cerrada") {
        otraConMismaVista.usarParaPotencia = false;
      }
    }
  }

  foto.vista = nuevaVista;
  foto.vistaFijadaManual = true;
  if (nuevaVista !== "Abierta" && nuevaVista !== "Cerrada") {
    foto.usarParaPotencia = false;
  }

  recalcularIdentidadYAlertasTarjeta(card);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

function togglePotenciaEnFoto(cardId, fotoId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;
  const nuevo = !foto.usarParaPotencia;
  card.fotos.forEach(f => { f.usarParaPotencia = false; });
  foto.usarParaPotencia = nuevo;
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

function toggleMenuDotsFoto(menuId) {
  const el = document.getElementById(menuId);
  const estabaAbierto = el && el.style.display === "block";
  cerrarFlotantes();
  if (el && !estabaAbierto) el.style.display = "block";
}

// ==================== ZOOM CON MENÚ ⋮ EN GRANDE (LOCAL + NUBE) ====================
function construirListaZoomTarjeta(card) {
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const lista = [];

  card.fotos.filter(f => !f.cargando).forEach(f => {
    const src = APP_DATA.blobUrls.get(f.blobId) || "";
    if (!src) return;
    lista.push({
      key: `L:${f.id}`,
      src,
      caption: `${titulo} · ${f.vista}${f.usarParaPotencia ? " con potencia" : ""}`,
      getActions: () => {
        const cNow = APP_DATA.cards.find(x => x.id === card.id);
        if (!cNow) return [];
        const acts = [
          {
            label: `↪️ ${textoMoverElemento(cNow.tipo)}`,
            closeZoomFirst: true,
            onClick: () => abrirMenuMoverFotoLocal(cNow.id, f.id)
          }
        ];
        if (cNow.fotos.length > 1) {
          acts.push({
            label: "✂️ Separar en caja nueva",
            onClick: (_, curIdx) => {
              separarFotoANuevaTarjeta(cNow.id, f.id);
              refrescarZoomTarjetaTrasAccion(cNow.id, curIdx);
            }
          });
        }
        acts.push({
          label: `➕ Añadir otra ${f.vista}`,
          closeZoomFirst: true,
          onClick: () => anadirOtraFotoMismaVista(cNow.id, f.vista)
        });
        acts.push({
          label: "🗑️ Eliminar foto",
          danger: true,
          onClick: async (_, curIdx) => {
            await eliminarFotoLocal(cNow.id, f.id);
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
    lista.push({
      key: `C:${cf.fileId}`,
      src,
      caption: `☁️ ${titulo} · ${cf.vista}`,
      getActions: () => [
        {
          label: "✏️ Renombrar / Mover",
          closeZoomFirst: true,
          onClick: () => abrirModalMoverFotoDrive(cf.fileId, cf.vista, card.pueblo, card.codigo)
        },
        {
          label: "🗑️ Borrar",
          danger: true,
          onClick: async (_, curIdx) => {
            const ok = await eliminarFotoDeDrive(cf.fileId, card.pueblo, card.codigo);
            if (ok) refrescarZoomTarjetaTrasAccion(card.id, curIdx);
          }
        }
      ]
    });
  });

  return lista;
}

function refrescarZoomTarjetaTrasAccion(cardId, prevIdx) {
  const cNow = APP_DATA.cards.find(x => x.id === cardId);
  if (!cNow) {
    cerrarZoom();
    return;
  }
  const nuevaLista = construirListaZoomTarjeta(cNow);
  actualizarListaZoom(nuevaLista, Math.min(prevIdx, nuevaLista.length - 1));
}

function abrirZoomDeTarjeta(cardId, targetId, esCloud) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  const lista = construirListaZoomTarjeta(card);
  if (!lista.length) return;
  const key = (esCloud ? "C:" : "L:") + targetId;
  const idx = Math.max(0, lista.findIndex(x => x.key === key));
  abrirZoomLista(lista, idx);
}

// ==================== MENÚ ⋮ DE FOTO LOCAL ====================
function abrirMenuMoverFotoLocal(cardId, fotoId) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  const otras = APP_DATA.cards.filter(c => c.id !== cardId);

  if (otras.length === 0) {
    separarFotoANuevaTarjeta(cardId, fotoId);
    return;
  }

  const modal = document.getElementById("fotosDriveModal");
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
  modal.style.display = "flex";
}

function moverFotoLocalATarjeta(origId, fotoId, destId) {
  const orig = APP_DATA.cards.find(c => c.id === origId);
  const dest = APP_DATA.cards.find(c => c.id === destId);
  if (!orig || !dest) return;
  const idx = orig.fotos.findIndex(f => f.id === fotoId);
  if (idx === -1) return;
  const [foto] = orig.fotos.splice(idx, 1);
  foto.ancladaEnCardId = dest.id;
  dest.fotos.push(foto);
  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== origId);
  } else {
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(dest);
  evitarVistasDuplicadasEnCto(dest);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast(`Movida a ${formatearTituloElemento(dest.tipo, dest.codigo)}`);
}

function separarFotoANuevaTarjeta(cardId, fotoId) {
  cerrarFlotantes();
  const orig = APP_DATA.cards.find(c => c.id === cardId);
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
    separadaManual: true
  });
  foto.ancladaEnCardId = nueva.id;
  nueva.fotos.push(foto);
  APP_DATA.cards.push(nueva);

  if (orig.fotos.length === 0 && !(orig.cloudFotos && orig.cloudFotos.length > 0) && !orig.mantenerVacia) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== cardId);
  } else {
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(nueva);
  APP_DATA.activeCardId = nueva.id;
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

async function eliminarFotoLocal(cardId, fotoId) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  card.fotos = card.fotos.filter(f => f.id !== fotoId);
  if (card.fotos.length === 0 && !(card.cloudFotos && card.cloudFotos.length > 0) && !card.mantenerVacia) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== card.id);
  } else {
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
    APP_DATA.listado.nivel = "ROOT";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.expandidoCodigo = null;
    APP_DATA.listado.busqueda = "";
    const inp = document.getElementById("inputBuscarListado");
    if (inp) inp.value = "";
    localStorage.setItem("ftth_last_pueblo", pueblo);
    localStorage.setItem("ftth_last_prov", provincia);
    actualizarEtiquetaPuebloListado();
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
        n++;
      }
    });
    fusionarTarjetasDuplicadasSiCorresponde(APP_DATA.activeCardId || "MASIVO");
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
    const card = APP_DATA.cards.find(c => c.id === cid);
    if (card) {
      card.pueblo = pueblo;
      card.provincia = provincia;
      card.prefijoRA = obtenerPrefijoDePueblo(pueblo);
      evaluarCruceDxfDeTarjeta(card);
      fusionarTarjetasDuplicadasSiCorresponde(card.id);
      guardarSesionYRender();
      programarPrecheckDuplicadosDrive(400);
    }
  }
};

// ==================== PRE-COMPROBACIÓN SILENCIOSA DE DUPLICADOS ====================
function construirVistaRealFoto(card, foto) {
  return (card.tipo === "CTO" && foto.usarParaPotencia && (foto.vista === "Abierta" || foto.vista === "Cerrada"))
    ? `${foto.vista} con potencia`
    : foto.vista;
}

function claveDupCache(pueblo, codigo, vistaReal) {
  return `${normTexto(pueblo)}|${String(codigo).toUpperCase()}|${normTexto(vistaReal)}`;
}

function programarPrecheckDuplicadosDrive(delayMs = 700) {
  clearTimeout(APP_DATA.precheckTimer);
  APP_DATA.precheckTimer = setTimeout(() => ejecutarPrecheckDuplicadosDrive(), delayMs);
}

async function ejecutarPrecheckDuplicadosDrive() {
  if (!navigator.onLine || !FTTH_STATE.pin) return;
  const ahora = Date.now();
  const consultas = [];
  const clavesEnLote = new Set();

  APP_DATA.cards.forEach(c => {
    if (!c.pueblo || !c.codigo) return;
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

  if (!consultas.length) return;
  try {
    const res = await apiPost({ action: "verificarDuplicados", consultas }, 16000);
    if (res && res.duplicados) {
      const tsNow = Date.now();
      consultas.forEach(q => {
        const d = res.duplicados[q.key];
        APP_DATA.dupCache.set(q.key, {
          ts: tsNow,
          existe: Boolean(d && d.existe),
          fileName: (d && d.fileName) || ""
        });
      });
      const modal = document.getElementById("confirmarSubidaModal");
      if (modal && modal.style.display === "flex") {
        renderContenidoConfirmacionSubida();
      }
    }
  } catch (_) {}
}

// ==================== SUBIDA (PUENTE NATIVO APK + WEB/PC) ====================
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
      const cardMatch = APP_DATA.cards.find(c => c.pueblo === data.pueblo && c.codigo === data.codigo);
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

function abrirConfirmacionSubida() {
  if (APP_DATA.subiendo) return;
  const tarjetasConFotos = APP_DATA.cards.filter(c => c.fotos.some(f => !f.cargando));
  if (!tarjetasConFotos.length) return;

  const modosPorFoto = {};
  tarjetasConFotos.forEach(c => {
    const conteoLocalVistas = {};
    c.fotos.filter(f => !f.cargando).forEach(f => {
      const vistaReal = construirVistaRealFoto(c, f);
      conteoLocalVistas[vistaReal] = (conteoLocalVistas[vistaReal] || 0) + 1;
      modosPorFoto[f.id] = conteoLocalVistas[vistaReal] > 1 ? "mantener" : "sustituir";
    });
  });

  APP_DATA.confirmacionPendiente = { tarjetas: tarjetasConFotos, modosPorFoto };

  renderContenidoConfirmacionSubida();
  document.getElementById("confirmarSubidaModal").style.display = "flex";
  programarPrecheckDuplicadosDrive(50);
}

function renderContenidoConfirmacionSubida() {
  if (!APP_DATA.confirmacionPendiente) return;
  const { tarjetas, modosPorFoto } = APP_DATA.confirmacionPendiente;
  const faltanPueblo = tarjetas.filter(c => !c.pueblo);
  const faltanCodigo = tarjetas.filter(c => !c.codigo);
  const listaEl = document.getElementById("listaConfirmarSubida");
  const avisoBloq = document.getElementById("avisoBloqueoSubida");
  const btnOk = document.getElementById("btnEjecutarSubidaConfirmada");

  let totalNuevas = 0;
  listaEl.innerHTML = "";
  tarjetas.forEach(c => {
    const fotosListas = c.fotos.filter(f => !f.cargando);
    totalNuevas += fotosListas.length;

    const box = document.createElement("div");
    box.className = "bg-zinc-950 border border-white/10 rounded-xl p-2.5";

    const puebloTxt = c.pueblo ? `📍 ${escapeHtml(c.pueblo)}` : `⚠️ Sin pueblo`;
    const codTxt = c.codigo ? escapeHtml(formatearTituloElemento(c.tipo, c.codigo)) : `⚠️ Sin código`;
    let inner = `
      <div class="flex justify-between items-center mb-1.5">
        <span class="font-mono font-bold ${c.codigo ? "text-sky-300" : "text-red-400"} text-[13px]">${codTxt}</span>
        <span class="text-[11px] font-semibold ${c.pueblo ? "text-zinc-300" : "text-red-400"}">${puebloTxt}</span>
      </div>
      <div class="text-[11px] text-zinc-400">${fotosListas.map(f => `${escapeHtml(f.vista)}${f.usarParaPotencia ? " + Pot" : ""}`).join(" · ")}</div>
    `;

    const vistosLocal = new Set();
    fotosListas.forEach(f => {
      if (!c.pueblo || !c.codigo) return;
      const vistaReal = construirVistaRealFoto(c, f);
      if (vistosLocal.has(vistaReal)) return;
      vistosLocal.add(vistaReal);

      const ck = claveDupCache(c.pueblo, c.codigo, vistaReal);
      const dup = APP_DATA.dupCache.get(ck);
      if (dup && dup.existe) {
        const modoAct = modosPorFoto[f.id] || "sustituir";
        const clsSust = modoAct === "sustituir" ? "!bg-amber-600/80 !border-none !text-white" : "";
        const clsMant = modoAct === "mantener" ? "!bg-sky-600 !border-none !text-white" : "";
        inner += `
          <div class="dup-box">
            <div class="text-amber-200 font-semibold mb-1">⚠️ Ya existe: ${escapeHtml(dup.fileName)}</div>
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" id="dupSust_${f.id}" class="small-btn justify-center !py-1 !text-[10.5px] ${clsSust}" onclick="setModoDuplicadoSubida('${f.id}', 'sustituir')">Sustituir</button>
              <button type="button" id="dupMant_${f.id}" class="small-btn justify-center !py-1 !text-[10.5px] ${clsMant}" onclick="setModoDuplicadoSubida('${f.id}', 'mantener')">Mantener ambas</button>
            </div>
          </div>
        `;
      }
    });

    box.innerHTML = inner;
    listaEl.appendChild(box);
  });

  if (btnOk) {
    btnOk.textContent = `☁️ Subir ${plural(totalNuevas, "foto", "fotos")}`;
  }

  if (faltanCodigo.length > 0 || faltanPueblo.length > 0) {
    const msgs = [];
    if (faltanCodigo.length > 0) msgs.push(`${plural(faltanCodigo.length, "caja", "cajas")} sin código`);
    if (faltanPueblo.length > 0) msgs.push(`${plural(faltanPueblo.length, "caja", "cajas")} sin pueblo`);
    avisoBloq.textContent = `⚠️ Falta: ${msgs.join(" y ")}.`;
    avisoBloq.style.display = "block";
    btnOk.disabled = true;
  } else {
    avisoBloq.style.display = "none";
    btnOk.disabled = false;
  }
}

function setModoDuplicadoSubida(fotoId, modo) {
  if (!APP_DATA.confirmacionPendiente) return;
  APP_DATA.confirmacionPendiente.modosPorFoto[fotoId] = modo;
  const bS = document.getElementById("dupSust_" + fotoId);
  const bM = document.getElementById("dupMant_" + fotoId);
  if (bS && bM) {
    if (modo === "sustituir") {
      bS.className = "small-btn justify-center !py-1 !text-[10.5px] !bg-amber-600/80 !border-none !text-white";
      bM.className = "small-btn justify-center !py-1 !text-[10.5px]";
    } else {
      bS.className = "small-btn justify-center !py-1 !text-[10.5px]";
      bM.className = "small-btn justify-center !py-1 !text-[10.5px] !bg-sky-600 !border-none !text-white";
    }
  }
}

async function ejecutarSubidaConfirmada() {
  if (!APP_DATA.confirmacionPendiente || APP_DATA.subiendo) return;
  document.getElementById("confirmarSubidaModal").style.display = "none";

  const { tarjetas, modosPorFoto } = APP_DATA.confirmacionPendiente;
  const cola = [];

  tarjetas.forEach(c => {
    c.fotos.filter(f => !f.cargando).forEach(f => {
      const vistaReal = construirVistaRealFoto(c, f);
      APP_DATA.dupCache.delete(claveDupCache(c.pueblo, c.codigo, vistaReal));
      cola.push({
        cardId: c.id,
        fotoId: f.id,
        clientUploadId: f.clientUploadId || generarUid("up"),
        blobId: f.blobId,
        provincia: c.provincia || obtenerProvinciaDePueblo(c.pueblo),
        pueblo: c.pueblo,
        codigo: c.codigo,
        tipo: c.tipo,
        vista: f.vista,
        usarParaPotencia: Boolean(f.usarParaPotencia),
        modoDuplicado: modosPorFoto[f.id] || "sustituir",
        lat: f.lat ?? c.lat,
        lng: f.lng ?? c.lng
      });
    });
  });

  if (tieneSubidaNativaV4()) {
    await delegarColaAServicioNativoV4(cola);
    return;
  }

  await procesarColaDeSubida(cola, false);
}

async function delegarColaAServicioNativoV4(colaItems) {
  if (!colaItems.length) return;
  APP_DATA.subiendo = true;
  let encoladas = 0;

  try {
    for (const item of colaItems) {
      const blob = await idbGet("blobs", item.blobId);
      if (!blob) continue;
      const b64 = await blobToBase64(blob);
      const payload = JSON.stringify({
        execUrl: getExecUrl(),
        pin: FTTH_STATE.pin,
        clientUploadId: item.clientUploadId,
        provincia: item.provincia,
        pueblo: item.pueblo,
        codigo: item.codigo,
        tipo: item.tipo,
        vista: item.vista,
        usarParaPotencia: item.usarParaPotencia,
        modoDuplicado: item.modoDuplicado,
        lat: item.lat,
        lng: item.lng,
        base64: b64
      });
      const ok = window.AndroidFTTH.enqueueUpload(payload);
      if (ok) {
        encoladas++;
        const card = APP_DATA.cards.find(c => c.id === item.cardId);
        if (card) {
          card.fotos = card.fotos.filter(f => f.id !== item.fotoId);
          if (card.fotos.length === 0) {
            APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== card.id);
          }
        }
      }
    }

    await guardarSesionYRender();
    sincronizarEstadoColaNativa();

    const msgEst = document.getElementById("msgEstado");
    if (msgEst) {
      msgEst.style.color = "#38bdf8";
      msgEst.textContent = `☁️ Subiendo ${plural(encoladas, "foto", "fotos")} en segundo plano.`;
    }
    mostrarToast(`☁️ Subiendo ${plural(encoladas, "foto", "fotos")} en segundo plano`);
  } finally {
    APP_DATA.subiendo = false;
  }
}

async function procesarColaDeSubida(colaItems, esDesdeOffline) {
  if (!colaItems.length || APP_DATA.subiendo) return;
  APP_DATA.subiendo = true;

  let wakeLock = null;
  try {
    if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
  } catch (_) {}

  const barBox = document.getElementById("barraProgresoSubida");
  const txtProg = document.getElementById("textoProgresoSubida");
  const pctProg = document.getElementById("pctProgresoSubida");
  const fillProg = document.getElementById("fillProgresoSubida");
  const msgEst = document.getElementById("msgEstado");
  const btnSubir = document.getElementById("btnSubirTodas");

  if (barBox) barBox.style.display = "block";
  if (btnSubir) btnSubir.disabled = true;

  const fallidas = [];
  let subidasOk = 0;

  for (let i = 0; i < colaItems.length; i++) {
    const item = colaItems[i];
    const pct = Math.round((i / colaItems.length) * 100);
    const codVis = formatearCodigoVisible(item.tipo, item.codigo);
    if (txtProg) txtProg.textContent = `Subiendo ${i + 1} de ${colaItems.length} (${codVis} · ${item.vista})...`;
    if (pctProg) pctProg.textContent = `${pct}%`;
    if (fillProg) fillProg.style.width = `${pct}%`;

    try {
      const blob = await idbGet("blobs", item.blobId);
      if (!blob) throw new Error("Imagen local no encontrada.");
      const b64 = await blobToBase64(blob);

      const res = await apiPost({
        action: "subirFotoIndividual",
        clientUploadId: item.clientUploadId,
        provincia: item.provincia,
        pueblo: item.pueblo,
        codigo: item.codigo,
        vista: item.vista,
        usarParaPotencia: item.usarParaPotencia,
        modoDuplicado: item.modoDuplicado,
        lat: item.lat,
        lng: item.lng,
        base64: b64
      }, 42000);

      if (!res || !res.ok) throw new Error(res?.error || "Error al subir");

      subidasOk++;

      if (res.elementoActualizado) {
        await actualizarCacheLocalElementoDrive(item.pueblo, res.codigo, res.elementoActualizado);
      }

      if (!esDesdeOffline) {
        const card = APP_DATA.cards.find(c => c.id === item.cardId);
        if (card) {
          card.fotos = card.fotos.filter(f => f.id !== item.fotoId);
          if (card.fotos.length === 0) {
            APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== card.id);
          }
        }
      }
    } catch (_) {
      fallidas.push(item);
      if (esDesdeOffline) continue;
      if (!navigator.onLine) {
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
    APP_DATA.cards.forEach(c => {
      c.fotos = c.fotos.filter(f => !idsFallidos.has(f.id));
    });
    APP_DATA.cards = APP_DATA.cards.filter(c => c.fotos.length > 0);
    APP_DATA.colaOffline = [...APP_DATA.colaOffline, ...fallidas];
  }

  await idbSet("meta", "cola_offline", APP_DATA.colaOffline);
  actualizarBannerColaOffline();

  await guardarSesionYRender();
  if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
  if (FTTH_STATE.tabActual === "listado") renderListadoExcel();

  if (fallidas.length === 0) {
    if (msgEst) {
      msgEst.style.color = "#34d399";
      msgEst.textContent = `✅ ${plural(subidasOk, "foto subida", "fotos subidas")}.`;
    }
    mostrarToast(`✅ ${plural(subidasOk, "foto subida", "fotos subidas")}`);
  } else {
    if (msgEst) {
      msgEst.style.color = "#fbbf24";
      msgEst.textContent = `⚠️ ${subidasOk} subidas · ${plural(fallidas.length, "pendiente", "pendientes")} sin red.`;
    }
    mostrarToast(`📡 ${plural(fallidas.length, "foto pendiente", "fotos pendientes")} en cola`);
  }

  setTimeout(() => { if (barBox) barBox.style.display = "none"; }, 1800);
  if (btnSubir) btnSubir.disabled = false;
  if (wakeLock) try { await wakeLock.release(); } catch (_) {}
  APP_DATA.subiendo = false;
}

async function reintentarSubidaPendienteOffline() {
  if (tieneSubidaNativaV4()) {
    try {
      window.AndroidFTTH.retryPendingUploads();
      mostrarToast("Reintentando subida...");
    } catch (_) {}
    return;
  }
  if (!APP_DATA.colaOffline.length) return;
  if (!navigator.onLine) {
    mostrarToast("Sin conexión a internet");
    return;
  }
  const copia = [...APP_DATA.colaOffline];
  await procesarColaDeSubida(copia, true);
}

async function cargarColaOfflineLocal() {
  const c = await idbGet("meta", "cola_offline");
  APP_DATA.colaOffline = Array.isArray(c) ? c : [];
  actualizarBannerColaOffline();
}

function actualizarBannerColaOffline() {
  if (tieneSubidaNativaV4()) return;
  const banner = document.getElementById("bannerColaOffline");
  const txt = document.getElementById("textoColaOffline");
  if (!banner) return;
  if (APP_DATA.colaOffline.length > 0) {
    banner.style.display = "flex";
    if (txt) txt.textContent = `📡 Pendientes sin red (${plural(APP_DATA.colaOffline.length, "foto", "fotos")})`;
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

// ==================== PERSISTENCIA SESIÓN LOCAL Y COPIAS 5/5 ====================
function serializarTarjetasParaGuardar(cards) {
  return cards.map(c => {
    const { _codigoPrevioReleer, _esDeEsteLote, cloudCargando, ...cleanCard } = c;
    return {
      ...cleanCard,
      fotos: c.fotos.filter(f => !f.cargando).map(f => {
        const { ocrBase64Temp, ...cleanFoto } = f;
        return cleanFoto;
      })
    };
  });
}

async function guardarSesionLocal() {
  await idbSet("meta", "sesion_actual", serializarTarjetasParaGuardar(APP_DATA.cards));
  await limpiarBlobsNoUsados();
}

async function guardarSesionYRender() {
  renderTarjetas();
  await guardarSesionLocal();
}

async function restaurarSesionLocal() {
  const saved = await idbGet("meta", "sesion_actual");
  if (!Array.isArray(saved) || !saved.length) {
    renderTarjetas();
    return;
  }
  for (const c of saved) {
    const fotosValidas = [];
    for (const f of (c.fotos || [])) {
      const blob = await idbGet("blobs", f.blobId);
      if (blob) {
        asegurarBlobUrl(f.blobId, blob);
        f.cargando = false;
        fotosValidas.push(f);
      }
    }
    c.fotos = fotosValidas;
    if (!Array.isArray(c.cloudFotos)) c.cloudFotos = [];
  }
  APP_DATA.cards = saved.filter(c => c.fotos.length > 0 || c.cloudFotos.length > 0);
  if (APP_DATA.cards.length > 0) APP_DATA.activeCardId = APP_DATA.cards[0].id;
  renderTarjetas();
}

async function cargarHistorialLocal() {
  const h = await idbGet("meta", "historial_5");
  APP_DATA.historial = Array.isArray(h) ? h : [];
  const cnt = document.getElementById("contadorHistorial");
  if (cnt) cnt.textContent = String(APP_DATA.historial.length);
}

async function guardarSnapshotHistorial() {
  if (!APP_DATA.cards.length) return;
  const totalFotos = APP_DATA.cards.reduce((a, c) => a + c.fotos.filter(f => !f.cargando).length, 0);
  if (totalFotos === 0) return;

  const snap = {
    id: generarUid("snap"),
    ts: Date.now(),
    resumen: APP_DATA.cards.map(c => c.codigo ? formatearCodigoVisible(c.tipo, c.codigo) : "Sin código").slice(0, 4).join(", "),
    totalFotos,
    cards: serializarTarjetasParaGuardar(APP_DATA.cards)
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
        <button type="button" class="small-btn !bg-sky-600/80 !border-none !text-white" onclick="restaurarSnapshotHistorial('${s.id}')">Restaurar</button>
      `;
      cont.appendChild(div);
    });
  }
  document.getElementById("historialModal").style.display = "flex";
}

async function restaurarSnapshotHistorial(snapId) {
  const snap = APP_DATA.historial.find(s => s.id === snapId);
  if (!snap) return;
  const clon = JSON.parse(JSON.stringify(snap.cards));
  for (const c of clon) {
    const validas = [];
    for (const f of (c.fotos || [])) {
      const blob = await idbGet("blobs", f.blobId);
      if (blob) {
        asegurarBlobUrl(f.blobId, blob);
        f.cargando = false;
        validas.push(f);
      }
    }
    c.fotos = validas;
    if (!Array.isArray(c.cloudFotos)) c.cloudFotos = [];
  }
  APP_DATA.cards = clon.filter(c => c.fotos.length > 0 || c.cloudFotos.length > 0);
  APP_DATA.activeCardId = APP_DATA.cards[0]?.id || null;
  document.getElementById("historialModal").style.display = "none";
  await guardarSesionYRender();
  mostrarToast("Copia restaurada");
}

function pedirConfirmacionRestaurarPagina() {
  document.getElementById("confirmarRestaurarModal").style.display = "flex";
}

async function ejecutarRestauracionPaginaConfirmada() {
  document.getElementById("confirmarRestaurarModal").style.display = "none";
  await guardarSnapshotHistorial();
  APP_DATA.cards = [];
  APP_DATA.activeCardId = null;
  const msg = document.getElementById("msgEstado");
  if (msg) msg.textContent = "";
  await guardarSesionYRender();
  mostrarToast("Lote vaciado");
}

async function limpiarBlobsNoUsados() {
  const activos = new Set();
  APP_DATA.cards.forEach(c => c.fotos.forEach(f => { if (f.blobId) activos.add(f.blobId); }));
  APP_DATA.colaOffline.forEach(x => { if (x.blobId) activos.add(x.blobId); });
  APP_DATA.historial.forEach(s => (s.cards || []).forEach(c => (c.fotos || []).forEach(f => { if (f.blobId) activos.add(f.blobId); })));

  APP_DATA.blobUrls.forEach((url, blobId) => {
    if (!activos.has(blobId)) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      APP_DATA.blobUrls.delete(blobId);
    }
  });

  await idbLimpiarBlobsHuerfanos(activos);
}

// ==================== AÑADIR FOTOS A ELEMENTO DESDE MAPA O LISTADO (UNIFICADO) ====================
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
  const idxExist = APP_DATA.cards.findIndex(c => c.pueblo === pueblo && c.codigo === codigo);

  let card;
  if (idxExist !== -1) {
    card = APP_DATA.cards.splice(idxExist, 1)[0];
    card.editadoManual = true;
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
      bloqueadaCompletar: true,
      mantenerVacia: true,
      folderId: est ? est.folderId : "",
      folderUrl: est ? est.folderUrl : ""
    });
  }

  APP_DATA.cards.unshift(card);
  APP_DATA.activeCardId = card.id;

  cambiarTab("rafaga");
  window.scrollTo({ top: 0, behavior: "smooth" });
  await guardarSesionYRender();

  if (card.folderId) {
    cargarFotosNubeEnTarjeta(card);
  }
};

// ==================== CARGA PROGRESIVA DE MINIATURAS EN NUBE ====================
async function obtenerImagenDriveCacheada(fileId) {
  if (APP_DATA.driveThumbUrls.has(fileId)) return APP_DATA.driveThumbUrls.get(fileId);
  const cached = await idbGet("drive_thumbs", fileId);
  if (cached) {
    APP_DATA.driveThumbUrls.set(fileId, cached);
    return cached;
  }
  const res = await apiGet({ action: "getFotoIndividual", fileId }, 25000);
  if (res && res.base64) {
    APP_DATA.driveThumbUrls.set(fileId, res.base64);
    await idbSet("drive_thumbs", fileId, res.base64);
    idbPurgarDriveThumbsSiExcede(150);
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

// ==================== MODAL VER FOTOS (DESDE MAPA, CON MENÚ ⋮ Y ZOOM CON ⋮) ====================
let _fotosDriveModalCtx = { pueblo: "", codigo: "", tipo: "CTO", fotos: [] };
let _fotosListadoExpandidoCtx = { pueblo: "", codigo: "", tipo: "CTO", fotos: [] };

window.abrirModalFotosDrive = async function (pueblo, codigo, tipo) {
  const modal = document.getElementById("fotosDriveModal");
  const titulo = document.getElementById("tituloFotosDriveModal");
  const sub = document.getElementById("subtituloFotosDriveModal");
  const grid = document.getElementById("gridFotosDriveModal");
  const acc = document.getElementById("accionesFotosDriveModal");

  const titVis = formatearTituloElemento(tipo, codigo);
  const codVis = formatearCodigoVisible(tipo, codigo);

  grid.className = "thumbs mb-3";
  titulo.textContent = titVis;
  sub.textContent = "Cargando fotos...";
  grid.innerHTML = "";
  acc.innerHTML = "";
  modal.style.display = "flex";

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

  sub.textContent = est.completo
    ? `🟢 Completo (${est.hechas}/${est.total})`
    : `🟠 ${textoFaltanVistas(est.faltan)}`;

  acc.innerHTML = `
    ${est.folderUrl ? `<a href="${est.folderUrl}" target="_blank" class="small-btn">📂 Carpeta</a>` : ""}
    <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}', ${latArg}, ${lngArg})">📸 Añadir más fotos</button>
  `;

  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: est.folderId, codigo, soloMeta: "1" }, 18000);
    const fotos = (meta && meta.fotos) || [];
    _fotosDriveModalCtx = { pueblo, codigo, tipo, fotos };

    if (!fotos.length) {
      sub.textContent = "Sin fotos todavía";
      return;
    }

    fotos.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";
      const menuId = `drvModalDots_${f.fileId}`;
      card.innerHTML = `
        <button type="button" class="dots-btn" onclick="event.stopPropagation(); toggleMenuDotsFoto('${menuId}')">⋮</button>
        <div id="${menuId}" class="dots-menu" style="display:none;" onclick="event.stopPropagation()">
          <div onclick="cerrarModalFotosDrive(); abrirModalMoverFotoDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}')">✏️ Renombrar / Mover</div>
          <div class="!text-red-400" onclick="eliminarFotoDeDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}')">🗑️ Borrar</div>
        </div>
        <img id="drvModalImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(codVis)}', ${idx}, 'MODAL')" />
        <div class="text-[11px] font-bold text-center text-sky-300 mt-1.5">${escapeHtml(f.vista)}</div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("drvModalImg_" + f.fileId));
  } catch (_) {
    sub.textContent = "Error cargando fotos.";
  }
};

function cerrarModalFotosDrive() {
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
        caption: `${codigoVisible} · ${f.vista}`,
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
                ctx.fotos = (ctx.fotos || []).filter(x => x.fileId !== f.fileId);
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

// ==================== SALTO DIRECTO DESDE NOTIFICACIÓN ANDROID A LISTADO ====================
function consumirNotificacionPendienteNativa() {
  if (!window.AndroidFTTH || typeof window.AndroidFTTH.consumePendingNotificationTarget !== "function") return;
  try {
    const raw = window.AndroidFTTH.consumePendingNotificationTarget();
    if (raw && String(raw).trim()) {
      window.abrirElementoDesdeNotificacion(raw);
    }
  } catch (_) {}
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

    APP_DATA.listado.pueblo = puebloReal;
    APP_DATA.listado.provincia = provReal;
    APP_DATA.listado.orden = "NODO";
    APP_DATA.listado.filtroEstado = "TODAS";
    APP_DATA.listado.busqueda = "";

    const inp = document.getElementById("inputBuscarListado");
    if (inp) inp.value = "";
    document.getElementById("btnOrdenNodo")?.classList.add("active");
    document.getElementById("btnOrdenCerca")?.classList.remove("active");
    const col3 = document.getElementById("col3HeaderListado");
    if (col3) col3.textContent = "Nodo";

    const bT = document.getElementById("btnEstadoTodas");
    const bP = document.getElementById("btnEstadoPendientes");
    const bC = document.getElementById("btnEstadoCompletadas");
    if (bT) bT.className = "estado-filter-btn active";
    if (bP) bP.className = "estado-filter-btn";
    if (bC) bC.className = "estado-filter-btn";

    if (info && info.tipo === "EMPALME_RA") {
      APP_DATA.listado.nivel = "RA";
      APP_DATA.listado.nodoSeleccionado = null;
    } else {
      APP_DATA.listado.nivel = "NODO_DETALLE";
      APP_DATA.listado.nodoSeleccionado = info ? info.nodo : "Nodo 01";
    }
    APP_DATA.listado.expandidoCodigo = codFinal;

    localStorage.setItem("ftth_last_pueblo", puebloReal);
    localStorage.setItem("ftth_last_prov", provReal);

    cambiarTab("listado", true);
    actualizarEtiquetaPuebloListado();
    await cargarRegistroDrivePueblo(false);

    setTimeout(() => {
      const targetRow = document.getElementById("rowList_" + codFinal);
      if (targetRow) {
        targetRow.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 180);
  } catch (_) {}
};

// ==================== PESTAÑA 3: LISTADO v4.6 (TARJETAS SEPARADAS POR BLOQUE) ====================
function actualizarEtiquetaPuebloListado() {
  const el = document.getElementById("txtEstadoPueblo");
  if (el) el.textContent = `📍 ${APP_DATA.listado.pueblo} (${APP_DATA.listado.provincia})`;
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
      if (resolverPuebloDePuntoDxf(clave, cod, pt) === pueblo) {
        dicPueblo[cod] = pt;
      }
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

    const completo = Boolean(est && est.completo);
    const vistas = (est && est.vistas) || { Abierta: false, Cerrada: false, Potencia: false, Panorámica: false };
    const total = tipo === "CTO" ? 4 : 2;
    const hechas = est ? (est.hechas || 0) : 0;
    const faltan = est ? (est.faltan || []) : (tipo === "CTO" ? ["Abierta", "Cerrada", "Potencia", "Panorámica"] : ["Abierta", "Cerrada o Panorámica"]);

    let dist = null;
    if (pt && typeof pt.lat === "number" && FTTH_STATE.gpsLive.ok) {
      dist = Math.round(distanciaMetros(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng, pt.lat, pt.lng));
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
      dist,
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
    qNorm,
    qSpace,
    tokens,
    exactCto: null,
    exactRd: null,
    exactRa: null,
    exactNodo: null,
    strictTipo: null,
    nodeTarget: null,
    prefTarget: null,
    singleNum: null,
    singleNumStr: ""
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
      if (m[1]) {
        intent.strictTipo = "CTO";
      } else if (n2 <= 99) {
        intent.exactRd = `E-${pad2(n1)}-${pad2(n2)}`;
      }
      return intent;
    }
  }

  m = qSpace.match(/^(?:(cto)\s*)?(\d{2})(\d{2,3})$/);
  if (m) {
    const n1 = Number(m[2]), n2 = Number(m[3]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      intent.exactCto = `${m[2]}-${padCaja(n2)}`;
      intent.nodeTarget = n1;
      if (m[1]) {
        intent.strictTipo = "CTO";
      } else if (n2 <= 99) {
        intent.exactRd = `E-${m[2]}-${pad2(n2)}`;
      }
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
    if (intent.singleNum >= 1 && intent.singleNum <= 99) {
      intent.nodeTarget = intent.singleNum;
    }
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
    if (
      fila.tipo !== "NODO" &&
      intent.singleNumStr.length >= 2 &&
      (cStr.startsWith(intent.singleNumStr) || cPad.startsWith(intent.singleNumStr))
    ) {
      return 180;
    }
    return 0;
  }

  const nPad = String(fila.numNodo).padStart(2, "0");
  const nSin = String(fila.numNodo);
  const cSin = String(fila.numCaja);
  const cPad = fila.numCaja < 100 ? String(fila.numCaja).padStart(2, "0") : cSin;

  const numSegs = [];
  if (fila.tipo === "NODO") numSegs.push(nPad, nSin);
  else if (fila.tipo === "EMPALME_RA") numSegs.push(cPad, cSin);
  else numSegs.push(nPad, nSin, cPad, cSin);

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

  const bT = document.getElementById("btnEstadoTodas");
  const bP = document.getElementById("btnEstadoPendientes");
  const bC = document.getElementById("btnEstadoCompletadas");
  if (bT) bT.className = "estado-filter-btn" + (estado === "TODAS" ? " active" : "");
  if (bP) bP.className = "estado-filter-btn" + (estado === "PENDIENTES" ? " active-pend" : "");
  if (bC) bC.className = "estado-filter-btn" + (estado === "COMPLETADAS" ? " active-ok" : "");

  renderListadoExcel();
}

function cambiarBusquedaListado(val) {
  APP_DATA.listado.busqueda = String(val || "").trim();
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function cambiarOrdenListado(modo) {
  if (APP_DATA.listado.orden !== modo) {
    guardarPasoEnPilaNav();
  }
  APP_DATA.listado.orden = modo;
  APP_DATA.listado.expandidoCodigo = null;
  document.getElementById("btnOrdenNodo").classList.toggle("active", modo === "NODO");
  document.getElementById("btnOrdenCerca").classList.toggle("active", modo === "CERCA");
  document.getElementById("col3HeaderListado").textContent = modo === "CERCA" ? "Dist." : "Nodo";
  renderListadoExcel();
}

function cambiarFiltroCercanas(tipoKey) {
  APP_DATA.listado.filtroCercanas = tipoKey;
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function navegarNivelListado(nivel, nodoNombre = null) {
  guardarPasoEnPilaNav();
  APP_DATA.listado.nivel = nivel;
  APP_DATA.listado.nodoSeleccionado = nodoNombre;
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function crearElementoFilaListado(f, mostrarDistancia) {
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
      <span class="ev-txt ${f.vistas.Cerrada ? "ok" : "miss"}">C</span>
      <span class="ev-txt ${f.vistas["Panorámica"] ? "ok" : "miss"}">Pn</span>
    `;

  let col3 = f.nodo === "Empalmes RA" ? "R.A." : `N-${String(f.numNodo).padStart(2, "0")}`;
  if (mostrarDistancia) {
    col3 = f.dist === null ? "Sin GPS" : formatearDistanciaHumana(f.dist);
  }

  const expandida = APP_DATA.listado.expandidoCodigo === f.codigo;

  wrap.innerHTML = `
    <div class="excel-row" onclick="toggleFilaListado('${escapeJsAttr(f.codigo)}')">
      <div class="${f.completo ? "excel-code-ok" : "excel-code-pend"}">
        ${f.completo ? "🟢" : "🟠"} ${escapeHtml(f.codigoVisible)}
      </div>
      <div class="excel-v-pills">
        ${vLetras}
        <span class="text-[10px] text-zinc-500 font-mono ml-1.5">${f.hechas}/${f.total}</span>
      </div>
      <div class="text-right text-[11px] font-mono text-zinc-400">${escapeHtml(col3)}</div>
    </div>
  `;

  if (expandida) {
    const exp = document.createElement("div");
    exp.className = "excel-row-expanded";
    const faltanTxt = f.completo
      ? `<span class="text-emerald-400 font-semibold">✅ Completo (${escapeHtml(plural(f.numArchivos, "foto", "fotos"))})</span>`
      : `<span class="text-amber-300 font-semibold">🟠 ${escapeHtml(textoFaltanVistas(f.faltan))}</span>`;

    const mapsLink = (f.lat !== null && f.lng !== null)
      ? `<a href="https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}" target="_blank" class="small-btn">📍 Ver ubicación</a>`
      : "";
    const driveLink = f.folderUrl
      ? `<a href="${f.folderUrl}" target="_blank" class="small-btn">📂 Carpeta</a>`
      : "";
    const txtBtnFoto = f.numArchivos > 0 ? "📸 Añadir más fotos" : "📸 Añadir fotos";

    exp.innerHTML = `
      <div class="text-[11.5px] mb-2">${faltanTxt}</div>
      <div id="expFotos_${escapeHtml(f.codigo)}" class="thumbs mb-2.5"></div>
      <div class="flex flex-wrap gap-2">
        ${mapsLink}
        ${driveLink}
        <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="iniciarCompletarElemento('${escapeJsAttr(f.pueblo)}', '${escapeJsAttr(f.codigo)}', '${escapeJsAttr(f.tipo)}', ${f.lat}, ${f.lng})">${txtBtnFoto}</button>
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

  const cols = document.createElement("div");
  cols.className = "list-group-cols";
  cols.innerHTML = `<span>Elemento</span><span>Vistas</span><span class="text-right">Nodo</span>`;
  card.appendChild(cols);

  filas.forEach(f => card.appendChild(crearElementoFilaListado(f, false)));
  return card;
}

function renderListadoExcel() {
  const cont = document.getElementById("contenedorListadoExcel");
  const resumenEl = document.getElementById("resumenGlobalListado");
  const headEl = document.getElementById("excelHeadRow");
  const filtrosBar = document.getElementById("filtrosCercanasBar");
  const tableWrap = cont ? cont.closest(".excel-table-wrap") : null;
  if (!cont) return;

  if (tableWrap) tableWrap.classList.remove("sectioned-mode");

  const todas = construirFilasListadoPueblo(APP_DATA.listado.pueblo);
  const totalGlobal = todas.length;
  const verdesGlobal = todas.filter(f => f.completo).length;
  const pendGlobal = totalGlobal - verdesGlobal;

  if (resumenEl) {
    resumenEl.innerHTML = `Total: <b class="text-white">${totalGlobal}</b> · <span class="text-emerald-400 font-bold">🟢 ${verdesGlobal}</span> · <span class="text-amber-400 font-bold">🟠 ${pendGlobal}</span>`;
  }

  if (APP_DATA.listado.busqueda) {
    if (filtrosBar) filtrosBar.style.display = "none";
    if (headEl) headEl.style.display = "grid";

    const intent = parsearIntencionBusqueda(APP_DATA.listado.busqueda);
    const puntuadas = [];
    todas.forEach(f => {
      if (!pasaFiltroEstado(f)) return;
      const score = puntuarBusquedaListado(f, intent);
      if (score > 0) puntuadas.push({ fila: f, score });
    });

    puntuadas.sort((a, b) =>
      (b.score - a.score) ||
      (a.fila.numNodo - b.fila.numNodo) ||
      (a.fila.numCaja - b.fila.numCaja) ||
      a.fila.codigo.localeCompare(b.fila.codigo)
    );

    cont.innerHTML = "";
    if (!puntuadas.length) {
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">Sin resultados para «${escapeHtml(APP_DATA.listado.busqueda)}».</div>`;
      return;
    }
    puntuadas.forEach(x => cont.appendChild(crearElementoFilaListado(x.fila, APP_DATA.listado.orden === "CERCA")));
    return;
  }

  if (APP_DATA.listado.orden === "CERCA") {
    if (filtrosBar) {
      filtrosBar.style.display = "flex";
      filtrosBar.innerHTML = "";
      FILTROS_CERCANAS.forEach(fc => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "node-pill-btn" + (APP_DATA.listado.filtroCercanas === fc.key ? " active" : "");
        b.textContent = fc.label;
        b.onclick = () => cambiarFiltroCercanas(fc.key);
        filtrosBar.appendChild(b);
      });
    }

    if (headEl) headEl.style.display = "grid";
    let filas = todas.filter(f => pasaFiltroEstado(f));
    if (APP_DATA.listado.filtroCercanas !== "TODAS") {
      filas = filas.filter(f => f.tipo === APP_DATA.listado.filtroCercanas);
    }
    filas.sort((a, b) => {
      const da = a.dist !== null ? a.dist : 99999999;
      const db = b.dist !== null ? b.dist : 99999999;
      return da - db || a.codigo.localeCompare(b.codigo);
    });

    cont.innerHTML = "";
    if (!filas.length) {
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">Sin elementos con este filtro.</div>`;
      return;
    }
    filas.forEach(f => cont.appendChild(crearElementoFilaListado(f, true)));
    return;
  }

  if (filtrosBar) filtrosBar.style.display = "none";

  const empalmesRA = todas.filter(f => f.tipo === "EMPALME_RA");
  const elementosRedDist = todas.filter(f => f.tipo !== "EMPALME_RA");

  const mapaNodos = new Map();
  elementosRedDist.forEach(f => {
    const key = f.nodo || `Nodo ${String(f.numNodo).padStart(2, "0")}`;
    if (!mapaNodos.has(key)) {
      mapaNodos.set(key, { nombre: key, numNodo: f.numNodo, items: [] });
    }
    mapaNodos.get(key).items.push(f);
  });
  const listaNodos = Array.from(mapaNodos.values()).sort((a, b) => (a.numNodo - b.numNodo) || a.nombre.localeCompare(b.nombre));

  if (APP_DATA.listado.nivel === "ROOT") {
    if (headEl) headEl.style.display = "none";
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
    return;
  }

  if (APP_DATA.listado.nivel === "RA") {
    const filas = empalmesRA
      .filter(f => pasaFiltroEstado(f))
      .sort((a, b) => (a.numCaja - b.numCaja) || a.codigo.localeCompare(b.codigo));

    if (headEl) headEl.style.display = "grid";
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
      return;
    }
    filas.forEach(f => cont.appendChild(crearElementoFilaListado(f, false)));
    return;
  }

  if (APP_DATA.listado.nivel === "NODOS") {
    if (headEl) headEl.style.display = "none";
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
    return;
  }

  const nodoObj = listaNodos.find(n => n.nombre === APP_DATA.listado.nodoSeleccionado);
  if (!nodoObj) {
    APP_DATA.listado.nivel = "NODOS";
    renderListadoExcel();
    return;
  }

  const filaPropioNodo = nodoObj.items.find(x => x.tipo === "NODO") || null;
  const mostrarNodo = Boolean(filaPropioNodo && pasaFiltroEstado(filaPropioNodo));
  const empNodo = nodoObj.items
    .filter(x => x.tipo === "EMPALME_RD" && pasaFiltroEstado(x))
    .sort((a, b) => a.numCaja - b.numCaja);
  const ctoNodo = nodoObj.items
    .filter(x => x.tipo === "CTO" && pasaFiltroEstado(x))
    .sort((a, b) => a.numCaja - b.numCaja);

  const okNodoTotal = nodoObj.items.filter(x => x.completo).length;
  const pendNodoTotal = nodoObj.items.length - okNodoTotal;

  if (tableWrap) tableWrap.classList.add("sectioned-mode");
  if (headEl) headEl.style.display = "none";
  cont.innerHTML = "";

  const bar = document.createElement("div");
  bar.className = "list-subbar-standalone";
  bar.innerHTML = `
    <button type="button" class="small-btn !py-1 !px-2.5" onclick="window.retrocederPasoApp()">‹ Atrás</button>
    <span class="text-[13px] font-extrabold text-sky-300">🏢 ${escapeHtml(nodoObj.nombre)}</span>
    <span class="text-[11px] font-mono"><span class="text-emerald-400 font-bold">🟢 ${okNodoTotal}</span> · <span class="text-amber-400 font-bold">🟠 ${pendNodoTotal}</span></span>
  `;
  cont.appendChild(bar);

  if (!mostrarNodo && empNodo.length === 0 && ctoNodo.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-group-card text-center text-zinc-500 text-[12px] py-8";
    empty.textContent = "Sin elementos con este filtro.";
    cont.appendChild(empty);
    return;
  }

  if (mostrarNodo) {
    cont.appendChild(crearTarjetaGrupoListado("group-nodo", "🏢", "Nodo", [filaPropioNodo], true));
  }
  if (empNodo.length > 0) {
    cont.appendChild(crearTarjetaGrupoListado("group-emp", "🔀", "Empalmes R.D.", empNodo, false));
  }
  if (ctoNodo.length > 0) {
    cont.appendChild(crearTarjetaGrupoListado("group-cto", "📦", "CTO's", ctoNodo, false));
  }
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
    const fotos = (meta && meta.fotos) || [];
    _fotosListadoExpandidoCtx = { pueblo: fila.pueblo, codigo: fila.codigo, tipo: fila.tipo, fotos };

    if (!fotos.length) {
      grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-500">Sin fotos todavía</div>`;
      return;
    }

    grid.innerHTML = "";
    fotos.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";
      const menuId = `expDots_${f.fileId}`;
      card.innerHTML = `
        <button type="button" class="dots-btn" onclick="event.stopPropagation(); toggleMenuDotsFoto('${menuId}')">⋮</button>
        <div id="${menuId}" class="dots-menu" style="display:none;" onclick="event.stopPropagation()">
          <div onclick="abrirModalMoverFotoDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(fila.pueblo)}', '${escapeJsAttr(fila.codigo)}')">✏️ Renombrar / Mover</div>
          <div class="!text-red-400" onclick="eliminarFotoDeDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(fila.pueblo)}', '${escapeJsAttr(fila.codigo)}')">🗑️ Borrar</div>
        </div>
        <img id="expImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(fila.codigoVisible)}', ${idx}, 'LISTADO')" />
        <div class="text-[11px] font-bold text-center text-sky-300 mt-1">${escapeHtml(f.vista)}</div>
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
  let usarPot = false;
  if (vNorm.includes("abierta")) {
    vistaBase = "Abierta";
    usarPot = vNorm.includes("potencia");
  } else if (vNorm.includes("cerrada")) {
    vistaBase = "Cerrada";
    usarPot = vNorm.includes("potencia");
  } else if (vNorm.includes("potencia")) {
    vistaBase = "Potencia";
  } else if (vNorm.includes("panoram")) {
    vistaBase = "Panorámica";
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
    vista: vistaBase,
    usarParaPotencia: usarPot
  };

  document.getElementById("txtMoverPueblo").textContent = `${puebloOrigen} (${provOrigen})`;
  document.getElementById("cajaColisionMover").style.display = "none";
  document.getElementById("botonesMoverNormal").style.display = "block";
  document.getElementById("botonesMoverColision").style.display = "none";

  renderizarControlesModalMover();
  document.getElementById("moverFotoModal").style.display = "flex";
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
      state: {
        tipo: ctx.tipo,
        numNodo: ctx.numNodo,
        numCaja: ctx.numCaja,
        prefijoRA: ctx.prefijoRA
      },
      onCommit: (nextState, changedCol) => {
        ctx.tipo = nextState.tipo;
        ctx.numNodo = nextState.numNodo;
        ctx.numCaja = nextState.numCaja;
        ctx.prefijoRA = nextState.prefijoRA;
        if (changedCol === "tipo") {
          if (ctx.tipo !== "CTO" && ctx.vista === "Potencia") ctx.vista = "Cerrada";
          if (ctx.tipo !== "CTO") ctx.usarParaPotencia = false;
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
    return `<div class="v-chip !py-2 !text-[11px] ${act}" onclick="elegirVistaModalMover('${v.val}')">${v.short}</div>`;
  }).join("");

  const potBtn = (ctx.tipo === "CTO" && (ctx.vista === "Abierta" || ctx.vista === "Cerrada"))
    ? `<button type="button" class="btn-potencia-mini !py-1.5 !text-[10.5px] ${ctx.usarParaPotencia ? "active" : ""}" onclick="togglePotenciaModalMover()">${ctx.usarParaPotencia ? "✓ Con potencia" : "+ Con potencia"}</button>`
    : "";

  cCont.innerHTML = `<div class="${cls} !mt-0">${chips}</div>${potBtn}`;
}

function elegirVistaModalMover(vista) {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;
  ctx.vista = vista;
  if (vista !== "Abierta" && vista !== "Cerrada") ctx.usarParaPotencia = false;
  renderizarChipsVistaModalMover();
}

function togglePotenciaModalMover() {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;
  ctx.usarParaPotencia = !ctx.usarParaPotencia;
  renderizarChipsVistaModalMover();
}

function cerrarModalMover() {
  document.getElementById("moverFotoModal").style.display = "none";
  APP_DATA.moverModalCtx = null;
}
window.cerrarModalMover = cerrarModalMover;

async function confirmarAccionModalMover(modo) {
  if (window.FTTH_WHEEL && typeof window.FTTH_WHEEL.flush === "function") {
    window.FTTH_WHEEL.flush();
  }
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
      usarParaPotencia: Boolean(ctx.usarParaPotencia),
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

    APP_DATA.cards.forEach(c => {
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

    let cambioCaptura = false;
    APP_DATA.cards.forEach(c => {
      if (Array.isArray(c.cloudFotos) && c.cloudFotos.some(cf => cf.fileId === fileId)) {
        c.cloudFotos = c.cloudFotos.filter(cf => cf.fileId !== fileId);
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
