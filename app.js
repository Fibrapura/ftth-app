// ============================================================================
// FTTH STUDIO PRO v3.3 — APP.JS
// Motor limpio: Sin asignar (nunca 01-01 falso), renombrado OCR en vivo,
// consolidación única post-OCR e intercambio automático de vistas en CTOs
// ============================================================================

const APP_DATA = {
  cards: [],
  activeCardId: null,
  vistaPendienteInput: "Cerrada",
  proximaFotoEsExtra: false,
  modoCompletar: null,
  ruletaAbiertaCardId: null,
  blobUrls: new Map(),
  driveThumbUrls: new Map(),
  ocrQueue: [],
  ocrRunning: false,
  subiendo: false,
  confirmacionPendiente: null,
  colaOffline: [],
  historial: [],
  listado: {
    pueblo: localStorage.getItem("ftth_last_pueblo") || "Águilas",
    provincia: localStorage.getItem("ftth_last_prov") || "Murcia",
    filtroNodo: "TODOS",
    orden: "NODO",
    ocultarCompletados: false,
    expandidoCodigo: null
  },
  moverModalCtx: null,
  mlKitCallbacks: new Map()
};

const VISTAS_CTO = [
  { val: "Abierta", short: "Abi" },
  { val: "Cerrada", short: "Cer" },
  { val: "Potencia", short: "⚡" },
  { val: "Panorámica", short: "Pan" }
];

const VISTAS_NO_CTO = [
  { val: "Abierta", short: "Abi" },
  { val: "Cerrada", short: "Cer" },
  { val: "Panorámica", short: "Pan" }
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

  if (!FTTH_STATE.pin) {
    mostrarModalPin("");
  } else {
    actualizarBadgeConexion(navigator.onLine ? "Drive ✓" : "Offline", navigator.onLine);
    sincronizarInicioSilencioso();
  }
});

async function sincronizarInicioSilencioso() {
  if (!FTTH_STATE.pin || !navigator.onLine) return;
  try {
    const res = await apiGet({ action: "desbloquear" }, 15000);
    if (res && res.ok) {
      if (res.pueblos) fusionarPueblosEnCatalogo(res.pueblos);
      actualizarBadgeConexion("Drive ✓", true);
      if (typeof cargarDiccionarioGpsDesdeServidor === "function") {
        cargarDiccionarioGpsDesdeServidor(true);
      }
      if (APP_DATA.colaOffline.length > 0) {
        mostrarToast(`Tienes ${APP_DATA.colaOffline.length} foto(s) en cola offline listas para subir`);
      }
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
  if (FTTH_STATE.tabActual === "listado") cargarRegistroDrivePueblo(false);
  if (FTTH_STATE.tabActual === "mapa" && typeof iniciarOMostrarMapa === "function") iniciarOMostrarMapa();
};

window.onGpsActualizado = function (gps) {
  if (typeof actualizarMarcadorUsuarioMapa === "function") {
    actualizarMarcadorUsuarioMapa(gps);
  }
  if (FTTH_STATE.tabActual === "listado" && APP_DATA.listado.orden === "CERCA") {
    renderListadoExcel();
  }
};

window.onRedRecuperada = function () {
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
        abrirGaleriaUnaVista(vista);
      }, 600);
    });

    btn.addEventListener("pointerup", e => {
      if (e.button === 2) return;
      const fueHold = holdDisparado;
      const estabaActivo = punteroActivo;
      limpiar();
      if (estabaActivo && !fueHold) {
        dispararBotonVistaToqueCorto(vista);
      }
    });

    btn.addEventListener("pointerleave", limpiar);
    btn.addEventListener("pointercancel", limpiar);

    btn.addEventListener("contextmenu", e => {
      e.preventDefault();
      limpiar();
      abrirGaleriaUnaVista(vista);
    });
  });
}

function dispararBotonVistaToqueCorto(vista) {
  if (vista === "Potencia") {
    const card = obtenerTarjetaActiva();
    const tieneAbiOCer = card && card.fotos.some(f => f.vista === "Abierta" || f.vista === "Cerrada");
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
      fileName: fileFake.name
    };
    await procesarListaDeArchivos([fileFake], "ARCHIVO_VISTA", vista, [exifOverride]);
  } catch (err) {
    mostrarToast("Error leyendo foto de galería: " + (err.message || err));
  }
};

