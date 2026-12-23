import { contextFraction, type SessionMetrics } from '../../shared/session-metrics.js';
import { formatIdleFor } from './session-attention.js';
import { formatCostUsd, formatDuration, formatModel, formatWhen } from './format-session-history.js';
import type { SessionListRow } from './session-rows.js';

/** "Limite de uso · volta em 14 min" — a detail of Ocioso, never a state of its own. */
export function rateLimitText(limit: NonNullable<SessionMetrics['rateLimit']>, now: number | undefined): string {
  if (limit.resetsAt === undefined || now === undefined) return 'Limite de uso';
  const minutes = Math.max(1, Math.ceil((limit.resetsAt - now) / 60_000));
  return `Limite de uso · volta em ${minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`}`;
}

/**
 * A turn is running and nothing is on disk about it yet. An idle session with no
 * transcript is waiting for a first prompt, so it is not "starting".
 */
export function isStartingUp(row: SessionListRow): boolean {
  return row.state === 'working' && row.external === null && !row.history && !row.live?.metrics?.model;
}

/** The one time a card shows; empty in Pergunta, where the reason pill takes its place. */
export function rowTime(row: SessionListRow, now: number): string {
  if (row.state === 'needs-input') return '';
  if (row.state === 'working' && row.workingSince !== null) return formatDuration(Math.max(0, now - row.workingSince));
  if (row.state === 'idle' && row.idleSince !== null) return formatIdleFor(row.idleSince, now);
  return row.history ? formatWhen(row.history.endedAt, new Date(now)) : '';
}

function stateLines(row: SessionListRow, now: number): string[] {
  const { state, live, external, history } = row;
  if (row.closing) return ['Encerrando…'];
  if (state === 'working') {
    const detail = live?.activityDetail ?? external?.activityDetail;
    if (detail) return [detail];
    return isStartingUp(row) ? ['Iniciando…'] : [];
  }
  if (state === 'needs-input') {
    return row.waitingSince === null ? [] : [`Espera por você há ${formatDuration(Math.max(0, now - row.waitingSince))}`];
  }
  if (state === 'idle') {
    const limit = live?.metrics?.rateLimit;
    return [
      ...(row.idleSince === null ? [] : [`Parada ${formatIdleFor(row.idleSince, now)}`]),
      ...(limit ? [rateLimitText(limit, now)] : []),
    ];
  }
  if (!history) return [];
  const lasted = history.durationMs === null ? '' : ` · durou ${formatDuration(history.durationMs)}`;
  return [`${formatWhen(history.endedAt, new Date(now))}${lasted}`];
}

/** What left the card: the lines at the top of the row's ⋯ menu. */
export function rowDetails(row: SessionListRow, now: number): string[] {
  const { live, external, history } = row;
  const where = external ? [external.terminal, external.label].filter(Boolean).join(' · ') : '';
  const model = history?.model ?? live?.metrics?.model;
  const cost = history ? history.costUsd : (live?.metrics?.costUsd ?? null);
  const fraction = row.state === 'exited' ? null : contextFraction(live?.metrics);
  const numbers = [
    model ? formatModel(model) : null,
    cost === null ? null : formatCostUsd(cost),
    fraction === null ? null : `contexto ${Math.round(fraction * 100)}%`,
  ]
    .filter(Boolean)
    .join(' · ');
  return [where, ...stateLines(row, now), numbers].filter(Boolean);
}
