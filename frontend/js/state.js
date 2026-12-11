/**
 * @fileoverview Estado global reactivo de la aplicación FUNDACREDESA.
 * Implementa un patrón Pub/Sub desacoplado para notificar cambios en la aplicación.
 */

/**
 * Estado central reactivo de la plataforma.
 * @type {Object}
 */
export const state = {
  currentUser: null,
  assets: [],
  transfers: [],
  users: [],
  activeTab: 'inventario',
  theme: 'dark',
  selectedAssetId: null,
  visibleLayers: {
    computadora: true,
    impresora: true,
    mobiliario: true,
    vehiculo: true,
    telecomunicaciones: true,
    audiovisual: true,
    laboratorio: true,
    electricidad: true,
    otro: true,
  },
  _listeners: {},
};

/**
 * Suscribe una función de devolución de llamada a las mutaciones de una clave de estado.
 * @param {string} key - Clave del estado a observar.
 * @param {Function} cb - Función receptora a invocar con el valor actualizado.
 * @returns {Function} Función desuscriptora para anular la escucha.
 */
export function subscribe(key, cb) {
  if (!state._listeners[key]) {
    state._listeners[key] = [];
  }
  state._listeners[key].push(cb);
  return () => {
    state._listeners[key] = state._listeners[key].filter(listener => listener !== cb);
  };
}

/**
 * Actualiza una propiedad del estado global y emite el evento a todos sus suscriptores.
 * @param {string} key - Clave del estado a modificar.
 * @param {*} value - Nuevo valor a asignar.
 */
export function setState(key, value) {
  state[key] = value;
  if (state._listeners[key]) {
    state._listeners[key].forEach(cb => {
      try {
        cb(value);
      } catch (err) {
        console.error(`Error en suscriptor de estado [${key}]:`, err);
      }
    });
  }
}

/**
 * Lee el valor actual de una clave del estado global.
 * @param {string} key - Clave del estado.
 * @returns {*} Valor actual de la clave solicitada.
 */
export function getState(key) {
  return state[key];
}

