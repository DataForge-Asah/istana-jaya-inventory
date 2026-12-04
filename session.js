const TOKEN_KEY = 'istana-jaya-auth-token';
const DEMO_USER_KEY = 'istana-jaya-demo-owner';

export function getAuthToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Browser storage may be unavailable; API mode will require a fresh login.
  }
}

export function clearAuthToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function getDemoUser() {
  try {
    const raw = sessionStorage.getItem(DEMO_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setDemoUser(user) {
  try {
    sessionStorage.setItem(DEMO_USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage errors.
  }
}

export function clearDemoUser() {
  try {
    sessionStorage.removeItem(DEMO_USER_KEY);
  } catch {
    // Ignore storage errors.
  }
}
