// ============================================================================
// FTTH STUDIO PRO v3 — MAPA-DXF.JS
// Mapa Leaflet pantalla completa (10 cercanos + IGN PNOA) y Compilador DXF
// ============================================================================

let _leafletMap = null;
let _capaSatelite = null;
let _capaPnoa = null;
let _capaActiva = "SAT";
let _markersLayer = null;
let _userMarker = null;
let _userAccuracyCircle = null;
let _mapaCentradoInicial = false;
let _mapaMoveDebounce = null;
const _pueblosDriveCargandoSet = new Set();

// ==================== CARGA Y SINCRONIZACIÓN DICCIONARIO GPS ====================
async function cargarDiccionarioGpsDesdeServidor(forzarRemoto = true) {
  // 1) Lectura instantánea de caché local IndexedDB (0 ms)
  const local = await idbGet("meta", "diccionario_gps");
  if (local && local.porPueblo) {
    FTTH_STATE.diccionarioGps = local;
    fusionarPueblosEnCatalogo(Object.keys(local.porPueblo));
  }

  if (!forzarRemoto || !FTTH_STATE.pin) return FTTH_STATE.diccionarioGps;

  // 2) Sincronización en segundo plano con Drive
  try {
    const res = await apiGet({ action: "getDiccionarioGpsGlobal" }, 20000);
    if (res && res.ok && res.porPueblo) {
      FTTH_STATE.diccionarioGps = {
        actualizado: res.actualizado || null,
        porPueblo: res.porPueblo || {}
      };
      await idbSet("meta", "diccionario_gps", FTTH_STATE.diccionarioGps);
      fusionarPueblosEnCatalogo(Object.keys(res.porPueblo));
      if (_leafletMap && FTTH_STATE.tabActual === "mapa") {
        refrescarMarcadoresMapa();
      }
      refrescarResumenAjustesDxf();
    }
  } catch (_) {}

  return FTTH_STATE.diccionarioGps;
}

// ==================== MAPA PANTALLA COMPLETA (LEAFLET) ====================
function iniciarOMostrarMapa() {
  if (!_leafletMap) {
    const initLat = FTTH_STATE.gpsLive.ok ? FTTH_STATE.gpsLive.lat : 37.247;
    const initLng = FTTH_STATE.gpsLive.ok ? FTTH_STATE.gpsLive.lng : -1.868;
    const initZoom = FTTH_STATE.gpsLive.ok ? 18 : 13;

    _leafletMap = L.map("mapaCercanos", {
      center: [initLat, initLng],
      zoom: initZoom,
      zoomControl: false,
      attributionControl: true
    });

    _capaSatelite = L.tileLayer("https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", {
      maxZoom: 21,
      maxNativeZoom: 20,
      attribution: "Satélite"
    });

    _capaPnoa = L.tileLayer(
      "https://www.ign.es/wmts/pnoa-ma?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=OI.OrthoimageCoverage&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg",
      {
        maxZoom: 20,
        maxNativeZoom: 19,
        attribution: "© IGN España (PNOA)"
      }
    );

    _capaSatelite.addTo(_leafletMap);
    _markersLayer = L.layerGroup().addTo(_leafletMap);

    _leafletMap.on("moveend", () => {
      clearTimeout(_mapaMoveDebounce);
      _mapaMoveDebounce = setTimeout(refrescarMarcadoresMapa, 110);
    });

    _leafletMap.on("click", () => {
      cerrarPopupMapa();
    });

    if (FTTH_STATE.gpsLive.ok) {
      _mapaCentradoInicial = true;
      actualizarMarcadorUsuarioMapa(FTTH_STATE.gpsLive);
    }
  }

  setTimeout(() => {
    if (!_leafletMap) return;
    _leafletMap.invalidateSize();
    if (!_mapaCentradoInicial && FTTH_STATE.gpsLive.ok) {
      _mapaCentradoInicial = true;
      _leafletMap.setView([FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng], 18);
      actualizarMarcadorUsuarioMapa(FTTH_STATE.gpsLive);
    }
    refrescarMarcadoresMapa();
  }, 90);
}

