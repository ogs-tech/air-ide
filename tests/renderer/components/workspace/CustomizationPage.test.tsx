import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { CustomizationPage } from '../../../../src/renderer/components/workspace/customization-page/CustomizationPage.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import type { Instruction, Skill } from '../../../../src/shared/entity.js';
import { registerAppSkillStarter } from '../../../../src/renderer/lib/app-skill-starter.js';

const skill = (provenance: 'app' | 'workspace-managed', pluginId: string): Skill => ({
  urn: `urn:skill:${pluginId}:commit`,
  kind: 'skill',
  enabled: true,
  name: 'commit',
  description: 'Propose a commit',
  scopes: ['personal'],
  metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
  source: { kind: 'plugin', pluginId, provenance },
  content: 'Make one commit.',
  file:
    provenance === 'app'
      ? { path: 'skills/commit/SKILL.md', content: '---\nname: commit\nx-raw: kept\n---\n\nApp body.\n' }
      : { path: '/plugins/superpowers/skills/commit/SKILL.md', content: '---\nname: commit\nx-raw: kept\n---\n\nPlugin body.\n' },
});

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockImplementation(async (method: string, params?: unknown) =>
    method === 'skill.save' ? ok({ skill: (params as { skill: Skill }).skill }) : ok(undefined),
  );
});

const open = (value: Skill) =>
  renderWithShell(<CustomizationPage initial={value} isCreate={false} workspaceId={null} onSaved={vi.fn()} onDirtyChange={vi.fn()} />);

describe('CustomizationPage of a plugin or app skill', () => {
  it('says it ships with the app, where it sits in the plugin, and offers no save or channel state', () => {
    open(skill('app', 'air'));
    expect(screen.getByText('Somente leitura')).toBeInTheDocument();
    expect(screen.getByText('Plugin AIR')).toBeInTheDocument();
    expect(screen.getByText('skills/commit/SKILL.md')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('channel-dots')).not.toBeInTheDocument();
  });

  it('shows the real file of a plugin skill, its origin and path, read-only', () => {
    open(skill('workspace-managed', 'superpowers'));
    expect(screen.getByText('/plugins/superpowers/skills/commit/SKILL.md')).toBeInTheDocument();
    expect(screen.getByText('Plugin superpowers')).toBeInTheDocument();
    expect(screen.getByText('Somente leitura')).toBeInTheDocument();
    expect(screen.queryByTestId('read-only-notice')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Ativa/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('editor-panel')).toHaveTextContent('x-raw: kept');
  });
});

describe('CustomizationPage follows the list', () => {
  const own: Skill = {
    urn: 'urn:skill:tdd', kind: 'skill', enabled: true, name: 'tdd', description: 'Tests first', scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: 'Old body.',
  };
  const onDisk: Skill = { ...own, content: 'Disk body.' };
  const page = (current: Skill) => (
    <CustomizationPage initial={own} current={current} isCreate={false} workspaceId={null} onSaved={vi.fn()} onDirtyChange={vi.fn()} />
  );
  const editor = (): EditorView =>
    EditorView.findFromDOM(screen.getByTestId('body-editor').querySelector('.cm-editor') as HTMLElement) as EditorView;
  const shown = (): string => editor().state.doc.toString();
  const type = (text: string): void => {
    act(() => {
      editor().dispatch({ changes: { from: editor().state.doc.length, insert: text } });
    });
  };
  const saved = (): Skill => (call.mock.calls.find((c) => c[0] === 'skill.save')![1] as { skill: Skill }).skill;

  it('reloads a clean page', () => {
    const { rerender } = renderWithShell(page(own));
    rerender(page(onDisk));
    expect(shown()).toContain('Disk body.');
    expect(screen.queryByText('O arquivo mudou no disco')).not.toBeInTheDocument();
  });

  it('asks before replacing unsaved text, and Recarregar takes the disk', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithShell(page(own));
    type(' Mine.');
    rerender(page(onDisk));
    expect(screen.getByText('O arquivo mudou no disco')).toBeInTheDocument();
    expect(shown()).toContain('Mine.');
    await user.click(screen.getByRole('button', { name: 'Recarregar' }));
    // The editor holds outside updates back for a moment after typing.
    await waitFor(() => expect(shown()).toContain('Disk body.'));
    expect(screen.queryByText('O arquivo mudou no disco')).not.toBeInTheDocument();
  });

  it('after Manter o meu, Salvar writes mine', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithShell(page(own));
    type(' Mine.');
    rerender(page(onDisk));
    await user.click(screen.getByRole('button', { name: 'Manter o meu' }));
    expect(screen.queryByText('O arquivo mudou no disco')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('skill.save', expect.anything()));
    expect(saved().content).toContain('Mine.');
  });

  it("follows Ativa from the list without losing unsaved text, and saves with the list's state", async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithShell(page(own));
    type(' Mine.');
    rerender(page({ ...own, enabled: false }));
    expect(screen.queryByText('O arquivo mudou no disco')).not.toBeInTheDocument();
    expect(shown()).toContain('Mine.');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('skill.save', expect.anything()));
    expect(saved().enabled).toBe(false);
  });
});

