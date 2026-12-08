// ============================================================================
// FTTH STUDIO PRO v4.4 — APP.JS
// OCR secuencial (ML Kit + Gemini 3.5 Flash Lite x4), ruleta 3D con flush,
// botón ✕ por caja con confirmación, Listado con ranking y Atrás real
// ============================================================================

const APP_DATA = {
  cards: [],
  activeCardId: null,
  vistaPendienteInput: "Cerrada",
  proximaFotoEsExtra: false,
  targetCardIdInput: null,
  addFotoCtx: null,
  modoCompletar: null,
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
  listado: {
    pueblo: localStorage.getItem("ftth_last_pueblo") || "Águilas",
    provincia: localStorage.getItem("ftth_last_prov") || "Murcia",
    orden: "NODO",
    filtroEstado: "TODAS", // TODAS | PENDIENTES | COMPLETADAS
    busqueda: "",
    nivel: "ROOT",         // ROOT | RA | NODOS | NODO_DETALLE
    nodoSeleccionado: null,
    tabNodo: null,         // null (deseleccionado) | "CTO" | "EMPALME_RD"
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
  configurarBotonesCamaraConHold();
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
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) sincronizarEstadoColaNativa();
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
        mostrarToast(`Tienes ${APP_DATA.colaOffline.length} foto(s) en cola offline listas para subir`);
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
    mostrarToast("Cobertura recuperada · Reintentando cola offline...");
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

// ==================== PILA DE NAVEGACIÓN REAL (BOTÓN ATRÁS EN TODA LA APP) ====================
function capturarEstadoNavActual() {
  return {
    tab: FTTH_STATE.tabActual,
    orden: APP_DATA.listado.orden,
    nivel: APP_DATA.listado.nivel,
    nodoSeleccionado: APP_DATA.listado.nodoSeleccionado,
    tabNodo: APP_DATA.listado.tabNodo
  };
}

function sonEstadosNavIguales(a, b) {
  if (!a || !b) return false;
  return (
    a.tab === b.tab &&
    a.orden === b.orden &&
    a.nivel === b.nivel &&
    a.nodoSeleccionado === b.nodoSeleccionado &&
    a.tabNodo === b.tabNodo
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
  APP_DATA.listado.tabNodo = st.tabNodo || null;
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
      if (APP_DATA.listado.tabNodo !== null) {
        APP_DATA.listado.tabNodo = null;
        renderListadoExcel();
        return true;
      }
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

// ==================== BOTONES CÁMARA (1 TOQUE) / GALERÍA (MANTENER 0,6s) ====================
function configurarBotonesCamaraConHold() {
  const btns = document.querySelectorAll(".btn-cam-direct[data-vista]");
  btns.forEach(btn => {
    const vista = btn.getAttribute("data-vista");
    let holdTimer = null;
    let holdDisparado = false;
    let punteroActivo = false;

    const limpiar = () => {
      punteroActivo = false;
      clearTimeout(holdTimer);
      holdTimer = null;
      btn.classList.remove("holding");
    };

    btn.addEventListener("pointerdown", e => {
      if (e.button === 2) return;
      punteroActivo = true;
      holdDisparado = false;
      btn.classList.add("holding");

      holdTimer = setTimeout(() => {
        if (!punteroActivo) return;
        holdDisparado = true;
        btn.classList.remove("holding");
        vibrarCorto(35);
        APP_DATA.targetCardIdInput = null;
        APP_DATA.proximaFotoEsExtra = false;
        abrirGaleriaUnaVista(vista);
      }, 600);
    });

    btn.addEventListener("pointerup", e => {
      if (e.button === 2) return;
      const fueHold = holdDisparado;
      const estabaActivo = punteroActivo;
      limpiar();
      if (estabaActivo && !fueHold) {
        APP_DATA.targetCardIdInput = null;
        APP_DATA.proximaFotoEsExtra = false;
        dispararBotonVistaToqueCorto(vista);
      }
    });

    btn.addEventListener("pointerleave", limpiar);
    btn.addEventListener("pointercancel", limpiar);

    btn.addEventListener("contextmenu", e => {
      e.preventDefault();
      limpiar();
      APP_DATA.targetCardIdInput = null;
      APP_DATA.proximaFotoEsExtra = false;
      abrirGaleriaUnaVista(vista);
    });
  });
}

function dispararBotonVistaToqueCorto(vista) {
  if (vista === "Potencia") {
    const card = obtenerTarjetaActiva();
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

function abrirGaleriaUnaVista(vista) {
  APP_DATA.vistaPendienteInput = vista;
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
  const inp = document.getElementById("paqueteInput");
  if (inp) inp.click();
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
      fileSize: blob.size
    };
    await procesarListaDeArchivos([fileFake], "ARCHIVO_VISTA", vista, [exifOverride]);
  } catch (err) {
    mostrarToast("Error leyendo foto de galería: " + (err.message || err));
  }
};

// ==================== MINI-PANEL UNIFICADO (+ AÑADIR EN CAJA / AÑADIR OTRA VISTA) ====================
function siguienteVistaFaltanteDeCard(card) {
  if (!card) return "Cerrada";
  const orden = card.tipo === "CTO"
    ? ["Cerrada", "Abierta", "Potencia", "Panorámica"]
    : ["Cerrada", "Abierta", "Panorámica"];
  const tiene = v => card.fotos.some(f => f.vista === v || (v === "Potencia" && f.usarParaPotencia));
  return orden.find(v => !tiene(v)) || "Cerrada";
}

function abrirModalAddFotoEnCaja(cardId) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  APP_DATA.activeCardId = cardId;
  APP_DATA.addFotoCtx = { mode: "CARD", cardId };
  document.getElementById("tituloAddFotoModal").textContent = `➕ Añadir a ${formatearTituloElemento(card.tipo, card.codigo)}`;
  document.getElementById("subtituloAddFotoModal").textContent = "En Galería puedes seleccionar 1 o varias fotos a la vez:";
  document.getElementById("addFotoModal").style.display = "flex";
}

function anadirOtraFotoMismaVista(cardId, vista) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  APP_DATA.activeCardId = cardId;
  APP_DATA.addFotoCtx = { mode: "EXTRA_VISTA", cardId, vista };
  document.getElementById("tituloAddFotoModal").textContent = `➕ Añadir otra ${vista}`;
  document.getElementById("subtituloAddFotoModal").textContent = `Para ${formatearTituloElemento(card.tipo, card.codigo)}:`;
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

  if (ctx.mode === "EXTRA_VISTA") {
    APP_DATA.proximaFotoEsExtra = true;
    APP_DATA.vistaPendienteInput = ctx.vista;
    if (origen === "CAMARA") {
      document.getElementById("camInput")?.click();
    } else {
      abrirGaleriaUnaVista(ctx.vista);
    }
    return;
  }

  APP_DATA.proximaFotoEsExtra = false;
  if (origen === "CAMARA") {
    APP_DATA.vistaPendienteInput = siguienteVistaFaltanteDeCard(card);
    document.getElementById("camInput")?.click();
  } else {
    document.getElementById("cardGalMultiInput")?.click();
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
  APP_DATA.vistaPendienteInput = "Potencia";
  if (opcion === "HACER_FOTO") {
    document.getElementById("camInput")?.click();
  } else {
    abrirGaleriaUnaVista("Potencia");
  }
}

// ==================== CERRAR CAJA INDIVIDUAL CON CONFIRMACIÓN ====================
function pedirConfirmacionCerrarCaja(cardId) {
  cerrarFlotantes();
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  APP_DATA.cardPendienteCerrarId = cardId;
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const nFotos = card.fotos.filter(f => !f.cargando).length;

  const titEl = document.getElementById("tituloConfirmarCerrarCaja");
  const txtEl = document.getElementById("textoConfirmarCerrarCaja");
  if (titEl) titEl.textContent = `¿Cerrar ${titulo}?`;
  if (txtEl) {
    txtEl.textContent = nFotos > 0
      ? `Se quitará esta caja de Captura con sus ${nFotos} foto(s) pendiente(s) (se guarda copia en Copias). Tus fotos de Drive no se tocan.`
      : `Se quitará esta caja de Captura. Tus fotos de Drive no se tocan.`;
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

  if (APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === cid) {
    APP_DATA.modoCompletar = null;
    const bComp = document.getElementById("bannerCompletandoCaja");
    const tComp = document.getElementById("tiraFotosDriveCompletar");
    if (bComp) bComp.style.display = "none";
    if (tComp) tComp.style.display = "none";
  }

  APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== cid);
  if (APP_DATA.activeCardId === cid) {
    APP_DATA.activeCardId = APP_DATA.cards[0]?.id || null;
  }

  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast("Caja cerrada (guardada en Copias)");
}

// ==================== CREACIÓN DE TARJETAS, ANTI-DUPLICADOS E INSERCIÓN INSTANTÁNEA ====================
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
    dxfAsignado: Boolean(opts.dxfAsignado),
    separadaManual: Boolean(opts.separadaManual),
    relecturaForzada: false,
    candidatosCercanos: [],
    alertas: [],
    fotos: []
  };
}

