/**
 * @fileoverview Orquestador Principal de la Aplicación FUNDACREDESA.
 * Integra Autenticación, Inventario, Traspasos, Mantenimientos/Reportes y Gemelo Digital 3D.
 */

import {
  initAuth,
  loginUser,
  logoutUser,
  updateUserHeaderWidget,
  openChangePasswordModal,
  closeChangePasswordModal,
  handleChangePasswordSubmit,
  openUserManagementModal,
  closeUserManagementModal,
  handleUserFormSubmit,
  resetUserForm,
  editUser,
  deleteUser,
} from './auth.js';

import {
  loadAssets,
  populateDepartmentDropdowns,
  renderInventoryTable,
  filterAssets,
  clearInventoryFilters,
  updateInventoryMetrics,
  updateFormZonePreview,
  openAddAssetModal,
  openEditAssetModal,
  closeAssetModal,
  handleAssetFormSubmit,
  confirmDeleteAsset,
  selectFormCategory,
  selectFormStatus,
  autoGenerateAssetCode,
  openInspectionSidebar,
  closeInspectionSidebar,
  openInspectionSidebarById,
  focusAssetIn3D,
} from './inventory.js';

import {
  loadTransfers,
  renderTransfersTable,
  updateNavBadges,
  filterTransfers,
  openNewTransferModal,
  openNewTransferForAsset,
  closeNewTransferModal,
  filterTransferAssets,
  onTransferAssetSelected,
  clearSelectedTransferAsset,
  handleNewTransferSubmit,
  openTransferDetailModal,
  closeTransferDetailModal,
  signTransfer,
  verifyCurrentTransferSignatures,
  cancelCurrentTransfer,
  viewAssetTransfer,
  printCurrentTransferActa,
  printTransferDirect,
  canCurrentUserPrintTransfer,
} from './transfers.js';

import {
  renderReportsSection,
  updateReportFilter,
  applyReportFilters,
  printFilteredReport,
  printOfficialActa,
  exportDatabaseCSV,
  exportDatabaseJSON,
  exportAuditLogCSV,
  renderAuditLogTable,
  handleJSONImport,
  loadAuditLog,
  changeAuditPage,
  printFichaMantenimiento,
  openMaintenanceModal,
  closeMaintenanceModal,
  onMaintenanceAssetChange,
  handleMaintenanceSubmit,
  deleteMaintenanceRecord,
} from './reports.js';

import {
  threeEngine,
  setCameraView,
  reset3DCamera,
  focusDepartment3D,
  toggleCategoryVisibility,
  init3DViewer,
} from './viewer3d.js';

import { showToast, showConfirmModal, closeConfirmModal } from './utils.js';
import { state } from './state.js';

export function switchTab(tabId) {
  state.activeTab = tabId;

  document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  document.querySelectorAll('.tab-pane').forEach((pane) => {
    pane.classList.remove('active');
  });

  let paneId = 'paneInventario';
  if (tabId === 'inventario') paneId = 'paneInventario';
  else if (tabId === 'mapa3d') paneId = 'paneMapa3d';
  else if (tabId === 'traspasos') paneId = 'paneTraspasos';
  else if (tabId === 'reportes') paneId = 'paneReportes';

  const activePane = document.getElementById(paneId);
  if (activePane) activePane.classList.add('active');

  if (tabId === 'mapa3d') {
    if (!threeEngine.isReady) {
      setTimeout(() => threeEngine.init('threeCanvasContainer'), 50);
    } else {
      threeEngine.handleResize();
      reset3DCamera();
    }
  } else if (tabId === 'traspasos') {
    renderTransfersTable();
    updateNavBadges();
  } else if (tabId === 'reportes') {
    renderReportsSection();
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  state.theme = theme;
  localStorage.setItem('fundacredesa_theme', theme);

  const labelEl = document.getElementById('themeLabel');
  if (labelEl) {
    labelEl.textContent = theme === 'dark' ? 'Oscuro' : 'Claro';
  }

  if (threeEngine && threeEngine.updateThemePalette) {
    threeEngine.updateThemePalette(theme);
  }
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  applyTheme(next);
}

function startHeaderClock() {
  const clockEl = document.getElementById('clockCaracas');
  if (!clockEl) return;

  function update() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    clockEl.textContent = `${timeStr} VET`;
  }

  update();
  setInterval(update, 1000);
}

