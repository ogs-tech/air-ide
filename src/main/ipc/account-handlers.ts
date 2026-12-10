import type { IpcHandlers } from './dispatcher.js';
import type { AccountPatch, AccountService } from '../application/services/account-service.js';
import type { EmbeddedBrowserPort } from '../application/ports/embedded-browser-port.js';
import { DomainError } from '../domain/errors.js';
import { asObject, asRawString, asString } from './_validators.js';

/** `account.*` and `profile.*`. Saved-site methods talk to the browser port; the rest go through `AccountService`. */
export function buildAccountHandlers(service: AccountService, embeddedBrowser: EmbeddedBrowserPort): IpcHandlers {
  return {
    'account.get': async () => service.getAccount(),
    'account.update': async (params) => {
      const raw = asObject(params, 'account.update');
      const patch: AccountPatch = {};
      if (raw['name'] !== undefined) patch.name = asRawString(raw['name'], 'name');
      if (raw['color'] !== undefined) patch.color = asString(raw['color'], 'color');
      const email = raw['email'];
      if (email === null) patch.email = null;
      else if (email !== undefined) {
        if (typeof email !== 'string') throw new DomainError('validation', "Missing or invalid 'email'");
        patch.email = email;
      }
      return service.updateAccount(patch);
    },
    'profile.list': async () => service.listProfiles(),
    'profile.create': async (params) => service.createProfile(asRawString(asObject(params, 'profile.create')['name'], 'name')),
    'profile.rename': async (params) => {
      const raw = asObject(params, 'profile.rename');
      return service.renameProfile(asString(raw['id'], 'id'), asRawString(raw['name'], 'name'));
    },
    'profile.delete': async (params) => service.deleteProfile(asString(asObject(params, 'profile.delete')['id'], 'id')),
    'profile.setNewTabDefault': async (params) => {
      await service.setNewTabDefault(asString(asObject(params, 'profile.setNewTabDefault')['id'], 'id'));
    },
    'profile.countTabs': async (params) => service.countOpenTabs(asString(asObject(params, 'profile.countTabs')['id'], 'id')),
    'profile.listSites': async (params) =>
      embeddedBrowser.listSites(asString(asObject(params, 'profile.listSites')['profileId'], 'profileId')),
    'profile.removeSite': async (params) => {
      const raw = asObject(params, 'profile.removeSite');
      await embeddedBrowser.removeSite(asString(raw['profileId'], 'profileId'), asString(raw['site'], 'site'));
    },
    'profile.clearSites': async (params) => {
      await embeddedBrowser.clearSites(asString(asObject(params, 'profile.clearSites')['profileId'], 'profileId'));
    },
  };
}
