import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export interface AuthSessionUser {
  id: string;
  email: string;
}

export interface AuthResult {
  ok: boolean;
  message?: string;
  needsConfirmation?: boolean;
}

export type AuthEventType = 'SIGNED_IN' | 'SIGNED_OUT' | 'PASSWORD_RECOVERY';

export type AuthChangeListener = (
  event: AuthEventType,
  user: AuthSessionUser | null,
) => void;

const LOCAL_USERS_KEY = 'nutremio_local_users_v1';
const LOCAL_SESSION_KEY = 'nutremio_local_session_v1';

interface StoredLocalUser {
  id: string;
  email: string;
  password: string;
}

function readLocalUsers(): StoredLocalUser[] {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalUsers(users: StoredLocalUser[]) {
  localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
}

function readLocalSession(): AuthSessionUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSessionUser;
    if (parsed && parsed.id && parsed.email) return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeLocalSession(user: AuthSessionUser | null) {
  if (user) {
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(LOCAL_SESSION_KEY);
  }
}

const listeners = new Set<AuthChangeListener>();

function emitAuthChange(event: AuthEventType, user: AuthSessionUser | null) {
  for (const listener of listeners) {
    listener(event, user);
  }
}

/**
 * Traduce los errores de Supabase Auth a mensajes claros en español.
 */
export function friendlyAuthMessage(
  message: string,
  statusCode?: string | number | null,
): string {
  const m = message.toLowerCase();

  if (
    String(statusCode ?? '') === '429' ||
    m.includes('rate limit') ||
    m.includes('too many')
  ) {
    return 'Demasiados intentos. Espera unos minutos.';
  }
  if (m.includes('invalid login')) return 'Correo o contraseña incorrectos.';
  if (m.includes('not confirmed')) return 'Confirma tu correo antes de entrar.';
  if (m.includes('already registered') || m.includes('already been registered')) {
    return 'Ese correo ya tiene una cuenta.';
  }

  if (
    m.includes('known to be weak') ||
    m.includes('easy to guess') ||
    m.includes('pwned')
  ) {
    return (
      'Esa contraseña es demasiado común o aparece en filtraciones ' +
      'de datos. Elige otra distinta.'
    );
  }
  const lenMatch = /at least (\d+) characters/.exec(m);
  if (lenMatch) {
    return `La contraseña debe tener al menos ${lenMatch[1]} caracteres.`;
  }
  if (m.includes('character of each') || m.includes('should contain')) {
    return (
      'La contraseña debe incluir minúsculas, mayúsculas, números y ' +
      'un símbolo como ! @ # $ % & * ( ) - _ + = . ' +
      'Evita tildes, ñ y espacios.'
    );
  }
  if (m.includes('different from the old')) {
    return 'La nueva contraseña debe ser distinta de la anterior.';
  }
  if (m.includes('password')) return `Contraseña rechazada: ${message}`;

  return `No se pudo completar la acción. (${message})`;
}

export class AuthService {
  static get isRemoteMode(): boolean {
    return isSupabaseConfigured;
  }

  static async getCurrentUser(): Promise<AuthSessionUser | null> {
    const client = getSupabaseClient();
    if (!client) {
      return readLocalSession();
    }
    const { data } = await client.auth.getSession();
    const user = data.session?.user;
    if (!user || !user.email) return null;
    return { id: user.id, email: user.email };
  }

  static subscribe(listener: AuthChangeListener): () => void {
    listeners.add(listener);

    const client = getSupabaseClient();
    let supabaseUnsubscribe: (() => void) | null = null;
    if (client) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        const user =
          session?.user && session.user.email
            ? { id: session.user.id, email: session.user.email }
            : null;
        if (event === 'PASSWORD_RECOVERY') {
          listener('PASSWORD_RECOVERY', user);
        } else if (user) {
          listener('SIGNED_IN', user);
        } else {
          listener('SIGNED_OUT', null);
        }
      });
      supabaseUnsubscribe = () => data.subscription.unsubscribe();
    }

    return () => {
      listeners.delete(listener);
      supabaseUnsubscribe?.();
    };
  }

  static async signUp(email: string, password: string): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    const client = getSupabaseClient();
    if (!client) {
      const users = readLocalUsers();
      if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        return { ok: false, message: 'Ese correo ya tiene una cuenta.' };
      }
      const newUser: StoredLocalUser = {
        id: `local-${crypto.randomUUID()}`,
        email: cleanEmail,
        password,
      };
      users.push(newUser);
      writeLocalUsers(users);
      const sessionUser = { id: newUser.id, email: newUser.email };
      writeLocalSession(sessionUser);
      emitAuthChange('SIGNED_IN', sessionUser);
      return { ok: true, needsConfirmation: false };
    }

    try {
      const { data, error } = await client.auth.signUp({
        email: cleanEmail,
        password,
      });
      if (error) {
        return {
          ok: false,
          message: friendlyAuthMessage(error.message, error.status),
        };
      }
      return { ok: true, needsConfirmation: data.session === null };
    } catch {
      return { ok: false, message: 'No se pudo conectar. Revisa tu conexión.' };
    }
  }

  static async signIn(email: string, password: string): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    const client = getSupabaseClient();
    if (!client) {
      const users = readLocalUsers();
      const found = users.find(
        (u) => u.email.toLowerCase() === cleanEmail && u.password === password,
      );
      if (!found) {
        return { ok: false, message: 'Correo o contraseña incorrectos.' };
      }
      const sessionUser = { id: found.id, email: found.email };
      writeLocalSession(sessionUser);
      emitAuthChange('SIGNED_IN', sessionUser);
      return { ok: true };
    }

    try {
      const { error } = await client.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        return {
          ok: false,
          message: friendlyAuthMessage(error.message, error.status),
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, message: 'No se pudo conectar. Revisa tu conexión.' };
    }
  }

  static async signInLocalDemo(): Promise<AuthResult> {
    const demoEmail = 'usuario@nutremio.app';
    const users = readLocalUsers();
    let demoUser = users.find((u) => u.email === demoEmail);
    if (!demoUser) {
      demoUser = {
        id: 'local-demo-user',
        email: demoEmail,
        password: 'demo-local-password',
      };
      users.push(demoUser);
      writeLocalUsers(users);
    }
    const sessionUser = { id: demoUser.id, email: demoUser.email };
    writeLocalSession(sessionUser);
    emitAuthChange('SIGNED_IN', sessionUser);
    return { ok: true };
  }

  static async resetPassword(email: string): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    const client = getSupabaseClient();
    if (!client) {
      const users = readLocalUsers();
      const found = users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (found) {
        const sessionUser = { id: found.id, email: found.email };
        writeLocalSession(sessionUser);
        emitAuthChange('PASSWORD_RECOVERY', sessionUser);
      }
      return { ok: true };
    }

    try {
      const { error } = await client.auth.resetPasswordForEmail(cleanEmail);
      if (error) {
        return {
          ok: false,
          message: friendlyAuthMessage(error.message, error.status),
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, message: 'No se pudo conectar. Revisa tu conexión.' };
    }
  }

  static async updatePassword(newPassword: string): Promise<AuthResult> {
    const client = getSupabaseClient();
    if (!client) {
      const session = readLocalSession();
      if (!session) {
        return { ok: false, message: 'No hay sesión activa.' };
      }
      const users = readLocalUsers();
      const idx = users.findIndex((u) => u.id === session.id);
      if (idx >= 0) {
        if (users[idx].password === newPassword) {
          return {
            ok: false,
            message: 'La nueva contraseña debe ser distinta de la anterior.',
          };
        }
        users[idx] = { ...users[idx], password: newPassword };
        writeLocalUsers(users);
      }
      return { ok: true };
    }

    try {
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        return {
          ok: false,
          message: friendlyAuthMessage(error.message, error.status),
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, message: 'No se pudo conectar. Revisa tu conexión.' };
    }
  }

  static async signOut(): Promise<void> {
    const client = getSupabaseClient();
    if (!client) {
      writeLocalSession(null);
      emitAuthChange('SIGNED_OUT', null);
      return;
    }
    await client.auth.signOut();
  }

  static async deleteAccount(password: string): Promise<AuthResult> {
    const client = getSupabaseClient();
    if (!client) {
      const session = readLocalSession();
      if (!session) {
        return { ok: false, message: 'No hay sesión activa.' };
      }
      const users = readLocalUsers();
      const found = users.find((u) => u.id === session.id);
      if (!found || found.password !== password) {
        return { ok: false, message: 'Correo o contraseña incorrectos.' };
      }
      writeLocalUsers(users.filter((u) => u.id !== session.id));
      localStorage.removeItem(`nutremio_profile_${session.id}`);
      localStorage.removeItem(`nutremio_food_entries_${session.id}`);
      writeLocalSession(null);
      emitAuthChange('SIGNED_OUT', null);
      return { ok: true };
    }

    try {
      const { data: userData } = await client.auth.getUser();
      const email = userData.user?.email;
      if (!email) return { ok: false, message: 'No hay sesión activa.' };

      const { error: signInErr } = await client.auth.signInWithPassword({
        email,
        password,
      });
      if (signInErr) {
        return {
          ok: false,
          message: friendlyAuthMessage(signInErr.message, signInErr.status),
        };
      }

      const { error: rpcErr } = await client.rpc('delete_my_account');
      if (rpcErr) {
        return {
          ok: false,
          message: 'No se pudo eliminar la cuenta. Inténtalo de nuevo.',
        };
      }
      await client.auth.signOut({ scope: 'local' });
      return { ok: true };
    } catch {
      return { ok: false, message: 'No se pudo conectar. Revisa tu conexión.' };
    }
  }
}
