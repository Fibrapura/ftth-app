// ============================================================================
// FTTH STUDIO PRO v5.6.3 — MAPA-DXF.JS (PARTE 1 DE 2)
// Marcadores Diseño 3 (CTO 4/4 · Nodo/Emp 3/3), sync Drive discreto,
// popup con conteo real de archivos, pastilla Nodo aislado y buscador RD / RA
// ============================================================================

const DRIVE_REG_TTL_MAPA_MS = 90000;

let _leafletMap = null;
let _capaSatelite = null;
let _capaMapa = null;
let _capaActiva = "SAT";
let _markersLayer = null;
let _userMarker = null;
let _userAccuracyCircle = null;
let _mapaCentradoInicial = false;
let _mapaMoveDebounce = null;
let _mapaSelectedKey = null;
let _mapaSelectedItem = null;
let _mapaSearchedItem = null;
let _nodoAislado = null; // { pueblo, numNodo, nodoNombre }
let _mapaFiltroEstado = "TODAS"; // "TODAS" | "PENDIENTES"
const _pueblosDriveCargandoSet = new Set();

const EMPLAZAMIENTOS_MAPA = ["A", "F", "R", "P", "G", "T"];

function obtenerPrefijosDxfSeguro() {
  if (Array.isArray(window.PREFIJOS_OFICIALES) && window.PREFIJOS_OFICIALES.length) {
    return window.PREFIJOS_OFICIALES;
  }
  return [
    "ANTS", "CAMH", "SISI", "VERA", "TURR", "GARR", "SJT", "VPLA", "GALL", "MOJC",
    "AGUI", "RNDA", "ALFC", "BEAS", "CNLS", "FLOR", "GJS", "HSAN", "SANJ", "ZAID"
  ];
}

function actualizarIndicadorSyncMapa() {
  const badge = document.getElementById("mapaSyncBadge");
  if (!badge) return;
  const activo = _pueblosDriveCargandoSet.size > 0 && FTTH_STATE.tabActual === "mapa";
  badge.style.display = activo ? "inline-flex" : "none";
}

// ==================== CARGA Y SINCRONIZACIÓN CONDICIONAL DICCIONARIO GPS ====================
async function cargarDiccionarioGpsDesdeServidor(forzarRemoto = true) {
  const local = await idbGet("meta", "diccionario_gps");
  if (local && local.porPueblo) {
    FTTH_STATE.diccionarioGps = local;
    fusionarPueblosEnCatalogo();
  }

  if (!forzarRemoto || !FTTH_STATE.pin) return FTTH_STATE.diccionarioGps;

  try {
    const params = { action: "getDiccionarioGpsGlobal" };
    if (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.actualizado && Object.keys(FTTH_STATE.diccionarioGps.porPueblo || {}).length > 0) {
      params.since = FTTH_STATE.diccionarioGps.actualizado;
    }

    const res = await apiGet(params, 25000);
    if (res && res.ok) {
      if (res.sinCambios) {
        refrescarResumenAjustesDxf();
        return FTTH_STATE.diccionarioGps;
      }
      if (res.porPueblo) {
        FTTH_STATE.diccionarioGps = {
          actualizado: res.actualizado || null,
          porPueblo: res.porPueblo || {}
        };
        await idbSet("meta", "diccionario_gps", FTTH_STATE.diccionarioGps);
        fusionarPueblosEnCatalogo();
        if (_leafletMap && FTTH_STATE.tabActual === "mapa") {
          refrescarMarcadoresMapa();
        }
        refrescarResumenAjustesDxf();
      }
    }
  } catch (_) {}

  return FTTH_STATE.diccionarioGps;
}

// ==================== CÁLCULO UNIFICADO DE PROGRESO (CTO 4/4 · NODO/EMP 3/3) ====================
function calcularProgresoElementoMapa(item, est) {
  const esCto = item && item.tipo === "CTO";
  const total = esCto ? 4 : 3;
  if (!est) {
    return {
      hechas: 0,
      total,
      completo: false,
      faltan: esCto ? ["Abierta", "Cerrada", "Potencia", "Panorámica"] : ["Abierta", "Cerrada", "Panorámica"]
    };
  }

  if (est.vistas && typeof est.vistas === "object") {
    const v = est.vistas;
    const faltan = [];
    if (!v.Abierta) faltan.push("Abierta");
    if (!v.Cerrada) faltan.push("Cerrada");
    if (esCto && !v.Potencia) faltan.push("Potencia");
    if (!v["Panorámica"]) faltan.push("Panorámica");
    const hechas = Math.max(0, total - faltan.length);
    return { hechas, total, completo: faltan.length === 0, faltan };
  }

  const hechas = Math.min(total, Math.max(0, Number(est.hechas || 0)));
  const completo = hechosCompletosDesdeNumero(hechas, total, est);
  const faltan = Array.isArray(est.faltan)
    ? est.faltan.filter(x => esCto || normTexto(x) !== "potencia")
    : [];
  return { hechas, total, completo, faltan };
}

function hechosCompletosDesdeNumero(hechas, total, est) {
  if (est && typeof est.total === "number" && est.total !== total) {
    return hechas >= total;
  }
  return Boolean(est && est.completo) || hechas >= total;
}

function obtenerNumNodoDeItemMapa(item) {
  if (!item || item.tipo === "EMPALME_RA") return null;
  if (typeof item.numNodo === "number" && isFinite(item.numNodo) && item.numNodo >= 1) {
    return item.numNodo;
  }
  const info = normalizarCodigoStrict(item.codigo);
  if (info && info.tipo !== "EMPALME_RA" && info.numNodo >= 1) return info.numNodo;
  const m = String(item.nodo || "").match(/(\d{1,2})/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 99) return n;
  }
  return null;
}

function obtenerElementosDeNodoAislado(pueblo, numNodo) {
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
  const vistos = new Map();
  const nTarget = Number(numNodo);

  Object.keys(porPueblo).forEach(clave => {
    const mapa = porPueblo[clave] || {};
    Object.keys(mapa).forEach(codigo => {
      const pt = mapa[codigo];
      if (!pt || typeof pt.lat !== "number" || typeof pt.lng !== "number") return;

      const puebloReal = resolverPuebloDePuntoDxf(clave, codigo, pt);
      if (puebloReal !== pueblo) return;

      const tipo = pt.tipo || (normalizarCodigoStrict(codigo)?.tipo) || "CTO";
      if (tipo === "EMPALME_RA") return;

      const nItem = obtenerNumNodoDeItemMapa({ codigo, tipo, nodo: pt.nodo, numNodo: pt.numNodo });
      if (nItem !== nTarget) return;

      const k = `${puebloReal}|${codigo}`;
      if (!vistos.has(k) || esPuebloOficial(clave)) {
        vistos.set(k, {
          key: k,
          pueblo: puebloReal,
          codigo,
          lat: pt.lat,
          lng: pt.lng,
          tipo,
          nodo: pt.nodo || `Nodo ${String(nTarget).padStart(2, "0")}`,
          numNodo: nTarget,
          emp: pt.emp || ""
        });
      }
    });
  });

  return Array.from(vistos.values());
}

// ==================== AISLAR NODO Y FILTRO TODAS / PENDIENTES ====================
function estaNodoAisladoMapa() {
  return Boolean(_nodoAislado);
}
window.estaNodoAisladoMapa = estaNodoAisladoMapa;

function actualizarPastillaNodoAislado(visiblesCount = null, totalNodo = null) {
  const pill = document.getElementById("mapaAisladoPill");
  const txt = document.getElementById("mapaAisladoTxt");
  if (!pill || !txt) return;

  if (!_nodoAislado) {
    pill.classList.remove("is-visible");
    txt.textContent = "";
    return;
  }

  let total = totalNodo;
  let pendVisibles = visiblesCount;

  if (typeof total !== "number" || (_mapaFiltroEstado === "PENDIENTES" && typeof pendVisibles !== "number")) {
    const elems = obtenerElementosDeNodoAislado(_nodoAislado.pueblo, _nodoAislado.numNodo);
    total = elems.length;
    if (_mapaFiltroEstado === "PENDIENTES") {
      pendVisibles = elems.filter(it => {
        const est = obtenerEstadoElementoEnDrive(it.pueblo, it.codigo);
        return !calcularProgresoElementoMapa(it, est).completo;
      }).length;
    }
  }

  const nPad = String(_nodoAislado.numNodo).padStart(2, "0");

  if (_mapaFiltroEstado === "PENDIENTES") {
    if (pendVisibles === 0) {
      txt.textContent = `🎯 Nodo ${nPad} completo · 0 pendientes`;
    } else {
      txt.textContent = `🎯 Nodo ${nPad} · ${plural(pendVisibles, "pendiente", "pendientes")} de ${total}`;
    }
  } else {
    txt.textContent = `🎯 Nodo ${nPad} · ${plural(total, "punto", "puntos")}`;
  }
  pill.classList.add("is-visible");
}

function activarAislamientoNodo(pueblo, numNodo) {
  const n = Number(numNodo);
  if (!pueblo || !isFinite(n) || n < 1) return;

  const elementos = obtenerElementosDeNodoAislado(pueblo, n);
  if (!elementos.length) {
    mostrarToast("No se encontraron elementos de este nodo en el plano", 2600);
    return;
  }

  const nPad = String(n).padStart(2, "0");
  _nodoAislado = {
    pueblo,
    numNodo: n,
    nodoNombre: `Nodo ${nPad}`
  };

  cerrarPopupMapa();
  asegurarRegistroDriveParaMapa(pueblo, false);
  actualizarPastillaNodoAislado(null, elementos.length);

  if (_leafletMap) {
    const latLngs = elementos.map(it => [it.lat, it.lng]);
    if (latLngs.length === 1) {
      _leafletMap.setView(latLngs[0], 19, { animate: !FTTH_STATE.liteMode });
    } else {
      const bounds = L.latLngBounds(latLngs);
      _leafletMap.fitBounds(bounds, {
        paddingTopLeft: [36, 138],
        paddingBottomRight: [36, 48],
        maxZoom: 19,
        animate: !FTTH_STATE.liteMode
      });
    }
    refrescarMarcadoresMapa();
  }
}
window.activarAislamientoNodo = activarAislamientoNodo;

function salirAislamientoNodo(silencioso = false) {
  if (!_nodoAislado) return;
  _nodoAislado = null;
  actualizarPastillaNodoAislado();
  if (_leafletMap) {
    refrescarMarcadoresMapa();
    if (_mapaSelectedItem && _mapaSelectedKey) {
      renderContenidoPopupMapa(_mapaSelectedItem);
    }
  }
  if (!silencioso) {
    mostrarToast("Aislamiento desactivado", 1600);
  }
}
window.salirAislamientoNodo = salirAislamientoNodo;

