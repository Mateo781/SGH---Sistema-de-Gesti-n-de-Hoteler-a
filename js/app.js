/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | 620 SGH LUXURY
 * Dashboard Ejecutivo del Gerente conectado a MySQL (sgh_620)
 *
 * Implementación de Casos de Uso del Diagrama UML de Gerente:
 * 1. Gestionar Reservas (<<include>> Auditar Reservas, <<extend>> Cancelar Reserva Manualmente)
 * 2. Auditar Habitaciones (Checklist, tarifa, dictamen y coordinación con Limpieza/Mantenimiento)
 * 3. Gestionar Usuarios en Lista/Tabla (<<include>> Asignar Roles, <<extend>> Inhabilitar Usuario)
 * 4. Consultar / Generar Reporte (<<include>> Enviar Reporte, <<include>> Consultar Historial de Reportes)
 * 5. Soporte Responsive para Dispositivos Móviles y Escritorio
 */

// =============================================================================
// 1. ESTADO DE LA APLICACIÓN (CARGADO DESDE MYSQL sgh_620)
// =============================================================================

const SGH_STATE = {
  activeTab: 'tab-overview',
  activeRoleFilter: 'ALL',
  activeSuiteStatusFilter: 'ALL',
  suitesViewMode: 'grid',
  currentManagerName: '',
  activeAuditCriteria: {},
  habitaciones: [],
  reservas: [],
  usuarios: [],
  reportes: [],
  incidencias: []
};

const SUITE_AUDIT_CRITERIA = [
  {
    key: 'higiene',
    titulo: 'Higiene, Blancos y Presentación (Housekeeping)',
    detalle: 'Tendido 1000 hilos, desinfección de mármol, sanitarios y aromatización ambiental.'
  },
  {
    key: 'climatizacion',
    titulo: 'Climatización, Iluminación y Domótica',
    detalle: 'Fan-coil calibrado a 21°C, cortinas motorizadas y escenas LED operativas.'
  },
  {
    key: 'seguridad',
    titulo: 'Seguridad Electrónica y Accesos RFID',
    detalle: 'Cerradura RFID sincronizada, caja fuerte ejecutiva y detectores de humo.'
  },
  {
    key: 'amenidades',
    titulo: 'Amenidades VIP, Minibar y Cava',
    detalle: 'Reposición completa de cortesías, cristalería fina y sellos de garantía.'
  },
  {
    key: 'mobiliario',
    titulo: 'Integridad Edilicia, Grifería y Terraza',
    detalle: 'Mobiliario sin desgaste, ausencia de fugas y drenaje óptimo en hidromasaje.'
  }
];

// =============================================================================
// 2. INICIALIZACIÓN Y NAVEGACIÓN RESPONSIVE
// =============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.SGH_DB) return;
  const activeUser = await SGH_DB.requireAuth(['GERENTE']);
  if (!activeUser) return;

  SGH_STATE.currentManagerName = activeUser.nombre;
  const avatarEl = document.querySelector('.user-avatar');
  const nameEl = document.querySelector('.user-name');
  if (avatarEl) avatarEl.textContent = activeUser.iniciales;
  if (nameEl) nameEl.textContent = activeUser.nombre;

  const logoutBtn = document.querySelector('.user-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', (e) => {
      e.preventDefault();
      SGH_DB.logout().finally(() => {
        window.location.href = 'login.html';
      });
    });
  }

  initNavigation();
  initMobileDrawer();
  setupEventListeners();
  await loadManagerData();
});

async function loadManagerData() {
  try {
    const [users, resData, habData, repData, incData] = await Promise.all([
      SGH_DB.getUsers(),
      SGH_DB.request('/api/reservas'),
      SGH_DB.request('/api/habitaciones'),
      SGH_DB.request('/api/reportes'),
      SGH_DB.request('/api/incidencias')
    ]);

    SGH_STATE.usuarios = users || [];
    SGH_STATE.reservas = resData.ok ? (resData.reservas || []) : [];
    SGH_STATE.habitaciones = habData.ok ? (habData.habitaciones || []) : [];
    SGH_STATE.reportes = repData.ok ? (repData.reportes || []) : [];
    SGH_STATE.incidencias = incData.ok ? (incData.incidencias || []) : [];

    renderAllViews();
  } catch (err) {
    showToast('Error al cargar los datos desde la base de datos sgh_620.', 'danger');
  }
}

function initNavigation() {
  const navLinks = document.querySelectorAll('.nav-link');
  navLinks.forEach(link => {
    link.addEventListener('click', () => {
      const targetTab = link.getAttribute('data-tab');
      if (targetTab) {
        switchTab(targetTab);
        closeMobileSidebar();
      }
    });
  });
}

function initMobileDrawer() {
  const toggleBtn = document.getElementById('mobile-menu-toggle');
  const closeBtn = document.getElementById('sidebar-close-btn');
  const overlay = document.getElementById('sidebar-overlay');
  const sidebar = document.getElementById('sidebar');

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      sidebar.classList.add('mobile-open');
      overlay.classList.add('active');
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', closeMobileSidebar);
  }

  if (overlay) {
    overlay.addEventListener('click', closeMobileSidebar);
  }
}

function closeMobileSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  if (sidebar) sidebar.classList.remove('mobile-open');
  if (overlay) overlay.classList.remove('active');
}

function switchTab(tabId) {
  SGH_STATE.activeTab = tabId;

  document.querySelectorAll('.nav-link').forEach(link => {
    link.classList.toggle('active', link.getAttribute('data-tab') === tabId);
  });

  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.classList.remove('active');
  });

  const activePane = document.getElementById(tabId);
  if (activePane) {
    activePane.classList.add('active');
  }

  const crumb = document.getElementById('current-crumb');
  const pageTitle = document.getElementById('page-title');

  switch (tabId) {
    case 'tab-overview':
      crumb.textContent = 'Resumen Ejecutivo';
      pageTitle.textContent = 'Panel de Control Gerencial';
      break;
    case 'tab-reservas':
      crumb.textContent = 'Gestionar Reservas';
      pageTitle.textContent = 'Auditoría & Control de Reservas';
      break;
    case 'tab-suites':
      crumb.textContent = 'Auditar Habitaciones';
      pageTitle.textContent = 'Auditoría Integral de Habitaciones & Calidad';
      break;
    case 'tab-usuarios':
      crumb.textContent = 'Gestionar Usuarios';
      pageTitle.textContent = 'Lista de Usuarios & Asignación de Roles';
      break;
    case 'tab-reportes':
      crumb.textContent = 'Reportes & Auditoría';
      pageTitle.textContent = 'Generación & Historial de Reportes';
      break;
  }
}

// =============================================================================
// 3. RENDERIZADO DE VISTAS (CASOS DE USO)
// =============================================================================

function renderAllViews() {
  renderOverviewReservas();
  renderReservasTable(SGH_STATE.reservas);
  renderSuitesAudit();
  filterUsuariosByRole(SGH_STATE.activeRoleFilter);
  renderReportesTable(SGH_STATE.reportes);
  updateBadgesAndCounters();
}

