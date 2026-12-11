/**
 * @fileoverview Capa de comunicación HTTP con el backend FastAPI de FUNDACREDESA.
 * Centraliza las peticiones fetch, inyección del token Bearer, captura de 401 y blobs.
 */

import { API_BASE_URL, JWT_KEY, USER_KEY } from './config.js';
import { state } from './state.js';

/**
 * Obtiene el token JWT almacenado en el almacenamiento local.
 * @returns {string|null} Token de acceso o null si no existe.
 */
export function getToken() {
  return localStorage.getItem(JWT_KEY);
}

/**
 * Limpia el estado local de sesión y muestra la pantalla de acceso.
 */
function handleUnauthorizedSession() {
  localStorage.removeItem(JWT_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('fundacredesa_session');
  state.currentUser = null;
  const loginOverlay = document.getElementById('loginOverlay');
  if (loginOverlay) {
    loginOverlay.style.display = 'flex';
  } else {
    window.location.reload();
  }
}

/**
 * Construye los encabezados estándar de la petición con autorización Bearer.
 * @param {Object} [extra={}] - Encabezados adicionales opcionales.
 * @returns {Object} Diccionario de encabezados HTTP.
 */
export function authHeaders(extra = {}) {
  const token = getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

/**
 * Función base para despachar peticiones HTTP y procesar respuestas.
 * @param {string} path - Ruta relativa de la API (ej. "/api/assets").
 * @param {RequestInit} [options={}] - Parámetros de configuración fetch.
 * @returns {Promise<any>} Objeto JSON devuelto por el backend.
 */
async function request(path, options = {}) {
  const url = `${API_BASE_URL}${path}`;
  const res = await fetch(url, {
    headers: authHeaders(options.headers || {}),
    ...options,
  });

  if (res.status === 401) {
    const err = await res.json().catch(() => ({
      detail: 'Sesión expirada o credenciales inválidas',
    }));
    // En /api/auth/login no recargamos la pantalla; devolvemos el error real del servidor
    if (!path.startsWith('/api/auth/login')) {
      handleUnauthorizedSession();
    }
    throw new Error(err.detail || 'Sesión expirada o no autorizada');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    const msg =
      typeof err.detail === 'string'
        ? err.detail
        : Array.isArray(err.detail)
        ? err.detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
        : `Error HTTP ${res.status}`;
    throw new Error(msg);
  }

  if (res.status === 204) return null;
  return res.json();
}

export async function apiGet(path, params = {}) {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v != null && v !== '')
  ).toString();
  return request(qs ? `${path}?${qs}` : path, { method: 'GET' });
}

export async function apiPost(path, body) {
  return request(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function apiPut(path, body) {
  return request(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function apiDelete(path) {
  return request(path, { method: 'DELETE' });
}

export async function apiGetBlob(path, params = {}) {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v != null && v !== '')
  ).toString();
  const url = `${API_BASE_URL}${qs ? `${path}?${qs}` : path}`;
  const token = getToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (res.status === 401) {
    handleUnauthorizedSession();
    throw new Error('Sesión expirada');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Error en descarga de archivo (HTTP ${res.status})`);
  }

  return res.blob();
}
