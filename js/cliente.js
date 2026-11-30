/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | PORTAL DEL CLIENTE
 * Controlador dinámico conectado a MySQL (sgh_620) mediante API REST:
 * 1. Consultar Disponibilidad de Habitaciones (fechas, capacidad, categoría, orden)
 * 2. Realizar Reserva (<<include>> Procesar Pago dinámico)
 * 3. Consultar Mis Reservas (filtros de estado y voucher modal)
 * 4. Cancelar Reserva (<<extend>> Mis Reservas con modal interactivo)
 */

let SGH_SUITES = [];

const SGH_CLIENTE_STATE = {
  activeSection: 'section-catalogo',
  selectedSuite: null,
  guestName: '',
  checkInDate: '',
  checkOutDate: '',
  huespedes: 2,
  sortBy: 'featured',
  paymentMethod: 'TARJETA',
  reservasFilter: 'ALL',
  misReservas: []
};

function toIsoDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

function calcNights(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 1;
  const d1 = new Date(`${checkIn}T00:00:00`);
  const d2 = new Date(`${checkOut}T00:00:00`);
  const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
  return isNaN(diff) || diff <= 0 ? 1 : diff;
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!window.SGH_DB) return;
  const activeUser = await SGH_DB.requireAuth(['CLIENTE', 'GERENTE']);
  if (!activeUser) return;

  SGH_CLIENTE_STATE.guestName = activeUser.nombre;
  const avatarEl = document.querySelector('.guest-avatar');
  const nameEl = document.querySelector('.guest-name');
  const roleTagEl = document.getElementById('guest-role-tag');
  const heroLead = document.querySelector('.hero-lead-text');

  if (avatarEl) avatarEl.textContent = activeUser.iniciales;
  if (nameEl) nameEl.textContent = activeUser.nombre;
  if (roleTagEl) {
    const label = activeUser.rol === 'GERENTE' ? 'Gerencia' : 'Huésped';
    roleTagEl.innerHTML = `<i class="ph-fill ph-user-check"></i> ${label}`;
  }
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
  initAuxModals();
  initReservasFilters();
  await loadClienteData();
});

async function loadClienteData() {
  try {
    const checkIn = document.getElementById('search-checkin')?.value || '';
    const checkOut = document.getElementById('search-checkout')?.value || '';
    const query = checkIn && checkOut ? `?checkIn=${encodeURIComponent(checkIn)}&checkOut=${encodeURIComponent(checkOut)}` : '';

    const [habRes, resRes] = await Promise.all([
      SGH_DB.request(`/api/habitaciones${query}`),
      SGH_DB.request('/api/reservas')
    ]);

    if (habRes.ok) {
      SGH_SUITES = (habRes.habitaciones || []).filter(h => h.disponible);
      populateDynamicSearchOptions();
    }
    if (resRes.ok) {
      SGH_CLIENTE_STATE.misReservas = resRes.reservas || [];
    }

    applyCatalogFilters(false);
    renderMisReservas();
  } catch (err) {
    showClientToast('Error al cargar los datos desde la base de datos sgh_620.', 'error');
  }
}