function updateBadgesAndCounters() {
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  const reservasActivas = SGH_STATE.reservas.filter(r => r.estado !== 'CANCELADA');
  const activasCount = reservasActivas.length;
  const confirmadasCount = SGH_STATE.reservas.filter(r => r.estado === 'CONFIRMADA').length;
  const checkInCount = SGH_STATE.reservas.filter(r => r.estado === 'CHECK_IN').length;
  const pendientesPagoCount = SGH_STATE.reservas.filter(r => r.estado === 'PENDIENTE_PAGO').length;
  const ingresoTotal = reservasActivas.reduce((sum, r) => sum + (Number(r.monto) || 0), 0);

  setText('badge-active-reservas', activasCount);
  setText('stat-total-reservas', activasCount);
  setText('stat-reservas-badge', `${confirmadasCount} confirmadas`);
  setText('stat-reservas-footer', `${pendientesPagoCount} pendiente${pendientesPagoCount === 1 ? '' : 's'} de pago · ${checkInCount} en estadía`);

  // Habitaciones y ocupación desde BD
  const totalSuites = SGH_STATE.habitaciones.length;
  const occupiedSuites = SGH_STATE.habitaciones.filter(h => h.estado === 'OCUPADA').length;
  const availableSuites = SGH_STATE.habitaciones.filter(h => h.estado === 'DISPONIBLE').length;
  const occupancyPct = totalSuites ? Math.round((occupiedSuites / totalSuites) * 1000) / 10 : 0;
  const avgQuality = totalSuites
    ? Math.round(SGH_STATE.habitaciones.reduce((acc, h) => acc + (h.audit?.puntaje || 0), 0) / totalSuites)
    : 0;

  setText('sidebar-occupancy-pct', `${occupancyPct}%`);
  setText('topbar-checkins-hoy', checkInCount);
  setText('topbar-hab-disponibles', `${availableSuites} / ${totalSuites}`);
  setText('topbar-ingreso-mes', `$${ingresoTotal.toLocaleString()}`);

  setText('stat-ocupacion-pct', `${occupancyPct}%`);
  setText('stat-ocupacion-ratio', `${occupiedSuites} / ${totalSuites} Habitaciones`);
  const occBar = document.getElementById('stat-ocupacion-bar');
  if (occBar) occBar.style.width = `${occupancyPct}%`;

  // Personal y usuarios desde BD
  const staffActivos = SGH_STATE.usuarios.filter(u => u.rol !== 'CLIENTE' && u.estado === 'ACTIVO');
  const limpiezaActivos = staffActivos.filter(u => u.rol === 'LIMPIEZA').length;
  const mantActivos = staffActivos.filter(u => u.rol === 'MANTENIMIENTO').length;
  const gerenteActivos = staffActivos.filter(u => u.rol === 'GERENTE').length;

  setText('stat-staff-count', staffActivos.length);
  setText('stat-staff-badge', `${gerenteActivos} Gerencia`);
  setText('stat-staff-breakdown', `Limpieza: ${limpiezaActivos} | Mantenimiento: ${mantActivos}`);

  // Reportes desde BD
  setText('stat-report-count', SGH_STATE.reportes.length);
  const latestRep = SGH_STATE.reportes[0];
  setText('stat-report-footer', latestRep ? `Último: ${latestRep.id} (${latestRep.fecha})` : 'Sin reportes registrados');

  // Hero strip desde BD
  const suitesLimpias = SGH_STATE.habitaciones.filter(h => h.limpiezaEstado === 'LIMPIA').length;
  const suitesEnPrep = SGH_STATE.habitaciones.filter(h => h.limpiezaEstado === 'PENDIENTE' || h.limpiezaEstado === 'EN_LIMPIEZA').length;
  const openIncidencias = SGH_STATE.incidencias.filter(i => i.estado !== 'RESUELTO');

  setText('hero-quality-score', `${avgQuality}%`);
  setText('hero-suites-limpias', `${suitesLimpias} / ${totalSuites}`);
  setText('hero-incidencias-pend', `${openIncidencias.length} Pend.`);

  // Sincronización de equipos desde BD
  setText('team-limpieza-sub', `${suitesEnPrep} en preparación · ${suitesLimpias} limpias y verificadas`);
  setText('team-limpieza-badge', suitesEnPrep > 0 ? 'En Turno' : 'Al Día');

  const incLocations = openIncidencias.slice(0, 2).map(i => i.habitacion || i.ubicacion || i.id).join(', ');
  setText(
    'team-mantenimiento-sub',
    openIncidencias.length > 0
      ? `${openIncidencias.length} orden${openIncidencias.length === 1 ? '' : 'es'} activa${openIncidencias.length === 1 ? '' : 's'} (${incLocations})`
      : 'Sin incidencias técnicas pendientes'
  );
  const mantBadgeEl = document.getElementById('team-mantenimiento-badge');
  if (mantBadgeEl) {
    mantBadgeEl.textContent = openIncidencias.length > 0 ? 'En Curso' : 'Al Día';
    mantBadgeEl.className = `pulse-status-badge ${openIncidencias.length > 0 ? 'warning' : 'active'}`;
  }

  const nextRes = reservasActivas.find(r => r.estado === 'CONFIRMADA') || reservasActivas[0];
  setText(
    'team-recepcion-sub',
    nextRes
      ? `${checkInCount} en estadía · Próximo: ${nextRes.huesped} (${nextRes.checkIn})`
      : 'Sin reservas activas registradas'
  );
  setText('team-recepcion-badge', checkInCount > 0 ? 'Activo' : 'Listo');

  // Contadores de usuarios
  setText('count-all-users', SGH_STATE.usuarios.length);
  setText('count-gerentes', SGH_STATE.usuarios.filter(u => u.rol === 'GERENTE').length);
  setText('count-limpieza', SGH_STATE.usuarios.filter(u => u.rol === 'LIMPIEZA').length);
  setText('count-mantenimiento', SGH_STATE.usuarios.filter(u => u.rol === 'MANTENIMIENTO').length);
  setText('count-clientes', SGH_STATE.usuarios.filter(u => u.rol === 'CLIENTE').length);
}

function renderOverviewReservas() {
  const container = document.getElementById('overview-reservas-body');
  if (!container) return;

  const topReservas = SGH_STATE.reservas.slice(0, 4);
  container.innerHTML = topReservas.map(r => `
    <tr>
      <td><strong style="color:var(--navy-900);">${r.id}</strong></td>
      <td>
        <div class="guest-cell">
          <div class="cell-meta">
            <span class="guest-name">${r.huesped}</span>
            <span style="font-size:0.75rem; color:var(--navy-700); font-weight:600;"><i class="ph-bold ph-bed"></i> ${r.habitacion}</span>
          </div>
        </div>
      </td>
      <td>
        <span style="font-size:0.82rem; color:var(--text-secondary); font-weight:500;">${r.checkIn} — ${r.checkOut}</span>
      </td>
      <td>${getStatusBadgeHtml(r.estado)}</td>
      <td class="text-right">
        <button class="btn-table-action" onclick="openAuditModal('${r.id}')" title="Auditar Reserva">
          <i class="ph-bold ph-magnifying-glass"></i> Auditar
        </button>
      </td>
    </tr>
  `).join('');
}

