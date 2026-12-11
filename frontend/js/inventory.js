/**
 * @fileoverview Módulo de Gestión de Inventario, Catálogo de Bienes y Ficha Técnica.
 * Gestiona el CRUD de activos mediante la API de FastAPI (/api/assets), códigos correlativos
 * libres de colisión, historial de custodia, código de barras SVG e inspección 3D.
 */

import { apiGet, apiPost, apiPut, apiDelete } from './api.js';
import { state } from './state.js';
import {
  escapeHtml,
  formatCurrency,
  formatDate,
  capitalize,
  getCategorySvgIcon,
  generateCode128Svg,
  showToast,
  showConfirmModal,
} from './utils.js';
import { FUNDA_DEPARTMENTS } from './departments.js';
import { threeEngine } from './viewer3d.js';

function isPrivilegedAssetManager() {
  const role = state.currentUser?.role;
  return ['admin', 'bienes_nacionales', 'presidencia'].includes(role);
}

/**
 * Carga el inventario de activos desde el backend.
 * @returns {Promise<Array>} Lista de activos.
 */
export async function loadAssets() {
  try {
    const assets = await apiGet('/api/assets');
    state.assets = assets;
    populateDepartmentDropdowns();
    renderInventoryTable();
    updateInventoryMetrics();

    if (threeEngine.isReady) {
      threeEngine.rebuildAssetMeshes();
    }
    return assets;
  } catch (err) {
    console.error('Error al cargar activos:', err);
    showToast('Error de conexión con el servidor de inventario.', 'error');
    return state.assets || [];
  }
}

export function populateDepartmentDropdowns() {
  const nameSelects = [
    { id: 'filterDepartment', defaultLabel: 'TODOS LOS DEPARTAMENTOS', isFilter: true },
    { id: 'formDepartment', defaultLabel: 'Seleccione Departamento...', isFilter: false },
    { id: 'reportFilterDept', defaultLabel: 'TODAS LAS DIRECCIONES', isFilter: true },
    { id: 'filterTransferDept', defaultLabel: 'TODAS LAS DEPENDENCIAS', isFilter: true },
  ];

  nameSelects.forEach(({ id, defaultLabel, isFilter }) => {
    const el = document.getElementById(id);
    if (!el) return;

    const currentVal = el.value;
    el.innerHTML = isFilter
      ? `<option value="">${defaultLabel}</option>`
      : `<option value="" disabled selected>${defaultLabel}</option>`;

    FUNDA_DEPARTMENTS.forEach((dept) => {
      const opt = document.createElement('option');
      opt.value = dept.name;
      opt.textContent = dept.name;
      el.appendChild(opt);
    });

    if (currentVal) el.value = currentVal;
  });

  const focusSelect = document.getElementById('selectFocusDept');
  if (focusSelect) {
    const currentFocus = focusSelect.value;
    focusSelect.innerHTML = '<option value="">Seleccionar Departamento...</option>';
    FUNDA_DEPARTMENTS.forEach((dept) => {
      const opt = document.createElement('option');
      opt.value = dept.id;
      opt.textContent = dept.name;
      focusSelect.appendChild(opt);
    });
    if (currentFocus) focusSelect.value = currentFocus;
  }
}

