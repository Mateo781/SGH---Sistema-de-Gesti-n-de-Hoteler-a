/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | PORTAL DEL CLIENTE
 * Controlador conectado a MySQL (sgh_620) mediante API REST:
 * 1. Consultar Disponibilidad de Habitaciones
 * 2. Realizar Reserva (<<include>> Procesar Pago)
 * 3. Consultar Mis Reservas
 * 4. Cancelar Reserva (<<extend>> Mis Reservas)
 */

let SGH_SUITES = [];

const SGH_CLIENTE_STATE = {
  activeSection: 'section-catalogo',
  selectedSuite: null,
  guestName: '',
  checkInDate: '2026-11-05',
  checkOutDate: '2026-11-10',
  huespedes: 2,
  misReservas: []
};

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.SGH_DB) return;
  const activeUser = await SGH_DB.requireAuth(['CLIENTE', 'GERENTE']);
  if (!activeUser) return;

  SGH_CLIENTE_STATE.guestName = activeUser.nombre;
  const avatarEl = document.querySelector('.guest-avatar');
  const nameEl = document.querySelector('.guest-name');
  const heroLead = document.querySelector('.hero-lead-text');
  if (avatarEl) avatarEl.textContent = activeUser.iniciales;
  if (nameEl) nameEl.textContent = activeUser.nombre;
  if (heroLead) {
    heroLead.textContent = `Bienvenido/a a 620 SGH, ${activeUser.nombre}. Seleccione entre nuestras suites privadas con servicio de mayordomo las 24 horas, terrazas panorámicas y privacidad absoluta.`;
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

  initClientNavigation();
  initAvailabilitySearch();
  initBookingModal();
  await loadClienteData();
});

async function loadClienteData() {
  try {
    const [habRes, resRes] = await Promise.all([
      SGH_DB.request('/api/habitaciones'),
      SGH_DB.request('/api/reservas')
    ]);

    if (habRes.ok) {
      SGH_SUITES = (habRes.habitaciones || []).filter(h => h.disponible);
    }
    if (resRes.ok) {
      SGH_CLIENTE_STATE.misReservas = resRes.reservas || [];
    }

    renderSuitesCatalog(SGH_SUITES);
    renderMisReservas();
  } catch (err) {
    showClientToast('Error al cargar los datos desde la base de datos sgh_620.', 'error');
  }
}

function initClientNavigation() {
  const navBtns = document.querySelectorAll('.client-nav-btn');
  navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetSection = btn.getAttribute('data-target');
      if (targetSection) {
        switchClientSection(targetSection);
      }
    });
  });
}

