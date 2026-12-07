import { request, isMockMode } from './api';
import {
  clearAuthToken,
  clearDemoUser,
  getAuthToken,
  getDemoUser,
  setAuthToken,
  setDemoUser,
} from './session';

const DEMO_OWNER = {
  id: 1,
  name: 'Pemilik Toko',
  username: 'owner',
  email: 'owner@istanajaya.com',
  role: 'owner',
  is_active: true,
};

function unwrapUser(payload) {
  return payload?.user
    || payload?.data?.user
    || payload?.data
    || payload;
}

function assertOwner(user) {
  if (!user || user.role !== 'owner' || user.is_active === false) {
    throw new Error('Akun ini tidak memiliki akses pemilik toko atau sedang tidak aktif.');
  }
  return {
    id: user.id,
    name: user.name || 'Pemilik Toko',
    username: user.username || '',
    email: user.email || '',
    role: user.role,
    is_active: user.is_active !== false,
  };
}

export async function loginOwner({ username, password }) {
  if (isMockMode()) {
    if (username.trim().toLowerCase() !== 'owner' || password !== 'owner123') {
      throw new Error('Username atau password demo tidak sesuai.');
    }
    setDemoUser(DEMO_OWNER);
    return DEMO_OWNER;
  }

  const payload = await request('/auth/login', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({ login: username.trim(), password }),
  });

  const result = payload?.data || payload;
  const token = result?.token || result?.access_token || result?.plainTextToken;
  const user = unwrapUser(result);

  if (!token) {
    throw new Error('Login API belum mengembalikan token Sanctum. Periksa kontrak API dengan tim backend.');
  }

  setAuthToken(token);
  try {
    return assertOwner(user);
  } catch (error) {
    clearAuthToken();
    throw error;
  }
}

export async function restoreOwnerSession() {
  if (isMockMode()) {
    const user = getDemoUser();
    if (!user) return null;
    try {
      return assertOwner(user);
    } catch {
      clearDemoUser();
      return null;
    }
  }

  if (!getAuthToken()) return null;

  try {
    const payload = await request('/auth/me');
    return assertOwner(unwrapUser(payload));
  } catch {
    clearAuthToken();
    return null;
  }
}

export async function logoutOwner() {
  if (!isMockMode() && getAuthToken()) {
    try {
      await request('/auth/logout', { method: 'POST' });
    } catch {
      // Clear the local token even if the API is temporarily unavailable.
    }
  }

  clearAuthToken();
  clearDemoUser();
}

export async function updateOwnerProfile({
  name,
  username,
  email,
  current_password = '',
  password = '',
  password_confirmation = '',
}) {
  if (isMockMode()) {
    const current = getDemoUser() || DEMO_OWNER;
    const updated = assertOwner({
      ...current,
      name: name.trim(),
      username: username.trim(),
      email: email.trim(),
    });
    setDemoUser(updated);
    return {
      user: updated,
      requiresRelogin: false,
      message: 'Profil demo berhasil diperbarui.',
    };
  }

  const body = {
    name: name.trim(),
    username: username.trim(),
    email: email.trim(),
  };

  if (password) {
    body.current_password = current_password;
    body.password = password;
    body.password_confirmation = password_confirmation;
  }

  const payload = await request('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(body),
  });

  const updatedUser = assertOwner(unwrapUser(payload));

  if (password) {
    clearAuthToken();
  }

  return {
    user: updatedUser,
    requiresRelogin: Boolean(password),
    message: payload?.message || (password
      ? 'Profil dan password berhasil diperbarui. Silakan login kembali.'
      : 'Profil berhasil diperbarui.'),
  };
}
