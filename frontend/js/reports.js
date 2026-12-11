/**
 * @fileoverview Módulo de Reportes, Mantenimientos SUDEBIP, Auditoría y Respaldos.
 * Conecta con /api/reports y /api/maintenances en FastAPI.
 */

import { apiDelete, apiGet, apiGetBlob, apiPost } from './api.js';
import { state } from './state.js';
import {
  escapeHtml,
  capitalize,
  formatBs,
  formatCurrency,
  formatDate,
  formatDateTime,
  showConfirmModal,
  showToast,
} from './utils.js';

let cachedAuditItems = [];
let auditCurrentPage = 1;
let auditTotalPages = 1;
let cachedMaintenances = [];

/**
 * Renderiza la sección analítica de reportes, mantenimientos y bitácora de auditoría.
 */
export async function renderReportsSection() {
  try {
    const summary = await apiGet('/api/reports/summary');
    renderCategoryBars(summary.byCategory || []);
    renderDepartmentSummary(summary.byDepartment || []);
  } catch (err) {
    console.warn('Cargando métricas de reportes en memoria:', err);
    renderLocalBreakdown();
  }

  await loadMaintenances();
  await loadAuditLog(auditCurrentPage);
  updateReportFilter();
}

function renderLocalBreakdown() {
  const assets = state.assets || [];
  const catMap = {};
  const deptMap = {};

  assets.forEach((a) => {
    const cat = a.category || 'otro';
    if (!catMap[cat]) catMap[cat] = { category: cat, count: 0, totalValue: 0 };
    catMap[cat].count++;
    catMap[cat].totalValue += parseFloat(a.value) || 0;

    const dept = a.department || 'Sin asignar';
    if (!deptMap[dept]) deptMap[dept] = { department: dept, count: 0, totalValue: 0 };
    deptMap[dept].count++;
    deptMap[dept].totalValue += parseFloat(a.value) || 0;
  });

  renderCategoryBars(Object.values(catMap));
  renderDepartmentSummary(Object.values(deptMap));
}

function renderCategoryBars(byCat) {
  const container = document.getElementById('categoryBreakdownBars');
  if (!container) return;

  const total = byCat.reduce((sum, c) => sum + c.count, 0) || 1;
  if (byCat.length === 0) {
    container.innerHTML =
      '<div style="font-size:12px; color:var(--text-muted);">Sin activos registrados.</div>';
    return;
  }

  container.innerHTML = byCat
    .map((c) => {
      const pct = Math.round((c.count / total) * 100);
      return `
      <div class="chart-bar-row">
        <div class="chart-bar-header">
          <span style="text-transform:capitalize; font-weight:600;">${escapeHtml(c.category)}</span>
          <span style="color:var(--text-muted);">${c.count} uds (${pct}%) — ${formatCurrency(
        c.totalValue || 0
      )}</span>
        </div>
        <div class="chart-bar-track">
          <div class="chart-bar-fill" style="width:${pct}%;"></div>
        </div>
      </div>
    `;
    })
    .join('');
}

