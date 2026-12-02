import { generateUuid } from '../utils/uuid';
import { warn } from '../utils/warn';
import { batch } from '../reactive/signal';
import { isMessageId } from './history';

function report(onMessageError, error, message) {
  try {
    onMessageError?.(error, message);
  } catch {
    // an observer is never allowed to break the chat
  }
}

function isAsyncIterable(value) {
  return Boolean(value) && typeof value[Symbol.asyncIterator] === 'function';
}

/**
 * The turns in flight, each with its own AbortController. destroy() aborts
 * them all: the signal reaches the consumer as `ctx.signal`, a stream stops
 * being read, and the lifecycle ends without rendering or reporting anything,
 * since there is no widget left to show it in.
 */
export function createTurns() {
  const controllers = new Set();
  let closed = false;

  return {
    begin() {
      const controller = new AbortController();
      if (closed) controller.abort();
      else controllers.add(controller);
      return controller;
    },
    end(controller) {
      controllers.delete(controller);
    },
    abortAll() {
      closed = true;
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    },
  };
}

/**
 * One stream chunk → the text it adds ('' for none) and the id it carries, if
 * any. A string is text; an object may carry `text`, `messageId`, or both.
 */
function readChunk(chunk) {
  if (typeof chunk === 'string') return { text: chunk };
  if (chunk && typeof chunk === 'object') {
    return {
      text: typeof chunk.text === 'string' ? chunk.text : '',
      messageId: chunk.messageId === undefined ? undefined : resolveReplyId(chunk.messageId),
    };
  }
  warn(`ignoring a stream chunk of type ${typeof chunk} — yield a string or { text }`);
  return { text: '' };
}

/** Calls an iterator's return(), as for-await does on an early exit. Never throws. */
async function closeIterator(iterator) {
  try {
    await iterator.return?.();
  } catch {
    // the stream is being abandoned; its own cleanup failing changes nothing
  }
}

/** The caller's id when it gave a usable one, a fresh UUID otherwise. */
function resolveReplyId(candidate) {
  if (candidate === undefined) return generateUuid();
  if (isMessageId(candidate)) return candidate;
  warn(`ignoring invalid reply messageId ${JSON.stringify(candidate)} — generating one`);
  return generateUuid();
}

/**
 * Every accepted return shape → a plain array of replies, so exactly one code
 * path renders. A bare string is the documented shorthand for `{ text }`.
 */
function toReplyList(result) {
  if (typeof result === 'string') return [{ text: result }];
  if (Array.isArray(result)) return result;
  return [result];
}

/**
 * Renders a list of replies as one agent message each, and records them in the
 * conversation. Suggestion chips are a single row, so when several replies
 * carry them the last non-empty set wins.
 *
 * @returns {object[]} the rendered replies, each stamped with its messageId.
 */
function renderReplyList(replies, { view, state }) {
  const rendered = [];
  let suggestions = null;

  for (const reply of replies) {
    if (!reply || typeof reply !== 'object' || typeof reply.text !== 'string') {
      throw new TypeError('[ss-chat] each reply must be an object with a string "text"');
    }

    const messageId = resolveReplyId(reply.messageId);
    view.appendMessage({
      role: 'agent',
      text: reply.text,
      messageId,
      form: reply.form,
    });

    if (Array.isArray(reply.suggestions) && reply.suggestions.length > 0) {
      suggestions = reply.suggestions;
    }

    rendered.push({ ...reply, messageId });
  }

  batch(() => {
    if (suggestions) view.setSuggestions(suggestions);
  });

  for (const reply of rendered) {
    state.appendToConversation({
      messageId: reply.messageId,
      role: 'agent',
      text: reply.text,
      timestamp: Date.now(),
    });
  }

  return rendered;
}

/**
 * Renders whatever `onSendMessage` (or a form's `onSubmit`) returned.
 *
 * Mirrors the caller's shape back: an array in, an array out; a single reply
 * in, a single reply out. That keeps `afterSubmitMessage` unchanged for anyone
 * who was already using it.
 *
 * @returns {object|object[]} the rendered reply, or replies.
 */