function renderReservasTable(reservasList) {
  const container = document.getElementById('reservas-table-body');
  const countIndicator = document.getElementById('reservas-count-indicator');
  if (!container) return;

  if (countIndicator) {
    countIndicator.textContent = `Mostrando ${reservasList.length} reservas registradas`;
  }

  if (reservasList.length === 0) {
    container.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding: 2.5rem; color: var(--text-muted);">
          No se encontraron reservas con los criterios seleccionados.
        </td>
      </tr>
    `;
    return;
  }

  container.innerHTML = reservasList.map(r => `
    <tr>
      <td>
        <strong style="color: var(--navy-800);">${r.id}</strong>
      </td>
      <td>
        <div class="guest-cell">
          <div class="cell-meta">
            <span class="guest-name">${r.huesped}</span>
            <span class="guest-email">${r.email}</span>
          </div>
        </div>
      </td>
      <td>
        <span class="suite-badge"><i class="ph-bold ph-bed"></i> ${r.habitacion}</span>
        <span class="suite-type">${r.categoria}</span>
      </td>
      <td>
        <div style="display:flex; flex-direction:column;">
          <span style="font-weight: 600; color: var(--navy-900); font-size: 0.84rem;">${r.checkIn} — ${r.checkOut}</span>
          <small style="color: var(--text-muted);">${r.noches} noches</small>
        </div>
      </td>
      <td>
        <strong style="font-family: var(--font-serif); font-size: 1.05rem; color: var(--navy-900);">
          $${r.monto.toLocaleString()}
        </strong>
      </td>
      <td>
        <div style="display:inline-flex; flex-direction:column; gap:0.25rem;">
          ${getStatusBadgeHtml(r.estado)}
          <span style="font-size:0.72rem; font-weight:700; color: ${r.estadoPago === 'PAGADO' ? 'var(--status-success)' : r.estadoPago === 'REEMBOLSADO' ? 'var(--navy-600)' : 'var(--status-warning)'};">
            ● ${r.estadoPago}
          </span>
        </div>
      </td>
      <td class="text-right">
        <div style="display:inline-flex; gap: 0.35rem; justify-content: flex-end;">
          <button class="btn-table-action" onclick="openAuditModal('${r.id}')" title="Auditar Reserva">
            <i class="ph-bold ph-shield-check"></i> Auditar
          </button>
          ${r.estado !== 'CANCELADA' ? `
            <button class="btn-table-action danger" onclick="openCancelModal('${r.id}')" title="Cancelar Reserva Manualmente">
              <i class="ph-bold ph-x-circle"></i> Cancelar
            </button>
          ` : `
            <span style="font-size:0.75rem; color:var(--text-dim); padding:0.35rem 0.65rem;">Cancelada</span>
          `}
        </div>
      </td>
    </tr>
  `).join('');
}

function renderUsuariosList(usuariosList) {
  const container = document.getElementById('users-table-body');
  const countIndicator = document.getElementById('users-count-indicator');
  if (!container) return;

  if (countIndicator) {
    countIndicator.textContent = `Mostrando ${usuariosList.length} usuarios registrados en SGH`;
  }

  if (usuariosList.length === 0) {
    container.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding: 2.5rem; color: var(--text-muted);">
          No hay usuarios bajo el filtro seleccionado.
        </td>
      </tr>
    `;
    return;
  }

  container.innerHTML = usuariosList.map(u => `
    <tr class="${u.estado === 'INHABILITADO' ? 'user-row-disabled' : ''}">
      <td>
        <strong style="color: var(--navy-800); font-size: 0.82rem;">${u.id}</strong>
      </td>
      <td>
        <div class="user-cell">
          <div class="cell-avatar">${u.iniciales}</div>
          <div class="cell-meta">
            <span class="cell-name">${u.nombre}</span>
            <span class="cell-sub">${u.email}</span>
          </div>
        </div>
      </td>
      <td>
        <div style="display:flex; flex-direction:column; gap:0.25rem;">
          <div>
            <span class="user-role-badge ${u.rol.toLowerCase()}">
              ${getRoleIcon(u.rol)} ${u.rol}
            </span>
          </div>
          <span style="font-size: 0.74rem; color: var(--text-muted); font-weight: 500;">
            ${u.departamento}
          </span>
        </div>
      </td>
      <td>
        <span class="status-pill ${u.estado === 'ACTIVO' ? 'active' : 'disabled'}">
          <i class="ph-bold ${u.estado === 'ACTIVO' ? 'ph-check-circle' : 'ph-prohibit'}"></i>
          ${u.estado}
        </span>
      </td>
      <td>
        <span style="font-size: 0.78rem; color: var(--text-muted);">${u.ultimoAcceso}</span>
      </td>
      <td class="text-right">
        <div style="display:inline-flex; gap: 0.35rem; justify-content: flex-end;">
          <button class="btn-table-action" onclick="openRolesModal('${u.id}')" title="Asignar o Modificar Rol">
            <i class="ph-bold ph-shield-star"></i> Rol
          </button>
          <button class="btn-table-action ${u.estado === 'ACTIVO' ? 'danger' : ''}" onclick="toggleUserStatus('${u.id}')" title="${u.estado === 'ACTIVO' ? 'Inhabilitar acceso' : 'Reactivar acceso'}">
            ${u.estado === 'ACTIVO'
              ? '<i class="ph-bold ph-prohibit"></i> Inhabilitar'
              : '<i class="ph-bold ph-check-circle"></i> Reactivar'}
          </button>
        </div>
      </td>
    </tr>
  `).join('');
}