function obtenerTarjetaActiva() {
  if (APP_DATA.modoCompletar) {
    const c = APP_DATA.cards.find(x => x.id === APP_DATA.modoCompletar.cardId);
    if (c) return c;
  }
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

function esFotoDuplicadaEnSesion(fotoNueva, excluirId) {
  for (const c of APP_DATA.cards) {
    for (const f of c.fotos) {
      if (f.id === excluirId || f.cargando) continue;
      if (
        fotoNueva.fileName &&
        f.fileName === fotoNueva.fileName &&
        fotoNueva.fileSize > 0 &&
        f.fileSize === fotoNueva.fileSize &&
        Math.abs((f.dateMs || 0) - (fotoNueva.dateMs || 0)) <= 2000
      ) {
        return true;
      }
      if (fotoNueva.dHash && f.dHash && typeof distanciaHammingHex === "function") {
        if (distanciaHammingHex(fotoNueva.dHash, f.dHash) <= 3) {
          return true;
        }
      }
    }
  }
  return false;
}

async function archivosSeleccionados(event, origen) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;
  await procesarListaDeArchivos(files, origen, APP_DATA.vistaPendienteInput || "Cerrada", null);
}

async function procesarListaDeArchivos(files, origen, vistaFija, exifOverrides) {
  const esExtra = APP_DATA.proximaFotoEsExtra;
  const targetCardId = APP_DATA.targetCardIdInput;
  APP_DATA.proximaFotoEsExtra = false;
  APP_DATA.targetCardIdInput = null;

  const esPaqueteLibre = origen === "PAQUETE" && !APP_DATA.modoCompletar && !targetCardId;
  const esMultiEnCaja = origen === "CARD_MULTI" && Boolean(targetCardId);
  const ancladaCardId = APP_DATA.modoCompletar
    ? APP_DATA.modoCompletar.cardId
    : (targetCardId || null);

  let cardAterrizaje = null;
  if (ancladaCardId) {
    cardAterrizaje = APP_DATA.cards.find(c => c.id === ancladaCardId) || null;
  }
  if (!cardAterrizaje && !esPaqueteLibre) {
    cardAterrizaje = obtenerTarjetaActiva();
  }
  if (!cardAterrizaje) {
    cardAterrizaje = crearTarjetaNueva({});
    APP_DATA.cards.push(cardAterrizaje);
  }
  APP_DATA.activeCardId = cardAterrizaje.id;

  const vistasLibresIniciales = () => {
    const orden = cardAterrizaje.tipo === "CTO"
      ? ["Cerrada", "Abierta", "Potencia", "Panorámica"]
      : ["Cerrada", "Abierta", "Panorámica"];
    const usadas = new Set(cardAterrizaje.fotos.map(x => x.vista));
    return orden.filter(v => !usadas.has(v));
  };
  const libres = vistasLibresIniciales();
  const cicloDefault = ["Cerrada", "Abierta", "Potencia", "Panorámica"];

  const placeholders = files.map((file, idx) => {
    let vistaIni = vistaFija;
    if (esPaqueteLibre) vistaIni = cicloDefault[idx % cicloDefault.length];
    else if (esMultiEnCaja) vistaIni = libres[idx] || cicloDefault[idx % cicloDefault.length];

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
      lat: null,
      lng: null,
      dateMs: file.lastModified || Date.now(),
      hasExifDate: false,
      fileName: file.name || "",
      fileSize: file.size || 0,
      dHash: "",
      esBorrosa: false,
      ocrEstado: "pendiente",
      ocrCodigo: null,
      ocrTipo: null,
      ocrRawDescartado: "",
      ocrErrorDetalle: "",
      ocrMotor: "",
      ocrBase64Temp: null
    };
    cardAterrizaje.fotos.push(fotoObj);
    return { file, fotoObj, exifOverride: exifOverrides && exifOverrides[idx] };
  });

  const hint = document.getElementById("ocrStatusHint");
  if (hint) hint.textContent = `⏳ Preparando 1/${files.length}...`;
  renderTarjetas();
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  const fotosListas = [];
  let duplicadasOmitidas = 0;

  for (let i = 0; i < placeholders.length; i++) {
    const { file, fotoObj, exifOverride } = placeholders[i];
    if (hint) hint.textContent = `⏳ Preparando ${i + 1}/${placeholders.length}...`;

    try {
      const exif = exifOverride || await leerExifFoto(file);
      if (origen === "CAMARA" && exif.lat === null && FTTH_STATE.gpsLive.ok) {
        exif.lat = FTTH_STATE.gpsLive.lat;
        exif.lng = FTTH_STATE.gpsLive.lng;
      }

      const compDrive = await comprimirImagen(file, 1280, 0.72, false);

      fotoObj.fileName = exif.fileName || fotoObj.fileName;
      fotoObj.fileSize = exif.fileSize || file.size || 0;
      fotoObj.dateMs = exif.dateMs;
      fotoObj.dHash = compDrive.dHash || "";

      if (esFotoDuplicadaEnSesion(fotoObj, fotoObj.id)) {
        duplicadasOmitidas++;
        const locDup = buscarFotoEnTarjetas(fotoObj.id);
        if (locDup) locDup.card.fotos = locDup.card.fotos.filter(x => x.id !== fotoObj.id);
        renderTarjetas();
        continue;
      }

      const compOcr = await comprimirImagen(file, 720, 0.68, true);

      const blobId = generarUid("blob");
      await idbSet("blobs", blobId, compDrive.blob);
      asegurarBlobUrl(blobId, compDrive.blob);

      fotoObj.blobId = blobId;
      fotoObj.lat = exif.lat;
      fotoObj.lng = exif.lng;
      fotoObj.hasExifDate = Boolean(exif.hasExifDate);
      fotoObj.esBorrosa = compDrive.blurScore < 35;
      fotoObj.ocrBase64Temp = compOcr.base64;
      fotoObj.cargando = false;

      if (!esPaqueteLibre && !ancladaCardId) {
        reubicarFotoSueltaPorGpsYHora(cardAterrizaje, fotoObj);
      } else {
        completarGpsYPuebloDeCard(cardAterrizaje, fotoObj);
        evaluarCruceDxfDeTarjeta(cardAterrizaje);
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
    mostrarToast(`⚠️ ${duplicadasOmitidas} foto(s) duplicada(s) omitida(s) (ya estaban cargadas)`, 3600);
  }

  if (esPaqueteLibre && fotosListas.length > 0) {
    repartirPaquetePorGpsYHora(cardAterrizaje, fotosListas);
  }

  APP_DATA.cards = APP_DATA.cards.filter(c =>
    c.fotos.length > 0 ||
    (APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === c.id)
  );
  APP_DATA.cards.forEach(c => evaluarCruceDxfDeTarjeta(c));

  await guardarSnapshotHistorial();
  await guardarSesionYRender();

  if (fotosListas.length > 0) {
    const jobs = fotosListas.map(f => ({
      fotoId: f.id,
      origen,
      esPaquete: esPaqueteLibre || esMultiEnCaja
    }));
    encolarFotosParaOcr(jobs);
  } else if (hint) {
    hint.textContent = "OCR listo";
  }
}

function completarGpsYPuebloDeCard(card, fotoObj) {
  if (!card || !fotoObj || fotoObj.lat === null || fotoObj.lng === null) return;
  if (card.lat === null) {
    card.lat = fotoObj.lat;
    card.lng = fotoObj.lng;
  }
  if (!card.pueblo) {
    const match = buscarPuebloYCercanosPorGps(fotoObj.lat, fotoObj.lng);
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
  if (!esOtraCaja && fotoObj.hasExifDate && ref.hasExifDate && Math.abs(fotoObj.dateMs - ref.dateMs) > 4 * 60000) {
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

function repartirPaquetePorGpsYHora(cardContenedor, fotosLote) {
  const loteIds = new Set(fotosLote.map(f => f.id));
  cardContenedor.fotos = cardContenedor.fotos.filter(f => !loteIds.has(f.id));
  if (cardContenedor.fotos.length === 0) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== cardContenedor.id);
  }

  const ordenadas = [...fotosLote];
  const tienenExifReal = ordenadas.some(x => x.hasExifDate);
  if (tienenExifReal) {
    ordenadas.sort((a, b) => {
      if (a.hasExifDate && b.hasExifDate) return (a.dateMs || 0) - (b.dateMs || 0);
      if (a.hasExifDate) return -1;
      if (b.hasExifDate) return 1;
      return (a.fileName || "").localeCompare(b.fileName || "", undefined, { numeric: true });
    });
  } else {
    ordenadas.sort((a, b) => (a.fileName || "").localeCompare(b.fileName || "", undefined, { numeric: true }));
  }

  const encajaEn = (card, f) => {
    const ref = card.fotos[card.fotos.length - 1];
    if (!ref) return true;
    const ambosGps = f.lat !== null && ref.lat !== null;
    const ambosExif = f.hasExifDate && ref.hasExifDate;
    if (ambosGps && distanciaMetros(f.lat, f.lng, ref.lat, ref.lng) > 25) return false;
    if (ambosExif && Math.abs(f.dateMs - ref.dateMs) > 4 * 60000) return false;
    if (!ambosGps && !ambosExif && !card._esDeEsteLote) return false;
    return true;
  };

  for (const f of ordenadas) {
    let dest = null;
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const c = APP_DATA.cards[i];
      if (c.bloqueadaCompletar || c.separadaManual) continue;
      if (encajaEn(c, f)) { dest = c; break; }
    }
    if (!dest) {
      dest = crearTarjetaNueva({ lat: f.lat, lng: f.lng });
      dest._esDeEsteLote = true;
      APP_DATA.cards.push(dest);
    }
    dest.fotos.push(f);
    completarGpsYPuebloDeCard(dest, f);
  }

  APP_DATA.cards.forEach(c => { delete c._esDeEsteLote; });
  if (APP_DATA.cards.length > 0) APP_DATA.activeCardId = APP_DATA.cards[APP_DATA.cards.length - 1].id;
}

// ==================== MOTOR OCR SECUENCIAL (ML KIT OFFLINE + GEMINI 3.5 FLASH LITE x4) ====================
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
  let ultimoTiempoMs = 0;
  let huboRateLimit = false;

  while (APP_DATA.ocrQueue.length > 0) {
    const jobsTanda = APP_DATA.ocrQueue.splice(0, APP_DATA.ocrQueue.length);
    const paraGemini = [];

    // FASE 1: ML Kit offline instantáneo en APK (<100 ms)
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

        // Regla APK: si ML Kit ya leyó código válido y la vista está definida, NO llamar a Gemini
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

    // FASE 2: Lotes secuenciales de hasta 4 fotos a gemini-3.5-flash-lite (concurrencia = 1, pausa ~1.1 s entre lotes)
    const BATCH_SIZE = 4;
    const totalLotes = Math.ceil(paraGemini.length / BATCH_SIZE);

    for (let b = 0; b < paraGemini.length; b += BATCH_SIZE) {
      if (b > 0) {
        if (hint) hint.textContent = `⏳ Preparando siguiente lote...`;
        await new Promise(r => setTimeout(r, 1100));
      }

      const lote = paraGemini.slice(b, b + BATCH_SIZE);
      const numLote = Math.floor(b / BATCH_SIZE) + 1;
      if (hint) {
        hint.textContent = totalLotes > 1
          ? `⚡ Leyendo lote ${numLote}/${totalLotes} (${lote.length} fotos)...`
          : `⚡ Leyendo ${lote.length} foto(s)...`;
      }

      const payload = lote.length === 1
        ? { action: "ocrDigitos", base64: lote[0].b64 }
        : { action: "ocrDigitos", imagenes: lote.map(x => ({ id: x.foto.id, base64: x.b64 })) };

      let res = null;
      let errMsg = "";

      try {
        res = await apiPost(payload, 28000);
        if (!res || !res.ok) {
          errMsg = (res && (res.errorDetalle || res.error)) || "Error leyendo con Gemini";
        }
      } catch (err) {
        errMsg = err.message || "Error de red";
      }

      if (res && res.ok) {
        if (res.elapsedMs) ultimoTiempoMs = res.elapsedMs;
        const resultados = Array.isArray(res.resultados)
          ? res.resultados
          : [{ id: lote[0].foto.id, info: res.info, vista: res.vista, rawDescartado: res.rawDescartado }];

        lote.forEach((item, idx) => {
          const r = resultados.find(x => x.id === item.foto.id) || resultados[idx] || {};
          const f = item.foto;

          if (r.vista && (!f.vistaFijadaManual || item.job.forzarIA)) {
            f.vista = r.vista;
          }

          if (!item.yaTieneMl) {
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
          ? "Límite temporal API (15 RPM). Espera unos segundos y pulsa Releer."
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
          mostrarToast(es429 ? "⏳ " + msgFinal : "Error OCR: " + msgFinal, 4500);
        }

        if (es429) {
          huboRateLimit = true;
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
  if (hint) {
    if (huboRateLimit) {
      hint.textContent = "⏳ Límite API (reintentar en breve)";
    } else if (ultimoTiempoMs > 0) {
      hint.textContent = `OCR listo (${(ultimoTiempoMs / 1000).toFixed(1)}s)`;
    } else {
      hint.textContent = "OCR listo";
    }
  }

  programarPrecheckDuplicadosDrive(250);
}

// ==================== CONSOLIDACIÓN POST-OCR Y FUSIÓN AUTOMÁTICA ====================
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
      base.separadaManual = false;

      base.fotos.push(...otra.fotos);
      if (APP_DATA.activeCardId === otra.id) APP_DATA.activeCardId = base.id;
      if (APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === otra.id) {
        APP_DATA.modoCompletar.cardId = base.id;
      }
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

  // PASO 0: Relectura forzada ("🔄 Releer"): separar cajas mezcladas por código OCR + GPS (>25 m) + hora EXIF (>4 min)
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
            return -1;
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
          if (hayCompTime && minTime > 4 * 60000) return -1;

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
              lng: f.lng,
              pueblo: f.lat === null ? card.pueblo : "",
              provincia: f.lat === null ? card.provincia : ""
            });
            subCards.push(mejorSc);
          }
          mejorSc.fotos.push(f);
          completarGpsYPuebloDeCard(mejorSc, f);
        }

        if (subCards.length > 0) {
          subCards[0].id = card.id;
          subCards.forEach(sc => {
            if (!sc.pueblo && card.pueblo) {
              sc.pueblo = card.pueblo;
              sc.provincia = card.provincia;
              sc.prefijoRA = obtenerPrefijoDePueblo(card.pueblo);
            }
            recalcularIdentidadYAlertasTarjeta(sc);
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

  // PASO 1: Partir tarjetas con 2+ códigos OCR distintos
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

    const codigosUnicos = Array.from(new Set(card.fotos.map(f => f.ocrCodigo).filter(Boolean)));
    if (codigosUnicos.length <= 1) {
      trasSeparar.push(card);
      continue;
    }

    const anclas = [];
    card.fotos.forEach((f, idx) => {
      if (f.ocrCodigo) anclas.push({ idx, codigo: f.ocrCodigo, foto: f });
    });

    const grupos = new Map();
    const getGrupo = cod => {
      if (!grupos.has(cod)) grupos.set(cod, []);
      return grupos.get(cod);
    };

    card.fotos.forEach((f, idx) => {
      if (f.ocrCodigo) { getGrupo(f.ocrCodigo).push(f); return; }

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
            if (diff <= 4 * 60000 && diff < mejorT) { mejorT = diff; mejor = a; }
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
        pueblo: card.pueblo,
        provincia: card.provincia,
        lat: fGps ? fGps.lat : card.lat,
        lng: fGps ? fGps.lng : card.lng
      });
      nueva.fotos = fotosGrupo;
      if (primera) { nueva.id = card.id; primera = false; }
      trasSeparar.push(nueva);
    });
  }
  APP_DATA.cards = trasSeparar.filter(c => c.fotos.length > 0 || c.bloqueadaCompletar || c.id === APP_DATA.activeCardId);

  // PASO 2: Recoger fotos huérfanas en tarjetas "Sin código" si coinciden en <=25 m o <=4 min con tarjeta confirmada
  const confirmadas = APP_DATA.cards.filter(c => Boolean(c.codigo) && !c.separadaManual);
  if (confirmadas.length > 0) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const card = APP_DATA.cards[i];
      if (card.codigo || card.separadaManual || card.bloqueadaCompletar) continue;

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
            const okTiempo = diffT !== null && diffT <= 4 * 60000;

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
      if (card.fotos.length === 0) APP_DATA.cards.splice(i, 1);
    }
  }

  // PASO 3: Fusionar tarjetas con el mismo código real NO VACÍO
  fusionarTarjetasDuplicadasSiCorresponde(null);

  if (APP_DATA.modoCompletar) {
    const idxComp = APP_DATA.cards.findIndex(c => c.id === APP_DATA.modoCompletar.cardId);
    if (idxComp > 0) {
      const [compCard] = APP_DATA.cards.splice(idxComp, 1);
      APP_DATA.cards.unshift(compCard);
    }
  }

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

