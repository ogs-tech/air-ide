export type ValueType = 'string' | 'boolean' | 'string-list';

export interface FrontmatterKey {
  key: string;
  type: ValueType;
  /** pt-BR, shown on hover and in autocomplete. */
  description: string;
}

const NAME: FrontmatterKey = { key: 'name', type: 'string', description: 'Identificador. Vira o nome da pasta e o /comando.' };

export const FRONTMATTER_KEYS: Record<'skill' | 'agent', readonly FrontmatterKey[]> = {
  skill: [
    NAME,
    { key: 'description', type: 'string', description: 'Quando usar. O modelo lê isto para decidir se chama a skill.' },
    { key: 'disable-model-invocation', type: 'boolean', description: 'true: só roda quando você chama por /nome.' },
  ],
  agent: [
    NAME,
    { key: 'description', type: 'string', description: 'Quando delegar a este agente.' },
    { key: 'model', type: 'string', description: 'Modelo que o agente usa. Vazio herda o da sessão.' },
    { key: 'tools', type: 'string-list', description: 'Ferramentas permitidas. Vazio libera todas.' },
    { key: 'deniedTools', type: 'string-list', description: 'Ferramentas bloqueadas.' },
  ],
};

/** Bookkeeping the app owns: hidden from the editor and written back untouched. */
export const MANAGED_KEYS: readonly string[] = ['type', 'scopes', 'scopeId', 'version', 'tags', 'createdAt', 'updatedAt', 'enabled'];
