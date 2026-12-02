import { vi, beforeEach, afterEach } from 'vitest';
import { createChatbot } from '../../src/core/create-chatbot';

/**
 * A real widget, mounted in jsdom, with handles on its iframe document.
 * Registers its own setup and teardown, so call it at describe level.
 */
export function useWidget() {
  const ctx = { bot: null, doc: null, mount: null };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    ctx.mount = document.createElement('div');
    document.body.appendChild(ctx.mount);
  });

  afterEach(() => {
    ctx.bot?.destroy();
    ctx.bot = null;
    ctx.mount.remove();
    vi.restoreAllMocks();
  });

  ctx.boot = (options) => {
    ctx.bot = createChatbot({ mount: ctx.mount, ...options });
    ctx.doc = ctx.mount.querySelector('iframe').contentWindow.document;
    return ctx.bot;
  };

  ctx.$ = (selector) => ctx.doc.querySelector(selector);
  ctx.$$ = (selector) => [...ctx.doc.querySelectorAll(selector)];
  ctx.bubbles = () => ctx.$$('.ss-message').map((node) => node.textContent);
  ctx.agentWrappers = () => ctx.$$('.ss-message-wrapper.ss-left');

  return ctx;
}

/** Lets pending promise callbacks (and one macrotask) run. */
export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A promise with its resolve/reject exposed. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Is this thumb shown as the active rating? */
export const isActive = (button) => button.classList.contains('ss-feedback-active');
