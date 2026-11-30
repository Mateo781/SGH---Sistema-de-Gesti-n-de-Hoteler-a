/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | 620 SGH
 * Servidor HTTP & API REST conectado a MySQL (base de datos: sgh_620)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { pool, DB_CONFIG, ensureSchema } = require('./db/pool');

const PORT = Number(process.env.PORT || 8080);
const ROOT_DIR = path.resolve(__dirname);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

const BLOCKED_PREFIXES = ['db/', 'node_modules/', '.git/', '.vscode/', '.agents/'];
const BLOCKED_FILES = new Set(['server.js', 'package.json', 'package-lock.json', '.env', 'sgh_620.sql']);

// =============================================================================
// UTILIDADES GENERALES Y SEGURIDAD
// =============================================================================

function hashSha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function safeHashEqual(a, b) {
  const bufA = Buffer.from(String(a || '').toLowerCase(), 'utf8');
  const bufB = Buffer.from(String(b || '').toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getInitials(nombre) {
  const clean = String(nombre || '')
    .replace(/^(Lic\.|Dra\.|Dr\.|Ing\.|Sr\.|Sra\.|Arq\.|Madame|Conde)\s+/i, '')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'US';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getDefaultDepartment(rol) {
  switch (rol) {
    case 'GERENTE':
      return 'Dirección General & Operaciones';
    case 'LIMPIEZA':
      return 'Housekeeping & Gobernanza';
    case 'MANTENIMIENTO':
      return 'Ingeniería & Mantenimiento';
    case 'CLIENTE':
    default:
      return 'Huésped Registrado';
  }
}

const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function formatDateShort(dateStr) {
  if (!dateStr) return '—';
  const [datePart] = String(dateStr).split(' ');
  const parts = datePart.split('-');
  if (parts.length !== 3) return String(dateStr);
  const [y, m, d] = parts;
  return `${d} ${MONTHS_ES[parseInt(m, 10) - 1] || m} ${y}`;
}

function formatDateTimeHuman(dtStr) {
  if (!dtStr) return 'Sin registro';
  const clean = String(dtStr).replace('T', ' ');
  const [datePart, timePart] = clean.split(' ');
  const dateLabel = formatDateShort(datePart);
  if (!timePart) return dateLabel;
  return `${dateLabel}, ${timePart.slice(0, 5)}`;
}

function formatImagePath(imgUrl) {
  if (!imgUrl) return '../img/suite_penthouse.jpg';
  if (imgUrl.startsWith('/') || imgUrl.startsWith('../') || imgUrl.startsWith('http')) {
    return imgUrl;
  }
  return '../' + imgUrl;
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    nombre: row.nombre,
    email: row.email,
    rol: row.rol,
    departamento: row.departamento,
    estado: row.estado,
    iniciales: row.iniciales,
    ultimoAcceso: row.ultimo_acceso ? formatDateTimeHuman(row.ultimo_acceso) : 'Sin registro',
    ultimoAccesoRaw: row.ultimo_acceso || null
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload demasiado grande'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.headers['x-sgh-token'];
  return customHeader ? String(customHeader).trim() : '';
}

async function getAuthenticatedUser(req) {
  const token = extractToken(req);
  if (!token) return null;

  const [rows] = await pool.query(
    `SELECT u.*
     FROM sesiones s
     INNER JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = ? AND s.expira_en > NOW()
     LIMIT 1`,
    [token]
  );

  if (rows.length === 0) return null;
  const user = rows[0];
  if (user.estado === 'INHABILITADO') {
    await pool.query('DELETE FROM sesiones WHERE token = ?', [token]);
    return null;
  }
  return user;
}

async function requireRole(req, res, allowedRoles = []) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { ok: false, error: 'Sesión no válida o expirada. Inicie sesión nuevamente.' });
    return null;
  }
  if (allowedRoles.length > 0 && !allowedRoles.includes(user.rol)) {
    sendJson(res, 403, { ok: false, error: 'No tiene permisos suficientes para esta operación.' });
    return null;
  }
  return user;
}

