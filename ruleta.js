// ============================================================================
// FTTH STUDIO PRO v4.2 — RULETA.JS
// Componente aislado de ruleta cilíndrica 3D fluida (PC rueda ±1 + arrastre
// con setPointerCapture + móvil táctil + toque central para teclado directo)
// ============================================================================

window.__ftthWheelJustInteracted = false;

(function () {
  const ITEM_H = 38; // Altura de cada fila (viewport = 3 * 38 = 114px)

  function marcarInteraccionRuleta() {
    window.__ftthWheelJustInteracted = true;
    clearTimeout(window.__ftthWheelTimer);
    window.__ftthWheelTimer = setTimeout(() => {
      window.__ftthWheelJustInteracted = false;
    }, 260);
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
    // col3: 01..99 con 2 dígitos; CTO añade 100..999 con 3 dígitos automáticamente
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
        <div class="wheel-hint">Desliza, usa la rueda/▲▼ o toca el número central para escribirlo</div>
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
    const cerrar = guardar => {
      if (cerrado) return;
      cerrado = true;
      marcarInteraccionRuleta();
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
      if (e.key === "Enter") { e.preventDefault(); cerrar(true); }
      else if (e.key === "Escape") { e.preventDefault(); cerrar(false); }
    });
    inp.addEventListener("blur", () => cerrar(true));

    vpEl.appendChild(inp);
    inp.focus();
    inp.select();
  }

  function mount(cfg) {
    // cfg: { prefixId, state: { tipo, numNodo, numCaja, prefijoRA }, onCommit(nextState, changedCol) }
    const { prefixId, state, onCommit } = cfg;
    const drawer = document.getElementById(`${prefixId}_drawer`);
    if (!drawer) return;

    const cols = {};

    function actualizarEstilosVecinos(col, idxActivo) {
      const nodes = col.nodes;
      // Limpiar rango anterior ampliado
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
      col.items = items;
      col.nodes = nodes;
      col.idx = idxInit;
      col.lastStyledIdx = null;
      col.vp = vp;
      col.track = track;
      col.shell = shell;
      cols[colKey] = col;

      const setTranslate = (yPx, animado) => {
        track.style.transition = animado ? "transform 190ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
        track.style.transform = `translate3d(0, ${yPx}px, 0)`;
      };

      col.irAIndice = (nuevoIdx, animado, dispararCommit) => {
        const maxI = col.items.length - 1;
        const clamped = Math.max(0, Math.min(maxI, nuevoIdx));
        col.idx = clamped;
        const yPx = (1 - clamped) * ITEM_H;
        setTranslate(yPx, animado);
        actualizarEstilosVecinos(col, clamped);

        if (dispararCommit) {
          const val = col.items[clamped].v;
          aplicarYNotificar(colKey, val);
        }
      };

      col.irAIndice(idxInit, false, false);

      if (col.bound) return;
      col.bound = true;

      // 1) Flechas ▲ / ▼
      shell.querySelectorAll(".wheel-arrow-btn").forEach(btn => {
        btn.addEventListener("pointerdown", e => e.stopPropagation());
        btn.addEventListener("click", e => {
          e.stopPropagation();
          marcarInteraccionRuleta();
          const dir = Number(btn.getAttribute("data-dir") || 0);
          col.irAIndice(col.idx + dir, true, true);
        });
      });

      // 2) Rueda del ratón en PC: ±1 exacto con giro animado visible, sin mover la página
      let wheelCommitTimer = null;
      shell.addEventListener("wheel", e => {
        e.preventDefault();
        e.stopPropagation();
        marcarInteraccionRuleta();
        const dir = e.deltaY > 0 ? 1 : -1;
        // Gira visualmente de inmediato
        col.irAIndice(col.idx + dir, true, false);
        clearTimeout(wheelCommitTimer);
        wheelCommitTimer = setTimeout(() => {
          const val = col.items[col.idx].v;
          aplicarYNotificar(colKey, val);
        }, 120);
      }, { passive: false });

      // 3) Arrastre universal (ratón y dedo) con setPointerCapture: NUNCA cierra al soltar fuera y confirma solo al soltar
      let dragging = false;
      let pointerId = null;
      let startY = 0;
      let startTrackY = 0;
      let currentTrackY = 0;
      let moved = false;

      vp.addEventListener("pointerdown", e => {
        if (e.target.closest(".wheel-inline-input")) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        marcarInteraccionRuleta();

        dragging = true;
        moved = false;
        pointerId = e.pointerId;
        startY = e.clientY;
        startTrackY = (1 - col.idx) * ITEM_H;
        currentTrackY = startTrackY;
        try { vp.setPointerCapture(pointerId); } catch (_) {}
        vp.classList.add("dragging");
        track.style.transition = "none";
      });

      vp.addEventListener("pointermove", e => {
        if (!dragging || e.pointerId !== pointerId) return;
        e.preventDefault();
        const dy = e.clientY - startY;
        if (Math.abs(dy) > 4) moved = true;

        const minY = (1 - (col.items.length - 1)) * ITEM_H - 18;
        const maxY = ITEM_H + 18;
        currentTrackY = Math.max(minY, Math.min(maxY, startTrackY + dy));
        track.style.transform = `translate3d(0, ${currentTrackY}px, 0)`;

        // Actualiza estilo visual mientras arrastras, SIN confirmar aún hasta soltar
        const liveIdx = Math.max(0, Math.min(col.items.length - 1, Math.round(1 - currentTrackY / ITEM_H)));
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
          const finalIdx = Math.max(0, Math.min(col.items.length - 1, Math.round(1 - currentTrackY / ITEM_H)));
          col.irAIndice(finalIdx, true, true);
        } else {
          // Fue un toque/clic limpio (sin arrastre)
          const rect = vp.getBoundingClientRect();
          const relY = e.clientY - rect.top;
          if (relY < ITEM_H) {
            col.irAIndice(col.idx - 1, true, true);
          } else if (relY > ITEM_H * 2) {
            col.irAIndice(col.idx + 1, true, true);
          } else {
            // Toque en el número central -> teclado numérico directo (sin icono ⌨️)
            const esNumerica = colKey === "col3" || (colKey === "col2" && state.tipo !== "EMPALME_RA");
            if (esNumerica) {
              const maxNum = colKey === "col3" && state.tipo === "CTO" ? 999 : 99;
              const valAct = Number(col.items[col.idx].v) || 1;
              abrirTecladoInline(vp, valAct, 1, maxNum, nuevoNum => {
                col.irAIndice(nuevoNum - 1, true, true);
              });
            }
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
          // Reconstruye SOLO col2 y col3 en caliente sin destruir el tambor Tipo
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

  window.FTTH_WHEEL = { buildHtml, mount };
})();
