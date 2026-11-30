/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | PORTAL PERSONAL DE LIMPIEZA (620 SGH)
 * Conectado a MySQL (sgh_620) mediante API REST:
 * 1. Consultar Habitaciones Asignadas / Pendientes
 * 2. Registrar Limpieza / Actualizar Estado (<<include>> Notificar Habitación Limpia)
 * 3. Registrar Huésped 'No Molestar' / Pospuesta (<<extend>>)
 * 4. Reportar Avería o Desperfecto (envía incidencia a Mantenimiento)
 */

const SGH_HK_STATE = {
  staffName: '',
  statusFilter: 'ALL',
  floorFilter: 'ALL',
  searchQuery: '',
  rooms: [],
  logs: []
};

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.SGH_DB) return;
  const activeUser = await SGH_DB.requireAuth(['LIMPIEZA', 'GERENTE']);
  if (!activeUser) return;

  SGH_HK_STATE.staffName = activeUser.nombre;
  const avatarEl = document.querySelector('.staff-avatar');
  const nameEl = document.querySelector('.staff-name');
  if (avatarEl) avatarEl.textContent = activeUser.iniciales;
  if (nameEl) nameEl.textContent = activeUser.nombre;

  if (activeUser.rol === 'GERENTE') {
    const backBtn = document.getElementById('btn-back-gerencia');
    if (backBtn) backBtn.style.display = 'inline-flex';
  }

  const logoutLink = document.querySelector('a[href="login.html"]');
  if (logoutLink) {
    logoutLink.addEventListener('click', (e) => {
      e.preventDefault();
      SGH_DB.logout().finally(() => {
        window.location.href = 'login.html';
      });
    });
  }

  initHkNavigation();
  initHkFilters();
  initHkModals();
  await loadHkState();
});

async function loadHkState() {
  try {
    const [habRes, logRes] = await Promise.all([
      SGH_DB.request('/api/habitaciones'),
      SGH_DB.request('/api/limpieza/bitacora')
    ]);

    if (habRes.ok) {
      SGH_HK_STATE.rooms = (habRes.habitaciones || []).map(h => ({
        id: h.id,
        numero: h.numero,
        piso: h.piso,
        nombre: h.nombre,
        categoria: h.categoria,
        ocupacion: h.limpiezaOcupacion || (h.estado === 'OCUPADA' ? 'Huésped en estadía' : 'Disponible'),
        prioridad: h.limpiezaPrioridad || 'NORMAL',
        estado: h.limpiezaEstado || 'LIMPIA',
        nota: h.limpiezaNota || 'Sin observaciones.'
      }));
    }

    if (logRes.ok) {
      SGH_HK_STATE.logs = logRes.logs || [];
    }

    renderRooms();
    renderLogs();
    updateHkKPIs();
  } catch (err) {
    showHkToast('Error al cargar habitaciones y bitácora desde MySQL.', 'error');
  }
}

function formatShortTime() {
  return 'Hoy, ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function initHkNavigation() {
  document.querySelectorAll('.hk-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-target');
      document.querySelectorAll('.hk-nav-btn').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.hk-section').forEach(sec => sec.classList.toggle('active', sec.id === target));
    });
  });
}

function initHkFilters() {
  document.querySelectorAll('.hk-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.hk-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      SGH_HK_STATE.statusFilter = chip.getAttribute('data-status');
      renderRooms();
    });
  });

  const floorSelect = document.getElementById('hk-floor-filter');
  if (floorSelect) {
    floorSelect.addEventListener('change', () => {
      SGH_HK_STATE.floorFilter = floorSelect.value;
      renderRooms();
    });
  }

  const searchInput = document.getElementById('hk-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      SGH_HK_STATE.searchQuery = searchInput.value.trim().toLowerCase();
      renderRooms();
    });
  }
}

