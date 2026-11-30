/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | PORTAL ENCARGADO DE MANTENIMIENTO
 * Conectado a MySQL (sgh_620) mediante API REST:
 * 1. Consultar Reportes de Averías / Incidencias (filtros dinámicos)
 * 2. Registrar Atención de Reparación
 *    - <<include>> Realizar Informe Técnico
 *    - <<include>> Notificar Habitación Reparada
 * 3. Cancelar / Posponer Reparación (<<extend>> modal interactivo)
 * 4. Consultar Historial de Mantenimientos (ficha técnica modal)
 */

const SGH_MAINT_STATE = {
  activeTab: 'section-reportes',
  statusFilter: 'ALL',
  selectedIncident: null,
  staffName: '',
  habitaciones: [],
  incidencias: [],
  historial: []
};

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.SGH_DB) return;
  const activeUser = await SGH_DB.requireAuth(['MANTENIMIENTO', 'GERENTE']);
  if (!activeUser) return;

  SGH_MAINT_STATE.staffName = activeUser.nombre;
  const avatarEl = document.querySelector('.supervisor-avatar');
  const nameEl = document.querySelector('.supervisor-name');
  if (avatarEl) avatarEl.textContent = activeUser.iniciales;
  if (nameEl) nameEl.textContent = activeUser.nombre;

  const logoutLink = document.querySelector('a[href="login.html"]');
  if (logoutLink) {
    logoutLink.addEventListener('click', (e) => {
      e.preventDefault();
      SGH_DB.logout().finally(() => {
        window.location.href = 'login.html';
      });
    });
  }

  initMaintNavigation();
  initFilters();
  initRepairModal();
  initNewIncidentModal();
  initPostponeModal();
  initFichaModal();
  await loadMaintData();
});

async function loadMaintData() {
  try {
    const [incRes, histRes, habRes] = await Promise.all([
      SGH_DB.request('/api/incidencias'),
      SGH_DB.request('/api/informes-mantenimiento'),
      SGH_DB.request('/api/habitaciones')
    ]);

    if (incRes.ok) SGH_MAINT_STATE.incidencias = incRes.incidencias || [];
    if (histRes.ok) SGH_MAINT_STATE.historial = histRes.historial || [];
    if (habRes.ok) SGH_MAINT_STATE.habitaciones = habRes.habitaciones || [];

    populateHabitacionesDropdown();
    renderIncidencias();
    renderHistorial();
    updateMaintKPIs();
  } catch (err) {
    showMaintToast('Error al cargar incidencias e informes desde MySQL.', 'error');
  }
}

function populateHabitacionesDropdown() {
  const sel = document.getElementById('new-inc-room-select');
  if (!sel) return;
  const habs = SGH_MAINT_STATE.habitaciones;
  sel.innerHTML = `<option value="">— Seleccionar habitación —</option>
    <option value="AREA_COMUN">Área Común / Infraestructura</option>` +
    habs.map(h =>
      `<option value="${h.id}">${h.numero} — ${h.nombre} (${h.categoria})</option>`
    ).join('');
}

function initMaintNavigation() {
  document.querySelectorAll('.maint-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      if (targetId) switchMaintSection(targetId);
    });
  });
}

function switchMaintSection(sectionId) {
  SGH_MAINT_STATE.activeTab = sectionId;
  document.querySelectorAll('.maint-nav-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-target') === sectionId);
  });
  document.querySelectorAll('.maint-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === sectionId);
  });
}

function initFilters() {
  const statusChips = document.querySelectorAll('.filter-chip[data-status]');
  statusChips.forEach(chip => {
    chip.addEventListener('click', () => {
      statusChips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      SGH_MAINT_STATE.statusFilter = chip.getAttribute('data-status');
      renderIncidencias();
    });
  });

  const prioritySelect = document.getElementById('filter-priority');
  if (prioritySelect) prioritySelect.addEventListener('change', renderIncidencias);

  const searchInput = document.getElementById('filter-search');
  if (searchInput) searchInput.addEventListener('input', renderIncidencias);
}