function cambiarFiltroEstadoMapa(estado) {
  const next = estado === "PENDIENTES" ? "PENDIENTES" : "TODAS";
  _mapaFiltroEstado = next;

  document.getElementById("btnMapaFiltroTodas")?.classList.toggle("active", next === "TODAS");
  document.getElementById("btnMapaFiltroPendientes")?.classList.toggle("active", next === "PENDIENTES");

  if (next === "PENDIENTES" && _mapaSelectedItem) {
    const est = obtenerEstadoElementoEnDrive(_mapaSelectedItem.pueblo, _mapaSelectedItem.codigo);
    const prog = calcularProgresoElementoMapa(_mapaSelectedItem, est);
    if (prog.completo) cerrarPopupMapa();
  }

  if (_leafletMap) {
    refrescarMarcadoresMapa();
  }
}
window.cambiarFiltroEstadoMapa = cambiarFiltroEstadoMapa;

// ==================== MAPA PANTALLA COMPLETA ====================
function sincronizarEtiquetaBotonCapa() {
  const btn = document.getElementById("btnCapaMapa");
  if (!btn) return;
  btn.textContent = _capaActiva === "SAT" ? "🗺️ Callejero" : "🛰️ Satélite";
}

function iniciarOMostrarMapa(centroForzado = null, zoomForzado = null) {
  if (!_leafletMap) {
    const initLat = centroForzado ? centroForzado.lat : (FTTH_STATE.gpsLive.ok ? FTTH_STATE.gpsLive.lat : 37.247);
    const initLng = centroForzado ? centroForzado.lng : (FTTH_STATE.gpsLive.ok ? FTTH_STATE.gpsLive.lng : -1.868);
    const initZoom = zoomForzado || (FTTH_STATE.gpsLive.ok ? 18 : 14);

    _leafletMap = L.map("mapaCercanos", {
      center: [initLat, initLng],
      zoom: initZoom,
      zoomControl: false,
      attributionControl: false
    });

    _capaSatelite = L.tileLayer("https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", {
      maxZoom: 21,
      maxNativeZoom: 20
    });

    _capaMapa = L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", {
      maxZoom: 21,
      maxNativeZoom: 20
    });

    _capaSatelite.addTo(_leafletMap);
    _capaActiva = "SAT";
    _markersLayer = L.layerGroup().addTo(_leafletMap);

    _leafletMap.on("moveend", () => {
      clearTimeout(_mapaMoveDebounce);
      _mapaMoveDebounce = setTimeout(refrescarMarcadoresMapa, 110);
    });

    _leafletMap.on("click", () => cerrarPopupMapa());

    if (centroForzado) {
      _mapaCentradoInicial = true;
    } else if (FTTH_STATE.gpsLive.ok) {
      _mapaCentradoInicial = true;
      actualizarMarcadorUsuarioMapa(FTTH_STATE.gpsLive);
    }
  }

  sincronizarEtiquetaBotonCapa();
  actualizarIndicadorSyncMapa();

  setTimeout(() => {
    if (!_leafletMap) return;
    _leafletMap.invalidateSize();
    if (centroForzado) {
      _mapaCentradoInicial = true;
      _leafletMap.setView([centroForzado.lat, centroForzado.lng], zoomForzado || 19, { animate: false });
    } else if (!_mapaCentradoInicial && FTTH_STATE.gpsLive.ok) {
      _mapaCentradoInicial = true;
      _leafletMap.setView([FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng], 18, { animate: !FTTH_STATE.liteMode });
      actualizarMarcadorUsuarioMapa(FTTH_STATE.gpsLive);
    }
    actualizarBotonLimpiarMapa();
    actualizarPastillaNodoAislado();
    refrescarMarcadoresMapa();
    if (_mapaSelectedItem && _mapaSelectedKey) {
      renderContenidoPopupMapa(_mapaSelectedItem);
    }
  }, 90);
}

function alternarCapaMapa() {
  if (!_leafletMap) return;
  if (_capaActiva === "SAT") {
    _leafletMap.removeLayer(_capaSatelite);
    _capaMapa.addTo(_leafletMap);
    _capaActiva = "MAPA";
  } else {
    _leafletMap.removeLayer(_capaMapa);
    _capaSatelite.addTo(_leafletMap);
    _capaActiva = "SAT";
  }
  sincronizarEtiquetaBotonCapa();
}

function centrarMapaEnMiUbicacion() {
  if (!_leafletMap) return;
  const animar = !FTTH_STATE.liteMode;
  const centrarEn = (lat, lng, acc) => {
    _mapaCentradoInicial = true;
    actualizarMarcadorUsuarioMapa({ lat, lng, acc, ok: true });
    _leafletMap.setView([lat, lng], (acc || 0) > 300 ? 16 : 19, { animate: animar });
    setTimeout(refrescarMarcadoresMapa, 220);
  };

  if (FTTH_STATE.gpsLive.ok && (Date.now() - FTTH_STATE.gpsLive.ts) < 25000) {
    centrarEn(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng, FTTH_STATE.gpsLive.acc);
    return;
  }

  if (!navigator.geolocation) {
    mostrarToast("GPS no disponible");
    return;
  }

  mostrarToast("Buscando ubicación...");
  navigator.geolocation.getCurrentPosition(
    pos => {
      if (typeof aplicarPosicionGpsVivo === "function") aplicarPosicionGpsVivo(pos, true);
      centrarEn(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
    },
    () => {
      navigator.geolocation.getCurrentPosition(
        pos2 => {
          if (typeof aplicarPosicionGpsVivo === "function") aplicarPosicionGpsVivo(pos2, false);
          centrarEn(pos2.coords.latitude, pos2.coords.longitude, pos2.coords.accuracy);
        },
        () => mostrarToast("Sin señal GPS. Revisa el permiso de ubicación.", 3200),
        { enableHighAccuracy: false, timeout: 8500, maximumAge: 60000 }
      );
    },
    { enableHighAccuracy: true, timeout: 6500, maximumAge: 0 }
  );
}

function actualizarMarcadorUsuarioMapa(gps) {
  if (!_leafletMap || !gps || !gps.ok) return;

  if (!_userMarker) {
    const colRing = obtenerVarCss("--d3-user-ring");
    const colDot = obtenerVarCss("--d3-user-dot");
    const colWhite = obtenerVarCss("--border-white");

    _userAccuracyCircle = L.circle([gps.lat, gps.lng], {
      radius: Math.min(80, Math.max(8, gps.acc || 15)),
      color: colRing,
      fillColor: colRing,
      fillOpacity: 0.14,
      weight: 1,
      interactive: false
    }).addTo(_leafletMap);

    _userMarker = L.circleMarker([gps.lat, gps.lng], {
      radius: 7,
      color: colWhite,
      weight: 2.5,
      fillColor: colDot,
      fillOpacity: 1,
      interactive: false
    }).addTo(_leafletMap);
  } else {
    _userMarker.setLatLng([gps.lat, gps.lng]);
    if (_userAccuracyCircle) {
      _userAccuracyCircle.setLatLng([gps.lat, gps.lng]);
      _userAccuracyCircle.setRadius(Math.min(80, Math.max(8, gps.acc || 15)));
    }
  }

  if (!_mapaCentradoInicial && FTTH_STATE.tabActual === "mapa") {
    _mapaCentradoInicial = true;
    _leafletMap.setView([gps.lat, gps.lng], 18, { animate: !FTTH_STATE.liteMode });
  }
}

function obtenerEstadoElementoEnDrive(pueblo, codigo) {
  const reg = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  if (!reg || !reg.elementos) return null;
  return reg.elementos[codigo] || null;
}

// Reconciliación real con Drive usando schemaVersion 5.6.2 + TTL 90 s + indicador discreto
async function asegurarRegistroDriveParaMapa(pueblo, forzarRemoto = false) {
  if (!pueblo || !FTTH_STATE.pin) return;
  if (_pueblosDriveCargandoSet.has(pueblo)) return;

  const ahora = Date.now();
  const lastFetch = Number((FTTH_STATE.registrosDriveFetchedAt && FTTH_STATE.registrosDriveFetchedAt[pueblo]) || 0);
  const regMem = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  const tieneEnMem = Boolean(regMem && regMem.schemaVersion === INDEX_SCHEMA_VERSION);
  const vigente = tieneEnMem && lastFetch > 0 && (ahora - lastFetch) < DRIVE_REG_TTL_MAPA_MS;

  if (!forzarRemoto && vigente) return;

  _pueblosDriveCargandoSet.add(pueblo);
  actualizarIndicadorSyncMapa();
  try {
    if (!tieneEnMem) {
      const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
      if (cached && cached.elementos && cached.schemaVersion === INDEX_SCHEMA_VERSION && !FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
        FTTH_STATE.registrosDrivePorPueblo[pueblo] = cached;
        if (_leafletMap && FTTH_STATE.tabActual === "mapa") refrescarMarcadoresMapa();
      }
    }

    if (!navigator.onLine) return;

    const res = await apiGet({
      action: "getRegistroDrive",
      provincia: obtenerProvinciaDePueblo(pueblo),
      pueblo: pueblo,
      forzar: forzarRemoto ? "1" : "0"
    }, 25000);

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

      if (_leafletMap && FTTH_STATE.tabActual === "mapa") {
        refrescarMarcadoresMapa();
        if (_mapaSelectedItem && _mapaSelectedItem.pueblo === pueblo) {
          renderContenidoPopupMapa(_mapaSelectedItem);
        }
      }
      if (FTTH_STATE.tabActual === "listado" && typeof window.renderListadoSiCoincidePueblo === "function") {
        window.renderListadoSiCoincidePueblo(pueblo);
      }
    }
  } catch (_) {
  } finally {
    _pueblosDriveCargandoSet.delete(pueblo);
    actualizarIndicadorSyncMapa();
  }
}