function parseChecklistJson(raw) {
  const fallback = {
    higiene: true,
    climatizacion: true,
    seguridad: true,
    amenidades: true,
    mobiliario: true
  };
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

async function nextCode(table, column, prefix, padLength, minBase = 0) {
  const [rows] = await pool.query(`SELECT ${column} AS code FROM ${table}`);
  const re = new RegExp(`^${prefix}(\\d+)$`);
  let maxNum = minBase;
  for (const row of rows) {
    const match = re.exec(row.code || '');
    if (match) {
      maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(padLength, '0')}`;
}

// =============================================================================
// CONTROLADORES DE API (/api/*)
// =============================================================================

async function handleLogin(req, res) {
  const body = await readJsonBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const rememberMe = Boolean(body.rememberMe);

  if (!email || !password) {
    return sendJson(res, 400, { ok: false, error: 'Ingrese su correo electrónico y contraseña.' });
  }

  const [rows] = await pool.query(
    'SELECT * FROM usuarios WHERE LOWER(email) = ? LIMIT 1',
    [email]
  );

  if (rows.length === 0) {
    return sendJson(res, 401, { ok: false, error: 'No existe una cuenta registrada con ese correo electrónico.' });
  }

  const user = rows[0];
  if (user.estado === 'INHABILITADO') {
    return sendJson(res, 403, { ok: false, error: 'Su cuenta se encuentra inhabilitada. Contacte a Gerencia.' });
  }

  const candidateHash = hashSha256(password);
  if (!safeHashEqual(candidateHash, user.password_hash)) {
    return sendJson(res, 401, { ok: false, error: 'Contraseña incorrecta. Verifique sus credenciales.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const ttlHours = rememberMe ? 24 * 30 : 12;

  await pool.query('UPDATE usuarios SET ultimo_acceso = NOW() WHERE id = ?', [user.id]);
  await pool.query(
    `INSERT INTO sesiones (token, usuario_id, recordar, expira_en)
     VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`,
    [token, user.id, rememberMe ? 1 : 0, ttlHours]
  );

  const [updatedRows] = await pool.query('SELECT * FROM usuarios WHERE id = ? LIMIT 1', [user.id]);
  return sendJson(res, 200, {
    ok: true,
    token,
    user: sanitizeUser(updatedRows[0] || user)
  });
}

async function handleGetSession(req, res) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return sendJson(res, 401, { ok: false, error: 'Sesión no válida o expirada.' });
  }
  return sendJson(res, 200, { ok: true, user: sanitizeUser(user) });
}

async function handleLogout(req, res) {
  const token = extractToken(req);
  if (token) {
    await pool.query('DELETE FROM sesiones WHERE token = ?', [token]);
  }
  return sendJson(res, 200, { ok: true });
}

async function handleRegister(req, res) {
  const body = await readJsonBody(req);
  const nombre = String(body.nombre || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  // Toda cuenta auto-registrada inicia siempre con rol CLIENTE;
  // Gerencia asigna otro rol si corresponde a un trabajador.
  const rol = 'CLIENTE';

  if (!nombre || nombre.length < 3) {
    return sendJson(res, 400, { ok: false, error: 'Ingrese su nombre y apellido completo.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(res, 400, { ok: false, error: 'Ingrese un correo electrónico válido.' });
  }
  if (password.length < 8) {
    return sendJson(res, 400, { ok: false, error: 'La contraseña debe tener al menos 8 caracteres.' });
  }

  const [existing] = await pool.query('SELECT id FROM usuarios WHERE LOWER(email) = ? LIMIT 1', [email]);
  if (existing.length > 0) {
    return sendJson(res, 409, { ok: false, error: 'Ya existe una cuenta registrada con este correo electrónico.' });
  }

  const id = await nextCode('usuarios', 'id', 'USR-', 3, 0);
  const passwordHash = hashSha256(password);
  const departamento = getDefaultDepartment(rol);
  const iniciales = getInitials(nombre);

  await pool.query(
    `INSERT INTO usuarios (id, nombre, email, password_hash, rol, departamento, estado, iniciales)
     VALUES (?, ?, ?, ?, ?, ?, 'ACTIVO', ?)`,
    [id, nombre, email, passwordHash, rol, departamento, iniciales]
  );

  const [created] = await pool.query('SELECT * FROM usuarios WHERE id = ? LIMIT 1', [id]);
  return sendJson(res, 201, { ok: true, user: sanitizeUser(created[0]) });
}

async function handlePasswordReset(req, res) {
  const body = await readJsonBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  if (!email) {
    return sendJson(res, 400, { ok: false, error: 'Ingrese un correo válido.' });
  }
  const [rows] = await pool.query('SELECT email, estado FROM usuarios WHERE LOWER(email) = ? LIMIT 1', [email]);
  if (rows.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'No encontramos ninguna cuenta asociada a ese correo.' });
  }
  if (rows[0].estado === 'INHABILITADO') {
    return sendJson(res, 403, { ok: false, error: 'La cuenta está inhabilitada. Contacte a Gerencia.' });
  }
  return sendJson(res, 200, { ok: true, email: rows[0].email });
}

async function handleGetUsuarios(req, res) {
  const actor = await requireRole(req, res, ['GERENTE']);
  if (!actor) return;

  const [rows] = await pool.query('SELECT * FROM usuarios ORDER BY id ASC');
  return sendJson(res, 200, { ok: true, usuarios: rows.map(sanitizeUser) });
}

async function handlePatchUsuario(req, res, userId) {
  const actor = await requireRole(req, res, ['GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const [rows] = await pool.query('SELECT * FROM usuarios WHERE id = ? LIMIT 1', [userId]);
  if (rows.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'Usuario no encontrado.' });
  }

  const current = rows[0];
  const validRoles = ['GERENTE', 'CLIENTE', 'LIMPIEZA', 'MANTENIMIENTO'];
  const validStates = ['ACTIVO', 'INHABILITADO'];

  const nextRol = body.rol && validRoles.includes(body.rol) ? body.rol : current.rol;
  const requestedDept = body.departamento !== undefined ? String(body.departamento).trim() : '';
  let nextDept = requestedDept || current.departamento;
  if (nextRol !== current.rol && (!requestedDept || requestedDept === getDefaultDepartment(current.rol))) {
    nextDept = getDefaultDepartment(nextRol);
  }
  const nextEstado = body.estado && validStates.includes(body.estado) ? body.estado : current.estado;

  await pool.query(
    'UPDATE usuarios SET rol = ?, departamento = ?, estado = ? WHERE id = ?',
    [nextRol, nextDept, nextEstado, userId]
  );

  if (nextEstado === 'INHABILITADO') {
    await pool.query('DELETE FROM sesiones WHERE usuario_id = ?', [userId]);
  }

  const [updated] = await pool.query('SELECT * FROM usuarios WHERE id = ? LIMIT 1', [userId]);
  return sendJson(res, 200, { ok: true, user: sanitizeUser(updated[0]) });
}

async function handleGetHabitaciones(req, res) {
  const actor = await requireRole(req, res, ['GERENTE', 'CLIENTE', 'LIMPIEZA', 'MANTENIMIENTO']);
  if (!actor) return;

  const urlObj = new URL(req.url, 'http://localhost');
  const filterCheckIn = String(urlObj.searchParams.get('checkIn') || '').trim();
  const filterCheckOut = String(urlObj.searchParams.get('checkOut') || '').trim();
  const hasDateFilter = Boolean(filterCheckIn && filterCheckOut && filterCheckOut > filterCheckIn);

  const [rooms] = await pool.query('SELECT * FROM habitaciones ORDER BY CAST(numero AS UNSIGNED) DESC');
  const [audits] = await pool.query('SELECT * FROM auditorias_suites ORDER BY fecha_auditoria DESC, id DESC');
  const [activeReservas] = await pool.query(
    `SELECT id, habitacion_id, huesped_nombre, check_in, check_out, estado
     FROM reservas
     WHERE estado <> 'CANCELADA'
     ORDER BY check_in ASC`
  );
  const [openIncidents] = await pool.query(
    `SELECT id, habitacion_id, ubicacion_codigo, titulo, prioridad, estado
     FROM incidencias_mantenimiento
     WHERE estado <> 'RESUELTO' AND habitacion_id IS NOT NULL`
  );

  const auditsByRoom = new Map();
  for (const a of audits) {
    if (!auditsByRoom.has(a.habitacion_id)) auditsByRoom.set(a.habitacion_id, []);
    auditsByRoom.get(a.habitacion_id).push({
      fecha: formatDateTimeHuman(a.fecha_auditoria),
      auditor: a.auditor_nombre,
      estado: a.estado,
      puntaje: Number(a.puntaje),
      nota: a.notas || ''
    });
  }

  const latestAuditByRoom = new Map();
  for (const a of audits) {
    if (!latestAuditByRoom.has(a.habitacion_id)) latestAuditByRoom.set(a.habitacion_id, a);
  }

  const reservaByRoom = new Map();
  const reservasFechasByRoom = new Map();
  for (const r of activeReservas) {
    if (!reservasFechasByRoom.has(r.habitacion_id)) reservasFechasByRoom.set(r.habitacion_id, []);
    reservasFechasByRoom.get(r.habitacion_id).push({
      checkIn: String(r.check_in).slice(0, 10),
      checkOut: String(r.check_out).slice(0, 10),
      estado: r.estado
    });
    if (!reservaByRoom.has(r.habitacion_id)) {
      reservaByRoom.set(r.habitacion_id, {
        id: r.id,
        huesped: r.huesped_nombre,
        checkIn: formatDateShort(r.check_in),
        checkOut: formatDateShort(r.check_out),
        estado: r.estado
      });
    }
  }

  const incidentsByRoom = new Map();
  for (const inc of openIncidents) {
    if (!incidentsByRoom.has(inc.habitacion_id)) incidentsByRoom.set(inc.habitacion_id, []);
    incidentsByRoom.get(inc.habitacion_id).push({
      id: inc.id,
      habitacion: inc.ubicacion_codigo,
      titulo: inc.titulo,
      prioridad: inc.prioridad,
      estado: inc.estado
    });
  }

  const habitaciones = rooms.map(r => {
    const latest = latestAuditByRoom.get(r.id);
    const historial = auditsByRoom.get(r.id) || [];
    const reservasFechas = reservasFechasByRoom.get(r.id) || [];
    const hasOverlap = hasDateFilter && reservasFechas.some(
      rf => rf.checkIn < filterCheckOut && rf.checkOut > filterCheckIn
    );
    const disponibleEnFechas = r.estado !== 'MANTENIMIENTO' && !hasOverlap;
    const defaultChecklist = {
      higiene: r.limpieza_estado === 'LIMPIA',
      climatizacion: r.estado !== 'MANTENIMIENTO',
      seguridad: true,
      amenidades: true,
      mobiliario: true
    };
    return {
      id: r.id,
      numero: r.numero,
      piso: Number(r.piso || Math.max(1, Math.floor(parseInt(r.numero, 10) / 100))),
      nombre: r.nombre,
      categoria: r.categoria,
      precioNoche: Number(r.precio_noche),
      capacidad: Number(r.capacidad),
      superficie: `${r.superficie_m2} m²`,
      superficieM2: Number(r.superficie_m2),
      cama: r.cama,
      vista: r.vista,
      descripcion: r.descripcion,
      imagen: formatImagePath(r.imagen_url),
      badge: r.badge || 'Suite Exclusiva',
      estado: r.estado,
      disponible: r.estado !== 'MANTENIMIENTO',
      disponibleEnFechas,
      reservasFechas,
      limpiezaEstado: r.limpieza_estado || 'LIMPIA',
      limpiezaPrioridad: r.limpieza_prioridad || 'NORMAL',
      limpiezaOcupacion: r.limpieza_ocupacion || (r.estado === 'OCUPADA' ? 'Huésped en estadía' : 'Disponible'),
      limpiezaNota: r.limpieza_nota || '',
      activeReserva: reservaByRoom.get(r.id) || null,
      openIncidents: incidentsByRoom.get(r.id) || [],
      audit: latest
        ? {
            estado: latest.estado,
            puntaje: Number(latest.puntaje),
            precioNoche: Number(latest.precio_noche || r.precio_noche),
            checklist: parseChecklistJson(latest.checklist_json),
            ultimaAuditoria: formatDateTimeHuman(latest.fecha_auditoria),
            auditor: latest.auditor_nombre,
            notas: latest.notas || '',
            historial
          }
        : {
            estado: 'PENDIENTE',
            puntaje: 80,
            precioNoche: Number(r.precio_noche),
            checklist: defaultChecklist,
            ultimaAuditoria: 'Sin auditoría previa',
            auditor: 'Pendiente de revisión',
            notas: 'Suite pendiente de primera inspección gerencial.',
            historial: []
          }
    };
  });

  return sendJson(res, 200, { ok: true, habitaciones });
}

async function handlePatchLimpieza(req, res, roomId) {
  const actor = await requireRole(req, res, ['LIMPIEZA', 'GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const [rooms] = await pool.query('SELECT * FROM habitaciones WHERE id = ? LIMIT 1', [roomId]);
  if (rooms.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'Habitación no encontrada.' });
  }
  const room = rooms[0];

  const validStates = ['PENDIENTE', 'EN_LIMPIEZA', 'LIMPIA', 'NO_MOLESTAR'];
  const nextLimpiezaEstado = validStates.includes(body.estado) ? body.estado : room.limpieza_estado;
  const nextNota = body.nota !== undefined ? String(body.nota).trim() : room.limpieza_nota;
  const nextPrioridad = ['URGENTE', 'ALTA', 'NORMAL'].includes(body.prioridad)
    ? body.prioridad
    : (nextLimpiezaEstado === 'LIMPIA' ? 'NORMAL' : room.limpieza_prioridad);

  let nextRoomEstado = room.estado;
  if (room.estado !== 'OCUPADA' && room.estado !== 'MANTENIMIENTO') {
    if (nextLimpiezaEstado === 'LIMPIA') nextRoomEstado = 'DISPONIBLE';
    else if (nextLimpiezaEstado === 'EN_LIMPIEZA' || nextLimpiezaEstado === 'PENDIENTE') nextRoomEstado = 'LIMPIEZA';
  }

  await pool.query(
    `UPDATE habitaciones
     SET limpieza_estado = ?, limpieza_prioridad = ?, limpieza_nota = ?, estado = ?
     WHERE id = ?`,
    [nextLimpiezaEstado, nextPrioridad, nextNota, nextRoomEstado, roomId]
  );

  if (body.logEvento) {
    await pool.query(
      `INSERT INTO limpieza_bitacora (habitacion_id, ubicacion, evento, detalle, responsable_id, responsable_nombre)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [roomId, `Suite ${room.numero}`, String(body.logEvento), String(body.logDetalle || nextNota || ''), actor.id, actor.nombre]
    );
  }

  return sendJson(res, 200, { ok: true });
}