function alternarCapaMapa() {
  if (!_leafletMap) return;
  const btn = document.getElementById("btnCapaMapa");
  if (_capaActiva === "SAT") {
    _leafletMap.removeLayer(_capaSatelite);
    _capaPnoa.addTo(_leafletMap);
    _capaActiva = "PNOA";
    if (btn) btn.textContent = "🇪🇸 PNOA IGN";
  } else {
    _leafletMap.removeLayer(_capaPnoa);
    _capaSatelite.addTo(_leafletMap);
    _capaActiva = "SAT";
    if (btn) btn.textContent = "🛰️ Satélite";
  }
}

function actualizarMarcadorUsuarioMapa(gps) {
  if (!_leafletMap || !gps || !gps.ok) return;

  if (!_userMarker) {
    _userAccuracyCircle = L.circle([gps.lat, gps.lng], {
      radius: Math.min(80, Math.max(8, gps.acc || 15)),
      color: "#38bdf8",
      fillColor: "#38bdf8",
      fillOpacity: 0.14,
      weight: 1,
      interactive: false
    }).addTo(_leafletMap);

    _userMarker = L.circleMarker([gps.lat, gps.lng], {
      radius: 7,
      color: "#ffffff",
      weight: 2.5,
      fillColor: "#0284c7",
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
    _leafletMap.setView([gps.lat, gps.lng], 18);
  }
}

function obtenerEstadoElementoEnDrive(pueblo, codigo) {
  const reg = FTTH_STATE.registrosDrivePorPueblo[pueblo];
  if (!reg || !reg.elementos) return null;
  return reg.elementos[codigo] || null;
}

async function asegurarRegistroDriveParaMapa(pueblo) {
  if (!pueblo || !FTTH_STATE.pin) return;
  if (FTTH_STATE.registrosDrivePorPueblo[pueblo] || _pueblosDriveCargandoSet.has(pueblo)) return;

  _pueblosDriveCargandoSet.add(pueblo);
  try {
    // Primero caché local
    const cached = await idbGet("meta", "drive_reg_" + normTexto(pueblo));
    if (cached && cached.elementos && !FTTH_STATE.registrosDrivePorPueblo[pueblo]) {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = cached;
      if (_leafletMap && FTTH_STATE.tabActual === "mapa") refrescarMarcadoresMapa();
    }

    const res = await apiGet({
      action: "getRegistroDrive",
      provincia: obtenerProvinciaDePueblo(pueblo),
      pueblo: pueblo,
      forzar: "0"
    }, 20000);

    if (res && res.elementos) {
      FTTH_STATE.registrosDrivePorPueblo[pueblo] = res;
      await idbSet("meta", "drive_reg_" + normTexto(pueblo), res);
      if (_leafletMap && FTTH_STATE.tabActual === "mapa") refrescarMarcadoresMapa();
    }
  } catch (_) {
  } finally {
    _pueblosDriveCargandoSet.delete(pueblo);
  }
}

function refrescarMarcadoresMapa() {
  if (!_leafletMap || !_markersLayer) return;
  const center = _leafletMap.getCenter();
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};

  const candidatos = [];
  Object.keys(porPueblo).forEach(pueblo => {
    const mapa = porPueblo[pueblo] || {};
    Object.keys(mapa).forEach(codigo => {
      const pt = mapa[codigo];
      if (!pt || typeof pt.lat !== "number" || typeof pt.lng !== "number") return;
      // Filtro rápido de caja (~15 km) antes de calcular Haversine
      if (Math.abs(pt.lat - center.lat) > 0.14 || Math.abs(pt.lng - center.lng) > 0.18) return;
      const dist = distanciaMetros(center.lat, center.lng, pt.lat, pt.lng);
      candidatos.push({
        pueblo,
        codigo,
        lat: pt.lat,
        lng: pt.lng,
        tipo: pt.tipo || "CTO",
        nodo: pt.nodo || "",
        dist
      });
    });
  });

  candidatos.sort((a, b) => a.dist - b.dist);
  const top10 = candidatos.slice(0, 10);

  _markersLayer.clearLayers();
  const pueblosVisibles = new Set();

  top10.forEach(item => {
    pueblosVisibles.add(item.pueblo);
    const est = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
    const esCompleto = Boolean(est && est.completo);

    const colorFill = esCompleto ? "#10b981" : "#f59e0b";
    const colorStroke = esCompleto ? "#6ee7b7" : "#fde68a";
    const labelClass = esCompleto ? "ftth-map-label ok" : "ftth-map-label pend";

    const marker = L.circleMarker([item.lat, item.lng], {
      radius: 9,
      color: colorStroke,
      weight: 2.5,
      fillColor: colorFill,
      fillOpacity: 0.92
    });

    marker.bindTooltip(item.codigo, {
      permanent: true,
      direction: "top",
      offset: [0, -10],
      className: labelClass
    });

    marker.on("click", ev => {
      L.DomEvent.stopPropagation(ev);
      abrirPopupMapaElemento(item);
    });

    marker.addTo(_markersLayer);
  });

  pueblosVisibles.forEach(p => asegurarRegistroDriveParaMapa(p));
}

function abrirPopupMapaElemento(item) {
  const est = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
  const esCompleto = Boolean(est && est.completo);
  const tipoTxt = etiquetaTipoElemento(item.tipo);

  let estadoTxt = "";
  if (esCompleto) {
    estadoTxt = `🟢 Completo (${est.hechas}/${est.total})`;
  } else if (est && est.archivos && est.archivos.length > 0) {
    estadoTxt = `🟠 Pendiente (${est.hechas}/${est.total} · Faltan: ${(est.faltan || []).join(", ")})`;
  } else {
    const req = item.tipo === "CTO" ? 4 : 2;
    estadoTxt = `🟠 Sin fotos en Drive (0/${req})`;
  }

  let distTxt = "";
  if (FTTH_STATE.gpsLive.ok) {
    const d = Math.round(distanciaMetros(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng, item.lat, item.lng));
    distTxt = d >= 1000 ? ` · ${(d / 1000).toFixed(1)} km` : ` · ${d} m`;
  }

  document.getElementById("mpTitulo").textContent = `${tipoTxt}   ${item.codigo}`;
  document.getElementById("mpSubtitulo").textContent = `${item.pueblo}${distTxt} · ${estadoTxt}`;

  // Solo pin en Google Maps (sin ruta automática para poder usar Street View libremente)
  const btnMaps = document.getElementById("mpBtnMaps");
  btnMaps.href = `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;

  const btnFotos = document.getElementById("mpBtnFotos");
  btnFotos.onclick = () => {
    if (typeof window.abrirModalFotosDrive === "function") {
      window.abrirModalFotosDrive(item.pueblo, item.codigo, item.tipo);
    }
  };

  const btnUsar = document.getElementById("mpBtnUsar");
  btnUsar.onclick = () => {
    cerrarPopupMapa();
    if (typeof window.iniciarCompletarElemento === "function") {
      window.iniciarCompletarElemento(item.pueblo, item.codigo, item.tipo, item.lat, item.lng);
    }
  };

  document.getElementById("mapaPopupElemento").style.display = "block";
}

function cerrarPopupMapa() {
  const el = document.getElementById("mapaPopupElemento");
  if (el) el.style.display = "none";
}

async function buscarDireccionEnMapa() {
  const inp = document.getElementById("mapaBuscarInput");
  const q = String(inp ? inp.value : "").trim();
  if (!q || !_leafletMap) return;

  // Primero comprobar si el técnico ha escrito directamente un código del plano (ej. "17-37" o "N-05")
  const codNorm = normalizarCodigoStrict(q);
  if (codNorm) {
    const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
    const center = _leafletMap.getCenter();
    let mejor = null;
    Object.keys(porPueblo).forEach(pueblo => {
      const pt = porPueblo[pueblo]?.[codNorm.codigo];
      if (pt && typeof pt.lat === "number") {
        const d = distanciaMetros(center.lat, center.lng, pt.lat, pt.lng);
        if (!mejor || d < mejor.dist) mejor = { pueblo, codigo: codNorm.codigo, ...pt, dist: d };
      }
    });
    if (mejor) {
      _leafletMap.setView([mejor.lat, mejor.lng], 19);
      setTimeout(() => {
        refrescarMarcadoresMapa();
        abrirPopupMapaElemento(mejor);
      }, 150);
      inp.blur();
      return;
    }
  }

  // Búsqueda de calle/dirección por Nominatim (España)
  mostrarToast("Buscando dirección...");
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=es&limit=1&q=${encodeURIComponent(q)}`;
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    const data = await r.json();
    if (Array.isArray(data) && data.length > 0) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      _leafletMap.setView([lat, lng], 18);
      inp.blur();
      mostrarToast("Ubicación encontrada");
    } else {
      mostrarToast("No se encontró esa dirección");
    }
  } catch (_) {
    mostrarToast("Error buscando dirección");
  }
}

