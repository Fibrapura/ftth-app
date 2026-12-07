// ============================================================================
// FTTH STUDIO PRO v4.1 — APP.JS
// OCR paralelo rápido, CTO 99-999, ruleta PC/táctil + edición directa al tocar,
// pre-check instantáneo de Drive, Listado 2 bloques + buscador y puente APK v4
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
  ultimoRefreshGpsListado: 0,
  listado: {
    pueblo: localStorage.getItem("ftth_last_pueblo") || "Águilas",
    provincia: localStorage.getItem("ftth_last_prov") || "Murcia",
    orden: "NODO",
    ocultarCompletados: false,
    busqueda: "",
    nivel: "ROOT",
    nodoSeleccionado: null,
    tabNodo: "CTO",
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

window.onCerrarRuletasCabecera = function () {
  if (APP_DATA.ruletaAbiertaCardId) {
    APP_DATA.ruletaAbiertaCardId = null;
    renderTarjetas();
  }
};

// ==================== NAVEGACIÓN 3 PESTAÑAS ====================
function cambiarTab(tab) {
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

function crearNuevaCajaVaciaActiva() {
  if (APP_DATA.modoCompletar) return;
  const yaHayVacia = APP_DATA.cards.find(c => c.fotos.length === 0 && !c.bloqueadaCompletar);
  if (yaHayVacia) {
    APP_DATA.activeCardId = yaHayVacia.id;
    renderTarjetas();
    mostrarToast("Caja nueva lista. Haz o añade las fotos arriba.");
    return;
  }
  const refPueblo = APP_DATA.cards.find(c => c.pueblo);
  const nueva = crearTarjetaNueva({
    pueblo: refPueblo ? refPueblo.pueblo : "",
    provincia: refPueblo ? refPueblo.provincia : "",
    separadaManual: true
  });
  APP_DATA.cards.unshift(nueva);
  APP_DATA.activeCardId = nueva.id;
  renderTarjetas();
  mostrarToast("Nueva caja creada · Las fotos de arriba irán aquí");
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
      fileName: fileFake.name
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
  document.getElementById("tituloAddFotoModal").textContent = `➕ Añadir a ${etiquetaTipoElemento(card.tipo)} ${card.codigo || "Sin código"}`;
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
  document.getElementById("subtituloAddFotoModal").textContent = `Para ${etiquetaTipoElemento(card.tipo)} ${card.codigo || "Sin código"}:`;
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

// ==================== CREACIÓN DE TARJETAS E INSERCIÓN INSTANTÁNEA PROGRESIVA ====================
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

  // Placeholders instantáneos en 0 ms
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
      const compOcr = await comprimirImagen(file, 768, 0.70, true);

      const blobId = generarUid("blob");
      await idbSet("blobs", blobId, compDrive.blob);
      asegurarBlobUrl(blobId, compDrive.blob);

      fotoObj.blobId = blobId;
      fotoObj.lat = exif.lat;
      fotoObj.lng = exif.lng;
      fotoObj.dateMs = exif.dateMs;
      fotoObj.hasExifDate = Boolean(exif.hasExifDate);
      fotoObj.fileName = exif.fileName || fotoObj.fileName;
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

  if (esPaqueteLibre && fotosListas.length > 0) {
    repartirPaquetePorGpsYHora(cardAterrizaje, fotosListas);
  }

  APP_DATA.cards = APP_DATA.cards.filter(c =>
    c.fotos.length > 0 ||
    c.id === APP_DATA.activeCardId ||
    (APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === c.id)
  );
  APP_DATA.cards.forEach(c => evaluarCruceDxfDeTarjeta(c));

  await guardarSnapshotHistorial();
  await guardarSesionYRender();

  const jobs = fotosListas.map(f => ({
    fotoId: f.id,
    origen,
    esPaquete: esPaqueteLibre || esMultiEnCaja
  }));
  encolarFotosParaOcr(jobs);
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
  const otrasFotos = cardActual.fotos.filter(f => f.id !== fotoObj.id);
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

  const tarjetasLote = [];
  const encajaEn = (card, f) => {
    const ref = card.fotos[card.fotos.length - 1];
    if (!ref) return true;
    if (f.lat !== null && ref.lat !== null && distanciaMetros(f.lat, f.lng, ref.lat, ref.lng) > 25) return false;
    if (f.hasExifDate && ref.hasExifDate && Math.abs(f.dateMs - ref.dateMs) > 4 * 60000) return false;
    return true;
  };

  for (const f of ordenadas) {
    let dest = null;
    for (let i = tarjetasLote.length - 1; i >= 0; i--) {
      if (encajaEn(tarjetasLote[i], f)) { dest = tarjetasLote[i]; break; }
    }
    if (!dest) {
      dest = crearTarjetaNueva({ lat: f.lat, lng: f.lng });
      tarjetasLote.push(dest);
    }
    dest.fotos.push(f);
    completarGpsYPuebloDeCard(dest, f);
  }

  APP_DATA.cards.push(...tarjetasLote);
  if (tarjetasLote.length > 0) APP_DATA.activeCardId = tarjetasLote[tarjetasLote.length - 1].id;
}

// ==================== MOTOR OCR RÁPIDO EN PARALELO (3 WORKERS) ====================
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
        pendientes.push({ fotoId: f.id, origen: "REANUDAR", esPaquete: c.fotos.length > 1 });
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
  let completadas = 0;
  let primerErrorMostrado = false;

  const ejecutarTrabajo = async (job) => {
    const found = buscarFotoEnTarjetas(job.fotoId);
    if (!found) return;
    const { card, foto } = found;
    if (foto.cargando) return;

    let b64 = foto.ocrBase64Temp;
    if (!b64) {
      const blob = await idbGet("blobs", foto.blobId);
      if (blob) {
        const c = await comprimirImagen(blob, 768, 0.70, true);
        b64 = c.base64;
      }
    }
    if (!b64) return;

    const tieneMlKit = Boolean(window.AndroidFTTH && typeof window.AndroidFTTH.ocrBase64 === "function");
    const forzarGemini = Boolean(job.forzarIA);
    const esPaquete = Boolean(job.esPaquete);

    if (!forzarGemini && !esPaquete && (foto.vista === "Panorámica" || foto.vista === "Potencia")) {
      foto.ocrEstado = "sin_codigo";
      return;
    }

    foto.ocrEstado = "leyendo";
    foto.ocrErrorDetalle = "";
    renderTarjetas();

    let infoDetectada = null;
    let vistaDetectada = "";
    let rawDescartado = "";
    let motorUsado = "";

    // NIVEL 1: Google ML Kit nativo offline (APK)
    if (tieneMlKit && !forzarGemini) {
      const textoMl = await llamarMlKitNativo(b64);
      if (textoMl) {
        const norm = normalizarCodigoStrict(textoMl);
        if (norm) {
          infoDetectada = norm;
          motorUsado = "ML Kit";
        }
      }
    }

    // NIVEL 2: Gemini rápido sin pensamiento (thinkingBudget: 0)
    const debeLlamarGemini =
      navigator.onLine &&
      FTTH_STATE.pin &&
      (forzarGemini || esPaquete || !tieneMlKit || (!infoDetectada && foto.vista === "Cerrada"));

    if (debeLlamarGemini && (!infoDetectada || esPaquete || forzarGemini)) {
      let intentos = 0;
      while (intentos < 2) {
        intentos++;
        try {
          const res = await apiPost({ action: "ocrDigitos", base64: b64 }, 25000);
          if (res && res.ok) {
            if (!infoDetectada && res.info) infoDetectada = res.info;
            if (res.vista) vistaDetectada = res.vista;
            if (!infoDetectada && res.rawDescartado) rawDescartado = res.rawDescartado;
            motorUsado = infoDetectada && motorUsado === "ML Kit" ? "ML Kit + Gemini" : "Gemini";
            break;
          } else if (res && res.rateLimit && intentos === 1) {
            await new Promise(r => setTimeout(r, 2500));
            continue;
          } else {
            foto.ocrEstado = "error";
            foto.ocrErrorDetalle = (res && (res.errorDetalle || res.error)) || "Error leyendo con Gemini";
            if (!primerErrorMostrado) {
              primerErrorMostrado = true;
              mostrarToast("Error OCR: " + foto.ocrErrorDetalle, 4500);
            }
            break;
          }
        } catch (err) {
          foto.ocrEstado = "error";
          foto.ocrErrorDetalle = err.message || "Error de red";
          if (!primerErrorMostrado) {
            primerErrorMostrado = true;
            mostrarToast("Error red OCR: " + foto.ocrErrorDetalle, 4500);
          }
          break;
        }
      }
    }

    if (vistaDetectada && (!foto.vistaFijadaManual || forzarGemini)) {
      foto.vista = vistaDetectada;
    }

    if (infoDetectada) {
      foto.ocrEstado = "ok";
      foto.ocrCodigo = infoDetectada.codigo;
      foto.ocrTipo = infoDetectada.tipo;
      foto.ocrMotor = motorUsado;
      foto.ocrRawDescartado = "";
    } else if (rawDescartado) {
      foto.ocrEstado = "descartado";
      foto.ocrRawDescartado = rawDescartado;
      foto.ocrMotor = motorUsado;
    } else if (foto.ocrEstado !== "error") {
      foto.ocrEstado = "sin_codigo";
    }

    delete foto.ocrBase64Temp;
    completadas++;

    if (hint) {
      const rest = APP_DATA.ocrQueue.length;
      hint.textContent = rest > 0 ? `⚡ OCR (${completadas} ok · ${rest} en cola)` : `⚡ OCR terminando...`;
    }

    const locActual = buscarFotoEnTarjetas(foto.id);
    if (locActual) recalcularIdentidadYAlertasTarjeta(locActual.card);
    renderTarjetas();
  };

  const numWorkers = Math.min(3, Math.max(1, APP_DATA.ocrQueue.length));
  const worker = async () => {
    while (APP_DATA.ocrQueue.length > 0) {
      const job = APP_DATA.ocrQueue.shift();
      if (job) await ejecutarTrabajo(job);
    }
  };

  await Promise.all(Array.from({ length: numWorkers }, () => worker()));

  consolidarTarjetasTrasOcr();

  await guardarSesionYRender();
  APP_DATA.ocrRunning = false;
  if (hint) hint.textContent = "OCR listo";

  // Pre-comprobar duplicados en Drive silenciosamente para apertura 0 ms al pulsar Subir
  programarPrecheckDuplicadosDrive(250);
}

// ==================== CONSOLIDACIÓN POST-OCR (OCR + GPS + HORA EXIF) ====================
function consolidarTarjetasTrasOcr() {
  APP_DATA.cards.forEach(c => recalcularIdentidadYAlertasTarjeta(c));

  // PASO 0: Si el usuario pulsó "🔄 Releer" en una caja mezclada, partir primero por GPS (>25 m) y hora EXIF (>4 min)
  const trasRelectura = [];
  for (const card of APP_DATA.cards) {
    if (card && card.relecturaForzada && !card.bloqueadaCompletar && card.fotos.length > 1) {
      card.relecturaForzada = false;
      const ordenadas = [...card.fotos].sort((a, b) => (a.dateMs || 0) - (b.dateMs || 0));
      const subCards = [];

      const encajaFisico = (sc, f) => {
        const ref = sc.fotos[sc.fotos.length - 1];
        if (!ref) return true;
        if (f.ocrCodigo && ref.ocrCodigo && f.ocrCodigo !== ref.ocrCodigo) return false;
        if (f.lat !== null && ref.lat !== null && distanciaMetros(f.lat, f.lng, ref.lat, ref.lng) > 25) return false;
        if (f.hasExifDate && ref.hasExifDate && Math.abs(f.dateMs - ref.dateMs) > 4 * 60000) return false;
        return true;
      };

      for (const f of ordenadas) {
        let dest = subCards.find(sc => encajaFisico(sc, f));
        if (!dest) {
          dest = crearTarjetaNueva({ lat: f.lat, lng: f.lng });
          subCards.push(dest);
        }
        dest.fotos.push(f);
        completarGpsYPuebloDeCard(dest, f);
      }

      if (subCards.length > 0) {
        subCards[0].id = card.id;
        subCards.forEach(sc => recalcularIdentidadYAlertasTarjeta(sc));
        trasRelectura.push(...subCards);
      } else {
        trasRelectura.push(card);
      }
    } else if (card) {
      card.relecturaForzada = false;
      trasRelectura.push(card);
    }
  }
  APP_DATA.cards = trasRelectura;

  // PASO 1: Partir tarjetas con 2+ códigos OCR distintos (respeta bloqueadaCompletar y fotos ancladas por +Añadir)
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

  // PASO 2: Recoger fotos huérfanas en tarjetas "Sin código" si coinciden en <=25 m y <=4 min con tarjeta confirmada
  const confirmadas = APP_DATA.cards.filter(c => Boolean(c.codigo) && !c.separadaManual);
  if (confirmadas.length > 0) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const card = APP_DATA.cards[i];
      if (card.codigo || card.separadaManual || card.bloqueadaCompletar) continue;

      const sobran = [];
      for (const f of card.fotos) {
        if (f.ancladaEnCardId === card.id) { sobran.push(f); continue; }
        let destino = null, mejorD = Infinity;
        for (const dest of confirmadas) {
          for (const df of dest.fotos) {
            const okGps = f.lat !== null && df.lat !== null && distanciaMetros(f.lat, f.lng, df.lat, df.lng) <= 25;
            const okTiempo = !f.hasExifDate || !df.hasExifDate || Math.abs((f.dateMs || 0) - (df.dateMs || 0)) <= 4 * 60000;
            if (okGps && okTiempo) {
              const d = distanciaMetros(f.lat, f.lng, df.lat, df.lng);
              if (d < mejorD) { mejorD = d; destino = dest; }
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

  // PASO 3: Fusionar SOLO tarjetas con el mismo código real NO VACÍO
  for (let i = 0; i < APP_DATA.cards.length; i++) {
    const base = APP_DATA.cards[i];
    if (!base || !base.codigo || base.separadaManual) continue;

    for (let j = APP_DATA.cards.length - 1; j > i; j--) {
      const otra = APP_DATA.cards[j];
      if (!otra || !otra.codigo || otra.separadaManual) continue;
      if (base.codigo !== otra.codigo) continue;

      const pueblosCompatibles = !base.pueblo || !otra.pueblo || normTexto(base.pueblo) === normTexto(otra.pueblo);
      if (!pueblosCompatibles) continue;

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

      base.fotos.push(...otra.fotos);
      if (APP_DATA.activeCardId === otra.id) APP_DATA.activeCardId = base.id;
      APP_DATA.cards.splice(j, 1);
    }
  }

  // Asegurar que si existe tarjeta de modoCompletar siga fijada arriba del todo (posición 0)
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

// Mensajes naturales y claros nombrando el elemento real (CTO / Nodo / Empalme)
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
            dist: Math.round(c.dist)
          }));
        }
      }
    }
  }

  card.alertas = alertas;
}