async function handleGetLimpiezaBitacora(req, res) {
  const actor = await requireRole(req, res, ['LIMPIEZA', 'GERENTE']);
  if (!actor) return;

  const [rows] = await pool.query(
    'SELECT * FROM limpieza_bitacora ORDER BY fecha_evento DESC, id DESC LIMIT 50'
  );
  const logs = rows.map(row => ({
    id: row.id,
    habitacionId: row.habitacion_id,
    hora: formatDateTimeHuman(row.fecha_evento),
    habitacion: row.ubicacion,
    evento: row.evento,
    detalle: row.detalle || '',
    responsable: row.responsable_nombre
  }));
  return sendJson(res, 200, { ok: true, logs });
}

async function handlePostAuditoriaSuite(req, res, roomId) {
  const actor = await requireRole(req, res, ['GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const [rooms] = await pool.query('SELECT * FROM habitaciones WHERE id = ? LIMIT 1', [roomId]);
  if (rooms.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'Suite no encontrada.' });
  }
  const room = rooms[0];

  const validVerdicts = ['APROBADA', 'PENDIENTE', 'OBSERVADA', 'BLOQUEADA'];
  const estado = validVerdicts.includes(body.estado) ? body.estado : 'APROBADA';
  const checklist = parseChecklistJson(body.checklist);
  const criteriaKeys = ['higiene', 'climatizacion', 'seguridad', 'amenidades', 'mobiliario'];
  const checkedCount = criteriaKeys.filter(k => Boolean(checklist[k])).length;
  const puntaje = Math.round((checkedCount / criteriaKeys.length) * 100);
  const precioNoche = Number(body.precioNoche) > 0 ? Number(body.precioNoche) : Number(room.precio_noche);
  const notas = String(body.notas || '').trim();
  const sendCleaning = Boolean(body.sendCleaning);
  const sendMaintenance = Boolean(body.sendMaintenance);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    let nextRoomEstado = room.estado;
    if (estado === 'BLOQUEADA') {
      nextRoomEstado = 'MANTENIMIENTO';
    } else if (estado === 'APROBADA' && room.estado === 'MANTENIMIENTO') {
      nextRoomEstado = 'DISPONIBLE';
    }

    await conn.query(
      'UPDATE habitaciones SET precio_noche = ?, estado = ? WHERE id = ?',
      [precioNoche, nextRoomEstado, roomId]
    );

    await conn.query(
      `INSERT INTO auditorias_suites (habitacion_id, estado, puntaje, precio_noche, checklist_json, auditor_id, auditor_nombre, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [roomId, estado, puntaje, precioNoche, JSON.stringify(checklist), actor.id, actor.nombre, notas]
    );

    if (sendCleaning) {
      const hkNote = `Auditoría Gerencial (${actor.nombre}): ${notas}`;
      await conn.query(
        `UPDATE habitaciones
         SET limpieza_estado = 'PENDIENTE', limpieza_prioridad = 'URGENTE', limpieza_nota = ?
         WHERE id = ?`,
        [hkNote.slice(0, 255), roomId]
      );
      await conn.query(
        `INSERT INTO limpieza_bitacora (habitacion_id, ubicacion, evento, detalle, responsable_id, responsable_nombre)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [roomId, `Suite ${room.numero}`, 'Repaso Solicitado por Auditoría Gerencial', notas, actor.id, actor.nombre]
      );
    }

    if (sendMaintenance) {
      const incId = await nextCode('incidencias_mantenimiento', 'id', 'INC-', 4, 2100);
      await conn.query(
        `INSERT INTO incidencias_mantenimiento
           (id, habitacion_id, ubicacion_codigo, area, titulo, descripcion, prioridad, reportado_por, reportado_por_id, estado, repuestos_estimados)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?)`,
        [
          incId,
          roomId,
          room.numero,
          `Suite ${room.numero} - ${room.nombre}`,
          `Hallazgo en Auditoría Gerencial (Suite ${room.numero})`,
          notas || 'Revisión técnica solicitada tras auditoría de gerencia.',
          estado === 'BLOQUEADA' ? 'URGENTE' : 'ALTA',
          `Gerencia (${actor.nombre})`,
          actor.id,
          'Por diagnosticar en sitio'
        ]
      );
    }

    await conn.commit();
    return sendJson(res, 201, { ok: true, puntaje, estado });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handleGetReservas(req, res) {
  const actor = await requireRole(req, res, ['GERENTE', 'CLIENTE']);
  if (!actor) return;

  const isManager = actor.rol === 'GERENTE';
  const whereClause = isManager ? '' : 'WHERE (r.usuario_id = ? OR LOWER(r.huesped_email) = LOWER(?))';
  const params = isManager ? [] : [actor.id, actor.email];

  const [rows] = await pool.query(
    `SELECT r.*, h.numero AS hab_numero, h.nombre AS hab_nombre, h.categoria AS hab_categoria, h.imagen_url AS hab_imagen
     FROM reservas r
     INNER JOIN habitaciones h ON h.id = r.habitacion_id
     ${whereClause}
     ORDER BY r.creado_en DESC, r.id DESC`,
    params
  );

  const ids = rows.map(r => r.id);
  const auditMap = new Map();
  if (ids.length > 0) {
    const [logs] = await pool.query(
      `SELECT a.*, u.nombre AS responsable_nombre
       FROM auditoria_reservas a
       LEFT JOIN usuarios u ON u.id = a.usuario_responsable_id
       WHERE a.reserva_id IN (?)
       ORDER BY a.fecha_evento ASC, a.id ASC`,
      [ids]
    );
    for (const l of logs) {
      if (!auditMap.has(l.reserva_id)) auditMap.set(l.reserva_id, []);
      auditMap.get(l.reserva_id).push({
        fecha: formatDateTimeHuman(l.fecha_evento),
        accion: l.accion,
        responsable: l.responsable_nombre || null
      });
    }
  }

  const reservas = rows.map(r => ({
    id: r.id,
    usuarioId: r.usuario_id,
    huesped: r.huesped_nombre,
    email: r.huesped_email,
    telefono: r.huesped_telefono || 'No registrado',
    habitacionId: r.habitacion_id,
    habitacionNumero: r.hab_numero,
    suiteNombre: r.hab_nombre,
    habitacion: `${r.hab_numero} - ${r.hab_nombre}`,
    categoria: r.hab_categoria,
    imagen: formatImagePath(r.hab_imagen),
    checkIn: formatDateShort(r.check_in),
    checkInRaw: r.check_in,
    checkOut: formatDateShort(r.check_out),
    checkOutRaw: r.check_out,
    noches: Number(r.noches),
    huespedes: Number(r.huespedes),
    monto: Number(r.monto_total),
    montoTotal: Number(r.monto_total),
    estado: r.estado,
    estadoPago: r.estado_pago,
    metodoPago: r.metodo_pago,
    fechaReserva: formatDateTimeHuman(r.creado_en),
    auditLog: auditMap.get(r.id) || []
  }));

  return sendJson(res, 200, { ok: true, reservas });
}

