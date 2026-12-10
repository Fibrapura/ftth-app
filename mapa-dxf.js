// ============================================================================
// FTTH STUDIO PRO v4.6 — MAPA-DXF.JS
// Marcadores diferenciados (Cuadrado recto N / E, Círculo CTO con F/R/A/P),
// Compilador .DXF streaming 4 MB (BLOCKS + ENTITIES + INSERT/ATTRIB + 22m)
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

function construirIconoMarcadorMapa(item, esCompleto, zoom) {
  const colorFill = esCompleto ? "#10b981" : "#f59e0b";
  const colorStroke = esCompleto ? "#6ee7b7" : "#fde68a";
  const big = zoom >= 17;

  if (item.tipo === "NODO") {
    const sz = big ? 23 : 19;
    const fz = big ? 13 : 11;
    return L.divIcon({
      className: "ftth-marker-wrap",
      html: `<div style="width:${sz}px;height:${sz}px;background:${colorFill};border:2.2px solid ${colorStroke};border-radius:0;display:flex;align-items:center;justify-content:center;color:#09090b;font-family:'JetBrains Mono',sans-serif;font-weight:900;font-size:${fz}px;line-height:1;box-shadow:0 2px 7px rgba(0,0,0,0.82);">N</div>`,
      iconSize: [sz, sz],
      iconAnchor: [sz / 2, sz / 2]
    });
  }

  if (item.tipo === "EMPALME_RD" || item.tipo === "EMPALME_RA") {
    const sz = big ? 20 : 17;
    const fz = big ? 12 : 10;
    return L.divIcon({
      className: "ftth-marker-wrap",
      html: `<div style="width:${sz}px;height:${sz}px;background:${colorFill};border:2.2px solid ${colorStroke};border-radius:0;display:flex;align-items:center;justify-content:center;color:#09090b;font-family:'JetBrains Mono',sans-serif;font-weight:900;font-size:${fz}px;line-height:1;box-shadow:0 2px 6px rgba(0,0,0,0.82);">E</div>`,
      iconSize: [sz, sz],
      iconAnchor: [sz / 2, sz / 2]
    });
  }

  const emp = ["F", "R", "A", "P"].includes(String(item.emp || "").toUpperCase())
    ? String(item.emp).toUpperCase()
    : "";
  const sz = emp ? (big ? 21 : 18) : (big ? 18 : 14);
  const fz = big ? 11.5 : 10;
  return L.divIcon({
    className: "ftth-marker-wrap",
    html: `<div style="width:${sz}px;height:${sz}px;background:${colorFill};border:2.2px solid ${colorStroke};border-radius:9999px;display:flex;align-items:center;justify-content:center;color:#09090b;font-family:'JetBrains Mono',sans-serif;font-weight:900;font-size:${fz}px;line-height:1;box-shadow:0 2px 6px rgba(0,0,0,0.82);">${emp}</div>`,
    iconSize: [sz, sz],
    iconAnchor: [sz / 2, sz / 2]
  });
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
          emp: pt.emp || "",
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

    const labelClass = esCompleto ? "ftth-map-label ok" : "ftth-map-label pend";
    const labelVisible = formatearCodigoVisible(item.tipo, item.codigo);
    const icon = construirIconoMarcadorMapa(item, esCompleto, zoom);

    const marker = L.marker([item.lat, item.lng], {
      icon,
      zIndexOffset: item.tipo === "NODO" ? 300 : (item.tipo === "CTO" ? 100 : 200)
    });

    marker.bindTooltip(labelVisible, {
      permanent: mostrarEtiquetaFija,
      direction: "top",
      offset: [0, -11],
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
    estadoTxt = `🟠 ${textoFaltanVistas(est.faltan)} (${est.hechas}/${est.total})`;
  } else {
    const req = item.tipo === "CTO" ? 4 : 2;
    estadoTxt = `🟠 Sin fotos todavía (0/${req})`;
  }

  let distTxt = "";
  if (FTTH_STATE.gpsLive.ok) {
    const d = distanciaMetros(FTTH_STATE.gpsLive.lat, FTTH_STATE.gpsLive.lng, item.lat, item.lng);
    distTxt = ` · ${formatearDistanciaHumana(d)}`;
  }

  const empTxt = item.tipo === "CTO" ? etiquetaEmplazamiento(item.emp) : "";
  const tituloBase = formatearTituloElemento(item.tipo, item.codigo);
  document.getElementById("mpTitulo").textContent = empTxt ? `${tituloBase} · ${empTxt}` : tituloBase;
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
  btnUsar.textContent = tieneAlgunaFoto ? "📸 Añadir más fotos" : "📸 Añadir fotos";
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

  let m = clean.match(/^(?:CTO\s+)?(\d{1,2})\s+(\d{1,3})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      return `${pad2(n1)}-${n2 < 100 ? pad2(n2) : String(n2)}`;
    }
  }
  m = clean.match(/^(?:CTO\s*)?(\d{2})(\d{2,3})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 999) {
      return `${m[1]}-${n2 < 100 ? pad2(n2) : String(n2)}`;
    }
  }
  m = clean.match(/^(?:NODO|N)\s*(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]);
    if (n1 >= 1 && n1 <= 99) return `N-${pad2(n1)}`;
  }
  m = clean.match(/^(?:EMPALME\s*RD?|E)\s+(\d{1,2})\s+(\d{1,2})$/);
  if (m) {
    const n1 = Number(m[1]), n2 = Number(m[2]);
    if (n1 >= 1 && n1 <= 99 && n2 >= 1 && n2 <= 99) return `E-${pad2(n1)}-${pad2(n2)}`;
  }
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
      mostrarToast("Sin resultados");
    }
  } catch (_) {
    mostrarToast("Error buscando dirección");
  }
}