function renderIncidencias() {
  const container = document.getElementById('incidents-cards-container');
  if (!container) return;

  const selPriority = document.getElementById('filter-priority')?.value || 'ALL';
  const selStatus = SGH_MAINT_STATE.statusFilter;
  const searchTerm = (document.getElementById('filter-search')?.value || '').toLowerCase().trim();

  let filtered = SGH_MAINT_STATE.incidencias;

  if (selStatus !== 'ALL') filtered = filtered.filter(i => i.estado === selStatus);
  if (selPriority !== 'ALL') filtered = filtered.filter(i => i.prioridad === selPriority);
  if (searchTerm) {
    filtered = filtered.filter(i =>
      i.habitacion.toLowerCase().includes(searchTerm) ||
      i.titulo.toLowerCase().includes(searchTerm) ||
      i.id.toLowerCase().includes(searchTerm) ||
      (i.area || '').toLowerCase().includes(searchTerm)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:3.5rem 2rem; background:#fff; border-radius:var(--radius-lg); border:1px dashed var(--border-medium);">
        <i class="ph-thin ph-check-circle" style="font-size:3.5rem; color:var(--status-success); margin-bottom:0.75rem; display:block;"></i>
        <h3 style="font-family:var(--font-serif); font-size:1.75rem; color:var(--navy-900);">No hay reportes con este criterio</h3>
        <p style="color:var(--text-muted); font-size:0.88rem; margin-top:0.5rem;">Todas las instalaciones operan dentro de los estándares de excelencia del hotel.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(item => {
    let cardClass = '';
    if (item.prioridad === 'URGENTE') cardClass = 'urgent';
    else if (item.prioridad === 'ALTA') cardClass = 'warning';
    else if (item.estado === 'RESUELTO') cardClass = 'success';

    let statusPillClass = 'pendiente';
    let statusPillText = 'Pendiente de Atención';
    let statusIcon = 'ph-clock';

    if (item.estado === 'EN_CURSO') {
      statusPillClass = 'en-curso';
      statusPillText = 'En Reparación';
      statusIcon = 'ph-wrench';
    } else if (item.estado === 'RESUELTO') {
      statusPillClass = 'resuelto';
      statusPillText = 'Reparado & Habilitado';
      statusIcon = 'ph-check-circle';
    } else if (item.estado === 'POSPUESTO') {
      statusPillClass = 'pendiente';
      statusPillText = 'Pospuesto / Repuestos';
      statusIcon = 'ph-pause-circle';
    }

    return `
      <article class="incident-card ${cardClass}">
        <div class="incident-room-badge">
          <span class="room-number-bold">${item.habitacion}</span>
          <span class="room-tag-sub">Habitación / Zona</span>
        </div>

        <div class="incident-main-info">
          <div class="incident-code-meta">
            <span>${item.id}</span>
            <span>&bull;</span>
            <span class="priority-tag ${item.prioridad.toLowerCase()}">
              ${item.prioridad}
            </span>
            <span>&bull;</span>
            <span style="color:var(--navy-700); font-weight:600;"><i class="ph-bold ph-map-pin"></i> ${item.area}</span>
          </div>

          <h3 class="incident-title">${item.titulo}</h3>
          <p class="incident-desc">${item.descripcion}</p>
        </div>

        <div class="incident-reporter-box">
          <span class="reporter-label">Origen de Detección</span>
          <strong>${item.reportadoPor}</strong>
          <span class="reporter-time"><i class="ph ph-clock"></i> ${item.tiempo}</span>
        </div>

        <div class="incident-status-cell">
          <span class="status-pill ${statusPillClass}">
            <i class="ph-bold ${statusIcon}"></i>
            <span>${statusPillText}</span>
          </span>
          <span style="font-size:0.7rem; color:var(--text-muted); font-weight:500;">
            Est. Material: ${item.repuestosEstimados}
          </span>
        </div>

        <div class="incident-actions-col">
          ${item.estado !== 'RESUELTO' ? `
            <button class="btn-start-repair" onclick="openRepairModal('${item.id}')">
              <i class="ph-bold ph-wrench"></i>
              <span>${item.estado === 'EN_CURSO' ? 'Continuar Informe' : 'Atender Incidencia'}</span>
            </button>

            <button class="btn-postpone-repair" onclick="openPostponeModal('${item.id}')" title="Posponer por falta de repuestos">
              <i class="ph-bold ph-clock-counter-clockwise"></i>
              <span>Posponer Orden</span>
            </button>
          ` : `
            <span style="font-size:0.8rem; color:var(--status-success); font-weight:700; text-align:center;">
              <i class="ph-fill ph-check-circle"></i> Ficha Archivada
            </span>
          `}
        </div>
      </article>
    `;
  }).join('');
}

// ─── MODAL: ATENDER / INFORME TÉCNICO ────────────────────────────────────────

function initRepairModal() {
  const modal = document.getElementById('repair-modal');
  const closeCross = document.getElementById('btn-close-repair-modal');
  const formRepair = document.getElementById('form-repair-report');

  if (closeCross && modal) {
    closeCross.addEventListener('click', () => modal.classList.remove('active'));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('active');
    });
  }

  if (formRepair) {
    formRepair.addEventListener('submit', (e) => {
      e.preventDefault();
      completeRepairOrder();
    });
  }
}