function construirIconoMarcadorMapa(item, prog, zoom, isSelected, isSearched) {
  const big = zoom >= 17;
  const extraClass = isSearched ? " is-searched" : (isSelected ? " is-selected" : "");
  const haloHtml = (isSearched && !FTTH_STATE.liteMode) ? `<span class="ftth-pulse-halo"></span>` : "";

  let progClass = "prog-zero";
  let progStyle = "";
  if (prog.completo || prog.hechas >= prog.total) {
    progClass = "prog-full";
  } else if (prog.hechas > 0) {
    progClass = "prog-part";
    const deg = Math.max(18, Math.min(350, Math.round((prog.hechas / prog.total) * 360)));
    progStyle = `--prog-deg:${deg}deg;`;
  }

  let shapeClass = "shape-circle";
  let letra = "";
  let sz = 20;
  let fz = 10.5;

  if (item.tipo === "NODO") {
    shapeClass = "shape-square";
    letra = "N";
    sz = big ? 26 : 22;
    fz = big ? 12 : 10;
  } else if (item.tipo === "EMPALME_RD" || item.tipo === "EMPALME_RA") {
    shapeClass = "shape-square";
    letra = "E";
    sz = big ? 24 : 20;
    fz = big ? 11.5 : 9.5;
  } else {
    shapeClass = "shape-circle";
    const empUp = String(item.emp || "").toUpperCase();
    letra = EMPLAZAMIENTOS_MAPA.includes(empUp) ? empUp : "";
    sz = letra ? (big ? 25 : 21) : (big ? 20 : 16);
    fz = big ? 11 : 9.5;
  }

  return L.divIcon({
    className: "ftth-marker-wrap",
    html: `<div class="ftth-marker-inner ${shapeClass} ${progClass}${extraClass}" style="width:${sz}px;height:${sz}px;${progStyle}">${haloHtml}<span class="ftth-mk-core" style="font-size:${fz}px;">${letra}</span></div>`,
    iconSize: [sz, sz],
    iconAnchor: [sz / 2, sz / 2]
  });
}

function actualizarAvisoZoomMapa(zoom) {
  const hint = document.getElementById("mapaZoomHint");
  const popup = document.getElementById("mapaPopupElemento");
  if (!hint) return;
  const popupAbierto = popup && popup.style.display === "block";
  hint.style.display = (!_nodoAislado && zoom <= 15 && !popupAbierto) ? "block" : "none";
}

function refrescarMarcadoresMapa() {
  if (!_leafletMap || !_markersLayer) return;
  const center = _leafletMap.getCenter();
  const bounds = _leafletMap.getBounds().pad(0.15);
  const zoom = _leafletMap.getZoom();
  const searchedKey = _mapaSearchedItem ? _mapaSearchedItem.key : null;

  actualizarAvisoZoomMapa(zoom);

  const prioridadItem = item => {
    if (item.key === searchedKey) return 0;
    if (item.key === _mapaSelectedKey) return 1;
    if (item.tipo === "NODO") return 2;
    if (item.tipo === "EMPALME_RA" || item.tipo === "EMPALME_RD") return 3;
    return 4;
  };

  let visibles = [];
  let totalAisladoSinFiltro = 0;

  if (_nodoAislado) {
    const todosDelNodo = obtenerElementosDeNodoAislado(_nodoAislado.pueblo, _nodoAislado.numNodo);
    totalAisladoSinFiltro = todosDelNodo.length;

    const filtrados = [];
    todosDelNodo.forEach(item => {
      const est = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
      const prog = calcularProgresoElementoMapa(item, est);
      if (_mapaFiltroEstado === "PENDIENTES" && prog.completo) return;
      filtrados.push({
        ...item,
        prog,
        dist: distanciaMetros(center.lat, center.lng, item.lat, item.lng)
      });
    });

    filtrados.sort((a, b) => (prioridadItem(a) - prioridadItem(b)) || (a.dist - b.dist));
    visibles = filtrados;
    actualizarPastillaNodoAislado(visibles.length, totalAisladoSinFiltro);
  } else {
    const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
    const vistos = new Map();

    Object.keys(porPueblo).forEach(clave => {
      const mapa = porPueblo[clave] || {};
      Object.keys(mapa).forEach(codigo => {
        const pt = mapa[codigo];
        if (!pt || typeof pt.lat !== "number" || typeof pt.lng !== "number") return;
        if (!bounds.contains([pt.lat, pt.lng])) return;

        const puebloReal = resolverPuebloDePuntoDxf(clave, codigo, pt);
        const k = `${puebloReal}|${codigo}`;
        const tipo = pt.tipo || "CTO";

        if (zoom <= 15) {
          const esEspecial = (k === searchedKey) || (k === _mapaSelectedKey);
          if (!esEspecial && tipo !== "NODO" && tipo !== "EMPALME_RA") return;
        }

        const dist = distanciaMetros(center.lat, center.lng, pt.lat, pt.lng);
        if (!vistos.has(k) || esPuebloOficial(clave)) {
          vistos.set(k, {
            key: k,
            pueblo: puebloReal,
            codigo,
            lat: pt.lat,
            lng: pt.lng,
            tipo,
            nodo: pt.nodo || "",
            numNodo: pt.numNodo,
            emp: pt.emp || "",
            dist
          });
        }
      });
    });

    if (_mapaSearchedItem && bounds.contains([_mapaSearchedItem.lat, _mapaSearchedItem.lng]) && !vistos.has(_mapaSearchedItem.key)) {
      vistos.set(_mapaSearchedItem.key, {
        ..._mapaSearchedItem,
        dist: distanciaMetros(center.lat, center.lng, _mapaSearchedItem.lat, _mapaSearchedItem.lng)
      });
    }

    let candidatos = Array.from(vistos.values()).map(item => {
      const est = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
      const prog = calcularProgresoElementoMapa(item, est);
      return { ...item, prog };
    });

    if (_mapaFiltroEstado === "PENDIENTES") {
      candidatos = candidatos.filter(x => !x.prog.completo);
    }

    if (zoom <= 15) {
      const numRA = candidatos.filter(x => x.tipo === "EMPALME_RA").length;
      if (numRA > 15) {
        candidatos = candidatos.filter(x => x.tipo !== "EMPALME_RA" || x.key === searchedKey || x.key === _mapaSelectedKey);
      }
    }

    candidatos.sort((a, b) => (prioridadItem(a) - prioridadItem(b)) || (a.dist - b.dist));
    const maxMarkers = zoom >= 18 ? 90 : (zoom >= 16 ? 70 : 65);
    visibles = candidatos.slice(0, maxMarkers);
  }

  const placedRects = [];
  const haySolape = (a, b) => !(a.r < b.l || a.l > b.r || a.b < b.t || a.t > b.b);

  const reservarEtiqueta = (item, texto, forzar) => {
    const pt = _leafletMap.latLngToContainerPoint([item.lat, item.lng]);
    const w = Math.max(46, Math.round(texto.length * 6.8 + 14));
    const pad = 4;
    const rect = {
      l: pt.x - w / 2 - pad,
      r: pt.x + w / 2 + pad,
      t: pt.y - 36 - pad,
      b: pt.y - 12 + pad
    };
    if (!forzar) {
      for (let i = 0; i < placedRects.length; i++) {
        if (haySolape(rect, placedRects[i])) return false;
      }
    }
    placedRects.push(rect);
    return true;
  };

  _markersLayer.clearLayers();
  const pueblosVisibles = new Set();

  visibles.forEach(item => {
    pueblosVisibles.add(item.pueblo);
    const prog = item.prog;
    const isSearched = item.key === searchedKey;
    const isSelected = item.key === _mapaSelectedKey;
    const labelVisible = formatearCodigoVisible(item.tipo, item.codigo);
    const icon = construirIconoMarcadorMapa(item, prog, zoom, isSelected, isSearched);

    const zOffset = isSearched ? 1000 : (isSelected ? 900 : (item.tipo === "NODO" ? 300 : (item.tipo === "CTO" ? 100 : 200)));
    const marker = L.marker([item.lat, item.lng], { icon, zIndexOffset: zOffset });

    const forzarLabel = isSearched || isSelected;
    if (reservarEtiqueta(item, labelVisible, forzarLabel)) {
      const labelClass = forzarLabel
        ? "ftth-map-label highlight"
        : (prog.completo ? "ftth-map-label ok" : (prog.hechas > 0 ? "ftth-map-label pend" : "ftth-map-label zero"));
      marker.bindTooltip(labelVisible, {
        permanent: true,
        direction: "top",
        offset: [0, isSearched || isSelected ? -16 : -13],
        className: labelClass
      });
    }

    marker.on("click", ev => {
      L.DomEvent.stopPropagation(ev);
      abrirPopupMapaElemento(item);
    });

    marker.addTo(_markersLayer);
  });

  if (_mapaSelectedItem && _mapaSelectedKey) {
    const pop = document.getElementById("mapaPopupElemento");
    if (pop && pop.style.display === "block") {
      renderContenidoPopupMapa(_mapaSelectedItem);
    }
  }

  pueblosVisibles.forEach(p => asegurarRegistroDriveParaMapa(p, false));
}