function renderReportesTable(reportesList) {
  const container = document.getElementById('reports-table-body');
  if (!container) return;

  if (reportesList.length === 0) {
    container.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding: 2.5rem; color: var(--text-muted);">
          No hay reportes archivados.
        </td>
      </tr>
    `;
    return;
  }

  container.innerHTML = reportesList.map(rep => `
    <tr>
      <td><strong style="color:var(--navy-800);">${rep.id}</strong></td>
      <td>
        <strong style="color: var(--navy-900); font-size: 0.9rem;">${rep.titulo}</strong>
        <p style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.2rem;">${rep.resumen}</p>
      </td>
      <td>
        <span class="user-role-badge" style="background:var(--navy-50); color:var(--navy-800); border:1px solid var(--navy-200);">${rep.categoria}</span>
      </td>
      <td>${rep.fecha}</td>
      <td>${rep.generadoPor}</td>
      <td>
        <span class="status-pill active">
          <i class="ph-bold ph-paper-plane-tilt"></i> ${rep.estadoEnvio}
        </span>
        <div style="font-size: 0.7rem; color: var(--text-muted); margin-top: 0.2rem;">${rep.destinatarios}</div>
      </td>
      <td class="text-right">
        <button class="btn-table-action" onclick="downloadReportSimulated('${rep.id}')" title="Descargar PDF">
          <i class="ph-bold ph-download-simple"></i> PDF
        </button>
      </td>
    </tr>
  `).join('');
}

function getStatusBadgeHtml(status) {
  switch (status) {
    case 'CHECK_IN':
      return `<span class="status-pill checkin"><i class="ph-bold ph-key"></i> En Estadía</span>`;
    case 'CONFIRMADA':
      return `<span class="status-pill confirmed"><i class="ph-bold ph-check"></i> Confirmada</span>`;
    case 'PENDIENTE_PAGO':
      return `<span class="status-pill pending"><i class="ph-bold ph-clock"></i> Pendiente Pago</span>`;
    case 'CANCELADA':
      return `<span class="status-pill cancelled"><i class="ph-bold ph-prohibit"></i> Cancelada</span>`;
    default:
      return `<span class="status-pill">${status}</span>`;
  }
}

function getRoleIcon(rol) {
  switch (rol) {
    case 'GERENTE': return '<i class="ph-bold ph-crown"></i>';
    case 'LIMPIEZA': return '<i class="ph-bold ph-sparkle"></i>';
    case 'MANTENIMIENTO': return '<i class="ph-bold ph-wrench"></i>';
    case 'CLIENTE': return '<i class="ph-bold ph-user"></i>';
    default: return '<i class="ph-bold ph-identification-badge"></i>';
  }
}

// =============================================================================
// 4. LÓGICA DE CASOS DE USO DE RESERVAS
// =============================================================================

function openAuditModal(reservaId) {
  const reserva = SGH_STATE.reservas.find(r => r.id === reservaId);
  if (!reserva) return;
  SGH_STATE.activeAuditReservaId = reserva.id;

  const modalBody = document.getElementById('audit-modal-body');
  modalBody.innerHTML = `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1.25rem; margin-bottom: 1.5rem;">
      <div style="background: var(--bg-subtle); border: 1px solid var(--border-light); padding: 1.15rem; border-radius: var(--radius-md);">
        <h4 style="font-family: var(--font-serif); font-size: 1.15rem; color: var(--navy-900); margin-bottom: 0.75rem;">
          Expediente del Huésped
        </h4>
        <p style="font-size:0.86rem; color:var(--navy-900);"><strong>Nombre:</strong> ${reserva.huesped}</p>
        <p style="font-size:0.86rem; color:var(--text-secondary);"><strong>Email:</strong> ${reserva.email}</p>
        <p style="font-size:0.86rem; color:var(--text-secondary);"><strong>Teléfono:</strong> ${reserva.telefono}</p>
        <p style="font-size:0.86rem; color:var(--text-secondary); margin-top:0.4rem;"><strong>Habitación Reservada:</strong> ${reserva.habitacion}</p>
        <p style="font-size:0.86rem; color:var(--text-secondary);"><strong>Categoría:</strong> ${reserva.categoria}</p>
      </div>

      <div style="background: var(--bg-subtle); border: 1px solid var(--border-light); padding: 1.15rem; border-radius: var(--radius-md);">
        <h4 style="font-family: var(--font-serif); font-size: 1.15rem; color: var(--navy-900); margin-bottom: 0.75rem;">
          Liquidación Financiera
        </h4>
        <p style="font-size:0.86rem; color:var(--navy-900);"><strong>Total Estancia:</strong> $${reserva.monto.toLocaleString()} USD</p>
        <p style="font-size:0.86rem; color:var(--text-secondary);"><strong>Duración:</strong> ${reserva.noches} noches (${reserva.checkIn} al ${reserva.checkOut})</p>
        <p style="font-size:0.86rem; color:var(--text-secondary);"><strong>Estado de Pago:</strong> <span style="color:var(--status-success); font-weight:700;">${reserva.estadoPago}</span></p>
        <p style="font-size:0.86rem; color:var(--text-secondary);"><strong>Pasarela/Método:</strong> ${reserva.metodoPago}</p>
      </div>
    </div>

    <div>
      <h4 style="font-family: var(--font-serif); font-size: 1.15rem; color: var(--navy-900); margin-bottom: 0.75rem;">
        Pista de Auditoría & Trazabilidad (Audit Trail)
      </h4>
      <div style="border-left: 2px solid var(--navy-700); padding-left: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem;">
        ${(reserva.auditLog || []).map(log => `
          <div style="position: relative;">
            <div style="position: absolute; left: -1.6rem; top: 0.2rem; width: 10px; height: 10px; border-radius: 50%; background: var(--navy-700);"></div>
            <div style="font-size: 0.72rem; color: var(--navy-700); font-weight: 700;">${log.fecha}${log.responsable ? ` · ${log.responsable}` : ''}</div>
            <div style="font-size: 0.84rem; color: var(--text-secondary);">${log.accion}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  openModal('modal-audit-reserva');
}

function openCancelModal(reservaId) {
  const reserva = SGH_STATE.reservas.find(r => r.id === reservaId);
  if (!reserva) return;

  document.getElementById('cancel-reserva-id').value = reserva.id;
  const preview = document.getElementById('cancel-modal-preview');
  preview.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center;">
      <div>
        <strong style="color: var(--navy-900); font-size: 1rem;">${reserva.huesped}</strong>
        <p style="font-size: 0.8rem; color: var(--text-muted);">${reserva.id} · ${reserva.habitacion}</p>
      </div>
      <div style="text-align: right;">
        <span style="font-family: var(--font-serif); font-size: 1.25rem; color: var(--navy-900); font-weight: 700;">
          $${reserva.monto.toLocaleString()}
        </span>
        <p style="font-size: 0.72rem; color: var(--text-muted);">${reserva.noches} noches</p>
      </div>
    </div>
  `;

  document.getElementById('cancel-reason').value = '';
  document.getElementById('cancel-notes').value = '';
  openModal('modal-cancel-reserva');
}

async function submitCancelReserva(e) {
  e.preventDefault();
  const reservaId = document.getElementById('cancel-reserva-id').value;
  const reason = document.getElementById('cancel-reason').value;
  const notes = document.getElementById('cancel-notes').value;
  const isRefund = document.getElementById('cancel-refund-check').checked;

  const res = await SGH_DB.request(`/api/reservas/${encodeURIComponent(reservaId)}/cancelar`, {
    method: 'POST',
    body: {
      motivo: reason,
      notas: notes,
      reembolso: isRefund
    }
  });

  if (!res.ok) {
    showToast(res.error || 'No se pudo cancelar la reserva.', 'danger');
    return;
  }

  closeModal('modal-cancel-reserva');
  await loadManagerData();
  showToast(`Reserva ${reservaId} cancelada manualmente con éxito. Se registró en auditoría.`, 'danger');
}

// =============================================================================
// 5. LÓGICA DE CASOS DE USO DE USUARIOS (LISTA & ASIGNACIÓN DE ROLES)
// =============================================================================

const DEFAULT_ROLE_DEPARTMENTS = {
  GERENTE: 'Dirección General & Operaciones',
  LIMPIEZA: 'Housekeeping & Gobernanza',
  MANTENIMIENTO: 'Ingeniería & Mantenimiento',
  CLIENTE: 'Huésped Registrado'
};

function openRolesModal(userId) {
  const user = SGH_STATE.usuarios.find(u => u.id === userId);
  if (!user) return;

  document.getElementById('role-user-id').value = user.id;
  document.getElementById('roles-modal-user-preview').innerHTML = `
    <div style="display: flex; align-items: center; gap: 0.85rem; padding: 0.85rem; background: var(--bg-subtle); border-radius: var(--radius-md); border: 1px solid var(--border-light);">
      <div class="cell-avatar" style="width: 42px; height: 42px;">${user.iniciales}</div>
      <div>
        <h4 style="font-size: 0.95rem; color:var(--navy-900);">${user.nombre}</h4>
        <span style="font-size: 0.75rem; color: var(--text-muted);">${user.email} · Rol actual: <strong>${user.rol}</strong></span>
      </div>
    </div>
  `;

  const deptInput = document.getElementById('role-department');
  deptInput.value = user.departamento;

  const defaultDeptValues = new Set(Object.values(DEFAULT_ROLE_DEPARTMENTS));
  const radios = document.getElementsByName('selected-role');
  radios.forEach(radio => {
    radio.checked = (radio.value === user.rol);
    radio.onchange = () => {
      const currentDept = deptInput.value.trim();
      if (!currentDept || defaultDeptValues.has(currentDept)) {
        deptInput.value = DEFAULT_ROLE_DEPARTMENTS[radio.value] || '';
      }
    };
  });

  openModal('modal-roles');
}

async function submitAssignRole(e) {
  e.preventDefault();
  const userId = document.getElementById('role-user-id').value;
  const radios = document.getElementsByName('selected-role');
  let newRole = 'CLIENTE';
  for (const r of radios) {
    if (r.checked) newRole = r.value;
  }
  const department = document.getElementById('role-department').value;

  const user = SGH_STATE.usuarios.find(u => u.id === userId);
  if (!user) return;

  try {
    await SGH_DB.updateUser(user.id, { rol: newRole, departamento: department });
    closeModal('modal-roles');
    await loadManagerData();
    showToast(`Rol actualizado: ${user.nombre} ahora posee el rol de ${newRole}.`);
  } catch (err) {
    showToast(err.message || 'No se pudo actualizar el rol.', 'danger');
  }
}

async function toggleUserStatus(userId) {
  const user = SGH_STATE.usuarios.find(u => u.id === userId);
  if (!user) return;

  const nextState = user.estado === 'ACTIVO' ? 'INHABILITADO' : 'ACTIVO';
  try {
    await SGH_DB.updateUser(user.id, { estado: nextState });
    await loadManagerData();
    if (nextState === 'INHABILITADO') {
      showToast(`Usuario ${user.nombre} inhabilitado para operar en el sistema.`, 'danger');
    } else {
      showToast(`Usuario ${user.nombre} reactivado exitosamente.`);
    }
  } catch (err) {
    showToast(err.message || 'No se pudo cambiar el estado del usuario.', 'danger');
  }
}

function filterUsuariosByRole(role) {
  SGH_STATE.activeRoleFilter = role;

  document.querySelectorAll('.role-filter-chip').forEach(chip => {
    chip.classList.toggle('active', chip.getAttribute('data-role') === role);
  });

  const query = (document.getElementById('user-search')?.value || '').toLowerCase().trim();

  let filtered = SGH_STATE.usuarios;
  if (role !== 'ALL') {
    filtered = filtered.filter(u => u.rol === role);
  }
  if (query) {
    filtered = filtered.filter(u =>
      u.nombre.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query) ||
      u.departamento.toLowerCase().includes(query) ||
      u.id.toLowerCase().includes(query)
    );
  }

  renderUsuariosList(filtered);
}

function searchUsuarios() {
  filterUsuariosByRole(SGH_STATE.activeRoleFilter);
}

// =============================================================================
// 6. LÓGICA DE CASOS DE USO DE REPORTES
// =============================================================================

function openReportModal(defaultTitle = '') {
  document.getElementById('rep-title').value = defaultTitle || 'Reporte Ejecutivo de Auditoría y Rendimiento';
  document.getElementById('rep-summary').value = '';
  openModal('modal-generate-report');
}

function quickGenerateReport(title) {
  openReportModal(title);
}

async function submitGenerateReport(e) {
  e.preventDefault();
  const title = document.getElementById('rep-title').value;
  const category = document.getElementById('rep-category').value;
  const recipients = document.getElementById('rep-recipient').value;
  const summary = document.getElementById('rep-summary').value || 'Informe de control gerencial generado con éxito.';

  const res = await SGH_DB.request('/api/reportes', {
    method: 'POST',
    body: {
      titulo: title,
      categoria: category,
      destinatarios: recipients,
      resumen: summary
    }
  });

  if (!res.ok) {
    showToast(res.error || 'No se pudo generar el reporte.', 'danger');
    return;
  }

  closeModal('modal-generate-report');
  await loadManagerData();
  switchTab('tab-reportes');
  showToast(`Reporte ${res.id} generado y registrado en la base de datos.`);
}

function downloadReportSimulated(reportId) {
  const rep = SGH_STATE.reportes.find(r => r.id === reportId);
  if (!rep) return;

  SGH_DB.downloadTextPdf({
    filename: `${rep.id}_reporte_sgh.pdf`,
    title: '620 SGH - Reporte Ejecutivo de Auditoría',
    subtitle: `Referencia ${rep.id} · ${rep.fecha}`,
    sections: [
      {
        heading: 'Información General',
        items: [
          { label: 'Referencia', value: rep.id },
          { label: 'Título', value: rep.titulo },
          { label: 'Categoría', value: rep.categoria },
          { label: 'Fecha Emisión', value: rep.fecha },
          { label: 'Generado Por', value: rep.generadoPor },
          { label: 'Destinatarios', value: rep.destinatarios },
          { label: 'Estado Envío', value: rep.estadoEnvio }
        ]
      },
      {
        heading: 'Resumen Ejecutivo',
        items: [rep.resumen || 'Sin resumen registrado.']
      }
    ]
  });

  showToast(`Reporte ${rep.id} descargado en formato PDF.`);
}

// =============================================================================
// 7. BÚSQUEDAS Y FILTROS
// =============================================================================

function filterReservas() {
  const query = document.getElementById('reserva-search').value.toLowerCase().trim();
  const status = document.getElementById('reserva-status-filter').value;

  const filtered = SGH_STATE.reservas.filter(r => {
    const matchText = r.huesped.toLowerCase().includes(query) ||
                      r.id.toLowerCase().includes(query) ||
                      r.habitacion.toLowerCase().includes(query);
    const matchStatus = (status === 'ALL') || (r.estado === status);
    return matchText && matchStatus;
  });

  renderReservasTable(filtered);
}

function filterReports() {
  const query = document.getElementById('report-search').value.toLowerCase().trim();
  const filtered = SGH_STATE.reportes.filter(r => {
    return r.titulo.toLowerCase().includes(query) ||
           r.id.toLowerCase().includes(query) ||
           r.categoria.toLowerCase().includes(query);
  });
  renderReportesTable(filtered);
}

// =============================================================================
// 8. MODALES & UTILITARIOS
// =============================================================================

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('open');
  }
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('open');
  }
}

