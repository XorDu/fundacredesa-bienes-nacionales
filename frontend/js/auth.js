/**
 * @fileoverview Módulo de Autenticación, Control de Acceso y Gestión de Usuarios.
 * Valida sesiones exclusivamente contra el backend FastAPI (/api/auth y /api/users),
 * sin puertas traseras ni credenciales hardcodeadas en cliente.
 */

import { apiPost, apiPut, apiGet, apiDelete } from './api.js';
import { JWT_KEY, USER_KEY } from './config.js';
import { state } from './state.js';
import { escapeHtml, showToast, showConfirmModal } from './utils.js';
import { FUNDA_DEPARTMENTS } from './departments.js';

function clearLocalSession() {
  localStorage.removeItem(JWT_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('fundacredesa_session');
  state.currentUser = null;
}

/**
 * Inicializa y valida la sesión del usuario contra GET /api/auth/me.
 */
export async function initAuth() {
  const jwtToken = localStorage.getItem(JWT_KEY);
  const overlay = document.getElementById('loginOverlay');

  if (jwtToken) {
    try {
      const user = await apiGet('/api/auth/me');
      state.currentUser = user;
      localStorage.setItem('fundacredesa_session', JSON.stringify(user));
      updateUserHeaderWidget();
      if (overlay) overlay.style.display = 'none';
      return user;
    } catch (e) {
      clearLocalSession();
    }
  } else {
    clearLocalSession();
  }

  if (overlay) overlay.style.display = 'flex';
  updateUserHeaderWidget();
  return null;
}

/**
 * Procesa el inicio de sesión del funcionario contra el servidor.
 * @param {Event} [e] - Evento de envío de formulario.
 */
export async function loginUser(e) {
  if (e && e.preventDefault) e.preventDefault();

  const usernameInput = document.getElementById('loginUsername');
  const passwordInput = document.getElementById('loginPassword');
  const errorMsg = document.getElementById('loginErrorMsg');
  const errorText = document.getElementById('loginErrorText');

  if (!usernameInput || !passwordInput) return;

  const username = usernameInput.value.trim().toLowerCase();
  const password = passwordInput.value;

  if (!username || !password) {
    if (errorMsg) errorMsg.style.display = 'flex';
    if (errorText) errorText.textContent = 'Ingrese usuario y contraseña.';
    return;
  }

  try {
    const res = await apiPost('/api/auth/login', { username, password });
    if (res && res.access_token && res.user) {
      localStorage.setItem(JWT_KEY, res.access_token);
      const user = res.user;
      const sessionData = {
        id: user.id,
        username: user.username,
        name: user.name,
        department: user.department,
        role: user.role,
        loginTime: new Date().toISOString(),
      };

      state.currentUser = sessionData;
      localStorage.setItem('fundacredesa_session', JSON.stringify(sessionData));

      if (errorMsg) errorMsg.style.display = 'none';
      const overlay = document.getElementById('loginOverlay');
      if (overlay) overlay.style.display = 'none';

      usernameInput.value = '';
      passwordInput.value = '';

      updateUserHeaderWidget();
      showToast(`Bienvenido al sistema, ${user.name}`, 'success');

      if (user.role === 'user') {
        const filterDept = document.getElementById('filterDepartment');
        if (filterDept) {
          filterDept.value = user.department;
          if (window.filterAssets) window.filterAssets();
        }
      }

      window.dispatchEvent(new CustomEvent('auth:login_success', { detail: user }));
    }
  } catch (err) {
    if (errorMsg) errorMsg.style.display = 'flex';
    if (errorText) {
      errorText.textContent = err.message || 'Usuario o contraseña incorrectos.';
    }
  }
}

/**
 * Cierra la sesión activa revocando el token JWT en el servidor.
 */
export function logoutUser() {
  showConfirmModal({
    title: 'Cerrar Sesión Activa',
    message: '¿Está seguro de que desea salir del Sistema de Control de Bienes Nacionales?',
    confirmText: 'Cerrar Sesión',
    cancelText: 'Permanecer',
    isDanger: true,
    onConfirm: async () => {
      try {
        await apiPost('/api/auth/logout', {});
      } catch {
        // Si el token ya expiró, procedemos igual con la limpieza local
      }
      clearLocalSession();
      state.assets = [];
      state.transfers = [];
      state.users = [];

      const overlay = document.getElementById('loginOverlay');
      if (overlay) overlay.style.display = 'flex';

      updateUserHeaderWidget();
      showToast('Sesión finalizada correctamente.', 'info');
    },
  });
}

/**
 * Actualiza el widget de funcionario y la visibilidad de controles según RBAC.
 */
export function updateUserHeaderWidget() {
  const widget = document.getElementById('headerUserWidget');
  const avatarEl = document.getElementById('headerUserAvatar');
  const nameEl = document.getElementById('headerUserName');
  const deptEl = document.getElementById('headerUserDept');
  const badgeEl = document.getElementById('headerUserRoleBadge');
  const adminBtn = document.getElementById('btnAdminUsersHeader');

  const u = state.currentUser;
  if (!u) {
    if (widget) widget.style.opacity = '0.5';
    if (adminBtn) adminBtn.style.display = 'none';
    document.querySelectorAll('.requires-privileged, .requires-audit, .requires-backup').forEach((el) => {
      el.style.display = 'none';
    });
    return;
  }

  if (widget) widget.style.opacity = '1';

  const parts = (u.name || 'FN').split(' ').filter((p) => !p.includes('.'));
  const initials = (parts[0] ? parts[0][0] : 'U') + (parts[1] ? parts[1][0] : '');
  if (avatarEl) avatarEl.textContent = initials.toUpperCase() || 'FN';

  if (nameEl) nameEl.textContent = u.name;
  if (deptEl) deptEl.textContent = u.department;

  if (badgeEl) {
    badgeEl.className = `role-badge role-${u.role}`;
    let roleLabel = 'CUSTODIO';
    if (u.role === 'presidencia') roleLabel = 'PRESIDENCIA';
    else if (u.role === 'bienes_nacionales') roleLabel = 'BIENES NACIONALES';
    else if (u.role === 'admin') roleLabel = 'ADMINISTRADOR';
    badgeEl.textContent = roleLabel;
  }

  // Solo admin y presidencia pueden gestionar usuarios (sincronizado con backend)
  if (adminBtn) {
    const canManageUsers = ['presidencia', 'admin'].includes(u.role);
    adminBtn.style.display = canManageUsers ? 'inline-flex' : 'none';
  }

  const isPrivileged = ['presidencia', 'bienes_nacionales', 'admin'].includes(u.role);
  const canAudit = ['presidencia', 'bienes_nacionales', 'admin'].includes(u.role);
  const canBackup = ['presidencia', 'admin'].includes(u.role);

  document.querySelectorAll('.requires-privileged').forEach((el) => {
    el.style.display = isPrivileged ? '' : 'none';
  });
  document.querySelectorAll('.requires-audit').forEach((el) => {
    el.style.display = canAudit ? '' : 'none';
  });
  document.querySelectorAll('.requires-backup').forEach((el) => {
    el.style.display = canBackup ? '' : 'none';
  });
}

/**
 * Abre y cierra el modal de cambio de contraseña personal.
 */
export function openChangePasswordModal() {
  const form = document.getElementById('changePasswordForm');
  if (form) form.reset();
  const modal = document.getElementById('changePasswordModal');
  if (modal) modal.classList.add('active');
}

export function closeChangePasswordModal() {
  const modal = document.getElementById('changePasswordModal');
  if (modal) modal.classList.remove('active');
}

export async function handleChangePasswordSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const currentPassword = document.getElementById('cpCurrentPassword')?.value || '';
  const newPassword = document.getElementById('cpNewPassword')?.value || '';
  const confirmPassword = document.getElementById('cpConfirmPassword')?.value || '';

  if (newPassword.length < 8) {
    showToast('La nueva contraseña debe tener al menos 8 caracteres.', 'warning');
    return;
  }
  if (newPassword !== confirmPassword) {
    showToast('La confirmación no coincide con la nueva contraseña.', 'warning');
    return;
  }

  try {
    await apiPost('/api/auth/change-password', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    closeChangePasswordModal();
    clearLocalSession();
    const overlay = document.getElementById('loginOverlay');
    if (overlay) overlay.style.display = 'flex';
    updateUserHeaderWidget();
    showToast('Contraseña actualizada. Inicie sesión con su nueva clave.', 'success');
  } catch (err) {
    showToast(err.message || 'No se pudo actualizar la contraseña.', 'error');
  }
}

/**
 * Abre el modal institucional de administración de funcionarios y roles.
 */
export async function openUserManagementModal() {
  const u = state.currentUser;
  if (!u || !['presidencia', 'admin'].includes(u.role)) {
    showToast('Acceso restringido: requiere privilegios de Presidencia o Administrador.', 'warning');
    return;
  }

  resetUserForm();
  populateUserDepartmentSelect();
  configureUserRoleOptionsForCurrentUser();
  await loadUsersList();
  renderUsersTable();

  const modal = document.getElementById('userManagementModal');
  if (modal) modal.classList.add('active');
}

function configureUserRoleOptionsForCurrentUser() {
  const roleSelect = document.getElementById('userFormRole');
  if (!roleSelect) return;
  const isPresidencia = state.currentUser?.role === 'presidencia';
  const presOption = roleSelect.querySelector('option[value="presidencia"]');
  if (presOption) {
    presOption.disabled = !isPresidencia;
    presOption.hidden = !isPresidencia;
  }
}

export function closeUserManagementModal() {
  const modal = document.getElementById('userManagementModal');
  if (modal) modal.classList.remove('active');
}

export async function loadUsersList() {
  try {
    const users = await apiGet('/api/users');
    state.users = users;
    return users;
  } catch (err) {
    showToast(err.message || 'No se pudo cargar la lista de usuarios.', 'error');
    return state.users || [];
  }
}

export function populateUserDepartmentSelect() {
  const select = document.getElementById('userFormDepartment');
  if (!select) return;
  select.innerHTML = '';
  FUNDA_DEPARTMENTS.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.name;
    opt.textContent = d.name;
    select.appendChild(opt);
  });
}

