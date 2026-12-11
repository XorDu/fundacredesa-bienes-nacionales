/**
 * @fileoverview Protocolo institucional de traspaso de bienes nacionales de FUNDACREDESA.
 * Gobierna el flujo estricto de 4 firmas digitales HMAC-SHA256, separación de funciones,
 * bloqueo de traspasos paralelos, bandeja de firmas pendientes y actas imprimibles.
 */

import { apiGet, apiPost } from './api.js';
import { state } from './state.js';
import {
  escapeHtml,
  capitalize,
  formatCurrency,
  formatDate,
  formatDateTime,
  showToast,
  showConfirmModal,
} from './utils.js';
import { FUNDA_DEPARTMENTS } from './departments.js';

const ALL_SLOTS = ['presidencia', 'emisor', 'receptor', 'bienes_nacionales'];

export async function loadTransfers() {
  try {
    const transfers = await apiGet('/api/transfers');
    state.transfers = transfers;
    updateTransferMetrics();
    renderTransfersTable();
    updateNavBadges();
    return transfers;
  } catch (err) {
    console.error('Error al cargar traspasos:', err);
    showToast('Error de sincronización con el registro de traspasos.', 'error');
    return state.transfers || [];
  }
}

export function updateTransferMetrics() {
  const transfers = state.transfers || [];
  const total = transfers.length;
  const pending = transfers.filter(
    (t) => t.status === 'iniciado' || t.status === 'en_proceso'
  ).length;
  const completed = transfers.filter((t) => t.status === 'completado').length;
  const cancelled = transfers.filter((t) => t.status === 'cancelado').length;

  const setT = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setT('statTransfersTotal', total);
  setT('statTransfersPending', pending);
  setT('statTransfersCompleted', completed);
  setT('statTransfersCancelled', cancelled);
}

/**
 * Determina si el usuario actual tiene alguna firma pendiente válida en un traspaso.
 */
function hasPendingSignatureForUser(transfer) {
  return ALL_SLOTS.some((slot) => canCurrentUserSign(transfer, slot));
}

export function updateNavBadges() {
  const badge = document.getElementById('navTransferBadge');
  if (!badge) return;

  const transfers = state.transfers || [];
  const mineCount = transfers.filter((t) => hasPendingSignatureForUser(t)).length;
  const pendingTotal = transfers.filter(
    (t) => t.status === 'iniciado' || t.status === 'en_proceso'
  ).length;

  const displayCount = mineCount > 0 ? mineCount : pendingTotal;
  badge.textContent = displayCount;
  badge.title =
    mineCount > 0
      ? `${mineCount} traspaso(s) esperando su firma`
      : `${pendingTotal} traspaso(s) en trámite`;

  if (displayCount > 0) {
    badge.classList.remove('empty');
  } else {
    badge.classList.add('empty');
  }
}

export function filterTransfers() {
  renderTransfersTable();
}

