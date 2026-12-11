/**
 * @fileoverview Configuración central de la aplicación FUNDACREDESA.
 * Contiene la URL base de la API, claves de almacenamiento y catálogos oficiales.
 */

/** URL base del backend FastAPI (se adapta automáticamente al host/puerto/protocolo actual) */
export const API_BASE_URL =
  typeof window !== 'undefined' && window.location.protocol.startsWith('http')
    ? window.location.origin
    : 'http://localhost:8000';

/** Clave para almacenar el token JWT en localStorage */
export const JWT_KEY = 'fundacredesa_jwt';

/** Clave para almacenar la información del usuario actual en localStorage */
export const USER_KEY = 'fundacredesa_user';

/** Roles de usuario admitidos en la plataforma */
export const ROLES = {
  PRESIDENCIA: 'presidencia',
  BIENES: 'bienes_nacionales',
  ADMIN: 'admin',
  USER: 'user',
};

/** Categorías oficiales de bienes nacionales sincronizadas con el backend */
export const CATEGORIES = [
  { id: 'computadora', label: 'Computadora / Laptop', code: 'PC' },
  { id: 'mobiliario', label: 'Mobiliario', code: 'MOB' },
  { id: 'impresora', label: 'Impresora / Escáner', code: 'IMP' },
  { id: 'servidor', label: 'Servidor / Red', code: 'SRV' },
  { id: 'vehiculo', label: 'Vehículo', code: 'VEH' },
  { id: 'telecomunicaciones', label: 'Telecomunicaciones', code: 'TEL' },
  { id: 'audiovisual', label: 'Audiovisual / Pantalla', code: 'AV' },
  { id: 'laboratorio', label: 'Equipo de Laboratorio', code: 'LAB' },
  { id: 'electricidad', label: 'Planta / Eléctrico', code: 'ELEC' },
  { id: 'otro', label: 'Otro Equipo', code: 'OTR' },
];

/** Estados operativos oficiales sincronizados con el backend */
export const STATUSES = [
  { id: 'operativo', label: 'Operativo', color: '#0D9488' },
  { id: 'mantenimiento', label: 'Mantenimiento', color: '#D97706' },
  { id: 'dañado', label: 'Dañado', color: '#DC2626' },
  { id: 'desincorporado', label: 'Desincorporado', color: '#64748B' },
];