// ==================== FICHA INFERIOR DEL MAPA (CONTEO REAL + 2/3 COLUMNAS + GOOGLE MAPS) ====================
function renderContenidoPopupMapa(item) {
  const est = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
  const prog = calcularProgresoElementoMapa(item, est);
  const nArchivos = (est && Array.isArray(est.archivos)) ? est.archivos.length : 0;

  const codVis = formatearCodigoVisible(item.tipo, item.codigo);
  const empPalabra = item.tipo === "CTO" ? etiquetaEmplazamiento(item.emp) : "";

  let countTxt = "Sin fotos";
  let countCls = "";
  if (nArchivos > 0) {
    const baseFotos = plural(nArchivos, "foto", "fotos");
    if (prog.completo) {
      countTxt = baseFotos;
      countCls = "is-ok";
    } else {
      const faltanTxt = textoFaltanVistas(prog.faltan);
      countTxt = faltanTxt ? `${baseFotos} · ${faltanTxt}` : baseFotos;
      countCls = "is-part";
    }
  }

  const grp1Txt = empPalabra ? `${codVis} · ${empPalabra}` : codVis;
  const grp2Txt = `${item.pueblo} · ${countTxt}`;
  const cabeEnUnaFila = (grp1Txt.length + grp2Txt.length + 3) <= 37 && (window.innerWidth || 360) >= 360;

  const grp1Html = empPalabra
    ? `<span class="mp-grp"><span class="mp-head-code">${escapeHtml(codVis)}</span><span class="mp-head-sep">·</span><span class="mp-head-emp">${escapeHtml(empPalabra)}</span></span>`
    : `<span class="mp-grp"><span class="mp-head-code">${escapeHtml(codVis)}</span></span>`;

  const grp2Html =
    `<span class="mp-grp"><span class="mp-head-pueblo">${escapeHtml(item.pueblo)}</span><span class="mp-head-sep">·</span><span class="mp-head-count ${countCls}">${escapeHtml(countTxt)}</span></span>`;

  const headerEl = document.getElementById("mpHeaderLine");
  if (headerEl) {
    if (cabeEnUnaFila) {
      headerEl.innerHTML = `${grp1Html}<span class="mp-head-sep">·</span>${grp2Html}`;
    } else {
      headerEl.innerHTML = `<div class="w-full">${grp1Html}</div><div class="w-full">${grp2Html}</div>`;
    }
  }

  const btnMaps = document.getElementById("mpBtnMaps");
  if (btnMaps) {
    btnMaps.textContent = "🗺️ Google Maps";
    btnMaps.href = `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;
  }

  const actionsRow = document.getElementById("mpActionsRow");
  const btnFotos = document.getElementById("mpBtnFotos");
  if (btnFotos) {
    if (nArchivos === 0) {
      btnFotos.style.display = "none";
      btnFotos.onclick = null;
      if (actionsRow) actionsRow.classList.add("cols-2");
    } else {
      btnFotos.style.display = "inline-flex";
      btnFotos.onclick = () => {
        if (typeof window.abrirModalFotosDrive === "function") {
          window.abrirModalFotosDrive(item.pueblo, item.codigo, item.tipo);
        }
      };
      if (actionsRow) actionsRow.classList.remove("cols-2");
    }
  }

  const btnUsar = document.getElementById("mpBtnUsar");
  if (btnUsar) {
    btnUsar.textContent = nArchivos > 0 ? "📸 Añadir más" : "📸 Añadir";
    btnUsar.onclick = () => {
      if (typeof window.iniciarCompletarElemento === "function") {
        window.iniciarCompletarElemento(item.pueblo, item.codigo, item.tipo, item.lat, item.lng);
      }
    };
  }

  const btnAislar = document.getElementById("mpBtnAislar");
  if (btnAislar) {
    const numNodo = obtenerNumNodoDeItemMapa(item);
    if (numNodo !== null && item.tipo !== "EMPALME_RA") {
      const nPad = String(numNodo).padStart(2, "0");
      const yaEsEsteNodo = Boolean(_nodoAislado && _nodoAislado.pueblo === item.pueblo && _nodoAislado.numNodo === numNodo);
      btnAislar.style.display = "inline-flex";
      if (yaEsEsteNodo) {
        btnAislar.textContent = `✕ Salir de Nodo ${nPad}`;
        btnAislar.onclick = () => salirAislamientoNodo();
      } else {
        btnAislar.textContent = item.tipo === "NODO" ? "🎯 Aislar Nodo" : `🎯 Aislar Nodo ${nPad}`;
        btnAislar.onclick = () => activarAislamientoNodo(item.pueblo, numNodo);
      }
    } else {
      btnAislar.style.display = "none";
      btnAislar.onclick = null;
    }
  }
}

function abrirPopupMapaElemento(item) {
  const key = item.key || `${item.pueblo}|${item.codigo}`;
  _mapaSelectedKey = key;
  _mapaSelectedItem = { ...item, key };

  renderContenidoPopupMapa(_mapaSelectedItem);

  const hint = document.getElementById("mapaZoomHint");
  if (hint) hint.style.display = "none";
  const pop = document.getElementById("mapaPopupElemento");
  if (pop) pop.style.display = "block";
  refrescarMarcadoresMapa();
}

function cerrarPopupMapa() {
  const el = document.getElementById("mapaPopupElemento");
  const estabaAbierto = el && el.style.display === "block";
  if (el) el.style.display = "none";

  const teniaSel = Boolean(_mapaSelectedKey);
  _mapaSelectedKey = null;
  _mapaSelectedItem = null;

  if (_leafletMap && (estabaAbierto || teniaSel)) {
    refrescarMarcadoresMapa();
  }
}

function actualizarBotonLimpiarMapa() {
  const inp = document.getElementById("mapaBuscarInput");
  const btn = document.getElementById("btnLimpiarBuscarMapa");
  if (!btn) return;
  const hayTexto = Boolean(inp && inp.value.trim().length > 0);
  btn.style.display = (hayTexto || Boolean(_mapaSearchedItem)) ? "inline-flex" : "none";
}

function limpiarBusquedaMapa() {
  const inp = document.getElementById("mapaBuscarInput");
  if (inp) inp.value = "";
  _mapaSearchedItem = null;
  _mapaSelectedKey = null;
  _mapaSelectedItem = null;
  const pop = document.getElementById("mapaPopupElemento");
  if (pop) pop.style.display = "none";
  actualizarBotonLimpiarMapa();
  if (_leafletMap) refrescarMarcadoresMapa();
}

// ==================== BUSCADOR DEL MAPA (CON SOPORTE NOMENCLATURA CORTA RD / RA) ====================
function construirAliasPueblosMapa() {
  const lista = [];
  CATALOGO_PUEBLOS_BASE.forEach(p => {
    lista.push({ alias: normTexto(p.pueblo), pueblos: [p.pueblo], etiqueta: p.pueblo });
    if (p.prefijo) {
      lista.push({ alias: normTexto(p.prefijo), pueblos: [p.pueblo], etiqueta: p.pueblo, esPrefijo: true });
    }
  });
  lista.push({ alias: "campohermoso", pueblos: ["Campo Hermoso"], etiqueta: "Campo Hermoso" });
  lista.push({ alias: "gallardos", pueblos: ["Los Gallardos"], etiqueta: "Los Gallardos" });
  lista.push({ alias: "terreros", pueblos: ["San Juan de los Terreros"], etiqueta: "San Juan de los Terreros" });
  lista.push({ alias: "beas", pueblos: ["Beas de Granada"], etiqueta: "Beas de Granada" });
  lista.push({ alias: "guejar", pueblos: ["Güéjar Sierra"], etiqueta: "Güéjar Sierra" });
  lista.push({ alias: "huetor", pueblos: ["Huétor Santillán"], etiqueta: "Huétor Santillán" });
  lista.push({ alias: "florio", pueblos: ["El Florio"], etiqueta: "El Florio" });
  lista.push({ alias: "vera", pueblos: ["Vera Pueblo", "Vera Playa"], etiqueta: "Vera" });

  return lista.sort((a, b) => b.alias.length - a.alias.length);
}

const ALIAS_PUEBLOS_MAPA = construirAliasPueblosMapa();

function parsearCodigoFlexibleMapa(texto, pueblosFiltro = null) {
  const directo = normalizarCodigoStrict(texto) || normalizarCodigoDxfTolerante(texto);
  if (directo) return { codigo: directo.codigo, raNum: null };

  const clean = normTexto(texto).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const pad2 = n => String(n).padStart(2, "0");

  let m = clean.match(/^(?:(?:EMPALME|EMP)(?:\s*R\s*A)?\s+|RA\s+(?:E\s+)?|E\s*)([A-Z]{3,4})\s*(\d{1,2})$/);
  if (m && obtenerPrefijosDxfSeguro().includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) return { codigo: `E-${m[1]}-${pad2(n2)}`, raNum: null };
  }

  m = clean.match(/^RA\s+(?:E\s*)?(\d{1,2})$/);
  if (m) {
    const n2 = Number(m[1]);
    if (n2 >= 1 && n2 <= 99) {
      if (Array.isArray(pueblosFiltro) && pueblosFiltro.length === 1) {
        const pref = obtenerPrefijoDePueblo(pueblosFiltro[0]);
        return { codigo: `E-${pref}-${pad2(n2)}`, raNum: n2 };
      }
      return { codigo: null, raNum: n2 };
    }
  }

  m = clean.match(/^(?:(?:EMPALME|EMP)(?:\s*R\s*D)?|RD|E)(?:\s+E)?\s+(\d{1,2})\s+(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) return { codigo: `E-${pad2(n1)}-${pad2(n2)}`, raNum: null };
  }
  m = clean.match(/^(?:RD\s+)?E(\d{2})(\d{2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) return { codigo: `E-${m[1]}-${m[2]}`, raNum: null };
  }

  m = clean.match(/^(?:NODO|N)\s*(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) return { codigo: `N-${pad2(n1)}`, raNum: null };
  }

  m = clean.match(/^(?:(?:CTO|CAJA)\s+)?(\d{1,2})\s+(\d{1,3})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      return { codigo: `${pad2(n1)}-${n2 < 100 ? pad2(n2) : String(n2)}`, raNum: null };
    }
  }

  m = clean.match(/^(?:(?:CTO|CAJA)\s*)?(\d{2})(\d{2,3})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      return { codigo: `${m[1]}-${n2 < 100 ? pad2(n2) : String(n2)}`, raNum: null };
    }
  }

  return null;
}

function analizarConsultaBusquedaMapa(rawQuery) {
  const limpio = String(rawQuery || "").trim();
  if (!limpio) return { codigo: null, raNum: null, pueblosFiltro: null, etiquetaPueblo: "" };

  const raDirecto = normalizarCodigoStrict(limpio);
  if (raDirecto && raDirecto.tipo === "EMPALME_RA" && raDirecto.prefijo) {
    const pRa = obtenerPuebloPorPrefijo(raDirecto.prefijo);
    return { codigo: raDirecto.codigo, raNum: null, pueblosFiltro: pRa ? [pRa] : null, etiquetaPueblo: pRa || "" };
  }

  const qNorm = normTexto(limpio).replace(/[^a-z0-9]+/g, " ").trim();
  let pueblosFiltro = null;
  let etiquetaPueblo = "";
  let resto = qNorm;

  for (let i = 0; i < ALIAS_PUEBLOS_MAPA.length; i++) {
    const entry = ALIAS_PUEBLOS_MAPA[i];
    const re = new RegExp(`(?:^|\\s)${entry.alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`);
    if (re.test(resto)) {
      const sinPueblo = resto.replace(re, " ").replace(/\s+/g, " ").trim();
      if (sinPueblo && parsearCodigoFlexibleMapa(sinPueblo, entry.pueblos)) {
        pueblosFiltro = entry.pueblos;
        etiquetaPueblo = entry.etiqueta;
        resto = sinPueblo;
        break;
      }
    }
  }

  const parsed = parsearCodigoFlexibleMapa(resto, pueblosFiltro) || (!pueblosFiltro ? parsearCodigoFlexibleMapa(limpio, null) : null);
  return {
    codigo: parsed ? parsed.codigo : null,
    raNum: parsed ? parsed.raNum : null,
    pueblosFiltro,
    etiquetaPueblo
  };
}

function buscarElementoEnDiccionarioPorPueblo(codigoBuscado, pueblosFiltro, refLat, refLng, raNumBuscado = null) {
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
  const candidatos = [];

  Object.keys(porPueblo).forEach(clave => {
    const mapa = porPueblo[clave] || {};
    const codigosAProbar = codigoBuscado ? [codigoBuscado] : Object.keys(mapa);

    codigosAProbar.forEach(cod => {
      const pt = mapa[cod];
      if (!pt || typeof pt.lat !== "number" || typeof pt.lng !== "number") return;

      if (!codigoBuscado && raNumBuscado !== null) {
        const tipoPt = pt.tipo || (normalizarCodigoStrict(cod)?.tipo) || "";
        if (tipoPt !== "EMPALME_RA") return;
        const nCaja = typeof pt.numCaja === "number" ? pt.numCaja : (normalizarCodigoStrict(cod)?.numCaja || 0);
        if (nCaja !== raNumBuscado) return;
      }

      const puebloReal = resolverPuebloDePuntoDxf(clave, cod, pt);
      if (Array.isArray(pueblosFiltro) && !pueblosFiltro.includes(puebloReal)) return;

      const prioPueblo = Array.isArray(pueblosFiltro) ? pueblosFiltro.indexOf(puebloReal) : 0;
      const d = (typeof refLat === "number" && typeof refLng === "number")
        ? distanciaMetros(refLat, refLng, pt.lat, pt.lng)
        : 0;

      candidatos.push({
        key: `${puebloReal}|${cod}`,
        pueblo: puebloReal,
        codigo: cod,
        lat: pt.lat,
        lng: pt.lng,
        tipo: pt.tipo || "CTO",
        nodo: pt.nodo || "",
        numNodo: pt.numNodo,
        emp: pt.emp || "",
        dist: d,
        prioPueblo,
        esOficial: esPuebloOficial(clave) ? 0 : 1
      });
    });
  });

  if (!candidatos.length) return null;
  candidatos.sort((a, b) => (a.prioPueblo - b.prioPueblo) || (a.esOficial - b.esOficial) || (a.dist - b.dist));
  return candidatos[0];
}

async function buscarDireccionEnMapa() {
  const inp = document.getElementById("mapaBuscarInput");
  const q = String(inp ? inp.value : "").trim();
  if (!q || !_leafletMap) return;

  const { codigo, raNum, pueblosFiltro, etiquetaPueblo } = analizarConsultaBusquedaMapa(q);

  if (codigo || raNum !== null) {
    const center = _leafletMap.getCenter();
    const refLat = FTTH_STATE.gpsLive.ok ? FTTH_STATE.gpsLive.lat : center.lat;
    const refLng = FTTH_STATE.gpsLive.ok ? FTTH_STATE.gpsLive.lng : center.lng;

    const encontrado = buscarElementoEnDiccionarioPorPueblo(codigo, pueblosFiltro, refLat, refLng, raNum);
    if (encontrado) {
      if (_nodoAislado) {
        const nEnc = obtenerNumNodoDeItemMapa(encontrado);
        if (encontrado.pueblo !== _nodoAislado.pueblo || nEnc !== _nodoAislado.numNodo) {
          salirAislamientoNodo(true);
        }
      }
      if (_mapaFiltroEstado === "PENDIENTES") {
        const estEnc = obtenerEstadoElementoEnDrive(encontrado.pueblo, encontrado.codigo);
        if (calcularProgresoElementoMapa(encontrado, estEnc).completo) {
          cambiarFiltroEstadoMapa("TODAS");
        }
      }

      _mapaSearchedItem = encontrado;
      _mapaSelectedKey = encontrado.key;
      _mapaSelectedItem = encontrado;
      actualizarBotonLimpiarMapa();
      _leafletMap.setView([encontrado.lat, encontrado.lng], 19, { animate: !FTTH_STATE.liteMode });
      setTimeout(() => {
        if (FTTH_STATE.tabActual === "mapa") abrirPopupMapaElemento(encontrado);
      }, FTTH_STATE.liteMode ? 40 : 170);
      inp.blur();
      return;
    }

    if (pueblosFiltro) {
      const refTxt = codigo || `RA E-${String(raNum).padStart(2, "0")}`;
      mostrarToast(`${refTxt} no está en el plano de ${etiquetaPueblo}`, 3200);
      inp.blur();
      return;
    }
  }

  _mapaSearchedItem = null;
  _mapaSelectedKey = null;
  _mapaSelectedItem = null;
  actualizarBotonLimpiarMapa();

  mostrarToast("Buscando dirección...");
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=es&limit=1&q=${encodeURIComponent(q)}`;
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    const data = await r.json();
    if (Array.isArray(data) && data.length > 0) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      _leafletMap.setView([lat, lng], 18, { animate: !FTTH_STATE.liteMode });
      inp.blur();
      mostrarToast("Ubicación encontrada");
    } else {
      mostrarToast("Sin resultados");
    }
  } catch (_) {
    mostrarToast("Error buscando dirección");
  }
}