export function renderInventoryTable() {
  const tbody = document.getElementById('inventoryTableBody');
  if (!tbody) return;

  const query = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
  const filterCat = document.getElementById('filterCategory')?.value || '';
  const filterDept = document.getElementById('filterDepartment')?.value || '';
  const filterStatus = document.getElementById('filterStatus')?.value || '';

  const transfers = state.transfers || [];
  const activeTransferMap = new Map();
  transfers.forEach((t) => {
    if (t.status === 'iniciado' || t.status === 'en_proceso') {
      activeTransferMap.set(t.assetId, t);
    }
  });

  const assets = (state.assets || []).filter((a) => {
    const matchQuery =
      !query ||
      (a.code && a.code.toLowerCase().includes(query)) ||
      (a.name && a.name.toLowerCase().includes(query)) ||
      (a.brand && a.brand.toLowerCase().includes(query)) ||
      (a.model && a.model.toLowerCase().includes(query)) ||
      (a.serial && a.serial.toLowerCase().includes(query)) ||
      (a.responsible && a.responsible.toLowerCase().includes(query)) ||
      (a.department && a.department.toLowerCase().includes(query));

    const matchCat = !filterCat || a.category === filterCat;
    const matchDept = !filterDept || a.department === filterDept;

    let matchStatus = true;
    if (filterStatus === 'en_traspaso') {
      matchStatus = activeTransferMap.has(a.id);
    } else if (filterStatus) {
      matchStatus = a.status === filterStatus;
    }

    return matchQuery && matchCat && matchDept && matchStatus;
  });

  const countEl = document.getElementById('inventoryCountInfo');
  if (countEl) {
    countEl.textContent = `${assets.length} registro${assets.length === 1 ? '' : 's'}`;
  }

  if (assets.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" style="text-align:center; padding:42px; color:var(--text-muted);">
          <div style="font-size:13px; font-weight:600;">
            No se encontraron bienes nacionales que coincidan con los criterios de búsqueda.
          </div>
        </td>
      </tr>
    `;
    return;
  }

  const canManage = isPrivilegedAssetManager();
  const currentUser = state.currentUser;

  tbody.innerHTML = assets
    .map((a, idx) => {
      const statusClass =
        a.status === 'operativo' ? 'ok' : a.status === 'mantenimiento' ? 'warn' : 'err';
      const activeTransfer = activeTransferMap.get(a.id);
      const canTransferThis =
        a.status !== 'desincorporado' &&
        !activeTransfer &&
        currentUser &&
        (['presidencia', 'bienes_nacionales'].includes(currentUser.role) ||
          a.department === currentUser.department);

      return `
      <tr>
        <td class="row-num-cell" data-label="N°">${idx + 1}</td>
        <td data-label="Código">
          <span class="asset-code-badge" onclick="focusAssetIn3D('${escapeHtml(a.id)}')" title="Ubicar en Gemelo 3D">
            ${escapeHtml(a.code)}
          </span>
        </td>
        <td data-label="Categoría">
          <span class="category-chip">
            ${getCategorySvgIcon(a.category)}
            ${escapeHtml(capitalize(a.category))}
          </span>
        </td>
        <td data-label="Nombre / Descripción">
          <div style="min-width:0;">
            <div style="font-weight:600; font-size:13px;">${escapeHtml(a.name)}</div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              Custodio: ${escapeHtml(a.responsible || 'Sin asignar')}
            </div>
          </div>
        </td>
        <td data-label="Marca / Modelo">
          <span>${escapeHtml(a.brand || 'S/M')} ${escapeHtml(a.model || '')}</span>
        </td>
        <td data-label="Serial">
          <span class="asset-serial-tag">${escapeHtml(a.serial || 'S/N')}</span>
        </td>
        <td data-label="Departamento">
          <span style="font-size:12.5px; color:var(--text-main);">${escapeHtml(a.department)}</span>
        </td>
        <td data-label="Estado">
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:5px;">
            <span class="status-indicator-tag ${statusClass}">
              ${escapeHtml(a.status || 'operativo')}
            </span>
            ${
              activeTransfer
                ? `<span class="status-pill status-transfer" onclick="viewAssetTransfer('${escapeHtml(activeTransfer.id)}', event)" title="Ver Traspaso Activo">TRASPASO</span>`
                : ''
            }
          </div>
        </td>
        <td data-label="Fecha Reg." style="font-size:12.5px; color:var(--text-muted); font-variant-numeric:tabular-nums;">
          ${formatDate(a.acquisitionDate)}
        </td>
        <td data-label="Acciones" style="text-align:center;">
          <div class="table-actions">
            <button class="action-icon-btn act-teal" onclick="openInspectionSidebarById('${escapeHtml(a.id)}')" title="Inspección Técnica y Trazabilidad">
              <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            ${
              canTransferThis
                ? `
              <button class="action-icon-btn act-blue" onclick="openNewTransferForAsset('${escapeHtml(a.id)}')" title="Iniciar Traspaso">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
              </button>
            `
                : ''
            }
            ${
              canManage
                ? `
              <button class="action-icon-btn act-sky" onclick="openEditAssetModal('${escapeHtml(a.id)}')" title="Editar Ficha">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              </button>
              <button class="action-icon-btn act-red" onclick="confirmDeleteAsset('${escapeHtml(a.id)}')" title="Desincorporar">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            `
                : ''
            }
          </div>
        </td>
      </tr>
    `;
    })
    .join('');
}

export function filterAssets() {
  renderInventoryTable();
}

export function clearInventoryFilters() {
  const s = document.getElementById('searchInput');
  const c = document.getElementById('filterCategory');
  const d = document.getElementById('filterDepartment');
  const st = document.getElementById('filterStatus');
  if (s) s.value = '';
  if (c) c.value = '';
  if (d) d.value = '';
  if (st) st.value = '';
  renderInventoryTable();
}

export function updateInventoryMetrics() {
  const assets = state.assets || [];
  const total = assets.length;
  const op = assets.filter((a) => a.status === 'operativo').length;
  const maint = assets.filter((a) => a.status === 'mantenimiento').length;
  const dam = assets.filter(
    (a) => a.status === 'dañado' || a.status === 'desincorporado'
  ).length;
  const totalValue = assets.reduce((acc, a) => acc + (parseFloat(a.value) || 0), 0);

  const setT = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setT('statTotal', total);
  setT('statOperativo', op);
  setT('statOperativoPct', total ? `${((op / total) * 100).toFixed(1)}%` : '0%');
  setT('statMantenimiento', maint);
  setT('statMantenimientoPct', total ? `${((maint / total) * 100).toFixed(1)}%` : '0%');
  setT('statDanado', dam);
  setT('statDanadoPct', total ? `${((dam / total) * 100).toFixed(1)}%` : '0%');
  setT('statValorTotal', formatCurrency(totalValue));
}

export function updateFormZonePreview(deptName) {
  const deptObj = FUNDA_DEPARTMENTS.find((d) => d.name === deptName);
  const zoneEl = document.getElementById('formZonePreview');
  if (zoneEl) {
    zoneEl.value = deptObj ? deptObj.zone.toUpperCase() : 'TIC';
  }
}

export function openAddAssetModal() {
  if (!isPrivilegedAssetManager()) {
    showToast('Solo Presidencia, Bienes Nacionales o Administración pueden registrar bienes.', 'warning');
    return;
  }

  const setV = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };

  const titleEl = document.getElementById('modalTitle');
  if (titleEl) titleEl.textContent = 'REGISTRAR NUEVO BIEN NACIONAL';

  const form = document.getElementById('assetForm');
  if (form) form.reset();

  setV('formAssetId', '');
  setV('formAcquisitionDate', new Date().toISOString().split('T')[0]);

  selectFormCategory('computadora');
  selectFormStatus('operativo');
  autoGenerateAssetCode();

  const defaultDept =
    state.currentUser && state.currentUser.department
      ? state.currentUser.department
      : FUNDA_DEPARTMENTS[0].name;
  setV('formDepartment', defaultDept);
  updateFormZonePreview(defaultDept);

  const modal = document.getElementById('assetModal');
  if (modal) modal.classList.add('active');
}

export function openEditAssetModal(assetId) {
  if (!isPrivilegedAssetManager()) {
    showToast('No tiene permisos para editar fichas patrimoniales.', 'warning');
    return;
  }

  const a = (state.assets || []).find((x) => x.id === assetId);
  if (!a) return;

  const setV = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
  };

  const titleEl = document.getElementById('modalTitle');
  if (titleEl) titleEl.textContent = `EDITAR BIEN: ${a.code}`;

  setV('formAssetId', a.id);
  setV('formCode', a.code);
  setV('formName', a.name);
  setV('formBrand', a.brand);
  setV('formModel', a.model);
  setV('formSerial', a.serial);
  setV('formDepartment', a.department);
  setV('formResponsible', a.responsible);
  setV('formValue', a.value ?? 0);
  setV('formAcquisitionDate', a.acquisitionDate);
  setV('formNotes', a.notes);

  selectFormCategory(a.category || 'computadora');
  selectFormStatus(a.status || 'operativo');
  updateFormZonePreview(a.department);

  const modal = document.getElementById('assetModal');
  if (modal) modal.classList.add('active');
}

export function closeAssetModal() {
  const modal = document.getElementById('assetModal');
  if (modal) modal.classList.remove('active');
}

export function selectFormCategory(cat) {
  const input = document.getElementById('formCategory');
  if (input) input.value = cat;
  document.querySelectorAll('#categorySelectorCards .cat-card-option').forEach((card) => {
    card.classList.toggle('selected', card.dataset.cat === cat);
  });
}

export function selectFormStatus(status) {
  const input = document.getElementById('formStatus');
  if (input) input.value = status;
  document.querySelectorAll('#assetModal .status-radio-label').forEach((lbl) => {
    lbl.classList.toggle('selected', lbl.dataset.status === status);
  });
}

/**
 * Solicita al backend el siguiente código correlativo libre de colisión.
 */
export async function autoGenerateAssetCode() {
  const cat = document.getElementById('formCategory')?.value || 'computadora';
  const codeInput = document.getElementById('formCode');
  try {
    const res = await apiGet('/api/assets/next-code', { category: cat });
    if (codeInput && res?.code) {
      codeInput.value = res.code;
      return;
    }
  } catch {
    // Fallback calculando el máximo local sin colisiones
  }
  const prefixMap = {
    computadora: 'PC',
    impresora: 'IMP',
    mobiliario: 'MB',
    servidor: 'SRV',
    vehiculo: 'VEH',
    telecomunicaciones: 'TEL',
    audiovisual: 'AV',
    laboratorio: 'LAB',
    electricidad: 'ELEC',
    otro: 'BN',
  };
  const prefix = prefixMap[cat] || 'BN';
  const year = new Date().getFullYear();
  const re = new RegExp(`^FUNDA-${prefix}-${year}-(\\d+)$`);
  let maxSeq = 0;
  (state.assets || []).forEach((a) => {
    const m = (a.code || '').match(re);
    if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
  });
  if (codeInput) {
    codeInput.value = `FUNDA-${prefix}-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
  }
}