// ==================== COMPILADOR .DXF STREAMING (BLOCKS + ENTITIES + F/R/A/P) ====================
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
  "CARRETERA", "VIAL", "EDIFIC", "TOPO", "CARTO", "NUMERACION", "LABELS"
];

function esCapaCartograficaIgnorada(layerName) {
  if (!layerName) return false;
  const up = normTexto(layerName).toUpperCase();
  if (up.includes("CTO") || up.includes("CAJA") || up.includes("R.D") || /\bRD\b/.test(up)) return false;
  if (up.includes("FACHADA")) return true;
  return CAPAS_IGNORAR_DXF.some(k => up.includes(k));
}

function deducirEmplazamientoDesdeNombre(rawStr, permitirSufijoLetra) {
  if (!rawStr) return "";
  const up = normTexto(rawStr).toUpperCase();

  // 1) Palabras completas o abreviaturas claras
  if (up.includes("FACHADA") || up.includes("FACHA") || /\bFACH?\b/.test(up)) return "F";
  if (up.includes("REGISTRO") || up.includes("RITI") || up.includes("RITU") || up.includes("INTERIOR") || /\bREG\b/.test(up)) return "R";
  if (up.includes("ARQUETA") || up.includes("CAMARA") || up.includes("SUBTERR") || /\bARQ\b/.test(up)) return "A";
  if (up.includes("POSTE") || up.includes("APOYO") || up.includes("AEREO") || /\bPOST?\b/.test(up)) return "P";

  if (permitirSufijoLetra) {
    // Limpiar "R.D." y "R.A." antes de buscar letras sueltas para evitar falsos positivos con la "R"
    const sinRed = up.replace(/\bR\.?\s*[DA]\.?\b/g, " ").trim();

    // Letra entre paréntesis o corchetes: "CTO (F)", "R.D. CTO [P]"
    let m = sinRed.match(/[\(\[]\s*([FRAP])\s*[\)\]]/);
    if (m) return m[1];

    // Letra suelta exactamente (nombre de bloque "F", "R", "A", "P")
    if (/^[FRAP]$/.test(sinRed)) return sinRed;

    // Patrones con CTO/CAJA + capacidad opcional + letra: "CTO_F", "CTO-16-P", "CTO16F", "F_CTO"
    m = sinRed.match(/(?:CTO|CAJA)[_\s-]*\d{0,2}[_\s-]*([FRAP])(?:\b|[_-]|$)/);
    if (m) return m[1];

    m = sinRed.match(/(?:^|[_\s-])([FRAP])[_\s-]+(?:CTO|CAJA)\b/);
    if (m) return m[1];

    // Nombre de bloque tipo "SIMB_F", "BLOQUE_P", "CAJA_8_A"
    if (sinRed.includes("CTO") || sinRed.includes("CAJA") || sinRed.includes("SIMB") || sinRed.includes("FTTH")) {
      m = sinRed.match(/(?:^|[_\s-])([FRAP])(?:\b|$)/);
      if (m) return m[1];
    }
  }
  return "";
}