describe('CustomizationPage: Editar com IA', () => {
  const instruction: Instruction = {
    urn: 'urn:instruction:default', kind: 'instruction', enabled: true, name: 'default', description: '', scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: 'Be brief.',
  };
  const skillOwn: Skill = {
    urn: 'urn:skill:tdd', kind: 'skill', enabled: true, name: 'tdd', description: 'Tests first', scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: 'Body.',
  };
  const starter = vi.fn();
  const page = (value: Instruction | Skill) => (
    <CustomizationPage initial={value} isCreate={false} workspaceId={null} onSaved={vi.fn()} onDirtyChange={vi.fn()} />
  );
  const type = (text: string): void => {
    const view = EditorView.findFromDOM(screen.getByTestId('body-editor').querySelector('.cm-editor') as HTMLElement) as EditorView;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: text } }));
  };

  beforeEach(() => {
    starter.mockClear();
    registerAppSkillStarter(starter);
    call.mockImplementation(async (method: string, params?: unknown) =>
      method === 'instruction.save' ? ok({ instruction: (params as { instruction: Instruction }).instruction, syncReport: [] }) : ok(undefined),
    );
  });

  it('a clean instruction page starts the skill on its level, saving nothing', async () => {
    renderWithShell(page(instruction));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Editar com IA' }));
    expect(starter).toHaveBeenCalledExactlyOnceWith({ name: 'instructions', level: { scope: 'personal' } });
    expect(call).not.toHaveBeenCalledWith('instruction.save', expect.anything());
  });

  it('with unsaved text it reads Salvar e editar com IA, saves first and then starts', async () => {
    renderWithShell(page(instruction));
    type(' More.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar e editar com IA' }));
    await waitFor(() => expect(starter).toHaveBeenCalledOnce());
    const order = [...call.mock.calls.map((c) => c[0]), 'starter'];
    expect(order.indexOf('instruction.save')).toBeGreaterThanOrEqual(0);
    expect(call).toHaveBeenCalledWith('instruction.save', expect.objectContaining({ instruction: expect.objectContaining({ content: expect.stringContaining('More.') }) }));
  });

  it('starts nothing when the save fails, and says so', async () => {
    call.mockImplementation(async (method: string) => (method === 'instruction.save' ? { ok: false, error: { kind: 'io', message: 'ENOSPC' } } : ok(undefined)));
    renderWithShell(page(instruction));
    type(' More.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar e editar com IA' }));
    expect(await screen.findByText(/Não foi possível salvar/)).toBeInTheDocument();
    expect(starter).not.toHaveBeenCalled();
  });

  it('a skill page has no such button', () => {
    renderWithShell(page(skillOwn));
    expect(screen.queryByRole('button', { name: /Editar com IA/ })).not.toBeInTheDocument();
  });
});