async function handleCreateReserva(req, res) {
  const actor = await requireRole(req, res, ['CLIENTE', 'GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const habitacionId = String(body.habitacionId || '').trim();
  const checkIn = String(body.checkIn || '').trim();
  const checkOut = String(body.checkOut || '').trim();
  const huespedes = Math.max(1, parseInt(body.huespedes, 10) || 2);
  const metodoPago = String(body.metodoPago || 'Visa Signature Platinum •••• 4920').trim();
  const telefono = body.telefono ? String(body.telefono).trim() : null;

  if (!habitacionId || !checkIn || !checkOut) {
    return sendJson(res, 400, { ok: false, error: 'Complete la suite y las fechas de check-in y check-out.' });
  }

  const d1 = new Date(checkIn);
  const d2 = new Date(checkOut);
  const diffDays = Math.ceil((d2 - d1) / (1000 * 60 * 60 * 24));
  if (isNaN(diffDays) || diffDays <= 0) {
    return sendJson(res, 400, { ok: false, error: 'La fecha de Check-out debe ser posterior al Check-in.' });
  }

  const [rooms] = await pool.query('SELECT * FROM habitaciones WHERE id = ? LIMIT 1', [habitacionId]);
  if (rooms.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'La suite seleccionada no existe.' });
  }
  const room = rooms[0];
  if (room.estado === 'MANTENIMIENTO') {
    return sendJson(res, 409, { ok: false, error: 'Esta suite se encuentra en mantenimiento técnico.' });
  }
  if (huespedes > Number(room.capacidad)) {
    return sendJson(res, 400, {
      ok: false,
      error: `La suite seleccionada admite hasta ${room.capacidad} huéspedes.`
    });
  }

  const [overlapping] = await pool.query(
    `SELECT id FROM reservas
     WHERE habitacion_id = ? AND estado <> 'CANCELADA'
       AND check_in < ? AND check_out > ?
     LIMIT 1`,
    [habitacionId, checkOut, checkIn]
  );
  if (overlapping.length > 0) {
    return sendJson(res, 409, {
      ok: false,
      error: 'La suite ya cuenta con una reserva activa para las fechas seleccionadas.'
    });
  }

  const subtotal = Number(room.precio_noche) * diffDays;
  const serviceFee = Math.round(subtotal * 0.10);
  const taxes = Math.round(subtotal * 0.08);
  const montoTotal = subtotal + serviceFee + taxes;

  const reservaId = await nextCode('reservas', 'id', 'RES-', 4, 8925);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO reservas
         (id, usuario_id, huesped_nombre, huesped_email, huesped_telefono, habitacion_id, check_in, check_out, noches, huespedes, monto_total, estado, estado_pago, metodo_pago)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMADA', 'PAGADO', ?)`,
      [reservaId, actor.id, actor.nombre, actor.email, telefono, habitacionId, checkIn, checkOut, diffDays, huespedes, montoTotal, metodoPago]
    );

    await conn.query(
      `INSERT INTO auditoria_reservas (reserva_id, fecha_evento, accion, usuario_responsable_id)
       VALUES (?, NOW(), ?, ?), (?, NOW(), ?, ?)`,
      [
        reservaId,
        'Reserva creada vía Portal Cliente',
        actor.id,
        reservaId,
        `Pago verificado satisfactoriamente ($${montoTotal.toLocaleString('en-US')}.00)`,
        actor.id
      ]
    );

    await conn.commit();
    return sendJson(res, 201, {
      ok: true,
      reservaId,
      montoTotal,
      noches: diffDays
    });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handleCancelReserva(req, res, reservaId) {
  const actor = await requireRole(req, res, ['CLIENTE', 'GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const [rows] = await pool.query('SELECT * FROM reservas WHERE id = ? LIMIT 1', [reservaId]);
  if (rows.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'Reserva no encontrada.' });
  }

  const reserva = rows[0];
  const isOwner =
    reserva.usuario_id === actor.id ||
    String(reserva.huesped_email || '').toLowerCase() === actor.email.toLowerCase();
  if (actor.rol !== 'GERENTE' && !isOwner) {
    return sendJson(res, 403, { ok: false, error: 'No tiene permisos para cancelar esta reserva.' });
  }

  const motivo = String(body.motivo || 'Solicitud del huésped').trim();
  const notas = String(body.notas || '').trim();
  const isRefund = body.reembolso !== undefined ? Boolean(body.reembolso) : true;
  const nextEstadoPago = isRefund ? 'REEMBOLSADO' : reserva.estado_pago;

  const auditMsg = actor.rol === 'GERENTE'
    ? `Cancelación manual efectuada por Gerencia. Motivo: ${motivo}. Detalle: ${notas || 'Sin observaciones'} (Reembolso 100%: ${isRefund ? 'SÍ' : 'NO'})`
    : 'Cancelación solicitada por el huésped vía Portal Cliente (Reembolso 100% aplicado)';

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      "UPDATE reservas SET estado = 'CANCELADA', estado_pago = ? WHERE id = ?",
      [nextEstadoPago, reservaId]
    );

    await conn.query(
      'INSERT INTO auditoria_reservas (reserva_id, fecha_evento, accion, usuario_responsable_id) VALUES (?, NOW(), ?, ?)',
      [reservaId, auditMsg, actor.id]
    );

    await conn.commit();
    return sendJson(res, 200, { ok: true, estado: 'CANCELADA', estadoPago: nextEstadoPago });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handleGetReportes(req, res) {
  const actor = await requireRole(req, res, ['GERENTE']);
  if (!actor) return;

  const [rows] = await pool.query(
    `SELECT r.*, u.nombre AS autor_nombre, u.rol AS autor_rol
     FROM reportes_gerencia r
     INNER JOIN usuarios u ON u.id = r.generado_por_id
     ORDER BY r.fecha_emision DESC`
  );

  const reportes = rows.map(r => ({
    id: r.id,
    titulo: r.titulo,
    categoria: r.categoria,
    fecha: formatDateTimeHuman(r.fecha_emision),
    generadoPor: `${r.autor_nombre} (${r.autor_rol === 'GERENTE' ? 'Gerente' : r.autor_rol})`,
    destinatarios: r.destinatarios,
    estadoEnvio: r.estado_envio,
    resumen: r.resumen || ''
  }));

  return sendJson(res, 200, { ok: true, reportes });
}