function renderRooms() {
  const grid = document.getElementById('hk-rooms-grid');
  if (!grid) return;

  const filtered = SGH_HK_STATE.rooms.filter(r => {
    const matchStatus = SGH_HK_STATE.statusFilter === 'ALL' || r.estado === SGH_HK_STATE.statusFilter;
    const matchFloor = SGH_HK_STATE.floorFilter === 'ALL' || String(r.piso) === SGH_HK_STATE.floorFilter;
    const matchSearch =
      !SGH_HK_STATE.searchQuery ||
      r.numero.toLowerCase().includes(SGH_HK_STATE.searchQuery) ||
      r.nombre.toLowerCase().includes(SGH_HK_STATE.searchQuery) ||
      r.categoria.toLowerCase().includes(SGH_HK_STATE.searchQuery);
    return matchStatus && matchFloor && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 3rem 1.5rem; background: #ffffff; border: 1px dashed var(--border-medium); border-radius: var(--radius-lg);">
        <i class="ph-thin ph-bed" style="font-size: 3rem; color: var(--text-dim); margin-bottom: 0.75rem; display: block;"></i>
        <h3 style="font-family: var(--font-serif); font-size: 1.55rem; color: var(--navy-900);">No hay habitaciones con estos filtros</h3>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.25rem;">Pruebe seleccionando otro piso o estado de limpieza.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(room => {
    const statusMap = {
      PENDIENTE: { cls: 'pendiente', icon: 'ph-clock', label: 'Pendiente de Aseo' },
      EN_LIMPIEZA: { cls: 'en_limpieza', icon: 'ph-broom', label: 'En Limpieza' },
      LIMPIA: { cls: 'limpia', icon: 'ph-check-circle', label: 'Limpia & Notificada' },
      NO_MOLESTAR: { cls: 'no_molestar', icon: 'ph-door', label: 'No Molestar' }
    };
    const st = statusMap[room.estado] || statusMap.PENDIENTE;
    const noteClass = room.estado === 'NO_MOLESTAR' ? 'dnd' : room.estado === 'LIMPIA' ? 'clean' : '';

    return `
      <article class="room-card status-${room.estado.toLowerCase()}">
        <div>
          <div class="room-card-head">
            <div class="room-number-block">
              <span class="room-num">${room.numero}</span>
              <span class="room-floor-tag">Piso ${room.piso}</span>
            </div>
            <span class="room-status-pill ${st.cls}">
              <i class="ph-bold ${st.icon}"></i> ${st.label}
            </span>
          </div>

          <h3 class="room-suite-title">${room.nombre}</h3>

          <div class="room-meta-strip">
            <span class="room-meta-tag"><i class="ph ph-tag"></i> ${room.categoria}</span>
            <span class="room-meta-tag"><i class="ph ph-key"></i> ${room.ocupacion}</span>
            ${room.prioridad === 'URGENTE' ? `<span class="room-meta-tag urgent"><i class="ph-bold ph-fire"></i> Urgente</span>` : ''}
          </div>
        </div>

        <div class="room-note-box ${noteClass}">
          ${room.nota}
        </div>

        <div class="room-actions-row">
          ${renderRoomActions(room)}
          <button type="button" class="btn-hk btn-hk-danger-outline" onclick="openDefectModal('${room.id}')" title="Reportar avería o desperfecto">
            <i class="ph-bold ph-wrench"></i> Avería
          </button>
        </div>
      </article>
    `;
  }).join('');
}

function renderRoomActions(room) {
  if (room.estado === 'PENDIENTE') {
    return `
      <button type="button" class="btn-hk btn-hk-primary" onclick="startCleaning('${room.id}')">
        <i class="ph-bold ph-play"></i> Iniciar
      </button>
      <button type="button" class="btn-hk btn-hk-emerald" onclick="openCompleteModal('${room.id}')">
        <i class="ph-bold ph-check"></i> Notificar Limpia
      </button>
      <button type="button" class="btn-hk btn-hk-amber" onclick="openDndModal('${room.id}')">
        <i class="ph-bold ph-prohibit"></i> No Molestar
      </button>
    `;
  }
  if (room.estado === 'EN_LIMPIEZA') {
    return `
      <button type="button" class="btn-hk btn-hk-emerald" onclick="openCompleteModal('${room.id}')">
        <i class="ph-bold ph-bell-ringing"></i> Finalizar & Notificar Limpia
      </button>
      <button type="button" class="btn-hk btn-hk-amber" onclick="openDndModal('${room.id}')">
        <i class="ph-bold ph-prohibit"></i> Posponer
      </button>
    `;
  }
  if (room.estado === 'NO_MOLESTAR') {
    return `
      <button type="button" class="btn-hk btn-hk-primary" onclick="startCleaning('${room.id}')">
        <i class="ph-bold ph-arrow-counter-clockwise"></i> Reanudar Limpieza
      </button>
      <button type="button" class="btn-hk btn-hk-emerald" onclick="openCompleteModal('${room.id}')">
        <i class="ph-bold ph-check"></i> Notificar Limpia
      </button>
    `;
  }
  return `
    <button type="button" class="btn-hk btn-hk-primary" onclick="reopenCleaning('${room.id}')">
      <i class="ph-bold ph-arrow-clockwise"></i> Repaso / Nueva Limpieza
    </button>
  `;
}