// ==================== MODAL POTENCIA MINIMALISTA ====================
function abrirModalPotenciaMinimalista(card) {
  const wrap = document.getElementById("potThumbsWrap");
  const grid = document.getElementById("potThumbsGrid");
  grid.innerHTML = "";

  const candidatas = card.fotos.filter(f => f.vista === "Abierta" || f.vista === "Cerrada");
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

// ==================== CREACIÓN DE TARJETAS Y PROCESADO DE FOTOS ====================
function crearTarjetaNueva(opts = {}) {
  const tipo = opts.tipo || "CTO";
  const numNodo = opts.numNodo || 1;
  const numCaja = opts.numCaja || 1;
  const pueblo = opts.pueblo || "";
  const provincia = opts.provincia || (pueblo ? obtenerProvinciaDePueblo(pueblo) : "");
  const prefijoRA = opts.prefijoRA || obtenerPrefijoDePueblo(pueblo);
  // NUNCA inventar "01-01": si no viene código confirmado, nace vacía ("Sin asignar")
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
  return APP_DATA.cards[APP_DATA.cards.length - 1] || null;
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
  mostrarToast(`Procesando ${files.length} foto(s)...`, 1800);
  const esExtra = APP_DATA.proximaFotoEsExtra;
  APP_DATA.proximaFotoEsExtra = false;

  const itemsPreparados = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const exif = (exifOverrides && exifOverrides[i]) ? exifOverrides[i] : await leerExifFoto(file);

    if (origen === "CAMARA" && exif.lat === null && FTTH_STATE.gpsLive.ok) {
      exif.lat = FTTH_STATE.gpsLive.lat;
      exif.lng = FTTH_STATE.gpsLive.lng;
    }

    const compDrive = await comprimirImagen(file, 1280, 0.72, false);
    const compOcr = await comprimirImagen(file, 960, 0.72, true);

    const blobId = generarUid("blob");
    await idbSet("blobs", blobId, compDrive.blob);
    asegurarBlobUrl(blobId, compDrive.blob);

    itemsPreparados.push({
      file,
      exif,
      blobId,
      ocrBase64: compOcr.base64,
      blurScore: compDrive.blurScore,
      esBorrosa: compDrive.blurScore < 35
    });
  }

  // Ordenar paquete: por fecha EXIF real si la traen, si no por nombre (WA0001...)
  if (origen === "PAQUETE" && itemsPreparados.length > 1) {
    const tienenExifReal = itemsPreparados.some(x => x.exif.hasExifDate);
    if (tienenExifReal) {
      itemsPreparados.sort((a, b) => {
        if (a.exif.hasExifDate && b.exif.hasExifDate) return (a.exif.dateMs || 0) - (b.exif.dateMs || 0);
        if (a.exif.hasExifDate) return -1;
        if (b.exif.hasExifDate) return 1;
        return (a.exif.fileName || "").localeCompare(b.exif.fileName || "", undefined, { numeric: true });
      });
    } else {
      itemsPreparados.sort((a, b) => (a.exif.fileName || "").localeCompare(b.exif.fileName || "", undefined, { numeric: true }));
    }
  }

  const fotosParaOcr = [];

  for (let i = 0; i < itemsPreparados.length; i++) {
    const it = itemsPreparados[i];
    const vistaAsignada = origen === "PAQUETE" ? adivinarVistaInicialPaquete(i) : vistaFija;

    const fotoObj = {
      id: generarUid("f"),
      clientUploadId: generarUid("up"),
      blobId: it.blobId,
      vista: vistaAsignada,
      vistaFijadaManual: origen !== "PAQUETE",
      esExtraMismaVista: esExtra,
      usarParaPotencia: false,
      lat: it.exif.lat,
      lng: it.exif.lng,
      dateMs: it.exif.dateMs,
      hasExifDate: Boolean(it.exif.hasExifDate),
      fileName: it.exif.fileName,
      esBorrosa: it.esBorrosa,
      ocrEstado: "pendiente",
      ocrCodigo: null,
      ocrTipo: null,
      ocrRawDescartado: "",
      ocrErrorDetalle: "",
      ocrMotor: "",
      ocrBase64Temp: it.ocrBase64
    };

    const cardDestino = elegirOCrearTarjetaParaFoto(fotoObj);
    cardDestino.fotos.push(fotoObj);

    if (fotoObj.lat !== null && fotoObj.lng !== null) {
      if (cardDestino.lat === null) {
        cardDestino.lat = fotoObj.lat;
        cardDestino.lng = fotoObj.lng;
      }
      if (!cardDestino.pueblo) {
        const match = buscarPuebloYCercanosPorGps(fotoObj.lat, fotoObj.lng);
        if (match && match.pueblo) {
          cardDestino.pueblo = match.pueblo;
          cardDestino.provincia = match.provincia;
          cardDestino.prefijoRA = obtenerPrefijoDePueblo(match.pueblo);
        }
      }
    }

    APP_DATA.activeCardId = cardDestino.id;
    evaluarCruceDxfDeTarjeta(cardDestino);
    fotosParaOcr.push({ fotoId: fotoObj.id, origen, esPaquete: origen === "PAQUETE" });
  }

  await guardarSnapshotHistorial();
  await guardarSesionYRender();

  encolarFotosParaOcr(fotosParaOcr);
}

function adivinarVistaInicialPaquete(idx) {
  const ciclo = ["Cerrada", "Abierta", "Potencia", "Panorámica"];
  return ciclo[idx % ciclo.length];
}

// Regla única de entrada física: mismo lugar (<=25 m) y misma franja (<=4 min)
function elegirOCrearTarjetaParaFoto(fotoObj) {
  if (APP_DATA.modoCompletar) {
    const c = APP_DATA.cards.find(x => x.id === APP_DATA.modoCompletar.cardId);
    if (c) return c;
  }

  if (APP_DATA.cards.length === 0) {
    const nueva = crearTarjetaNueva({ lat: fotoObj.lat, lng: fotoObj.lng });
    APP_DATA.cards.push(nueva);
    return nueva;
  }

  // Si la foto trae GPS o fecha EXIF, comprobar primero si encaja con la tarjeta activa
  const actual = obtenerTarjetaActiva();
  const encajaConTarjeta = (card) => {
    const ref = card.fotos[card.fotos.length - 1];
    if (!ref) return true;
    if (fotoObj.lat !== null && ref.lat !== null) {
      if (distanciaMetros(fotoObj.lat, fotoObj.lng, ref.lat, ref.lng) > 25) return false;
    }
    if (fotoObj.hasExifDate && ref.hasExifDate && fotoObj.dateMs && ref.dateMs) {
      if (Math.abs(fotoObj.dateMs - ref.dateMs) > 4 * 60000) return false;
    }
    return true;
  };

  if (actual && encajaConTarjeta(actual)) return actual;

  // Buscar si encaja con alguna otra tarjeta ya abierta (ej. si volviste a una caja o fotos desordenadas)
  if (fotoObj.lat !== null || fotoObj.hasExifDate) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const c = APP_DATA.cards[i];
      if (!c.separadaManual && encajaConTarjeta(c)) return c;
    }
  }

  const nueva = crearTarjetaNueva({ lat: fotoObj.lat, lng: fotoObj.lng });
  APP_DATA.cards.push(nueva);
  return nueva;
}

// ==================== MOTOR OCR HÍBRIDO (ML KIT NATIVO + GEMINI SERVIDOR) ====================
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
    }, 4000);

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

function encolarFotosParaOcr(lista) {
  lista.forEach(item => APP_DATA.ocrQueue.push(item));
  if (!APP_DATA.ocrRunning) procesarColaOcr();
}