function populateDynamicSearchOptions() {
  const catSelect = document.getElementById('search-category');
  const guestsSelect = document.getElementById('search-guests');

  if (catSelect) {
    const prevCat = catSelect.value || 'ALL';
    const categorias = [...new Set(SGH_SUITES.map(s => s.categoria).filter(Boolean))].sort();
    catSelect.innerHTML = `<option value="ALL">Todas las Categorías</option>` +
      categorias.map(cat => `<option value="${cat}">${cat}</option>`).join('');
    if (categorias.includes(prevCat)) {
      catSelect.value = prevCat;
    }
  }

  if (guestsSelect) {
    const prevGuests = parseInt(guestsSelect.value, 10) || 2;
    const maxCap = SGH_SUITES.reduce((max, s) => Math.max(max, Number(s.capacidad) || 1), 4);
    let optionsHtml = '';
    for (let i = 1; i <= maxCap; i++) {
      optionsHtml += `<option value="${i}">${i} ${i === 1 ? 'Huésped' : 'Huéspedes'}</option>`;
    }
    guestsSelect.innerHTML = optionsHtml;
    guestsSelect.value = String(Math.min(prevGuests, maxCap));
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

  const searchWidget = document.getElementById('search-bar-widget');
  if (searchWidget) {
    searchWidget.style.display = sectionId === 'section-catalogo' ? '' : 'none';
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function initAvailabilitySearch() {
  const checkInEl = document.getElementById('search-checkin');
  const checkOutEl = document.getElementById('search-checkout');
  const catFilter = document.getElementById('search-category');
  const guestsFilter = document.getElementById('search-guests');
  const sortSelect = document.getElementById('catalog-sort');
  const btnSearch = document.getElementById('btn-search-availability');

  const todayIso = toIsoDate(new Date());
  const defaultIn = addDays(todayIso, 1);
  const defaultOut = addDays(defaultIn, 4);

  if (checkInEl && checkOutEl) {
    checkInEl.min = todayIso;
    if (!checkInEl.value) checkInEl.value = defaultIn;

    const minOut = addDays(checkInEl.value, 1);
    checkOutEl.min = minOut;
    if (!checkOutEl.value || checkOutEl.value <= checkInEl.value) {
      checkOutEl.value = defaultOut > checkInEl.value ? defaultOut : minOut;
    }

    SGH_CLIENTE_STATE.checkInDate = checkInEl.value;
    SGH_CLIENTE_STATE.checkOutDate = checkOutEl.value;

    checkInEl.addEventListener('change', () => {
      if (!checkInEl.value) checkInEl.value = todayIso;
      const nextMinOut = addDays(checkInEl.value, 1);
      checkOutEl.min = nextMinOut;
      if (!checkOutEl.value || checkOutEl.value <= checkInEl.value) {
        checkOutEl.value = nextMinOut;
      }
      SGH_CLIENTE_STATE.checkInDate = checkInEl.value;
      SGH_CLIENTE_STATE.checkOutDate = checkOutEl.value;
      applyCatalogFilters(false);
    });

    checkOutEl.addEventListener('change', () => {
      if (!checkOutEl.value || checkOutEl.value <= checkInEl.value) {
        checkOutEl.value = addDays(checkInEl.value, 1);
      }
      SGH_CLIENTE_STATE.checkOutDate = checkOutEl.value;
      applyCatalogFilters(false);
    });
  }

  if (catFilter) {
    catFilter.addEventListener('change', () => applyCatalogFilters(false));
  }
  if (guestsFilter) {
    guestsFilter.addEventListener('change', () => applyCatalogFilters(false));
  }
  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      SGH_CLIENTE_STATE.sortBy = sortSelect.value;
      applyCatalogFilters(false);
    });
  }
  if (btnSearch) {
    btnSearch.addEventListener('click', () => applyCatalogFilters(true));
  }
}

function isSuiteAvailableForDates(suite, checkIn, checkOut) {
  if (!suite.disponible) return false;
  if (!checkIn || !checkOut || checkOut <= checkIn) return true;
  const reservas = Array.isArray(suite.reservasFechas) ? suite.reservasFechas : [];
  return !reservas.some(rf => rf.checkIn < checkOut && rf.checkOut > checkIn);
}