window.enfocarElementoEnMapa = function (pueblo, codigo, tipo, latOpt = null, lngOpt = null) {
  const puebloReal = obtenerPuebloOficialExacto(pueblo) || pueblo;
  const info = normalizarCodigoStrict(codigo);
  const codFinal = info ? info.codigo : String(codigo || "").trim();
  if (!codFinal) return false;

  let item = buscarElementoEnDiccionarioPorPueblo(codFinal, puebloReal ? [puebloReal] : null, null, null);
  if (!item && typeof latOpt === "number" && typeof lngOpt === "number" && isFinite(latOpt) && isFinite(lngOpt)) {
    item = {
      key: `${puebloReal}|${codFinal}`,
      pueblo: puebloReal,
      codigo: codFinal,
      lat: latOpt,
      lng: lngOpt,
      tipo: tipo || (info ? info.tipo : "CTO"),
      nodo: info ? info.nodo : "",
      numNodo: info ? info.numNodo : null,
      emp: ""
    };
  }

  if (!item) {
    mostrarToast(`${formatearCodigoVisible(tipo, codFinal)} sin coordenadas en plano`, 3200);
    return false;
  }

  if (_nodoAislado) {
    const nItem = obtenerNumNodoDeItemMapa(item);
    if (item.pueblo !== _nodoAislado.pueblo || nItem !== _nodoAislado.numNodo) {
      salirAislamientoNodo(true);
    }
  }
  if (_mapaFiltroEstado === "PENDIENTES") {
    const estItem = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
    if (calcularProgresoElementoMapa(item, estItem).completo) {
      cambiarFiltroEstadoMapa("TODAS");
    }
  }

  _mapaSearchedItem = item;
  _mapaSelectedKey = item.key;
  _mapaSelectedItem = item;

  const inp = document.getElementById("mapaBuscarInput");
  if (inp) inp.value = `${formatearCodigoVisible(item.tipo, item.codigo)} ${item.pueblo}`;
  actualizarBotonLimpiarMapa();

  asegurarRegistroDriveParaMapa(item.pueblo, false);
  iniciarOMostrarMapa({ lat: item.lat, lng: item.lng }, 19);

  setTimeout(() => {
    if (_leafletMap && FTTH_STATE.tabActual === "mapa") {
      _leafletMap.invalidateSize();
      _leafletMap.setView([item.lat, item.lng], 19, { animate: false });
      abrirPopupMapaElemento(item);
    }
  }, 220);

  return true;
};

// ============================================================================
// FTTH STUDIO PRO v5.6.3 — MAPA-DXF.JS (PARTE 2 DE 2)
// Continuación directa de mapa-dxf.js (pegar inmediatamente debajo de Parte 1/2)
// Compilador .DXF streaming + gestión de planos en Panel Desarrollador (sin confirm())
// ============================================================================

function utm30nToWgs84(easting, northing) {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const k0 = 0.9996;
  const lon0 = (-3 * Math.PI) / 180;

  const x = easting - 500000.0;
  const y = northing;
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));

  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);

  const sinP = Math.sin(phi1);
  const cosP = Math.cos(phi1);
  const tanP = Math.tan(phi1);

  const C1 = ep2 * cosP * cosP;
  const T1 = tanP * tanP;
  const N1 = a / Math.sqrt(1 - e2 * sinP * sinP);
  const R1 = (a * (1 - e2)) / Math.pow(1 - e2 * sinP * sinP, 1.5);
  const D = x / (N1 * k0);

  const latRad =
    phi1 -
    ((N1 * tanP) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4)) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6)) / 720);

  const lonRad =
    lon0 +
    (D -
      ((1 + 2 * T1 + C1) * Math.pow(D, 3)) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5)) / 120) /
      cosP;

  return {
    lat: Number(((latRad * 180) / Math.PI).toFixed(7)),
    lng: Number(((lonRad * 180) / Math.PI).toFixed(7))
  };
}

function convertirCoordsDxfAWgs84(x, y) {
  if (!isFinite(x) || !isFinite(y)) return null;
  if (x > 200000 && x < 900000 && y > 3900000 && y < 4850000) {
    return utm30nToWgs84(x, y);
  }
  if (x > -10 && x < 5 && y > 35 && y < 44) {
    return { lat: Number(y.toFixed(7)), lng: Number(x.toFixed(7)) };
  }
  return null;
}

function limpiarTextoMtextDxf(raw) {
  return String(raw || "")
    .replace(/\\P/g, "\n")
    .replace(/\\~/g, " ")
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/%%[A-Za-z]/g, "")
    .replace(/[{}]/g, "")
    .trim();
}

const CAPAS_IGNORAR_DXF = [
  "CABLE", "CANAL", "OLT", "CONSTRU", "EJES", "ELEMLIN", "LABELS", "PARCELA",
  "CATASTRO", "CALLE", "CALLEJERO", "MANZANA", "CARRETERA", "VIAL", "TOPO", "CARTO", "NUMERACION"
];

function esCapaElementoFtth(layerName) {
  if (!layerName) return false;
  const up = normTexto(layerName).toUpperCase();
  if (up.includes("CABLE") || up.includes("CANAL") || up.includes("OLT")) return false;
  return (
    up.includes("CTO") ||
    up.includes("CAJA") ||
    up.includes("NODO") ||
    up.includes("EMPALME") ||
    /\bEMP\b/.test(up)
  );
}

function esCapaIgnoradaDxf(layerName) {
  if (!layerName) return false;
  const up = normTexto(layerName).toUpperCase();
  if (esCapaElementoFtth(up)) return false;
  return CAPAS_IGNORAR_DXF.some(k => up.includes(k));
}

function prioridadCapaDxf(layerName) {
  if (!layerName || String(layerName).trim() === "0") return 1;
  const up = normTexto(layerName).toUpperCase();
  if (esCapaElementoFtth(up)) return up.includes("TEXT") ? 4 : 3;
  return 2;
}