async function openRepairModal(incidentId) {
  const incident = SGH_MAINT_STATE.incidencias.find(i => i.id === incidentId);
  if (!incident) return;

  SGH_MAINT_STATE.selectedIncident = incident;

  if (incident.estado === 'PENDIENTE') {
    const res = await SGH_DB.request(`/api/incidencias/${encodeURIComponent(incidentId)}`, {
      method: 'PATCH',
      body: { estado: 'EN_CURSO' }
    });
    if (res.ok) {
      incident.estado = 'EN_CURSO';
      renderIncidencias();
      updateMaintKPIs();
    }
  }

  document.getElementById('modal-inc-id').textContent = incident.id;
  document.getElementById('modal-inc-title').textContent = incident.titulo;
  document.getElementById('modal-inc-area').textContent = incident.area;
  document.getElementById('modal-inc-desc').textContent = incident.descripcion;

  document.getElementById('rep-diag').value = '';
  document.getElementById('rep-actions').value = '';
  document.getElementById('rep-parts').value = incident.repuestosEstimados;
  document.getElementById('rep-hours').value = '1.0';
  document.getElementById('check-notify-suite').checked = true;

  document.getElementById('repair-modal').classList.add('active');
}

async function completeRepairOrder() {
  const inc = SGH_MAINT_STATE.selectedIncident;
  if (!inc) return;

  const diag = document.getElementById('rep-diag').value.trim() || 'Falla corregida satisfactoriamente según normativa de ingeniería SGH.';
  const actions = document.getElementById('rep-actions').value.trim() || 'Ajuste de componentes mecánicos y verificación de parámetros de confort.';
  const parts = document.getElementById('rep-parts').value.trim() || 'Insumos varios de almacén';
  const hours = document.getElementById('rep-hours').value || '1.0';
  const notifyRoom = document.getElementById('check-notify-suite').checked;

  const btnSubmit = document.getElementById('btn-submit-repair-order');
  btnSubmit.disabled = true;
  btnSubmit.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i> Registrando informe y notificando...';

  try {
    const res = await SGH_DB.request(`/api/incidencias/${encodeURIComponent(inc.id)}/resolver`, {
      method: 'POST',
      body: {
        diagnostico: diag,
        accionesCorrectivas: actions,
        repuestosUtilizados: parts,
        horasEmpleadas: Number(hours) || 1.0,
        habitacionHabilitada: notifyRoom
      }
    });

    if (!res.ok) {
      showMaintToast(res.error || 'No se pudo completar la reparación.', 'error');
      return;
    }

    document.getElementById('repair-modal').classList.remove('active');
    await loadMaintData();

    const msgNotif = notifyRoom
      ? `¡Reparación ${inc.id} completada! La habitación en ${inc.area} fue HABILITADA y se notificó a Recepción y Gobernanta.`
      : `Informe técnico de ${inc.id} guardado satisfactoriamente.`;

    showMaintToast(msgNotif, 'success');
  } catch (err) {
    showMaintToast('Error de conexión al guardar el informe técnico.', 'error');
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.innerHTML = '<i class="ph-bold ph-check-circle"></i> <span>Completar Reparación & Emitir Informe</span>';
  }
}