function printAudit() {
  window.print();
}

function downloadAuditReservaPdf() {
  const reserva = SGH_STATE.reservas.find(r => r.id === SGH_STATE.activeAuditReservaId);
  if (!reserva || !window.SGH_DB || typeof SGH_DB.downloadTextPdf !== 'function') return;

  const logs = (reserva.auditLog || []).map(log =>
    `${log.fecha}${log.responsable ? ` · ${log.responsable}` : ''}: ${log.accion}`
  );

  SGH_DB.downloadTextPdf({
    filename: `Resumen_Integral_Reserva_${reserva.id}.pdf`,
    title: '620 SGH - Resumen Integral de Reserva',
    subtitle: `Auditoría Gerencial · Reserva ${reserva.id}`,
    sections: [
      {
        heading: 'Expediente del Huésped',
        items: [
          { label: 'Nombre', value: reserva.huesped },
          { label: 'Email', value: reserva.email },
          { label: 'Teléfono', value: reserva.telefono },
          { label: 'Habitación', value: reserva.habitacion },
          { label: 'Categoría', value: reserva.categoria }
        ]
      },
      {
        heading: 'Liquidación Financiera',
        items: [
          { label: 'Total Estancia', value: `$${reserva.monto.toLocaleString()} USD` },
          { label: 'Duración', value: `${reserva.noches} noches (${reserva.checkIn} al ${reserva.checkOut})` },
          { label: 'Estado de Pago', value: reserva.estadoPago },
          { label: 'Método de Pago', value: reserva.metodoPago }
        ]
      },
      {
        heading: 'Pista de Auditoría y Trazabilidad',
        items: logs.length > 0 ? logs : ['Sin registros de auditoría.']
      }
    ]
  });

  showToast(`PDF Resumen_Integral_Reserva_${reserva.id}.pdf descargado.`);
}

function showToast(message, type = 'navy') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type === 'danger' ? 'danger' : ''}`;
  toast.innerHTML = `
    <i class="ph-bold ${type === 'danger' ? 'ph-warning-circle' : 'ph-check-circle'} toast-icon"></i>
    <span class="toast-message">${message}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4200);
}

function setupEventListeners() {
  const btnQuickReport = document.getElementById('btn-quick-report');
  if (btnQuickReport) {
    btnQuickReport.addEventListener('click', () => openReportModal());
  }

  document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        backdrop.classList.remove('open');
      }
    });
  });
}

// =============================================================================
// 9. AUDITORÍA DE SUITES (GERENCIA)
// =============================================================================

function getEnrichedSuites() {
  return SGH_STATE.habitaciones.map(suite => ({
    ...suite,
    hkStatus: suite.limpiezaEstado || 'LIMPIA',
    hkNota: suite.limpiezaNota || '',
    openIncidents: suite.openIncidents || [],
    activeReserva: suite.activeReserva || null,
    audit: suite.audit || {
      estado: 'PENDIENTE',
      puntaje: 80,
      precioNoche: suite.precioNoche,
      checklist: { higiene: true, climatizacion: true, seguridad: true, amenidades: true, mobiliario: true },
      ultimaAuditoria: 'Sin auditoría',
      auditor: 'Pendiente',
      notas: '',
      historial: []
    }
  }));
}