function deducirEmplazamientoDesdeNombre(rawStr, permitirSufijoLetra) {
  if (!rawStr) return "";
  const up = normTexto(rawStr).toUpperCase();

  if (up.includes("ARQ") || up.includes("CAMARA") || up.includes("SUBTERR") || /\bAR\b/.test(up)) return "A";
  if (up.includes("FACH") || /\bFA\b/.test(up)) return "F";
  if (
    up.includes("ICT") || up.includes("REGIST") || up.includes("RITI") || up.includes("RITU") ||
    up.includes("RITS") || up.includes("RECINTO") || up.includes("ARMARIO") || up.includes("PEDESTAL") ||
    up.includes("INTERIOR") || /\bRIT\b/.test(up) || /\bREG\b/.test(up) || /\bRE\b/.test(up)
  ) return "R";
  if (up.includes("POST") || up.includes("APOYO") || up.includes("AEREO") || /\bPO\b/.test(up)) return "P";
  if (up.includes("GARJ") || up.includes("GARAJ")) return "G";
  if (up.includes("TEJ")) return "T";

  if (permitirSufijoLetra) {
    const sinRed = up.replace(/\bR\.?\s*[DA]\.?\b/g, " ").trim();
    let m = sinRed.match(/[\(\[]\s*([AFRPGT])\s*[\)\]]/);
    if (m) return m[1];
    if (/^[AFRPGT]$/.test(sinRed)) return sinRed;

    m = sinRed.match(/(?:CTO|CAJA)[_\s-]*\d{0,2}[_\s-]*([AFRPGT])(?:\b|[_-]|$)/);
    if (m) return m[1];

    m = sinRed.match(/(?:^|[_\s-])([AFRPGT])[_\s-]+(?:CTO|CAJA)\b/);
    if (m) return m[1];
  }
  return "";
}

function deducirEmplazamientoDesdeTextoSuelto(textoRaw) {
  const t = normTexto(textoRaw).toUpperCase().replace(/[^A-Z]/g, "");
  if (EMPLAZAMIENTOS_MAPA.includes(t)) return t;
  if (t === "ARQUETA" || t === "ARQ" || t === "AR") return "A";
  if (t === "FACHADA" || t === "FACH" || t === "FA") return "F";
  if (t === "ICT" || t === "REGISTRO" || t === "REG" || t === "RITI" || t === "RITU" || t === "RIT" || t === "RE") return "R";
  if (t === "POSTE" || t === "POSTED" || t === "POST" || t === "POS" || t === "PO") return "P";
  if (t === "GARAJE" || t === "GARJ" || t === "GAR") return "G";
  if (t === "TEJADO" || t === "TEJ") return "T";
  return "";
}

function deducirEmplazamientoJuntoACodigo(lineaRaw) {
  const up = normTexto(lineaRaw).toUpperCase().replace(/\bR\.?\s*[DA]\.?\b/g, " ");
  let m = up.match(/[\(\[]\s*([AFRPGT])\s*[\)\]]/);
  if (m) return m[1];
  if (/\bICT\b/.test(up) || /\bREGISTRO\b/.test(up)) return "R";
  if (/\bFACHADA\b/.test(up)) return "F";
  if (/\bARQUETA\b/.test(up)) return "A";
  if (/\bPOSTE\b/.test(up)) return "P";
  if (/\bGARAJE\b/.test(up)) return "G";
  if (/\bTEJADO\b/.test(up)) return "T";
  m = up.match(/\d{1,2}\s*-\s*\d{1,3}\s+([AFRPGT])(?:\b|$)/);
  if (m) return m[1];
  return "";
}