// ==================== COMPILADOR ESTRICTO .DXF (ETRS89 UTM 30N -> WGS84) ====================
function utm30nToWgs84(easting, northing) {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const k0 = 0.9996;
  const lon0 = (-3 * Math.PI) / 180; // Huso 30N (Almería, Murcia, Granada)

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
  // Caso 1: UTM Huso 30N España (Almería/Murcia/Granada)
  if (x > 200000 && x < 900000 && y > 3900000 && y < 4850000) {
    return utm30nToWgs84(x, y);
  }
  // Caso 2: Ya en grados WGS84 (lng, lat)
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

// Capas de base cartográfica / catastro que se ignoran para no colar portales ("1-3", "2-4")
const CAPAS_IGNORAR_DXF = [
  "CATASTRO", "CALLE", "CALLEJERO", "PORTAL", "PARCELA", "MANZANA",
  "CARRETERA", "VIAL", "EDIFIC", "TOPO", "CARTO", "FACHADA", "NUMERACION", "LABELS"
];

function esCapaCartograficaIgnorada(layerName) {
  if (!layerName) return false;
  const up = normTexto(layerName).toUpperCase();
  return CAPAS_IGNORAR_DXF.some(k => up.includes(k));
}

// Parser tolerante EXCLUSIVO para planos .DXF (normaliza a formato oficial de 2 dígitos)
function normalizarCodigoDxfTolerante(raw) {
  if (!raw) return null;
  const padded = " " + String(raw).trim().toUpperCase() + " ";
  const pad2 = n => String(n).padStart(2, "0");

  // 1) Empalme RD: E-24-02, E-24-2, E 24-2
  let m = padded.match(/(?:^|[^A-Z0-9-])E[\s-]+(\d{1,2})[\s-]+(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RD", codigo: `E-${pad2(n1)}-${pad2(n2)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  // 2) Empalme RA: E-AGUI-01, E-AGUI-1, E-VPLA-02
  m = padded.match(/(?:^|[^A-Z0-9-])E[\s-]+([A-Z]{3,4})[\s-]+(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m && PREFIJOS_OFICIALES.includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RA", codigo: `E-${m[1]}-${pad2(n2)}`, nodo: "Empalmes RA", numNodo: 1, numCaja: n2, prefijo: m[1] };
    }
  }

  // 3) Nodo: NODO 01 .. NODO 45, NODO 5, N-05, N-5 (descarta N-332 porque >99)
  m = padded.match(/(?:^|[^A-Z0-9-])(?:NODO|N)[\s-]+(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) {
      return { tipo: "NODO", codigo: `N-${pad2(n1)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: 1, prefijo: "" };
    }
  }

  // 4) CTO: 20-02, 20-2, 4-2, CTO 20-2 (descarta portales 78-79, 97-98 porque >64 y fechas 24-11-26)
  m = padded.match(/(?:^|[^A-Z0-9-])(?:CTO[\s-]*)?(\d{1,2})\s*-\s*(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      return { tipo: "CTO", codigo: `${pad2(n1)}-${pad2(n2)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  return null;
}

function pareceCodigoFtthMalFormado(token) {
  const t = String(token || "").trim().toUpperCase();
  if (!t || t.length > 18) return false;
  if (/^NODO[\s-]*\d{1,3}$/.test(t)) return true;
  if (/^N-\d{1,3}$/.test(t)) return true;
  if (/^E-[A-Z0-9]{1,6}-\d{1,3}$/.test(t)) return true;
  if (/^E-\d{1,3}$/.test(t)) return true;
  if (/^CTO[\s-]*\d{1,3}-\d{1,3}$/.test(t)) return true;
  return false;
}

function inferirPuebloDesdeNombreArchivoDxf(fileName) {
  const base = normTexto(String(fileName || "").replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " "));
  const ordenados = [...FTTH_STATE.pueblosCatalogo].sort((a, b) => b.pueblo.length - a.pueblo.length);
  for (const p of ordenados) {
    if (base.includes(normTexto(p.pueblo))) return p.pueblo;
    if (p.prefijo && new RegExp(`\\b${normTexto(p.prefijo)}\\b`).test(base)) return p.pueblo;
  }
  const limpio = String(fileName || "").replace(/\.[^/.]+$/, "").trim();
  return limpio || "Sin_Pueblo";
}

function parsearArchivoDxfTexto(contenido, nombreArchivo) {
  const lineas = String(contenido || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const puntos = {};
  const descartados = [];
  const descartadosSet = new Set();

  let enSeccionEntities = false;
  let esperandoNombreSeccion = false;
  let entTipo = "";
  let entLayer = "";
  let entTextParts = [];
  let x10 = null, y20 = null, x11 = null, y21 = null;

  function procesarEntidadActual() {
    if (!entTipo || !entTextParts.length) return;
    if (entTipo !== "TEXT" && entTipo !== "MTEXT" && entTipo !== "ATTRIB") return;
    if (esCapaCartograficaIgnorada(entLayer)) return;

    const textoCompleto = limpiarTextoMtextDxf(entTextParts.join(""));
    if (!textoCompleto) return;

    const useX = (x10 !== null && Math.abs(x10) > 1) ? x10 : x11;
    const useY = (y20 !== null && Math.abs(y20) > 1) ? y20 : y21;
    const wgs = convertirCoordsDxfAWgs84(useX, useY);
    if (!wgs) return;

    const trozos = textoCompleto.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
    trozos.forEach(trozo => {
      const info = normalizarCodigoDxfTolerante(trozo);
      if (info) {
        puntos[info.codigo] = {
          lat: wgs.lat,
          lng: wgs.lng,
          tipo: info.tipo,
          nodo: info.nodo,
          numNodo: info.numNodo,
          numCaja: info.numCaja
        };
      } else if (pareceCodigoFtthMalFormado(trozo)) {
        const capaTag = entLayer ? `[${entLayer}] ` : "";
        const keyDesc = `${nombreArchivo} -> ${capaTag}"${trozo}"`;
        if (!descartadosSet.has(keyDesc)) {
          descartadosSet.add(keyDesc);
          descartados.push(keyDesc);
        }
      }
    });
  }

  for (let i = 0; i < lineas.length - 1; i += 2) {
    const code = lineas[i].trim();
    const val = lineas[i + 1].trim();

    if (code === "0" && val === "SECTION") {
      esperandoNombreSeccion = true;
      continue;
    }
    if (esperandoNombreSeccion && code === "2") {
      enSeccionEntities = (val.toUpperCase() === "ENTITIES");
      esperandoNombreSeccion = false;
      continue;
    }
    if (code === "0" && val === "ENDSEC") {
      if (enSeccionEntities) procesarEntidadActual();
      enSeccionEntities = false;
      entTipo = "";
      continue;
    }

    if (!enSeccionEntities) continue;

    if (code === "0") {
      procesarEntidadActual();
      entTipo = val.toUpperCase();
      entLayer = "";
      entTextParts = [];
      x10 = null; y20 = null; x11 = null; y21 = null;
    } else if (entTipo === "TEXT" || entTipo === "MTEXT" || entTipo === "ATTRIB") {
      if (code === "8") entLayer = val;
      else if (code === "1" || code === "3") entTextParts.push(val);
      else if (code === "10") x10 = parseFloat(val);
      else if (code === "20") y20 = parseFloat(val);
      else if (code === "11") x11 = parseFloat(val);
      else if (code === "21") y21 = parseFloat(val);
    }
  }

  if (enSeccionEntities) procesarEntidadActual();

  return {
    pueblo: inferirPuebloDesdeNombreArchivoDxf(nombreArchivo),
    puntos,
    descartados
  };
}

async function compilarArchivosDxfSeleccionados(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;

  const estadoEl = document.getElementById("estadoCompiladorDxf");
  const descBox = document.getElementById("descartadosDxfBox");
  estadoEl.style.color = "#38bdf8";
  estadoEl.textContent = `Analizando ${files.length} archivo(s) .DXF...`;
  descBox.style.display = "none";
  descBox.innerHTML = "";

  const porPueblo = {};
  const todosDescartados = [];
  let totalValidos = 0;

  try {
    for (const file of files) {
      const txt = await file.text();
      const parsed = parsearArchivoDxfTexto(txt, file.name);
      if (!porPueblo[parsed.pueblo]) porPueblo[parsed.pueblo] = {};
      Object.keys(parsed.puntos).forEach(cod => {
        porPueblo[parsed.pueblo][cod] = parsed.puntos[cod];
      });
      if (parsed.descartados.length) todosDescartados.push(...parsed.descartados);
    }

    Object.keys(porPueblo).forEach(p => {
      totalValidos += Object.keys(porPueblo[p]).length;
    });

    if (todosDescartados.length > 0) {
      descBox.style.display = "block";
      descBox.innerHTML =
        `<div class="font-bold text-amber-300 mb-1">⚠️ ${todosDescartados.length} rotulación(es) descartada(s) por incumplir norma XX-XX:</div>` +
        todosDescartados.slice(0, 60).map(d => `<div>• ${escapeHtml(d)}</div>`).join("");
    }

    if (totalValidos === 0) {
      estadoEl.style.color = "#f87171";
      estadoEl.textContent = "No se encontró ningún elemento válido (N-XX, XX-XX, E-XX-XX, E-PREF-XX) con coordenadas UTM 30N.";
      return;
    }

    estadoEl.textContent = `Subiendo ${totalValidos} elemento(s) válidos a Google Drive...`;

    const res = await apiPost({
      action: "guardarDiccionarioGpsMasivo",
      pinAdmin: FTTH_STATE.pinAdminTemp,
      porPueblo: porPueblo,
      reemplazar: false
    }, 45000);

    if (!res || !res.ok) {
      throw new Error(res?.mensaje || res?.error || "Error guardando diccionario en Drive.");
    }

    await cargarDiccionarioGpsDesdeServidor(true);
    estadoEl.style.color = "#34d399";
    estadoEl.textContent = `✅ Guardados ${res.totalGuardados} elementos en ${Object.keys(porPueblo).join(", ")}.`;
    mostrarToast(`Planos .DXF actualizados (${res.totalGuardados} puntos)`);
  } catch (err) {
    estadoEl.style.color = "#f87171";
    estadoEl.textContent = "❌ Error compilando .DXF: " + (err.message || err);
  }
}

window.refrescarResumenAjustesDxf = function () {
  const resumenEl = document.getElementById("resumenDicGpsConfig");
  const sel = document.getElementById("selPuebloLimpiarDxf");
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
  const pueblos = Object.keys(porPueblo).sort((a, b) => a.localeCompare(b));

  let total = 0;
  pueblos.forEach(p => { total += Object.keys(porPueblo[p] || {}).length; });

  if (resumenEl) {
    const fecha = FTTH_STATE.diccionarioGps.actualizado
      ? new Date(FTTH_STATE.diccionarioGps.actualizado).toLocaleString("es-ES")
      : "Sin datos";
    resumenEl.textContent = `${pueblos.length} pueblo(s) · ${total} elementos GPS · Act: ${fecha}`;
  }

  if (sel) {
    sel.innerHTML = "";
    if (!pueblos.length) {
      sel.innerHTML = `<option value="">Sin pueblos cargados</option>`;
    } else {
      pueblos.forEach(p => {
        const n = Object.keys(porPueblo[p] || {}).length;
        const opt = document.createElement("option");
        opt.value = p;
        opt.textContent = `${p} (${n})`;
        sel.appendChild(opt);
      });
    }
  }
};

async function limpiarPuebloDxfSeleccionado() {
  const sel = document.getElementById("selPuebloLimpiarDxf");
  const pueblo = sel ? sel.value : "";
  if (!pueblo) return;

  if (!confirm(`¿Borrar todas las coordenadas .DXF guardadas de "${pueblo}"?\n(Tus fotos de Google Drive NO se borran).`)) {
    return;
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
    mostrarToast(`Limpiados ${res.borrados} elementos de ${pueblo}`);
  } catch (err) {
    mostrarToast("Error: " + (err.message || err), 3500);
  }
}