function applyCatalogFilters(showToast = false) {
  const checkIn = document.getElementById('search-checkin')?.value || SGH_CLIENTE_STATE.checkInDate;
  const checkOut = document.getElementById('search-checkout')?.value || SGH_CLIENTE_STATE.checkOutDate;
  const selectedCat = document.getElementById('search-category')?.value || 'ALL';
  const selectedGuests = parseInt(document.getElementById('search-guests')?.value, 10) || 1;
  const sortBy = document.getElementById('catalog-sort')?.value || SGH_CLIENTE_STATE.sortBy;

  SGH_CLIENTE_STATE.checkInDate = checkIn;
  SGH_CLIENTE_STATE.checkOutDate = checkOut;
  SGH_CLIENTE_STATE.huespedes = selectedGuests;

  let filtered = SGH_SUITES.filter(s => isSuiteAvailableForDates(s, checkIn, checkOut));

  if (selectedCat !== 'ALL') {
    filtered = filtered.filter(
      s =>
        s.categoria.toLowerCase() === selectedCat.toLowerCase() ||
        s.categoria.toLowerCase().includes(selectedCat.toLowerCase()) ||
        s.nombre.toLowerCase().includes(selectedCat.toLowerCase())
    );
  }

  filtered = filtered.filter(s => Number(s.capacidad) >= selectedGuests);

  if (sortBy === 'price-asc') {
    filtered.sort((a, b) => a.precioNoche - b.precioNoche);
  } else if (sortBy === 'price-desc') {
    filtered.sort((a, b) => b.precioNoche - a.precioNoche);
  } else if (sortBy === 'capacity-desc') {
    filtered.sort((a, b) => b.capacidad - a.capacidad || a.precioNoche - b.precioNoche);
  }

  const nights = calcNights(checkIn, checkOut);
  const metaEl = document.getElementById('catalog-results-meta');
  if (metaEl) {
    metaEl.textContent = `${filtered.length} suite${filtered.length === 1 ? '' : 's'} disponible${filtered.length === 1 ? '' : 's'} para ${nights} noche${nights === 1 ? '' : 's'} (${checkIn} al ${checkOut}) · Confirmación inmediata.`;
  }

  renderSuitesCatalog(filtered, nights);

  if (showToast) {
    showClientToast(
      `Disponibilidad actualizada: ${filtered.length} habitación${filtered.length === 1 ? '' : 'es'} libre${filtered.length === 1 ? '' : 's'} para ${nights} noche${nights === 1 ? '' : 's'}.`,
      'info'
    );
  }
}

function resetCatalogFilters() {
  const catFilter = document.getElementById('search-category');
  const guestsFilter = document.getElementById('search-guests');
  const sortSelect = document.getElementById('catalog-sort');
  if (catFilter) catFilter.value = 'ALL';
  if (guestsFilter) guestsFilter.value = '1';
  if (sortSelect) sortSelect.value = 'featured';
  SGH_CLIENTE_STATE.sortBy = 'featured';
  applyCatalogFilters(true);
}

function renderSuitesCatalog(suitesList, nights = 1) {
  const container = document.getElementById('suites-catalog-grid');
  if (!container) return;

  if (suitesList.length === 0) {
    container.innerHTML = `
      <div style="grid-column: span 2; text-align: center; padding: 4rem 2rem; background: #ffffff; border-radius: var(--radius-lg); border: 1px dashed var(--border-medium);">
        <i class="ph-thin ph-calendar-x" style="font-size: 3.5rem; color: var(--navy-600); margin-bottom: 1rem; display: block;"></i>
        <h3 style="font-family: var(--font-serif); font-size: 1.8rem; color: var(--navy-900); margin-bottom: 0.5rem;">No se encontraron suites disponibles</h3>
        <p style="color: var(--text-muted); font-size: 0.9rem;">Pruebe ajustando las fechas de estadía, el número de huéspedes o la categoría seleccionada.</p>
        <button class="btn-book-suite" style="margin-top: 1.5rem;" onclick="resetCatalogFilters()">
          <i class="ph ph-arrow-clockwise"></i> Restablecer Filtros
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = suitesList.map(suite => {
    const staySubtotal = suite.precioNoche * nights;
    return `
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
              HAB ${suite.numero} · ${suite.categoria}
            </span>
            <h3 class="suite-title">${suite.nombre}</h3>
            <p class="suite-description">${suite.descripcion}</p>
            <div class="suite-stay-estimate">
              <i class="ph-bold ph-receipt"></i>
              Estimado ${nights} noche${nights > 1 ? 's' : ''}: $${staySubtotal.toLocaleString()} + impuestos
            </div>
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
                <span>Disponible en sus fechas</span>
              </div>

              <button class="btn-book-suite" onclick="openBookingModal('${suite.id}')">
                <span>Reservar Habitación</span>
                <i class="ph-bold ph-arrow-right"></i>
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }).join('');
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
    checkInInput.addEventListener('change', () => {
      if (checkInInput.value) {
        const minOut = addDays(checkInInput.value, 1);
        checkOutInput.min = minOut;
        if (!checkOutInput.value || checkOutInput.value <= checkInInput.value) {
          checkOutInput.value = minOut;
        }
      }
      updateBookingCalculations();
    });
    checkOutInput.addEventListener('change', () => {
      if (checkInInput.value && (!checkOutInput.value || checkOutInput.value <= checkInInput.value)) {
        checkOutInput.value = addDays(checkInInput.value, 1);
      }
      updateBookingCalculations();
    });
  }

  document.querySelectorAll('.pay-card-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.pay-card-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      const method = pill.getAttribute('data-method') || 'TARJETA';
      updatePaymentMethodUI(method);
    });
  });

  if (formBooking) {
    formBooking.addEventListener('submit', (e) => {
      e.preventDefault();
      processBookingPayment();
    });
  }
}

