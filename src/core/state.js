import { createSignal, createEffect } from '../reactive/signal';
import { seedConversation } from './history';

/**
 * The four signals the widget owns.
 *
 * `seed` is what the conversation starts with — see seedConversation(). It
 * defaults to `initialMessages` alone. Its `feedback` field is view-only and is
 * dropped here, so every conversation entry has the same shape.
 */
export function initState(config, seed = seedConversation(config)) {
  const [message, setMessage] = createSignal('');
  const [disabledSubmit, setDisabledSubmit] = createSignal(false);
  const [chatVisible, setChatVisible] = createSignal(Boolean(config.autoOpen));
  const [conversation, setConversation] = createSignal(
    // eslint-disable-next-line no-unused-vars
    seed.map(({ feedback, ...entry }) => entry)
  );

  function appendToConversation(entry) {
    setConversation((current) => [...current, entry]);
  }

  /** Takes back a message that was never sent, so it stops appearing in `ctx.history`. */
  function removeFromConversation(messageId) {
    setConversation((current) => current.filter((entry) => entry.messageId !== messageId));
  }

  return {
    message,
    setMessage,
    disabledSubmit,
    setDisabledSubmit,
    chatVisible,
    setChatVisible,
    conversation,
    appendToConversation,
    removeFromConversation,
  };
}

/** The two DOM effects bound outside any single component. */
export function bindEffects({ state, shell, view }) {
  createEffect(() => shell.setVisible(state.chatVisible()));
  createEffect(() => view.setSubmitDisabled(state.disabledSubmit()));
}
