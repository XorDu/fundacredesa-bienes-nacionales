/**
 * @fileoverview Catálogo oficial de los 13 departamentos de FUNDACREDESA.
 * Contiene identificadores, nombres institucionales, zonas y coordenadas espaciales
 * arquitectónicas para la réplica tridimensional de la Quinta Altamira (Gemelo Digital 3D).
 */

/**
 * Lista maestra de departamentos de FUNDACREDESA con coordenadas espaciales para el Gemelo Digital 3D.
 * @type {Array<{id: string, name: string, zone: string, coords: {x: number, z: number, w: number, d: number, label: string, color: number}}>}
 */
export const FUNDA_DEPARTMENTS = [
  // · ALA OESTE / ALTA DIRECCIÓN (Quinta Fundacredesa - Altamira) ·
  {
    id: 'presidencia',
    name: 'Presidencia',
    zone: 'presidencia',
    coords: {
      x: -15,
      z: 13.5,
      w: 12,
      d: 7,
      label: 'DESPACHO DE PRESIDENCIA',
      color: 0xE65100,
    },
  },
  {
    id: 'dir_invest',
    name: 'Dirección General de Investigación',
    zone: 'dir_invest',
    coords: {
      x: -15,
      z: 4.5,
      w: 12,
      d: 7,
      label: 'DIR. GENERAL INVESTIGACIÓN',
      color: 0xD84315,
    },
  },
  {
    id: 'planificacion',
    name: 'Planificación, Presupuesto y Organización',
    zone: 'planificacion',
    coords: {
      x: -15,
      z: -4.5,
      w: 12,
      d: 7,
      label: 'PLANIFICACIÓN Y METAS',
      color: 0xBF360C,
    },
  },
  {
    id: 'salud_nutric',
    name: 'Área de Salud y Nutrición',
    zone: 'salud_nutric',
    coords: {
      x: -15,
      z: -13.5,
      w: 12,
      d: 7,
      label: 'SALUD Y NUTRICIÓN',
      color: 0x2E7D32,
    },
  },

  // · EJE CENTRAL / ATENCIÓN CIUDADANA Y ESTUDIOS CIENTÍFICOS ·
  {
    id: 'atencion',
    name: 'Oficina de Atención Ciudadana',
    zone: 'atencion',
    coords: {
      x: 0,
      z: 13.5,
      w: 10,
      d: 7,
      label: 'RECEPCIÓN · ATENCIÓN CIUDADANA',
      color: 0xFF5722,
    },
  },
  {
    id: 'ciencias_soc',
    name: 'Dir. Investigación en Ciencias Sociales',
    zone: 'ciencias_soc',
    coords: {
      x: 0,
      z: 4.5,
      w: 10,
      d: 7,
      label: 'CIENCIAS SOCIALES',
      color: 0x1565C0,
    },
  },
  {
    id: 'est_poblac',
    name: 'Dir. de Estudios Poblacionales',
    zone: 'est_poblac',
    coords: {
      x: 0,
      z: -4.5,
      w: 10,
      d: 7,
      label: 'ESTUDIOS POBLACIONALES',
      color: 0x0277BD,
    },
  },
  {
    id: 'auxologia',
    name: 'Dep. de Auxología / Ciencias Biológicas',
    zone: 'auxologia',
    coords: {
      x: 0,
      z: -13.5,
      w: 10,
      d: 7,
      label: 'AUXOLOGÍA Y BIOMETRÍA',
      color: 0x00838F,
    },
  },

  // · ALA ESTE / GESTIÓN ADMINISTRATIVA Y TECNOLÓGICA ·
  {
    id: 'tic',
    name: 'Tecnologías de la Información (TIC)',
    zone: 'tic',
    coords: {
      x: 15,
      z: 13.5,
      w: 12,
      d: 7,
      label: 'TIC / SISTEMAS Y DATOS',
      color: 0x00897B,
    },
  },
  {
    id: 'administracion',
    name: 'Administración y Finanzas',
    zone: 'administracion',
    coords: {
      x: 15,
      z: 4.5,
      w: 12,
      d: 7,
      label: 'ADMINISTRACIÓN Y FINANZAS',
      color: 0x1E88E5,
    },
  },
  {
    id: 'rrhh',
    name: 'Recursos Humanos / Gestión Humana',
    zone: 'rrhh',
    coords: {
      x: 15,
      z: -4.5,
      w: 12,
      d: 7,
      label: 'GESTIÓN HUMANA / RRHH',
      color: 0x5E35B1,
    },
  },
  {
    id: 'familia',
    name: 'Dep. de Familia e Investigaciones Sociales',
    zone: 'familia',
    coords: {
      x: 15,
      z: -13.5,
      w: 12,
      d: 7,
      label: 'ESTRATIFICACIÓN GRAFFAR',
      color: 0x8E24AA,
    },
  },

  // · ALA POSTERIOR / BÓVEDA TÉCNICA Y ARCHIVO HISTÓRICO ·
  {
    id: 'archivo',
    name: 'Archivo General y Operaciones',
    zone: 'archivo',
    coords: {
      x: 0,
      z: -21.0,
      w: 42,
      d: 6,
      label: 'ARCHIVO GENERAL HISTÓRICO',
      color: 0x455A64,
    },
  },
];