function updatePaymentMethodUI(method) {
  SGH_CLIENTE_STATE.paymentMethod = method;
  const cardFields = document.getElementById('payment-card-fields');
  const altInfo = document.getElementById('payment-alt-info');
  const cardInputs = [
    document.getElementById('card-number'),
    document.getElementById('card-exp'),
    document.getElementById('card-cvv')
  ].filter(Boolean);

  if (method === 'TARJETA') {
    if (cardFields) cardFields.style.display = '';
    if (altInfo) altInfo.style.display = 'none';
    cardInputs.forEach(inp => { inp.required = true; });
  } else if (method === 'RECEPCION') {
    if (cardFields) cardFields.style.display = 'none';
    cardInputs.forEach(inp => { inp.required = false; });
    if (altInfo) {
      altInfo.style.display = 'block';
      altInfo.innerHTML = `
        <strong><i class="ph-bold ph-bank"></i> Pago en Recepción (Check-in):</strong>
        Su suite quedará garantizada inmediatamente. Podrá abonar el importe total al momento de realizar el check-in en el lobby principal de 620 SGH.
      `;
    }
  } else {
    if (cardFields) cardFields.style.display = 'none';
    cardInputs.forEach(inp => { inp.required = false; });
    if (altInfo) {
      altInfo.style.display = 'block';
      altInfo.innerHTML = `
        <strong><i class="ph-bold ph-currency-dollar"></i> Transferencia Bancaria SGH:</strong>
        Al confirmar, recibirá su código de reserva y los datos de la cuenta corporativa (620 SGH Hospitality) para acreditar el pago antes de su llegada.
      `;
    }
  }
}

function openBookingModal(suiteId) {
  const suite = SGH_SUITES.find(s => s.id === suiteId);
  if (!suite) return;

  SGH_CLIENTE_STATE.selectedSuite = suite;

  document.getElementById('modal-suite-title').textContent = suite.nombre;
  document.getElementById('modal-suite-cat').textContent = `HAB ${suite.numero} · ${suite.categoria}`;
  document.getElementById('modal-suite-img').src = suite.imagen;
  document.getElementById('modal-price-night').textContent = `$${suite.precioNoche.toLocaleString()}`;

  const todayIso = toIsoDate(new Date());
  const searchIn = document.getElementById('search-checkin')?.value || addDays(todayIso, 1);
  const searchOut = document.getElementById('search-checkout')?.value || addDays(searchIn, 4);

  const bookingInEl = document.getElementById('booking-checkin');
  const bookingOutEl = document.getElementById('booking-checkout');
  if (bookingInEl && bookingOutEl) {
    bookingInEl.min = todayIso;
    bookingInEl.value = searchIn;
    bookingOutEl.min = addDays(searchIn, 1);
    bookingOutEl.value = searchOut > searchIn ? searchOut : addDays(searchIn, 1);
  }

  const bookingGuestsEl = document.getElementById('booking-guests');
  if (bookingGuestsEl) {
    const maxCap = Math.max(1, Number(suite.capacidad) || 2);
    const desiredGuests = Math.min(parseInt(document.getElementById('search-guests')?.value, 10) || 2, maxCap);
    let opts = '';
    for (let i = 1; i <= maxCap; i++) {
      opts += `<option value="${i}">${i} ${i === 1 ? 'Huésped' : 'Huéspedes'}</option>`;
    }
    bookingGuestsEl.innerHTML = opts;
    bookingGuestsEl.value = String(desiredGuests);
  }

  document.querySelectorAll('.pay-card-pill').forEach(p => {
    p.classList.toggle('active', p.getAttribute('data-method') === 'TARJETA');
  });
  updatePaymentMethodUI('TARJETA');

  updateBookingCalculations();
  document.getElementById('booking-modal').classList.add('active');
}

