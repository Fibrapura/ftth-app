// ============================================================================
// FTTH STUDIO PRO v4.4 — MAPA-DXF.JS
// Mapa (CTO círculo "CTO XX-XX", Nodo/Empalme cuadrado, PNOA IGN, botón 🎯)
// y Compilador .DXF streaming 4 MB (1+ GB, ANSI/UTF-8, NODO29 y CTO 99-999)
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

function obtenerPrefijosDxfSeguro() {
  if (Array.isArray(window.PREFIJOS_OFICIALES) && window.PREFIJOS_OFICIALES.length) {
    return window.PREFIJOS_OFICIALES;
  }
  return [
    "ANTS", "CAMH", "SISI", "VERA", "TURR", "GARR", "SJT", "VPLA", "GALL", "MOJC",
    "AGUI", "RNDA", "ALFC", "BEAS", "CNLS", "FLOR", "GJS", "HSAN", "SANJ", "ZAID"
  ];
}

// ==================== CARGA Y SINCRONIZACIÓN DICCIONARIO GPS ====================
async function cargarDiccionarioGpsDesdeServidor(forzarRemoto = true) {
  const local = await idbGet("meta", "diccionario_gps");
  if (local && local.porPueblo) {
    FTTH_STATE.diccionarioGps = local;
    fusionarPueblosEnCatalogo();
  }

  if (!forzarRemoto || !FTTH_STATE.pin) return FTTH_STATE.diccionarioGps;

  try {
    const res = await apiGet({ action: "getDiccionarioGpsGlobal" }, 25000);
    if (res && res.ok && res.porPueblo) {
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

    _leafletMap.on("click", () => cerrarPopupMapa());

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

function centrarMapaEnMiUbicacion() {
  if (!_leafletMap) return;
  const centrarEn = (lat, lng, acc) => {
    _mapaCentradoInicial = true;
    actualizarMarcadorUsuarioMapa({ lat, lng, acc, ok: true });
    _leafletMap.setView([lat, lng], (acc || 0) > 300 ? 16 : 19, { animate: true });
    setTimeout(refrescarMarcadoresMapa, 220);
  };

  if (FTTH_STATE.gpsLive.ok && (Date.now() - FTTH_STATE.gpsLive.ts) < 25000) {
    centrarEn(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng, FTTH_STATE.gpsLive.acc);
    return;
  }

  if (!navigator.geolocation) {
    mostrarToast("GPS no disponible en este dispositivo");
    return;
  }

  mostrarToast("Buscando tu ubicación...");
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
        () => mostrarToast("No se pudo obtener tu ubicación. Revisa el permiso GPS del navegador.", 3500),
        { enableHighAccuracy: false, timeout: 8500, maximumAge: 60000 }
      );
    },
    { enableHighAccuracy: true, timeout: 6500, maximumAge: 10000 }
  );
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
  const bounds = _leafletMap.getBounds().pad(0.15);
  const zoom = _leafletMap.getZoom();
  const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};

  const vistos = new Map();
  Object.keys(porPueblo).forEach(clave => {
    const mapa = porPueblo[clave] || {};
    Object.keys(mapa).forEach(codigo => {
      const pt = mapa[codigo];
      if (!pt || typeof pt.lat !== "number" || typeof pt.lng !== "number") return;
      if (!bounds.contains([pt.lat, pt.lng])) return;

      const dist = distanciaMetros(center.lat, center.lng, pt.lat, pt.lng);
      const puebloReal = resolverPuebloDePuntoDxf(clave, codigo, pt);
      const k = `${puebloReal}|${codigo}`;
      if (!vistos.has(k) || esPuebloOficial(clave)) {
        vistos.set(k, {
          pueblo: puebloReal,
          codigo,
          lat: pt.lat,
          lng: pt.lng,
          tipo: pt.tipo || "CTO",
          nodo: pt.nodo || "",
          dist
        });
      }
    });
  });

  const visibles = Array.from(vistos.values())
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 60);

  const mostrarEtiquetaFija = zoom >= 17 || visibles.length <= 28;

  _markersLayer.clearLayers();
  const pueblosVisibles = new Set();

  visibles.forEach(item => {
    pueblosVisibles.add(item.pueblo);
    const est = obtenerEstadoElementoEnDrive(item.pueblo, item.codigo);
    const esCompleto = Boolean(est && est.completo);

    const colorFill = esCompleto ? "#10b981" : "#f59e0b";
    const colorStroke = esCompleto ? "#6ee7b7" : "#fde68a";
    const labelClass = esCompleto ? "ftth-map-label ok" : "ftth-map-label pend";
    const labelVisible = formatearCodigoVisible(item.tipo, item.codigo);

    let marker;
    if (item.tipo === "CTO") {
      marker = L.circleMarker([item.lat, item.lng], {
        radius: zoom >= 17 ? 9 : 7,
        color: colorStroke,
        weight: 2.2,
        fillColor: colorFill,
        fillOpacity: 0.92
      });
    } else {
      const sz = zoom >= 17 ? 16 : 13;
      const sqIcon = L.divIcon({
        className: "ftth-sq-wrap",
        html: `<div style="width:${sz}px;height:${sz}px;background:${colorFill};border:2.2px solid ${colorStroke};border-radius:3px;box-shadow:0 2px 6px rgba(0,0,0,0.75);"></div>`,
        iconSize: [sz, sz],
        iconAnchor: [sz / 2, sz / 2]
      });
      marker = L.marker([item.lat, item.lng], { icon: sqIcon });
    }

    marker.bindTooltip(labelVisible, {
      permanent: mostrarEtiquetaFija,
      direction: "top",
      offset: [0, -9],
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
  const tieneAlgunaFoto = Boolean(est && est.archivos && est.archivos.length > 0);

  let estadoTxt = "";
  if (esCompleto) {
    estadoTxt = `🟢 Completo (${est.hechas}/${est.total})`;
  } else if (tieneAlgunaFoto) {
    estadoTxt = `🟠 Pendiente (${est.hechas}/${est.total} · Faltan: ${(est.faltan || []).join(", ")})`;
  } else {
    const req = item.tipo === "CTO" ? 4 : 2;
    estadoTxt = `🟠 Sin fotos en Drive (0/${req})`;
  }

  let distTxt = "";
  if (FTTH_STATE.gpsLive.ok) {
    const d = distanciaMetros(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng, item.lat, item.lng);
    distTxt = ` · ${formatearDistanciaHumana(d)}`;
  }

  document.getElementById("mpTitulo").textContent = formatearTituloElemento(item.tipo, item.codigo);
  document.getElementById("mpSubtitulo").textContent = `${item.pueblo}${distTxt} · ${estadoTxt}`;

  const btnMaps = document.getElementById("mpBtnMaps");
  btnMaps.href = `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;

  const btnFotos = document.getElementById("mpBtnFotos");
  btnFotos.onclick = () => {
    if (typeof window.abrirModalFotosDrive === "function") {
      window.abrirModalFotosDrive(item.pueblo, item.codigo, item.tipo);
    }
  };

  const btnUsar = document.getElementById("mpBtnUsar");
  btnUsar.textContent = tieneAlgunaFoto ? "📸 Completar" : "📸 Hacer fotos";
  btnUsar.onclick = () => {
    cerrarPopupMapa();
    if (typeof window.iniciarCompletarElemento === "function") {
      window.iniciarCompletarElemento(item.pueblo, item.codigo, item.tipo, item.lat, item.lng);
    }
  };

  const leg = document.getElementById("mapaLeyenda");
  if (leg) leg.style.display = "none";
  document.getElementById("mapaPopupElemento").style.display = "block";
}

function cerrarPopupMapa() {
  const el = document.getElementById("mapaPopupElemento");
  if (el) el.style.display = "none";
  const leg = document.getElementById("mapaLeyenda");
  if (leg) leg.style.display = "flex";
}

function parsearCodigoFlexibleMapa(texto) {
  const directo = normalizarCodigoStrict(texto) || normalizarCodigoDxfTolerante(texto);
  if (directo) return directo.codigo;

  const clean = normTexto(texto).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const pad2 = n => String(n).padStart(2, "0");

  // "cto 3 2" o "3 2" -> "03-02"
  let m = clean.match(/^(?:CTO\s+)?(\d{1,2})\s+(\d{1,3})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      return `${pad2(n1)}-${n2 < 100 ? pad2(n2) : String(n2)}`;
    }
  }
  // "0302" o "03145" -> "03-02" / "03-145"
  m = clean.match(/^(?:CTO\s*)?(\d{2})(\d{2,3})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      return `${m[1]}-${n2 < 100 ? pad2(n2) : String(n2)}`;
    }
  }
  // "nodo 5" / "n 5" / "n05" / "n5" -> "N-05"
  m = clean.match(/^(?:NODO|N)\s*(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) return `N-${pad2(n1)}`;
  }
  // "e 24 2" / "empalme 24 2" -> "E-24-02"
  m = clean.match(/^(?:EMPALME\s*RD?|E)\s+(\d{1,2})\s+(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) return `E-${pad2(n1)}-${pad2(n2)}`;
  }
  // "e vpla 1" -> "E-VPLA-01"
  m = clean.match(/^(?:EMPALME\s*RA?|E)\s+([A-Z]{3,4})\s+(\d{1,2})$/);
  if (m && obtenerPrefijosDxfSeguro().includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) return `E-${m[1]}-${pad2(n2)}`;
  }

  return null;
}

async function buscarDireccionEnMapa() {
  const inp = document.getElementById("mapaBuscarInput");
  const q = String(inp ? inp.value : "").trim();
  if (!q || !_leafletMap) return;

  const codigoBuscado = parsearCodigoFlexibleMapa(q);
  if (codigoBuscado) {
    const porPueblo = (FTTH_STATE.diccionarioGps && FTTH_STATE.diccionarioGps.porPueblo) || {};
    const center = _leafletMap.getCenter();
    let mejor = null;
    Object.keys(porPueblo).forEach(clave => {
      const pt = porPueblo[clave]?.[codigoBuscado];
      if (pt && typeof pt.lat === "number") {
        const d = distanciaMetros(center.lat, center.lng, pt.lat, pt.lng);
        const puebloReal = resolverPuebloDePuntoDxf(clave, codigoBuscado, pt);
        if (!mejor || d < mejor.dist) mejor = { pueblo: puebloReal, codigo: codigoBuscado, ...pt, dist: d };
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
      mostrarToast("No se encontró ese elemento ni dirección");
    }
  } catch (_) {
    mostrarToast("Error buscando dirección");
  }
}

// ==================== COMPILADOR .DXF STREAMING SEGURO (1+ GB, HUSO 30N -> WGS84) ====================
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
  "CATASTRO", "CALLE", "CALLEJERO", "PORTAL", "PARCELA", "MANZANA",
  "CARRETERA", "VIAL", "EDIFIC", "TOPO", "CARTO", "FACHADA", "NUMERACION", "LABELS"
];

function esCapaCartograficaIgnorada(layerName) {
  if (!layerName) return false;
  const up = normTexto(layerName).toUpperCase();
  return CAPAS_IGNORAR_DXF.some(k => up.includes(k));
}

// Parser tolerante y seguro para .DXF:
// Acepta NODO29, NODO 29, NODO-5, N-5, N05, CTO 3 2, CTO17-37, 20-2, 3-02, E24-2, E-VPLA-2, EMPALME VPLA 2...
// Sigue rechazando notas de fibra (# 1-4, 1-8), fechas (06-10-26) y carreteras (N-332).
function normalizarCodigoDxfTolerante(raw) {
  if (!raw) return null;
  const limpio = String(raw)
    .toUpperCase()
    .replace(/#\s*\d{1,2}\s*-\s*\d{1,2}/g, " ");
  const padded = " " + limpio.trim() + " ";
  const pad2 = n => String(n).padStart(2, "0");
  const prefijos = obtenerPrefijosDxfSeguro();

  // 1) Empalme RA: E-AGUI-01, E-AGUI-1, EAGUI01, E AGUI 1, EMPALME AGUI 2
  let m = padded.match(/(?:^|[^A-Z0-9-#])(?:(?:EMPALME|EMP)(?:\s*R\.?A\.?)?[\s-]+|E[\s-]*)([A-Z]{3,4})[\s-]*(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m && prefijos.includes(m[1])) {
    const n2 = Number(m[2]);
    if (n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RA", codigo: `E-${m[1]}-${pad2(n2)}`, nodo: "Empalmes RA", numNodo: 1, numCaja: n2, prefijo: m[1] };
    }
  }

  // 2) Empalme RD: E-24-02, E-24-2, E24-02, E 24 2, EMPALME 24-2, EMPALME RD 24 2
  m = padded.match(/(?:^|[^A-Z0-9-#])(?:(?:EMPALME|EMP)(?:\s*R\.?D\.?)?[\s-]+|E[\s-]*)(\d{1,2})(?:\s*-\s*|\s+)(\d{1,2})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) {
      return { tipo: "EMPALME_RD", codigo: `E-${pad2(n1)}-${pad2(n2)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  // 3) Nodo: NODO29, NODO 29, NODO-5, N-05, N-5, N 5, N05, N29 (descarta N-332)
  m = padded.match(/(?:^|[^A-Z0-9-#])(?:NODO[\s-]*(\d{1,2})|N(?:\s*-\s*|\s+)(\d{1,2})|N(\d{2}))(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1] || m[2] || m[3]);
    if (n1 >= 1 && n1 <= 99) {
      return { tipo: "NODO", codigo: `N-${pad2(n1)}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: 1, prefijo: "" };
    }
  }

  // 4) CTO con palabra explícita: CTO 20-87, CTO20-87, CTO 3 2, CTO 20-145
  m = padded.match(/(?:^|[^A-Z0-9-#])CTO[\s-]*(\d{1,2})(?:\s*-\s*|\s+)(\d{1,3})(?=$|[^A-Z0-9-])/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      const cStr = n2 < 100 ? pad2(n2) : String(n2);
      return { tipo: "CTO", codigo: `${pad2(n1)}-${cStr}`, nodo: `Nodo ${pad2(n1)}`, numNodo: n1, numCaja: n2, prefijo: "" };
    }
  }

  // 5) CTO sin prefijo: 20-02, 20-2, 3-02, 20-145 (exige al menos un bloque de 2+ dígitos para no leer fibras 1-4 / 1-8)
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

  let enSeccionEntities = false;
  let esperandoNombreSeccion = false;
  let entTipo = "";
  let entLayer = "";
  let entTextParts = [];
  let x10 = null, y20 = null, x11 = null, y21 = null;

  let codePendiente = null;
  let primeraLinea = true;
  let totalTextosEntities = 0;
  let textosFueraRango = 0;
  let muestraCoordFuera = null;

  function procesarEntidadActual() {
    if (!entTipo || !entTextParts.length) return;
    if (entTipo !== "TEXT" && entTipo !== "MTEXT" && entTipo !== "ATTRIB") return;
    totalTextosEntities++;
    if (esCapaCartograficaIgnorada(entLayer)) return;

    const textoCompleto = limpiarTextoMtextDxf(entTextParts.join(""));
    if (!textoCompleto) return;

    const useX = (x10 !== null && Math.abs(x10) > 1) ? x10 : x11;
    const useY = (y20 !== null && Math.abs(y20) > 1) ? y20 : y21;
    const wgs = convertirCoordsDxfAWgs84(useX, useY);
    if (!wgs) {
      textosFueraRango++;
      if (!muestraCoordFuera && isFinite(useX) && isFinite(useY)) {
        muestraCoordFuera = `X=${Math.round(useX)}, Y=${Math.round(useY)}`;
      }
      return;
    }

    const trozos = textoCompleto.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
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
          numCaja: info.numCaja
        };
        const puebloDest = puebloFijo || resolverPuebloDePuntoDxf(nombreArchivo, info.codigo, { ...ptObj, layer: entLayer });
        if (!porPuebloSalida[puebloDest]) porPuebloSalida[puebloDest] = {};
        porPuebloSalida[puebloDest][info.codigo] = ptObj;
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
      enSeccionEntities = (val.toUpperCase() === "ENTITIES");
      esperandoNombreSeccion = false;
      return;
    }
    if (code === "0" && val === "ENDSEC") {
      if (enSeccionEntities) procesarEntidadActual();
      enSeccionEntities = false;
      entTipo = "";
      return;
    }

    if (!enSeccionEntities) return;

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
  if (enSeccionEntities) procesarEntidadActual();

  return {
    descartados,
    diagnostico: { totalTextosEntities, textosFueraRango, muestraCoordFuera }
  };
}

async function compilarArchivosDxfSeleccionados(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;

  const estadoEl = document.getElementById("estadoCompiladorDxf");
  const descBox = document.getElementById("descartadosDxfBox");
  estadoEl.style.color = "#38bdf8";
  descBox.style.display = "none";
  descBox.innerHTML = "";

  const porPueblo = {};
  const todosDescartados = [];
  let totalValidos = 0;
  let diagTextos = 0;
  let diagFuera = 0;
  let diagMuestra = null;

  try {
    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      estadoEl.textContent = `Analizando (${fIdx + 1}/${files.length}) ${file.name} · 0%...`;
      const resFile = await parsearArchivoDxfStreaming(file, porPueblo, pct => {
        estadoEl.textContent = `Analizando (${fIdx + 1}/${files.length}) ${file.name} · ${pct}%...`;
      });
      if (resFile.descartados.length) todosDescartados.push(...resFile.descartados);
      if (resFile.diagnostico) {
        diagTextos += resFile.diagnostico.totalTextosEntities;
        diagFuera += resFile.diagnostico.textosFueraRango;
        if (!diagMuestra && resFile.diagnostico.muestraCoordFuera) diagMuestra = resFile.diagnostico.muestraCoordFuera;
      }
    }

    Object.keys(porPueblo).forEach(p => {
      totalValidos += Object.keys(porPueblo[p]).length;
    });

    if (todosDescartados.length > 0) {
      descBox.style.display = "block";
      descBox.innerHTML =
        `<div class="font-bold text-amber-300 mb-1">⚠️ ${todosDescartados.length} rotulación(es) descartada(s):</div>` +
        todosDescartados.slice(0, 60).map(d => `<div>• ${escapeHtml(d)}</div>`).join("");
    }

    if (totalValidos === 0) {
      estadoEl.style.color = "#f87171";
      let detalle = "";
      if (diagTextos === 0) {
        detalle = " (0 textos en ENTITIES: revisa si las etiquetas están dentro de bloques o si el archivo está vacío).";
      } else if (diagFuera > 0) {
        detalle = ` (leídos ${diagTextos} textos, pero ${diagFuera} fuera de UTM 30N; ej. ${diagMuestra || "coordenadas locales"}).`;
      }
      estadoEl.textContent = "No se encontró ningún elemento válido (N-XX, CTO XX-XX/XXX, E-XX-XX, E-PREF-XX) en UTM 30N" + detalle;
      return;
    }

    estadoEl.textContent = `Subiendo ${totalValidos} elemento(s) repartidos en ${Object.keys(porPueblo).length} pueblo(s) a Drive...`;

    const res = await apiPost({
      action: "guardarDiccionarioGpsMasivo",
      pinAdmin: FTTH_STATE.pinAdminTemp,
      porPueblo: porPueblo,
      reemplazar: false
    }, 60000);

    if (!res || !res.ok) {
      throw new Error(res?.mensaje || res?.error || "Error guardando diccionario en Drive.");
    }

    await cargarDiccionarioGpsDesdeServidor(true);
    estadoEl.style.color = "#34d399";
    estadoEl.textContent = `✅ Guardados ${res.totalGuardados} elementos en: ${Object.keys(porPueblo).sort().join(", ")}.`;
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
  const claves = Object.keys(porPueblo).sort((a, b) => a.localeCompare(b));

  let total = 0;
  claves.forEach(p => { total += Object.keys(porPueblo[p] || {}).length; });

  if (resumenEl) {
    const fecha = FTTH_STATE.diccionarioGps.actualizado
      ? new Date(FTTH_STATE.diccionarioGps.actualizado).toLocaleString("es-ES")
      : "Sin datos";
    resumenEl.textContent = `${claves.length} entrada(s) · ${total} elementos GPS · Act: ${fecha}`;
  }

  if (sel) {
    sel.innerHTML = "";
    if (!claves.length) {
      sel.innerHTML = `<option value="">Sin planos cargados</option>`;
    } else {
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
