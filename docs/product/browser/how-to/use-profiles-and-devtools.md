---
title: Use browser profiles and DevTools
description: Keep site logins across restarts, open two identities side by side, manage saved sites, and inspect a page with DevTools docked beside it.
---

# Use browser profiles and DevTools

The embedded browser keeps site logins in **profiles**. A profile is a set of cookies and site data; each browser tab
uses one, chosen per tab. Profiles belong to your single **account**, edited in **Config › Contas** (the avatar at the
bottom of the left rail opens it). Method-level details:
[IPC contract → `account` and `profile`](../../../technical/architecture/reference/ipc-contract.md#account-and-profile).

## Stay logged in

Log in once in a tab: the login is still there after you quit and reopen the app. **Padrão** is the profile every tab
starts on unless you pick another for new tabs (**Usar em novas abas**); it uses the browser's own default storage, so
what you had before profiles existed is still there.

## Two logins on the same site

1. Config › Contas › **Perfis do navegador** › **+ Novo perfil** (names: up to 40 characters, no duplicates).
2. In a tab, click the profile pill in the address bar and choose the profile. The tab reopens at the same page in the
   new profile; a toast offers **Desfazer**. Only that tab changes, and its scroll position and form input are lost.
3. Open another tab on the other profile and log in with the other identity: the two tabs are independent.

**Gerenciar perfis…** in the same menu opens Config › Contas. The dot on a browser tab in the strip shows its profile.

## Saved sites

Each profile row shows how many sites stored data in it; expand it to see each address and its cookie count, and
**Remover** one or **Remover todos** (an undo toast comes first; open tabs are not reloaded — reload them). It is a list of
what sites stored, which **may or may not be a login**: the app cannot tell, and cannot show which user is logged in.

## Delete a profile

**Excluir** says how many open tabs it will close before you confirm; it also erases the profile's saved sites. A
session's browser tab cannot close, so it is reopened on Padrão. Padrão cannot be renamed or deleted.

## DevTools

The `</>` button in the address bar, **F12** or **⌘⌥I** docks DevTools to the right of the page; drag the divider to
resize (the width is remembered for every tab). DevTools work on a session's tab too, alongside the agent's own browser
control (checked with an automated CDP client; not with a live `claude` session). Changing the tab's profile closes its
DevTools.

## At Início

At Início the rail has **Navegador** too. Pages stay open when you switch between Início and workspaces; the tab strip
of the scope you left is dropped, so click the page's row in the Navegador list to reopen it.