function renderLogs() {
  const tbody = document.getElementById('hk-log-tbody');
  if (!tbody) return;

  if (SGH_HK_STATE.logs.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center; padding: 2rem; color: var(--text-muted);">
          Aún no hay notificaciones registradas en el turno.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = SGH_HK_STATE.logs.map(log => `
    <tr>
      <td><strong>${log.hora}</strong></td>
      <td><span style="font-weight:700; color:var(--navy-900);">${log.habitacion}</span></td>
      <td>${log.evento}</td>
      <td>${log.detalle}</td>
      <td>${log.responsable}</td>
    </tr>
  `).join('');
}

function updateHkKPIs() {
  const pend = SGH_HK_STATE.rooms.filter(r => r.estado === 'PENDIENTE').length;
  const prog = SGH_HK_STATE.rooms.filter(r => r.estado === 'EN_LIMPIEZA').length;
  const clean = SGH_HK_STATE.rooms.filter(r => r.estado === 'LIMPIA').length;
  const dnd = SGH_HK_STATE.rooms.filter(r => r.estado === 'NO_MOLESTAR').length;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText('kpi-pend-rooms', pend);
  setText('kpi-prog-rooms', prog);
  setText('kpi-clean-rooms', clean);
  setText('kpi-dnd-rooms', dnd);
  setText('badge-pending-rooms', pend + prog);
}

async function startCleaning(roomId) {
  const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
  if (!room) return;

  const nota = `Limpieza iniciada por ${SGH_HK_STATE.staffName} (${formatShortTime()}).`;
  const res = await SGH_DB.request(`/api/habitaciones/${encodeURIComponent(roomId)}/limpieza`, {
    method: 'PATCH',
    body: {
      estado: 'EN_LIMPIEZA',
      nota
    }
  });
  if (!res.ok) {
    showHkToast(res.error || 'No se pudo iniciar la limpieza.', 'error');
    return;
  }

  await loadHkState();
  showHkToast(`Limpieza iniciada en Suite ${room.numero}.`, 'info');
}

async function reopenCleaning(roomId) {
  const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
  if (!room) return;

  const res = await SGH_DB.request(`/api/habitaciones/${encodeURIComponent(roomId)}/limpieza`, {
    method: 'PATCH',
    body: {
      estado: 'PENDIENTE',
      nota: 'Reabierta para nuevo repaso de limpieza.'
    }
  });
  if (!res.ok) {
    showHkToast(res.error || 'No se pudo reabrir la limpieza.', 'error');
    return;
  }

  await loadHkState();
  showHkToast(`Suite ${room.numero} marcada nuevamente como pendiente.`, 'info');
}

function initHkModals() {
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-modal');
      const modal = document.getElementById(id);
      if (modal) modal.classList.remove('active');
    });
  });

  document.querySelectorAll('.hk-modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('active');
    });
  });

  const checkItems = document.querySelectorAll('.hk-check-item');
  checkItems.forEach(item => item.addEventListener('change', updateChecklistProgress));

  const formComplete = document.getElementById('form-complete-cleaning');
  if (formComplete) {
    formComplete.addEventListener('submit', async (e) => {
      e.preventDefault();
      const roomId = document.getElementById('complete-room-id').value;
      const notes = document.getElementById('complete-notes').value.trim();
      const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
      if (!room) return;

      const checkedCount = document.querySelectorAll('.hk-check-item:checked').length;
      const totalCount = document.querySelectorAll('.hk-check-item').length;
      if (checkedCount < totalCount) {
        showHkToast('Complete todos los puntos de higiene antes de notificar al sistema.', 'error');
        return;
      }

      const notaFinal = notes || `Higienizada y notificada al sistema (${formatShortTime()}).`;
      const res = await SGH_DB.request(`/api/habitaciones/${encodeURIComponent(roomId)}/limpieza`, {
        method: 'PATCH',
        body: {
          estado: 'LIMPIA',
          prioridad: 'NORMAL',
          nota: notaFinal,
          logEvento: 'Habitación Notificada Limpia',
          logDetalle: notes || 'Checklist 4/4 completado. Disponible para recepción.'
        }
      });

      if (!res.ok) {
        showHkToast(res.error || 'No se pudo actualizar la habitación.', 'error');
        return;
      }

      document.getElementById('modal-complete-cleaning').classList.remove('active');
      await loadHkState();
      showHkToast(`Suite ${room.numero} notificada como LIMPIA al sistema.`, 'success');
    });
  }

  const formDnd = document.getElementById('form-dnd');
  if (formDnd) {
    formDnd.addEventListener('submit', async (e) => {
      e.preventDefault();
      const roomId = document.getElementById('dnd-room-id').value;
      const reason = document.getElementById('dnd-reason').value;
      const returnTime = document.getElementById('dnd-return-time').value.trim();
      const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
      if (!room) return;

      const detail = returnTime ? `${reason}. Reintentar: ${returnTime}.` : reason;
      const res = await SGH_DB.request(`/api/habitaciones/${encodeURIComponent(roomId)}/limpieza`, {
        method: 'PATCH',
        body: {
          estado: 'NO_MOLESTAR',
          nota: detail,
          logEvento: 'Registrado "No Molestar"',
          logDetalle: detail
        }
      });

      if (!res.ok) {
        showHkToast(res.error || 'No se pudo registrar No Molestar.', 'error');
        return;
      }

      document.getElementById('modal-dnd').classList.remove('active');
      await loadHkState();
      showHkToast(`Suite ${room.numero} registrada como No Molestar / Pospuesta.`, 'warning');
    });
  }

  const openGlobalDefect = document.getElementById('btn-open-defect-global');
  if (openGlobalDefect) {
    openGlobalDefect.addEventListener('click', () => openDefectModal(''));
  }

  const formDefect = document.getElementById('form-defect');
  if (formDefect) {
    formDefect.addEventListener('submit', async (e) => {
      e.preventDefault();
      const roomId = document.getElementById('defect-room').value;
      const priority = document.getElementById('defect-priority').value;
      const title = document.getElementById('defect-title').value.trim();
      const desc = document.getElementById('defect-desc').value.trim();

      const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
      const roomLabel = room ? `Suite ${room.numero} - ${room.nombre}` : 'Área Común';
      const roomNum = room ? room.numero : 'GRAL';

      const res = await SGH_DB.request('/api/incidencias', {
        method: 'POST',
        body: {
          habitacionId: room ? room.id : 'AREA_COMUN',
          ubicacionCodigo: roomNum,
          area: roomLabel,
          titulo: title,
          descripcion: desc,
          prioridad: priority
        }
      });

      if (!res.ok) {
        showHkToast(res.error || 'No se pudo enviar el reporte a Mantenimiento.', 'error');
        return;
      }

      formDefect.reset();
      document.getElementById('modal-defect').classList.remove('active');
      await loadHkState();
      showHkToast(`Reporte ${res.id} enviado al Encargado de Mantenimiento.`, 'success');
    });
  }
}

