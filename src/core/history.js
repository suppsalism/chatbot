import { generateUuid } from '../utils/uuid';
import { warn } from '../utils/warn';

const ROLES = new Set(['user', 'agent']);
const FEEDBACK_VALUES = new Set(['up', 'down', null]);

/** True for a string with at least one character — the only shape an id may take. */
export function isMessageId(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * The `history` creation option → conversation entries, each carrying the
 * rating it was stored with.
 *
 * Follows the same degrade-don't-throw rule as config: an entry that can't be
 * rendered is dropped with a warning rather than costing the whole history,
 * and a bad `feedback` value loses only the rating.
 *
 * @param {unknown} history
 * @returns {Array<{messageId: string, role: 'user'|'agent', text: string, timestamp: number,
 *   feedback: 'up'|'down'|null}>}
 */
export function normalizeHistory(history) {
  if (history === undefined || history === null) return [];
  if (!Array.isArray(history)) {
    warn('"history" must be an array — ignoring it');
    return [];
  }

  const entries = [];

  history.forEach((item, index) => {
    if (!item || typeof item !== 'object' || !ROLES.has(item.role)) {
      warn(`history[${index}] needs a role of 'user' or 'agent' — dropping it`);
      return;
    }
    if (typeof item.text !== 'string') {
      warn(`history[${index}] needs a string "text" — dropping it`);
      return;
    }

    let { messageId } = item;
    if (!isMessageId(messageId)) {
      warn(`history[${index}] has no valid messageId — generating one`);
      messageId = generateUuid();
    }

    let feedback = item.feedback ?? null;
    if (!FEEDBACK_VALUES.has(feedback)) {
      warn(`history[${index}] has an invalid feedback ${JSON.stringify(feedback)} — ignoring it`);
      feedback = null;
    }

    entries.push({
      messageId,
      role: item.role,
      text: item.text,
      timestamp: Number.isFinite(item.timestamp) ? item.timestamp : Date.now(),
      feedback,
    });
  });

  return entries;
}

/**
 * Everything the conversation starts with: `initialMessages` first, then the
 * restored history. Each entry keeps its `feedback` so the view can show it;
 * state strips it, which is what keeps `ctx.history` the same shape as before.
 */
export function seedConversation(config, history) {
  const initial = (config.initialMessages || []).map((text) => ({
    messageId: generateUuid(),
    role: 'agent',
    text,
    timestamp: Date.now(),
    feedback: null,
  }));

  return initial.concat(normalizeHistory(history));
}