export function renderTransfersTable() {
  const tbody = document.getElementById('transfersTableBody');
  if (!tbody) return;

  updateTransferMetrics();

  const query = (document.getElementById('searchTransfersInput')?.value || '')
    .toLowerCase()
    .trim();
  const statusFilter = document.getElementById('filterTransferStatus')?.value || '';
  const deptFilter = document.getElementById('filterTransferDept')?.value || '';
  const onlyMine = document.getElementById('filterTransferPendingMine')?.checked || false;

  const transfers = (state.transfers || []).filter((t) => {
    const matchQuery =
      !query ||
      (t.folio && t.folio.toLowerCase().includes(query)) ||
      (t.transferCode && t.transferCode.toLowerCase().includes(query)) ||
      (t.assetCode && t.assetCode.toLowerCase().includes(query)) ||
      (t.assetName && t.assetName.toLowerCase().includes(query)) ||
      (t.assetSerial && t.assetSerial.toLowerCase().includes(query)) ||
      (t.originDept && t.originDept.toLowerCase().includes(query)) ||
      (t.destDept && t.destDept.toLowerCase().includes(query));

    const matchStatus = !statusFilter || t.status === statusFilter;
    const matchDept =
      !deptFilter || t.originDept === deptFilter || t.destDept === deptFilter;
    const matchMine = !onlyMine || hasPendingSignatureForUser(t);

    return matchQuery && matchStatus && matchDept && matchMine;
  });

  const countEl = document.getElementById('transfersCountInfo');
  if (countEl) {
    countEl.textContent = `${transfers.length} solicitud${transfers.length === 1 ? '' : 'es'}`;
  }

  if (transfers.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding:42px; color:var(--text-muted);">
          <div style="font-size:13px; font-weight:600;">
            No hay solicitudes de traspaso institucional registradas con esos criterios.
          </div>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = transfers
    .map((t, idx) => {
      const sigs = t.signatures || {};
      const signedCount = ALL_SLOTS.filter((s) => sigs[s] && sigs[s].signed).length;

      let statusBadgeClass = 'badge-iniciado';
      let statusLabel = 'Iniciado';
      if (t.status === 'completado') {
        statusBadgeClass = 'badge-completado';
        statusLabel = 'Completado';
      } else if (t.status === 'cancelado') {
        statusBadgeClass = 'badge-cancelado';
        statusLabel = 'Cancelado';
      } else if (signedCount > 0) {
        statusBadgeClass = 'badge-progreso';
        statusLabel = `Firmas (${signedCount}/4)`;
      }

      const requiresMySign = hasPendingSignatureForUser(t);
      const canPrint = canCurrentUserPrintTransfer(t);
      const codeBadge = t.transferCode
        ? `<span class="transfer-code-badge" title="Código de Traspaso">CÓD: ${escapeHtml(t.transferCode)}</span>`
        : '';

      return `
      <tr>
        <td class="row-num-cell" data-label="N°">${idx + 1}</td>
        <td data-label="Folio / Acta">
          <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
            <span class="asset-code-badge" onclick="openTransferDetailModal('${escapeHtml(t.id)}')">
              ${escapeHtml(t.folio)}
            </span>
            ${codeBadge}
            ${
              requiresMySign
                ? '<span class="status-pill status-transfer" title="Requiere su firma">POR FIRMAR</span>'
                : ''
            }
          </div>
        </td>
        <td data-label="Bien Nacional">
          <div style="min-width:0;">
            <div style="font-weight:600; font-size:13px;">${escapeHtml(t.assetName)}</div>
            <div style="font-size:11.5px; color:var(--text-muted); display:flex; flex-wrap:wrap; gap:6px; margin-top:2px;">
              <span style="color:var(--code-accent); font-weight:600;">${escapeHtml(t.assetCode)}</span>
              ${t.assetSerial ? `<span class="asset-serial-tag">S/N: ${escapeHtml(t.assetSerial)}</span>` : ''}
            </div>
          </div>
        </td>
        <td data-label="Ruta">
          <div class="route-cell">
            <span class="route-from">${escapeHtml(t.originDept)}</span>
            <span class="route-arrow">→</span>
            <span class="route-to">${escapeHtml(t.destDept)}</span>
          </div>
        </td>
        <td data-label="Firmas (4)">
          <div style="display:flex; gap:4px; align-items:center;">
            ${ALL_SLOTS.map((s, sIdx) => {
              const isSigned = sigs[s] && sigs[s].signed;
              const slotTitle =
                s === 'presidencia'
                  ? 'Presidencia'
                  : s === 'emisor'
                  ? 'Custodio Emisor'
                  : s === 'receptor'
                  ? 'Custodio Receptor'
                  : 'Bienes Nacionales';
              return `<span class="sig-status-dot ${isSigned ? 'signed' : 'pending'}" title="${slotTitle}: ${
                isSigned ? 'Firmado' : 'Pendiente'
              }">${sIdx + 1}</span>`;
            }).join('')}
            <span style="font-size:11.5px; font-weight:600; margin-left:4px; color:var(--text-muted);">
              ${signedCount}/4
            </span>
          </div>
        </td>
        <td data-label="Estado">
          <span class="badge ${statusBadgeClass}">
            ${statusLabel}
          </span>
        </td>
        <td data-label="Fecha Emisión" style="font-size:12.5px; color:var(--text-muted); font-variant-numeric:tabular-nums;">
          ${formatDate(t.createdAt)}
        </td>
        <td data-label="Acciones" style="text-align:center;">
          <div class="table-actions">
            <button class="action-icon-btn act-teal" onclick="openTransferDetailModal('${escapeHtml(t.id)}')" title="Revisar Actas y Firmas">
              <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            ${
              canPrint
                ? `
              <button class="action-icon-btn act-blue" onclick="printTransferDirect('${escapeHtml(t.id)}')" title="Imprimir Acta Oficial">
                <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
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

function getEligibleTransferAssets() {
  const user = state.currentUser;
  const isSuperUser = user && ['presidencia', 'bienes_nacionales'].includes(user.role);
  const openAssetIds = new Set(
    (state.transfers || [])
      .filter((t) => t.status === 'iniciado' || t.status === 'en_proceso')
      .map((t) => t.assetId)
  );

  return (state.assets || []).filter((a) => {
    if (!isSuperUser && user && a.department !== user.department) return false;
    if (a.status === 'desincorporado') return false;
    if (openAssetIds.has(a.id)) return false;
    return true;
  });
}

export function openNewTransferModal() {
  const user = state.currentUser;
  if (!user) {
    showToast('Debe iniciar sesión para solicitar un traspaso.', 'warning');
    return;
  }

  clearSelectedTransferAsset(false);

  const codeInput = document.getElementById('transferConceptCode');
  if (codeInput) codeInput.value = '';
  const reasonInput = document.getElementById('transferReason');
  if (reasonInput) reasonInput.value = '';
  const notesInput = document.getElementById('transferNotes');
  if (notesInput) notesInput.value = '';

  const destSelect = document.getElementById('transferDestDept');
  if (destSelect) {
    destSelect.innerHTML = '<option value="">Seleccione dependencia destino...</option>';
    FUNDA_DEPARTMENTS.forEach((dept) => {
      if (user.role !== 'presidencia' && dept.name === user.department) return;
      const opt = document.createElement('option');
      opt.value = dept.name;
      opt.textContent = dept.name;
      destSelect.appendChild(opt);
    });
  }

  const modal = document.getElementById('newTransferModal');
  if (modal) modal.classList.add('active');
}

export function openNewTransferForAsset(assetId) {
  const asset = (state.assets || []).find((a) => a.id === assetId);
  const user = state.currentUser;
  const isSuper = user && ['presidencia', 'bienes_nacionales'].includes(user.role);

  if (asset && !isSuper && user && user.department && asset.department !== user.department) {
    showToast(
      `Solo puede transferir bienes de su departamento (${user.department}). Este bien pertenece a ${asset.department}.`,
      'warning'
    );
    return;
  }

  const openExisting = (state.transfers || []).find(
    (t) => t.assetId === assetId && (t.status === 'iniciado' || t.status === 'en_proceso')
  );
  if (openExisting) {
    showToast(`Este bien ya tiene un traspaso en curso (${openExisting.folio}).`, 'warning');
    viewAssetTransfer(openExisting.id);
    return;
  }

  if (window.closeInspectionSidebar) window.closeInspectionSidebar();
  if (window.switchTab) window.switchTab('traspasos');
  openNewTransferModal();
  if (assetId) {
    onTransferAssetSelected(assetId);
  }
}

export function clearSelectedTransferAsset(focusInput = true) {
  const idInput = document.getElementById('transferAssetId');
  const searchInput = document.getElementById('transferAssetSearch');
  const clearBtn = document.getElementById('btnClearTransferAsset');
  const resultsEl = document.getElementById('transferSearchResults');
  const selectedCard = document.getElementById('transferSelectedCard');
  const originDeptInput = document.getElementById('transferOriginDept');
  const originCustInput = document.getElementById('transferOriginCustodian');
  const infoEl = document.getElementById('transferAssetInfo');

  if (idInput) idInput.value = '';
  if (searchInput) searchInput.value = '';
  if (clearBtn) clearBtn.classList.remove('visible');
  if (resultsEl) {
    resultsEl.innerHTML = '';
    resultsEl.classList.remove('open');
  }
  if (selectedCard) {
    selectedCard.innerHTML = '';
    selectedCard.classList.remove('visible');
  }
  if (originDeptInput) originDeptInput.value = '';
  if (originCustInput) originCustInput.value = '';

  const user = state.currentUser;
  const eligibleCount = getEligibleTransferAssets().length;
  const isSuper = user && ['presidencia', 'bienes_nacionales'].includes(user.role);
  if (infoEl) {
    infoEl.textContent = `Escriba en el buscador para consultar (${eligibleCount} bien(es) disponibles${
      !isSuper && user?.department ? ' en ' + user.department : ''
    }).`;
  }

  if (focusInput && searchInput) {
    searchInput.focus();
  }
}

export function filterTransferAssets(query = '') {
  const resultsEl = document.getElementById('transferSearchResults');
  const idInput = document.getElementById('transferAssetId');
  const clearBtn = document.getElementById('btnClearTransferAsset');
  const selectedCard = document.getElementById('transferSelectedCard');
  if (!resultsEl) return;

  const q = (query || '').toLowerCase().trim();

  if (idInput && idInput.value) {
    const selectedAsset = (state.assets || []).find((a) => a.id === idInput.value);
    const expectedText = selectedAsset ? `${selectedAsset.code} — ${selectedAsset.name}` : '';
    if (query.trim() !== expectedText) {
      idInput.value = '';
      if (selectedCard) selectedCard.classList.remove('visible');
      const originDept = document.getElementById('transferOriginDept');
      const originCust = document.getElementById('transferOriginCustodian');
      if (originDept) originDept.value = '';
      if (originCust) originCust.value = '';
    } else {
      resultsEl.classList.remove('open');
      return;
    }
  }

  if (clearBtn) {
    clearBtn.classList.toggle('visible', q.length > 0);
  }

  if (!q) {
    resultsEl.innerHTML = '';
    resultsEl.classList.remove('open');
    return;
  }

  const eligible = getEligibleTransferAssets();
  const matches = eligible.filter(
    (a) =>
      (a.code && a.code.toLowerCase().includes(q)) ||
      (a.name && a.name.toLowerCase().includes(q)) ||
      (a.serial && a.serial.toLowerCase().includes(q)) ||
      (a.brand && a.brand.toLowerCase().includes(q)) ||
      (a.model && a.model.toLowerCase().includes(q))
  );

  if (matches.length === 0) {
    resultsEl.innerHTML =
      '<div class="asset-search-empty">No se encontraron bienes disponibles con ese criterio en su ámbito autorizado.</div>';
    resultsEl.classList.add('open');
    return;
  }

  resultsEl.innerHTML = matches
    .slice(0, 25)
    .map(
      (a) => `
      <div class="asset-search-item" onclick="onTransferAssetSelected('${escapeHtml(a.id)}')">
        <div class="asset-search-item-title">${escapeHtml(a.code)} — ${escapeHtml(a.name)}</div>
        <div class="asset-search-item-meta">
          <span>S/N: ${escapeHtml(a.serial || 'N/A')}</span>
          <span>•</span>
          <span>${escapeHtml(a.department)}</span>
        </div>
      </div>
    `
    )
    .join('');
  resultsEl.classList.add('open');
}

export function onTransferAssetSelected(assetId) {
  const asset = (state.assets || []).find((x) => x.id === assetId);
  if (!asset) return;

  const idInput = document.getElementById('transferAssetId');
  const searchInput = document.getElementById('transferAssetSearch');
  const clearBtn = document.getElementById('btnClearTransferAsset');
  const resultsEl = document.getElementById('transferSearchResults');
  const selectedCard = document.getElementById('transferSelectedCard');
  const originDeptInput = document.getElementById('transferOriginDept');
  const originCustInput = document.getElementById('transferOriginCustodian');
  const destDeptSelect = document.getElementById('transferDestDept');

  if (idInput) idInput.value = asset.id;
  if (searchInput) searchInput.value = `${asset.code} — ${asset.name}`;
  if (clearBtn) clearBtn.classList.add('visible');
  if (resultsEl) {
    resultsEl.innerHTML = '';
    resultsEl.classList.remove('open');
  }

  if (selectedCard) {
    selectedCard.innerHTML = `
      <div>
        <div class="mono" style="font-size:12px; font-weight:700; color:var(--accent);">${escapeHtml(asset.code)}</div>
        <div style="font-size:13px; font-weight:600; color:var(--text-main);">${escapeHtml(asset.name)}</div>
        <div style="font-size:11.5px; color:var(--text-muted);">Serial: ${escapeHtml(asset.serial || 'S/N')} | ${escapeHtml(asset.brand || 'S/M')}</div>
      </div>
      <button type="button" class="btn-secondary" onclick="clearSelectedTransferAsset()">Cambiar</button>
    `;
    selectedCard.classList.add('visible');
  }

  if (originDeptInput) originDeptInput.value = asset.department;
  if (originCustInput) originCustInput.value = asset.responsible || 'Custodio no especificado';

  if (destDeptSelect) {
    destDeptSelect.innerHTML = '<option value="">Seleccione dependencia destino...</option>';
    FUNDA_DEPARTMENTS.forEach((dept) => {
      if (dept.name !== asset.department) {
        const opt = document.createElement('option');
        opt.value = dept.name;
        opt.textContent = dept.name;
        destDeptSelect.appendChild(opt);
      }
    });
  }
}

export function closeNewTransferModal() {
  const modal = document.getElementById('newTransferModal');
  if (modal) modal.classList.remove('active');
}

export async function handleNewTransferSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();

  const assetId = document.getElementById('transferAssetId')?.value;
  const destDept = document.getElementById('transferDestDept')?.value;
  const transferCode = (document.getElementById('transferConceptCode')?.value || '').trim();
  const reason = document.getElementById('transferReason')?.value.trim();
  const notes = document.getElementById('transferNotes')?.value.trim();

  if (!assetId) {
    showToast('Busque y seleccione un bien nacional válido antes de continuar.', 'warning');
    document.getElementById('transferAssetSearch')?.focus();
    return;
  }

  if (!destDept || !reason || reason.length < 5) {
    showToast('Seleccione el departamento receptor e indique una justificación (mín. 5 caracteres).', 'warning');
    return;
  }

  if (transferCode && !/^\d+$/.test(transferCode)) {
    showToast('El código de traspaso debe contener solo números.', 'warning');
    document.getElementById('transferConceptCode')?.focus();
    return;
  }

  try {
    const res = await apiPost('/api/transfers', {
      assetId,
      destDept,
      reason,
      notes,
      transferCode,
    });

    showToast(`Solicitud de traspaso ${res.folio} generada exitosamente.`, 'success');
    closeNewTransferModal();
    await loadTransfers();
    renderTransfersTable();
    openTransferDetailModal(res.id);
  } catch (err) {
    showToast(err.message || 'Error al emitir el traspaso.', 'error');
  }
}

export function openTransferDetailModal(transferId) {
  const t = (state.transfers || []).find((x) => x.id === transferId);
  if (!t) return;

  state.selectedTransferId = transferId;

  const setT = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val || '---';
  };

  setT('detailTransferFolio', t.folio);
  setT('detailAssetName', t.assetName);
  setT('detailAssetCode', t.assetCode);
  setT('detailAssetSerial', t.assetSerial || 'S/N no registrado');
  setT('detailOriginDept', t.originDept);
  setT('detailDestDept', t.destDept);
  setT('detailReason', t.reason);

  const cancelBox = document.getElementById('detailCancelReasonBox');
  if (cancelBox) {
    if (t.status === 'cancelado' && t.cancelReason) {
      cancelBox.style.display = 'block';
      cancelBox.textContent = t.cancelReason;
    } else {
      cancelBox.style.display = 'none';
    }
  }

  const codeBadge = document.getElementById('detailTransferCodeBadge');
  if (codeBadge) {
    if (t.transferCode) {
      codeBadge.textContent = `CÓD. TRASPASO: ${t.transferCode}`;
      codeBadge.style.display = 'inline-flex';
    } else {
      codeBadge.style.display = 'none';
    }
  }

  const statusBadge = document.getElementById('detailTransferStatusBadge');
  if (statusBadge) {
    let cls = 'badge-iniciado';
    let lbl = 'INICIADO';
    if (t.status === 'completado') {
      cls = 'badge-completado';
      lbl = 'COMPLETADO';
    } else if (t.status === 'cancelado') {
      cls = 'badge-cancelado';
      lbl = 'CANCELADO';
    } else if (t.status === 'en_proceso') {
      cls = 'badge-en_proceso';
      lbl = 'EN PROCESO';
    }
    statusBadge.className = `badge-status ${cls}`;
    statusBadge.textContent = lbl;
  }

  renderSignatureCards(t);

  const printBtn = document.getElementById('btnPrintTransferModal');
  if (printBtn) {
    const canPrint = canCurrentUserPrintTransfer(t);
    printBtn.style.display = canPrint ? 'inline-flex' : 'none';
  }

  const cancelBtn = document.getElementById('btnCancelTransferAction');
  if (cancelBtn) {
    const canCancel =
      state.currentUser &&
      ['presidencia', 'bienes_nacionales'].includes(state.currentUser.role) &&
      t.status !== 'completado' &&
      t.status !== 'cancelado';
    cancelBtn.style.display = canCancel ? 'inline-flex' : 'none';
  }

  const modal = document.getElementById('transferDetailModal');
  if (modal) modal.classList.add('active');
}

export function closeTransferDetailModal() {
  const modal = document.getElementById('transferDetailModal');
  if (modal) modal.classList.remove('active');
}

export function renderSignatureCards(transfer) {
  const sigs = transfer.signatures || {};
  const slotMappings = [
    { key: 'presidencia', cardId: 'cardSigPresidencia', badgeId: 'badgeSigPresidencia', contentId: 'contentSigPresidencia' },
    { key: 'emisor', cardId: 'cardSigEmisor', badgeId: 'badgeSigEmisor', contentId: 'contentSigEmisor' },
    { key: 'receptor', cardId: 'cardSigReceptor', badgeId: 'badgeSigReceptor', contentId: 'contentSigReceptor' },
    { key: 'bienes_nacionales', cardId: 'cardSigBienes', badgeId: 'badgeSigBienes', contentId: 'contentSigBienes' },
  ];

  let signedTotal = 0;

  slotMappings.forEach(({ key, cardId, badgeId, contentId }) => {
    const sigData = sigs[key] || {};
    const isSigned = !!sigData.signed;
    if (isSigned) signedTotal++;

    const canSign = canCurrentUserSign(transfer, key);
    const cardEl = document.getElementById(cardId);
    const badgeEl = document.getElementById(badgeId);
    const contentEl = document.getElementById(contentId);

    if (cardEl) {
      cardEl.classList.toggle('is-signed', isSigned);
      cardEl.classList.toggle('signed', isSigned);
    }

    if (badgeEl) {
      badgeEl.className = `badge-status ${isSigned ? 'badge-completado' : 'badge-iniciado'}`;
      badgeEl.textContent = isSigned ? 'Firmado' : 'Pendiente';
    }

    if (contentEl) {
      if (isSigned) {
        contentEl.innerHTML = `
          <div class="sig-card-signer-info">
            <div class="sig-card-signer-name">${escapeHtml(sigData.name || 'Funcionario')}</div>
            <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(sigData.role || '')}</div>
            <div class="sig-card-signer-date">${formatDateTime(sigData.date)}</div>
            <div class="sig-card-signer-hash" title="Sello Criptográfico HMAC-SHA256">${escapeHtml(sigData.hash || '')}</div>
          </div>
        `;
      } else if (canSign) {
        contentEl.innerHTML = `
          <button type="button" class="sig-btn-sign" style="width:100%;" onclick="signTransfer('${escapeHtml(transfer.id)}', '${key}')">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            Rubricar Digitalmente
          </button>
        `;
      } else {
        const waitingMsg =
          key === 'bienes_nacionales' && state.currentUser?.role === 'bienes_nacionales'
            ? 'Requiere 3 firmas previas para validar'
            : 'Pendiente de firma autorizada';
        contentEl.innerHTML = `
          <button type="button" class="sig-btn-sign" style="width:100%;" disabled>
            ${waitingMsg}
          </button>
        `;
      }
    }
  });

  const countEl = document.getElementById('detailSignaturesCount');
  if (countEl) {
    countEl.textContent = `${signedTotal}/4 FIRMADAS`;
  }
}

/**
 * Evalúa las reglas estrictas para determinar si el usuario actual puede firmar una casilla.
 * - Admin NUNCA firma.
 * - Separación de funciones: un usuario no puede firmar 2 casillas de la misma acta.
 * - Bienes Nacionales firma de cierre cuando las otras 3 casillas están firmadas.
 */
export function canCurrentUserSign(transfer, slotKey) {
  const user = state.currentUser;
  if (!user || transfer.status === 'completado' || transfer.status === 'cancelado') {
    return false;
  }

  const sigs = transfer.signatures || {};
  if (sigs[slotKey] && sigs[slotKey].signed) {
    return false;
  }

  if (user.role === 'admin') {
    return false;
  }

  // Evitar que el mismo usuario firme más de una casilla en la misma acta
  const alreadySignedOtherSlot = ALL_SLOTS.some(
    (k) => sigs[k] && sigs[k].signed && sigs[k].name === user.name
  );
  if (alreadySignedOtherSlot) {
    return false;
  }

  if (slotKey === 'presidencia') {
    return user.role === 'presidencia';
  }

  if (slotKey === 'bienes_nacionales') {
    if (user.role !== 'bienes_nacionales') return false;
    return ['presidencia', 'emisor', 'receptor'].every(
      (k) => sigs[k] && sigs[k].signed
    );
  }

  if (slotKey === 'emisor') {
    return user.department === transfer.originDept || user.role === 'presidencia';
  }

  if (slotKey === 'receptor') {
    return user.department === transfer.destDept || user.role === 'presidencia';
  }

  return false;
}

export function canCurrentUserPrintTransfer(transfer) {
  const user = state.currentUser;
  if (!user) return false;

  const sigs = transfer.signatures || {};
  const allSigned = ALL_SLOTS.every((k) => sigs[k] && sigs[k].signed);

  if (allSigned) return true;
  if (['presidencia', 'bienes_nacionales'].includes(user.role)) return true;
  if (user.department === transfer.originDept && sigs.emisor && sigs.emisor.signed) return true;
  if (user.department === transfer.destDept && sigs.receptor && sigs.receptor.signed) return true;

  return false;
}

export async function signTransfer(transferId, slotKey) {
  const t = (state.transfers || []).find((x) => x.id === transferId);
  if (!t) return;

  if (!canCurrentUserSign(t, slotKey)) {
    showToast('No posee los permisos institucionales requeridos para firmar esta casilla.', 'error');
    return;
  }

  try {
    const updated = await apiPost(`/api/transfers/${transferId}/sign`, {
      slot: slotKey,
    });

    showToast('Firma digital registrada con respaldo criptográfico HMAC-SHA256.', 'success');
    await loadTransfers();

    if (updated?.status === 'completado' && window.loadAssets) {
      await window.loadAssets();
    }

    if (state.selectedTransferId === transferId) {
      openTransferDetailModal(transferId);
    }
  } catch (err) {
    showToast(err.message || 'Error al registrar la firma.', 'error');
  }
}

export async function verifyCurrentTransferSignatures() {
  const transferId = state.selectedTransferId;
  if (!transferId) return;
  try {
    const res = await apiGet(`/api/transfers/${transferId}/verify`);
    const slots = Object.entries(res.slots || {});
    const invalid = slots.filter(([, v]) => v.signed && v.valid === false);
    if (invalid.length > 0) {
      showToast('¡Alerta! Se detectó alteración en una firma HMAC.', 'error');
    } else {
      const verified = slots.filter(([, v]) => v.valid === true).length;
      showToast(`Integridad verificada (${verified} sello(s) HMAC-SHA256 auténticos).`, 'success');
    }
  } catch (err) {
    showToast(err.message || 'No se pudo verificar la integridad.', 'error');
  }
}

export function cancelCurrentTransfer() {
  const transferId = state.selectedTransferId;
  const t = (state.transfers || []).find((x) => x.id === transferId);
  if (!t) return;

  const reason = window.prompt(
    `Indique el motivo de anulación para el traspaso ${t.folio} (mínimo 5 caracteres):`,
    'Anulación solicitada por la autoridad competente.'
  );
  if (reason === null) return;
  if (reason.trim().length < 5) {
    showToast('Debe indicar un motivo válido (mínimo 5 caracteres).', 'warning');
    return;
  }

  showConfirmModal({
    title: 'Cancelar Solicitud de Traspaso',
    message: `¿Confirma la anulación definitiva del traspaso ${t.folio}?`,
    confirmText: 'Anular Traspaso',
    isDanger: true,
    onConfirm: async () => {
      try {
        await apiPost(`/api/transfers/${transferId}/cancel`, {
          reason: reason.trim(),
        });
        showToast(`Traspaso ${t.folio} cancelado exitosamente.`, 'info');
        closeTransferDetailModal();
        await loadTransfers();
      } catch (err) {
        showToast(err.message || 'Error al cancelar el traspaso.', 'error');
      }
    },
  });
}

export function viewAssetTransfer(transferId, event) {
  if (event) event.stopPropagation();
  if (window.switchTab) window.switchTab('traspasos');
  openTransferDetailModal(transferId);
}

export function printTransferDirect(transferId) {
  openTransferDetailModal(transferId);
  setTimeout(() => {
    printCurrentTransferActa();
  }, 150);
}

export function printCurrentTransferActa() {
  const transferId = state.selectedTransferId;
  const t = (state.transfers || []).find((x) => x.id === transferId);
  if (!t) return;

  if (!canCurrentUserPrintTransfer(t)) {
    showToast('El acta requiere la rúbrica de su dependencia antes de proceder a la impresión.', 'warning');
    return;
  }

  const asset = (state.assets || []).find((a) => a.id === t.assetId) || {};
  const setP = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val || '---';
  };

  setP('printTransferDate', `FECHA DE EMISIÓN: ${formatDateTime(t.createdAt)}`);
  setP('printTransferFolio', t.folio);
  setP('printTransferStatus', (t.status || 'INICIADO').toUpperCase());

  const conceptWrap = document.getElementById('printTransferConceptCodeWrap');
  const conceptVal = document.getElementById('printTransferConceptCode');
  if (conceptWrap && conceptVal) {
    if (t.transferCode) {
      conceptVal.textContent = t.transferCode;
      conceptWrap.style.display = 'inline';
    } else {
      conceptWrap.style.display = 'none';
    }
  }

  setP('printTransferAssetCode', t.assetCode);
  setP('printTransferAssetCat', capitalize(asset.category || 'Bien Nacional'));
  setP('printTransferAssetName', t.assetName);
  setP('printTransferAssetSerial', t.assetSerial || 'S/N');
  setP(
    'printTransferAssetBrandModel',
    `${asset.brand || 'S/M'} ${asset.model || ''}`.trim()
  );
  setP('printTransferAssetValue', formatCurrency(asset.value || 0));

  setP('printTransferOrigin', t.originDept);
  setP('printTransferDest', t.destDept);
  setP('printTransferReasonText', t.reason);

  const sigs = t.signatures || {};
  const populatePrintSig = (suffix, sigData, defaultName) => {
    if (sigData && sigData.signed) {
      setP(`printSigStatus${suffix}`, 'FIRMADO CONFORME');
      setP(`printSigName${suffix}`, (sigData.name || defaultName).toUpperCase());
      setP(
        `printSigDate${suffix}`,
        `${formatDateTime(sigData.date)} | ${sigData.hash || ''}`
      );
    } else {
      setP(`printSigStatus${suffix}`, 'PENDIENTE DE FIRMA');
      setP(`printSigName${suffix}`, defaultName);
      setP(`printSigDate${suffix}`, 'Sin firma digital registrada');
    }
  };

  populatePrintSig('Presidencia', sigs.presidencia, 'PRESIDENCIA FUNDACREDESA');
  populatePrintSig('Emisor', sigs.emisor, 'CUSTODIO EMISOR');
  populatePrintSig('Receptor', sigs.receptor, 'CUSTODIO RECEPTOR');
  populatePrintSig('Bienes', sigs.bienes_nacionales, 'COORD. BIENES NACIONALES');

  const styleLandscape = document.getElementById('printLandscapeStyle');
  if (styleLandscape) styleLandscape.textContent = '@page { size: auto; margin: 8mm; }';

  document.body.classList.remove(
    'printing-report',
    'printing-ficha-muebles',
    'printing-ficha-inmuebles',
    'printing-ficha-transporte'
  );
  document.body.classList.add('printing-transfer');

  const cleanupPrint = () => {
    document.body.classList.remove('printing-transfer');
  };
  window.addEventListener('afterprint', cleanupPrint, { once: true });
  window.print();
  setTimeout(cleanupPrint, 1200);
}