export async function handleAssetFormSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();

  const editingId = document.getElementById('formAssetId')?.value;
  const code = document.getElementById('formCode')?.value.trim().toUpperCase();
  const name = document.getElementById('formName')?.value.trim();
  const category = document.getElementById('formCategory')?.value || 'computadora';
  const brand = document.getElementById('formBrand')?.value.trim();
  const model = document.getElementById('formModel')?.value.trim();
  const serial = document.getElementById('formSerial')?.value.trim();
  const department = document.getElementById('formDepartment')?.value;
  const responsible = document.getElementById('formResponsible')?.value.trim();
  const value = Math.max(0, parseFloat(document.getElementById('formValue')?.value) || 0.0);
  const acquisitionDate =
    document.getElementById('formAcquisitionDate')?.value ||
    new Date().toISOString().split('T')[0];
  const notes = document.getElementById('formNotes')?.value.trim();
  const status = document.getElementById('formStatus')?.value || 'operativo';

  if (!code || !name || !department) {
    showToast('Complete los campos obligatorios del bien nacional.', 'warning');
    return;
  }

  const deptObj = FUNDA_DEPARTMENTS.find((d) => d.name === department);
  const zone = deptObj ? deptObj.zone : 'tic';

  const payload = {
    code,
    name,
    category,
    brand,
    model,
    serial,
    department,
    responsible,
    value,
    acquisitionDate,
    notes,
    zone,
    status,
  };

  try {
    if (editingId) {
      await apiPut(`/api/assets/${editingId}`, payload);
      showToast(`Bien nacional "${code}" actualizado correctamente.`, 'success');
    } else {
      await apiPost('/api/assets', payload);
      showToast(`Bien nacional "${code}" incorporado exitosamente.`, 'success');
    }

    closeAssetModal();
    await loadAssets();
  } catch (err) {
    showToast(err.message || 'Error al guardar el activo.', 'error');
  }
}