function setupGlobalEventListeners() {
  const formDept = document.getElementById('formDepartment');
  if (formDept) {
    formDept.addEventListener('change', (e) => updateFormZonePreview(e.target.value));
  }

  document.addEventListener('click', (e) => {
    const wrap = document.querySelector('.asset-search-wrap');
    const resultsEl = document.getElementById('transferSearchResults');
    if (wrap && resultsEl && !wrap.contains(e.target)) {
      resultsEl.classList.remove('open');
    }
  });

  window.addEventListener('auth:login_success', async () => {
    updateUserHeaderWidget();
    await loadAssets();
    await loadTransfers();
  });
}

// Exposición global controlada para directivas HTML
window.loginUser = loginUser;
window.logoutUser = logoutUser;
window.openChangePasswordModal = openChangePasswordModal;
window.closeChangePasswordModal = closeChangePasswordModal;
window.handleChangePasswordSubmit = handleChangePasswordSubmit;
window.openUserManagementModal = openUserManagementModal;
window.closeUserManagementModal = closeUserManagementModal;
window.handleUserFormSubmit = handleUserFormSubmit;
window.resetUserForm = resetUserForm;
window.editUser = editUser;
window.deleteUser = deleteUser;

window.switchTab = switchTab;
window.toggleTheme = toggleTheme;

window.loadAssets = loadAssets;
window.openAddAssetModal = openAddAssetModal;
window.openEditAssetModal = openEditAssetModal;
window.closeAssetModal = closeAssetModal;
window.handleAssetFormSubmit = handleAssetFormSubmit;
window.confirmDeleteAsset = confirmDeleteAsset;
window.selectFormCategory = selectFormCategory;
window.selectFormStatus = selectFormStatus;
window.autoGenerateAssetCode = autoGenerateAssetCode;
window.filterAssets = filterAssets;
window.clearInventoryFilters = clearInventoryFilters;
window.openInspectionSidebar = openInspectionSidebar;
window.openInspectionSidebarById = openInspectionSidebarById;
window.closeInspectionSidebar = closeInspectionSidebar;
window.focusAssetIn3D = focusAssetIn3D;

window.filterTransfers = filterTransfers;
window.openNewTransferModal = openNewTransferModal;
window.openNewTransferForAsset = openNewTransferForAsset;
window.closeNewTransferModal = closeNewTransferModal;
window.filterTransferAssets = filterTransferAssets;
window.onTransferAssetSelected = onTransferAssetSelected;
window.clearSelectedTransferAsset = clearSelectedTransferAsset;
window.handleNewTransferSubmit = handleNewTransferSubmit;
window.openTransferDetailModal = openTransferDetailModal;
window.closeTransferDetailModal = closeTransferDetailModal;
window.signTransfer = signTransfer;
window.verifyCurrentTransferSignatures = verifyCurrentTransferSignatures;
window.cancelCurrentTransfer = cancelCurrentTransfer;
window.viewAssetTransfer = viewAssetTransfer;
window.printCurrentTransferActa = printCurrentTransferActa;
window.printTransferDirect = printTransferDirect;
window.canCurrentUserPrintTransfer = canCurrentUserPrintTransfer;

window.updateReportFilter = updateReportFilter;
window.printFilteredReport = printFilteredReport;
window.printOfficialActa = printOfficialActa;
window.exportDatabaseCSV = exportDatabaseCSV;
window.exportDatabaseJSON = exportDatabaseJSON;
window.exportAuditLogCSV = exportAuditLogCSV;
window.renderAuditLogTable = renderAuditLogTable;
window.loadAuditLog = loadAuditLog;
window.changeAuditPage = changeAuditPage;
window.handleJSONImport = handleJSONImport;
window.applyReportFilters = applyReportFilters;
window.printFichaMantenimiento = printFichaMantenimiento;
window.openMaintenanceModal = openMaintenanceModal;
window.closeMaintenanceModal = closeMaintenanceModal;
window.onMaintenanceAssetChange = onMaintenanceAssetChange;
window.handleMaintenanceSubmit = handleMaintenanceSubmit;
window.deleteMaintenanceRecord = deleteMaintenanceRecord;

window.setCameraView = setCameraView;
window.reset3DCamera = reset3DCamera;
window.focusDepartment3D = focusDepartment3D;
window.toggleCategoryVisibility = toggleCategoryVisibility;
window.init3DViewer = init3DViewer;

window.showToast = showToast;
window.showConfirmModal = showConfirmModal;
window.closeConfirmModal = closeConfirmModal;
window._state = state;

document.addEventListener('DOMContentLoaded', async () => {
  const savedTheme = localStorage.getItem('fundacredesa_theme') || 'light';
  applyTheme(savedTheme);

  startHeaderClock();
  setupGlobalEventListeners();
  populateDepartmentDropdowns();

  const user = await initAuth();
  if (user && localStorage.getItem('fundacredesa_jwt')) {
    await loadAssets();
    await loadTransfers();
  }
});