function getSuiteAuditStatusBadge(status) {
  switch (status) {
    case 'APROBADA':
      return `<span class="status-pill confirmed"><i class="ph-bold ph-seal-check"></i> Aprobada</span>`;
    case 'OBSERVADA':
      return `<span class="status-pill pending"><i class="ph-bold ph-warning"></i> Con Observaciones</span>`;
    case 'BLOQUEADA':
      return `<span class="status-pill cancelled"><i class="ph-bold ph-prohibit"></i> Bloqueada</span>`;
    case 'PENDIENTE':
    default:
      return `<span class="status-pill checkin"><i class="ph-bold ph-hourglass-medium"></i> Pendiente</span>`;
  }
}

function getHousekeepingLabel(hkStatus) {
  switch (hkStatus) {
    case 'LIMPIA':
      return { text: 'Limpia & Verificada', cls: 'ok', icon: 'ph-check-circle' };
    case 'EN_LIMPIEZA':
      return { text: 'En Limpieza', cls: 'warn', icon: 'ph-broom' };
    case 'NO_MOLESTAR':
      return { text: 'No Molestar', cls: 'warn', icon: 'ph-door' };
    case 'PENDIENTE':
    default:
      return { text: 'Pendiente de Aseo', cls: 'danger', icon: 'ph-clock' };
  }
}

function setSuitesViewMode(mode) {
  SGH_STATE.suitesViewMode = mode === 'table' ? 'table' : 'grid';
  document.getElementById('btn-suites-grid-view')?.classList.toggle('active', SGH_STATE.suitesViewMode === 'grid');
  document.getElementById('btn-suites-table-view')?.classList.toggle('active', SGH_STATE.suitesViewMode === 'table');
  renderSuitesAudit();
}

function filterSuitesByAuditStatus(status) {
  SGH_STATE.activeSuiteStatusFilter = status;
  document.querySelectorAll('.suite-filter-chip').forEach(chip => {
    chip.classList.toggle('active', chip.getAttribute('data-audit-status') === status);
  });
  renderSuitesAudit();
}

function filterSuitesAudit() {
  renderSuitesAudit();
}

function renderSuitesAudit() {
  const allSuites = getEnrichedSuites();
  updateSuiteAuditKPIs(allSuites);

  const query = (document.getElementById('suite-search')?.value || '').toLowerCase().trim();
  const floorFilter = document.getElementById('suite-floor-filter')?.value || 'ALL';
  const statusFilter = SGH_STATE.activeSuiteStatusFilter;

  const filtered = allSuites.filter(s => {
    const matchStatus = statusFilter === 'ALL' || s.audit.estado === statusFilter;
    const matchFloor = floorFilter === 'ALL' || String(s.piso) === floorFilter;
    const guestName = s.activeReserva ? s.activeReserva.huesped.toLowerCase() : '';
    const matchQuery =
      !query ||
      s.numero.toLowerCase().includes(query) ||
      s.nombre.toLowerCase().includes(query) ||
      s.categoria.toLowerCase().includes(query) ||
      guestName.includes(query);
    return matchStatus && matchFloor && matchQuery;
  });

  const gridEl = document.getElementById('suites-audit-grid');
  const tableWrap = document.getElementById('suites-audit-table-wrap');
  const tableBody = document.getElementById('suites-audit-table-body');
  if (!gridEl || !tableWrap || !tableBody) return;

  if (SGH_STATE.suitesViewMode === 'table') {
    gridEl.style.display = 'none';
    tableWrap.style.display = 'block';
    renderSuitesAuditTable(filtered, tableBody);
  } else {
    tableWrap.style.display = 'none';
    gridEl.style.display = 'grid';
    renderSuitesAuditGrid(filtered, gridEl);
  }
}

function updateSuiteAuditKPIs(suites) {
  const total = suites.length;
  const aprobadas = suites.filter(s => s.audit.estado === 'APROBADA').length;
  const pendientes = suites.filter(s => s.audit.estado === 'PENDIENTE').length;
  const observadas = suites.filter(s => s.audit.estado === 'OBSERVADA').length;
  const bloqueadas = suites.filter(s => s.audit.estado === 'BLOQUEADA').length;
  const avgScore = total
    ? Math.round(suites.reduce((acc, s) => acc + (s.audit.puntaje || 0), 0) / total)
    : 0;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText('kpi-suites-aprobadas', aprobadas);
  setText('kpi-suites-pendientes', pendientes);
  setText('kpi-suites-observadas', observadas + bloqueadas);
  setText('kpi-suites-score', `${avgScore}%`);

  setText('count-suites-all', total);
  setText('count-suites-pendiente', pendientes);
  setText('count-suites-aprobada', aprobadas);
  setText('count-suites-observada', observadas);
  setText('count-suites-bloqueada', bloqueadas);

  const navBadge = document.getElementById('badge-pending-suites');
  if (navBadge) {
    navBadge.textContent = pendientes + observadas + bloqueadas;
  }
}

