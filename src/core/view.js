import { Wrapper } from '../components/wrapper';
import { Launcher } from '../components/launcher';
import { Thead } from '../components/thead';
import { MessageWrapper } from '../components/message-wrapper';
import { SuggestionWrapper } from '../components/suggestion-wrapper';
import { Composer } from '../components/composer';
import { Signature } from '../components/signature';

import { submitMessage, renderResult } from './lifecycle';
import { normalizeFormSpec } from './form-spec';
import { reportError } from './safe-invoke';

const DEFAULT_ERROR_TEXT = 'Something went wrong. Please try again.';

/**
 * Builds the component tree inside the iframe document and returns the `view`
 * façade — the single object the rest of core talks to when it needs the DOM
 * to change. Nothing outside this file holds a component reference, which is
 * what keeps createChatbot() pure wiring and makes destroy() a single call.
 *
 * @returns {{
 *   appendMessage: (entry: {role: string, text: string, messageId?: string,
 *     feedback?: 'up'|'down'|null, form?: object}) => object,
 *   beginAgentMessage: (entry: {messageId: string}) =>
 *     {update: (text: string) => void, finish: (final: {messageId: string}) => void},
 *   appendError: (options?: {text?: string, onRetry?: () => void}) => void,
 *   dismissRetry: () => void,
 *   clearFailure: () => void,
 *   restoreDraft: (message: {messageId: string, text: string}) => void,
 *   showTyping: () => void,
 *   hideTyping: () => void,
 *   setSuggestions: (list: string[]) => void,
 *   setSubmitDisabled: (disabled: boolean) => void,
 *   applyConfig: (config: object) => void,
 *   destroy: () => void,
 * }}
 */