export function resetUserForm() {
  const editId = document.getElementById('userFormEditingId');
  const name = document.getElementById('userFormName');
  const user = document.getElementById('userFormUsername');
  const pass = document.getElementById('userFormPassword');
  const role = document.getElementById('userFormRole');
  const title = document.getElementById('userFormTitle');
  const cancelBtn = document.getElementById('btnCancelUserEdit');

  if (editId) editId.value = '';
  if (name) name.value = '';
  if (user) {
    user.value = '';
    user.disabled = false;
  }
  if (pass) {
    pass.value = '';
    pass.required = true;
  }
  if (role) role.value = 'user';
  if (title) title.textContent = 'REGISTRAR NUEVO FUNCIONARIO';
  if (cancelBtn) cancelBtn.style.display = 'none';
}

export function renderUsersTable() {
  const tbody = document.getElementById('usersTableBody');
  const badgeCount = document.getElementById('usersCountBadge');
  if (!tbody) return;

  tbody.innerHTML = '';
  const users = state.users || [];
  const actorIsPresidencia = state.currentUser?.role === 'presidencia';
  if (badgeCount) badgeCount.textContent = `${users.length} USUARIOS REGISTRADOS`;

  users.forEach((u) => {
    const tr = document.createElement('tr');
    const isCurrent = state.currentUser && state.currentUser.username === u.username;
    const isPresidenciaTarget = u.role === 'presidencia';
    const canModifyTarget = actorIsPresidencia || !isPresidenciaTarget;

    const roleBadgeClass = `role-badge role-${u.role}`;
    let roleText = 'Custodio';
    if (u.role === 'presidencia') roleText = 'Presidencia';
    else if (u.role === 'bienes_nacionales') roleText = 'Bienes Nac.';
    else if (u.role === 'admin') roleText = 'Admin';

    tr.innerHTML = `
      <td class="mono" style="font-weight:700;">${escapeHtml(u.username)}</td>
      <td>
        <strong>${escapeHtml(u.name)}</strong>
        ${isCurrent ? '<span style="font-size:9.5px; color:var(--accent); margin-left:4px;">(Usted)</span>' : ''}
      </td>
      <td style="font-size:11px; color:var(--text-muted);">${escapeHtml(u.department)}</td>
      <td><span class="${roleBadgeClass}">${roleText}</span></td>
      <td style="text-align:right; white-space:nowrap;">
        ${
          canModifyTarget
            ? `
          <button class="action-icon-btn" onclick="editUser('${escapeHtml(u.id)}')" title="Editar Funcionario">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
        `
            : ''
        }
        ${
          canModifyTarget && !isCurrent && u.username !== 'presidencia'
            ? `
          <button class="action-icon-btn" onclick="deleteUser('${escapeHtml(u.id)}')" title="Eliminar Funcionario" style="color:var(--status-err);">
            <svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        `
            : ''
        }
      </td>
    `;
    tbody.appendChild(tr);
  });
}