function normalizarCodigoDxfTolerante(raw) {
  if (!raw) return null;
  const limpio = String(raw)
    .toUpperCase()
    .replace(/#\s*\d{1,2}\s*-\s*\d{1,2}/g, " ");
  const padded = " " + limpio.trim() + " ";
  const pad2 = n => String(n).padStart(2, "0");
  const prefijos = obtenerPrefijosDxfSeguro();

  let m = padded.match(/(?:^|[^A-Z0-9-#])(?:(?:EMPALME|EMP)(?:\s*R\.?A\.?)?[\s-]+|E[\s-]*)([A-Z]{3,4})[\s-]*(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m && prefijos.includes(m[1])) {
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

  m = padded.match(/(?:^|[^A-Z0-9-#])(?:NODO[\s-]*(\d{1,2})|N(?:\s*-\s*|\s+)(\d{1,2})|N(\d{2}))(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1] || m[2] || m[3]);
    if (n1 >= 1 && n1 <= 99) {
      return { tipo: "NODO", codigo: `N-${pad2(n1)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: 1, prefijo: "" };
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

  return null;
}

function pareceCodigoFtthMalFormado(token) {
  const t = String(token || "").trim().toUpperCase();
  if (!t || t.length > 18) return false;
  if (/^NODO[\s-]*\d{1,4}$/.test(t)) return true;
  if (/^N-\d{1,4}$/.test(t)) return true;
  if (/^E-[A-Z0-9]{1,6}-\d{1,4}$/.test(t)) return true;
  if (/^E-\d{1,4}$/.test(t)) return true;
  if (/^CTO[\s-]*\d{1,3}-\d{1,4}$/.test(t)) return true;
  return false;
}

function inferirPuebloFijoDeArchivoDxf(fileName) {
  const base = normTexto(String(fileName || "").replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " "));
  if (base.includes("almeria") || base.includes("granada") || base.includes("red completa provincia")) {
    return null;
  }
  const ordenados = [...CATALOGO_PUEBLOS_BASE].sort((a, b) => b.pueblo.length - a.pueblo.length);
  for (const p of ordenados) {
    if (base.includes(normTexto(p.pueblo))) return p.pueblo;
    if (p.prefijo && new RegExp(`\\b${normTexto(p.prefijo)}\\b`).test(base)) return p.pueblo;
  }
  return null;
}

async function detectarEncodingDxf(file) {
  try {
    const sampleBuf = await file.slice(0, 65536).arrayBuffer();
    const ascii = new TextDecoder("latin1").decode(sampleBuf);
    if (ascii.indexOf("AutoCAD Binary DXF") === 0) return "BINARY";

    const mCodepage = ascii.match(/\$DWGCODEPAGE[\r\n]+\s*3[\r\n]+\s*([^\r\n]+)/i);
    if (mCodepage && /ANSI_1252|ISO8859/i.test(mCodepage[1])) {
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(sampleBuf);
      } catch (_) {
        return "windows-1252";
      }
      if (/AC101[2458]/i.test(ascii)) return "windows-1252";
    }

    try {
      new TextDecoder("utf-8", { fatal: true }).decode(sampleBuf);
      return "utf-8";
    } catch (_) {
      return "windows-1252";
    }
  } catch (_) {
    return "utf-8";
  }
}

async function parsearArchivoDxfStreaming(file, porPuebloSalida, onProgress) {
  const nombreArchivo = file.name || "plano.dxf";
  const puebloFijo = inferirPuebloFijoDeArchivoDxf(nombreArchivo);
  const descartados = [];
  const descartadosSet = new Set();

  const encoding = await detectarEncodingDxf(file);
  if (encoding === "BINARY") {
    throw new Error(`"${nombreArchivo}" es un DXF Binario. Guárdalo en AutoCAD como DXF ASCII (texto).`);
  }

  let seccionActual = "";
  let esperandoNombreSeccion = false;

  const blockEmpMap = new Map();
  const blockPendingRefs = new Map();
  let enBloque = false;
  let leyendoCabeceraBloque = false;
  let bloqueNombre = "";
  let bloqueEmp = "";
  let bloqueSubInserts = [];
  let bEntTipo = "";
  let bEntLayer = "";
  let bEntTextParts = [];
  let bSubInsertName = "";

  function flushEntidadEnBloque() {
    if (!bEntTipo) return;
    if (bEntTipo === "TEXT" || bEntTipo === "MTEXT" || bEntTipo === "ATTDEF") {
      if (!bloqueEmp && bEntTextParts.length) {
        const txt = limpiarTextoMtextDxf(bEntTextParts.join(""));
        const eTxt = deducirEmplazamientoDesdeTextoSuelto(txt);
        if (eTxt) bloqueEmp = eTxt;
      }
      if (!bloqueEmp && bEntLayer) {
        const eLay = deducirEmplazamientoDesdeNombre(bEntLayer, true);
        if (eLay) bloqueEmp = eLay;
      }
    } else if (bEntTipo === "INSERT" && bSubInsertName) {
      bloqueSubInserts.push(bSubInsertName);
    }
    bEntTipo = "";
    bEntLayer = "";
    bEntTextParts = [];
    bSubInsertName = "";
  }

  function resolverBloquesAnidados() {
    for (let pass = 0; pass < 3; pass++) {
      let cambio = false;
      blockPendingRefs.forEach((subs, bName) => {
        if (blockEmpMap.has(bName)) return;
        for (let i = 0; i < subs.length; i++) {
          const e = blockEmpMap.get(subs[i]);
          if (e) {
            blockEmpMap.set(bName, e);
            cambio = true;
            break;
          }
        }
      });
      if (!cambio) break;
    }
    blockPendingRefs.clear();
  }

  let entTipo = "";
  let entLayer = "";
  let entBlockName = "";
  let entHasAttribs = false;
  let entTextParts = [];
  let x10 = null, y20 = null, x11 = null, y21 = null;
  let hAlign72 = 0, vAlign73 = 0;

  let activeInsertEmp = "";
  let activeInsertWgs = null;

  let codePendiente = null;
  let primeraLinea = true;
  let totalTextosEntities = 0;
  let textosFueraRango = 0;
  let muestraCoordFuera = null;

  const ctosArchivo = [];
  const pistasEmpGrid = new Map();
  const insertsSinEmpGrid = new Map();
  const CELL = 0.00045;

  function anadirPistaEmp(lat, lng, emp, prioridad) {
    const cx = Math.floor(lat / CELL);
    const cy = Math.floor(lng / CELL);
    const key = `${cx},${cy}`;
    let arr = pistasEmpGrid.get(key);
    if (!arr) { arr = []; pistasEmpGrid.set(key, arr); }
    arr.push({ lat, lng, emp, prioridad });
  }

  function anadirMuestraInsertSinEmp(lat, lng, blockName, layerName) {
    if (insertsSinEmpGrid.size > 5000) return;
    const cx = Math.floor(lat / CELL);
    const cy = Math.floor(lng / CELL);
    const key = `${cx},${cy}`;
    let arr = insertsSinEmpGrid.get(key);
    if (!arr) { arr = []; insertsSinEmpGrid.set(key, arr); }
    if (arr.length < 8) arr.push({ lat, lng, b: blockName, l: layerName });
  }

  function procesarEntidadActual() {
    if (!entTipo) return;

    if (entTipo === "SEQEND") {
      activeInsertEmp = "";
      activeInsertWgs = null;
      return;
    }

    if (entTipo === "INSERT") {
      activeInsertEmp = "";
      activeInsertWgs = null;
      if (esCapaIgnoradaDxf(entLayer)) return;

      const empBloque =
        deducirEmplazamientoDesdeNombre(entLayer, true) ||
        blockEmpMap.get(entBlockName) ||
        deducirEmplazamientoDesdeNombre(entBlockName, true);

      const wgsB = convertirCoordsDxfAWgs84(x10, y20);
      if (empBloque) {
        if (entHasAttribs) {
          activeInsertEmp = empBloque;
          activeInsertWgs = wgsB;
        }
        if (wgsB) anadirPistaEmp(wgsB.lat, wgsB.lng, empBloque, 1);
      } else if (wgsB && (entBlockName || entLayer)) {
        anadirMuestraInsertSinEmp(wgsB.lat, wgsB.lng, entBlockName, entLayer);
      }
      return;
    }

    if (!entTextParts.length) return;
    if (entTipo !== "TEXT" && entTipo !== "MTEXT" && entTipo !== "ATTRIB") return;
    totalTextosEntities++;
    if (esCapaIgnoradaDxf(entLayer)) return;

    const textoCompleto = limpiarTextoMtextDxf(entTextParts.join(""));
    if (!textoCompleto) return;

    const usaAlineacion = (entTipo === "TEXT" || entTipo === "ATTRIB") && (hAlign72 !== 0 || vAlign73 !== 0);
    let useX = null, useY = null;
    if (usaAlineacion && x11 !== null && y21 !== null && Math.abs(x11) > 1 && Math.abs(y21) > 1) {
      useX = x11;
      useY = y21;
    } else if (x10 !== null && y20 !== null && Math.abs(x10) > 1 && Math.abs(y20) > 1) {
      useX = x10;
      useY = y20;
    } else if (x11 !== null && y21 !== null && Math.abs(x11) > 1 && Math.abs(y21) > 1) {
      useX = x11;
      useY = y21;
    }

    let wgs = convertirCoordsDxfAWgs84(useX, useY);
    if (!wgs && entTipo === "ATTRIB" && activeInsertWgs) {
      wgs = activeInsertWgs;
    }
    if (!wgs) {
      textosFueraRango++;
      if (!muestraCoordFuera && isFinite(useX) && isFinite(useY)) {
        muestraCoordFuera = `X=${Math.round(useX)}, Y=${Math.round(useY)}`;
      }
      return;
    }

    const empSuelto = deducirEmplazamientoDesdeTextoSuelto(textoCompleto);
    if (empSuelto) {
      anadirPistaEmp(wgs.lat, wgs.lng, empSuelto, 1);
      return;
    }

    const empCapa = deducirEmplazamientoDesdeNombre(entLayer, true);
    const empInsertPadre = entTipo === "ATTRIB" ? activeInsertEmp : "";
    const prioActual = prioridadCapaDxf(entLayer);
    const trozos = textoCompleto.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);

    let empEnMismoTexto = "";
    for (let t = 0; t < trozos.length; t++) {
      const eT = deducirEmplazamientoDesdeTextoSuelto(trozos[t]);
      if (eT) { empEnMismoTexto = eT; break; }
    }

    for (let t = 0; t < trozos.length; t++) {
      const trozo = trozos[t];
      const info = normalizarCodigoDxfTolerante(trozo);
      if (info) {
        const ptObj = {
          lat: wgs.lat,
          lng: wgs.lng,
          tipo: info.tipo,
          nodo: info.nodo,
          numNodo: info.numNodo,
          numCaja: info.numCaja,
          _prio: prioActual
        };
        if (info.tipo === "CTO") {
          const empDirecto =
            empCapa ||
            empInsertPadre ||
            deducirEmplazamientoJuntoACodigo(trozo) ||
            empEnMismoTexto;
          if (empDirecto) ptObj.emp = empDirecto;
        }

        const puebloDest = puebloFijo || resolverPuebloDePuntoDxf(nombreArchivo, info.codigo, { ...ptObj, layer: entLayer });
        if (!porPuebloSalida[puebloDest]) porPuebloSalida[puebloDest] = {};

        const existente = porPuebloSalida[puebloDest][info.codigo];
        if (!existente || (ptObj._prio >= (existente._prio || 0))) {
          if (existente && existente.emp && !ptObj.emp) ptObj.emp = existente.emp;
          porPuebloSalida[puebloDest][info.codigo] = ptObj;
          if (info.tipo === "CTO") ctosArchivo.push(ptObj);
        }
      } else if (pareceCodigoFtthMalFormado(trozo)) {
        const capaTag = entLayer ? `[${entLayer}] ` : "";
        const keyDesc = `${nombreArchivo} -> ${capaTag}"${trozo}"`;
        if (!descartadosSet.has(keyDesc)) {
          descartadosSet.add(keyDesc);
          descartados.push(keyDesc);
        }
      }
    }
  }

  function procesarPar(code, val) {
    if (code === "0" && val === "SECTION") {
      esperandoNombreSeccion = true;
      return;
    }
    if (esperandoNombreSeccion && code === "2") {
      seccionActual = val.toUpperCase();
      esperandoNombreSeccion = false;
      return;
    }
    if (code === "0" && val === "ENDSEC") {
      if (seccionActual === "BLOCKS") {
        flushEntidadEnBloque();
        enBloque = false;
        resolverBloquesAnidados();
      } else if (seccionActual === "ENTITIES") {
        procesarEntidadActual();
        entTipo = "";
      }
      seccionActual = "";
      return;
    }

    if (seccionActual === "BLOCKS") {
      if (code === "0") {
        const upVal = val.toUpperCase();
        if (upVal === "BLOCK") {
          flushEntidadEnBloque();
          enBloque = true;
          leyendoCabeceraBloque = true;
          bloqueNombre = "";
          bloqueEmp = "";
          bloqueSubInserts = [];
          return;
        }
        if (upVal === "ENDBLK") {
          flushEntidadEnBloque();
          if (bloqueNombre) {
            if (bloqueEmp) blockEmpMap.set(bloqueNombre, bloqueEmp);
            else if (bloqueSubInserts.length) blockPendingRefs.set(bloqueNombre, bloqueSubInserts);
          }
          enBloque = false;
          leyendoCabeceraBloque = false;
          return;
        }
        if (enBloque) {
          flushEntidadEnBloque();
          leyendoCabeceraBloque = false;
          bEntTipo = upVal;
        }
        return;
      }

      if (!enBloque) return;

      if (leyendoCabeceraBloque) {
        if (code === "2") {
          bloqueNombre = val;
          if (!bloqueEmp) bloqueEmp = deducirEmplazamientoDesdeNombre(val, true);
        } else if (code === "8" && !bloqueEmp) {
          bloqueEmp = deducirEmplazamientoDesdeNombre(val, true);
        }
      } else if (bEntTipo === "TEXT" || bEntTipo === "MTEXT" || bEntTipo === "ATTDEF") {
        if (code === "8") bEntLayer = val;
        else if (code === "1" || code === "3") bEntTextParts.push(val);
      } else if (bEntTipo === "INSERT") {
        if (code === "2") bSubInsertName = val;
      }
      return;
    }

    if (seccionActual !== "ENTITIES") return;

    if (code === "0") {
      procesarEntidadActual();
      entTipo = val.toUpperCase();
      entLayer = "";
      entBlockName = "";
      entHasAttribs = false;
      entTextParts = [];
      x10 = null; y20 = null; x11 = null; y21 = null;
      hAlign72 = 0; vAlign73 = 0;
    } else if (entTipo === "TEXT" || entTipo === "MTEXT" || entTipo === "ATTRIB") {
      if (code === "8") entLayer = val;
      else if (code === "1" || code === "3") entTextParts.push(val);
      else if (code === "10") x10 = parseFloat(val);
      else if (code === "20") y20 = parseFloat(val);
      else if (code === "11") x11 = parseFloat(val);
      else if (code === "21") y21 = parseFloat(val);
      else if (code === "72") hAlign72 = parseInt(val, 10) || 0;
      else if (code === "73") vAlign73 = parseInt(val, 10) || 0;
    } else if (entTipo === "INSERT") {
      if (code === "8") entLayer = val;
      else if (code === "2") entBlockName = val;
      else if (code === "66") entHasAttribs = (val === "1");
      else if (code === "10") x10 = parseFloat(val);
      else if (code === "20") y20 = parseFloat(val);
    }
  }

  function alimentarLinea(lineaRaw) {
    let linea = lineaRaw.replace(/\r$/, "").trim();
    if (primeraLinea) {
      primeraLinea = false;
      linea = linea.replace(/^\uFEFF/, "").trim();
    }
    if (codePendiente === null) {
      codePendiente = linea;
    } else {
      procesarPar(codePendiente, linea);
      codePendiente = null;
    }
  }

  const CHUNK_SIZE = 4 * 1024 * 1024;
  let decoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch (_) {
    decoder = new TextDecoder("utf-8");
  }

  let offset = 0;
  let sobrante = "";
  const totalBytes = file.size || 1;

  while (offset < totalBytes) {
    const fin = Math.min(offset + CHUNK_SIZE, totalBytes);
    const buf = await file.slice(offset, fin).arrayBuffer();
    const esUltimo = fin >= totalBytes;
    const txtChunk = decoder.decode(buf, { stream: !esUltimo });
    offset = fin;

    const combinado = sobrante + txtChunk;
    const lineas = combinado.split("\n");
    sobrante = esUltimo ? "" : (lineas.pop() || "");

    for (let i = 0; i < lineas.length; i++) {
      if (esUltimo && i === lineas.length - 1 && lineas[i].trim() === "" && codePendiente === null) {
        continue;
      }
      alimentarLinea(lineas[i]);
    }

    if (typeof onProgress === "function") {
      onProgress(Math.min(99, Math.round((offset / totalBytes) * 100)));
    }
    await new Promise(r => setTimeout(r, 0));
  }

  if (sobrante.trim() !== "") alimentarLinea(sobrante);
  if (seccionActual === "ENTITIES") procesarEntidadActual();

  const bloquesCercaSinEmp = new Set();

  if (ctosArchivo.length > 0) {
    for (let i = 0; i < ctosArchivo.length; i++) {
      const cto = ctosArchivo[i];
      if (cto.emp) continue;

      const cx = Math.floor(cto.lat / CELL);
      const cy = Math.floor(cto.lng / CELL);
      let mejorEmp = "";
      let mejorDist = Infinity;

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const lista = pistasEmpGrid.get(`${cx + dx},${cy + dy}`);
          if (lista) {
            for (let k = 0; k < lista.length; k++) {
              const p = lista[k];
              const dist = distanciaMetros(cto.lat, cto.lng, p.lat, p.lng);
              if (dist <= 35 && dist < mejorDist) {
                mejorDist = dist;
                mejorEmp = p.emp;
              }
            }
          }
        }
      }

      if (mejorEmp) {
        cto.emp = mejorEmp;
      } else if (bloquesCercaSinEmp.size < 12) {
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const sinLista = insertsSinEmpGrid.get(`${cx + dx},${cy + dy}`);
            if (!sinLista) continue;
            for (let k = 0; k < sinLista.length; k++) {
              const s = sinLista[k];
              if (distanciaMetros(cto.lat, cto.lng, s.lat, s.lng) <= 30) {
                bloquesCercaSinEmp.add(`Bloque:"${s.b}" Capa:"${s.l}"`);
                if (bloquesCercaSinEmp.size >= 12) break;
              }
            }
          }
        }
      }
    }
  }

  return {
    descartados,
    diagnostico: {
      totalTextosEntities,
      textosFueraRango,
      muestraCoordFuera,
      bloquesCercaSinEmp: Array.from(bloquesCercaSinEmp)
    }
  };
}

function setEstadoCompiladorDxf(estadoEl, tonoCls, texto) {
  if (!estadoEl) return;
  estadoEl.className = `text-[11.5px] mt-2 font-semibold ${tonoCls}`;
  estadoEl.textContent = texto;
}

async function compilarArchivosDxfSeleccionados(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;

  const btnCargar = document.getElementById("btnCargarDxf");
  const estadoEl = document.getElementById("estadoCompiladorDxf");
  const descBox = document.getElementById("descartadosDxfBox");
  setEstadoCompiladorDxf(estadoEl, "ds-accent", "");
  descBox.style.display = "none";
  descBox.innerHTML = "";

  if (btnCargar) {
    btnCargar.disabled = true;
    btnCargar.textContent = "⏳ Procesando .DXF...";
  }

  const porPueblo = {};
  const todosDescartados = [];
  const diagBloquesSinEmp = new Set();
  let totalValidos = 0;
  let totalCtos = 0;
  let totalConEmp = 0;
  const conteoEmp = { F: 0, R: 0, A: 0, P: 0, G: 0, T: 0 };
  let diagTextos = 0;
  let diagFuera = 0;
  let diagMuestra = null;

  try {
    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      setEstadoCompiladorDxf(estadoEl, "ds-accent", `Analizando (${fIdx + 1}/${files.length}) ${file.name} · 0%...`);
      const resFile = await parsearArchivoDxfStreaming(file, porPueblo, pct => {
        setEstadoCompiladorDxf(estadoEl, "ds-accent", `Analizando (${fIdx + 1}/${files.length}) ${file.name} · ${pct}%...`);
      });
      if (resFile.descartados.length) todosDescartados.push(...resFile.descartados);
      if (resFile.diagnostico) {
        diagTextos += resFile.diagnostico.totalTextosEntities;
        diagFuera += resFile.diagnostico.textosFueraRango;
        if (!diagMuestra && resFile.diagnostico.muestraCoordFuera) diagMuestra = resFile.diagnostico.muestraCoordFuera;
        (resFile.diagnostico.bloquesCercaSinEmp || []).forEach(x => diagBloquesSinEmp.add(x));
      }
    }

    Object.keys(porPueblo).forEach(p => {
      const mapa = porPueblo[p];
      Object.keys(mapa).forEach(c => {
        if (mapa[c]) delete mapa[c]._prio;
        totalValidos++;
        if (mapa[c] && mapa[c].tipo === "CTO") {
          totalCtos++;
          const e = mapa[c].emp;
          if (e && conteoEmp[e] !== undefined) {
            totalConEmp++;
            conteoEmp[e]++;
          }
        }
      });
    });

    const notasDiag = [];
    if (todosDescartados.length > 0) {
      notasDiag.push(
        `<div class="font-bold ds-amber-soft mb-1">⚠️ ${plural(todosDescartados.length, "rotulación descartada", "rotulaciones descartadas")}:</div>` +
        todosDescartados.slice(0, 60).map(d => `<div>• ${escapeHtml(d)}</div>`).join("")
      );
    }
    if (totalCtos > 0 && totalConEmp < totalCtos && diagBloquesSinEmp.size > 0) {
      const faltan = totalCtos - totalConEmp;
      const muestraB = Array.from(diagBloquesSinEmp).slice(0, 10);
      notasDiag.push(
        `<div class="font-bold ds-accent-soft mt-1">ℹ️ ${faltan} CTOs sin letra · Bloques cercanos:</div>` +
        muestraB.map(b => `<div>• ${escapeHtml(b)}</div>`).join("")
      );
    }
    if (notasDiag.length > 0) {
      descBox.style.display = "block";
      descBox.innerHTML = notasDiag.join("");
    }

    if (totalValidos === 0) {
      let detalle = "";
      if (diagTextos === 0) {
        detalle = " (0 textos en ENTITIES).";
      } else if (diagFuera > 0) {
        detalle = ` (${diagTextos} textos leídos, ${diagFuera} fuera de UTM 30N; ej. ${diagMuestra || "coordenadas locales"}).`;
      }
      setEstadoCompiladorDxf(estadoEl, "ds-red", "Sin elementos válidos en UTM 30N" + detalle);
      return;
    }

    const numPueblos = Object.keys(porPueblo).length;
    if (btnCargar) btnCargar.textContent = "⏳ Guardando...";
    setEstadoCompiladorDxf(
      estadoEl,
      "ds-accent",
      `Guardando ${plural(totalValidos, "elemento", "elementos")} en ${plural(numPueblos, "pueblo", "pueblos")}...`
    );

    const res = await apiPost({
      action: "guardarDiccionarioGpsMasivo",
      pinAdmin: FTTH_STATE.pinAdminTemp,
      porPueblo: porPueblo,
      reemplazar: false
    }, 60000);

    if (!res || !res.ok) {
      throw new Error(res?.mensaje || res?.error || "Error guardando coordenadas.");
    }

    FTTH_STATE.diccionarioGps.actualizado = null;
    await cargarDiccionarioGpsDesdeServidor(true);
    const sufEmp = totalCtos > 0
      ? ` (${totalConEmp}/${totalCtos} CTOs · F:${conteoEmp.F} R:${conteoEmp.R} A:${conteoEmp.A} P:${conteoEmp.P} G:${conteoEmp.G} T:${conteoEmp.T})`
      : "";
    setEstadoCompiladorDxf(
      estadoEl,
      "ds-green",
      `✅ Guardados ${res.totalGuardados} elementos${sufEmp} en: ${Object.keys(porPueblo).sort().join(", ")}.`
    );
    mostrarToast(`Planos actualizados (${plural(res.totalGuardados, "punto", "puntos")})`);
  } catch (err) {
    setEstadoCompiladorDxf(estadoEl, "ds-red", "❌ Error: " + (err.message || err));
  } finally {
    if (btnCargar) {
      btnCargar.disabled = false;
      btnCargar.textContent = "📂 Cargar .DXF";
    }
  }
}

window.refrescarResumenAjustesDxf = function () {
  const resumenEl = document.getElementById("resumenDicGpsConfig");
  const sel = document.getElementById("selPuebloLimpiarDxf");
  const btnLimpiar = document.getElementById("btnLimpiarPuebloDxf");
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
  const claves = Object.keys(porPueblo).sort((a, b) => a.localeCompare(b));

  let total = 0;
  claves.forEach(p => { total += Object.keys(porPueblo[p] || {}).length; });

  if (resumenEl) {
    const fecha = FTTH_STATE.diccionarioGps.actualizado
      ? new Date(FTTH_STATE.diccionarioGps.actualizado).toLocaleString("es-ES")
      : "Sin datos";
    resumenEl.textContent = `${plural(claves.length, "pueblo", "pueblos")} · ${plural(total, "elemento", "elementos")} · ${fecha}`;
  }

  if (sel) {
    sel.innerHTML = "";
    if (!claves.length) {
      sel.innerHTML = `<option value="">Sin planos cargados</option>`;
      sel.disabled = true;
    } else {
      sel.disabled = false;
      claves.forEach(p => {
        const n = Object.keys(porPueblo[p] || {}).length;
        const marca = esPuebloOficial(p) ? "" : "⚠️ [Antiguo] ";
        const opt = document.createElement("option");
        opt.value = p;
        opt.textContent = `${marca}${p} (${n})`;
        sel.appendChild(opt);
      });
    }
  }

  if (btnLimpiar) {
    btnLimpiar.disabled = !claves.length;
  }
};

async function limpiarPuebloDxfSeleccionado() {
  const sel = document.getElementById("selPuebloLimpiarDxf");
  const btn = document.getElementById("btnLimpiarPuebloDxf");
  const pueblo = sel ? sel.value : "";
  if (!pueblo) return;

  const confirmado = await mostrarConfirmDialog({
    icon: "🗑️",
    title: `¿Limpiar plano de ${pueblo}?`,
    message: "Se borrarán las coordenadas .DXF guardadas para este pueblo.",
    cancelText: "Cancelar",
    okText: "Limpiar",
    okTone: "danger"
  });
  if (!confirmado) return;

  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ Limpiando...";
  }

  try {
    const res = await apiPost({
      action: "limpiarPuebloGps",
      pinAdmin: FTTH_STATE.pinAdminTemp,
      pueblo: pueblo
    }, 25000);

    if (!res || !res.ok) throw new Error(res?.mensaje || res?.error || "Error limpiando pueblo");

    delete FTTH_STATE.diccionarioGps.porPueblo[pueblo];
    FTTH_STATE.diccionarioGps.actualizado = res.actualizado;
    await idbSet("meta", "diccionario_gps", FTTH_STATE.diccionarioGps);
    refrescarResumenAjustesDxf();
    if (_leafletMap && FTTH_STATE.tabActual === "mapa") refrescarMarcadoresMapa();
    mostrarToast(`Borrados ${plural(res.borrados, "elemento", "elementos")} de ${pueblo}`);
  } catch (err) {
    mostrarToast("Error: " + (err.message || err), 3500);
  } finally {
    if (btn) {
      btn.textContent = "Limpiar";
      const hayPueblos = Object.keys((FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {}).length > 0;
      btn.disabled = !hayPueblos;
    }
  }
}