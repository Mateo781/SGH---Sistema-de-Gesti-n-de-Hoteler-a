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

  async function registerUser({ nombre, email, password, rol }) {
    return request('/api/auth/register', {
      method: 'POST',
      body: { nombre, email, password, rol }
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
    requireAuth
  };
})(window);
