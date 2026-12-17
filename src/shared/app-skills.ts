/** The contextual skills the app ships inside its `air` agent plugin. */
export const APP_SKILL_NAMES = ['commit', 'instructions'] as const;
export type AppSkillName = (typeof APP_SKILL_NAMES)[number];

/** What a session is called until its CLI names the conversation. */
export const APP_SKILL_LABEL: Record<AppSkillName, string> = { commit: 'Commit', instructions: 'Instruções' };

/** The `skill` payload of `session.spawn`. */
export interface SessionSkill {
  name: AppSkillName;
  args?: string;
  /** The session runs without a tab; see `CommitDraft.background`. */
  background?: boolean;
}