// ─── MODAL: POSPONER (<<extend>>) ─────────────────────────────────────────────

function initPostponeModal() {
  const modal = document.getElementById('postpone-modal');
  const closeBtn = document.getElementById('btn-close-postpone-modal');
  if (modal && closeBtn) {
    closeBtn.addEventListener('click', () => modal.classList.remove('active'));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('active');
    });
  }
}

function openPostponeModal(incidentId) {
  const inc = SGH_MAINT_STATE.incidencias.find(i => i.id === incidentId);
  const modal = document.getElementById('postpone-modal');
  const body = document.getElementById('postpone-modal-body');
  if (!inc || !modal || !body) return;

  body.innerHTML = `
    <p style="font-size:0.9rem; color:var(--text-secondary); margin-bottom:0.75rem;">
      Orden <strong>${inc.id}</strong> — <strong>${inc.titulo}</strong><br>
      <span style="font-size:0.8rem; color:var(--text-muted);">${inc.area}</span>
    </p>

    <div class="maint-field">
      <label class="maint-label" for="postpone-reason">Motivo de Posposición <span style="color:var(--status-urgent);">*</span></label>
      <select id="postpone-reason-preset" class="maint-select" style="margin-bottom:0.5rem;" onchange="
        const v=this.value;
        const inp=document.getElementById('postpone-reason');
        if(v) inp.value=v;
      ">
        <option value="">— Seleccionar motivo frecuente —</option>
        <option value="Falta de repuestos en almacén. Solicitud de compra enviada.">Falta de repuestos en almacén</option>
        <option value="Requiere contratista especializado externo. Coordinando visita.">Requiere contratista externo</option>
        <option value="Huésped en habitación. Reagendar para horario de salida.">Huésped en habitación</option>
        <option value="Esperando herramienta especial. Disponible en próximo turno.">Espera de herramienta</option>
      </select>
      <textarea id="postpone-reason" class="maint-textarea" rows="3" placeholder="Describa el motivo justificado para posponer la orden..." required>${inc.estado === 'POSPUESTO' ? 'Falta de stock de repuestos en almacén central. Solicitud de compra enviada.' : ''}</textarea>
    </div>

    <div style="display:flex; justify-content:flex-end; gap:0.75rem; margin-top:0.5rem;">
      <button type="button" class="btn-postpone-repair" onclick="document.getElementById('postpone-modal').classList.remove('active')">
        Cancelar
      </button>
      <button type="button" class="btn-complete-repair" id="btn-confirm-postpone">
        <i class="ph-bold ph-clock-counter-clockwise"></i>
        <span>Confirmar Posposición</span>
      </button>
    </div>
  `;

  modal.classList.add('active');

  document.getElementById('btn-confirm-postpone').addEventListener('click', async () => {
    const motivo = document.getElementById('postpone-reason').value.trim();
    if (!motivo) {
      showMaintToast('Ingrese el motivo de posposición.', 'error');
      return;
    }

    const btn = document.getElementById('btn-confirm-postpone');
    btn.disabled = true;
    btn.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i> Guardando...';

    const res = await SGH_DB.request(`/api/incidencias/${encodeURIComponent(incidentId)}`, {
      method: 'PATCH',
      body: { estado: 'POSPUESTO', motivoPosposicion: motivo }
    });

    if (!res.ok) {
      showMaintToast(res.error || 'No se pudo posponer la orden.', 'error');
      btn.disabled = false;
      btn.innerHTML = '<i class="ph-bold ph-clock-counter-clockwise"></i> <span>Confirmar Posposición</span>';
      return;
    }

    modal.classList.remove('active');
    await loadMaintData();
    showMaintToast(`La orden ${inc.id} se pospuso. Motivo: "${motivo.substring(0, 60)}${motivo.length > 60 ? '…' : ''}"`, 'warning');
  });
}