function obtenerCodigoPorVista(card, vistaObjetivo) {
  const f = card.fotos.find(x => x.vista === vistaObjetivo && x.ocrCodigo);
  return f ? f.ocrCodigo : null;
}

function recalcularIdentidadYAlertasTarjeta(card) {
  const fCerrada = card.fotos.find(f => f.vista === "Cerrada" && f.ocrCodigo);
  const fAbierta = card.fotos.find(f => f.vista === "Abierta" && f.ocrCodigo);
  const fCualquiera = card.fotos.find(f => f.ocrCodigo);

  const ganadora = fCerrada || fAbierta || fCualquiera;

  if (ganadora && !card.editadoManual && !card.bloqueadaCompletar) {
    const info = normalizarCodigoStrict(ganadora.ocrCodigo);
    if (info) {
      card.tipo = info.tipo;
      card.numNodo = info.numNodo;
      card.numCaja = info.numCaja;
      if (info.prefijo) card.prefijoRA = info.prefijo;
      card.codigo = info.codigo;
    }
  }

  evaluarCruceDxfDeTarjeta(card);
}

function evaluarCruceDxfDeTarjeta(card) {
  const alertas = [];
  card.candidatosCercanos = [];

  const codCer = obtenerCodigoPorVista(card, "Cerrada");
  const codAbi = obtenerCodigoPorVista(card, "Abierta");
  if (codCer && codAbi && codCer !== codAbi) {
    alertas.push(`Fotos mezcladas: Cerrada es la ${codCer} y Abierta es la ${codAbi}.`);
  }

  const desc = card.fotos.filter(f => f.ocrRawDescartado).map(f => `"${f.ocrRawDescartado}"`);
  if (desc.length > 0) {
    alertas.push(`Texto descartado (otra operadora o formato no válido): ${desc.join(", ")}.`);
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
            ? ` Aquí el plano marca ${textoConArticuloElemento(masCerc.tipo, masCerc.codigo)}.`
            : "";
          alertas.push(`${elemActualCap} no está en el plano de ${card.pueblo}.${suf}`);
        } else {
          const distAlLeido = distanciaMetros(lat, lng, ptLeido.lat, ptLeido.lng);
          if (distAlLeido > 80) {
            const masCerc = cercanos40[0];
            const suf = masCerc
              ? ` Aquí debería estar ${textoConArticuloElemento(masCerc.tipo, masCerc.codigo)} (a ${formatearDistanciaHumana(masCerc.dist)}).`
              : "";
            alertas.push(`Según plano ${elemActual} está a ${formatearDistanciaHumana(distAlLeido)} de aquí.${suf}`);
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

function leerTarjetaConIA(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card || !card.fotos.length) return;
  if (!navigator.onLine) {
    mostrarToast("Sin internet para releer con Gemini");
    return;
  }

  if (!card.bloqueadaCompletar) {
    card._codigoPrevioReleer = card.codigo || "";
    card.codigo = "";
    card.editadoManual = false;
    card.separadaManual = false;
    card.dxfAsignado = false;
    card.relecturaForzada = true;
    card.fotos.forEach(f => {
      f.ancladaEnCardId = null;
      f.vistaFijadaManual = false;
      f.ocrCodigo = null;
      f.ocrTipo = null;
      f.ocrRawDescartado = "";
      f.ocrErrorDetalle = "";
    });
  }

  const jobs = card.fotos
    .filter(f => !f.cargando)
    .map(f => ({
      fotoId: f.id,
      origen: "MANUAL_IA",
      forzarIA: true,
      esPaquete: card.fotos.length > 1
    }));
  encolarFotosParaOcr(jobs);
  mostrarToast(`Releyendo ${jobs.length} foto(s) con Gemini...`);
}

function mostrarDetalleOcrFoto(cardId, fotoId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!foto) return;
  if (foto.ocrEstado === "descartado") {
    mostrarToast(`Descartado: ${foto.ocrRawDescartado || "formato inválido"}`, 4000);
  } else if (foto.ocrEstado === "error") {
    mostrarToast(foto.ocrErrorDetalle || "Error leyendo con Gemini", 5000);
  }
}

function aplicarCodigoDesdeBadgeOcr(cardId, fotoId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto || !foto.ocrCodigo) return;

  if (card.bloqueadaCompletar) {
    mostrarToast("Estás completando un elemento de la lista. Usa «Separar» si esta foto es de otra caja.", 3500);
    return;
  }

  const info = normalizarCodigoStrict(foto.ocrCodigo);
  if (!info) return;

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
  mostrarToast(`Código cambiado a ${formatearCodigoVisible(info.tipo, info.codigo)}`);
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

// ==================== RENDERIZADO DE CAPTURA ====================
function actualizarEstadoBotonesSuperiores() {
  const card = obtenerTarjetaActiva();
  const vistasHechas = new Set();

  if (card) {
    card.fotos.forEach(f => {
      if (f.cargando) return;
      vistasHechas.add(f.vista);
      if (f.usarParaPotencia) vistasHechas.add("Potencia");
    });
  }
  if (APP_DATA.modoCompletar && APP_DATA.modoCompletar.fotosDrive) {
    APP_DATA.modoCompletar.fotosDrive.forEach(fd => {
      const v = normTexto(fd.vista || fd.nombre);
      if (v.includes("abierta")) vistasHechas.add("Abierta");
      if (v.includes("cerrada")) vistasHechas.add("Cerrada");
      if (v.includes("potencia")) vistasHechas.add("Potencia");
      if (v.includes("panoramica")) vistasHechas.add("Panorámica");
    });
  }

  ["Abierta", "Cerrada", "Potencia", "Panorámica"].forEach(v => {
    const btn = document.getElementById("btnTop_" + v);
    const sub = document.getElementById("subTop_" + v);
    if (!btn) return;
    const ok = vistasHechas.has(v);
    btn.classList.toggle("loaded", ok);
    if (sub) sub.textContent = ok ? "✓ Lista" : "";
  });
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
  if (!cont) return;

  const totalFotos = APP_DATA.cards.reduce((acc, c) => acc + c.fotos.filter(f => !f.cargando).length, 0);
  if (btnSubir) {
    btnSubir.style.display = totalFotos > 0 ? "block" : "none";
    btnSubir.textContent = `✅ Subir ${totalFotos} foto(s) a Google Drive`;
  }
  if (btnRest) btnRest.style.display = APP_DATA.cards.length > 0 ? "inline-flex" : "none";

  const sinPuebloCount = APP_DATA.cards.filter(c => !c.pueblo && c.fotos.length > 0).length;
  if (bannerMasivo) {
    bannerMasivo.style.display = sinPuebloCount >= 2 ? "flex" : "none";
  }

  actualizarEstadoBotonesSuperiores();

  if (APP_DATA.cards.length === 0) {
    cont.innerHTML = "";
    return;
  }

  const activa = obtenerTarjetaActiva();
  cont.innerHTML = "";

  APP_DATA.cards.forEach(card => {
    const esActiva = activa && activa.id === card.id;
    const esCompletando = Boolean(APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === card.id);
    const el = document.createElement("div");
    el.id = `cardDom_${card.id}`;
    el.className = "element-card" +
      (esCompletando ? " completing-card" : (esActiva && APP_DATA.cards.length > 1 ? " active-card" : ""));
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

    let badgeSeleccionHtml = "";
    if (esCompletando) {
      badgeSeleccionHtml = `<div class="active-card-badge completing">📌 Completando elemento seleccionado del Listado</div>`;
    } else if (esActiva && APP_DATA.cards.length > 1) {
      badgeSeleccionHtml = `<div class="active-card-badge">● Seleccionada · Las fotos de los botones de arriba van aquí</div>`;
    }

    let html = `
      ${badgeSeleccionHtml}
      <div class="element-header">
        <button type="button" id="titleBtn_${card.id}" class="element-title-btn ${ruletaOpen ? "open" : ""}" onclick="event.stopPropagation(); toggleRuletaCodigo('${card.id}')">
          ${construirHtmlTituloBotonCard(card)}
        </button>

        <div class="flex items-center gap-1.5 relative">
          <button type="button" class="btn-ia-mini" onclick="event.stopPropagation(); leerTarjetaConIA('${card.id}')" title="Releer con Gemini y separar si hay cajas mezcladas">🔄 Releer</button>
          <button type="button" class="${clasePueblo}" onclick="abrirMenuPueblo(event, '${menuPuebloId}', 'CARD:${card.id}')">${escapeHtml(estadoPueblo)} ▾</button>
          <button type="button" class="btn-close-card" onclick="event.stopPropagation(); pedirConfirmacionCerrarCaja('${card.id}')" title="Cerrar esta caja">✕</button>
          <div id="${menuPuebloId}" class="custom-dd-menu" onclick="event.stopPropagation()"></div>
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
            <div>⚠️ Estás completando <b>${escapeHtml(elemObj)}</b>, pero esta foto parece de <b>${escapeHtml(elemFoto)}</b>.</div>
            <div class="mt-2">
              <button type="button" class="small-btn !py-1 !text-[11px] !bg-red-500/25 !border-red-400/50 !text-red-100" onclick="event.stopPropagation(); separarFotoANuevaTarjeta('${card.id}', '${fErr.id}')">✂️ Sacar foto a caja aparte</button>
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
          <div class="text-[10.5px] font-bold text-sky-300 mb-1.5">📍 Varias cajas cerca · ¿Cuál es?</div>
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
        <div class="flex items-center gap-2">
          <span class="text-[10.5px] text-zinc-500 font-mono">${card.fotos.length} foto(s)</span>
          <button type="button" class="btn-add-card" onclick="event.stopPropagation(); abrirModalAddFotoEnCaja('${card.id}')">➕ Añadir</button>
        </div>
      </div>
    `;

    const vistasDisp = card.tipo === "CTO" ? VISTAS_CTO : VISTAS_NO_CTO;
    const gridChipClass = card.tipo === "CTO" ? "view-chips-4" : "view-chips-3";

    html += `<div class="thumbs">`;
    if (card.fotos.length === 0) {
      html += `<div class="col-span-2 text-center text-[11px] text-zinc-500 py-3">Sin fotos todavía.</div>`;
    }

    card.fotos.forEach((f, idxFoto) => {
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
        badgeOcr = `<button type="button" class="ocr-badge clickable" title="Tocar para asignar este código a la caja" onclick="event.stopPropagation(); aplicarCodigoDesdeBadgeOcr('${card.id}', '${f.id}')">${escapeHtml(badgeTxt)}</button>`;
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
          <img src="${url}" onclick="event.stopPropagation(); abrirZoomDeTarjeta('${card.id}', ${idxFoto})" />
          <div class="${gridChipClass}">${chipsHtml}</div>
          ${potBtnHtml}
        </div>
      `;
    });
    html += `</div>`;

    el.innerHTML = html;
    cont.appendChild(el);
  });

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
  actualizarEstadoBotonesSuperiores();
}

function toggleRuletaCodigo(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  if (card.bloqueadaCompletar && APP_DATA.ruletaAbiertaCardId !== cardId) {
    APP_DATA.cardPendienteDesbloqueoId = cardId;
    const elemTxt = textoConArticuloElemento(card.tipo, card.codigo);
    document.getElementById("textoAvisoCambioCompletar").innerHTML =
      `Seleccionaste <b>${escapeHtml(elemTxt)}</b> (${escapeHtml(card.pueblo)}) desde el Listado.<br><br>Si cambias la numeración, estas fotos se subirán a otra caja y <b>no se modificará ${escapeHtml(elemTxt)}</b>.`;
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
  if (card) card.bloqueadaCompletar = false;

  if (APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === cid) {
    APP_DATA.modoCompletar = null;
    document.getElementById("bannerCompletandoCaja").style.display = "none";
    document.getElementById("tiraFotosDriveCompletar").style.display = "none";
  }
  APP_DATA.ruletaAbiertaCardId = cid;
  renderTarjetas();
}

function evaluarProgresoLocalTarjeta(card) {
  const tiene = v => card.fotos.some(f => !f.cargando && f.vista === v);
  const tienePot = tiene("Potencia") || card.fotos.some(f => !f.cargando && f.usarParaPotencia);
  if (card.tipo === "CTO") {
    const faltan = [];
    if (!tiene("Abierta")) faltan.push("Abi");
    if (!tiene("Cerrada")) faltan.push("Cer");
    if (!tienePot) faltan.push("Pot");
    if (!tiene("Panorámica")) faltan.push("Pan");
    if (faltan.length === 0) return { ok: true, texto: "✅ 4/4 vistas completas" };
    return { ok: false, texto: `Faltan: ${faltan.join(", ")}` };
  }
  const ok = tiene("Abierta") && (tiene("Cerrada") || tiene("Panorámica"));
  if (ok) return { ok: true, texto: "✅ Mínimo completo" };
  return { ok: false, texto: "Mínimo: Abierta + (Cerrada o Panor.)" };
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

function abrirZoomDeTarjeta(cardId, idxFoto) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  const listas = card.fotos.filter(f => !f.cargando);
  const fotoObj = card.fotos[idxFoto];
  const realIdx = Math.max(0, listas.indexOf(fotoObj));
  const titulo = formatearTituloElemento(card.tipo, card.codigo);
  const lista = listas.map(f => ({
    src: APP_DATA.blobUrls.get(f.blobId) || "",
    caption: `${titulo} · ${f.vista}${f.usarParaPotencia ? " con potencia" : ""}`
  }));
  abrirZoomLista(lista, realIdx);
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
  document.getElementById("subtituloFotosDriveModal").textContent = "Elige el destino para esta foto:";
  const grid = document.getElementById("gridFotosDriveModal");
  grid.className = "flex flex-col gap-2 mb-3";
  grid.innerHTML = "";

  otras.forEach(dest => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "small-btn justify-between !py-2.5 !px-3 w-full";
    b.innerHTML = `<span class="font-mono font-bold text-sky-300">${escapeHtml(formatearTituloElemento(dest.tipo, dest.codigo))}</span><span class="text-zinc-400 text-[11px]">${escapeHtml(dest.pueblo || "Sin pueblo")} · ${dest.fotos.length} foto(s)</span>`;
    b.onclick = () => {
      moverFotoLocalATarjeta(cardId, fotoId, dest.id);
      cerrarModalFotosDrive();
    };
    grid.appendChild(b);
  });

  const bNueva = document.createElement("button");
  bNueva.type = "button";
  bNueva.className = "small-btn justify-center !py-2.5 !bg-sky-600/30 !border-sky-400/40 !text-sky-200 w-full";
  bNueva.textContent = "➕ Crear caja nueva con esta foto";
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
  if (orig.fotos.length === 0 && !orig.bloqueadaCompletar) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== origId);
  } else {
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(dest);
  evitarVistasDuplicadasEnCto(dest);
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
  mostrarToast(`Foto movida a ${formatearTituloElemento(dest.tipo, dest.codigo)}`);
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

  if (orig.fotos.length === 0 && !orig.bloqueadaCompletar) {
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
  if (card.fotos.length === 0 && !(APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === card.id)) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== card.id);
  } else {
    recalcularIdentidadYAlertasTarjeta(card);
  }
  await guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

// ==================== SELECCIÓN DE PUEBLOS (CON FUSIÓN AUTOMÁTICA DE REPETIDAS) ====================
window.onPuebloSeleccionado = function (contexto, provincia, pueblo) {
  if (contexto === "ESTADO_RED") {
    APP_DATA.listado.pueblo = pueblo;
    APP_DATA.listado.provincia = provincia;
    APP_DATA.listado.nivel = "ROOT";
    APP_DATA.listado.nodoSeleccionado = null;
    APP_DATA.listado.tabNodo = null;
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
    mostrarToast(`Aplicado ${pueblo} a ${n} caja(s)`);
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

// ==================== PRE-COMPROBACIÓN SILENCIOSA DE DUPLICADOS (0 MS AL SUBIR) ====================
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

// ==================== SUBIDA A DRIVE (PUENTE NATIVO APK v4 + WEB/PC) ====================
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
      if (APP_DATA.modoCompletar && APP_DATA.modoCompletar.codigo === data.codigo) {
        cargarTiraFotosDriveCompletar();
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
    txt.innerHTML = `☁️ Subiendo en segundo plano (${pend} restante${pend === 1 ? "" : "s"})…`;
    if (btn) btn.style.display = "none";
  } else if (pend + fail > 0) {
    banner.style.display = "flex";
    txt.innerHTML = `📡 Cola pendiente sin red (<span id="numFotosOffline">${pend + fail}</span> fotos)`;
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

  listaEl.innerHTML = "";
  tarjetas.forEach(c => {
    const fotosListas = c.fotos.filter(f => !f.cargando);
    const box = document.createElement("div");
    box.className = "bg-zinc-950 border border-white/10 rounded-xl p-2.5";

    const puebloTxt = c.pueblo ? `📍 ${escapeHtml(c.pueblo)}` : `⚠️ SIN PUEBLO`;
    const codTxt = c.codigo ? escapeHtml(formatearTituloElemento(c.tipo, c.codigo)) : `⚠️ SIN CÓDIGO`;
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
            <div class="text-amber-200 font-semibold mb-1">⚠️ Ya existe en Drive: ${escapeHtml(dup.fileName)}</div>
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" id="dupSust_${f.id}" class="small-btn justify-center !py-1 !text-[10.5px] ${clsSust}" onclick="setModoDuplicadoSubida('${f.id}', 'sustituir')">Sustituir</button>
              <button type="button" id="dupMant_${f.id}" class="small-btn justify-center !py-1 !text-[10.5px] ${clsMant}" onclick="setModoDuplicadoSubida('${f.id}', 'mantener')">Mantener ambas (2)</button>
            </div>
          </div>
        `;
      }
    });

    box.innerHTML = inner;
    listaEl.appendChild(box);
  });

  if (faltanCodigo.length > 0 || faltanPueblo.length > 0) {
    const msgs = [];
    if (faltanCodigo.length > 0) msgs.push(`${faltanCodigo.length} caja(s) sin código`);
    if (faltanPueblo.length > 0) msgs.push(`${faltanPueblo.length} caja(s) sin pueblo`);
    avisoBloq.textContent = `⚠️ Falta completar: ${msgs.join(" y ")}.`;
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

    if (APP_DATA.modoCompletar && encoladas > 0 && APP_DATA.cards.every(c => c.id !== APP_DATA.modoCompletar.cardId)) {
      salirModoCompletar();
    }

    await guardarSesionYRender();
    sincronizarEstadoColaNativa();

    const msgEst = document.getElementById("msgEstado");
    if (msgEst) {
      msgEst.style.color = "#38bdf8";
      msgEst.textContent = `☁️ ${encoladas} foto(s) subiendo en segundo plano. Puedes bloquear el móvil o salir de la app.`;
    }
    mostrarToast(`☁️ Subiendo ${encoladas} foto(s) en segundo plano`);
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
      if (!blob) throw new Error("Imagen local no encontrada en IndexedDB.");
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

      if (!res || !res.ok) throw new Error(res?.error || "Error subiendo a Drive");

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

  if (APP_DATA.modoCompletar && subidasOk > 0 && APP_DATA.cards.every(c => c.id !== APP_DATA.modoCompletar.cardId)) {
    salirModoCompletar();
  }

  await guardarSesionYRender();
  if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
  if (FTTH_STATE.tabActual === "listado") renderListadoExcel();

  if (fallidas.length === 0) {
    if (msgEst) {
      msgEst.style.color = "#34d399";
      msgEst.textContent = `✅ ${subidasOk} foto(s) subidas correctamente a Google Drive.`;
    }
    mostrarToast(`✅ ${subidasOk} foto(s) subidas a Drive`);
  } else {
    if (msgEst) {
      msgEst.style.color = "#fbbf24";
      msgEst.textContent = `⚠️ ${subidasOk} subidas · ${fallidas.length} guardadas en cola offline.`;
    }
    mostrarToast(`📡 ${fallidas.length} foto(s) en cola offline`);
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
      mostrarToast("Reintentando cola en segundo plano...");
    } catch (_) {}
    return;
  }
  if (!APP_DATA.colaOffline.length) return;
  if (!navigator.onLine) {
    mostrarToast("Todavía sin conexión a internet");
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
  const num = document.getElementById("numFotosOffline");
  if (!banner) return;
  if (APP_DATA.colaOffline.length > 0) {
    banner.style.display = "flex";
    if (num) num.textContent = String(APP_DATA.colaOffline.length);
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
    const { _codigoPrevioReleer, _esDeEsteLote, ...cleanCard } = c;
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
  }
  APP_DATA.cards = saved.filter(c => c.fotos.length > 0);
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
    cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-4">Sin copias guardadas todavía.</div>`;
  } else {
    APP_DATA.historial.forEach(s => {
      const div = document.createElement("div");
      div.className = "bg-zinc-950 border border-white/10 rounded-xl p-2.5 flex justify-between items-center gap-2";
      const hora = new Date(s.ts).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
      div.innerHTML = `
        <div>
          <div class="font-mono font-bold text-sky-300 text-[12.5px]">${escapeHtml(s.resumen || "Sin código")}</div>
          <div class="text-[11px] text-zinc-400">${hora} · ${s.totalFotos} foto(s)</div>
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
  }
  APP_DATA.cards = clon.filter(c => c.fotos.length > 0);
  APP_DATA.activeCardId = APP_DATA.cards[0]?.id || null;
  document.getElementById("historialModal").style.display = "none";
  await guardarSesionYRender();
  mostrarToast("Lote recuperado de Copias");
}

function pedirConfirmacionRestaurarPagina() {
  document.getElementById("confirmarRestaurarModal").style.display = "flex";
}

async function ejecutarRestauracionPaginaConfirmada() {
  document.getElementById("confirmarRestaurarModal").style.display = "none";
  await guardarSnapshotHistorial();
  APP_DATA.cards = [];
  APP_DATA.activeCardId = null;
  salirModoCompletar();
  const msg = document.getElementById("msgEstado");
  if (msg) msg.textContent = "";
  await guardarSesionYRender();
  mostrarToast("Lote vaciado (guardado en Copias)");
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

// ==================== MODO COMPLETAR (FIJADO ARRIBA DEL TODO) ====================
window.iniciarCompletarElemento = async function (pueblo, codigo, tipo, lat, lng) {
  const info = normalizarCodigoStrict(codigo);
  const tipoFinal = tipo || (info ? info.tipo : "CTO");
  const provincia = obtenerProvinciaDePueblo(pueblo);

  APP_DATA.cards.forEach(c => { c.bloqueadaCompletar = false; });

  const idxExist = APP_DATA.cards.findIndex(c => c.pueblo === pueblo && c.codigo === codigo);
  let card;
  if (idxExist !== -1) {
    card = APP_DATA.cards.splice(idxExist, 1)[0];
    card.editadoManual = true;
    card.bloqueadaCompletar = true;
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
      bloqueadaCompletar: true
    });
  }

  APP_DATA.cards.unshift(card);
  APP_DATA.activeCardId = card.id;
  const est = typeof obtenerEstadoElementoEnDrive === "function" ? obtenerEstadoElementoEnDrive(pueblo, codigo) : null;

  APP_DATA.modoCompletar = {
    pueblo,
    provincia,
    codigo,
    tipo: tipoFinal,
    lat,
    lng,
    cardId: card.id,
    folderId: est ? est.folderId : "",
    folderUrl: est ? est.folderUrl : "",
    fotosDrive: []
  };

  document.getElementById("tituloGrandeCompletando").textContent = `${formatearTituloElemento(tipoFinal, codigo)} · ${pueblo}`;
  document.getElementById("bannerCompletandoCaja").style.display = "flex";
  cambiarTab("rafaga");
  window.scrollTo({ top: 0, behavior: "smooth" });
  await guardarSesionYRender();

  cargarTiraFotosDriveCompletar();
};

function salirModoCompletar() {
  if (APP_DATA.modoCompletar) {
    const c = APP_DATA.cards.find(x => x.id === APP_DATA.modoCompletar.cardId);
    if (c) {
      c.bloqueadaCompletar = false;
      if (c.fotos.length === 0) {
        APP_DATA.cards = APP_DATA.cards.filter(x => x.id !== c.id);
      }
    }
  }
  APP_DATA.modoCompletar = null;
  document.getElementById("bannerCompletandoCaja").style.display = "none";
  document.getElementById("tiraFotosDriveCompletar").style.display = "none";
  renderTarjetas();
}

async function cargarTiraFotosDriveCompletar() {
  const ctx = APP_DATA.modoCompletar;
  const box = document.getElementById("tiraFotosDriveCompletar");
  const scroll = document.getElementById("scrollFotosDriveCompletar");
  const link = document.getElementById("linkCarpetaDriveCompletar");
  if (!ctx || !ctx.folderId) {
    if (box) box.style.display = "none";
    return;
  }

  box.style.display = "block";
  if (link) {
    link.href = ctx.folderUrl || "#";
    link.style.display = ctx.folderUrl ? "inline" : "none";
  }
  scroll.innerHTML = `<div class="text-[11px] text-zinc-400 py-2">Cargando fotos de Drive...</div>`;

  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: ctx.folderId, codigo: ctx.codigo, soloMeta: "1" }, 18000);
    const fotos = (meta && meta.fotos) || [];
    ctx.fotosDrive = fotos;
    actualizarEstadoBotonesSuperiores();

    if (!fotos.length) {
      box.style.display = "none";
      return;
    }

    const codVis = formatearCodigoVisible(ctx.tipo, ctx.codigo);
    scroll.innerHTML = "";
    fotos.forEach((f, idx) => {
      const cardEl = document.createElement("div");
      cardEl.className = "drive-mini-card";
      const menuId = `drvStripDots_${f.fileId}`;
      cardEl.innerHTML = `
        <button type="button" class="dots-btn !w-[22px] !h-[22px] !text-[12px] !top-1.5 !right-1.5" onclick="event.stopPropagation(); toggleMenuDotsFoto('${menuId}')">⋮</button>
        <div id="${menuId}" class="dots-menu !w-[150px]" style="display:none;" onclick="event.stopPropagation()">
          <div onclick="abrirModalMoverFotoDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(f.vista)}', '${escapeJsAttr(ctx.pueblo)}', '${escapeJsAttr(ctx.codigo)}')">✏️ Renombrar / Mover</div>
          <div class="!text-red-400" onclick="eliminarFotoDeDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(ctx.pueblo)}', '${escapeJsAttr(ctx.codigo)}')">🗑️ Borrar de Drive</div>
        </div>
        <img id="drvStripImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(codVis)}', ${idx}, 'COMPLETAR')" />
        <div class="drive-mini-label">${escapeHtml(f.vista)}</div>
      `;
      scroll.appendChild(cardEl);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("drvStripImg_" + f.fileId));
  } catch (_) {
    scroll.innerHTML = `<div class="text-[11px] text-amber-300 py-2">No se pudieron cargar las fotos de Drive.</div>`;
  }
}

// ==================== CARGA PROGRESIVA DE MINIATURAS DE DRIVE ====================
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

// ==================== MODAL VER FOTOS DE DRIVE (DESDE MAPA) ====================
let _fotosDriveModalActuales = [];

window.abrirModalFotosDrive = async function (pueblo, codigo, tipo) {
  const modal = document.getElementById("fotosDriveModal");
  const titulo = document.getElementById("tituloFotosDriveModal");
  const sub = document.getElementById("subtituloFotosDriveModal");
  const grid = document.getElementById("gridFotosDriveModal");
  const acc = document.getElementById("accionesFotosDriveModal");

  const titVis = formatearTituloElemento(tipo, codigo);
  const codVis = formatearCodigoVisible(tipo, codigo);

  grid.className = "thumbs mb-3";
  titulo.textContent = `🖼️ ${titVis}`;
  sub.textContent = `${pueblo} · Cargando fotos de Drive...`;
  grid.innerHTML = "";
  acc.innerHTML = "";
  modal.style.display = "flex";

  let est = typeof obtenerEstadoElementoEnDrive === "function" ? obtenerEstadoElementoEnDrive(pueblo, codigo) : null;
  if (!est && typeof asegurarRegistroDriveParaMapa === "function") {
    await asegurarRegistroDriveParaMapa(pueblo);
    est = obtenerEstadoElementoEnDrive(pueblo, codigo);
  }

  if (!est || !est.folderId || !(est.archivos && est.archivos.length)) {
    sub.textContent = `${pueblo} · Todavía no hay fotos en Drive.`;
    acc.innerHTML = `<button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}')">📸 Hacer fotos</button>`;
    return;
  }

  sub.textContent = est.completo
    ? `${pueblo} · 🟢 Completo (${est.hechas}/${est.total})`
    : `${pueblo} · 🟠 Faltan: ${(est.faltan || []).join(", ")}`;

  acc.innerHTML = `
    ${est.folderUrl ? `<a href="${est.folderUrl}" target="_blank" class="small-btn">📂 Drive</a>` : ""}
    <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeJsAttr(pueblo)}', '${escapeJsAttr(codigo)}', '${escapeJsAttr(tipo)}')">📸 Completar</button>
  `;

  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: est.folderId, codigo, soloMeta: "1" }, 18000);
    const fotos = (meta && meta.fotos) || [];
    _fotosDriveModalActuales = fotos;

    fotos.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";
      card.innerHTML = `
        <img id="drvModalImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(codVis)}', ${idx}, 'MODAL')" />
        <div class="text-[11px] font-bold text-center text-sky-300 mt-1.5">${escapeHtml(f.vista)}</div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("drvModalImg_" + f.fileId));
  } catch (_) {
    sub.textContent = "Error leyendo fotos de Drive.";
  }
};

function cerrarModalFotosDrive() {
  document.getElementById("fotosDriveModal").style.display = "none";
}

function abrirZoomFotosDriveLista(codigoVisible, idx, origen) {
  let listaMeta = [];
  if (origen === "COMPLETAR" && APP_DATA.modoCompletar) listaMeta = APP_DATA.modoCompletar.fotosDrive || [];
  else if (origen === "MODAL") listaMeta = _fotosDriveModalActuales || [];
  else if (origen === "LISTADO") listaMeta = _fotosListadoExpandidoActuales || [];

  const lista = listaMeta
    .map(f => ({ src: APP_DATA.driveThumbUrls.get(f.fileId) || "", caption: `${codigoVisible} · ${f.vista}` }))
    .filter(x => x.src);
  if (lista.length) abrirZoomLista(lista, Math.min(idx, lista.length - 1));
}

// ==================== PESTAÑA 3: LISTADO v4.4 (BUSCADOR CON RANKING + NODO VERIFICADO) ====================
let _fotosListadoExpandidoActuales = [];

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

  if (forzarEscaneo) mostrarToast(`Actualizando ${pueblo} desde Drive...`);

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
      if (forzarEscaneo) mostrarToast("Listado actualizado desde Drive");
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

// Buscador permisivo con ranking de precisión (sin falsos positivos tipo "13" dentro de "0130"):
// 1º Exacto de código (1000+) -> 2º Empieza por nodo/prefijo (500-700) -> 3º Parciales con límite (100-350)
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
  // A) Empalme RA: "empalme vpla 2", "e vpla 2", "e-vpla-02", "vpla 2", "vpla02", "evpla2"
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

  // B) Empalme RD explícito: "empalme 13 1", "e 13 01", "e-13-01", "rd 13 1"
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

  // C) CTO / código dual: "cto 13 1", "13 01", "13-01", "13 145"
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

  // D) CTO compacto 4-5 dígitos exactos: "1301", "cto1301", "20145"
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

  // E) Nodo: "nodo 5", "nodo29", "n5", "n 05", "n-05"
  m = qSpace.match(/^(?:nodo|nodos|n)\s*(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) {
      intent.exactNodo = `N-${pad2(n1)}`;
      intent.nodeTarget = n1;
      return intent;
    }
  }

  // F) Tipo + nodo o prefijo: "cto 13", "empalme 13", "empalme vpla", "ra vpla"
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

  // G) Solo un número (ej: "13", "05", "145")
  if (/^\d{1,3}$/.test(qSpace)) {
    intent.singleNum = Number(qSpace);
    intent.singleNumStr = qSpace;
    if (intent.singleNum >= 1 && intent.singleNum <= 99) {
      intent.nodeTarget = intent.singleNum;
    }
    return intent;
  }

  // H) Prefijo suelto (ej: "vpla", "agui")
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

  // NIVEL 1: COINCIDENCIA EXACTA DE CÓDIGO (1000..1150)
  if (intent.qNorm === codNorm || intent.qNorm === visNorm) return 1150;
  if (intent.exactCto && fila.tipo === "CTO" && codUpper === intent.exactCto) return 1120;
  if (intent.exactNodo && fila.tipo === "NODO" && codUpper === intent.exactNodo) return 1120;
  if (intent.exactRa && fila.tipo === "EMPALME_RA" && codUpper === intent.exactRa) return 1120;
  if (intent.exactRd && fila.tipo === "EMPALME_RD" && codUpper === intent.exactRd) {
    return intent.strictTipo === "EMPALME_RD" ? 1120 : 1040;
  }

  if (intent.strictTipo && fila.tipo !== intent.strictTipo) {
    return 0;
  }

  // NIVEL 2: EMPIEZA POR EL NODO O PREFIJO BUSCADO (500..750)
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

    if (intent.qNorm.includes("-") && codNorm.startsWith(intent.qNorm)) {
      return 640;
    }
  }

  if (intent.exactCto || intent.exactRd || intent.exactRa) {
    return 0;
  }

  // NIVEL 3: COINCIDENCIAS PARCIALES SEGURAS (100..350)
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
  if (fila.tipo === "NODO") {
    numSegs.push(nPad, nSin);
  } else if (fila.tipo === "EMPALME_RA") {
    numSegs.push(cPad, cSin);
  } else {
    numSegs.push(nPad, nSin, cPad, cSin);
  }

  const wordTokens = [
    ...normTexto(fila.pueblo).split(/\s+/),
    ...(fila.completo ? ["completa", "completada", "completadas", "ok", "verde"] : ["pendiente", "pendientes", "falta", "faltan", "naranja"]),
    ...normTexto((fila.faltan || []).join(" ")).replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/)
  ].filter(Boolean);

  if (fila.tipo === "CTO") wordTokens.push("cto", "ctos", "caja", "cajas");
  else if (fila.tipo === "NODO") wordTokens.push("nodo", "nodos", "n");
  else if (fila.tipo === "EMPALME_RD") wordTokens.push("empalme", "empalmes", "emp", "rd", "e", "distribucion");
  else if (fila.tipo === "EMPALME_RA") {
    wordTokens.push("empalme", "empalmes", "emp", "ra", "e", "alimentacion", normTexto(fila.prefijo));
  }

  const todosEncajan = intent.tokens.every(tk => {
    if (/^\d+$/.test(tk)) {
      const tkPad = tk.length === 1 ? "0" + tk : tk;
      return numSegs.some(seg => seg === tk || seg === tkPad || (tk.length >= 2 && seg.startsWith(tk)));
    }
    return wordTokens.some(w => w === tk || w.startsWith(tk));
  });

  if (todosEncajan) return 160;
  return 0;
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
  APP_DATA.listado.tabNodo = null;
  renderListadoExcel();
}

function cambiarTabDentroNodo(tab) {
  if (APP_DATA.listado.tabNodo === tab) {
    APP_DATA.listado.tabNodo = null;
  } else {
    guardarPasoEnPilaNav();
    APP_DATA.listado.tabNodo = tab;
  }
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function crearElementoFilaListado(f, mostrarDistancia) {
  const wrap = document.createElement("div");
  wrap.className = "excel-row-wrap";

  const vPills = f.tipo === "CTO"
    ? `
      <span class="ev-pill ${f.vistas.Abierta ? "ok" : "miss"}">A</span>
      <span class="ev-pill ${f.vistas.Cerrada ? "ok" : "miss"}">C</span>
      <span class="ev-pill ${f.vistas.Potencia ? "ok" : "miss"}">Pt</span>
      <span class="ev-pill ${f.vistas["Panorámica"] ? "ok" : "miss"}">Pn</span>
    `
    : `
      <span class="ev-pill ${f.vistas.Abierta ? "ok" : "miss"}">A</span>
      <span class="ev-pill ${f.vistas.Cerrada ? "ok" : "miss"}">C</span>
      <span class="ev-pill ${f.vistas["Panorámica"] ? "ok" : "miss"}">Pn</span>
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
        ${vPills}
        <span class="text-[10px] text-zinc-500 font-mono ml-1">${f.hechas}/${f.total}</span>
      </div>
      <div class="text-right text-[11px] font-mono text-zinc-400">${escapeHtml(col3)}</div>
    </div>
  `;

  if (expandida) {
    const exp = document.createElement("div");
    exp.className = "excel-row-expanded";
    const faltanTxt = f.completo
      ? `<span class="text-emerald-400 font-semibold">✅ Completo (${f.numArchivos} foto(s) en Drive)</span>`
      : `<span class="text-amber-300 font-semibold">Faltan: ${escapeHtml(f.faltan.join(", "))}</span>`;

    const mapsLink = (f.lat !== null && f.lng !== null)
      ? `<a href="https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}" target="_blank" class="small-btn">📍 Ver en Maps</a>`
      : "";
    const driveLink = f.folderUrl
      ? `<a href="${f.folderUrl}" target="_blank" class="small-btn">📂 Drive</a>`
      : "";

    exp.innerHTML = `
      <div class="text-[11.5px] mb-2">${faltanTxt}</div>
      <div id="expFotos_${escapeHtml(f.codigo)}" class="thumbs mb-2.5"></div>
      <div class="flex flex-wrap gap-2">
        ${mapsLink}
        ${driveLink}
        <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="iniciarCompletarElemento('${escapeJsAttr(f.pueblo)}', '${escapeJsAttr(f.codigo)}', '${escapeJsAttr(f.tipo)}', ${f.lat}, ${f.lng})">📸 Completar / Ampliar</button>
      </div>
    `;
    wrap.appendChild(exp);
    setTimeout(() => cargarFotosFilaExpandida(f), 30);
  }

  return wrap;
}

function renderListadoExcel() {
  const cont = document.getElementById("contenedorListadoExcel");
  const resumenEl = document.getElementById("resumenGlobalListado");
  const headEl = document.getElementById("excelHeadRow");
  const filtrosBar = document.getElementById("filtrosCercanasBar");
  if (!cont) return;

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
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">Sin resultados para «${escapeHtml(APP_DATA.listado.busqueda)}» en ${escapeHtml(APP_DATA.listado.pueblo)}.</div>`;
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
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">Sin elementos con el filtro seleccionado.</div>`;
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
        <div class="elem-cat-meta">${listaNodos.length} nodo(s) · <span class="text-emerald-400">🟢 ${vN}</span> · <span class="text-amber-400">🟠 ${pN}</span></div>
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
      empty.textContent = "Sin empalmes R.A. con el filtro actual.";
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
      empty.textContent = "Sin nodos con el filtro actual.";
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
          <div class="elem-cat-meta">${okCount}/${n.items.length} completas · <span class="text-amber-400">🟠 ${pendCount} pendientes</span></div>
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
  const empNodoTodos = nodoObj.items.filter(x => x.tipo === "EMPALME_RD").sort((a, b) => a.numCaja - b.numCaja);
  const empNodo = empNodoTodos.filter(x => pasaFiltroEstado(x));
  const ctoNodo = nodoObj.items.filter(x => x.tipo === "CTO" && pasaFiltroEstado(x)).sort((a, b) => a.numCaja - b.numCaja);

  const tieneEmpalmesEnNodo = empNodoTodos.length > 0;
  const mostrarListaDirectaCto = !tieneEmpalmesEnNodo;
  const hayTablaVisible =
    Boolean(filaPropioNodo && pasaFiltroEstado(filaPropioNodo)) ||
    mostrarListaDirectaCto ||
    APP_DATA.listado.tabNodo !== null;

  if (headEl) headEl.style.display = hayTablaVisible ? "grid" : "none";
  cont.innerHTML = "";

  const bar = document.createElement("div");
  bar.className = "list-subbar";
  bar.innerHTML = `
    <button type="button" class="small-btn !py-1 !px-2.5" onclick="window.retrocederPasoApp()">‹ Atrás</button>
    <span class="text-[12.5px] font-extrabold text-sky-300">🏢 ${escapeHtml(nodoObj.nombre)}</span>
    <span></span>
  `;
  cont.appendChild(bar);

  if (filaPropioNodo && pasaFiltroEstado(filaPropioNodo)) {
    cont.appendChild(crearElementoFilaListado(filaPropioNodo, false));
  }

  if (mostrarListaDirectaCto) {
    if (!ctoNodo.length) {
      const empty = document.createElement("div");
      empty.className = "text-center text-zinc-500 text-[12px] py-7";
      empty.textContent = "Sin CTO's en este nodo con el filtro actual.";
      cont.appendChild(empty);
      return;
    }
    ctoNodo.forEach(f => cont.appendChild(crearElementoFilaListado(f, false)));
    return;
  }

  const subTabs = document.createElement("div");
  subTabs.className = "nodo-subtabs";
  subTabs.innerHTML = `
    <button type="button" class="nodo-subtab-btn ${APP_DATA.listado.tabNodo === "CTO" ? "active" : ""}" onclick="cambiarTabDentroNodo('CTO')">📦 CTO's (${ctoNodo.length})</button>
    <button type="button" class="nodo-subtab-btn ${APP_DATA.listado.tabNodo === "EMPALME_RD" ? "active" : ""}" onclick="cambiarTabDentroNodo('EMPALME_RD')">🔀 Empalmes (${empNodo.length})</button>
  `;
  cont.appendChild(subTabs);

  if (APP_DATA.listado.tabNodo === null) {
    return;
  }

  const listaActiva = APP_DATA.listado.tabNodo === "EMPALME_RD" ? empNodo : ctoNodo;
  if (!listaActiva.length) {
    const empty = document.createElement("div");
    empty.className = "text-center text-zinc-500 text-[12px] py-7";
    empty.textContent = APP_DATA.listado.tabNodo === "EMPALME_RD"
      ? "Sin empalmes en este nodo con el filtro actual."
      : "Sin CTO's en este nodo con el filtro actual.";
    cont.appendChild(empty);
    return;
  }

  listaActiva.forEach(f => cont.appendChild(crearElementoFilaListado(f, false)));
}