async function handleCreateReporte(req, res) {
  const actor = await requireRole(req, res, ['GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const titulo = String(body.titulo || '').trim();
  const categoria = String(body.categoria || 'Ocupación & Reservas').trim();
  const destinatarios = String(body.destinatarios || 'directorio@620sgh.com').trim();
  const resumen = String(body.resumen || 'Informe de control gerencial generado con éxito.').trim();

  if (!titulo) {
    return sendJson(res, 400, { ok: false, error: 'El título del reporte es obligatorio.' });
  }

  const year = new Date().getFullYear();
  const newId = await nextCode('reportes_gerencia', 'id', `REP-${year}-`, 3, 104);

  await pool.query(
    `INSERT INTO reportes_gerencia
       (id, titulo, categoria, fecha_emision, generado_por_id, destinatarios, estado_envio, resumen)
     VALUES (?, ?, ?, NOW(), ?, ?, 'ENVIADO', ?)`,
    [newId, titulo, categoria, actor.id, destinatarios, resumen]
  );

  return sendJson(res, 201, { ok: true, id: newId });
}

async function handleGetIncidencias(req, res) {
  const actor = await requireRole(req, res, ['MANTENIMIENTO', 'LIMPIEZA', 'GERENTE']);
  if (!actor) return;

  const [rows] = await pool.query(
    'SELECT * FROM incidencias_mantenimiento ORDER BY fecha_reporte DESC, id DESC'
  );

  const incidencias = rows.map(i => ({
    id: i.id,
    habitacionId: i.habitacion_id,
    habitacion: i.ubicacion_codigo,
    area: i.area,
    titulo: i.titulo,
    descripcion: i.descripcion,
    prioridad: i.prioridad,
    reportadoPor: i.reportado_por,
    tiempo: formatDateTimeHuman(i.fecha_reporte),
    fechaReporte: i.fecha_reporte,
    estado: i.estado,
    repuestosEstimados: i.repuestos_estimados || 'Por determinar'
  }));

  return sendJson(res, 200, { ok: true, incidencias });
}

async function handleCreateIncidencia(req, res) {
  const actor = await requireRole(req, res, ['LIMPIEZA', 'MANTENIMIENTO', 'GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const titulo = String(body.titulo || '').trim();
  const descripcion = String(body.descripcion || '').trim();
  const validPriorities = ['URGENTE', 'ALTA', 'MEDIA', 'BAJA'];
  const prioridad = validPriorities.includes(body.prioridad) ? body.prioridad : 'MEDIA';
  const repuestos = String(body.repuestosEstimados || 'Pendiente de diagnóstico técnico').trim();

  if (!titulo || !descripcion) {
    return sendJson(res, 400, { ok: false, error: 'Complete el título y la descripción de la avería.' });
  }

  let habitacionId = body.habitacionId ? String(body.habitacionId).trim() : null;
  let ubicacionCodigo = String(body.ubicacionCodigo || '').trim();
  let area = String(body.area || '').trim();

  if (habitacionId && habitacionId !== 'AREA_COMUN') {
    const [rooms] = await pool.query(
      'SELECT id, numero, nombre FROM habitaciones WHERE id = ? OR numero = ? LIMIT 1',
      [habitacionId, habitacionId]
    );
    if (rooms.length > 0) {
      habitacionId = rooms[0].id;
      ubicacionCodigo = rooms[0].numero;
      if (!area) area = `Habitacion ${rooms[0].numero} - ${rooms[0].nombre}`;
    } else {
      habitacionId = null;
    }
  } else {
    habitacionId = null;
    if (!ubicacionCodigo) ubicacionCodigo = 'GRAL';
    if (!area) area = 'Áreas Comunes / Infraestructura';
  }

  if (!ubicacionCodigo) {
    const digits = area.replace(/\D/g, '');
    ubicacionCodigo = digits || area.substring(0, 8).toUpperCase() || 'GRAL';
  }

  const reportadoPor = actor.rol === 'LIMPIEZA'
    ? `Personal Limpieza (${actor.nombre})`
    : actor.rol === 'MANTENIMIENTO'
      ? `Inspección de Guardia (${actor.nombre})`
      : `Gerencia (${actor.nombre})`;

  const incId = await nextCode('incidencias_mantenimiento', 'id', 'INC-', 4, 2045);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO incidencias_mantenimiento
         (id, habitacion_id, ubicacion_codigo, area, titulo, descripcion, prioridad, reportado_por, reportado_por_id, estado, repuestos_estimados)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?)`,
      [incId, habitacionId, ubicacionCodigo, area, titulo, descripcion, prioridad, reportadoPor, actor.id, repuestos]
    );

    if (actor.rol === 'LIMPIEZA') {
      await conn.query(
        `INSERT INTO limpieza_bitacora (habitacion_id, ubicacion, evento, detalle, responsable_id, responsable_nombre)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          habitacionId,
          habitacionId ? `Habitacion ${ubicacionCodigo}` : 'Área Común',
          `Avería Reportada (${incId})`,
          `[${prioridad}] ${titulo}`,
          actor.id,
          actor.nombre
        ]
      );
    }

    await conn.commit();
    return sendJson(res, 201, { ok: true, id: incId });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handlePatchIncidencia(req, res, incId) {
  const actor = await requireRole(req, res, ['MANTENIMIENTO', 'GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const [rows] = await pool.query('SELECT * FROM incidencias_mantenimiento WHERE id = ? LIMIT 1', [incId]);
  if (rows.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'Incidencia no encontrada.' });
  }

  const inc = rows[0];
  const validStates = ['PENDIENTE', 'EN_CURSO', 'RESUELTO', 'POSPUESTO'];
  const nextEstado = validStates.includes(body.estado) ? body.estado : inc.estado;
  let nextDesc = inc.descripcion;
  if (body.motivoPosposicion) {
    nextDesc += ` [POSPUESTO: ${String(body.motivoPosposicion).trim()}]`;
  }

  await pool.query(
    'UPDATE incidencias_mantenimiento SET estado = ?, descripcion = ? WHERE id = ?',
    [nextEstado, nextDesc, incId]
  );

  return sendJson(res, 200, { ok: true, estado: nextEstado });
}

async function handleResolverIncidencia(req, res, incId) {
  const actor = await requireRole(req, res, ['MANTENIMIENTO', 'GERENTE']);
  if (!actor) return;

  const body = await readJsonBody(req);
  const [rows] = await pool.query('SELECT * FROM incidencias_mantenimiento WHERE id = ? LIMIT 1', [incId]);
  if (rows.length === 0) {
    return sendJson(res, 404, { ok: false, error: 'Incidencia no encontrada.' });
  }
  const inc = rows[0];

  const diagnostico = String(body.diagnostico || '').trim() || 'Falla corregida satisfactoriamente según normativa de ingeniería SGH.';
  const acciones = String(body.accionesCorrectivas || '').trim() || 'Ajuste de componentes mecánicos y verificación de parámetros de confort.';
  const repuestos = String(body.repuestosUtilizados || inc.repuestos_estimados || 'Insumos varios de almacén').trim();
  const horas = Math.max(0.1, Number(body.horasEmpleadas) || 1.0);
  const costo = body.costoUsd !== undefined && body.costoUsd !== '' ? Number(body.costoUsd) : Math.round(horas * 65);
  const habilitada = body.habitacionHabilitada !== undefined ? Boolean(body.habitacionHabilitada) : true;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.query("UPDATE incidencias_mantenimiento SET estado = 'RESUELTO' WHERE id = ?", [incId]);

    await conn.query(
      `INSERT INTO informes_mantenimiento
         (incidencia_id, tecnico_id, reparado_por_nombre, diagnostico, acciones_correctivas, repuestos_utilizados, costo_usd, horas_empleadas, habitacion_habilitada)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [incId, actor.id, actor.nombre, diagnostico, acciones, repuestos, costo, horas, habilitada ? 1 : 0]
    );

    if (habilitada && inc.habitacion_id) {
      await conn.query(
        "UPDATE habitaciones SET estado = 'DISPONIBLE' WHERE id = ? AND estado = 'MANTENIMIENTO'",
        [inc.habitacion_id]
      );
    }

    await conn.commit();
    return sendJson(res, 200, { ok: true, id: incId, estado: 'RESUELTO' });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handleGetInformesMantenimiento(req, res) {
  const actor = await requireRole(req, res, ['MANTENIMIENTO', 'GERENTE']);
  if (!actor) return;

  const [rows] = await pool.query(
    `SELECT inf.*, inc.area, inc.titulo
     FROM informes_mantenimiento inf
     INNER JOIN incidencias_mantenimiento inc ON inc.id = inf.incidencia_id
     ORDER BY inf.fecha_resolucion DESC, inf.id DESC`
  );

  const historial = rows.map(h => ({
    id: h.incidencia_id,
    informeId: h.id,
    habitacion: h.area,
    titulo: h.titulo,
    diagnostico: h.acciones_correctivas ? `${h.diagnostico} - Acciones: ${h.acciones_correctivas}` : h.diagnostico,
    reparadoPor: h.reparado_por_nombre,
    fecha: formatDateTimeHuman(h.fecha_resolucion),
    repuestos: h.repuestos_utilizados || '—',
    costoUsd: Number(h.costo_usd),
    costo: `$${Number(h.costo_usd).toFixed(0)} USD`,
    horasEmpleadas: Number(h.horas_empleadas),
    horas: `${Number(h.horas_empleadas)} hs`,
    habitacionHabilitada: Boolean(h.habitacion_habilitada)
  }));

  return sendJson(res, 200, { ok: true, historial });
}

// =============================================================================
// ENRUTADOR PRINCIPAL Y SERVIDOR DE ARCHIVOS ESTÁTICOS
// =============================================================================

async function routeApi(req, res, pathname) {
  const method = req.method.toUpperCase();

  if (pathname === '/api/health' && method === 'GET') {
    await pool.query('SELECT 1');
    return sendJson(res, 200, { ok: true, database: DB_CONFIG.database });
  }

  // Autenticación
  if (pathname === '/api/auth/login' && method === 'POST') return handleLogin(req, res);
  if (pathname === '/api/auth/session' && method === 'GET') return handleGetSession(req, res);
  if (pathname === '/api/auth/logout' && method === 'POST') return handleLogout(req, res);
  if (pathname === '/api/auth/register' && method === 'POST') return handleRegister(req, res);
  if (pathname === '/api/auth/password-reset' && method === 'POST') return handlePasswordReset(req, res);

  // Usuarios
  if (pathname === '/api/usuarios' && method === 'GET') return handleGetUsuarios(req, res);
  const userMatch = /^\/api\/usuarios\/([^/]+)$/.exec(pathname);
  if (userMatch && method === 'PATCH') return handlePatchUsuario(req, res, decodeURIComponent(userMatch[1]));

  // Habitaciones / Suites / Limpieza / Auditorías
  if (pathname === '/api/habitaciones' && method === 'GET') return handleGetHabitaciones(req, res);
  const limpiezaMatch = /^\/api\/habitaciones\/([^/]+)\/limpieza$/.exec(pathname);
  if (limpiezaMatch && method === 'PATCH') return handlePatchLimpieza(req, res, decodeURIComponent(limpiezaMatch[1]));
  const auditSuiteMatch = /^\/api\/habitaciones\/([^/]+)\/auditoria$/.exec(pathname);
  if (auditSuiteMatch && method === 'POST') return handlePostAuditoriaSuite(req, res, decodeURIComponent(auditSuiteMatch[1]));
  if (pathname === '/api/limpieza/bitacora' && method === 'GET') return handleGetLimpiezaBitacora(req, res);

  // Reservas
  if (pathname === '/api/reservas' && method === 'GET') return handleGetReservas(req, res);
  if (pathname === '/api/reservas' && method === 'POST') return handleCreateReserva(req, res);
  const cancelResMatch = /^\/api\/reservas\/([^/]+)\/cancelar$/.exec(pathname);
  if (cancelResMatch && method === 'POST') return handleCancelReserva(req, res, decodeURIComponent(cancelResMatch[1]));

  // Reportes Gerencia
  if (pathname === '/api/reportes' && method === 'GET') return handleGetReportes(req, res);
  if (pathname === '/api/reportes' && method === 'POST') return handleCreateReporte(req, res);

  // Incidencias & Informes de Mantenimiento
  if (pathname === '/api/incidencias' && method === 'GET') return handleGetIncidencias(req, res);
  if (pathname === '/api/incidencias' && method === 'POST') return handleCreateIncidencia(req, res);
  const incPatchMatch = /^\/api\/incidencias\/([^/]+)$/.exec(pathname);
  if (incPatchMatch && method === 'PATCH') return handlePatchIncidencia(req, res, decodeURIComponent(incPatchMatch[1]));
  const incResolveMatch = /^\/api\/incidencias\/([^/]+)\/resolver$/.exec(pathname);
  if (incResolveMatch && method === 'POST') return handleResolverIncidencia(req, res, decodeURIComponent(incResolveMatch[1]));
  if (pathname === '/api/informes-mantenimiento' && method === 'GET') return handleGetInformesMantenimiento(req, res);

  return sendJson(res, 404, { ok: false, error: 'Endpoint no encontrado.' });
}

function serveStaticFile(res, pathname) {
  if (pathname === '/' || pathname === '') {
    res.writeHead(302, { Location: '/Vistas/login.html' });
    return res.end();
  }

  let relativePath = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (!relativePath) relativePath = 'Vistas/login.html';

  const normalizedRel = relativePath.replace(/\\/g, '/');
  if (
    BLOCKED_FILES.has(normalizedRel) ||
    BLOCKED_PREFIXES.some(prefix => normalizedRel.startsWith(prefix)) ||
    normalizedRel.startsWith('.')
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Acceso denegado');
  }

  const filePath = path.resolve(ROOT_DIR, relativePath);
  if (!filePath.startsWith(ROOT_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Acceso denegado');
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Recurso no encontrado');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    if (pathname.startsWith('/api/')) {
      await routeApi(req, res, pathname);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Método no permitido');
    }

    serveStaticFile(res, pathname);
  } catch (err) {
    console.error('[SGH ERROR]', err);
    if (!res.headersSent) {
      sendJson(res, 500, {
        ok: false,
        error: err.message || 'Error interno del servidor SGH.'
      });
    }
  }
});

async function start() {
  try {
    await ensureSchema();
    console.log(`[SGH DB] Conectado a MySQL (${DB_CONFIG.host}:${DB_CONFIG.port}/${DB_CONFIG.database})`);
  } catch (err) {
    console.error('[SGH DB] No se pudo conectar a MySQL:', err.message);
    console.error('Verifique que MySQL esté iniciado y que la base de datos sgh_620.sql haya sido importada.');
  }

  server.listen(PORT, () => {
    console.log(`[SGH SERVER] Sistema 620 SGH activo en http://localhost:${PORT}/Vistas/login.html`);
  });
}

start();
