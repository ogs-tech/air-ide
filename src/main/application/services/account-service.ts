import {
  ACCOUNT_NAME_MAX,
  DEFAULT_PROFILE_ID,
  validateProfileName,
  type Account,
  type Profile,
} from '../../../shared/account.js';
import type { Settings } from '../../../shared/settings.js';
import { DomainError } from '../../domain/errors.js';
import type { EmbeddedBrowserPort } from '../ports/embedded-browser-port.js';
import type { SettingsService } from './settings-service.js';

export interface AccountPatch {
  name?: string;
  /** `null` removes the e-mail. */
  email?: string | null;
  color?: string;
}

/** The one general account and the browser profiles it owns, persisted in `Settings`. */
export class AccountService {
  /** Sync view of the known profile ids, for the browser adapter's partition resolver. */
  private knownIds = new Set<string>([DEFAULT_PROFILE_ID]);
  private newTabId = DEFAULT_PROFILE_ID;

  constructor(
    private readonly settings: SettingsService,
    private readonly browser: EmbeddedBrowserPort,
    private readonly newId: () => string,
  ) {}

  /** Primes the sync profile-id cache from disk; call once at startup. */
  async init(): Promise<void> {
    await this.current();
  }

  /** Sync view of the profile a new tab starts with. */
  newTabProfileId(): string {
    return this.newTabId;
  }

  hasProfile(id: string): boolean {
    return this.knownIds.has(id);
  }

  async getAccount(): Promise<Account> {
    return (await this.current()).account;
  }

  async updateAccount(patch: AccountPatch): Promise<Account> {
    const settings = await this.current();
    const next: Account = { ...settings.account };
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (name.length > ACCOUNT_NAME_MAX) {
        throw new DomainError('validation', `O nome pode ter no máximo ${ACCOUNT_NAME_MAX} caracteres.`);
      }
      next.name = name;
    }
    if (patch.color !== undefined) next.color = patch.color;
    if (patch.email === null) delete next.email;
    else if (patch.email !== undefined) {
      const email = patch.email.trim();
      if (email === '') delete next.email;
      else next.email = email;
    }
    await this.persist({ ...settings, account: next });
    return next;
  }

  async listProfiles(): Promise<{ profiles: Profile[]; newTabProfileId: string }> {
    const { profiles, newTabProfileId } = await this.current();
    return { profiles, newTabProfileId };
  }

  async createProfile(name: string): Promise<Profile> {
    const settings = await this.current();
    const profile: Profile = { id: this.newId(), name: this.validName(name, settings.profiles) };
    await this.persist({ ...settings, profiles: [...settings.profiles, profile] });
    return profile;
  }

  async renameProfile(id: string, name: string): Promise<Profile> {
    const settings = await this.current();
    this.find(settings, id);
    if (id === DEFAULT_PROFILE_ID) throw new DomainError('validation', 'O perfil Padrão não pode ser renomeado.');
    const renamed: Profile = { id, name: this.validName(name, settings.profiles, id) };
    await this.persist({ ...settings, profiles: settings.profiles.map((p) => (p.id === id ? renamed : p)) });
    return renamed;
  }

  async deleteProfile(id: string): Promise<{ closedTabs: number }> {
    const settings = await this.current();
    this.find(settings, id);
    if (id === DEFAULT_PROFILE_ID) throw new DomainError('validation', 'O perfil Padrão não pode ser excluído.');
    const { closed } = await this.browser.closeTabsOfProfile(id);
    await this.browser.clearProfileData(id);
    await this.persist({
      ...settings,
      profiles: settings.profiles.filter((p) => p.id !== id),
      newTabProfileId: settings.newTabProfileId === id ? DEFAULT_PROFILE_ID : settings.newTabProfileId,
    });
    return { closedTabs: closed };
  }

  async setNewTabDefault(id: string): Promise<void> {
    const settings = await this.current();
    this.find(settings, id);
    await this.persist({ ...settings, newTabProfileId: id });
  }

  countOpenTabs(id: string): number {
    return this.browser.countTabsOfProfile(id);
  }

  private validName(name: string, existing: readonly Profile[], selfId?: string): string {
    try {
      return validateProfileName(name, existing, selfId);
    } catch (e) {
      throw new DomainError('validation', e instanceof Error ? e.message : String(e));
    }
  }

  private find(settings: Settings, id: string): Profile {
    const profile = settings.profiles.find((p) => p.id === id);
    if (!profile) throw new DomainError('not_found', `Perfil '${id}' não existe.`);
    return profile;
  }

  private async current(): Promise<Settings> {
    const loaded = (await this.settings.load()) ?? (await this.settings.merge({}));
    this.remember(loaded);
    return loaded;
  }

  private async persist(next: Settings): Promise<void> {
    await this.settings.save(next);
    this.remember(next);
  }

  private remember(settings: Settings): void {
    this.knownIds = new Set(settings.profiles.map((p) => p.id));
    this.newTabId = settings.newTabProfileId;
  }
}