export async function handleUserFormSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();

  const editingId = document.getElementById('userFormEditingId')?.value;
  const name = document.getElementById('userFormName')?.value.trim();
  const username = document.getElementById('userFormUsername')?.value.trim().toLowerCase();
  const password = document.getElementById('userFormPassword')?.value;
  const department = document.getElementById('userFormDepartment')?.value;
  const role = document.getElementById('userFormRole')?.value;

  if (!name || !username || !department || !role) {
    showToast('Por favor complete todos los campos obligatorios.', 'warning');
    return;
  }

  if (password && password.length < 8) {
    showToast('La contraseña debe tener al menos 8 caracteres.', 'warning');
    return;
  }

  try {
    if (editingId) {
      const payload = { name, department, role };
      if (password) payload.password = password;
      await apiPut(`/api/users/${editingId}`, payload);
      showToast(`Funcionario "${name}" actualizado correctamente.`, 'success');
    } else {
      if (!password) {
        showToast('Debe ingresar una contraseña (mínimo 8 caracteres).', 'warning');
        return;
      }
      await apiPost('/api/users', { username, password, name, department, role });
      showToast(`Funcionario "${name}" registrado exitosamente.`, 'success');
    }

    resetUserForm();
    await loadUsersList();
    renderUsersTable();
  } catch (err) {
    showToast(err.message || 'Error al procesar usuario.', 'error');
  }
}