function toggleFilaListado(codigo) {
  APP_DATA.listado.expandidoCodigo = APP_DATA.listado.expandidoCodigo === codigo ? null : codigo;
  renderListadoExcel();
}

async function cargarFotosFilaExpandida(fila) {
  const grid = document.getElementById("expFotos_" + fila.codigo);
  if (!grid) return;

  if (!fila.folderId || fila.numArchivos === 0) {
    grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-500">Sin fotos en Drive todavía.</div>`;
    return;
  }

  grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-400">Cargando miniaturas...</div>`;
  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: fila.folderId, codigo: fila.codigo, soloMeta: "1" }, 18000);
    const fotos = (meta && meta.fotos) || [];
    _fotosListadoExpandidoActuales = fotos;

    if (!fotos.length) {
      grid.innerHTML = `<div class="col-span-2 text-[11px] text-zinc-500">Sin imágenes en la carpeta.</div>`;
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
          <div class="!text-red-400" onclick="eliminarFotoDeDrive('${escapeJsAttr(f.fileId)}', '${escapeJsAttr(fila.pueblo)}', '${escapeJsAttr(fila.codigo)}')">🗑️ Borrar de Drive</div>
        </div>
        <img id="expImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeJsAttr(fila.codigoVisible)}', ${idx}, 'LISTADO')" />
        <div class="text-[11px] font-bold text-center text-sky-300 mt-1">${escapeHtml(f.vista)}</div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("expImg_" + f.fileId));
  } catch (_) {
    grid.innerHTML = `<div class="col-span-2 text-[11px] text-amber-300">Error cargando miniaturas.</div>`;
  }
}