function updateChecklistProgress() {
  const checked = document.querySelectorAll('.hk-check-item:checked').length;
  const total = document.querySelectorAll('.hk-check-item').length;
  const el = document.getElementById('checklist-progress');
  if (el) el.textContent = `${checked}/${total}`;
}

function openCompleteModal(roomId) {
  const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
  if (!room) return;

  document.getElementById('complete-room-id').value = room.id;
  document.getElementById('complete-modal-title').textContent = `Suite ${room.numero} — ${room.nombre}`;
  document.getElementById('complete-notes').value = '';
  document.querySelectorAll('.hk-check-item').forEach(cb => { cb.checked = true; });
  updateChecklistProgress();

  document.getElementById('modal-complete-cleaning').classList.add('active');
}

function openDndModal(roomId) {
  const room = SGH_HK_STATE.rooms.find(r => r.id === roomId);
  if (!room) return;

  document.getElementById('dnd-room-id').value = room.id;
  document.getElementById('dnd-modal-title').textContent = `Suite ${room.numero} — ${room.nombre}`;
  document.getElementById('modal-dnd').classList.add('active');
}

function openDefectModal(preselectedRoomId) {
  const select = document.getElementById('defect-room');
  if (select) {
    select.innerHTML =
      SGH_HK_STATE.rooms
        .map(r => `<option value="${r.id}">Suite ${r.numero} — ${r.nombre}</option>`)
        .join('') +
      `<option value="AREA_COMUN">Áreas Comunes / Pasillos</option>`;
    if (preselectedRoomId) {
      select.value = preselectedRoomId;
    }
  }
  document.getElementById('modal-defect').classList.add('active');
}

function showHkToast(message, type = 'info') {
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