export function editUser(userId) {
  const u = (state.users || []).find((user) => user.id === userId);
  if (!u) return;

  document.getElementById('userFormEditingId').value = u.id;
  document.getElementById('userFormName').value = u.name;
  const usernameInput = document.getElementById('userFormUsername');
  usernameInput.value = u.username;
  usernameInput.disabled = true;
  document.getElementById('userFormPassword').value = '';
  document.getElementById('userFormPassword').required = false;
  document.getElementById('userFormDepartment').value = u.department;
  document.getElementById('userFormRole').value = u.role;
  document.getElementById('userFormTitle').textContent = `EDITAR: ${u.name.toUpperCase()}`;
  document.getElementById('btnCancelUserEdit').style.display = 'inline-flex';
}

export function deleteUser(userId) {
  const u = (state.users || []).find((user) => user.id === userId);
  if (!u) return;

  showConfirmModal({
    title: 'Eliminar Funcionario',
    message: `¿Confirma la baja del usuario "${u.username}" (${u.name}) del sistema?`,
    confirmText: 'Eliminar Usuario',
    isDanger: true,
    onConfirm: async () => {
      try {
        await apiDelete(`/api/users/${userId}`);
        showToast(`Usuario "${u.username}" eliminado del registro.`, 'info');
        await loadUsersList();
        renderUsersTable();
      } catch (err) {
        showToast(err.message || 'Error al eliminar usuario.', 'error');
      }
    },
  });
}