export function createView({
  doc,
  shell,
  getConfig,
  state,
  callbacks,
  turns,
  closeChat,
  toggleChat,
}) {
  const wrapper = new Wrapper({ doc });

  const launcher = new Launcher({
    doc: shell.doc,
    avatar: getConfig().avatar,
    orientation: getConfig().orientation,
    onToggle: toggleChat,
  });
  shell.element.appendChild(launcher.element);

  const thead = new Thead({
    doc,
    avatar: getConfig().avatar,
    name: getConfig().name,
    onClose: closeChat,
  });
  wrapper.content.appendChild(thead.element);

  const messageWrapper = new MessageWrapper({ doc });
  wrapper.content.appendChild(messageWrapper.element);

  const suggestionWrapper = new SuggestionWrapper({ doc });
  wrapper.content.appendChild(suggestionWrapper.element);

  const composer = new Composer({
    doc,
    message: state.message,
    setMessage: state.setMessage,
    disabledSubmit: state.disabledSubmit,
    placeholder: getConfig().placeholder,
    onSend: (text) => submitMessage({ text, config: getConfig(), view, state, callbacks, turns }),
  });
  wrapper.content.appendChild(composer.element);

  let signature = null;
  if (getConfig().signature) {
    signature = new Signature({ doc });
    wrapper.content.appendChild(signature.element);
  }

  doc.body.appendChild(wrapper.element);

  /**
   * Hands a rating to onFeedbackSubmit. Resolves to false when the callback
   * throws or rejects, which is what tells the thumbs to go back to the rating
   * they showed before — they only ever settle on one the consumer accepted.
   * Every pair is locked meanwhile, so two ratings are never in flight at once.
   */
  async function handleFeedback(fb) {
    messageWrapper.setFeedbackDisabled(true);
    try {
      await callbacks.onFeedbackSubmit?.(fb);
      return true;
    } catch (error) {
      reportError(callbacks, error);
      return false;
    } finally {
      messageWrapper.setFeedbackDisabled(false);
    }
  }

  const isFeedbackClearable = () => getConfig().feedbackClearable;

  function feedbackHandler(role) {
    return role === 'agent' && getConfig().collectFeedback ? handleFeedback : undefined;
  }

  // The failed turn on screen, if any: its error bubble and, for a stream that
  // broke partway, its partial answer. Only one turn can be retried — the most
  // recent — so this is a single slot.
  let failure = null;

  // Chips run the same lifecycle as a typed message; `source` is what lets
  // stage 2 pick onSendSuggestion over onSendMessage. The choice lives in
  // lifecycle.js because it has to sit between beforeSubmitMessage and the
  // first render, which is not something the view can see.
  function handleSuggestionClick(text) {
    submitMessage({
      text,
      source: 'suggestion',
      config: getConfig(),
      view,
      state,
      callbacks,
      turns,
    });
  }

  /**
   * Runs a form's own onSubmit and translates what it returned into the one
   * thing the Form component needs to know — whether to close:
   *
   *   false          → leave the form editable, so the consumer can reject it
   *   a reply/replies → rendered as new agent messages, then the form locks
   *   anything else  → the form just locks
   *
   * Locking is what stops the same lead being submitted twice. A returned reply
   * may itself carry a form, which is what makes multi-step flows work: the
   * rendering path is the same one onSendMessage uses, so it composes with no
   * special case here.
   *
   * @returns {Promise<boolean>} true when the form should lock.
   */
  async function runFormSubmit(spec, messageId, values) {
    const context = {
      formId: spec.id,
      messageId,
      sessionId: getConfig().sessionId,
    };

    let result;
    try {
      result = await spec.onSubmit(values, context);
    } catch (error) {
      reportError(callbacks, error);
      return false;
    }

    if (result === false) return false;

    if (result !== undefined && result !== null) {
      try {
        await renderResult(result, { view, state });
      } catch (error) {
        reportError(callbacks, error);
      }
    }

    return true;
  }

  getConfig().suggestedMessages.forEach((text) => {
    suggestionWrapper.addSuggestion({ text, onClick: handleSuggestionClick });
  });

  const view = {
    appendMessage({ role, text, messageId, form, feedback }) {
      const config = getConfig();
      const spec = role === 'agent' ? normalizeFormSpec(form, { messageId }) : null;

      // The component gets one `form` object and nothing else. The consumer's
      // handler is swapped for the wired one in the same slot, so there is never
      // a live handler and a dead one in scope at the same time.
      const wired =
        spec && spec.onSubmit
          ? { ...spec, onSubmit: (values) => runFormSubmit(spec, messageId, values) }
          : (spec ?? undefined);

      return messageWrapper.appendMessage({
        role,
        text,
        messageId,
        avatar: role === 'agent' ? config.avatar : undefined,
        brandColor: config.brandColor,
        onFeedback: feedbackHandler(role),
        feedback,
        isFeedbackClearable,
        form: wired,
        rich: role === 'agent',
      });
    },

    // The thumbs stay off a streaming bubble until finish(): a half-written
    // answer can't be rated, and its final id may only arrive with the last
    // chunk. A stream that fails never finishes, so it never gets thumbs.
    beginAgentMessage({ messageId }) {
      const config = getConfig();
      const message = messageWrapper.appendMessage({
        role: 'agent',
        text: '',
        messageId,
        avatar: config.avatar,
        brandColor: config.brandColor,
        onFeedback: feedbackHandler('agent'),
        isFeedbackClearable,
        deferFeedback: true,
        rich: true,
      });
      return {
        update: (text) => message.setText(text),
        finish: ({ messageId: finalId } = {}) => {
          message.showFeedback({ messageId: finalId, disabled: messageWrapper.feedbackDisabled });
        },
        message,
      };
    },

    /**
     * Renders the failed-turn bubble. `text` replaces the default wording;
     * `onRetry` adds a button that runs the turn again. `partial` is the bubble
     * of a stream that broke partway, removed along with the error on retry.
     */
    appendError({ text, onRetry, partial } = {}) {
      const config = getConfig();
      view.dismissRetry();
      const error = messageWrapper.appendMessage({
        role: 'agent',
        text: text ?? DEFAULT_ERROR_TEXT,
        error: true,
        avatar: config.avatar,
        brandColor: config.brandColor,
        onRetry,
      });
      failure = onRetry ? { error, partial } : null;
    },

    /** A new turn has started, so the previous failure can no longer be retried. */
    dismissRetry() {
      failure?.error.removeRetry();
      failure = null;
    },

    /** A retry has started: the failed turn's error and partial answer give way to it. */
    clearFailure() {
      if (!failure) return;
      messageWrapper.removeMessage(failure.error);
      if (failure.partial) messageWrapper.removeMessage(failure.partial);
      failure = null;
    },

    /** A refused message: its bubble reads as not sent, and its text goes back in the composer. */
    restoreDraft({ messageId, text }) {
      messageWrapper.findMessage(messageId)?.markUnsent();
      composer.setText(text);
    },

    showTyping() {
      messageWrapper.showTyping({ avatar: getConfig().avatar });
    },

    hideTyping() {
      messageWrapper.hideTyping();
    },

    setSuggestions(list) {
      suggestionWrapper.setSuggestions(list, handleSuggestionClick);
    },

    setSubmitDisabled(disabled) {
      suggestionWrapper.setDisabled(disabled);
    },

    applyConfig(config) {
      thead.setName(config.name);
      thead.setAvatar(config.avatar);
      composer.setPlaceholder(config.placeholder);
      launcher.setAvatar(config.avatar);

      if (config.signature && !signature) {
        signature = new Signature({ doc });
        wrapper.content.appendChild(signature.element);
      } else if (!config.signature && signature) {
        signature.destroy();
        signature = null;
      }
    },

    destroy() {
      launcher.destroy();
      signature?.destroy();
      composer.destroy();
      suggestionWrapper.destroy();
      messageWrapper.destroy();
      thead.destroy();
      wrapper.destroy();
    },
  };

  return view;
}