async function procesarColaOcr() {
  if (APP_DATA.ocrRunning) return;
  APP_DATA.ocrRunning = true;
  const hint = document.getElementById("ocrStatusHint");
  const totalInicial = APP_DATA.ocrQueue.length;
  let procesadas = 0;
  let primerErrorMostrado = false;

  while (APP_DATA.ocrQueue.length > 0) {
    const job = APP_DATA.ocrQueue.shift();
    procesadas++;

    const found = buscarFotoEnTarjetas(job.fotoId);
    if (!found) continue;
    const { card, foto } = found;

    let b64 = foto.ocrBase64Temp;
    if (!b64) {
      const blob = await idbGet("blobs", foto.blobId);
      if (blob) {
        const c = await comprimirImagen(blob, 960, 0.72, true);
        b64 = c.base64;
      }
    }
    if (!b64) continue;

    const tieneMlKit = Boolean(window.AndroidFTTH && typeof window.AndroidFTTH.ocrBase64 === "function");
    const forzarGemini = Boolean(job.forzarIA);
    const esPaquete = Boolean(job.esPaquete);

    // En fotos individuales (cámara/galería de 1 vista), no hace falta leer Panorámica ni Potencia
    if (!forzarGemini && !esPaquete && (foto.vista === "Panorámica" || foto.vista === "Potencia")) {
      foto.ocrEstado = "sin_codigo";
      continue;
    }

    foto.ocrEstado = "leyendo";
    foto.ocrErrorDetalle = "";
    if (hint) hint.textContent = `⏳ OCR ${procesadas}/${Math.max(totalInicial, procesadas + APP_DATA.ocrQueue.length)}...`;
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

    // NIVEL 2: Gemini en servidor (PC, paquetes, botón ✨ IA, o si ML Kit falló en Cerrada)
    const debeLlamarGemini =
      navigator.onLine &&
      FTTH_STATE.pin &&
      (forzarGemini || esPaquete || !tieneMlKit || (!infoDetectada && foto.vista === "Cerrada"));

    if (debeLlamarGemini && (!infoDetectada || esPaquete || forzarGemini)) {
      let intentos = 0;
      while (intentos < 2) {
        intentos++;
        try {
          const res = await apiPost({ action: "ocrDigitos", base64: b64 }, 30000);
          if (res && res.ok) {
            if (!infoDetectada && res.info) infoDetectada = res.info;
            if (res.vista) vistaDetectada = res.vista;
            if (!infoDetectada && res.rawDescartado) rawDescartado = res.rawDescartado;
            motorUsado = infoDetectada && motorUsado === "ML Kit" ? "ML Kit + Gemini" : "Gemini";
            break;
          } else if (res && res.rateLimit && intentos === 1) {
            if (hint) hint.textContent = "⏳ Pausa límite API...";
            await new Promise(r => setTimeout(r, 3500));
            continue;
          } else {
            foto.ocrEstado = "error";
            foto.ocrErrorDetalle = (res && (res.errorDetalle || res.error)) || "Error desconocido de Gemini";
            if (!primerErrorMostrado) {
              primerErrorMostrado = true;
              mostrarToast("Error OCR: " + foto.ocrErrorDetalle, 5000);
            }
            break;
          }
        } catch (err) {
          foto.ocrEstado = "error";
          foto.ocrErrorDetalle = err.message || "Error de red";
          if (!primerErrorMostrado) {
            primerErrorMostrado = true;
            mostrarToast("Error red OCR: " + foto.ocrErrorDetalle, 5000);
          }
          break;
        }
      }
      if (APP_DATA.ocrQueue.length > 0) {
        await new Promise(r => setTimeout(r, 350));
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

    // ACTUALIZACIÓN EN VIVO: nombra la tarjeta inmediatamente en cuanto lee cada foto
    recalcularIdentidadYAlertasTarjeta(card);
    renderTarjetas();
  }

  // CONSOLIDACIÓN FINAL ÚNICA Y ORDENADA
  consolidarTarjetasTrasOcr();

  await guardarSesionYRender();
  APP_DATA.ocrRunning = false;
  if (hint) hint.textContent = "OCR listo";
}

// ==================== CONSOLIDACIÓN ÚNICA POST-OCR (3 PASOS EN ORDEN) ====================
function consolidarTarjetasTrasOcr() {
  // PASO 1: Asegurar identidad real de todas las tarjetas antes de mover o fusionar nada
  APP_DATA.cards.forEach(c => recalcularIdentidadYAlertasTarjeta(c));

  // PASO 2: Partir cualquier tarjeta donde hayan caído 2 o más códigos OCR distintos (portales pegados o lote WhatsApp)
  const trasSeparar = [];
  for (const card of APP_DATA.cards) {
    if (!card || card.bloqueadaCompletar || card.separadaManual || card.fotos.length <= 1) {
      if (card) trasSeparar.push(card);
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
      if (f.ocrCodigo) {
        getGrupo(f.ocrCodigo).push(f);
        return;
      }
      // 2.1 Por GPS (<= 30 m)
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
      // 2.2 Por hora EXIF real (<= 4 min)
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
      // 2.3 Por secuencia (WhatsApp): ancla anterior o siguiente según vista faltante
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
  APP_DATA.cards = trasSeparar.filter(c => c.fotos.length > 0);

  // PASO 3A: Recoger fotos sueltas que quedaron en tarjetas "Sin asignar" si encajan por GPS+hora con una tarjeta confirmada
  const confirmadas = APP_DATA.cards.filter(c => Boolean(c.codigo) && !c.separadaManual);
  if (confirmadas.length > 0) {
    for (let i = APP_DATA.cards.length - 1; i >= 0; i--) {
      const card = APP_DATA.cards[i];
      if (card.codigo || card.separadaManual || card.bloqueadaCompletar) continue;

      const sobran = [];
      for (const f of card.fotos) {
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

  // PASO 3B: Fusionar SOLO tarjetas que tengan el MISMO código real NO VACÍO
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

  // PASO 3C: Recalcular alertas y evitar vistas repetidas accidentales en CTOs
  APP_DATA.cards.forEach(c => {
    recalcularIdentidadYAlertasTarjeta(c);
    evitarVistasDuplicadasEnCto(c);
  });

  if (APP_DATA.cards.length > 0 && !APP_DATA.cards.some(c => c.id === APP_DATA.activeCardId)) {
    APP_DATA.activeCardId = APP_DATA.cards[APP_DATA.cards.length - 1].id;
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
    alertas.push(`Abierta lee ${codAbi} ≠ Cerrada ${codCer} (manda Cerrada).`);
  }

  const desc = card.fotos.filter(f => f.ocrRawDescartado).map(f => `"${f.ocrRawDescartado}"`);
  if (desc.length > 0) {
    alertas.push(`Descartado formato inválido/otra operadora: ${desc.join(", ")}.`);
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
        if (!ptLeido) {
          const masCerc = cercanos40[0];
          const suf = masCerc ? ` (en el plano aquí está ${masCerc.codigo} a ${Math.round(masCerc.dist)} m)` : "";
          alertas.push(`Etiqueta ${card.codigo} no existe en el plano .DXF de ${card.pueblo}${suf}.`);
        } else {
          const distAlLeido = distanciaMetros(lat, lng, ptLeido.lat, ptLeido.lng);
          if (distAlLeido > 80) {
            const masCerc = cercanos40[0];
            const suf = masCerc ? ` · Plano marca ${masCerc.codigo} a ${Math.round(masCerc.dist)} m` : "";
            alertas.push(`Etiqueta ${card.codigo} está a ${Math.round(distAlLeido)} m del GPS${suf}.`);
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

function leerTarjetaConIA(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card || !card.fotos.length) return;
  if (!navigator.onLine) {
    mostrarToast("Sin internet para consultar Gemini IA");
    return;
  }
  card.editadoManual = false;
  const jobs = card.fotos.map(f => ({
    fotoId: f.id,
    origen: "MANUAL_IA",
    forzarIA: true,
    esPaquete: card.fotos.length > 1
  }));
  encolarFotosParaOcr(jobs);
  mostrarToast(`Analizando ${card.fotos.length} foto(s) con Gemini IA...`);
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
}

// ==================== RENDERIZADO DE CAPTURA (4 CHIPS HORIZONTALES) ====================
function actualizarBotonesSuperiores() {
  const card = obtenerTarjetaActiva();
  const vistasHechas = new Set();

  if (card) {
    card.fotos.forEach(f => {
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

  const totalFotos = APP_DATA.cards.reduce((acc, c) => acc + c.fotos.length, 0);
  if (btnSubir) {
    btnSubir.style.display = totalFotos > 0 ? "block" : "none";
    btnSubir.textContent = `✅ Subir ${totalFotos} foto(s) a Google Drive`;
  }
  if (btnRest) btnRest.style.display = APP_DATA.cards.length > 0 ? "inline-flex" : "none";

  const sinPuebloCount = APP_DATA.cards.filter(c => !c.pueblo && c.fotos.length > 0).length;
  if (bannerMasivo) {
    bannerMasivo.style.display = sinPuebloCount >= 2 ? "flex" : "none";
  }

  actualizarBotonesSuperiores();

  if (APP_DATA.cards.length === 0) {
    cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-6">Haz una foto o añade un paquete para empezar.</div>`;
    return;
  }

  cont.innerHTML = "";

  APP_DATA.cards.forEach(card => {
    const el = document.createElement("div");
    el.className = "element-card";
    el.onclick = () => {
      if (APP_DATA.activeCardId !== card.id) {
        APP_DATA.activeCardId = card.id;
        actualizarBotonesSuperiores();
      }
    };

    const tipoTxt = etiquetaTipoElemento(card.tipo);
    const codigoDisplay = card.codigo || "Sin asignar";
    const codigoColorCls = card.codigo ? "title-code-part" : "title-code-part !text-amber-300";
    const ruletaOpen = APP_DATA.ruletaAbiertaCardId === card.id;
    const estadoPueblo = card.pueblo ? `📍 ${card.pueblo}` : "⚠️ Elegir pueblo";
    const clasePueblo = card.pueblo ? "pueblo-pill" : "pueblo-pill sin-gps";
    const menuPuebloId = `menuPueblo_${card.id}`;

    const reqTxt = evaluarProgresoLocalTarjeta(card);

    let html = `
      <div class="element-header">
        <button type="button" class="element-title-btn ${ruletaOpen ? "open" : ""}" onclick="event.stopPropagation(); toggleRuletaCodigo('${card.id}')">
          <span class="title-type-part">${escapeHtml(tipoTxt)}   </span><span class="${codigoColorCls}">${escapeHtml(codigoDisplay)}</span>
        </button>

        <div class="flex items-center gap-1.5 relative">
          <button type="button" class="btn-ia-mini" onclick="event.stopPropagation(); leerTarjetaConIA('${card.id}')" title="Analizar con Gemini IA">✨ IA</button>
          <button type="button" class="${clasePueblo}" onclick="abrirMenuPueblo(event, '${menuPuebloId}', 'CARD:${card.id}')">${escapeHtml(estadoPueblo)} ▾</button>
          <div id="${menuPuebloId}" class="custom-dd-menu" onclick="event.stopPropagation()"></div>
        </div>
      </div>
    `;

    if (ruletaOpen) {
      html += construirHtmlRuletaCabecera(card);
    }

    if (card.alertas && card.alertas.length > 0) {
      html += `<div class="alert-incongruence">${card.alertas.map(a => `⚠️ ${escapeHtml(a)}`).join("<br>")}</div>`;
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
        <span class="text-[10.5px] text-zinc-500 font-mono">${card.fotos.length} foto(s)</span>
      </div>
    `;

    const vistasDisp = card.tipo === "CTO" ? VISTAS_CTO : VISTAS_NO_CTO;
    const gridChipClass = card.tipo === "CTO" ? "view-chips-4" : "view-chips-3";

    html += `<div class="thumbs">`;
    card.fotos.forEach((f, idxFoto) => {
      const url = APP_DATA.blobUrls.get(f.blobId) || "";
      let badgeOcr = "";
      if (f.ocrEstado === "leyendo") {
        badgeOcr = `<span class="ocr-badge">⏳ OCR</span>`;
      } else if (f.ocrEstado === "ok" && f.ocrCodigo) {
        badgeOcr = `<span class="ocr-badge">${escapeHtml(f.ocrCodigo)}</span>`;
      } else if (f.ocrEstado === "descartado") {
        badgeOcr = `<span class="ocr-badge err" onclick="event.stopPropagation(); mostrarToast('Descartado: ${escapeHtml(f.ocrRawDescartado)}', 4000)">⚠️ Inválido</span>`;
      } else if (f.ocrEstado === "error") {
        const errMsg = escapeHtml(f.ocrErrorDetalle || "Error leyendo con IA");
        badgeOcr = `<span class="ocr-badge err" onclick="event.stopPropagation(); mostrarToast('${errMsg}', 5000)">⚠️ Error OCR</span>`;
      }

      const badgeBlur = f.esBorrosa ? `<span class="blur-badge">⚠️ Borrosa</span>` : "";
      const menuDotsId = `dots_${card.id}_${f.id}`;

      const chipsHtml = vistasDisp.map(v => {
        const active = f.vista === v.val ? "active" : "";
        return `<div class="v-chip ${active}" onclick="event.stopPropagation(); cambiarVistaFotoChip('${card.id}', '${f.id}', '${v.val}')">${v.short}</div>`;
      }).join("");

      const potBtnHtml = (card.tipo === "CTO" && (f.vista === "Abierta" || f.vista === "Cerrada"))
        ? `<button type="button" class="btn-potencia-mini ${f.usarParaPotencia ? "active" : ""}" onclick="event.stopPropagation(); togglePotenciaEnFoto('${card.id}', '${f.id}')">${f.usarParaPotencia ? "⚡ Con potencia ✓" : "⚡ + Potencia"}</button>`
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
    inicializarScrollRuletaCabecera(APP_DATA.ruletaAbiertaCardId);
  }
}

function evaluarProgresoLocalTarjeta(card) {
  const tiene = v => card.fotos.some(f => f.vista === v);
  const tienePot = tiene("Potencia") || card.fotos.some(f => f.usarParaPotencia);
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

// Cambio de vista con INTERCAMBIO AUTOMÁTICO en CTOs (nunca deja dos Cerrada ni dos Abierta)
function cambiarVistaFotoChip(cardId, fotoId, nuevaVista) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;

  const vistaAnterior = foto.vista;
  if (vistaAnterior === nuevaVista) return;

  if (card.tipo === "CTO" && !foto.esExtraMismaVista) {
    const otraConMismaVista = card.fotos.find(
      f => f.id !== foto.id && f.vista === nuevaVista && !f.esExtraMismaVista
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
}

function togglePotenciaEnFoto(cardId, fotoId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  const foto = card && card.fotos.find(f => f.id === fotoId);
  if (!card || !foto) return;
  const nuevo = !foto.usarParaPotencia;
  card.fotos.forEach(f => { f.usarParaPotencia = false; });
  foto.usarParaPotencia = nuevo;
  guardarSesionYRender();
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
  const lista = card.fotos.map(f => ({
    src: APP_DATA.blobUrls.get(f.blobId) || "",
    caption: `${etiquetaTipoElemento(card.tipo)} ${card.codigo || "Sin asignar"} · ${f.vista}${f.usarParaPotencia ? " con potencia" : ""}`
  }));
  abrirZoomLista(lista, idxFoto);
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
    b.innerHTML = `<span class="font-mono font-bold text-sky-300">${escapeHtml(etiquetaTipoElemento(dest.tipo))} ${escapeHtml(dest.codigo || "Sin asignar")}</span><span class="text-zinc-400 text-[11px]">${escapeHtml(dest.pueblo || "Sin pueblo")} · ${dest.fotos.length} foto(s)</span>`;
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
  dest.fotos.push(foto);
  if (orig.fotos.length === 0) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== origId);
  } else {
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(dest);
  evitarVistasDuplicadasEnCto(dest);
  guardarSesionYRender();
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
  const nueva = crearTarjetaNueva({
    tipo: info ? info.tipo : orig.tipo,
    numNodo: info ? info.numNodo : orig.numNodo,
    numCaja: info ? info.numCaja : Math.min(99, orig.numCaja + 1),
    prefijoRA: info ? info.prefijo : orig.prefijoRA,
    codigo: info ? info.codigo : "",
    pueblo: orig.pueblo,
    provincia: orig.provincia,
    lat: foto.lat,
    lng: foto.lng,
    separadaManual: true
  });
  nueva.fotos.push(foto);
  APP_DATA.cards.push(nueva);

  if (orig.fotos.length === 0) {
    APP_DATA.cards = APP_DATA.cards.filter(c => c.id !== cardId);
  } else {
    recalcularIdentidadYAlertasTarjeta(orig);
  }
  recalcularIdentidadYAlertasTarjeta(nueva);
  APP_DATA.activeCardId = nueva.id;
  guardarSesionYRender();
}

function anadirOtraFotoMismaVista(cardId, vista) {
  cerrarFlotantes();
  APP_DATA.activeCardId = cardId;
  APP_DATA.vistaPendienteInput = vista;
  APP_DATA.proximaFotoEsExtra = true;
  document.getElementById("camInput")?.click();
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
}

// ==================== RULETA DE CABECERA (HASTA 99-99) ====================
function toggleRuletaCodigo(cardId) {
  APP_DATA.ruletaAbiertaCardId = APP_DATA.ruletaAbiertaCardId === cardId ? null : cardId;
  renderTarjetas();
}

function confirmarCodigoDesdeRuleta(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;
  card.editadoManual = true;
  card.codigo = construirCodigoElemento(card.tipo, card.numNodo, card.numCaja, card.prefijoRA);
  APP_DATA.ruletaAbiertaCardId = null;
  evaluarCruceDxfDeTarjeta(card);
  guardarSesionYRender();
}

function construirHtmlRuletaCabecera(card) {
  const tipos = [
    { v: "CTO", l: "CTO" },
    { v: "EMPALME_RD", l: "Emp. RD" },
    { v: "EMPALME_RA", l: "Emp. RA" },
    { v: "NODO", l: "Nodo" }
  ];

  const col2Label = card.tipo === "EMPALME_RA" ? "Prefijo" : "Nodo";
  const col2Items = card.tipo === "EMPALME_RA"
    ? PREFIJOS_OFICIALES.map(p => ({ v: p, l: p }))
    : Array.from({ length: 99 }, (_, i) => {
        const s = String(i + 1).padStart(2, "0");
        return { v: String(i + 1), l: s };
      });

  const col3Desactivada = card.tipo === "NODO";
  const col3Items = Array.from({ length: 99 }, (_, i) => {
    const s = String(i + 1).padStart(2, "0");
    return { v: String(i + 1), l: s };
  });

  const renderDrum = (id, items, selectedVal) => `
    <div class="wheel-drum-wrap">
      <div class="wheel-drum" id="${id}">
        <div class="wheel-spacer"></div>
        ${items.map(it =>
          `<div class="wheel-item ${String(it.v) === String(selectedVal) ? "selected" : ""}" data-val="${it.v}" onclick="seleccionarItemRuleta('${card.id}', '${id}', '${it.v}')">${it.l}</div>`
        ).join("")}
        <div class="wheel-spacer"></div>
      </div>
    </div>
  `;

  const previewCod = construirCodigoElemento(card.tipo, card.numNodo, card.numCaja, card.prefijoRA);

  return `
    <div class="wheel-drawer" onclick="event.stopPropagation()">
      <div class="wheel-grid">
        <div>
          <div class="wheel-col-label">Tipo</div>
          ${renderDrum(`wd_tipo_${card.id}`, tipos, card.tipo)}
        </div>
        <div>
          <div class="wheel-col-label">${col2Label}</div>
          ${renderDrum(`wd_col2_${card.id}`, col2Items, card.tipo === "EMPALME_RA" ? card.prefijoRA : card.numNodo)}
        </div>
        <div style="${col3Desactivada ? "opacity:0.25; pointer-events:none;" : ""}">
          <div class="wheel-col-label">Nº</div>
          ${renderDrum(`wd_col3_${card.id}`, col3Items, card.numCaja)}
        </div>
      </div>
      <div class="mt-2 text-center">
        <button type="button" class="small-btn !bg-sky-600/80 !border-none !text-white !px-4" onclick="confirmarCodigoDesdeRuleta('${card.id}')">✓ Fijar ${escapeHtml(previewCod)}</button>
      </div>
    </div>
  `;
}

function inicializarScrollRuletaCabecera(cardId) {
  const card = APP_DATA.cards.find(c => c.id === cardId);
  if (!card) return;

  const setupDrum = (drumId, onChange) => {
    const drum = document.getElementById(drumId);
    if (!drum) return;
    const sel = drum.querySelector(".wheel-item.selected");
    if (sel) drum.scrollTop = sel.offsetTop - 32;

    let timer = null;
    drum.onscroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const idx = Math.round(drum.scrollTop / 32);
        const items = drum.querySelectorAll(".wheel-item");
        const target = items[Math.max(0, Math.min(items.length - 1, idx))];
        if (target) {
          items.forEach(i => i.classList.remove("selected"));
          target.classList.add("selected");
          onChange(target.getAttribute("data-val"));
        }
      }, 90);
    };
  };

  setupDrum(`wd_tipo_${cardId}`, val => {
    if (card.tipo === val) return;
    card.tipo = val;
    card.editadoManual = true;
    card.codigo = construirCodigoElemento(card.tipo, card.numNodo, card.numCaja, card.prefijoRA);
    evaluarCruceDxfDeTarjeta(card);
    guardarSesionYRender();
  });

  setupDrum(`wd_col2_${cardId}`, val => {
    if (card.tipo === "EMPALME_RA") {
      if (card.prefijoRA === val) return;
      card.prefijoRA = val;
    } else {
      const n = Number(val);
      if (card.numNodo === n) return;
      card.numNodo = n;
    }
    card.editadoManual = true;
    card.codigo = construirCodigoElemento(card.tipo, card.numNodo, card.numCaja, card.prefijoRA);
    evaluarCruceDxfDeTarjeta(card);
    renderTarjetas();
    guardarSesionLocal();
  });

  setupDrum(`wd_col3_${cardId}`, val => {
    const n = Number(val);
    if (card.numCaja === n) return;
    card.numCaja = n;
    card.editadoManual = true;
    card.codigo = construirCodigoElemento(card.tipo, card.numNodo, card.numCaja, card.prefijoRA);
    evaluarCruceDxfDeTarjeta(card);
    renderTarjetas();
    guardarSesionLocal();
  });
}

function seleccionarItemRuleta(cardId, drumId, val) {
  const drum = document.getElementById(drumId);
  if (!drum) return;
  const item = drum.querySelector(`.wheel-item[data-val="${val}"]`);
  if (item) drum.scrollTo({ top: item.offsetTop - 32, behavior: "smooth" });
}

// ==================== SELECCIÓN DE PUEBLOS ====================
window.onPuebloSeleccionado = function (contexto, provincia, pueblo) {
  if (contexto === "ESTADO_RED") {
    APP_DATA.listado.pueblo = pueblo;
    APP_DATA.listado.provincia = provincia;
    APP_DATA.listado.filtroNodo = "TODOS";
    APP_DATA.listado.expandidoCodigo = null;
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
    mostrarToast(`Aplicado ${pueblo} a ${n} caja(s)`);
    return;
  }

  if (contexto === "MODAL_MOVER" && APP_DATA.moverModalCtx) {
    APP_DATA.moverModalCtx.puebloDestino = pueblo;
    APP_DATA.moverModalCtx.provinciaDestino = provincia;
    document.getElementById("txtMoverPueblo").textContent = `${pueblo} (${provincia})`;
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
    }
  }
};

// ==================== SUBIDA A DRIVE Y COLA OFFLINE ====================
async function abrirConfirmacionSubida() {
  if (APP_DATA.subiendo) return;
  const tarjetasConFotos = APP_DATA.cards.filter(c => c.fotos.length > 0);
  if (!tarjetasConFotos.length) return;

  const faltanPueblo = tarjetasConFotos.filter(c => !c.pueblo);
  const faltanCodigo = tarjetasConFotos.filter(c => !c.codigo);
  const listaEl = document.getElementById("listaConfirmarSubida");
  const avisoBloq = document.getElementById("avisoBloqueoSubida");
  const btnOk = document.getElementById("btnEjecutarSubidaConfirmada");

  listaEl.innerHTML = `<div class="text-center text-zinc-400 text-[12px] py-3">Comprobando fotos existentes en Drive...</div>`;
  avisoBloq.style.display = "none";
  btnOk.disabled = true;
  document.getElementById("confirmarSubidaModal").style.display = "flex";

  const consultas = [];
  const modosPorFoto = {};

  tarjetasConFotos.forEach(c => {
    const conteoLocalVistas = {};
    c.fotos.forEach(f => {
      const vistaReal = (c.tipo === "CTO" && f.usarParaPotencia && (f.vista === "Abierta" || f.vista === "Cerrada"))
        ? `${f.vista} con potencia`
        : f.vista;
      conteoLocalVistas[vistaReal] = (conteoLocalVistas[vistaReal] || 0) + 1;
      modosPorFoto[f.id] = conteoLocalVistas[vistaReal] > 1 ? "mantener" : "sustituir";

      if (c.pueblo && c.codigo && conteoLocalVistas[vistaReal] === 1) {
        consultas.push({
          key: f.id,
          provincia: c.provincia || obtenerProvinciaDePueblo(c.pueblo),
          pueblo: c.pueblo,
          codigo: c.codigo,
          vista: vistaReal
        });
      }
    });
  });

  let duplicadosDrive = {};
  if (navigator.onLine && consultas.length > 0 && faltanPueblo.length === 0 && faltanCodigo.length === 0) {
    try {
      const res = await apiPost({ action: "verificarDuplicados", consultas }, 18000);
      if (res && res.duplicados) duplicadosDrive = res.duplicados;
    } catch (_) {}
  }

  APP_DATA.confirmacionPendiente = { tarjetas: tarjetasConFotos, modosPorFoto, duplicadosDrive };

  listaEl.innerHTML = "";
  tarjetasConFotos.forEach(c => {
    const box = document.createElement("div");
    box.className = "bg-zinc-950 border border-white/10 rounded-xl p-2.5";

    const puebloTxt = c.pueblo ? `📍 ${escapeHtml(c.pueblo)}` : `⚠️ SIN PUEBLO`;
    const codTxt = c.codigo ? `${escapeHtml(etiquetaTipoElemento(c.tipo))} ${escapeHtml(c.codigo)}` : `⚠️ SIN CÓDIGO`;
    let inner = `
      <div class="flex justify-between items-center mb-1.5">
        <span class="font-mono font-bold ${c.codigo ? "text-sky-300" : "text-red-400"} text-[13px]">${codTxt}</span>
        <span class="text-[11px] font-semibold ${c.pueblo ? "text-zinc-300" : "text-red-400"}">${puebloTxt}</span>
      </div>
      <div class="text-[11px] text-zinc-400">${c.fotos.map(f => `${escapeHtml(f.vista)}${f.usarParaPotencia ? " +⚡" : ""}`).join(" · ")}</div>
    `;

    c.fotos.forEach(f => {
      const dup = duplicadosDrive[f.id];
      if (dup && dup.existe) {
        inner += `
          <div class="dup-box">
            <div class="text-amber-200 font-semibold mb-1">⚠️ Ya existe en Drive: ${escapeHtml(dup.fileName)}</div>
            <div class="grid grid-cols-2 gap-1.5">
              <button type="button" id="dupSust_${f.id}" class="small-btn justify-center !py-1 !text-[10.5px] !bg-amber-600/80 !border-none !text-white" onclick="setModoDuplicadoSubida('${f.id}', 'sustituir')">Sustituir</button>
              <button type="button" id="dupMant_${f.id}" class="small-btn justify-center !py-1 !text-[10.5px]" onclick="setModoDuplicadoSubida('${f.id}', 'mantener')">Mantener ambas (2)</button>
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
    if (faltanCodigo.length > 0) msgs.push(`${faltanCodigo.length} caja(s) sin código asignado`);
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
    c.fotos.forEach(f => {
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

  await procesarColaDeSubida(cola, false);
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
      msgEst.textContent = `⚠️ ${subidasOk} subidas · ${fallidas.length} guardadas en cola offline (se reintentarán al volver cobertura).`;
    }
    mostrarToast(`📡 ${fallidas.length} foto(s) en cola offline`);
  }

  setTimeout(() => { if (barBox) barBox.style.display = "none"; }, 1800);
  if (btnSubir) btnSubir.disabled = false;
  if (wakeLock) try { await wakeLock.release(); } catch (_) {}
  APP_DATA.subiendo = false;
}

async function reintentarSubidaPendienteOffline() {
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

// ==================== PERSISTENCIA SESIÓN LOCAL E HISTORIAL 5/5 ====================
function serializarTarjetasParaGuardar(cards) {
  return cards.map(c => ({
    ...c,
    fotos: c.fotos.map(f => {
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
        fotosValidas.push(f);
      }
    }
    c.fotos = fotosValidas;
  }
  APP_DATA.cards = saved.filter(c => c.fotos.length > 0);
  if (APP_DATA.cards.length > 0) APP_DATA.activeCardId = APP_DATA.cards[APP_DATA.cards.length - 1].id;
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
  const totalFotos = APP_DATA.cards.reduce((a, c) => a + c.fotos.length, 0);
  if (totalFotos === 0) return;

  const snap = {
    id: generarUid("snap"),
    ts: Date.now(),
    resumen: APP_DATA.cards.map(c => c.codigo || "Sin asignar").slice(0, 4).join(", "),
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
        validas.push(f);
      }
    }
    c.fotos = validas;
  }
  APP_DATA.cards = clon.filter(c => c.fotos.length > 0);
  APP_DATA.activeCardId = APP_DATA.cards[0]?.id || null;
  document.getElementById("historialModal").style.display = "none";
  await guardarSesionYRender();
  mostrarToast("Estado recuperado del historial");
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
  mostrarToast("Captura limpia (guardada en Historial 5/5)");
}

async function limpiarBlobsNoUsados() {
  const activos = new Set();
  APP_DATA.cards.forEach(c => c.fotos.forEach(f => activos.add(f.blobId)));
  APP_DATA.colaOffline.forEach(x => activos.add(x.blobId));
  APP_DATA.historial.forEach(s => (s.cards || []).forEach(c => (c.fotos || []).forEach(f => activos.add(f.blobId))));
  await idbLimpiarBlobsHuerfanos(activos);
}

// ==================== MODO COMPLETAR Y TIRA SEPARADA DE FOTOS EN DRIVE ====================
window.iniciarCompletarElemento = async function (pueblo, codigo, tipo, lat, lng) {
  const info = normalizarCodigoStrict(codigo);
  const tipoFinal = tipo || (info ? info.tipo : "CTO");
  const provincia = obtenerProvinciaDePueblo(pueblo);

  let card = APP_DATA.cards.find(c => c.pueblo === pueblo && c.codigo === codigo);
  if (!card) {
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
    APP_DATA.cards.push(card);
  } else {
    card.editadoManual = true;
    card.bloqueadaCompletar = true;
  }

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
    actualizarBotonesSuperiores();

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

// ==================== CARGA PROGRESIVA DE MINIATURAS DE DRIVE (CACHÉ IDB) ====================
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

// ==================== PESTAÑA 3: LISTADO ESTILO EXCEL (3 COLUMNAS) ====================
let _fotosListadoExpandidoActuales = [];

function actualizarEtiquetaPuebloListado() {
  const el = document.getElementById("txtEstadoPueblo");
  if (el) el.textContent = `📍 ${APP_DATA.listado.pueblo} (${APP_DATA.listado.provincia})`;
}

async function cargarRegistroDrivePueblo(forzarEscaneo = false) {
  const pueblo = APP_DATA.listado.pueblo;
  const provincia = APP_DATA.listado.provincia || obtenerProvinciaDePueblo(pueblo);
  const cont = document.getElementById("contenedorListadoExcel");

  if (!forzarEscaneo && !FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
    const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
    if (cached && cached.elementos) {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = cached;
      poblarSelectorNodosListado();
      renderListadoExcel();
    }
  } else if (FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
    poblarSelectorNodosListado();
    renderListadoExcel();
  }

  if (!FTTH_STATE.pin || !navigator.onLine) return;

  if (forzarEscaneo && cont) {
    mostrarToast(`Escaneando Drive de ${pueblo}...`);
  }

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
      poblarSelectorNodosListado();
      renderListadoExcel();
      if (forzarEscaneo) mostrarToast("Listado actualizado desde Drive");
    }
  } catch (err) {
    if (forzarEscaneo) mostrarToast("Error actualizando: " + (err.message || "Sin red"));
  }
}

function construirFilasListadoPueblo(pueblo) {
  const reg = FTTH_STATE.registrosDrivePorPueblo[pueblo] || { elementos: {}, coordenadas: {} };
  const dicPueblo = FTTH_STATE.diccionarioGps.porPueblo?.[pueblo] || reg.coordenadas || {};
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

function poblarSelectorNodosListado() {
  const sel = document.getElementById("selFiltroNodoListado");
  if (!sel) return;
  const filas = construirFilasListadoPueblo(APP_DATA.listado.pueblo);
  const nodosSet = new Set(filas.map(f => f.nodo));
  const nodos = Array.from(nodosSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const prev = APP_DATA.listado.filtroNodo;
  sel.innerHTML = `<option value="TODOS">Todos (${filas.length})</option>`;
  nodos.forEach(n => {
    const opt = document.createElement("option");
    opt.value = n;
    opt.textContent = n;
    sel.appendChild(opt);
  });
  sel.value = nodos.includes(prev) ? prev : "TODOS";
  APP_DATA.listado.filtroNodo = sel.value;
}

function cambiarFiltroNodoListado(val) {
  APP_DATA.listado.filtroNodo = val;
  APP_DATA.listado.expandidoCodigo = null;
  renderListadoExcel();
}

function cambiarOrdenListado(modo) {
  APP_DATA.listado.orden = modo;
  document.getElementById("btnOrdenNodo").classList.toggle("active", modo === "NODO");
  document.getElementById("btnOrdenCerca").classList.toggle("active", modo === "CERCA");
  document.getElementById("col3HeaderListado").textContent = modo === "CERCA" ? "Dist." : "Nodo";
  renderListadoExcel();
}

function toggleOcultarCompletados() {
  APP_DATA.listado.ocultarCompletados = !APP_DATA.listado.ocultarCompletados;
  const btn = document.getElementById("btnOcultarCompletados");
  if (btn) {
    btn.classList.toggle("!bg-emerald-600/30", APP_DATA.listado.ocultarCompletados);
    btn.classList.toggle("!border-emerald-400/60", APP_DATA.listado.ocultarCompletados);
    btn.textContent = APP_DATA.listado.ocultarCompletados ? "👁️ Solo 🟠" : "👁️ Ocultar 🟢";
  }
  renderListadoExcel();
}

function renderListadoExcel() {
  const cont = document.getElementById("contenedorListadoExcel");
  const resumenEl = document.getElementById("resumenGlobalListado");
  if (!cont) return;

  let filas = construirFilasListadoPueblo(APP_DATA.listado.pueblo);
  if (APP_DATA.listado.filtroNodo !== "TODOS") {
    filas = filas.filter(f => f.nodo === APP_DATA.listado.filtroNodo);
  }

  const totalBase = filas.length;
  const totalVerdes = filas.filter(f => f.completo).length;
  const totalPend = totalBase - totalVerdes;

  if (resumenEl) {
    resumenEl.innerHTML = `Total: <b class="text-white">${totalBase}</b> · <span class="text-emerald-400 font-bold">🟢 ${totalVerdes}</span> · <span class="text-amber-400 font-bold">🟠 ${totalPend}</span>`;
  }

  if (APP_DATA.listado.ocultarCompletados) {
    filas = filas.filter(f => !f.completo);
  }

  if (APP_DATA.listado.orden === "CERCA") {
    filas.sort((a, b) => {
      const da = a.dist !== null ? a.dist : 99999999;
      const db = b.dist !== null ? b.dist : 99999999;
      return da - db || a.codigo.localeCompare(b.codigo);
    });
  } else {
    filas.sort((a, b) => (a.numNodo - b.numNodo) || (a.numCaja - b.numCaja) || a.codigo.localeCompare(b.codigo));
  }

  if (!filas.length) {
    cont.innerHTML = `<div class="text-center text-zinc-500 text-[12px] py-8">${totalBase > 0 ? "🎉 ¡Todo completado en este filtro!" : "Sin elementos en Drive ni en .DXF para este pueblo."}</div>`;
    return;
  }

  cont.innerHTML = "";
  filas.forEach(f => {
    const wrap = document.createElement("div");
    wrap.className = "excel-row-wrap";

    const vPills = f.tipo === "CTO"
      ? `
        <span class="ev-pill ${f.vistas.Abierta ? "ok" : "miss"}">A</span>
        <span class="ev-pill ${f.vistas.Cerrada ? "ok" : "miss"}">C</span>
        <span class="ev-pill ${f.vistas.Potencia ? "ok" : "miss"}">⚡</span>
        <span class="ev-pill ${f.vistas["Panorámica"] ? "ok" : "miss"}">P</span>
      `
      : `
        <span class="ev-pill ${f.vistas.Abierta ? "ok" : "miss"}">A</span>
        <span class="ev-pill ${f.vistas.Cerrada ? "ok" : "miss"}">C</span>
        <span class="ev-pill ${f.vistas["Panorámica"] ? "ok" : "miss"}">P</span>
      `;

    let col3 = f.nodo === "Empalmes RA" ? "RA" : `N-${String(f.numNodo).padStart(2, "0")}`;
    if (APP_DATA.listado.orden === "CERCA") {
      if (f.dist === null) col3 = "Sin GPS";
      else col3 = f.dist >= 1000 ? `${(f.dist / 1000).toFixed(1)} km` : `${f.dist} m`;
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
        <div class="text-right text-[11.5px] font-mono text-zinc-400">${escapeHtml(col3)}</div>
      </div>
    `;

    if (expandida) {
      const exp = document.createElement("div");
      exp.className = "excel-row-expanded";
      const faltanTxt = f.completo
        ? `<span class="text-emerald-400 font-semibold">✅ Completo (${f.numArchivos} foto(s) en Drive)</span>`
        : `<span class="text-amber-300 font-semibold">Faltan: ${escapeHtml(f.faltan.join(", "))}</span>`;

      const mapsLink = (f.lat !== null && f.lng !== null)
        ? `<a href="https://www.google.com/maps/search/?api=1&query=${f.lat},${f.lng}" target="_blank" class="small-btn">📍 Maps</a>`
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

    cont.appendChild(wrap);
  });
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

// ==================== MOVER / RENOMBRAR / BORRAR FOTOS YA EN DRIVE ====================
function abrirModalMoverFotoDrive(fileId, vistaActual, puebloOrigen, codigoOrigen) {
  cerrarFlotantes();
  const info = normalizarCodigoStrict(codigoOrigen) || { tipo: "CTO", numNodo: 1, numCaja: 1, prefijo: "" };
  const provOrigen = obtenerProvinciaDePueblo(puebloOrigen);

  APP_DATA.moverModalCtx = {
    fileId,
    puebloOrigen,
    provinciaOrigen: provOrigen,
    codigoOrigen,
    puebloDestino: puebloOrigen,
    provinciaDestino: provOrigen
  };

  document.getElementById("txtMoverPueblo").textContent = `${puebloOrigen} (${provOrigen})`;
  document.getElementById("inputNodoMover").value = String(info.numNodo || 1);
  document.getElementById("selTipoNuevoModal").value = info.tipo || "CTO";
  document.getElementById("inputNumElementoModal").value = String(info.numCaja || 1);

  const selV = document.getElementById("selMoverVista");
  const cleanVista = String(vistaActual || "Cerrada").replace(/\s+\d+$/, "").trim();
  selV.value = Array.from(selV.options).some(o => o.value === cleanVista) ? cleanVista : "Cerrada";

  document.getElementById("cajaColisionMover").style.display = "none";
  document.getElementById("botonesMoverNormal").style.display = "flex";
  document.getElementById("botonesMoverColision").style.display = "none";
  document.getElementById("moverFotoModal").style.display = "flex";
}

function cerrarModalMover() {
  document.getElementById("moverFotoModal").style.display = "none";
  APP_DATA.moverModalCtx = null;
}

async function confirmarAccionModalMover(modo) {
  const ctx = APP_DATA.moverModalCtx;
  if (!ctx) return;

  const tipo = document.getElementById("selTipoNuevoModal").value;
  const numNodo = Number(document.getElementById("inputNodoMover").value) || 1;
  const numCaja = Number(document.getElementById("inputNumElementoModal").value) || 1;
  const vista = document.getElementById("selMoverVista").value;
  const pref = obtenerPrefijoDePueblo(ctx.puebloDestino);
  const codigoDestino = construirCodigoElemento(tipo, numNodo, numCaja, pref);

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
      vistaDestino: vista,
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
    if (btn) { btn.disabled = false; btn.textContent = "Confirmar"; }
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