// ─── MODAL: FICHA TÉCNICA ─────────────────────────────────────────────────────

let fichaModalEl = null;

function initFichaModal() {
  // Create modal dynamically if not in HTML
  fichaModalEl = document.getElementById('ficha-modal');
  if (!fichaModalEl) {
    fichaModalEl = document.createElement('div');
    fichaModalEl.className = 'maint-modal-overlay';
    fichaModalEl.id = 'ficha-modal';
    fichaModalEl.innerHTML = `
      <div class="maint-modal-card" style="max-width:580px;">
        <div class="maint-modal-header">
          <div class="modal-header-meta">
            <div style="width:40px;height:40px;border-radius:8px;background:rgba(5,150,105,0.2);color:#34d399;display:flex;align-items:center;justify-content:center;font-size:1.35rem;">
              <i class="ph-bold ph-file-text"></i>
            </div>
            <div>
              <div style="font-size:0.72rem;color:#94a3b8;text-transform:uppercase;letter-spacing:0.1em;font-weight:700;">
                SGH Ingeniería & Mantenimiento
              </div>
              <h3 class="modal-header-title">Ficha Técnica de Intervención</h3>
            </div>
          </div>
          <button type="button" id="btn-close-ficha-modal" style="background:transparent;border:none;color:#cbd5e1;font-size:1.5rem;cursor:pointer;" aria-label="Cerrar">
            <i class="ph ph-x"></i>
          </button>
        </div>
        <div class="maint-modal-body" id="ficha-modal-body"></div>
      </div>
    `;
    document.body.appendChild(fichaModalEl);
    fichaModalEl.addEventListener('click', (e) => {
      if (e.target === fichaModalEl) fichaModalEl.classList.remove('active');
    });
    document.getElementById('btn-close-ficha-modal').addEventListener('click', () => {
      fichaModalEl.classList.remove('active');
    });
  }
}