function updateBookingCalculations() {
  const suite = SGH_CLIENTE_STATE.selectedSuite;
  if (!suite) return;

  const inVal = document.getElementById('booking-checkin').value;
  const outVal = document.getElementById('booking-checkout').value;
  const diffDays = calcNights(inVal, outVal);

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

  let metodoPago = 'Visa Signature Platinum •••• 4920';
  if (SGH_CLIENTE_STATE.paymentMethod === 'RECEPCION') {
    metodoPago = 'Pago en Recepción (Check-in)';
  } else if (SGH_CLIENTE_STATE.paymentMethod === 'TRANSFERENCIA') {
    metodoPago = 'Transferencia Bancaria SGH';
  }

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
    btnSubmit.innerHTML = '<i class="ph-bold ph-lock-key"></i> <span>Confirmar y Pagar <span id="btn-payment-amount">$0</span></span>';
    updateBookingCalculations();
  }
}

function initReservasFilters() {
  const filterBar = document.getElementById('reservas-filter-bar');
  if (!filterBar) return;
  filterBar.querySelectorAll('.reserva-filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      filterBar.querySelectorAll('.reserva-filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      SGH_CLIENTE_STATE.reservasFilter = pill.getAttribute('data-filter') || 'ALL';
      renderMisReservas();
    });
  });
}

