/**
 * @fileoverview Funciones auxiliares y de utilidad común para FUNDACREDESA.
 * Proporciona sanitización XSS, formateo, toasts, confirmaciones modales y
 * generador SVG Code-128B offline para etiquetas físicas de Bienes Nacionales.
 */

/**
 * Sanitiza una cadena de texto para prevenir ataques de inyección XSS.
 * @param {string|null|undefined} str - Cadena de texto a escapar.
 * @returns {string} Cadena sanitizada con entidades HTML seguras.
 */
export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatCurrency(value) {
  const num = typeof value === 'number' ? value : parseFloat(value);
  if (isNaN(num)) return '$ 0.00';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatBs(value) {
  const num = typeof value === 'number' ? value : parseFloat(value);
  if (isNaN(num)) return '0,00';
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDate(isoStr) {
  if (!isoStr) return 'N/A';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(isoStr) {
  if (!isoStr) return 'N/A';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function debounce(fn, ms = 250) {
  let timeoutId;
  return function debounced(...args) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn.apply(this, args), ms);
  };
}

export function capitalize(str) {
  if (!str) return '';
  const s = String(str);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function getCategorySvgIcon(cat) {
  switch (cat) {
    case 'computadora':
      return '<svg class="icon" viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
    case 'mobiliario':
      return '<svg class="icon" viewBox="0 0 24 24"><path d="M6 11V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5"/><path d="M4 11h16v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3z"/><path d="M8 15v4M16 15v4"/></svg>';
    case 'impresora':
      return '<svg class="icon" viewBox="0 0 24 24"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';
    case 'servidor':
    case 'telecomunicaciones':
      return '<svg class="icon" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>';
    default:
      return '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  }
}

/**
 * Tabla oficial de patrones Code 128B para generación offline de códigos de barras SVG.
 */
const CODE128_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112'
];

/**
 * Genera un código de barras estándar Code-128B en SVG para etiquetas físicas de bienes.
 * @param {string} text - Código del bien (ej. FUNDA-PC-2026-0001).
 * @returns {string} SVG inline escalable.
 */
export function generateCode128Svg(text) {
  const safe = String(text || 'FUNDACREDESA').replace(/[^\x20-\x7E]/g, '-');
  const codes = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < safe.length; i++) {
    const val = safe.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const bars = [];
  let x = 8;
  codes.forEach((code) => {
    const pat = CODE128_PATTERNS[code] || '';
    for (let j = 0; j < pat.length; j++) {
      const w = parseInt(pat[j], 10);
      if (j % 2 === 0) {
        bars.push(`<rect x="${x}" y="4" width="${w}" height="34" fill="#111827"/>`);
      }
      x += w;
    }
  });
  const totalW = x + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} 48" style="width:100%; max-width:240px; height:48px; background:#fff; border-radius:4px; padding:2px; border:1px solid #cbd5e1;">
    ${bars.join('')}
    <text x="${totalW / 2}" y="46" text-anchor="middle" font-family="monospace" font-size="8" font-weight="700" fill="#111827">${escapeHtml(safe)}</text>
  </svg>`;
}

export function showToast(msg, type = 'info') {
  let container = document.getElementById('toastContainer') || document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const iconMap = {
    success: '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>',
    error: '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    warning: '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info: '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  };
  const icon = iconMap[type] || iconMap.info;

  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <span class="toast-msg">${escapeHtml(msg)}</span>
    <button class="toast-close" type="button" aria-label="Cerrar">&times;</button>
  `;

  const closeBtn = toast.querySelector('.toast-close');
  const removeToast = () => {
    toast.classList.add('toast-hide');
    setTimeout(() => toast.remove(), 250);
  };

  closeBtn.addEventListener('click', removeToast);
  container.appendChild(toast);
  setTimeout(removeToast, 3800);
}

let _activeConfirmCallback = null;

export function showConfirmModal(opts) {
  const modal = document.getElementById('confirmModal');
  if (!modal) {
    if (window.confirm(opts.message || '¿Desea continuar?')) {
      if (opts.onConfirm) opts.onConfirm();
    }
    return;
  }

  const titleEl = document.getElementById('confirmTitle');
  const msgEl = document.getElementById('confirmMsg') || document.getElementById('confirmMessage');
  const btnConfirm = document.getElementById('confirmOkBtn') || document.getElementById('confirmModalBtn');
  const btnCancel = document.getElementById('confirmCancelBtn');

  if (titleEl) {
    const titleSpan = titleEl.querySelector('span');
    if (titleSpan) titleSpan.textContent = opts.title || 'Confirmación Requerida';
    else titleEl.textContent = opts.title || 'Confirmación Requerida';
  }
  if (msgEl) msgEl.textContent = opts.message || '¿Está seguro de continuar?';

  _activeConfirmCallback = typeof opts.onConfirm === 'function' ? opts.onConfirm : null;

  if (btnCancel) btnCancel.textContent = opts.cancelText || 'Cancelar';

  if (btnConfirm) {
    btnConfirm.textContent = opts.confirmText || 'Aceptar';
    if (opts.isDanger) {
      btnConfirm.style.backgroundColor = 'var(--status-err)';
      btnConfirm.style.borderColor = 'var(--status-err-border)';
    } else {
      btnConfirm.style.backgroundColor = 'var(--accent)';
      btnConfirm.style.borderColor = 'var(--accent)';
    }
  }

  modal.classList.add('active');
}

export function closeConfirmModal(accepted = false) {
  const modal = document.getElementById('confirmModal');
  if (modal) modal.classList.remove('active');
  const cb = _activeConfirmCallback;
  _activeConfirmCallback = null;
  if (accepted && cb) {
    cb();
  }
}
