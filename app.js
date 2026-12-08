// ============================================================================
// FTTH STUDIO PRO v4.3 — APP.JS
// OCR secuencial (ML Kit + Gemini 3.5 Flash Lite x4), ruleta 3D con flush,
// Listado con buscador por relevancia, Releer con separación GPS/EXIF y Atrás real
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
      // Pausa de ~1.1 s entre lotes consecutivos para respetar 15 RPM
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

        // Si es 429, cortar de inmediato el resto de lotes sin bloquear ni quemar cuota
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
        // Si falló la red o 429 en todas, restaurar el código previo para no dejar la caja vacía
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
          // 1) Nunca mezclar dos códigos OCR distintos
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

          // 2) Separar si supera 25 m o 4 min respecto a todas las fotos con GPS/hora de la sub-caja
          if (hayCompGps && minDist > 25) return -1;
          if (hayCompTime && minTime > 4 * 60000) return -1;

          // 3) Puntuar afinidad (mismo código > distancia GPS > cercanía temporal)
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
  } else if