export function confirmDeleteAsset(assetId) {
  if (!isPrivilegedAssetManager()) {
    showToast('No tiene permisos para desincorporar activos.', 'warning');
    return;
  }

  const a = (state.assets || []).find((x) => x.id === assetId);
  if (!a) return;

  showConfirmModal({
    title: 'Desincorporar Bien Nacional',
    message: `¿Confirma la baja técnica y desincorporación del activo ${a.code} ("${a.name}")?`,
    confirmText: 'Desincorporar',
    isDanger: true,
    onConfirm: async () => {
      try {
        await apiDelete(`/api/assets/${assetId}`);
        showToast(`Activo ${a.code} procesado correctamente.`, 'info');
        await loadAssets();
      } catch (err) {
        showToast(err.message || 'Error al desincorporar el activo.', 'error');
      }
    },
  });
}

/**
 * Abre el panel lateral de inspección técnica con código de barras y trazabilidad.
 * @param {Object} data - Datos del activo.
 */
export function openInspectionSidebar(data) {
  if (!data) return;

  state.selectedAssetId = data.id;
  const sidebar = document.getElementById('inspectionSidebar');
  const content = document.getElementById('inspectionSidebarContent');
  const footer = document.getElementById('inspectionSidebarFooter');
  if (!sidebar) return;

  const s = data.status || 'operativo';
  const statusClass = s === 'operativo' ? 'ok' : s === 'mantenimiento' ? 'warn' : 'err';
  const barcodeSvg = generateCode128Svg(data.code);

  if (content) {
    content.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <span class="mono" style="font-size:13px; font-weight:700; color:var(--accent);">${escapeHtml(data.code)}</span>
        <span class="status-indicator-tag ${statusClass}">${escapeHtml(s.toUpperCase())}</span>
      </div>

      <h3 style="font-size:15px; font-weight:700; color:var(--text-main); line-height:1.35;">${escapeHtml(data.name)}</h3>

      <div class="spec-block" style="text-align:center; padding:10px;">
        <span class="spec-label" style="display:block; margin-bottom:6px;">Etiqueta de Identificación Física (Code-128)</span>
        ${barcodeSvg}
      </div>

      <div class="spec-block">
        <div class="spec-row">
          <span class="spec-label">Categoría</span>
          <span class="spec-val">${escapeHtml(capitalize(data.category || 'otro'))}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Marca / Modelo</span>
          <span class="spec-val">${escapeHtml(data.brand || 'S/M')} ${escapeHtml(data.model || '')}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Serial Físico</span>
          <span class="spec-val mono">${escapeHtml(data.serial || 'NO REGISTRADO')}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Departamento</span>
          <span class="spec-val">${escapeHtml(data.department)}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Custodio</span>
          <span class="spec-val">${escapeHtml(data.responsible || 'Sin asignar')}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Valor en Libros</span>
          <span class="spec-val mono">${formatCurrency(data.value || 0)}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Fecha Adq.</span>
          <span class="spec-val mono">${formatDate(data.acquisitionDate)}</span>
        </div>
        <div class="spec-row">
          <span class="spec-label">Zona 3D</span>
          <span class="spec-val mono">${escapeHtml((data.zone || 'N/A').toUpperCase())}</span>
        </div>
      </div>

      <div class="spec-block">
        <span class="spec-label">Observaciones Técnicas</span>
        <p style="font-size:12.5px; color:var(--text-muted); line-height:1.45;">
          ${escapeHtml(data.notes || 'Sin observaciones técnicas adicionales registradas.')}
        </p>
      </div>

      <div class="spec-block" id="assetHistoryBlock">
        <span class="spec-label">Historial de Custodia y Mantenimiento</span>
        <div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Cargando historial...</div>
      </div>
    `;
  }

  const canManage = isPrivilegedAssetManager();
  if (footer) {
    footer.innerHTML = `
      ${
        canManage
          ? `
        <button class="btn-action-primary" style="flex:1;" onclick="openEditAssetModal('${escapeHtml(data.id)}')">
          <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          Editar Ficha
        </button>
      `
          : ''
      }
      <button class="btn-secondary" style="${canManage ? '' : 'flex:1;'}" onclick="openNewTransferForAsset('${escapeHtml(data.id)}')" title="Iniciar Traspaso de este Activo">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
        Traspaso
      </button>
    `;
  }

  sidebar.classList.add('open');
  sidebar.classList.add('active');

  // Cargar trazabilidad real en segundo plano
  loadAssetHistoryIntoSidebar(data.id);
}

async function loadAssetHistoryIntoSidebar(assetId) {
  const container = document.getElementById('assetHistoryBlock');
  if (!container) return;
  try {
    const hist = await apiGet(`/api/assets/${assetId}/history`);
    if (state.selectedAssetId !== assetId) return;

    const items = [];
    (hist.transfers || []).forEach((t) => {
      items.push(
        `<div style="padding:4px 0; border-bottom:1px dashed var(--border);">
          <strong class="mono">${escapeHtml(t.folio)}</strong> (${escapeHtml(t.status)})<br>
          <span style="color:var(--text-muted);">${escapeHtml(t.origin_dept)} → ${escapeHtml(t.dest_dept)}</span>
        </div>`
      );
    });
    (hist.maintenances || []).forEach((m) => {
      items.push(
        `<div style="padding:4px 0; border-bottom:1px dashed var(--border);">
          <strong>Mtto. ${escapeHtml(capitalize(m.maintenance_type))}</strong> (${formatDate(m.maintenance_date)})<br>
          <span style="color:var(--text-muted);">${escapeHtml(m.activity)}</span>
        </div>`
      );
    });

    container.innerHTML = `
      <span class="spec-label">Historial de Custodia y Mantenimiento</span>
      <div style="font-size:11.5px; margin-top:4px; line-height:1.4;">
        ${items.length ? items.join('') : '<span style="color:var(--text-muted);">Sin movimientos ni mantenimientos previos registrados.</span>'}
      </div>
    `;
  } catch {
    container.innerHTML = `
      <span class="spec-label">Historial de Custodia y Mantenimiento</span>
      <div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">No disponible sin conexión.</div>
    `;
  }
}

export function openInspectionSidebarById(assetId) {
  const a = (state.assets || []).find((x) => x.id === assetId);
  if (a) openInspectionSidebar(a);
}

export function closeInspectionSidebar() {
  const sidebar = document.getElementById('inspectionSidebar');
  if (sidebar) {
    sidebar.classList.remove('open');
    sidebar.classList.remove('active');
  }
  state.selectedAssetId = null;
}

export function focusAssetIn3D(assetId) {
  if (window.switchTab) window.switchTab('mapa3d');
  setTimeout(() => {
    if (threeEngine.isReady) {
      threeEngine.focusAssetById(assetId);
    }
  }, 200);
}