// Releer libera anclajes para separar fotos mezcladas por OCR + GPS + hora EXIF
function leerTarjetaConIA(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card || !card.fotos.length) return;
  if (!navigator.onLine) {
    mostrarToast("Sin internet para releer con Gemini");
    return;
  }

  if (!card.bloqueadaCompletar) {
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
  guardarSesionYRender();
  programarPrecheckDuplicadosDrive(400);
}

// ==================== RENDERIZADO DE CAPTURA ====================
function actualizarBarraDestinoYBotones() {
  const card = obtenerTarjetaActiva();
  const destBar = document.getElementById("destinoCapturaBar");
  const destTxt = document.getElementById("destinoCapturaTexto");
  const btnNueva = document.getElementById("btnNuevaCajaCaptura");

  if (destBar && destTxt) {
    if (APP_DATA.cards.length > 0 && card) {
      destBar.style.display = "flex";
      const tipoTxt = etiquetaTipoElemento(card.tipo);
      const codTxt = card.codigo || "Sin código";
      destTxt.textContent = `${tipoTxt} ${codTxt}${card.pueblo ? " · " + card.pueblo : ""}`;
      if (btnNueva) btnNueva.style.display = APP_DATA.modoCompletar ? "none" : "inline-flex";
    } else {
      destBar.style.display = "none";
    }
  }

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

  actualizarBarraDestinoYBotones();

  if (APP_DATA.cards.length === 0) {
    cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-6">Haz una foto arriba o pulsa «Añadir varias fotos» para empezar.</div>`;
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
      if (APP_DATA.activeCardId !== card.id) {
        APP_DATA.activeCardId = card.id;
        renderTarjetas();
      }
    };

    const tipoTxt = etiquetaTipoElemento(card.tipo);
    const codigoDisplay = card.codigo || "Sin código";
    const codigoColorCls = card.codigo ? "title-code-part" : "title-code-part !text-amber-300";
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
          <span class="title-type-part">${escapeHtml(tipoTxt)}   </span><span class="${codigoColorCls}">${escapeHtml(codigoDisplay)}</span>
        </button>

        <div class="flex items-center gap-1.5 relative">
          <button type="button" class="btn-ia-mini" onclick="event.stopPropagation(); leerTarjetaConIA('${card.id}')" title="Releer con Gemini y separar si hay cajas mezcladas">🔄 Releer</button>
          <button type="button" class="${clasePueblo}" onclick="abrirMenuPueblo(event, '${menuPuebloId}', 'CARD:${card.id}')">${escapeHtml(estadoPueblo)} ▾</button>
          <div id="${menuPuebloId}" class="custom-dd-menu" onclick="event.stopPropagation()"></div>
        </div>
      </div>
    `;

    if (ruletaOpen) {
      html += construirHtmlRuletaGenerica(`card_${card.id}`, card.tipo, card.numNodo, card.numCaja, card.prefijoRA);
    }

    // Aviso crítico si en modo Completar alguna foto leída por OCR pertenece a OTRA caja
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
              `<button type="button" class="cand-chip" onclick="event.stopPropagation(); aplicarCandidatoCercano('${card.id}', '${escapeHtml(c.codigo)}')">${escapeHtml(c.codigo)} · ${c.dist}m</button>`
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
      html += `<div class="col-span-2 text-center text-[11px] text-zinc-500 py-3">Sin fotos todavía. Usa los botones de arriba o pulsa «➕ Añadir».</div>`;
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
        badgeOcr = `<span class="ocr-badge">${escapeHtml(f.ocrCodigo)}</span>`;
      } else if (f.ocrEstado === "descartado") {
        badgeOcr = `<span class="ocr-badge err" onclick="event.stopPropagation(); mostrarToast('Descartado: ${escapeHtml(f.ocrRawDescartado)}', 4000)">⚠️ Inválido</span>`;
      } else if (f.ocrEstado === "error") {
        const errMsg = escapeHtml(f.ocrErrorDetalle || "Error leyendo con Gemini");
        badgeOcr = `<span class="ocr-badge err" onclick="event.stopPropagation(); mostrarToast('${errMsg}', 5000)">⚠️ Error OCR</span>`;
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
            <div onclick="anadirOtraFotoMismaVista('${card.id}', '${escapeHtml(f.vista)}')">➕ Añadir otra ${escapeHtml(f.vista)}</div>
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

  if (APP_DATA.ruletaAbiertaCardId) {
    inicializarRuletaCompleta(`card_${APP_DATA.ruletaAbiertaCardId}`, APP_DATA.ruletaAbiertaCardId, "CARD");
  }
}

// Actualiza título, alertas y destino SIN redibujar los tambores de la ruleta (scroll 100 % suave)
function actualizarSoloCabeceraTarjetaDOM(card) {
  const btn = document.getElementById(`titleBtn_${card.id}`);
  if (btn) {
    const tipoTxt = etiquetaTipoElemento(card.tipo);
    const codTxt = card.codigo || "Sin código";
    const cls = card.codigo ? "title-code-part" : "title-code-part !text-amber-300";
    btn.innerHTML = `<span class="title-type-part">${escapeHtml(tipoTxt)}   </span><span class="${cls}">${escapeHtml(codTxt)}</span>`;
  }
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
  actualizarBarraDestinoYBotones();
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
  const lista = listas.map(f => ({
    src: APP_DATA.blobUrls.get(f.blobId) || "",
    caption: `${etiquetaTipoElemento(card.tipo)} ${card.codigo || "Sin código"} · ${f.vista}${f.usarParaPotencia ? " con potencia" : ""}`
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
    b.innerHTML = `<span class="font-mono font-bold text-sky-300">${escapeHtml(etiquetaTipoElemento(dest.tipo))} ${escapeHtml(dest.codigo || "Sin código")}</span><span class="text-zinc-400 text-[11px]">${escapeHtml(dest.pueblo || "Sin pueblo")} · ${dest.fotos.length} foto(s)</span>`;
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
  mostrarToast(`Foto movida a ${dest.codigo || "otra caja"}`);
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

// ==================== RULETA CILÍNDRICA UNIFICADA (PC ±1 + ARRASTRE + TOQUE PARA TECLEAR) ====================
function construirHtmlRuletaGenerica(prefixId, tipo, numNodo, numCaja, prefijoRA) {
  const tipos = [
    { v: "CTO", l: "CTO" },
    { v: "EMPALME_RD", l: "Emp. RD" },
    { v: "EMPALME_RA", l: "Emp. RA" },
    { v: "NODO", l: "Nodo" }
  ];

  const col2Label = tipo === "EMPALME_RA" ? "Prefijo" : "Nodo";
  const col2Items = tipo === "EMPALME_RA"
    ? PREFIJOS_OFICIALES.map(p => ({ v: p, l: p }))
    : Array.from({ length: 99 }, (_, i) => ({ v: String(i + 1), l: String(i + 1).padStart(2, "0") }));

  const col3Desactivada = tipo === "NODO";
  const maxCol3 = tipo === "CTO" ? 999 : 99;
  const col3Items = Array.from({ length: maxCol3 }, (_, i) => {
    const n = i + 1;
    // 01..99 con 2 dígitos; 100..999 añade el tercer dígito automáticamente
    return { v: String(n), l: n < 100 ? String(n).padStart(2, "0") : String(n) };
  });

  const renderCol = (colKey, label, items, selectedVal, disabled) => {
    const shellId = `${prefixId}_shell_${colKey}`;
    const drumId = `${prefixId}_${colKey}`;
    return `
      <div style="${disabled ? "opacity:0.25; pointer-events:none;" : ""}">
        <div class="wheel-col-label">${label}</div>
        <div class="wheel-col-shell" id="${shellId}">
          <button type="button" class="wheel-arrow-btn" data-dir="-1">▲</button>
          <div class="wheel-drum-wrap" id="${prefixId}_wrap_${colKey}">
            <div class="wheel-drum" id="${drumId}">
              <div class="wheel-spacer"></div>
              ${items.map((it, idx) =>
                `<div class="wheel-item ${String(it.v) === String(selectedVal) ? "selected" : ""}" data-idx="${idx}" data-val="${it.v}">${it.l}</div>`
              ).join("")}
              <div class="wheel-spacer"></div>
            </div>
          </div>
          <button type="button" class="wheel-arrow-btn" data-dir="1">▼</button>
        </div>
      </div>
    `;
  };

  return `
    <div class="wheel-drawer !mb-0" onclick="event.stopPropagation()">
      <div class="wheel-grid">
        ${renderCol("tipo", "Tipo", tipos, tipo, false)}
        ${renderCol("col2", col2Label, col2Items, tipo === "EMPALME_RA" ? prefijoRA : numNodo, false)}
        ${renderCol("col3", "Nº", col3Items, numCaja, col3Desactivada)}
      </div>
      <div class="wheel-hint">Gira, usa ▲▼ o toca el número central para escribirlo</div>
    </div>
  `;
}

function inicializarRuletaCompleta(prefixId, targetId, modo) {
  const getCtx = () => {
    if (modo === "CARD") return APP_DATA.cards.find(x => x.id === targetId) || null;
    return APP_DATA.moverModalCtx;
  };

  const aplicarColumna = (colKey, val) => {
    const ctx = getCtx();
    if (!ctx) return;

    if (modo === "CARD") {
      const cambioTipo = colKey === "tipo" && ctx.tipo !== val;
      if (colKey === "tipo") {
        ctx.tipo = val;
        if (val !== "CTO" && ctx.numCaja > 99) ctx.numCaja = 99;
      } else if (colKey === "col2") {
        if (ctx.tipo === "EMPALME_RA") ctx.prefijoRA = val;
        else ctx.numNodo = Number(val);
      } else if (colKey === "col3") {
        ctx.numCaja = Number(val);
      }

      ctx.editadoManual = true;
      ctx.codigo = construirCodigoElemento(ctx.tipo, ctx.numNodo, ctx.numCaja, ctx.prefijoRA);
      evaluarCruceDxfDeTarjeta(ctx);

      if (cambioTipo) {
        guardarSesionYRender();
      } else {
        actualizarSoloCabeceraTarjetaDOM(ctx);
        guardarSesionLocal();
      }
      programarPrecheckDuplicadosDrive(600);
      return;
    }

    // Modo MOVER (Drive)
    if (colKey === "tipo") {
      if (ctx.tipo !== val) {
        ctx.tipo = val;
        if (val !== "CTO" && ctx.numCaja > 99) ctx.numCaja = 99;
        if (val !== "CTO" && ctx.vista === "Potencia") ctx.vista = "Cerrada";
        if (val !== "CTO") ctx.usarParaPotencia = false;
        renderizarControlesModalMover();
      }
    } else if (colKey === "col2") {
      if (ctx.tipo === "EMPALME_RA") ctx.prefijoRA = val;
      else ctx.numNodo = Number(val);
      actualizarPreviewModalMover();
    } else if (colKey === "col3") {
      ctx.numCaja = Number(val);
      actualizarPreviewModalMover();
    }
  };

  const enlazarColumna = (colKey) => {
    const shell = document.getElementById(`${prefixId}_shell_${colKey}`);
    const wrap = document.getElementById(`${prefixId}_wrap_${colKey}`);
    const drum = document.getElementById(`${prefixId}_${colKey}`);
    if (!shell || !wrap || !drum) return;

    const items = Array.from(drum.querySelectorAll(".wheel-item"));
    if (!items.length) return;

    const getIdxActual = () => Math.max(0, Math.min(items.length - 1, Math.round(drum.scrollTop / 32)));

    const marcarYNotificar = (idx, notificar = true) => {
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      items.forEach(i => i.classList.remove("selected"));
      const target = items[clamped];
      if (!target) return;
      target.classList.add("selected");
      if (notificar) aplicarColumna(colKey, target.getAttribute("data-val"));
    };

    const irAIndice = (idx, smooth = true) => {
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      drum.scrollTo({ top: clamped * 32, behavior: smooth ? "smooth" : "auto" });
      marcarYNotificar(clamped, true);
    };

    // Posición inicial exacta
    const selInit = drum.querySelector(".wheel-item.selected");
    if (selInit) {
      const initIdx = Number(selInit.getAttribute("data-idx") || 0);
      drum.scrollTop = initIdx * 32;
    }

    // 1) Rueda del ratón en PC: ±1 exacto sobre toda la columna, sin mover la página
    let wheelLock = false;
    shell.addEventListener("wheel", e => {
      e.preventDefault();
      e.stopPropagation();
      if (wheelLock) return;
      wheelLock = true;
      setTimeout(() => { wheelLock = false; }, 45);
      const dir = e.deltaY > 0 ? 1 : -1;
      irAIndice(getIdxActual() + dir, false);
    }, { passive: false });

    // 2) Flechas ▲ / ▼
    shell.querySelectorAll(".wheel-arrow-btn").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        const dir = Number(btn.getAttribute("data-dir") || 0);
        irAIndice(getIdxActual() + dir, true);
      });
    });

    // 3) Arrastre pinchando con el ratón (PC)
    let mouseDown = false;
    let startY = 0;
    let startScroll = 0;
    let dragged = false;

    drum.addEventListener("mousedown", e => {
      if (e.button !== 0) return;
      mouseDown = true;
      dragged = false;
      startY = e.clientY;
      startScroll = drum.scrollTop;
      drum.classList.add("dragging");
    });

    const onMouseMove = e => {
      if (!mouseDown) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 4) dragged = true;
      drum.scrollTop = startScroll - dy;
    };

    const onMouseUp = () => {
      if (!mouseDown) return;
      mouseDown = false;
      drum.classList.remove("dragging");
      if (dragged) {
        irAIndice(getIdxActual(), true);
        setTimeout(() => { dragged = false; }, 100);
      }
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);

    // 4) Scroll táctil nativo (móvil) con debounce
    let scrollTimer = null;
    drum.addEventListener("scroll", () => {
      if (mouseDown) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        const idx = getIdxActual();
        const target = items[idx];
        if (!target) return;
        const ctx = getCtx();
        const val = target.getAttribute("data-val");
        let yaEsIgual = false;
        if (ctx) {
          if (colKey === "tipo") yaEsIgual = ctx.tipo === val;
          else if (colKey === "col2") yaEsIgual = (ctx.tipo === "EMPALME_RA" ? ctx.prefijoRA === val : String(ctx.numNodo) === val);
          else if (colKey === "col3") yaEsIgual = String(ctx.numCaja) === val;
        }
        marcarYNotificar(idx, !yaEsIgual || (modo === "CARD" && ctx && !ctx.codigo));
      }, 95);
    });

    // 5) Clic/toque en item: si ya está seleccionado y es número -> abre teclado directo
    drum.addEventListener("click", e => {
      e.stopPropagation();
      if (dragged) return;
      const itemEl = e.target.closest(".wheel-item");
      if (!itemEl) return;

      const idx = Number(itemEl.getAttribute("data-idx") || 0);
      const val = itemEl.getAttribute("data-val");
      const ctx = getCtx();
      const esColNumerica = colKey === "col3" || (colKey === "col2" && ctx && ctx.tipo !== "EMPALME_RA");

      if (itemEl.classList.contains("selected") && esColNumerica) {
        const maxNum = colKey === "col3" && ctx && ctx.tipo === "CTO" ? 999 : 99;
        abrirTecladoDirectoEnTambor(wrap, Number(val) || 1, 1, maxNum, nuevoNum => {
          irAIndice(nuevoNum - 1, false);
        });
      } else {
        irAIndice(idx, true);
      }
    });
  };

  enlazarColumna("tipo");
  enlazarColumna("col2");
  enlazarColumna("col3");
}

function abrirTecladoDirectoEnTambor(wrapEl, valorActual, minVal, maxVal, onConfirm) {
  if (wrapEl.querySelector(".wheel-inline-input")) return;
  const inp = document.createElement("input");
  inp.type = "number";
  inp.inputMode = "numeric";
  inp.min = String(minVal);
  inp.max = String(maxVal);
  inp.value = String(valorActual);
  inp.className = "wheel-inline-input";

  let cerrado = false;
  const finalizar = (guardar) => {
    if (cerrado) return;
    cerrado = true;
    const n = parseInt(inp.value, 10);
    inp.remove();
    if (guardar && !isNaN(n)) {
      const clamped = Math.max(minVal, Math.min(maxVal, n));
      onConfirm(clamped);
    }
  };

  inp.addEventListener("click", e => e.stopPropagation());
  inp.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); finalizar(true); }
    else if (e.key === "Escape") { e.preventDefault(); finalizar(false); }
  });
  inp.addEventListener("blur", () => finalizar(true));

  wrapEl.appendChild(inp);
  inp.focus();
  inp.select();
}

function toggleRuletaCodigo(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  // Protección: si es la tarjeta que estás completando desde el Listado, avisar antes de cambiar el número
  if (card.bloqueadaCompletar && APP_DATA.ruletaAbiertaCardId !== cardId) {
    APP_DATA.cardPendienteDesbloqueoId = cardId;
    const elemTxt = textoConArticuloElemento(card.tipo, card.codigo);
    document.getElementById("textoAvisoCambioCompletar").innerHTML =
      `Seleccionaste <b>${escapeHtml(elemTxt)}</b> (${escapeHtml(card.pueblo)}) desde el Listado.<br><br>Si cambias la numeración, estas fotos se subirán a otra caja y <b>no se modificará ${escapeHtml(elemTxt)}</b>.`;
    document.getElementById("avisoCambioCompletarModal").style.display = "flex";
    return;
  }

  APP_DATA.ruletaAbiertaCardId = APP_DATA.ruletaAbiertaCardId === cardId ? null : cardId;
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
  }
  if (APP_DATA.modoCompletar && APP_DATA.modoCompletar.cardId === cid) {
    APP_DATA.modoCompletar = null;
    document.getElementById("bannerCompletandoCaja").style.display = "none";
    document.getElementById("tiraFotosDriveCompletar").style.display = "none";
  }
  APP_DATA.ruletaAbiertaCardId = cid;
  renderTarjetas();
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
      guardarSesionYRender();
      programarPrecheckDuplicadosDrive(400);
    }
  }
};

// ==================== PRE-COMPROBACIÓN SILENCIOSA DE DUPLICADOS (APERTURA 0 MS AL SUBIR) ====================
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
      // Si el modal de confirmación ya estuviera abierto, refrescar avisos al vuelo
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

  // Apertura INSTANTÁNEA (0 ms) con la comprobación ya hecha en segundo plano
  renderContenidoConfirmacionSubida();
  document.getElementById("confirmarSubidaModal").style.display = "flex";

  // Si hubiera alguna foto recién editada hace <1s sin caché, se verifica sin bloquear la pantalla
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
    const codTxt = c.codigo ? `${escapeHtml(etiquetaTipoElemento(c.tipo))} ${escapeHtml(c.codigo)}` : `⚠️ SIN CÓDIGO`;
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
    if (txtProg) txtProg.textContent = `Subiendo ${i + 1} de ${colaItems.length} (${item.codigo} · ${item.vista})...`;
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
      }, 40000);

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
  return cards.map(c => ({
    ...c,
    fotos: c.fotos.filter(f => !f.cargando).map(f => {
      const { ocrBase64Temp, ...clean } = f;
      return clean;
    })
  }));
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
    resumen: APP_DATA.cards.map(c => c.codigo || "Sin código").slice(0, 4).join(", "),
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
  await idbLimpiarBlobsHuerfanos(activos);
}

// ==================== MODO COMPLETAR (FIJADO ARRIBA DEL TODO) ====================
window.iniciarCompletarElemento = async function (pueblo, codigo, tipo, lat, lng) {
  const info = normalizarCodigoStrict(codigo);
  const tipoFinal = tipo || (info ? info.tipo : "CTO");
  const provincia = obtenerProvinciaDePueblo(pueblo);

  // Quitar bloqueo de cualquier otro completar anterior
  APP_DATA.cards.forEach(c => { c.bloqueadaCompletar = false; });

  let idxExist = APP_DATA.cards.findIndex(c => c.pueblo === pueblo && c.codigo === codigo);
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

  // Fijar siempre ARRIBA DEL TODO (posición 0)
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

  document.getElementById("tituloGrandeCompletando").textContent = `${etiquetaTipoElemento(tipoFinal)}   ${codigo} · ${pueblo}`;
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
    actualizarBarraDestinoYBotones();

    if (!fotos.length) {
      box.style.display = "none";
      return;
    }

    scroll.innerHTML = "";
    fotos.forEach((f, idx) => {
      const cardEl = document.createElement("div");
      cardEl.className = "drive-mini-card";
      const menuId = `drvStripDots_${f.fileId}`;
      cardEl.innerHTML = `
        <button type="button" class="dots-btn !w-[22px] !h-[22px] !text-[12px] !top-1.5 !right-1.5" onclick="event.stopPropagation(); toggleMenuDotsFoto('${menuId}')">⋮</button>
        <div id="${menuId}" class="dots-menu !w-[150px]" style="display:none;" onclick="event.stopPropagation()">
          <div onclick="abrirModalMoverFotoDrive('${f.fileId}', '${escapeHtml(f.vista)}', '${escapeHtml(ctx.pueblo)}', '${escapeHtml(ctx.codigo)}')">✏️ Renombrar / Mover</div>
          <div class="!text-red-400" onclick="eliminarFotoDeDrive('${f.fileId}', '${escapeHtml(ctx.pueblo)}', '${escapeHtml(ctx.codigo)}')">🗑️ Borrar de Drive</div>
        </div>
        <img id="drvStripImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${ctx.codigo}', ${idx}, 'COMPLETAR')" />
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

  grid.className = "thumbs mb-3";
  titulo.textContent = `🖼️ ${etiquetaTipoElemento(tipo)} ${codigo}`;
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
    acc.innerHTML = `<button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeHtml(pueblo)}', '${escapeHtml(codigo)}', '${escapeHtml(tipo)}')">📸 Hacer fotos</button>`;
    return;
  }

  sub.textContent = est.completo
    ? `${pueblo} · 🟢 Completo (${est.hechas}/${est.total})`
    : `${pueblo} · 🟠 Faltan: ${(est.faltan || []).join(", ")}`;

  acc.innerHTML = `
    ${est.folderUrl ? `<a href="${est.folderUrl}" target="_blank" class="small-btn">📂 Drive</a>` : ""}
    <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="cerrarModalFotosDrive(); iniciarCompletarElemento('${escapeHtml(pueblo)}', '${escapeHtml(codigo)}', '${escapeHtml(tipo)}')">📸 Completar</button>
  `;

  try {
    const meta = await apiGet({ action: "getFotosElemento", folderId: est.folderId, codigo, soloMeta: "1" }, 18000);
    const fotos = (meta && meta.fotos) || [];
    _fotosDriveModalActuales = fotos;

    fotos.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";
      card.innerHTML = `
        <img id="drvModalImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeHtml(codigo)}', ${idx}, 'MODAL')" />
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

function abrirZoomFotosDriveLista(codigo, idx, origen) {
  let listaMeta = [];
  if (origen === "COMPLETAR" && APP_DATA.modoCompletar) listaMeta = APP_DATA.modoCompletar.fotosDrive || [];
  else if (origen === "MODAL") listaMeta = _fotosDriveModalActuales || [];
  else if (origen === "LISTADO") listaMeta = _fotosListadoExpandidoActuales || [];

  const lista = listaMeta
    .map(f => ({ src: APP_DATA.driveThumbUrls.get(f.fileId) || "", caption: `${codigo} · ${f.vista}` }))
    .filter(x => x.src);
  if (lista.length) abrirZoomLista(lista, Math.min(idx, lista.length - 1));
}

// ==================== PESTAÑA 3: LISTADO (EMPALMES R.A. / NODOS + 2 PESTAÑAS + CERCANAS + BUSCADOR) ====================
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
      tipo,
      nodo,
      numNodo,
      numCaja,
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

function cambiarBusquedaListado(val) {
  APP_DATA.listado.busqueda = String(val || "").trim();
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function cambiarOrdenListado(modo) {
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
  APP_DATA.listado.nivel = nivel;
  APP_DATA.listado.nodoSeleccionado = nodoNombre;
  APP_DATA.listado.expandidoCodigo = null;
  if (nivel === "NODO_DETALLE") {
    APP_DATA.listado.tabNodo = "CTO";
  }
  renderListadoExcel();
}

function cambiarTabDentroNodo(tab) {
  APP_DATA.listado.tabNodo = tab;
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function toggleOcultarCompletados() {
  APP_DATA.listado.ocultarCompletados = !APP_DATA.listado.ocultarCompletados;
  const btn = document.getElementById("btnOcultarCompletados");
  if (btn) {
    btn.classList.toggle("!bg-amber-500/25", APP_DATA.listado.ocultarCompletados);
    btn.classList.toggle("!border-amber-400/60", APP_DATA.listado.ocultarCompletados);
    btn.classList.toggle("!text-amber-200", APP_DATA.listado.ocultarCompletados);
    btn.textContent = APP_DATA.listado.ocultarCompletados ? "Ver todas" : "Solo pendientes";
  }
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
    <div class="excel-row" onclick="toggleFilaListado('${escapeHtml(f.codigo)}')">
      <div class="${f.completo ? "excel-code-ok" : "excel-code-pend"}">
        ${f.completo ? "🟢" : "🟠"} ${escapeHtml(f.codigo)}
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
        <button type="button" class="small-btn !bg-emerald-600 !border-none !text-white" onclick="iniciarCompletarElemento('${escapeHtml(f.pueblo)}', '${escapeHtml(f.codigo)}', '${escapeHtml(f.tipo)}', ${f.lat}, ${f.lng})">📸 Completar / Ampliar</button>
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

  // MODO BUSCADOR ACTIVO: busca directamente en todo el pueblo
  const q = normTexto(APP_DATA.listado.busqueda).replace(/\s+/g, "");
  if (q) {
    if (filtrosBar) filtrosBar.style.display = "none";
    if (headEl) headEl.style.display = "grid";
    let res = todas.filter(f => normTexto(f.codigo).replace(/\s+/g, "").includes(q));
    if (APP_DATA.listado.ocultarCompletados) res = res.filter(f => !f.completo);
    res.sort((a, b) => (a.numNodo - b.numNodo) || (a.numCaja - b.numCaja) || a.codigo.localeCompare(b.codigo));

    cont.innerHTML = "";
    if (!res.length) {
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">No se encontró «${escapeHtml(APP_DATA.listado.busqueda)}» en ${escapeHtml(APP_DATA.listado.pueblo)}.</div>`;
      return;
    }
    res.forEach(f => cont.appendChild(crearElementoFilaListado(f, APP_DATA.listado.orden === "CERCA")));
    return;
  }

  // MODO "MÁS CERCANAS": lista directa ordenada por distancia real en metros + filtro rápido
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
    let filas = [...todas];
    if (APP_DATA.listado.filtroCercanas !== "TODAS") {
      filas = filas.filter(f => f.tipo === APP_DATA.listado.filtroCercanas);
    }
    if (APP_DATA.listado.ocultarCompletados) {
      filas = filas.filter(f => !f.completo);
    }
    filas.sort((a, b) => {
      const da = a.dist !== null ? a.dist : 99999999;
      const db = b.dist !== null ? b.dist : 99999999;
      return da - db || a.codigo.localeCompare(b.codigo);
    });

    cont.innerHTML = "";
    if (!filas.length) {
      cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">Sin elementos con el filtro actual.</div>`;
      return;
    }
    filas.forEach(f => cont.appendChild(crearElementoFilaListado(f, true)));
    return;
  }

  // MODO "POR NODO": Jerarquía limpia -> 2 bloques (Empalmes R.A. / Nodos)
  if (filtrosBar) filtrosBar.style.display = "none";

  const empalmesRA = todas.filter(f => f.tipo === "EMPALME_RA");
  const elementosRedDist = todas.filter(f => f.tipo !== "EMPALME_RA");

  // Agrupar elementos de distribución por Nodo ("Nodo 01", "Nodo 02"...)
  const mapaNodos = new Map();
  elementosRedDist.forEach(f => {
    const key = f.nodo || `Nodo ${String(f.numNodo).padStart(2, "0")}`;
    if (!mapaNodos.has(key)) {
      mapaNodos.set(key, { nombre: key, numNodo: f.numNodo, items: [] });
    }
    mapaNodos.get(key).items.push(f);
  });
  const listaNodos = Array.from(mapaNodos.values()).sort((a, b) => (a.numNodo - b.numNodo) || a.nombre.localeCompare(b.nombre));

  // NIVEL 1 (ROOT): Solo 2 bloques -> Empalmes R.A. y Nodos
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

  // NIVEL 2A (RA): Todos los Empalmes R.A. del pueblo
  if (APP_DATA.listado.nivel === "RA") {
    let filas = [...empalmesRA];
    if (APP_DATA.listado.ocultarCompletados) filas = filas.filter(f => !f.completo);
    filas.sort((a, b) => (a.numCaja - b.numCaja) || a.codigo.localeCompare(b.codigo));

    if (headEl) headEl.style.display = "grid";
    cont.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "list-subbar";
    bar.innerHTML = `
      <button type="button" class="small-btn !py-1 !px-2.5" onclick="navegarNivelListado('ROOT')">‹ Inicio</button>
      <span class="text-[12.5px] font-extrabold text-sky-300">🔗 Empalmes R.A. (${filas.length})</span>
      <span></span>
    `;
    cont.appendChild(bar);

    if (!filas.length) {
      cont.innerHTML += `<div class="text-center text-zinc-500 text-[12px] py-8">Sin empalmes R.A. con el filtro actual.</div>`;
      return;
    }
    filas.forEach(f => cont.appendChild(crearElementoFilaListado(f, false)));
    return;
  }

  // NIVEL 2B (NODOS): Lista limpia de los nodos del pueblo con progreso real
  if (APP_DATA.listado.nivel === "NODOS") {
    if (headEl) headEl.style.display = "none";
    cont.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "list-subbar";
    bar.innerHTML = `
      <button type="button" class="small-btn !py-1 !px-2.5" onclick="navegarNivelListado('ROOT')">‹ Inicio</button>
      <span class="text-[12.5px] font-extrabold text-sky-300">🏢 Nodos (${listaNodos.length})</span>
      <span></span>
    `;
    cont.appendChild(bar);

    const nodosFiltrados = APP_DATA.listado.ocultarCompletados
      ? listaNodos.filter(n => n.items.some(x => !x.completo))
      : listaNodos;

    if (!nodosFiltrados.length) {
      cont.innerHTML += `<div class="text-center text-zinc-500 text-[12px] py-8">${listaNodos.length ? "🎉 Todos los nodos están completos." : "Sin nodos en este pueblo."}</div>`;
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

  // NIVEL 3 (DENTRO DE UN NODO): Fila propia del Nodo + 2 pestañas (Empalmes | CTO's)
  const nodoObj = listaNodos.find(n => n.nombre === APP_DATA.listado.nodoSeleccionado);
  if (!nodoObj) {
    navegarNivelListado("NODOS");
    return;
  }

  const filaPropioNodo = nodoObj.items.find(x => x.tipo === "NODO") || null;
  let empNodo = nodoObj.items.filter(x => x.tipo === "EMPALME_RD").sort((a, b) => a.numCaja - b.numCaja);
  let ctoNodo = nodoObj.items.filter(x => x.tipo === "CTO").sort((a, b) => a.numCaja - b.numCaja);

  if (APP_DATA.listado.ocultarCompletados) {
    empNodo = empNodo.filter(f => !f.completo);
    ctoNodo = ctoNodo.filter(f => !f.completo);
  }

  if (headEl) headEl.style.display = "grid";
  cont.innerHTML = "";

  const bar = document.createElement("div");
  bar.className = "list-subbar";
  bar.innerHTML = `
    <button type="button" class="small-btn !py-1 !px-2.5" onclick="navegarNivelListado('NODOS')">‹ Nodos</button>
    <span class="text-[12.5px] font-extrabold text-sky-300">🏢 ${escapeHtml(nodoObj.nombre)}</span>
    <span></span>
  `;
  cont.appendChild(bar);

  // Fila propia del Nodo (N-XX) arriba
  if (filaPropioNodo && (!APP_DATA.listado.ocultarCompletados || !filaPropioNodo.completo)) {
    cont.appendChild(crearElementoFilaListado(filaPropioNodo, false));
  }

  // 2 Pestañas dentro del nodo: Empalmes | CTO's
  const subTabs = document.createElement("div");
  subTabs.className = "nodo-subtabs";
  subTabs.innerHTML = `
    <button type="button" class="nodo-subtab-btn ${APP_DATA.listado.tabNodo === "EMPALME_RD" ? "active" : ""}" onclick="cambiarTabDentroNodo('EMPALME_RD')">🔀 Empalmes (${empNodo.length})</button>
    <button type="button" class="nodo-subtab-btn ${APP_DATA.listado.tabNodo === "CTO" ? "active" : ""}" onclick="cambiarTabDentroNodo('CTO')">📦 CTO's (${ctoNodo.length})</button>
  `;
  cont.appendChild(subTabs);

  const listaActiva = APP_DATA.listado.tabNodo === "EMPALME_RD" ? empNodo : ctoNodo;
  if (!listaActiva.length) {
    const empty = document.createElement("div");
    empty.className = "text-center text-zinc-500 text-[12px] py-7";
    empty.textContent = APP_DATA.listado.tabNodo === "EMPALME_RD"
      ? "Sin empalmes R.D. en este nodo con el filtro actual."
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
          <div onclick="abrirModalMoverFotoDrive('${f.fileId}', '${escapeHtml(f.vista)}', '${escapeHtml(fila.pueblo)}', '${escapeHtml(fila.codigo)}')">✏️ Renombrar / Mover</div>
          <div class="!text-red-400" onclick="eliminarFotoDeDrive('${f.fileId}', '${escapeHtml(fila.pueblo)}', '${escapeHtml(fila.codigo)}')">🗑️ Borrar de Drive</div>
        </div>
        <img id="expImg_${f.fileId}" src="" onclick="abrirZoomFotosDriveLista('${escapeHtml(fila.codigo)}', ${idx}, 'LISTADO')" />
        <div class="text-[11px] font-bold text-center text-sky-300 mt-1">${escapeHtml(f.vista)}</div>
      `;
      grid.appendChild(card);
    });

    cargarImagenesDriveProgresivamente(fotos, f => document.getElementById("expImg_" + f.fileId));
  } catch (_) {
    grid.innerHTML = `<div class="col-span-2 text-[11px] text-amber-300">Error cargando miniaturas.</div>`;
  }
}

// ==================== MOVER / RENOMBRAR EN DRIVE (RULETA + 4 CHIPS UNIFICADOS) ====================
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
  if (wCont) {
    wCont.innerHTML = construirHtmlRuletaGenerica("mover", ctx.tipo, ctx.numNodo, ctx.numCaja, ctx.prefijoRA);
    inicializarRuletaCompleta("mover", "mover", "MOVER");
  }

  renderizarChipsVistaModalMover();
}

function actualizarPreviewModalMover() {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;
  const cod = construirCodigoElemento(ctx.tipo, ctx.numNodo, ctx.numCaja, ctx.prefijoRA);
  const prevEl = document.getElementById("moverPreviewCodigo");
  if (prevEl) prevEl.textContent = `${etiquetaTipoElemento(ctx.tipo)} ${cod}`;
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

async function confirmarAccionModalMover(modo) {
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
