/**
 * SGH - SISTEMA DE GESTIÓN HOTELERA | 620 SGH
 * Cliente de API & Controlador de Sesiones conectado a MySQL (sgh_620)
 */

(function (global) {
  const TOKEN_KEY = 'sgh_session_token_v1';
  const LEGACY_KEYS = [
    'sgh_users_db_v1',
    'sgh_active_session_v1',
    'sgh_suites_audit_v1',
    'sgh_limpieza_rooms_v1',
    'sgh_limpieza_logs_v1',
    'sgh_incidencias_db_v1'
  ];

  function clearLegacyMockStorage() {
    try {
      for (const key of LEGACY_KEYS) {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      }
    } catch (err) {
      // Ignorar si el navegador restringe storage
    }
  }

  function getToken() {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveToken(token, rememberMe) {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
      if (!token) return;
      if (rememberMe) {
        localStorage.setItem(TOKEN_KEY, token);
      } else {
        sessionStorage.setItem(TOKEN_KEY, token);
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
  }

  function clearToken() {
    saveToken('', false);
  }

  async function request(endpoint, options = {}) {
    const token = getToken();
    const headers = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    const response = await fetch(endpoint, {
      ...options,
      headers,
      body: options.body && typeof options.body !== 'string'
        ? JSON.stringify(options.body)
        : options.body
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = { ok: false, error: 'Respuesta inválida del servidor SGH.' };
    }

    if (response.status === 401) {
      clearToken();
    }

    if (!response.ok && data.ok !== false) {
      data.ok = false;
      data.error = data.error || `Error HTTP ${response.status}`;
    }

    return data;
  }

  function init() {
    clearLegacyMockStorage();
  }

  async function authenticate(email, password, rememberMe = false) {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: { email, password, rememberMe }
    });
    if (res.ok && res.token) {
      saveToken(res.token, rememberMe);
    }
    return res;
  }

  async function registerUser({ nombre, email, password }) {
    return request('/api/auth/register', {
      method: 'POST',
      body: { nombre, email, password }
    });
  }

  async function requestPasswordReset(email) {
    return request('/api/auth/password-reset', {
      method: 'POST',
      body: { email }
    });
  }

  async function getSession() {
    const token = getToken();
    if (!token) return null;
    const res = await request('/api/auth/session');
    if (!res.ok || !res.user) {
      clearToken();
      return null;
    }
    return res.user;
  }

  async function logout() {
    const token = getToken();
    clearToken();
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          keepalive: true,
          headers: { Authorization: `Bearer ${token}` }
        });
      } catch {
        // Ignorar errores de red al cerrar sesión
      }
    }
  }

  function getPortalUrl(rol) {
    switch (rol) {
      case 'GERENTE':
        return 'index.html';
      case 'CLIENTE':
        return 'cliente.html';
      case 'MANTENIMIENTO':
        return 'mantenimiento.html';
      case 'LIMPIEZA':
        return 'limpieza.html';
      default:
        return null;
    }
  }

  async function requireAuth(allowedRoles = []) {
    const user = await getSession();
    if (!user) {
      window.location.replace('login.html');
      return null;
    }
    if (Array.isArray(allowedRoles) && allowedRoles.length > 0 && !allowedRoles.includes(user.rol)) {
      const fallback = getPortalUrl(user.rol) || 'login.html';
      window.location.replace(fallback);
      return null;
    }
    return user;
  }

  async function getUsers() {
    const res = await request('/api/usuarios');
    if (!res.ok) throw new Error(res.error || 'No se pudieron cargar los usuarios.');
    return res.usuarios || [];
  }

  async function updateUser(userId, patch) {
    const res = await request(`/api/usuarios/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: patch
    });
    if (!res.ok) throw new Error(res.error || 'No se pudo actualizar el usuario.');
    return res.user;
  }

  function toWinAnsiBytes(str) {
    const map = {
      0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
      0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
      0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
      0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
      0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
      0x017E: 0x9E, 0x0178: 0x9F
    };
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 0xFF) {
        out.push(code);
      } else if (map[code] !== undefined) {
        out.push(map[code]);
      } else {
        out.push(0x3F);
      }
    }
    return out;
  }

  function pdfEscapeWinAnsi(str) {
    const bytes = toWinAnsiBytes(String(str || ''));
    let escaped = '';
    for (const b of bytes) {
      if (b === 0x28 || b === 0x29 || b === 0x5C) {
        escaped += '\\' + String.fromCharCode(b);
      } else if (b >= 0x20 && b <= 0x7E) {
        escaped += String.fromCharCode(b);
      } else {
        escaped += '\\' + b.toString(8).padStart(3, '0');
      }
    }
    return escaped;
  }

  function wrapPdfText(text, maxChars = 84) {
    const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
    const lines = [];
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if ((current + ' ' + word).length <= maxChars) {
        current += ' ' + word;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines.length > 0 ? lines : [''];
  }

  function buildPdfBlob({ title, subtitle = '', sections = [] }) {
    const pageW = 595;
    const pageH = 842;
    const marginX = 48;
    const linesPerPage = [];
    let currentOps = [];
    let y = pageH - 54;

    const startNewPage = (isFirst) => {
      currentOps = [];
      if (isFirst) {
        currentOps.push('0.059 0.129 0.255 rg');
        currentOps.push(`0 ${pageH - 92} ${pageW} 92 re f`);
        currentOps.push('1 1 1 rg');
        currentOps.push(`BT /F2 16 Tf ${marginX} ${pageH - 42} Td (${pdfEscapeWinAnsi(title || '620 SGH')}) Tj ET`);
        if (subtitle) {
          currentOps.push('0.78 0.85 0.96 rg');
          currentOps.push(`BT /F1 9.5 Tf ${marginX} ${pageH - 62} Td (${pdfEscapeWinAnsi(subtitle)}) Tj ET`);
        }
        y = pageH - 122;
      } else {
        y = pageH - 56;
      }
    };

    const ensureSpace = (needed) => {
      if (y - needed < 54) {
        linesPerPage.push(currentOps.join('\n'));
        startNewPage(false);
      }
    };

    startNewPage(true);

    for (const sec of sections) {
      ensureSpace(34);
      if (sec.heading) {
        currentOps.push('0.059 0.129 0.255 rg');
        currentOps.push(`BT /F2 11.5 Tf ${marginX} ${y} Td (${pdfEscapeWinAnsi(sec.heading)}) Tj ET`);
        y -= 6;
        currentOps.push('0.82 0.85 0.90 RG 0.8 w');
        currentOps.push(`${marginX} ${y} m ${pageW - marginX} ${y} l S`);
        y -= 16;
      }

      for (const item of (sec.items || [])) {
        if (typeof item === 'string') {
          for (const line of wrapPdfText(item, 86)) {
            ensureSpace(16);
            currentOps.push('0.18 0.22 0.28 rg');
            currentOps.push(`BT /F1 10 Tf ${marginX} ${y} Td (${pdfEscapeWinAnsi(line)}) Tj ET`);
            y -= 15;
          }
        } else if (item && typeof item === 'object') {
          const label = String(item.label || '');
          const valueLines = wrapPdfText(String(item.value ?? '—'), 64);
          valueLines.forEach((vLine, idx) => {
            ensureSpace(16);
            if (idx === 0 && label) {
              currentOps.push('0.10 0.14 0.22 rg');
              currentOps.push(`BT /F2 9.5 Tf ${marginX} ${y} Td (${pdfEscapeWinAnsi(label + ':')}) Tj ET`);
            }
            currentOps.push('0.22 0.26 0.34 rg');
            currentOps.push(`BT /F1 10 Tf ${marginX + 145} ${y} Td (${pdfEscapeWinAnsi(vLine)}) Tj ET`);
            y -= 15;
          });
        }
      }
      y -= 10;
    }

    linesPerPage.push(currentOps.join('\n'));

    const objects = [];
    const addObj = (body) => {
      objects.push(body);
      return objects.length;
    };

    const catalogId = addObj('');
    const pagesId = addObj('');
    const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

    const pageIds = [];
    for (const streamContent of linesPerPage) {
      const contentId = addObj(`<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    }

    const xrefStart = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) {
      bytes[i] = pdf.charCodeAt(i) & 0xFF;
    }
    return new Blob([bytes], { type: 'application/pdf' });
  }

  function downloadTextPdf({ filename, title, subtitle = '', sections = [] }) {
    const blob = buildPdfBlob({ title, subtitle, sections });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'documento_620_sgh.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  init();

  global.SGH_DB = {
    init,
    request,
    getToken,
    getUsers,
    updateUser,
    authenticate,
    registerUser,
    requestPasswordReset,
    getSession,
    logout,
    getPortalUrl,
    requireAuth,
    downloadTextPdf
  };
})(window);