function viewTechnicalAudit(histId) {
  const h = SGH_MAINT_STATE.historial.find(item => item.id === histId || item.informeId === histId);
  if (!h) return;

  const body = document.getElementById('ficha-modal-body');
  body.innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.85rem;background:var(--bg-subtle);padding:1rem;border-radius:var(--radius-md);border:1px solid var(--border-light);margin-bottom:1rem;">
      <div>
        <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);font-weight:700;">Orden de Trabajo</div>
        <div style="font-weight:700;color:var(--navy-900);margin-top:0.15rem;font-family:var(--font-mono, monospace);">${h.id}</div>
      </div>
      <div>
        <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);font-weight:700;">Habitación / Área</div>
        <div style="font-weight:600;margin-top:0.15rem;">${h.habitacion}</div>
      </div>
      <div>
        <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);font-weight:700;">Técnico Responsable</div>
        <div style="font-weight:600;margin-top:0.15rem;"><i class="ph-bold ph-user"></i> ${h.reparadoPor}</div>
      </div>
      <div>
        <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);font-weight:700;">Fecha de Cierre</div>
        <div style="font-weight:600;margin-top:0.15rem;">${h.fecha}</div>
      </div>
      <div>
        <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);font-weight:700;">Horas / Costo</div>
        <div style="font-weight:600;margin-top:0.15rem;">${h.horas} · ${h.costo}</div>
      </div>
      <div>
        <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);font-weight:700;">Repuestos Utilizados</div>
        <div style="font-weight:600;margin-top:0.15rem;font-size:0.85rem;">${h.repuestos}</div>
      </div>
    </div>

    <div style="margin-bottom:0.75rem;">
      <div style="font-size:0.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:0.3rem;">Trabajo Realizado</div>
      <div style="font-size:0.9rem;font-weight:600;color:var(--navy-900);">${h.titulo}</div>
    </div>
    <div style="margin-bottom:0.75rem;">
      <div style="font-size:0.75rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:0.3rem;">Diagnóstico</div>
      <div style="font-size:0.85rem;color:var(--text-secondary);line-height:1.5;">${h.diagnostico}</div>
    </div>

    <div style="display:flex;align-items:center;gap:0.5rem;padding:0.75rem 1rem;background:var(--status-success-bg,#ecfdf5);border-radius:var(--radius-md);border:1px solid var(--status-success-border,#a7f3d0);">
      <i class="ph-fill ph-check-circle" style="color:var(--status-success);font-size:1.2rem;"></i>
      <span style="font-size:0.82rem;font-weight:700;color:var(--status-success);">Habitación Habilitada & Verificada — Estado Final: OPERATIVA</span>
    </div>

    <div style="display:flex;justify-content:flex-end;gap:0.75rem;margin-top:1rem;">
      <button type="button" class="btn-postpone-repair" onclick="document.getElementById('ficha-modal').classList.remove('active')">
        Cerrar
      </button>
      <button type="button" class="btn-complete-repair" onclick="window.print()">
        <i class="ph-bold ph-printer"></i> <span>Imprimir Ficha</span>
      </button>
    </div>
  `;

  fichaModalEl.classList.add('active');
}

// ─── MODAL: NUEVA INCIDENCIA ──────────────────────────────────────────────────

function initNewIncidentModal() {
  const modal = document.getElementById('modal-new-incident');
  const openBtn = document.getElementById('btn-open-new-incident');
  const closeBtn = document.getElementById('btn-close-new-modal');
  const form = document.getElementById('form-new-incident');

  if (openBtn && modal) openBtn.addEventListener('click', () => modal.classList.add('active'));
  if (closeBtn && modal) closeBtn.addEventListener('click', () => modal.classList.remove('active'));
  if (modal) modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('active');
  });

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      // Determine habitacionId from dropdown or free-text
      const roomSelect = document.getElementById('new-inc-room-select');
      const roomText = document.getElementById('new-inc-room')?.value.trim() || '';
      const selectedVal = roomSelect ? roomSelect.value : '';

      let habitacionId = null;
      let area = roomText;

      if (selectedVal && selectedVal !== '' && selectedVal !== 'AREA_COMUN') {
        habitacionId = selectedVal;
        const hab = SGH_MAINT_STATE.habitaciones.find(h => h.id === selectedVal);
        if (hab && !area) area = `Habitacion ${hab.numero} - ${hab.nombre}`;
      }
      if (!area && selectedVal === 'AREA_COMUN') area = 'Areas Comunes / Infraestructura';
      if (!area) area = roomText || 'Area no especificada';

      const priority = document.getElementById('new-inc-priority').value;
      const title = document.getElementById('new-inc-title').value.trim();
      const desc = document.getElementById('new-inc-desc').value.trim();
      const parts = document.getElementById('new-inc-parts').value.trim() || 'A determinar en diagnostico';

      if (!title || !desc) {
        showMaintToast('Complete el titulo y la descripcion de la averia.', 'error');
        return;
      }

      const ubicacionCodigo = habitacionId
        ? (SGH_MAINT_STATE.habitaciones.find(h => h.id === habitacionId)?.numero || habitacionId)
        : area.replace(/\D/g, '').substring(0, 6) || area.substring(0, 8).toUpperCase() || 'GRAL';

      const submitBtn = form.querySelector('[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i> Registrando...';

      const res = await SGH_DB.request('/api/incidencias', {
        method: 'POST',
        body: {
          habitacionId: habitacionId || null,
          ubicacionCodigo,
          area,
          titulo: title,
          descripcion: desc,
          prioridad: priority,
          repuestosEstimados: parts
        }
      });

      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="ph-bold ph-plus"></i> <span>Crear Reporte de Averia</span>';

      if (!res.ok) {
        showMaintToast(res.error || 'No se pudo registrar la averia.', 'error');
        return;
      }

      form.reset();
      modal.classList.remove('active');
      await loadMaintData();
      showMaintToast(`Nueva orden ${res.id} registrada para ${area}.`, 'success');
    });
  }
}

// ─── HISTORIAL ────────────────────────────────────────────────────────────────

function renderHistorial() {
  const tbody = document.getElementById('history-table-body');
  if (!tbody) return;

  if (SGH_MAINT_STATE.historial.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center;padding:2.5rem;color:var(--text-muted);font-size:0.9rem;">
          <i class="ph-thin ph-clipboard-text" style="font-size:2.5rem;display:block;margin-bottom:0.5rem;"></i>
          No hay informes de mantenimiento registrados aún.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = SGH_MAINT_STATE.historial.map(h => `
    <tr>
      <td><strong style="color:var(--navy-900);font-family:var(--font-mono,monospace);">${h.id}</strong></td>
      <td><strong>${h.habitacion}</strong></td>
      <td>
        <div style="font-weight:600; color:var(--navy-900);">${h.titulo}</div>
        <div style="font-size:0.75rem; color:var(--text-muted);">${h.diagnostico}</div>
      </td>
      <td>
        <span style="font-size:0.8rem; font-weight:600; color:var(--navy-700);"><i class="ph-bold ph-user"></i> ${h.reparadoPor}</span>
      </td>
      <td>${h.fecha}</td>
      <td><span style="font-size:0.75rem; color:var(--text-secondary);">${h.repuestos}</span></td>
      <td><strong>${h.costo}</strong> (${h.horas})</td>
      <td>
        <span class="status-pill resuelto" style="font-size:0.7rem; padding:0.2rem 0.6rem;">
          <i class="ph-bold ph-check"></i> Habitación Operativa
        </span>
      </td>
      <td style="text-align:right;">
        <button class="filter-chip" onclick="viewTechnicalAudit('${h.id}')" title="Ver ficha técnica completa">
          <i class="ph-bold ph-file-text"></i> Ficha
        </button>
      </td>
    </tr>
  `).join('');
}

// ─── KPIs ─────────────────────────────────────────────────────────────────────

function updateMaintKPIs() {
  const inc = SGH_MAINT_STATE.incidencias;
  const pendCount = inc.filter(i => i.estado === 'PENDIENTE' || i.estado === 'POSPUESTO').length;
  const inProgCount = inc.filter(i => i.estado === 'EN_CURSO').length;
  const resCount = SGH_MAINT_STATE.historial.length;

  // Avg response time: use hours from historial
  let avgTime = '—';
  if (SGH_MAINT_STATE.historial.length > 0) {
    const totalHours = SGH_MAINT_STATE.historial.reduce((sum, h) => sum + (parseFloat(h.horas) || 0), 0);
    const avg = totalHours / SGH_MAINT_STATE.historial.length;
    avgTime = avg < 1 ? `${Math.round(avg * 60)} min` : `${avg.toFixed(1)} hs`;
  }

  const kpiPend = document.getElementById('kpi-pend-count');
  const kpiProg = document.getElementById('kpi-prog-count');
  const kpiRes = document.getElementById('kpi-res-count');
  const kpiAvg = document.getElementById('kpi-avg-time');
  const navBadge = document.getElementById('badge-pend-count');

  if (kpiPend) kpiPend.textContent = pendCount;
  if (kpiProg) kpiProg.textContent = inProgCount;
  if (kpiRes) kpiRes.textContent = resCount;
  if (kpiAvg) kpiAvg.textContent = avgTime;
  if (navBadge) navBadge.textContent = pendCount;
}

// ─── TOAST ────────────────────────────────────────────────────────────────────

function showMaintToast(message, type = 'info') {
  const existing = document.querySelector('.auth-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = `auth-toast ${type}`;

  let iconName = 'ph-info';
  if (type === 'success') iconName = 'ph-check-circle';
  if (type === 'warning') iconName = 'ph-clock-countdown';
  if (type === 'error') iconName = 'ph-warning-circle';

  toast.innerHTML = `
    <i class="ph-bold ${iconName}" style="font-size:1.3rem;"></i>
    <div>${message}</div>
  `;

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(15px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}