function switchClientSection(sectionId) {
  SGH_CLIENTE_STATE.activeSection = sectionId;

  document.querySelectorAll('.client-nav-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-target') === sectionId);
  });

  document.querySelectorAll('.client-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === sectionId);
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function initAvailabilitySearch() {
  const btnSearch = document.getElementById('btn-search-availability');
  const catFilter = document.getElementById('search-category');
  const guestsFilter = document.getElementById('search-guests');

  if (btnSearch) {
    btnSearch.addEventListener('click', () => {
      const selectedCat = catFilter.value;
      const selectedGuests = parseInt(guestsFilter.value, 10) || 1;

      let filtered = SGH_SUITES;
      if (selectedCat !== 'ALL') {
        filtered = filtered.filter(
          s =>
            s.categoria.toLowerCase().includes(selectedCat.toLowerCase()) ||
            s.nombre.toLowerCase().includes(selectedCat.toLowerCase())
        );
      }

      filtered = filtered.filter(s => s.capacidad >= selectedGuests);

      renderSuitesCatalog(filtered);
      showClientToast(`Búsqueda actualizada: ${filtered.length} suites disponibles para sus fechas.`, 'info');
    });
  }
}

function renderSuitesCatalog(suitesList) {
  const container = document.getElementById('suites-catalog-grid');
  if (!container) return;

  if (suitesList.length === 0) {
    container.innerHTML = `
      <div style="grid-column: span 2; text-align: center; padding: 4rem 2rem; background: #ffffff; border-radius: var(--radius-lg); border: 1px dashed var(--border-medium);">
        <i class="ph-thin ph-calendar-x" style="font-size: 3.5rem; color: var(--navy-600); margin-bottom: 1rem; display: block;"></i>
        <h3 style="font-family: var(--font-serif); font-size: 1.8rem; color: var(--navy-900); margin-bottom: 0.5rem;">No se encontraron suites con esos criterios</h3>
        <p style="color: var(--text-muted); font-size: 0.9rem;">Pruebe ajustando el número de huéspedes o la categoría seleccionada.</p>
        <button class="btn-book-suite" style="margin-top: 1.5rem;" onclick="renderSuitesCatalog(SGH_SUITES)">
          <i class="ph ph-arrow-clockwise"></i> Restablecer Filtros
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = suitesList.map(suite => `
    <article class="suite-card">
      <div class="suite-card-image-wrap">
        <img src="${suite.imagen}" alt="${suite.nombre}" class="suite-card-image">
        <span class="suite-badge-floating ${(suite.badge || '').includes('Joya') ? 'gold' : ''}">
          <i class="ph-bold ph-star"></i> ${suite.badge || 'Suite Exclusiva'}
        </span>
        <div class="suite-price-pill">
          <span class="suite-price-val">$${suite.precioNoche.toLocaleString()}</span>
          <span class="suite-price-period">/ noche</span>
        </div>
      </div>

      <div class="suite-card-body">
        <div>
          <span style="font-size:0.75rem; font-weight:700; color:var(--accent-gold); text-transform:uppercase; letter-spacing:0.08em; display:block; margin-bottom:0.25rem;">
            SUITE ${suite.numero} · ${suite.categoria}
          </span>
          <h3 class="suite-title">${suite.nombre}</h3>
          <p class="suite-description">${suite.descripcion}</p>
        </div>

        <div>
          <div class="suite-amenities-strip">
            <div class="amenity-item" title="Superficie total">
              <i class="ph-bold ph-arrows-out"></i> ${suite.superficie}
            </div>
            <div class="amenity-item" title="Capacidad máxima de huéspedes">
              <i class="ph-bold ph-users"></i> Hasta ${suite.capacidad} Pers.
            </div>
            <div class="amenity-item" title="Cama de lujo">
              <i class="ph-bold ph-bed"></i> ${suite.cama.split('+')[0]}
            </div>
          </div>

          <div class="suite-card-footer">
            <div class="availability-indicator">
              <span class="dot-pulse"></span>
              <span>Confirmación Instantánea</span>
            </div>

            <button class="btn-book-suite" onclick="openBookingModal('${suite.id}')">
              <span>Reservar Suite</span>
              <i class="ph-bold ph-arrow-right"></i>
            </button>
          </div>
        </div>
      </div>
    </article>
  `).join('');
}

function initBookingModal() {
  const modal = document.getElementById('booking-modal');
  const closeCross = document.getElementById('btn-close-booking-modal');
  const formBooking = document.getElementById('form-booking-checkout');

  if (closeCross && modal) {
    closeCross.addEventListener('click', () => modal.classList.remove('active'));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('active');
    });
  }

  const checkInInput = document.getElementById('booking-checkin');
  const checkOutInput = document.getElementById('booking-checkout');
  if (checkInInput && checkOutInput) {
    checkInInput.addEventListener('change', updateBookingCalculations);
    checkOutInput.addEventListener('change', updateBookingCalculations);
  }

  document.querySelectorAll('.pay-card-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.pay-card-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
    });
  });

  if (formBooking) {
    formBooking.addEventListener('submit', (e) => {
      e.preventDefault();
      processBookingPayment();
    });
  }
}

function openBookingModal(suiteId) {
  const suite = SGH_SUITES.find(s => s.id === suiteId);
  if (!suite) return;

  SGH_CLIENTE_STATE.selectedSuite = suite;

  document.getElementById('modal-suite-title').textContent = suite.nombre;
  document.getElementById('modal-suite-cat').textContent = `SUITE ${suite.numero} · ${suite.categoria}`;
  document.getElementById('modal-suite-img').src = suite.imagen;
  document.getElementById('modal-price-night').textContent = `$${suite.precioNoche.toLocaleString()}`;

  const searchIn = document.getElementById('search-checkin')?.value;
  const searchOut = document.getElementById('search-checkout')?.value;

  const today = new Date();
  const dIn = new Date(today);
  dIn.setDate(today.getDate() + 5);
  const dOut = new Date(dIn);
  dOut.setDate(dIn.getDate() + 4);

  document.getElementById('booking-checkin').value = searchIn || dIn.toISOString().split('T')[0];
  document.getElementById('booking-checkout').value = searchOut || dOut.toISOString().split('T')[0];

  updateBookingCalculations();
  document.getElementById('booking-modal').classList.add('active');
}

function updateBookingCalculations() {
  const suite = SGH_CLIENTE_STATE.selectedSuite;
  if (!suite) return;

  const inVal = document.getElementById('booking-checkin').value;
  const outVal = document.getElementById('booking-checkout').value;

  const d1 = new Date(inVal);
  const d2 = new Date(outVal);
  let diffDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0 || isNaN(diffDays)) diffDays = 1;

  const subtotal = suite.precioNoche * diffDays;
  const serviceFee = Math.round(subtotal * 0.10);
  const taxes = Math.round(subtotal * 0.08);
  const total = subtotal + serviceFee + taxes;

  document.getElementById('calc-nights-count').textContent = `${diffDays} noche${diffDays > 1 ? 's' : ''}`;
  document.getElementById('calc-subtotal-val').textContent = `$${subtotal.toLocaleString()}`;
  document.getElementById('calc-service-val').textContent = `$${serviceFee.toLocaleString()}`;
  document.getElementById('calc-tax-val').textContent = `$${taxes.toLocaleString()}`;
  document.getElementById('calc-total-val').textContent = `$${total.toLocaleString()}`;
  document.getElementById('btn-payment-amount').textContent = `$${total.toLocaleString()}`;
}

async function processBookingPayment() {
  const suite = SGH_CLIENTE_STATE.selectedSuite;
  if (!suite) return;

  const inVal = document.getElementById('booking-checkin').value;
  const outVal = document.getElementById('booking-checkout').value;
  const huespedes = parseInt(document.getElementById('booking-guests')?.value, 10) || 2;
  const activePay = document.querySelector('.pay-card-pill.active');
  const metodoPago = activePay ? activePay.textContent.trim() : 'Visa Signature Platinum •••• 4920';
  const btnSubmit = document.getElementById('btn-confirm-payment');

  btnSubmit.disabled = true;
  btnSubmit.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i> Procesando transacción segura...';

  try {
    const res = await SGH_DB.request('/api/reservas', {
      method: 'POST',
      body: {
        habitacionId: suite.id,
        checkIn: inVal,
        checkOut: outVal,
        huespedes,
        metodoPago
      }
    });

    if (!res.ok) {
      showClientToast(res.error || 'No se pudo completar la reserva.', 'error');
      return;
    }

    document.getElementById('booking-modal').classList.remove('active');
    await loadClienteData();
    switchClientSection('section-mis-reservas');
    showClientToast(
      `¡Reserva ${res.reservaId} confirmada exitosamente en la base de datos! Hemos generado su voucher oficial de estancia.`,
      'success'
    );
  } catch (err) {
    showClientToast('Error de conexión al procesar la reserva.', 'error');
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.innerHTML = '<i class="ph-bold ph-shield-check"></i> <span>Confirmar y Garantizar Reserva</span>';
  }
}

function renderMisReservas() {
  const container = document.getElementById('client-reservas-list');
  const countBadge = document.getElementById('badge-mis-reservas');
  if (!container) return;

  const activas = SGH_CLIENTE_STATE.misReservas.filter(r => r.estado !== 'CANCELADA');
  if (countBadge) countBadge.textContent = activas.length;

  if (SGH_CLIENTE_STATE.misReservas.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 4rem 2rem; background: #ffffff; border-radius: var(--radius-lg); border: 1px solid var(--border-light);">
        <i class="ph-thin ph-bookmarks" style="font-size: 3.5rem; color: var(--navy-500); margin-bottom: 1rem; display: block;"></i>
        <h3 style="font-family: var(--font-serif); font-size: 1.8rem; color: var(--navy-900); margin-bottom: 0.5rem;">Aún no tiene reservas registradas</h3>
        <p style="color: var(--text-muted); font-size: 0.9rem;">Explore nuestro catálogo de suites de alta gama y realice su primera estancia en 620 SGH.</p>
        <button class="btn-book-suite" style="margin-top: 1.5rem;" onclick="switchClientSection('section-catalogo')">
          <i class="ph ph-magnifying-glass"></i> Consultar Suites Disponibles
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = SGH_CLIENTE_STATE.misReservas.map(r => `
    <article class="client-reserva-card">
      <div class="reserva-photo-wrap">
        <img src="${r.imagen}" alt="${r.suiteNombre}" class="reserva-photo">
        <span class="reserva-photo-code">${r.id}</span>
      </div>

      <div class="reserva-details-wrap">
        <div>
          <div class="reserva-status-row">
            <span class="badge-reserva-state ${r.estado !== 'CANCELADA' ? 'confirmed' : 'cancelled'}">
              <i class="ph-bold ${r.estado !== 'CANCELADA' ? 'ph-check-circle' : 'ph-x-circle'}"></i>
              ${r.estado !== 'CANCELADA' ? 'Reserva Garantizada & Confirmada' : 'Cancelación Efectuada'}
            </span>
            <span style="font-size:0.75rem; color:var(--text-muted);">
              Emitido: ${r.fechaReserva}
            </span>
          </div>

          <h3 class="reserva-suite-name">${r.suiteNombre}</h3>

          <div class="reserva-dates-info">
            <i class="ph-bold ph-calendar"></i>
            <span>${r.checkIn} — ${r.checkOut} (${r.noches} noches)</span>
          </div>

          <div class="reserva-specs-strip">
            <span><i class="ph-bold ph-bed"></i> ${r.categoria}</span>
            <span><i class="ph-bold ph-user-check"></i> Titular: ${r.huesped || SGH_CLIENTE_STATE.guestName}</span>
            <span><i class="ph-bold ph-credit-card"></i> ${r.metodoPago}</span>
          </div>
        </div>

        <div style="font-size: 0.76rem; color: var(--accent-gold); font-weight: 600; margin-top: 0.75rem;">
          <i class="ph-fill ph-check-circle"></i> Incluye desayuno gourmet a la suite.
        </div>
      </div>

      <div class="reserva-actions-column">
        <div class="reserva-total-box">
          <div class="reserva-total-label">Importe Liquidado</div>
          <div class="reserva-total-val">$${r.montoTotal.toLocaleString()}</div>
        </div>

        <button class="btn-voucher-action" onclick="printVoucher('${r.id}')">
          <i class="ph-bold ph-file-text"></i>
          <span>Ficha / Voucher</span>
        </button>

        ${r.estado !== 'CANCELADA' ? `
          <button class="btn-cancel-reservation" onclick="openCancelModal('${r.id}')">
            <i class="ph-bold ph-x"></i>
            <span>Cancelar Reserva</span>
          </button>
        ` : `
          <span style="font-size:0.75rem; color:var(--status-danger); font-weight:700;">
            Reembolso 100% aplicado
          </span>
        `}
      </div>
    </article>
  `).join('');
}

async function openCancelModal(reservaId) {
  const reserva = SGH_CLIENTE_STATE.misReservas.find(r => r.id === reservaId);
  if (!reserva) return;

  const confirmCancel = confirm(
    `¿Desea solicitar la cancelación de la reserva ${reserva.id} (${reserva.suiteNombre})?\n\n` +
    `• Fechas: ${reserva.checkIn} a ${reserva.checkOut}\n` +
    `• Importe a reintegrar: $${reserva.montoTotal.toLocaleString()}\n` +
    `• Política SGH: Reembolso completo del 100% sin penalización.\n\n` +
    `Presione ACEPTAR para confirmar la anulación.`
  );

  if (!confirmCancel) return;

  try {
    const res = await SGH_DB.request(`/api/reservas/${encodeURIComponent(reservaId)}/cancelar`, {
      method: 'POST',
      body: { motivo: 'Cancelación solicitada por el huésped', reembolso: true }
    });
    if (!res.ok) {
      showClientToast(res.error || 'No se pudo cancelar la reserva.', 'error');
      return;
    }

    await loadClienteData();
    showClientToast(
      `La reserva ${reserva.id} ha sido cancelada satisfactoriamente. Se procesó el reembolso de $${reserva.montoTotal.toLocaleString()} a su método de pago.`,
      'warning'
    );
  } catch (err) {
    showClientToast('Error de conexión al cancelar la reserva.', 'error');
  }
}

function printVoucher(reservaId) {
  const r = SGH_CLIENTE_STATE.misReservas.find(item => item.id === reservaId);
  if (!r) return;
  alert(
    `========================================\n` +
    `620 SGH LUXURY RESIDENCES & HOTEL\n` +
    `COMPROBANTE OFICIAL DE RESERVA\n` +
    `========================================\n` +
    `CÓDIGO OFICIAL: ${r.id}\n` +
    `HUÉSPED TITULAR: ${r.huesped || SGH_CLIENTE_STATE.guestName}\n` +
    `SUITE ASIGNADA: ${r.suiteNombre} (${r.categoria})\n` +
    `CHECK-IN: ${r.checkIn} (15:00 hs)\n` +
    `CHECK-OUT: ${r.checkOut} (12:00 hs)\n` +
    `ESTADÍA: ${r.noches} noches\n` +
    `MONTO ABONADO: $${r.montoTotal.toLocaleString()} USD\n` +
    `ESTADO: ${r.estado}\n` +
    `ACCESO DIGITAL: Código QR Generado\n` +
    `========================================`
  );
}

function showClientToast(message, type = 'info') {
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