function renderSuitesAuditGrid(suites, container) {
  if (suites.length === 0) {
    container.innerHTML = `
      <div class="panel-card" style="grid-column: 1 / -1; text-align: center; padding: 3rem 1.5rem;">
        <i class="ph-thin ph-buildings" style="font-size: 3rem; color: var(--text-dim); margin-bottom: 0.75rem; display: block;"></i>
        <h3 style="font-family: var(--font-serif); font-size: 1.5rem; color: var(--navy-900);">Sin suites coincidentes</h3>
        <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.25rem;">Ajuste los filtros de piso, estado de auditoría o búsqueda.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = suites.map(s => {
    const hk = getHousekeepingLabel(s.hkStatus);
    const incCount = s.openIncidents.length;
    const maintInfo = incCount > 0
      ? { text: `${incCount} falla${incCount > 1 ? 's' : ''} activa${incCount > 1 ? 's' : ''}`, cls: 'danger', icon: 'ph-wrench' }
      : { text: 'Sin fallas activas', cls: 'ok', icon: 'ph-shield-check' };

    return `
      <article class="suite-audit-card status-${s.audit.estado.toLowerCase()}">
        <div class="suite-card-media">
          <img src="${s.imagen}" alt="${s.nombre}">
          <div class="suite-media-top">
            <span class="suite-number-pill">SUITE ${s.numero} · PISO ${s.piso}</span>
            ${getSuiteAuditStatusBadge(s.audit.estado)}
          </div>
          <div class="suite-media-bottom">
            <div>
              <div class="suite-media-title">${s.nombre}</div>
              <div class="suite-media-cat">${s.categoria} · ${s.superficie}</div>
            </div>
            <span class="suite-rate-tag">$${s.precioNoche.toLocaleString()} / noche</span>
          </div>
        </div>

        <div class="suite-card-body">
          <div class="suite-guest-strip">
            ${s.activeReserva
              ? `<span><i class="ph-bold ph-user-check"></i> <strong>${s.activeReserva.huesped}</strong></span>
                 <span style="font-size:0.7rem; font-weight:700; color:var(--navy-700);">${s.activeReserva.estado === 'CHECK_IN' ? 'En Estadía' : 'Reservada'}</span>`
              : `<span><i class="ph ph-key"></i> Inventario disponible</span>
                 <span style="font-size:0.7rem; color:var(--text-muted);">Cap. ${s.capacidad} pers.</span>`
            }
          </div>

          <div class="suite-sync-row">
            <div class="suite-sync-box">
              <span class="suite-sync-label">Housekeeping</span>
              <span class="suite-sync-value ${hk.cls}">
                <i class="ph-bold ${hk.icon}"></i> ${hk.text}
              </span>
            </div>
            <div class="suite-sync-box">
              <span class="suite-sync-label">Mantenimiento</span>
              <span class="suite-sync-value ${maintInfo.cls}">
                <i class="ph-bold ${maintInfo.icon}"></i> ${maintInfo.text}
              </span>
            </div>
          </div>

          <div class="suite-score-row">
            <div class="suite-score-head">
              <span>Cumplimiento Checklist</span>
              <strong style="color:var(--navy-900);">${s.audit.puntaje}%</strong>
            </div>
            <div class="progress-bar-wrap" style="margin-top:0;">
              <div class="progress-bar-fill" style="width:${s.audit.puntaje}%;"></div>
            </div>
          </div>

          <p style="font-size:0.78rem; color:var(--text-secondary); line-height:1.45;">
            ${s.audit.notas}
          </p>
        </div>

        <div class="suite-card-footer">
          <div class="suite-last-audit">
            <div>Última: <strong>${s.audit.ultimaAuditoria}</strong></div>
            <div>Por: ${s.audit.auditor}</div>
          </div>
          <button type="button" class="btn-primary-action" style="padding:0.48rem 0.9rem; font-size:0.78rem;" onclick="openSuiteAuditModal('${s.id}')">
            <i class="ph-bold ph-clipboard-text"></i> Auditar
          </button>
        </div>
      </article>
    `;
  }).join('');
}

function renderSuitesAuditTable(suites, tbody) {
  if (suites.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding: 2.5rem; color: var(--text-muted);">
          No se encontraron suites con los filtros seleccionados.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = suites.map(s => {
    const hk = getHousekeepingLabel(s.hkStatus);
    const incCount = s.openIncidents.length;
    return `
      <tr>
        <td>
          <div style="display:flex; flex-direction:column;">
            <strong style="color:var(--navy-900);">Suite ${s.numero} · ${s.nombre}</strong>
            <span style="font-size:0.74rem; color:var(--text-muted);">Piso ${s.piso} · ${s.superficie}</span>
          </div>
        </td>
        <td>
          <div style="display:flex; flex-direction:column;">
            <span style="font-weight:600; color:var(--navy-800);">${s.categoria}</span>
            <span style="font-size:0.75rem; color:var(--text-muted);">$${s.precioNoche.toLocaleString()} USD / noche</span>
          </div>
        </td>
        <td>
          ${s.activeReserva
            ? `<span style="font-weight:600; color:var(--navy-900); font-size:0.8rem;">${s.activeReserva.huesped}</span>
               <span style="display:block; font-size:0.72rem; color:var(--text-muted);">${s.activeReserva.id}</span>`
            : `<span style="font-size:0.78rem; color:var(--text-muted);">Sin huésped asignado</span>`
          }
        </td>
        <td>
          <div style="display:flex; flex-direction:column; gap:0.2rem;">
            <span class="suite-sync-value ${hk.cls}"><i class="ph-bold ${hk.icon}"></i> ${hk.text}</span>
            <span class="suite-sync-value ${incCount > 0 ? 'danger' : 'ok'}">
              <i class="ph-bold ${incCount > 0 ? 'ph-wrench' : 'ph-shield-check'}"></i>
              ${incCount > 0 ? `${incCount} incidencia(s)` : 'Sin averías'}
            </span>
          </div>
        </td>
        <td>
          <strong style="font-family:var(--font-serif); font-size:1.05rem; color:var(--navy-900);">${s.audit.puntaje}%</strong>
        </td>
        <td>${getSuiteAuditStatusBadge(s.audit.estado)}</td>
        <td class="text-right">
          <button class="btn-table-action" onclick="openSuiteAuditModal('${s.id}')">
            <i class="ph-bold ph-clipboard-text"></i> Auditar
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function openSuiteAuditModal(suiteId) {
  const suite = getEnrichedSuites().find(s => s.id === suiteId);
  if (!suite) return;

  SGH_STATE.activeAuditCriteria = { ...(suite.audit.checklist || {}) };

  const titleEl = document.getElementById('suite-audit-modal-title');
  const subtitleEl = document.getElementById('suite-audit-modal-subtitle');
  const bodyEl = document.getElementById('suite-audit-modal-body');
  if (!bodyEl) return;

  if (titleEl) titleEl.textContent = `Auditoría — Suite ${suite.numero}: ${suite.nombre}`;
  if (subtitleEl) subtitleEl.textContent = `${suite.categoria} · Piso ${suite.piso} · ${suite.superficie}`;

  const hk = getHousekeepingLabel(suite.hkStatus);
  const activeIncidentsHtml = suite.openIncidents.length > 0
    ? suite.openIncidents.map(inc => `
        <div style="font-size:0.78rem; padding:0.45rem 0.65rem; background:var(--status-danger-bg); border:1px solid var(--status-danger-border); border-radius:var(--radius-sm); color:var(--status-danger); margin-top:0.35rem;">
          <strong>${inc.id} (${inc.prioridad}):</strong> ${inc.titulo}
        </div>
      `).join('')
    : `<div style="font-size:0.78rem; color:var(--status-success); font-weight:600; margin-top:0.25rem;"><i class="ph-bold ph-check-circle"></i> Sin incidencias técnicas abiertas en Mantenimiento.</div>`;

  const scorePct = calculateChecklistScore(SGH_STATE.activeAuditCriteria);

  bodyEl.innerHTML = `
    <div class="suite-audit-hero">
      <img src="${suite.imagen}" alt="${suite.nombre}" class="suite-audit-thumb">
      <div>
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem; flex-wrap:wrap;">
          <div>
            <h4 style="font-family:var(--font-serif); font-size:1.35rem; color:var(--navy-900); line-height:1.15;">
              Habitación ${suite.numero} · ${suite.nombre}
            </h4>
            <p style="font-size:0.8rem; color:var(--text-muted); margin-top:0.2rem;">Vista: ${suite.vista}</p>
          </div>
          ${getSuiteAuditStatusBadge(suite.audit.estado)}
        </div>

        <div class="suite-audit-specs">
          <span class="suite-spec-tag"><i class="ph-bold ph-arrows-out"></i> ${suite.superficie}</span>
          <span class="suite-spec-tag"><i class="ph-bold ph-users"></i> Hasta ${suite.capacidad} pers.</span>
          <span class="suite-spec-tag"><i class="ph-bold ph-bed"></i> ${suite.cama}</span>
          <span class="suite-spec-tag"><i class="ph-bold ph-sparkle"></i> Housekeeping: ${hk.text}</span>
        </div>

        ${suite.activeReserva ? `
          <div style="margin-top:0.65rem; font-size:0.8rem; color:var(--navy-900); background:var(--bg-surface); border:1px solid var(--border-light); padding:0.45rem 0.7rem; border-radius:var(--radius-sm);">
            <strong>Huésped vinculado (${suite.activeReserva.id}):</strong> ${suite.activeReserva.huesped} · ${suite.activeReserva.checkIn} al ${suite.activeReserva.checkOut}
          </div>
        ` : ''}

        ${activeIncidentsHtml}
      </div>
    </div>

    <form id="form-suite-audit" onsubmit="submitSuiteAudit(event, '${suite.id}')">
      <div class="audit-score-banner">
        <div>
          <div style="font-size:0.72rem; text-transform:uppercase; letter-spacing:0.1em; color:#93c5fd; font-weight:700;">
            Puntaje de Inspección en Curso
          </div>
          <div style="font-size:0.84rem; color:#e2e8f0;">
            Marque los criterios verificados presencialmente en la habitación
          </div>
        </div>
        <div style="text-align:right;">
          <div class="audit-score-num" id="live-audit-score">${scorePct}%</div>
          <div style="font-size:0.72rem; color:#93c5fd;" id="live-audit-fraction">
            ${countCheckedCriteria(SGH_STATE.activeAuditCriteria)} / ${SUITE_AUDIT_CRITERIA.length} criterios
          </div>
        </div>
      </div>

      <div class="audit-checklist-grid" id="suite-audit-checklist">
        ${SUITE_AUDIT_CRITERIA.map(item => {
          const checked = Boolean(SGH_STATE.activeAuditCriteria[item.key]);
          return `
            <label class="audit-check-item ${checked ? 'checked' : ''}" id="check-card-${item.key}">
              <div class="audit-check-left">
                <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleSuiteCriterion('${item.key}', this.checked)">
                <div>
                  <div style="font-size:0.86rem; font-weight:700; color:var(--navy-900);">${item.titulo}</div>
                  <div style="font-size:0.75rem; color:var(--text-muted);">${item.detalle}</div>
                </div>
              </div>
              <span style="font-size:0.72rem; font-weight:700; color:${checked ? 'var(--status-success)' : 'var(--text-muted)'}; white-space:nowrap;" id="check-status-${item.key}">
                ${checked ? 'CONFORME' : 'PENDIENTE'}
              </span>
            </label>
          `;
        }).join('')}
      </div>

      <div class="form-row">
        <div class="form-group col-half">
          <label class="form-label" for="audit-suite-rate">Tarifa Auditada (USD / noche)</label>
          <input type="number" class="form-control" id="audit-suite-rate" min="100" step="25" value="${suite.precioNoche}" required>
        </div>
        <div class="form-group col-half">
          <label class="form-label">Auditor Responsable</label>
          <input type="text" class="form-control" value="${SGH_STATE.currentManagerName}" readonly style="background:var(--bg-subtle);">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Dictamen Gerencial de la Habitación *</label>
        <div class="audit-verdict-grid">
          <label class="verdict-option">
            <input type="radio" name="suite-verdict" value="APROBADA" ${suite.audit.estado === 'APROBADA' || suite.audit.estado === 'PENDIENTE' ? 'checked' : ''}>
            <div class="verdict-card aprobada">
              <div style="font-weight:700; font-size:0.85rem; color:var(--status-success);"><i class="ph-bold ph-seal-check"></i> Aprobada</div>
              <div style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">Cumple estándares 620 SGH. Habilitada para ocupación.</div>
            </div>
          </label>
          <label class="verdict-option">
            <input type="radio" name="suite-verdict" value="OBSERVADA" ${suite.audit.estado === 'OBSERVADA' ? 'checked' : ''}>
            <div class="verdict-card observada">
              <div style="font-weight:700; font-size:0.85rem; color:var(--status-warning);"><i class="ph-bold ph-warning"></i> Con Observaciones</div>
              <div style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">Requiere repaso operativo menor antes de check-in.</div>
            </div>
          </label>
          <label class="verdict-option">
            <input type="radio" name="suite-verdict" value="BLOQUEADA" ${suite.audit.estado === 'BLOQUEADA' ? 'checked' : ''}>
            <div class="verdict-card bloqueada">
              <div style="font-weight:700; font-size:0.85rem; color:var(--status-danger);"><i class="ph-bold ph-prohibit"></i> Bloqueada</div>
              <div style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">Fuera de servicio hasta resolución técnica o de aseo.</div>
            </div>
          </label>
        </div>
      </div>

      <div class="audit-dispatch-box">
        <div style="font-size:0.74rem; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:var(--navy-800);">
          <i class="ph-bold ph-arrows-split"></i> Acciones Coordinadas con Equipos SGH (Opcional)
        </div>
        <label class="checkbox-label">
          <input type="checkbox" id="audit-send-cleaning">
          <span>Solicitar repaso inmediato a <strong>Personal de Limpieza</strong> (sincroniza portal Limpieza)</span>
        </label>
        <label class="checkbox-label">
          <input type="checkbox" id="audit-send-maintenance">
          <span>Generar orden de avería para <strong>Mantenimiento Técnico</strong> (sincroniza portal Mantenimiento)</span>
        </label>
      </div>

      <div class="form-group">
        <label class="form-label" for="audit-suite-notes">Observaciones & Hallazgos de Auditoría *</label>
        <textarea class="form-control" id="audit-suite-notes" rows="3" required placeholder="Detalle hallazgos, conformidad de equipamiento o instrucciones al equipo...">${suite.audit.notas || ''}</textarea>
      </div>
    </form>

    <div style="margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--border-light);">
      <h4 style="font-family:var(--font-serif); font-size:1.1rem; color:var(--navy-900); margin-bottom:0.5rem;">
        Historial de Auditorías de la Habitación
      </h4>
      <div class="audit-timeline">
        ${(suite.audit.historial || []).map(h => `
          <div class="audit-timeline-item">
            <div class="audit-timeline-dot"></div>
            <div style="font-size:0.72rem; font-weight:700; color:var(--navy-700);">
              ${h.fecha} · ${h.auditor} · ${h.estado} (${h.puntaje}%)
            </div>
            <div style="font-size:0.82rem; color:var(--text-secondary);">${h.nota}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  openModal('modal-audit-suite');
}

function countCheckedCriteria(criteriaObj) {
  return SUITE_AUDIT_CRITERIA.filter(c => Boolean(criteriaObj[c.key])).length;
}

function calculateChecklistScore(criteriaObj) {
  const checked = countCheckedCriteria(criteriaObj);
  return Math.round((checked / SUITE_AUDIT_CRITERIA.length) * 100);
}

function toggleSuiteCriterion(key, isChecked) {
  SGH_STATE.activeAuditCriteria[key] = Boolean(isChecked);

  const card = document.getElementById(`check-card-${key}`);
  const statusEl = document.getElementById(`check-status-${key}`);
  if (card) card.classList.toggle('checked', isChecked);
  if (statusEl) {
    statusEl.textContent = isChecked ? 'CONFORME' : 'PENDIENTE';
    statusEl.style.color = isChecked ? 'var(--status-success)' : 'var(--text-muted)';
  }

  const scoreEl = document.getElementById('live-audit-score');
  const fracEl = document.getElementById('live-audit-fraction');
  if (scoreEl) scoreEl.textContent = `${calculateChecklistScore(SGH_STATE.activeAuditCriteria)}%`;
  if (fracEl) fracEl.textContent = `${countCheckedCriteria(SGH_STATE.activeAuditCriteria)} / ${SUITE_AUDIT_CRITERIA.length} criterios`;
}

async function submitSuiteAudit(e, suiteId) {
  e.preventDefault();
  const suite = SGH_STATE.habitaciones.find(s => s.id === suiteId);
  if (!suite) return;

  const verdictEl = document.querySelector('input[name="suite-verdict"]:checked');
  const verdict = verdictEl ? verdictEl.value : 'APROBADA';
  const notes = (document.getElementById('audit-suite-notes')?.value || '').trim();
  const newRate = Number(document.getElementById('audit-suite-rate')?.value || suite.precioNoche);
  const sendCleaning = Boolean(document.getElementById('audit-send-cleaning')?.checked);
  const sendMaint = Boolean(document.getElementById('audit-send-maintenance')?.checked);

  const res = await SGH_DB.request(`/api/habitaciones/${encodeURIComponent(suiteId)}/auditoria`, {
    method: 'POST',
    body: {
      estado: verdict,
      precioNoche: newRate > 0 ? newRate : suite.precioNoche,
      checklist: SGH_STATE.activeAuditCriteria,
      notas: notes,
      sendCleaning,
      sendMaintenance: sendMaint
    }
  });

  if (!res.ok) {
    showToast(res.error || 'No se pudo registrar la auditoría.', 'danger');
    return;
  }

  closeModal('modal-audit-suite');
  await loadManagerData();

  const extraMsg = [
    sendCleaning ? 'Repaso enviado a Limpieza' : '',
    sendMaint ? 'Incidencia creada en Mantenimiento' : ''
  ].filter(Boolean).join(' y ');

  showToast(
    `Habitación ${suite.numero} auditada (${verdict} · ${res.puntaje}%).${extraMsg ? ' ' + extraMsg + '.' : ''}`,
    verdict === 'BLOQUEADA' ? 'danger' : 'navy'
  );
}
