// ============================================================================
// FTTH STUDIO PRO v4.5 — RULETA.JS
// Ruleta cilíndrica 3D con física de inercia (frenado al toque, commit solo
// al detenerse), rueda ±1 en PC, setPointerCapture y teclado inline central
// ============================================================================

window.__ftthWheelJustInteracted = false;

(function () {
  const ITEM_H = 38; // Altura de cada fila (viewport = 3 * 38 = 114px)
  let _pendingFlushFn = null;
  let _activeStopInertiaFns = new Set();

  function marcarInteraccionRuleta(ms = 240) {
    window.__ftthWheelJustInteracted = true;
    clearTimeout(window.__ftthWheelTimer);
    window.__ftthWheelTimer = setTimeout(() => {
      window.__ftthWheelJustInteracted = false;
    }, ms);
  }

  function obtenerPrefijosSeguro() {
    if (Array.isArray(window.PREFIJOS_OFICIALES) && window.PREFIJOS_OFICIALES.length) {
      return window.PREFIJOS_OFICIALES;
    }
    return [
      "ANTS", "CAMH", "SISI", "VERA", "TURR", "GARR", "SJT", "VPLA", "GALL", "MOJC",
      "AGUI", "RNDA", "ALFC", "BEAS", "CNLS", "FLOR", "GJS", "HSAN", "SANJ", "ZAID"
    ];
  }

  function obtenerItemsColumna(colKey, tipo) {
    if (colKey === "tipo") {
      return [
        { v: "CTO", l: "CTO" },
        { v: "EMPALME_RD", l: "Emp. RD" },
        { v: "EMPALME_RA", l: "Emp. RA" },
        { v: "NODO", l: "Nodo" }
      ];
    }
    if (colKey === "col2") {
      if (tipo === "EMPALME_RA") {
        return obtenerPrefijosSeguro().map(p => ({ v: p, l: p }));
      }
      return Array.from({ length: 99 }, (_, i) => {
        const n = i + 1;
        return { v: String(n), l: String(n).padStart(2, "0") };
      });
    }
    const max = tipo === "CTO" ? 999 : 99;
    return Array.from({ length: max }, (_, i) => {
      const n = i + 1;
      return { v: String(n), l: n < 100 ? String(n).padStart(2, "0") : String(n) };
    });
  }

  function buildHtml(prefixId) {
    return `
      <div class="wheel-drawer !mb-0" id="${prefixId}_drawer" onclick="event.stopPropagation()">
        <div class="wheel-grid">
          <div class="wheel-col-wrap" id="${prefixId}_wrap_tipo">
            <div class="wheel-col-label">Tipo</div>
            <div class="wheel-col-shell" id="${prefixId}_shell_tipo">
              <button type="button" class="wheel-arrow-btn" data-dir="-1">▲</button>
              <div class="wheel-viewport" id="${prefixId}_vp_tipo">
                <div class="wheel-band"></div>
                <div class="wheel-track" id="${prefixId}_track_tipo"></div>
              </div>
              <button type="button" class="wheel-arrow-btn" data-dir="1">▼</button>
            </div>
          </div>

          <div class="wheel-col-wrap" id="${prefixId}_wrap_col2">
            <div class="wheel-col-label" id="${prefixId}_lbl_col2">Nodo</div>
            <div class="wheel-col-shell" id="${prefixId}_shell_col2">
              <button type="button" class="wheel-arrow-btn" data-dir="-1">▲</button>
              <div class="wheel-viewport" id="${prefixId}_vp_col2">
                <div class="wheel-band"></div>
                <div class="wheel-track" id="${prefixId}_track_col2"></div>
              </div>
              <button type="button" class="wheel-arrow-btn" data-dir="1">▼</button>
            </div>
          </div>

          <div class="wheel-col-wrap" id="${prefixId}_wrap_col3">
            <div class="wheel-col-label" id="${prefixId}_lbl_col3">Nº</div>
            <div class="wheel-col-shell" id="${prefixId}_shell_col3">
              <button type="button" class="wheel-arrow-btn" data-dir="-1">▲</button>
              <div class="wheel-viewport" id="${prefixId}_vp_col3">
                <div class="wheel-band"></div>
                <div class="wheel-track" id="${prefixId}_track_col3"></div>
              </div>
              <button type="button" class="wheel-arrow-btn" data-dir="1">▼</button>
            </div>
          </div>
        </div>
        <div class="wheel-hint">Desliza, usa la rueda o toca el centro para escribir</div>
      </div>
    `;
  }

  function abrirTecladoInline(vpEl, valorActual, minVal, maxVal, onConfirm) {
    if (vpEl.querySelector(".wheel-inline-input")) return;
    const inp = document.createElement("input");
    inp.type = "number";
    inp.inputMode = "numeric";
    inp.min = String(minVal);
    inp.max = String(maxVal);
    inp.value = String(valorActual);
    inp.className = "wheel-inline-input";

    let cerrado = false;
    const cerrar = (guardar, bloquearCierreExterior) => {
      if (cerrado) return;
      cerrado = true;
      if (bloquearCierreExterior) marcarInteraccionRuleta(180);
      const n = parseInt(inp.value, 10);
      inp.remove();
      if (guardar && !isNaN(n)) {
        onConfirm(Math.max(minVal, Math.min(maxVal, n)));
      }
    };

    inp.addEventListener("pointerdown", e => e.stopPropagation());
    inp.addEventListener("click", e => e.stopPropagation());
    inp.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); cerrar(true, true); }
      else if (e.key === "Escape") { e.preventDefault(); cerrar(false, true); }
    });
    inp.addEventListener("blur", () => cerrar(true, false));

    vpEl.appendChild(inp);
    inp.focus();
    inp.select();
  }

  function flush() {
    // Detiene y confirma cualquier inercia activa antes de cerrar
    const fns = Array.from(_activeStopInertiaFns);
    _activeStopInertiaFns.clear();
    fns.forEach(fn => {
      try { fn(true); } catch (_) {}
    });

    if (typeof _pendingFlushFn === "function") {
      const fn = _pendingFlushFn;
      _pendingFlushFn = null;
      fn();
    }
  }

  function mount(cfg) {
    const { prefixId, state, onCommit } = cfg;
    const drawer = document.getElementById(`${prefixId}_drawer`);
    if (!drawer) return;

    const cols = {};
    let tipoWheelTimer = null;

    function actualizarEstilosVecinos(col, idxActivo) {
      const nodes = col.nodes;
      const prev = col.lastStyledIdx;
      if (prev !== null) {
        for (let i = Math.max(0, prev - 3); i <= Math.min(nodes.length - 1, prev + 3); i++) {
          nodes[i].className = "wheel-item";
        }
      }
      for (let i = Math.max(0, idxActivo - 2); i <= Math.min(nodes.length - 1, idxActivo + 2); i++) {
        const d = Math.abs(i - idxActivo);
        if (d === 0) nodes[i].className = "wheel-item w-center";
        else if (d === 1) nodes[i].className = "wheel-item w-near";
        else nodes[i].className = "wheel-item w-far";
      }
      col.lastStyledIdx = idxActivo;
    }

    function pintarColumna(colKey, items, selectedVal) {
      const wrap = document.getElementById(`${prefixId}_wrap_${colKey}`);
      const shell = document.getElementById(`${prefixId}_shell_${colKey}`);
      const vp = document.getElementById(`${prefixId}_vp_${colKey}`);
      const track = document.getElementById(`${prefixId}_track_${colKey}`);
      if (!wrap || !shell || !vp || !track) return;

      if (colKey === "col2") {
        const lbl = document.getElementById(`${prefixId}_lbl_col2`);
        if (lbl) lbl.textContent = state.tipo === "EMPALME_RA" ? "Prefijo" : "Nodo";
      }
      if (colKey === "col3") {
        const disabled = state.tipo === "NODO";
        wrap.style.opacity = disabled ? "0.25" : "1";
        wrap.style.pointerEvents = disabled ? "none" : "auto";
      }

      const frag = document.createDocumentFragment();
      const nodes = [];
      for (let i = 0; i < items.length; i++) {
        const div = document.createElement("div");
        div.className = "wheel-item";
        div.textContent = items[i].l;
        frag.appendChild(div);
        nodes.push(div);
      }
      track.innerHTML = "";
      track.appendChild(frag);

      let idxInit = items.findIndex(it => String(it.v) === String(selectedVal));
      if (idxInit < 0) idxInit = 0;

      const col = cols[colKey] || { key: colKey, bound: false };
      if (col.detenerInercia) col.detenerInercia(false);

      col.items = items;
      col.nodes = nodes;
      col.idx = idxInit;
      col.currentY = (1 - idxInit) * ITEM_H;
      col.lastStyledIdx = null;
      col.vp = vp;
      col.track = track;
      col.shell = shell;
      col.rafId = null;
      cols[colKey] = col;

      const setTranslate = (yPx, animado, durMs = 175) => {
        col.currentY = yPx;
        track.style.transition = animado ? `transform ${durMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : "none";
        track.style.transform = `translate3d(0, ${yPx}px, 0)`;
      };

      col.irAIndice = (nuevoIdx, animado, dispararCommit, durMs = 175) => {
        const maxI = col.items.length - 1;
        const clamped = Math.max(0, Math.min(maxI, nuevoIdx));
        col.idx = clamped;
        const yPx = (1 - clamped) * ITEM_H;
        setTranslate(yPx, animado, durMs);
        actualizarEstilosVecinos(col, clamped);

        if (dispararCommit) {
          const val = col.items[clamped].v;
          aplicarYNotificar(colKey, val);
        }
      };

      col.detenerInercia = (encajarYConfirmar) => {
        if (col.rafId !== null) {
          cancelAnimationFrame(col.rafId);
          col.rafId = null;
        }
        _activeStopInertiaFns.delete(col._stopWrapper);
        if (encajarYConfirmar) {
          const idxActual = Math.max(0, Math.min(col.items.length - 1, Math.round(1 - col.currentY / ITEM_H)));
          col.irAIndice(idxActual, false, true);
        }
      };

      col._stopWrapper = (confirmar) => col.detenerInercia(confirmar);

      col.lanzarInercia = (velPxPorMs) => {
        col.detenerInercia(false);
        const maxI = col.items.length - 1;
        const minY = (1 - maxI) * ITEM_H;
        const maxY = ITEM_H;

        // Calibración: muy corta en Tipo (4 ítems), más suelta en Nodo (99) y Nº (999)
        const esTipo = colKey === "tipo";
        const esLarga = col.items.length > 100;
        const friccion = esTipo ? 0.80 : (esLarga ? 0.945 : 0.925);
        const maxVel = esTipo ? 0.95 : (esLarga ? 4.4 : 3.2);
        const umbralParada = esTipo ? 0.08 : 0.045;

        let vel = Math.max(-maxVel, Math.min(maxVel, velPxPorMs));
        let lastTs = performance.now();
        track.style.transition = "none";

        _activeStopInertiaFns.add(col._stopWrapper);

        const paso = (now) => {
          const dt = Math.min(34, Math.max(4, now - lastTs));
          lastTs = now;

          let nextY = col.currentY + vel * dt;

          // Tope suave en extremos
          if (nextY > maxY) {
            nextY = maxY;
            vel = 0;
          } else if (nextY < minY) {
            nextY = minY;
            vel = 0;
          }

          col.currentY = nextY;
          track.style.transform = `translate3d(0, ${nextY}px, 0)`;

          const liveIdx = Math.max(0, Math.min(maxI, Math.round(1 - nextY / ITEM_H)));
          if (liveIdx !== col.lastStyledIdx) {
            actualizarEstilosVecinos(col, liveIdx);
          }

          vel *= Math.pow(friccion, dt / 16.67);

          if (Math.abs(vel) > umbralParada) {
            col.rafId = requestAnimationFrame(paso);
          } else {
            col.rafId = null;
            _activeStopInertiaFns.delete(col._stopWrapper);
            const finalIdx = Math.max(0, Math.min(maxI, Math.round(1 - col.currentY / ITEM_H)));
            col.irAIndice(finalIdx, true, true, 150);
          }
        };

        col.rafId = requestAnimationFrame(paso);
      };

      col.irAIndice(idxInit, false, false);

      if (col.bound) return;
      col.bound = true;

      // 1) Flechas ▲ / ▼
      shell.querySelectorAll(".wheel-arrow-btn").forEach(btn => {
        btn.addEventListener("pointerdown", e => {
          e.stopPropagation();
          col.detenerInercia(false);
        });
        btn.addEventListener("click", e => {
          e.stopPropagation();
          marcarInteraccionRuleta();
          const dir = Number(btn.getAttribute("data-dir") || 0);
          col.irAIndice(col.idx + dir, true, true);
        });
      });

      // 2) Rueda del ratón en PC: ±1 exacto con giro animado y sin mover la página
      shell.addEventListener("wheel", e => {
        e.preventDefault();
        e.stopPropagation();
        col.detenerInercia(false);
        marcarInteraccionRuleta(180);
        const dir = e.deltaY > 0 ? 1 : -1;

        if (colKey !== "tipo") {
          col.irAIndice(col.idx + dir, true, true);
          return;
        }

        col.irAIndice(col.idx + dir, true, false);
        clearTimeout(tipoWheelTimer);
        const ejecutarTipo = () => {
          clearTimeout(tipoWheelTimer);
          tipoWheelTimer = null;
          if (_pendingFlushFn === ejecutarTipo) _pendingFlushFn = null;
          aplicarYNotificar("tipo", col.items[col.idx].v);
        };
        _pendingFlushFn = ejecutarTipo;
        tipoWheelTimer = setTimeout(ejecutarTipo, 110);
      }, { passive: false });

      // 3) Arrastre táctil/ratón con inercia física + frenado instantáneo al tocar
      let dragging = false;
      let pointerId = null;
      let startY = 0;
      let startTrackY = 0;
      let moved = false;
      let estabaEnInerciaAlTocar = false;
      let muestras = []; // [{ y, t }]

      vp.addEventListener("pointerdown", e => {
        if (e.target.closest(".wheel-inline-input")) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        marcarInteraccionRuleta();

        // Si estaba girando por inercia, frena al instante justo donde está bajo el dedo
        estabaEnInerciaAlTocar = col.rafId !== null;
        if (estabaEnInerciaAlTocar) {
          col.detenerInercia(false);
        }

        dragging = true;
        moved = false;
        pointerId = e.pointerId;
        startY = e.clientY;
        startTrackY = estabaEnInerciaAlTocar ? col.currentY : (1 - col.idx) * ITEM_H;
        col.currentY = startTrackY;
        muestras = [{ y: e.clientY, t: performance.now() }];

        try { vp.setPointerCapture(pointerId); } catch (_) {}
        vp.classList.add("dragging");
        track.style.transition = "none";
      });

      vp.addEventListener("pointermove", e => {
        if (!dragging || e.pointerId !== pointerId) return;
        e.preventDefault();
        const dy = e.clientY - startY;
        if (Math.abs(dy) > 4) moved = true;

        const now = performance.now();
        muestras.push({ y: e.clientY, t: now });
        while (muestras.length > 2 && now - muestras[0].t > 100) {
          muestras.shift();
        }

        const minY = (1 - (col.items.length - 1)) * ITEM_H - 18;
        const maxY = ITEM_H + 18;
        const nextY = Math.max(minY, Math.min(maxY, startTrackY + dy));
        col.currentY = nextY;
        track.style.transform = `translate3d(0, ${nextY}px, 0)`;

        const liveIdx = Math.max(0, Math.min(col.items.length - 1, Math.round(1 - nextY / ITEM_H)));
        if (liveIdx !== col.lastStyledIdx) {
          actualizarEstilosVecinos(col, liveIdx);
        }
      });

      const terminarArrastre = e => {
        if (!dragging || e.pointerId !== pointerId) return;
        dragging = false;
        vp.classList.remove("dragging");
        try { vp.releasePointerCapture(pointerId); } catch (_) {}
        pointerId = null;
        marcarInteraccionRuleta();

        if (moved) {
          // Calcular velocidad en los últimos ~90 ms
          const now = performance.now();
          let vel = 0;
          if (muestras.length >= 2) {
            const ult = muestras[muestras.length - 1];
            const ref = muestras[0];
            const dt = ult.t - ref.t;
            // Si dejó el dedo quieto >70 ms antes de soltar, no lanzar inercia
            if (dt > 8 && (now - ult.t) < 70) {
              vel = (ult.y - ref.y) / dt;
            }
          }

          const umbralLanzamiento = colKey === "tipo" ? 0.35 : 0.16;
          if (Math.abs(vel) >= umbralLanzamiento) {
            col.lanzarInercia(vel);
          } else {
            const finalIdx = Math.max(0, Math.min(col.items.length - 1, Math.round(1 - col.currentY / ITEM_H)));
            col.irAIndice(finalIdx, true, true);
          }
          return;
        }

        // Si tocó solo para frenar la inercia en seco, encajar ahí y confirmar sin abrir teclado
        if (estabaEnInerciaAlTocar) {
          const idxFrenado = Math.max(0, Math.min(col.items.length - 1, Math.round(1 - col.currentY / ITEM_H)));
          col.irAIndice(idxFrenado, true, true);
          return;
        }

        // Toque limpio sin arrastre
        const rect = vp.getBoundingClientRect();
        const relY = e.clientY - rect.top;
        if (relY < ITEM_H) {
          col.irAIndice(col.idx - 1, true, true);
        } else if (relY > ITEM_H * 2) {
          col.irAIndice(col.idx + 1, true, true);
        } else {
          const esNumerica = colKey === "col3" || (colKey === "col2" && state.tipo !== "EMPALME_RA");
          if (esNumerica) {
            const maxNum = colKey === "col3" && state.tipo === "CTO" ? 999 : 99;
            const valAct = Number(col.items[col.idx].v) || 1;
            abrirTecladoInline(vp, valAct, 1, maxNum, nuevoNum => {
              col.irAIndice(nuevoNum - 1, true, true);
            });
          }
        }
      };

      vp.addEventListener("pointerup", terminarArrastre);
      vp.addEventListener("pointercancel", terminarArrastre);
    }

    function aplicarYNotificar(colKey, val) {
      if (colKey === "tipo") {
        const cambioTipo = state.tipo !== val;
        state.tipo = val;
        if (val !== "CTO" && state.numCaja > 99) state.numCaja = 99;
        if (cambioTipo) {
          pintarColumna("col2", obtenerItemsColumna("col2", state.tipo), state.tipo === "EMPALME_RA" ? state.prefijoRA : state.numNodo);
          pintarColumna("col3", obtenerItemsColumna("col3", state.tipo), state.numCaja);
        }
      } else if (colKey === "col2") {
        if (state.tipo === "EMPALME_RA") state.prefijoRA = val;
        else state.numNodo = Number(val);
      } else if (colKey === "col3") {
        state.numCaja = Number(val);
      }

      if (typeof onCommit === "function") {
        onCommit({ ...state }, colKey);
      }
    }

    pintarColumna("tipo", obtenerItemsColumna("tipo", state.tipo), state.tipo);
    pintarColumna("col2", obtenerItemsColumna("col2", state.tipo), state.tipo === "EMPALME_RA" ? state.prefijoRA : state.numNodo);
    pintarColumna("col3", obtenerItemsColumna("col3", state.tipo), state.numCaja);
  }

  window.FTTH_WHEEL = { buildHtml, mount, flush };
})();