function renderDepartmentSummary(byDept) {
  const container = document.getElementById('departmentSummaryTable');
  if (!container) return;

  if (byDept.length === 0) {
    container.innerHTML =
      '<div style="font-size:12px; color:var(--text-muted);">Sin datos departamentales.</div>';
    return;
  }

  container.innerHTML = `
    <table class="print-preview-table">
      <thead>
        <tr>
          <th>DEPARTAMENTO / DIRECCIÓN</th>
          <th style="text-align:right;">CANT.</th>
          <th style="text-align:right;">VALOR</th>
        </tr>
      </thead>
      <tbody>
        ${byDept
          .map(
            (d) => `
          <tr>
            <td>${escapeHtml(d.department)}</td>
            <td class="mono" style="text-align:right; font-weight:600;">${d.count}</td>
            <td class="mono" style="text-align:right;">${formatCurrency(d.totalValue || 0)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

/**
 * Carga mantenimientos reales desde la base de datos.
 */
export async function loadMaintenances() {
  try {
    cachedMaintenances = await apiGet('/api/maintenances');
  } catch {
    cachedMaintenances = [];
  }
  return cachedMaintenances;
}

export function openMaintenanceModal() {
  const form = document.getElementById('maintenanceForm');
  if (form) form.reset();

  const dateEl = document.getElementById('mntDate');
  if (dateEl) dateEl.value = new Date().toISOString().split('T')[0];

  const assetSelect = document.getElementById('mntAssetId');
  if (assetSelect) {
    assetSelect.innerHTML = '<option value="">— No vinculado / General —</option>';
    (state.assets || []).forEach((a) => {
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = `${a.code} — ${a.name}`;
      assetSelect.appendChild(opt);
    });
  }

  const modal = document.getElementById('maintenanceModal');
  if (modal) modal.classList.add('active');
}

export function closeMaintenanceModal() {
  const modal = document.getElementById('maintenanceModal');
  if (modal) modal.classList.remove('active');
}

export function onMaintenanceAssetChange(assetId) {
  const a = (state.assets || []).find((x) => x.id === assetId);
  if (!a) return;
  const specEl = document.getElementById('mntSpec');
  const codeEl = document.getElementById('mntAssetCode');
  const locEl = document.getElementById('mntLocationOrType');
  if (specEl && !specEl.value) specEl.value = a.name;
  if (codeEl) codeEl.value = a.code;
  if (locEl && !locEl.value) locEl.value = a.department;
}

export async function handleMaintenanceSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();

  const payload = {
    scope: document.getElementById('mntScope')?.value || 'muebles',
    assetId: document.getElementById('mntAssetId')?.value || null,
    assetCode: document.getElementById('mntAssetCode')?.value.trim() || '',
    specification: document.getElementById('mntSpec')?.value.trim() || '',
    locationOrType: document.getElementById('mntLocationOrType')?.value.trim() || '',
    maintenanceType: document.getElementById('mntType')?.value || 'correctivo',
    activity: document.getElementById('mntActivity')?.value.trim() || '',
    materials: document.getElementById('mntMaterials')?.value.trim() || '',
    costBs: Math.max(0, parseFloat(document.getElementById('mntCostBs')?.value) || 0),
    maintenanceDate:
      document.getElementById('mntDate')?.value || new Date().toISOString().split('T')[0],
    notes: '',
  };

  if (!payload.specification || !payload.activity) {
    showToast('Complete especificación y actividad realizada.', 'warning');
    return;
  }

  try {
    await apiPost('/api/maintenances', payload);
    showToast('Mantenimiento SUDEBIP registrado en la base de datos.', 'success');
    closeMaintenanceModal();
    await loadMaintenances();
    updateReportFilter();
  } catch (err) {
    showToast(err.message || 'Error al registrar mantenimiento.', 'error');
  }
}

export async function deleteMaintenanceRecord(maintId) {
  showConfirmModal({
    title: 'Eliminar Registro de Mantenimiento',
    message: '¿Confirma la eliminación de este registro de mantenimiento SUDEBIP?',
    confirmText: 'Eliminar',
    isDanger: true,
    onConfirm: async () => {
      try {
        await apiDelete(`/api/maintenances/${maintId}`);
        showToast('Registro de mantenimiento eliminado.', 'info');
        await loadMaintenances();
        updateReportFilter();
      } catch (err) {
        showToast(err.message || 'Error al eliminar mantenimiento.', 'error');
      }
    },
  });
}

/**
 * Carga la bitácora de auditoría paginada desde FastAPI.
 */
export async function loadAuditLog(page = 1) {
  const canAudit = ['presidencia', 'bienes_nacionales', 'admin'].includes(
    state.currentUser?.role
  );
  if (!canAudit) {
    cachedAuditItems = [];
    renderAuditLogTable();
    return;
  }

  try {
    const actionFilter = document.getElementById('auditActionFilter')?.value || '';
    const query = document.getElementById('auditSearchInput')?.value.trim() || '';
    const res = await apiGet('/api/reports/audit-log', {
      page,
      limit: 30,
      action: actionFilter || undefined,
      q: query || undefined,
    });
    cachedAuditItems = res.items || [];
    auditCurrentPage = res.page || 1;
    auditTotalPages = res.pages || 1;
  } catch (err) {
    console.error('Error al cargar bitácora:', err);
    cachedAuditItems = [];
  }
  renderAuditLogTable();
}

export function changeAuditPage(delta) {
  const target = auditCurrentPage + delta;
  if (target < 1 || target > auditTotalPages) return;
  loadAuditLog(target);
}

export function renderAuditLogTable() {
  const tbody = document.getElementById('auditTableBody');
  if (!tbody) return;

  const pageInfo = document.getElementById('auditPageInfo');
  const prevBtn = document.getElementById('btnAuditPrev');
  const nextBtn = document.getElementById('btnAuditNext');
  if (pageInfo) pageInfo.textContent = `Página ${auditCurrentPage} de ${auditTotalPages}`;
  if (prevBtn) prevBtn.disabled = auditCurrentPage <= 1;
  if (nextBtn) nextBtn.disabled = auditCurrentPage >= auditTotalPages;

  if (cachedAuditItems.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center; padding:25px; color:var(--text-muted);">
          No hay registros de auditoría que coincidan con el filtro aplicado.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = cachedAuditItems
    .map((entry) => {
      const act = entry.action || '';
      let badgeCls = 'badge-system';
      if (/TRASPASO|FIRMA|TRANSFER/.test(act)) badgeCls = 'badge-transfer';
      else if (/ACTIVO|ASSET|MANTENIMIENTO/.test(act)) badgeCls = 'badge-asset';
      else if (/USUARIO|USER/.test(act)) badgeCls = 'badge-user';

      return `
      <tr>
        <td class="mono" style="font-size:11.5px; white-space:nowrap;">${formatDateTime(entry.timestamp)}</td>
        <td>
          <strong>${escapeHtml(entry.userName || entry.username)}</strong>
          <div class="mono" style="font-size:10px; color:var(--text-dim);">@${escapeHtml(entry.username)}</div>
        </td>
        <td class="mono" style="font-size:11px; color:var(--text-muted); text-transform:uppercase;">${escapeHtml(entry.userRole || 'sistema')}</td>
        <td><span class="audit-action-badge ${badgeCls}">${escapeHtml(act)}</span></td>
        <td style="font-size:12px; color:var(--text-main);">${escapeHtml(entry.details || '')}</td>
      </tr>
    `;
    })
    .join('');
}

function getFilteredReportAssets() {
  const reportType = document.getElementById('reportFilterType')?.value || 'general';
  const dept = document.getElementById('reportFilterDept')?.value || '';
  const cat = document.getElementById('reportFilterCat')?.value || '';
  const status = document.getElementById('reportFilterStatus')?.value || '';
  const dateFrom = document.getElementById('reportDateFrom')?.value || '';
  const dateTo = document.getElementById('reportDateTo')?.value || '';

  return (state.assets || []).filter((a) => {
    if (reportType === 'mantenimiento' && a.status !== 'mantenimiento') return false;
    if (
      reportType === 'desincorporados' &&
      a.status !== 'dañado' &&
      a.status !== 'desincorporado'
    ) {
      return false;
    }

    if (dept && a.department !== dept) return false;
    if (cat && a.category !== cat) return false;
    if (status && a.status !== status) return false;

    if (dateFrom && a.acquisitionDate && a.acquisitionDate < dateFrom) return false;
    if (dateTo && a.acquisitionDate && a.acquisitionDate > dateTo) return false;

    return true;
  });
}

function renderMaintenancePreviewRows(scope) {
  const rows = cachedMaintenances.filter((m) => m.scope === scope);
  if (rows.length === 0) {
    return `<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-muted);">Sin mantenimientos registrados en esta categoría. Use "+ Registrar Mantenimiento".</td></tr>`;
  }
  const canDelete = ['admin', 'bienes_nacionales', 'presidencia'].includes(
    state.currentUser?.role
  );

  return rows
    .map((m) => {
      const mLabel = m.maintenanceType === 'preventivo' ? 'Mant. Preventivo' : 'Mant. Correctivo';
      const delBtn = canDelete
        ? `<button type="button" class="action-icon-btn act-red" onclick="deleteMaintenanceRecord('${escapeHtml(m.id)}')" title="Eliminar" style="margin-left:6px;">✕</button>`
        : '';
      if (scope === 'muebles') {
        return `<tr>
          <td>${escapeHtml(m.specification)}</td>
          <td class="mono">${escapeHtml(m.assetCode || '—')}</td>
          <td>${mLabel}</td>
          <td>${escapeHtml(m.activity)}</td>
          <td>${escapeHtml(m.materials || '—')}</td>
          <td class="mono" style="text-align:right;">${formatBs(m.costBs)}</td>
          <td class="mono">${formatDate(m.maintenanceDate)} ${delBtn}</td>
        </tr>`;
      }
      return `<tr>
        <td>${escapeHtml(m.locationOrType || '—')}</td>
        <td>${escapeHtml(m.specification)}</td>
        <td class="mono">${escapeHtml(m.assetCode || '—')}</td>
        <td>${mLabel}</td>
        <td>${escapeHtml(m.activity)}</td>
        <td>${escapeHtml(m.materials || '—')}</td>
        <td class="mono" style="text-align:right;">${formatBs(m.costBs)}</td>
        <td class="mono">${formatDate(m.maintenanceDate)} ${delBtn}</td>
      </tr>`;
    })
    .join('');
}

export function updateReportFilter() {
  const thead = document.getElementById('printPreviewTableHead');
  const tbody = document.getElementById('printPreviewTableBody');
  if (!tbody) return;

  const reportType = document.getElementById('reportFilterType')?.value || 'general';

  if (reportType === 'ficha_muebles') {
    const countEl = document.getElementById('previewCountBadge');
    const valEl = document.getElementById('previewValuationBadge');
    const mRows = cachedMaintenances.filter((m) => m.scope === 'muebles');
    if (countEl) countEl.textContent = `FICHA SUDEBIP: BIENES MUEBLES (${mRows.length} REG.)`;
    if (valEl) valEl.textContent = `ENTE: FUNDACREDESA · RGBP: NAC-EJE-FUE-00439`;
    if (thead) {
      thead.innerHTML = `
        <tr style="background:#002060; color:#fff;">
          <th>ESPECIFICACIÓN DEL MUEBLE</th>
          <th>CÓDIGO BIEN</th>
          <th>TIPO MANTENIMIENTO</th>
          <th>ACTIVIDAD REALIZADA</th>
          <th>MATERIALES EMPLEADOS</th>
          <th style="text-align:right;">COSTO (Bs.)</th>
          <th>FECHA MTTO.</th>
        </tr>
      `;
    }
    tbody.innerHTML = renderMaintenancePreviewRows('muebles');
    return;
  } else if (reportType === 'ficha_inmuebles') {
    const countEl = document.getElementById('previewCountBadge');
    const valEl = document.getElementById('previewValuationBadge');
    const mRows = cachedMaintenances.filter((m) => m.scope === 'inmuebles');
    if (countEl) countEl.textContent = `FICHA SUDEBIP: INMUEBLES (${mRows.length} REG.)`;
    if (valEl) valEl.textContent = `INMUEBLE: 04927 · QTA CALEI ALTAMIRA`;
    if (thead) {
      thead.innerHTML = `
        <tr style="background:#002060; color:#fff;">
          <th>UBICACIÓN GEORREFERENCIADA</th>
          <th>ESPECIFICACIÓN INMUEBLE</th>
          <th>CÓDIGO BIEN</th>
          <th>TIPO MTTO.</th>
          <th>ACTIVIDAD REALIZADA</th>
          <th>MATERIALES EMPLEADOS</th>
          <th style="text-align:right;">COSTO (Bs.)</th>
          <th>FECHA</th>
        </tr>
      `;
    }
    tbody.innerHTML = renderMaintenancePreviewRows('inmuebles');
    return;
  } else if (reportType === 'ficha_transporte') {
    const countEl = document.getElementById('previewCountBadge');
    const valEl = document.getElementById('previewValuationBadge');
    const mRows = cachedMaintenances.filter((m) => m.scope === 'transporte');
    if (countEl) countEl.textContent = `FICHA SUDEBIP: TRANSPORTE (${mRows.length} REG.)`;
    if (valEl) valEl.textContent = `PARQUE AUTOMOTOR · FUNDACREDESA`;
    if (thead) {
      thead.innerHTML = `
        <tr style="background:#002060; color:#fff;">
          <th>TIPO TRANSPORTE</th>
          <th>ESPECIFICACIÓN DEL TRANSPORTE</th>
          <th>CÓDIGO BIEN</th>
          <th>TIPO MTTO.</th>
          <th>ACTIVIDAD REALIZADA</th>
          <th>MATERIALES EMPLEADOS</th>
          <th style="text-align:right;">COSTO (Bs.)</th>
          <th>FECHA</th>
        </tr>
      `;
    }
    tbody.innerHTML = renderMaintenancePreviewRows('transporte');
    return;
  }

  const assets = getFilteredReportAssets();

  const showSerial = document.getElementById('chkPrintSerial')?.checked ?? true;
  const showDept = document.getElementById('chkPrintDept')?.checked ?? true;
  const showCustodio = document.getElementById('chkPrintCustodio')?.checked ?? true;
  const showValor = document.getElementById('chkPrintValor')?.checked ?? true;
  const showFecha = document.getElementById('chkPrintFecha')?.checked ?? true;
  const showObs = document.getElementById('chkPrintObs')?.checked ?? true;

  const countEl = document.getElementById('previewCountBadge');
  if (countEl) countEl.textContent = `${assets.length} ACTIVOS SELECCIONADOS`;

  const totalVal = assets.reduce((acc, a) => acc + (parseFloat(a.value) || 0), 0);
  const valEl = document.getElementById('previewValuationBadge');
  if (valEl) valEl.textContent = `VALOR TOTAL ESTIMADO: ${formatCurrency(totalVal)}`;

  if (thead) {
    thead.innerHTML = `
      <tr>
        <th>CÓDIGO</th>
        <th>BIEN NACIONAL</th>
        ${showSerial ? '<th>SERIAL</th>' : ''}
        ${showDept ? '<th>DEPARTAMENTO</th>' : ''}
        ${showCustodio ? '<th>CUSTODIO</th>' : ''}
        <th>ESTADO</th>
        ${showValor ? '<th style="text-align:right;">VALOR</th>' : ''}
        ${showFecha ? '<th>FECHA ADQ.</th>' : ''}
        ${showObs ? '<th>OBSERVACIONES</th>' : ''}
      </tr>
    `;
  }

  const colCount =
    3 +
    (showSerial ? 1 : 0) +
    (showDept ? 1 : 0) +
    (showCustodio ? 1 : 0) +
    (showValor ? 1 : 0) +
    (showFecha ? 1 : 0) +
    (showObs ? 1 : 0);

  if (assets.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${colCount}" style="text-align:center; padding:32px; color:var(--text-muted);">
          No hay activos que coincidan con los filtros seleccionados para este reporte.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = assets
    .map(
      (a) => `
    <tr>
      <td class="mono" style="font-weight:700; white-space:nowrap;">${escapeHtml(a.code)}</td>
      <td><strong>${escapeHtml(a.name)}</strong></td>
      ${showSerial ? `<td class="mono">${escapeHtml(a.serial || 'S/N')}</td>` : ''}
      ${showDept ? `<td>${escapeHtml(a.department)}</td>` : ''}
      ${showCustodio ? `<td>${escapeHtml(a.responsible || 'Sin asignar')}</td>` : ''}
      <td><span class="status-indicator-tag ${
        a.status === 'operativo' ? 'ok' : a.status === 'mantenimiento' ? 'warn' : 'err'
      }">${escapeHtml(capitalize(a.status || 'operativo'))}</span></td>
      ${showValor ? `<td class="mono" style="text-align:right;">${formatCurrency(a.value || 0)}</td>` : ''}
      ${showFecha ? `<td class="mono">${formatDate(a.acquisitionDate)}</td>` : ''}
      ${showObs ? `<td style="max-width:220px;">${escapeHtml(a.notes || '')}</td>` : ''}
    </tr>
  `
    )
    .join('');
}

export function applyReportFilters() {
  updateReportFilter();
}

export function printFilteredReport() {
  const reportType = document.getElementById('reportFilterType')?.value || 'general';

  if (reportType === 'ficha_muebles') {
    printFichaMantenimiento('muebles');
    return;
  }
  if (reportType === 'ficha_inmuebles') {
    printFichaMantenimiento('inmuebles');
    return;
  }
  if (reportType === 'ficha_transporte') {
    printFichaMantenimiento('transporte');
    return;
  }

  const assets = getFilteredReportAssets();
  const dept = document.getElementById('reportFilterDept')?.value || 'TODAS LAS DIRECCIONES';

  const titleEl = document.getElementById('actaPrintReportTitle');
  const dateEl = document.getElementById('actaPrintDate');
  const filtersBox = document.getElementById('actaPrintFiltersBox');
  const tableContainer = document.getElementById('actaTableContainer');

  const typeTitles = {
    general: 'ACTA OFICIAL DE VERIFICACIÓN E INSPECCIÓN FÍSICA — INVENTARIO GENERAL',
    departamento: `ACTA OFICIAL DE INVENTARIO PATRIMONIAL — ${dept.toUpperCase()}`,
    mantenimiento: 'ACTA OFICIAL DE BIENES EN MANTENIMIENTO TÉCNICO PREVENTIVO/CORRECTIVO',
    desincorporados: 'ACTA OFICIAL DE BIENES DAÑADOS O EN PROCESO DE DESINCORPORACIÓN',
    traspasos: 'RELACIÓN CONSOLIDADA DE BIENES Y TRASPASOS DEL PERÍODO',
  };

  if (titleEl) titleEl.textContent = typeTitles[reportType] || typeTitles.general;
  if (dateEl) dateEl.textContent = `FECHA DE EMISIÓN: ${formatDateTime(new Date().toISOString())}`;

  if (filtersBox) {
    filtersBox.innerHTML = `
      <span>PARÁMETROS DEL ACTA: ${escapeHtml(dept.toUpperCase())} (${assets.length} BIENES)</span>
      <span id="actaFolioCode">FOLIO: ACTA-INV-${new Date().getFullYear()}-${String(assets.length).padStart(4, '0')}</span>
    `;
  }

  const headHtml = document.getElementById('printPreviewTableHead')?.innerHTML || '';
  const bodyHtml = document.getElementById('printPreviewTableBody')?.innerHTML || '';
  if (tableContainer) {
    tableContainer.innerHTML = `
      <table class="inventory-table" style="width:100%; border-collapse:collapse; border:1px solid #000;">
        <thead>${headHtml}</thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;
  }

  const styleLandscape = document.getElementById('printLandscapeStyle');
  if (styleLandscape) styleLandscape.textContent = '@page { size: auto; margin: 8mm; }';

  document.body.classList.remove(
    'printing-transfer',
    'printing-ficha-muebles',
    'printing-ficha-inmuebles',
    'printing-ficha-transporte'
  );
  document.body.classList.add('printing-report');

  const cleanup = () => {
    document.body.classList.remove('printing-report');
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  setTimeout(cleanup, 1200);
}

export function printOfficialActa() {
  printFilteredReport();
}

export async function exportDatabaseCSV() {
  try {
    const dept = document.getElementById('reportFilterDept')?.value;
    const cat = document.getElementById('reportFilterCat')?.value;
    const status = document.getElementById('reportFilterStatus')?.value;

    const params = {};
    if (dept) params.department = dept;
    if (cat) params.category = cat;
    if (status) params.status = status;

    const blob = await apiGetBlob('/api/reports/export/csv', params);
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventario_fundacredesa_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showToast('Archivo CSV generado y descargado exitosamente.', 'success');
  } catch (err) {
    showToast(err.message || 'Error al generar la exportación CSV.', 'error');
  }
}

export async function exportDatabaseJSON() {
  try {
    let data;
    if (['admin', 'presidencia'].includes(state.currentUser?.role)) {
      data = await apiGet('/api/reports/backup');
    } else {
      data = {
        institucion: 'FUNDACREDESA',
        sistema: 'Control de Bienes Nacionales',
        exportDate: new Date().toISOString(),
        assets: state.assets || [],
        transfers: state.transfers || [],
      };
    }

    const jsonStr = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_fundacredesa_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showToast('Respaldo JSON generado correctamente.', 'success');
  } catch (err) {
    showToast(err.message || 'Error al generar el respaldo JSON.', 'error');
  }
}

/**
 * Importa y restaura activos reales en SQLite mediante POST /api/reports/restore.
 */
export function handleJSONImport(event) {
  const file = event?.target?.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      const assets = Array.isArray(parsed.assets) ? parsed.assets : null;
      if (!assets || assets.length === 0) {
        showToast('El archivo JSON no contiene un listado válido de activos.', 'warning');
        return;
      }

      showConfirmModal({
        title: 'Restaurar / Fusionar Respaldo JSON',
        message: `Se detectaron ${assets.length} activos en "${file.name}". ¿Desea importarlos y actualizarlos en la base de datos?`,
        confirmText: 'Importar a Base de Datos',
        onConfirm: async () => {
          try {
            const res = await apiPost('/api/reports/restore', {
              assets,
              mode: 'merge',
            });
            const notice = document.getElementById('importNotice');
            if (notice) notice.textContent = res.message;
            showToast(res.message, 'success');
            if (window.loadAssets) await window.loadAssets();
          } catch (err) {
            showToast(err.message || 'Error al restaurar respaldo JSON.', 'error');
          }
        },
      });
    } catch {
      showToast('El archivo seleccionado no es un respaldo JSON válido.', 'error');
    } finally {
      event.target.value = '';
    }
  };
  reader.readAsText(file);
}

/**
 * Exporta la bitácora de auditoría real en CSV desde /api/reports/audit-log/export/csv.
 */
export async function exportAuditLogCSV() {
  try {
    const action = document.getElementById('auditActionFilter')?.value || '';
    const blob = await apiGetBlob('/api/reports/audit-log/export/csv', {
      action: action || undefined,
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bitacora_auditoria_fundacredesa_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showToast('Bitácora de auditoría exportada en CSV.', 'success');
  } catch (err) {
    showToast(err.message || 'Error al exportar bitácora CSV.', 'error');
  }
}

/**
 * Imprime la Ficha Oficial SUDEBIP alimentada con registros reales de BD.
 * @param {'muebles'|'inmuebles'|'transporte'} tipo
 */
export async function printFichaMantenimiento(tipo) {
  await loadMaintenances();

  const claseMap = {
    muebles: 'printing-ficha-muebles',
    inmuebles: 'printing-ficha-inmuebles',
    transporte: 'printing-ficha-transporte',
  };

  const rows = cachedMaintenances.filter((m) => m.scope === tipo);
  const bodyIdMap = {
    muebles: 'fichaMueblesTableBody',
    inmuebles: 'fichaInmueblesTableBody',
    transporte: 'fichaTransporteTableBody',
  };

  const tbody = document.getElementById(bodyIdMap[tipo]);
  if (tbody) {
    const colSpan = tipo === 'muebles' ? 7 : 8;
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center; padding:12px;">Sin registros de mantenimiento cargados.</td></tr>`;
    } else {
      tbody.innerHTML = rows
        .map((m) => {
          const mLabel =
            m.maintenanceType === 'preventivo' ? 'Mant. Preventivo' : 'Mant. Correctivo';
          if (tipo === 'muebles') {
            return `<tr>
              <td>${escapeHtml(m.specification)}</td>
              <td style="font-family:monospace; text-align:center;">${escapeHtml(m.assetCode || '—')}</td>
              <td style="text-align:center;">${mLabel}</td>
              <td>${escapeHtml(m.activity)}</td>
              <td>${escapeHtml(m.materials || '—')}</td>
              <td style="text-align:right; font-family:monospace; font-weight:600;">${formatBs(m.costBs)}</td>
              <td style="text-align:center; font-family:monospace;">${formatDate(m.maintenanceDate)}</td>
            </tr>`;
          }
          return `<tr>
            <td style="text-align:center;">${escapeHtml(m.locationOrType || '—')}</td>
            <td>${escapeHtml(m.specification)}</td>
            <td style="font-family:monospace; text-align:center;">${escapeHtml(m.assetCode || '—')}</td>
            <td style="text-align:center;">${mLabel}</td>
            <td>${escapeHtml(m.activity)}</td>
            <td>${escapeHtml(m.materials || '—')}</td>
            <td style="text-align:right; font-family:monospace; font-weight:600;">${formatBs(m.costBs)}</td>
            <td style="text-align:center; font-family:monospace;">${formatDate(m.maintenanceDate)}</td>
          </tr>`;
        })
        .join('');
    }
  }

  const clase = claseMap[tipo];
  if (!clase) return;

  let styleLandscape = document.getElementById('printLandscapeStyle');
  if (!styleLandscape) {
    styleLandscape = document.createElement('style');
    styleLandscape.id = 'printLandscapeStyle';
    document.head.appendChild(styleLandscape);
  }
  styleLandscape.textContent = '@page { size: landscape; margin: 8mm; }';

  document.body.classList.remove(
    'printing-report',
    'printing-transfer',
    'printing-ficha-muebles',
    'printing-ficha-inmuebles',
    'printing-ficha-transporte'
  );
  document.body.classList.add(clase);

  const cleanup = () => {
    document.body.classList.remove(clase);
    if (styleLandscape) styleLandscape.textContent = '@page { size: auto; margin: 8mm; }';
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  setTimeout(cleanup, 1200);
}
