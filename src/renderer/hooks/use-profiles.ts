import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import { DEFAULT_PROFILE, DEFAULT_PROFILE_ID, type Profile } from '../../shared/account.js';

export const PROFILES_QUERY_KEY = ['profiles'] as const;
const sitesKey = (profileId: string) => ['profiles', 'sites', profileId] as const;

export interface SavedSite {
  site: string;
  cookieCount: number;
}

interface ProfileList {
  profiles: Profile[];
  newTabProfileId: string;
}

const FALLBACK: ProfileList = { profiles: [DEFAULT_PROFILE], newTabProfileId: DEFAULT_PROFILE_ID };

export function useProfiles() {
  const qc = useQueryClient();
  const query = useQuery<ProfileList>({ queryKey: PROFILES_QUERY_KEY, queryFn: () => callIpc<ProfileList>('profile.list') });
  const refresh = () => qc.invalidateQueries({ queryKey: PROFILES_QUERY_KEY });
  const create = useMutation({ mutationFn: (name: string) => callIpc<Profile>('profile.create', { name }), onSuccess: refresh });
  const rename = useMutation({
    mutationFn: (v: { id: string; name: string }) => callIpc<Profile>('profile.rename', v),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => callIpc<{ closedTabs: number }>('profile.delete', { id }), onSuccess: refresh });
  const setDefault = useMutation({ mutationFn: (id: string) => callIpc('profile.setNewTabDefault', { id }), onSuccess: refresh });
  const data = query.data ?? FALLBACK;
  return {
    profiles: data.profiles,
    newTabProfileId: data.newTabProfileId,
    create: create.mutateAsync,
    rename: (id: string, name: string) => rename.mutateAsync({ id, name }),
    remove: remove.mutateAsync,
    setNewTabDefault: setDefault.mutateAsync,
  };
}

/** Sites a profile has stored data for; only fetched while `enabled` (a row is expanded). */
export function useSavedSites(profileId: string, enabled: boolean) {
  const qc = useQueryClient();
  const query = useQuery<SavedSite[]>({
    queryKey: sitesKey(profileId),
    enabled,
    queryFn: async () => {
      const sites = await callIpc<SavedSite[]>('profile.listSites', { profileId });
      return Array.isArray(sites) ? sites : [];
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: sitesKey(profileId) });
  const remove = useMutation({
    mutationFn: (site: string) => callIpc('profile.removeSite', { profileId, site }),
    onSuccess: refresh,
  });
  const clear = useMutation({ mutationFn: () => callIpc('profile.clearSites', { profileId }), onSuccess: refresh });
  return { sites: query.data ?? [], remove: remove.mutateAsync, clearAll: clear.mutateAsync, refresh: () => void query.refetch() };
}