function deducirEmplazamientoDesdeTextoSuelto(textoRaw) {
  const t = normTexto(textoRaw).toUpperCase().replace(/[^A-Z]/g, "");
  if (t === "F" || t === "R" || t === "A" || t === "P") return t;
  if (t === "FACHADA" || t === "FACH") return "F";
  if (t === "REGISTRO" || t === "REG" || t === "RITI") return "R";
  if (t === "ARQUETA" || t === "ARQ") return "A";
  if (t === "POSTE" || t === "POS") return "P";
  return "";
}

function deducirEmplazamientoJuntoACodigo(lineaRaw) {
  const up = normTexto(lineaRaw).toUpperCase().replace(/\bR\.?\s*[DA]\.?\b/g, " ");
  let m = up.match(/[\(\[]\s*([FRAP])\s*[\)\]]/);
  if (m) return m[1];
  m = up.match(/\b(FACHADA|REGISTRO|ARQUETA|POSTE)\b/);
  if (m) return m[1][0];
  m = up.match(/\d{1,2}\s*-\s*\d{1,3}\s+([FRAP])(?:\b|$)/);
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

  // --- Estado SECTION BLOCKS (extrae F/R/A/P dentro de definiciones de bloques AutoCAD) ---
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

  // --- Estado SECTION ENTITIES ---
  let entTipo = "";
  let entLayer = "";
  let entBlockName = "";
  let entHasAttribs = false;
  let entTextParts = [];
  let x10 = null, y20 = null, x11 = null, y21 = null;

  // Para heredar emplazamiento del INSERT a sus ATTRIB inmediatos
  let activeInsertEmp = "";
  let activeInsertWgs = null;

  let codePendiente = null;
  let primeraLinea = true;
  let totalTextosEntities = 0;
  let textosFueraRango = 0;
  let muestraCoordFuera = null;

  // Rejilla espacial para cruzar F/R/A/P (radio hasta 22 m)
  const ctosArchivo = [];
  const pistasEmpGrid = new Map();
  const insertsSinEmpGrid = new Map();
  const ctoLayersVistos = new Set();
  const CELL = 0.00035; // ~35 m

  function anadirPistaEmp(lat, lng, emp, prioridad) {
    const cx = Math.floor(lat / CELL);
    const cy = Math.floor(lng / CELL);
    const key = `${cx},${cy}`;
    let arr = pistasEmpGrid.get(key);
    if (!arr) { arr = []; pistasEmpGrid.set(key, arr); }
    arr.push({ lat, lng, emp, prioridad });
  }

  function anadirMuestraInsertSinEmp(lat, lng, blockName, layerName) {
    if (insertsSinEmpGrid.size > 4000) return;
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
      if (esCapaCartograficaIgnorada(entLayer)) return;

      const empBloque =
        blockEmpMap.get(entBlockName) ||
        deducirEmplazamientoDesdeNombre(entBlockName, true) ||
        deducirEmplazamientoDesdeNombre(entLayer, true);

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
    if (esCapaCartograficaIgnorada(entLayer)) return;

    const textoCompleto = limpiarTextoMtextDxf(entTextParts.join(""));
    if (!textoCompleto) return;

    const useX = (x10 !== null && Math.abs(x10) > 1) ? x10 : x11;
    const useY = (y20 !== null && Math.abs(y20) > 1) ? y20 : y21;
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

    // Letra suelta F/R/A/P dentro del símbolo
    const empSuelto = deducirEmplazamientoDesdeTextoSuelto(textoCompleto);
    if (empSuelto) {
      anadirPistaEmp(wgs.lat, wgs.lng, empSuelto, 1);
      return;
    }

    const empCapa = deducirEmplazamientoDesdeNombre(entLayer, true);
    const empInsertPadre = entTipo === "ATTRIB" ? activeInsertEmp : "";
    const trozos = textoCompleto.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);

    // ¿Algún otro trozo del mismo MTEXT es la letra F/R/A/P? (ej. "17-37\nF")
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
          numCaja: info.numCaja
        };
        if (info.tipo === "CTO") {
          if (entLayer && ctoLayersVistos.size < 12) ctoLayersVistos.add(entLayer);
          const empDirecto =
            empInsertPadre ||
            deducirEmplazamientoJuntoACodigo(trozo) ||
            empEnMismoTexto ||
            empCapa;
          if (empDirecto) ptObj.emp = empDirecto;
        }
        const puebloDest = puebloFijo || resolverPuebloDePuntoDxf(nombreArchivo, info.codigo, { ...ptObj, layer: entLayer });
        if (!porPuebloSalida[puebloDest]) porPuebloSalida[puebloDest] = {};
        porPuebloSalida[puebloDest][info.codigo] = ptObj;

        if (info.tipo === "CTO") {
          ctosArchivo.push(ptObj);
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

    // 1) Lectura de definiciones en SECTION BLOCKS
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

    // 2) Lectura de entidades en SECTION ENTITIES
    if (seccionActual !== "ENTITIES") return;

    if (code === "0") {
      procesarEntidadActual();
      entTipo = val.toUpperCase();
      entLayer = "";
      entBlockName = "";
      entHasAttribs = false;
      entTextParts = [];
      x10 = null; y20 = null; x11 = null; y21 = null;
    } else if (entTipo === "TEXT" || entTipo === "MTEXT" || entTipo === "ATTRIB") {
      if (code === "8") entLayer = val;
      else if (code === "1" || code === "3") entTextParts.push(val);
      else if (code === "10") x10 = parseFloat(val);
      else if (code === "20") y20 = parseFloat(val);
      else if (code === "11") x11 = parseFloat(val);
      else if (code === "21") y21 = parseFloat(val);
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

  // Cruce espacial rápido (radio hasta 22 m para absorber etiquetas desplazadas a la calle)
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
              if (dist <= 22 && dist < mejorDist) {
                mejorDist = dist;
                mejorEmp = p.emp;
              }
            }
          }
        }
      }

      if (mejorEmp) {
        cto.emp = mejorEmp;
      } else if (bloquesCercaSinEmp.size < 10) {
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const sinLista = insertsSinEmpGrid.get(`${cx + dx},${cy + dy}`);
            if (!sinLista) continue;
            for (let k = 0; k < sinLista.length; k++) {
              const s = sinLista[k];
              if (distanciaMetros(cto.lat, cto.lng, s.lat, s.lng) <= 20) {
                bloquesCercaSinEmp.add(`Bloque:"${s.b}" Capa:"${s.l}"`);
                if (bloquesCercaSinEmp.size >= 10) break;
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
      bloquesConEmpEnBlocks: blockEmpMap.size,
      bloquesCercaSinEmp: Array.from(bloquesCercaSinEmp),
      ctoLayers: Array.from(ctoLayersVistos)
    }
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
  const diagBloquesSinEmp = new Set();
  const diagCapasCto = new Set();
  let totalValidos = 0;
  let totalCtos = 0;
  let totalConEmp = 0;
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
        (resFile.diagnostico.bloquesCercaSinEmp || []).forEach(x => diagBloquesSinEmp.add(x));
        (resFile.diagnostico.ctoLayers || []).forEach(x => diagCapasCto.add(x));
      }
    }

    Object.keys(porPueblo).forEach(p => {
      const mapa = porPueblo[p];
      Object.keys(mapa).forEach(c => {
        totalValidos++;
        if (mapa[c] && mapa[c].tipo === "CTO") {
          totalCtos++;
          if (mapa[c].emp) totalConEmp++;
        }
      });
    });

    const notasDiag = [];
    if (todosDescartados.length > 0) {
      notasDiag.push(
        `<div class="font-bold text-amber-300 mb-1">⚠️ ${plural(todosDescartados.length, "rotulación descartada", "rotulaciones descartadas")}:</div>` +
        todosDescartados.slice(0, 60).map(d => `<div>• ${escapeHtml(d)}</div>`).join("")
      );
    }
    if (totalCtos > 0 && totalConEmp === 0) {
      const muestraB = Array.from(diagBloquesSinEmp).slice(0, 8);
      const muestraL = Array.from(diagCapasCto).slice(0, 6);
      notasDiag.push(
        `<div class="font-bold text-sky-300 mt-1">ℹ️ 0/${totalCtos} CTOs con F/R/A/P detectado.</div>` +
        (muestraL.length ? `<div>Capas CTO: ${escapeHtml(muestraL.join(" | "))}</div>` : "") +
        (muestraB.length ? muestraB.map(b => `<div>• ${escapeHtml(b)}</div>`).join("") : "")
      );
    }
    if (notasDiag.length > 0) {
      descBox.style.display = "block";
      descBox.innerHTML = notasDiag.join("");
    }

    if (totalValidos === 0) {
      estadoEl.style.color = "#f87171";
      let detalle = "";
      if (diagTextos === 0) {
        detalle = " (0 textos en ENTITIES).";
      } else if (diagFuera > 0) {
        detalle = ` (${diagTextos} textos leídos, ${diagFuera} fuera de UTM 30N; ej. ${diagMuestra || "coordenadas locales"}).`;
      }
      estadoEl.textContent = "Sin elementos válidos en UTM 30N" + detalle;
      return;
    }

    const numPueblos = Object.keys(porPueblo).length;
    estadoEl.textContent = `Guardando ${plural(totalValidos, "elemento", "elementos")} en ${plural(numPueblos, "pueblo", "pueblos")}...`;

    const res = await apiPost({
      action: "guardarDiccionarioGpsMasivo",
      pinAdmin: FTTH_STATE.pinAdminTemp,
      porPueblo: porPueblo,
      reemplazar: false
    }, 60000);

    if (!res || !res.ok) {
      throw new Error(res?.mensaje || res?.error || "Error guardando coordenadas.");
    }

    await cargarDiccionarioGpsDesdeServidor(true);
    estadoEl.style.color = "#34d399";
    const sufEmp = totalCtos > 0 ? ` (${totalConEmp}/${totalCtos} CTOs con F/R/A/P)` : "";
    estadoEl.textContent = `✅ Guardados ${res.totalGuardados} elementos${sufEmp} en: ${Object.keys(porPueblo).sort().join(", ")}.`;
    mostrarToast(`Planos actualizados (${plural(res.totalGuardados, "punto", "puntos")})`);
  } catch (err) {
    estadoEl.style.color = "#f87171";
    estadoEl.textContent = "❌ Error: " + (err.message || err);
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
    resumenEl.textContent = `${plural(claves.length, "pueblo", "pueblos")} · ${plural(total, "elemento", "elementos")} · ${fecha}`;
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

  if (!confirm(`¿Borrar las coordenadas .DXF de "${pueblo}"?`)) {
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
    mostrarToast(`Borrados ${plural(res.borrados, "elemento", "elementos")} de ${pueblo}`);
  } catch (err) {
    mostrarToast("Error: " + (err.message || err), 3500);
  }
}