function renderMisReservas() {
  const container = document.getElementById('client-reservas-list');
  const countBadge = document.getElementById('badge-mis-reservas');
  if (!container) return;

  const allReservas = SGH_CLIENTE_STATE.misReservas;
  const activas = allReservas.filter(r => r.estado !== 'CANCELADA');
  const canceladas = allReservas.filter(r => r.estado === 'CANCELADA');

  if (countBadge) countBadge.textContent = activas.length;
  const countAllEl = document.getElementById('count-res-all');
  const countActEl = document.getElementById('count-res-active');
  const countCanEl = document.getElementById('count-res-cancelled');
  if (countAllEl) countAllEl.textContent = allReservas.length;
  if (countActEl) countActEl.textContent = activas.length;
  if (countCanEl) countCanEl.textContent = canceladas.length;

  let filteredList = allReservas;
  if (SGH_CLIENTE_STATE.reservasFilter === 'ACTIVAS') {
    filteredList = activas;
  } else if (SGH_CLIENTE_STATE.reservasFilter === 'CANCELADA') {
    filteredList = canceladas;
  }

  if (filteredList.length === 0) {
    const emptyMsg = allReservas.length === 0
      ? 'Aún no tiene reservas registradas'
      : 'No hay reservas en esta categoría';
    container.innerHTML = `
      <div style="text-align: center; padding: 4rem 2rem; background: #ffffff; border-radius: var(--radius-lg); border: 1px solid var(--border-light);">
        <i class="ph-thin ph-bookmarks" style="font-size: 3.5rem; color: var(--navy-500); margin-bottom: 1rem; display: block;"></i>
        <h3 style="font-family: var(--font-serif); font-size: 1.8rem; color: var(--navy-900); margin-bottom: 0.5rem;">${emptyMsg}</h3>
        <p style="color: var(--text-muted); font-size: 0.9rem;">Explore nuestro catálogo de habitaciones y realice su próxima estancia en 620 SGH.</p>
        <button class="btn-book-suite" style="margin-top: 1.5rem;" onclick="switchClientSection('section-catalogo')">
          <i class="ph ph-magnifying-glass"></i> Consultar Habitaciones Disponibles
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = filteredList.map(r => `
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

function initAuxModals() {
  const voucherModal = document.getElementById('voucher-modal');
  const closeVoucher = document.getElementById('btn-close-voucher-modal');
  if (voucherModal && closeVoucher) {
    closeVoucher.addEventListener('click', () => voucherModal.classList.remove('active'));
    voucherModal.addEventListener('click', (e) => {
      if (e.target === voucherModal) voucherModal.classList.remove('active');
    });
  }

  const cancelModal = document.getElementById('cancel-modal');
  const closeCancel = document.getElementById('btn-close-cancel-modal');
  if (cancelModal && closeCancel) {
    closeCancel.addEventListener('click', () => cancelModal.classList.remove('active'));
    cancelModal.addEventListener('click', (e) => {
      if (e.target === cancelModal) cancelModal.classList.remove('active');
    });
  }
}

function openCancelModal(reservaId) {
  const reserva = SGH_CLIENTE_STATE.misReservas.find(r => r.id === reservaId);
  const modal = document.getElementById('cancel-modal');
  const body = document.getElementById('cancel-modal-body');
  if (!reserva || !modal || !body) return;

  body.innerHTML = `
    <p style="font-size: 0.92rem; color: var(--text-secondary);">
      ¿Desea confirmar la cancelación de la reserva <strong>${reserva.id}</strong> (<strong>${reserva.suiteNombre}</strong>)?
    </p>
    <div class="voucher-grid">
      <div>
        <div class="voucher-item-label">Fechas</div>
        <div class="voucher-item-val">${reserva.checkIn} — ${reserva.checkOut}</div>
      </div>
      <div>
        <div class="voucher-item-label">Importe a Reintegrar</div>
        <div class="voucher-item-val" style="color: var(--status-success);">$${reserva.montoTotal.toLocaleString()} (100%)</div>
      </div>
    </div>
    <div class="modal-form-group">
      <label class="modal-label" for="cancel-reason-input">Motivo de cancelación (opcional)</label>
      <input type="text" id="cancel-reason-input" class="modal-input" placeholder="Ej. Cambio de itinerario de viaje">
    </div>
    <div class="dialog-actions-row">
      <button type="button" class="btn-dialog-secondary" onclick="document.getElementById('cancel-modal').classList.remove('active')">
        Mantener Reserva
      </button>
      <button type="button" class="btn-dialog-danger" id="btn-confirm-cancel-action">
        <i class="ph-bold ph-x-circle"></i>
        <span>Confirmar Cancelación</span>
      </button>
    </div>
  `;

  modal.classList.add('active');

  const btnConfirm = document.getElementById('btn-confirm-cancel-action');
  if (btnConfirm) {
    btnConfirm.addEventListener('click', async () => {
      const motivoInput = document.getElementById('cancel-reason-input')?.value.trim();
      const motivo = motivoInput || 'Cancelación solicitada por el huésped';
      btnConfirm.disabled = true;
      btnConfirm.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i> Procesando...';

      try {
        const res = await SGH_DB.request(`/api/reservas/${encodeURIComponent(reservaId)}/cancelar`, {
          method: 'POST',
          body: { motivo, reembolso: true }
        });
        if (!res.ok) {
          showClientToast(res.error || 'No se pudo cancelar la reserva.', 'error');
          return;
        }

        modal.classList.remove('active');
        await loadClienteData();
        showClientToast(
          `La reserva ${reserva.id} ha sido cancelada satisfactoriamente. Se procesó el reembolso de $${reserva.montoTotal.toLocaleString()} a su método de pago.`,
          'warning'
        );
      } catch (err) {
        showClientToast('Error de conexión al cancelar la reserva.', 'error');
      } finally {
        btnConfirm.disabled = false;
      }
    });
  }
}

function printVoucher(reservaId) {
  const r = SGH_CLIENTE_STATE.misReservas.find(item => item.id === reservaId);
  const modal = document.getElementById('voucher-modal');
  const body = document.getElementById('voucher-modal-body');
  if (!r || !modal || !body) return;

  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
      <div>
        <div style="font-size:0.75rem; color:var(--accent-gold); font-weight:700; text-transform:uppercase; letter-spacing:0.08em;">Código Oficial</div>
        <div style="font-family:var(--font-serif); font-size:1.7rem; font-weight:700; color:var(--navy-900);">${r.id}</div>
      </div>
      <span class="badge-reserva-state ${r.estado !== 'CANCELADA' ? 'confirmed' : 'cancelled'}">
        <i class="ph-bold ${r.estado !== 'CANCELADA' ? 'ph-check-circle' : 'ph-x-circle'}"></i>
        ${r.estado}
      </span>
    </div>

    <div class="voucher-grid">
      <div>
        <div class="voucher-item-label">Huésped Titular</div>
        <div class="voucher-item-val">${r.huesped || SGH_CLIENTE_STATE.guestName}</div>
      </div>
      <div>
        <div class="voucher-item-label">Habitación Asignada</div>
        <div class="voucher-item-val">${r.suiteNombre} (${r.categoria})</div>
      </div>
      <div>
        <div class="voucher-item-label">Check-in</div>
        <div class="voucher-item-val">${r.checkIn} · 15:00 hs</div>
      </div>
      <div>
        <div class="voucher-item-label">Check-out</div>
        <div class="voucher-item-val">${r.checkOut} · 12:00 hs</div>
      </div>
      <div>
        <div class="voucher-item-label">Estadía</div>
        <div class="voucher-item-val">${r.noches} noche${r.noches > 1 ? 's' : ''} · ${r.huespedes || 2} huésped(es)</div>
      </div>
      <div>
        <div class="voucher-item-label">Importe Total</div>
        <div class="voucher-item-val">$${r.montoTotal.toLocaleString()} USD</div>
      </div>
    </div>

    <div style="font-size:0.8rem; color:var(--text-muted); display:flex; align-items:center; gap:0.45rem;">
      <i class="ph-fill ph-qr-code" style="font-size:1.2rem; color:var(--navy-900);"></i>
      <span>Acceso Digital Habilitado · Método: ${r.metodoPago}</span>
    </div>

    <div class="dialog-actions-row">
      <button type="button" class="btn-dialog-secondary" onclick="document.getElementById('voucher-modal').classList.remove('active')">
        Cerrar
      </button>
      <button type="button" class="btn-dialog-secondary" onclick="window.print()">
        <i class="ph-bold ph-printer"></i>
        <span>Imprimir</span>
      </button>
      <button type="button" class="btn-book-suite" onclick="downloadVoucherPdf('${r.id}')">
        <i class="ph-bold ph-file-pdf"></i>
        <span>Descargar PDF</span>
      </button>
    </div>
  `;

  modal.classList.add('active');
}

function downloadVoucherPdf(reservaId) {
  const r = SGH_CLIENTE_STATE.misReservas.find(item => item.id === reservaId);
  if (!r || !window.SGH_DB || typeof SGH_DB.downloadTextPdf !== 'function') return;

  SGH_DB.downloadTextPdf({
    filename: `Resumen_Reserva_${r.id}.pdf`,
    title: '620 SGH - Resumen Integral de Reserva',
    subtitle: `Comprobante Oficial de Estancia · Referencia ${r.id}`,
    sections: [
      {
        heading: 'Datos de la Reserva',
        items: [
          { label: 'Código Oficial', value: r.id },
          { label: 'Estado', value: r.estado },
          { label: 'Huésped Titular', value: r.huesped || SGH_CLIENTE_STATE.guestName },
          { label: 'Habitación', value: `${r.suiteNombre} (${r.categoria})` }
        ]
      },
      {
        heading: 'Fechas y Estadía',
        items: [
          { label: 'Check-in', value: `${r.checkIn} · 15:00 hs` },
          { label: 'Check-out', value: `${r.checkOut} · 12:00 hs` },
          { label: 'Duración', value: `${r.noches} noche${r.noches > 1 ? 's' : ''}` },
          { label: 'Huéspedes', value: `${r.huespedes || 2} huésped(es)` }
        ]
      },
      {
        heading: 'Liquidación y Acceso',
        items: [
          { label: 'Importe Total', value: `$${r.montoTotal.toLocaleString()} USD` },
          { label: 'Método de Pago', value: r.metodoPago },
          { label: 'Servicios', value: 'Acceso Digital Habilitado · Desayuno gourmet incluido' }
        ]
      }
    ]
  });

  showClientToast(`PDF Resumen_Reserva_${r.id}.pdf descargado correctamente.`, 'success');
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