export async function renderResult(result, { view, state, signal, progress = {} }) {
  // A streamed reply is always one bubble — chunks have no room to say "start a
  // new message", and overloading them to mean that would make chunk semantics
  // ambiguous. Streaming therefore carries no form.
  //
  // A chunk may be `{ messageId }`, alone or with text, to give the bubble the
  // caller's id. It can arrive at any point, typically last, since a server
  // usually only knows the id once it has stored the answer — which is why the
  // thumbs wait for the stream to end. The last id given wins.
  if (isAsyncIterable(result)) {
    let messageId = generateUuid();
    let handle = null;
    let text = '';

    // Iterated by hand rather than with for-await: the async transform the
    // cjs/es/umd builds go through miscompiles `break` and `continue` inside a
    // for-await ("_interrupt is not defined"), and stopping early on abort
    // needs one of them. So the loop has neither, and closing the iterator —
    // what for-await's break would have done — is explicit.
    const iterator = result[Symbol.asyncIterator]();
    try {
      let step = await iterator.next();
      while (!step.done && !signal?.aborted) {
        const chunk = readChunk(step.value);
        if (chunk.messageId !== undefined) messageId = chunk.messageId;

        // An id-only chunk adds no text, and a bubble only opens for text.
        if (chunk.text) {
          text += chunk.text;
          if (!handle) {
            view.hideTyping();
            handle = view.beginAgentMessage({ messageId });
            progress.partial = handle.message;
          }
          handle.update(text);
        }

        step = await iterator.next();
      }
    } catch (error) {
      await closeIterator(iterator);
      throw error;
    }

    // Destroyed mid-stream: close the consumer's generator rather than leave it running.
    if (signal?.aborted) {
      await closeIterator(iterator);
      return { messageId, text };
    }

    if (!handle) {
      warn('onSendMessage returned a stream that yielded nothing — nothing to render');
      return { messageId, text };
    }

    handle.finish({ messageId });
    progress.partial = undefined;
    state.appendToConversation({ messageId, role: 'agent', text, timestamp: Date.now() });
    return { messageId, text };
  }

  const wasArray = Array.isArray(result);

  if (wasArray && result.length === 0) {
    warn('onSendMessage returned an empty array — nothing to render');
    return [];
  }

  const rendered = renderReplyList(toReplyList(result), { view, state });
  return wasArray ? rendered : rendered[0];
}

/**
 * What a thrown value asks of the error bubble. Read off any object, not only
 * an Error, so a plain `throw { displayText }` works too.
 *
 *   displayText  replaces the default wording
 *   retry        adds a button that runs stage 2 again with the same message
 *   restoreDraft the message was refused: back to the composer, out of history
 *
 * restoreDraft and retry say opposite things — the message was bad, or only
 * the answer failed — so when both are set the safer one wins: handing the
 * text back still lets the user send it again, and lets them edit it first.
 */
function readErrorOptions(error) {
  if (!error || typeof error !== 'object') return {};

  let { displayText } = error;
  if (displayText !== undefined && (typeof displayText !== 'string' || displayText === '')) {
    warn('ignoring an error displayText that is not a non-empty string');
    displayText = undefined;
  }

  const restoreDraft = error.restoreDraft === true;
  let retry = error.retry === true;
  if (restoreDraft && retry) {
    warn('an error set both restoreDraft and retry — restoring the draft and ignoring retry');
    retry = false;
  }

  return { displayText, retry, restoreDraft };
}

/**
 * Calls onSendSuggestion for a chip, when one is registered. A synchronous
 * throw is held rather than raised, so it surfaces at stage 2 like any other
 * producer failure.
 */
function produceSuggestion(turn, history, signal) {
  const { message, source, config, callbacks } = turn;
  if (source !== 'suggestion' || typeof callbacks.onSendSuggestion !== 'function') return {};

  try {
    return { produced: callbacks.onSendSuggestion(message, { history, config, signal }) };
  } catch (error) {
    return { producerError: error };
  }
}

/**
 * The three-stage message lifecycle:
 *   beforeSubmitMessage → onSendMessage → afterSubmitMessage
 * correlated across all three by messageId. No fetch, no timeout — that
 * boundary is held here at the code level. Retrying is the consumer's call:
 * it happens only when a thrown error asks for a retry button, and only when
 * the user clicks it.
 *
 * `source` names where the turn came from. `'suggestion'` routes stage 2 to
 * `onSendSuggestion` when the consumer registered one; everything else — a
 * typed message, `bot.submit()` — always goes to `onSendMessage`.
 *
 * `turns` is the instance's registry of in-flight turns (see createTurns);
 * destroy() aborts through it. Optional, so the lifecycle can run on its own.
 */
