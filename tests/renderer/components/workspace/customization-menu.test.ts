import { describe, expect, it } from 'vitest';
import { customizationMenu, toRowActions, type MenuContext } from '../../../../src/renderer/components/workspace/customization-menu.js';

const ctx = (over: Partial<MenuContext> = {}): MenuContext => ({
  entity: { kind: 'skill', name: 'tdd', scopes: ['personal'] },
  enabled: true,
  readOnly: false,
  detected: false,
  canInstallOver: false,
  hasUndo: false,
  newAction: true,
  ...over,
});
const labels = (c: MenuContext): string[] => customizationMenu(c).map((a) => a.label);

describe('customizationMenu', () => {
  it('own skill: Nova sessão com esta skill, Desativar, Excluir', () => {
    expect(labels(ctx())).toEqual(['Nova sessão com esta skill', 'Desativar', 'Excluir']);
    expect(customizationMenu(ctx()).map((a) => a.key)).toEqual(['new-action', 'toggle', 'delete']);
  });

  it('own agent: Nova sessão without "com esta skill"', () => {
    expect(labels(ctx({ entity: { kind: 'agent', name: 'reviewer', scopes: ['personal'] } }))).toEqual(['Nova sessão', 'Desativar', 'Excluir']);
  });

  it('own, disabled: Ativar leads, then Excluir, and no new session', () => {
    const menu = customizationMenu(ctx({ enabled: false }));
    expect(menu.map((a) => a.label)).toEqual(['Ativar', 'Excluir']);
    expect(menu[0]?.primary).toBe(true);
  });

  it('own with a file in the way: Instalar por cima first, then the rest', () => {
    expect(labels(ctx({ canInstallOver: true }))).toEqual(['Instalar por cima', 'Nova sessão com esta skill', 'Desativar', 'Excluir']);
    expect(labels(ctx({ canInstallOver: true, hasUndo: true })).slice(0, 2)).toEqual(['Instalar por cima', 'Desfazer']);
  });

  it('plugin skill: Copiar para editar, Nova sessão', () => {
    expect(labels(ctx({ readOnly: 'plugin' }))).toEqual(['Copiar para editar', 'Nova sessão com esta skill']);
  });

  it('app skill: Nova sessão only', () => {
    expect(labels(ctx({ readOnly: 'app' }))).toEqual(['Nova sessão com esta skill']);
  });

  it('plugin items of other kinds: Nova sessão where there is one, else nothing', () => {
    expect(labels(ctx({ readOnly: 'plugin', entity: { kind: 'agent', name: 'a', scopes: ['personal'] } }))).toEqual(['Nova sessão']);
    expect(labels(ctx({ readOnly: 'plugin', newAction: false, entity: { kind: 'hook', name: 'h', scopes: ['personal'] } }))).toEqual([]);
  });

  it('detected: Importar only', () => {
    expect(labels(ctx({ detected: true }))).toEqual(['Importar']);
  });

  it('the personal instruction cannot be deleted', () => {
    expect(labels(ctx({ entity: { kind: 'instruction', name: 'default', scopes: ['personal'] } }))).toEqual(['Nova sessão', 'Desativar']);
  });

  it('offers the guide of a skill, agent or plugin where the row says so', () => {
    expect(labels(ctx({ instructions: 'add' }))).toEqual(['Nova sessão com esta skill', 'Adicionar instruções', 'Desativar', 'Excluir']);
    expect(labels(ctx({ readOnly: 'plugin', instructions: 'open' }))).toContain('Abrir instruções');
  });
});

describe('toRowActions', () => {
  const all = { toggle: () => undefined, delete: () => undefined, import: () => undefined, installOver: () => undefined, undo: () => undefined };

  it('drops verbs with no handler and marks Excluir destructive', () => {
    const actions = toRowActions(customizationMenu(ctx()), { delete: () => undefined });
    expect(actions.map((a) => a.key)).toEqual(['delete']);
    expect(actions[0]?.danger).toBe(true);
  });

  it('emphasizes the primary action and sets the rest apart with a divider', () => {
    const actions = toRowActions(customizationMenu(ctx({ canInstallOver: true, hasUndo: true, newAction: false })), all);
    expect(actions.map((a) => [a.key, a.emphasis === true, a.separatorBefore === true])).toEqual([
      ['installOver', true, false],
      ['undo', false, false],
      ['toggle', false, true],
      ['delete', false, false],
    ]);
    expect(actions.at(-1)?.danger).toBe(true);
  });

  it('no divider when nothing is primary', () => {
    expect(toRowActions(customizationMenu(ctx({ newAction: false })), all).some((a) => a.separatorBefore === true)).toBe(false);
  });
});