// ==================== MOVER / RENOMBRAR EN DRIVE (CON RULETA.JS 3D + 4 CHIPS) ====================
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

    if (!res || !res.ok) throw new Error(res?.error || "Error renombrando foto");

    await actualizarCacheLocalElementoDrive(ctx.puebloDestino, codigoDestino, res.elementoActualizado);
    if (ctx.puebloOrigen !== ctx.puebloDestino || ctx.codigoOrigen !== codigoDestino) {
      await cargarRegistroDrivePueblo(false);
    }

    cerrarModalMover();
    mostrarToast(`✅ Guardado como ${res.nuevoNombre}`);
    if (APP_DATA.modoCompletar) cargarTiraFotosDriveCompletar();
    if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
    if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
  } catch (err) {
    mostrarToast("Error: " + (err.message || err), 3500);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "💾 Guardar en Drive"; }
  }
}

async function eliminarFotoDeDrive(fileId, pueblo, codigo) {
  cerrarFlotantes();
  if (!confirm("¿Enviar esta foto a la papelera de Google Drive?")) return;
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

    mostrarToast("🗑️ Foto borrada de Drive");
    if (APP_DATA.modoCompletar) cargarTiraFotosDriveCompletar();
    if (FTTH_STATE.tabActual === "listado") renderListadoExcel();
    if (typeof refrescarMarcadoresMapa === "function") refrescarMarcadoresMapa();
  } catch (err) {
    mostrarToast("Error borrando: " + (err.message || err), 3500);
  }
}