export async function submitMessage({
  text,
  source,
  config,
  view,
  state,
  callbacks,
  turns = createTurns(),
}) {
  const { beforeSubmitMessage, onMessageError } = callbacks;

  let message = {
    text,
    messageId: generateUuid(),
    sessionId: config.sessionId,
    timestamp: Date.now(),
  };

  // stage 1 — may transform or cancel; nothing has rendered yet
  try {
    const result = await beforeSubmitMessage?.(message);
    if (result === false) return;
    if (result) message = result;
  } catch (error) {
    report(onMessageError, error, message);
    return;
  }

  const entry = { ...message, role: 'user' };
  const turn = { message, source, config, view, state, callbacks, turns };
  const controller = turns.begin();
  if (controller.signal.aborted) return;

  // A chip click is answered by onSendSuggestion when one is registered, so it
  // is called here rather than at stage 2 proper: this is the last moment at
  // which nothing has rendered, and a synchronous `false` has always cancelled
  // the turn outright. Waiting for a promise first would delay the user's own
  // bubble, so an async handler resolving to `false` is handled later, where it
  // can only end the turn rather than erase it.
  //
  // The history it sees already includes this message, exactly as onSendMessage's
  // does — the entry is passed in rather than committed to state, because a
  // cancelled turn must leave nothing behind.
  const early = produceSuggestion(turn, state.conversation().concat(entry), controller.signal);
  if (early.produced === false) {
    turns.end(controller);
    return;
  }

  batch(() => {
    view.dismissRetry();
    view.appendMessage({ role: 'user', text: message.text, messageId: message.messageId });
    state.setDisabledSubmit(true);
    view.showTyping();
  });
  state.appendToConversation(entry);

  await answer(turn, controller, early);
}

/**
 * Runs the failed turn's stage 2 again: same message, same messageId, same
 * producer, and no second user bubble — the message is already in history.
 * Ignored while another turn is in flight.
 */
function retryTurn(turn) {
  const { view, state, turns } = turn;
  if (state.disabledSubmit()) return undefined;

  const controller = turns.begin();
  if (controller.signal.aborted) return undefined;

  batch(() => {
    view.clearFailure();
    state.setDisabledSubmit(true);
    view.showTyping();
  });

  return answer(turn, controller, produceSuggestion(turn, state.conversation(), controller.signal));
}

/** Stages 2 and 3 for a message already on screen and in history. */
async function answer(turn, controller, { produced, producerError }) {
  const { message, config, view, state, callbacks, turns } = turn;
  const { onSendMessage, afterSubmitMessage, onMessageError } = callbacks;
  const { signal } = controller;
  const progress = {};

  // stage 2 — the consumer produces the reply
  let reply;
  try {
    if (producerError) throw producerError;

    // Only awaited when there is something to await: on the ordinary path
    // `produced` is undefined, and an `await undefined` would still cost a
    // microtask before onSendMessage is even called.
    let result = produced === undefined ? undefined : await produced;

    // Nothing (or `true`) back from onSendSuggestion means it declined this
    // chip, so the turn falls through to onSendMessage. `true` counts as
    // declining only so the callback's original boolean contract still holds.
    if (!signal.aborted && (result === undefined || result === null || result === true)) {
      result = await onSendMessage(message, {
        history: state.conversation(),
        config,
        signal,
      });
    }

    // A `false` that arrived from a promise is too late to cancel — the message
    // is on screen — so it ends the turn with no reply instead of erasing it.
    if (!signal.aborted && result !== false) {
      reply = await renderResult(result, { view, state, signal, progress });
    }
  } catch (error) {
    turns.end(controller);
    // Destroyed mid-turn: the AbortError the consumer's fetch most likely threw
    // is the expected outcome, not a failure, and there is nothing left to draw on.
    if (signal.aborted) return;
    fail(turn, error, progress.partial);
    return;
  }

  turns.end(controller);
  if (signal.aborted) return;

  batch(() => {
    view.hideTyping();
    state.setDisabledSubmit(false);
  });

  // stage 3 — observational; never allowed to break the chat
  try {
    await afterSubmitMessage?.(message, reply);
  } catch (error) {
    report(onMessageError, error, message);
  }
}

/** Degrades a failed stage 2 visibly, in whatever way the thrown error asked for. */
function fail(turn, error, partial) {
  const { message, view, state, callbacks } = turn;
  const { displayText, retry, restoreDraft } = readErrorOptions(error);

  batch(() => {
    view.hideTyping();
    if (restoreDraft) view.restoreDraft(message);
    view.appendError({
      text: displayText,
      onRetry: retry ? () => retryTurn(turn) : undefined,
      partial,
    });
    state.setDisabledSubmit(false);
  });

  // A refused message was never sent, so it must not reach the next ctx.history.
  if (restoreDraft) state.removeFromConversation(message.messageId);

  report(callbacks.onMessageError, error, message);
}
