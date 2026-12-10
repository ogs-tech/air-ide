/** The one general account (the user themself) and the browser profiles it owns. */
export interface Account {
  name: string;
  email?: string;
  color: string;
}

/** A set of site logins/data for the embedded browser (a cookie jar). */
export interface Profile {
  id: string;
  name: string;
}

/** Always present, undeletable, maps to Electron's default session so existing cookies keep working. */
export const DEFAULT_PROFILE_ID = 'default';
export const DEFAULT_PROFILE: Profile = { id: DEFAULT_PROFILE_ID, name: 'Padrão' };

/** Dot colours for profiles, assigned by position in the profile list. Mirrors the brand roles in `tokens.ts`. */
export const PROFILE_COLORS: readonly string[] = ['#3D5CC2', '#119350', '#D9A12C', '#C0392B', '#7A7E89', '#8E5BB5'];

/** Avatar colours the account can pick from. */
export const ACCOUNT_COLORS: readonly string[] = ['#142036', '#3D5CC2', '#119350', '#D9A12C', '#C0392B', '#8E5BB5'];

export const PROFILE_NAME_MAX = 40;
export const ACCOUNT_NAME_MAX = 60;

export function profileColor(profiles: readonly Profile[], profileId: string): string {
  const index = profiles.findIndex((p) => p.id === profileId);
  return PROFILE_COLORS[(index < 0 ? 0 : index) % PROFILE_COLORS.length] as string;
}

export function accountInitials(account: Account): string {
  const words = account.name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

/** Returns the trimmed name, or throws an `Error` with a pt-BR message. */
export function validateProfileName(name: string, existing: readonly Profile[], selfId?: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new Error('Dê um nome ao perfil.');
  if (trimmed.length > PROFILE_NAME_MAX) throw new Error(`O nome pode ter no máximo ${PROFILE_NAME_MAX} caracteres.`);
  const lower = trimmed.toLowerCase();
  if (existing.some((p) => p.id !== selfId && p.name.toLowerCase() === lower)) {
    throw new Error('Já existe um perfil com esse nome.');
  }
  return trimmed;
}
