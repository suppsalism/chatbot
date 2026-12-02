import { Message } from './message';
import { Typing } from './typing';
import { CLASS } from '../constants/class-names';

export class MessageWrapper {
  constructor({ doc, behavior = 'smooth', block = 'end', inline = 'end' }) {
    this.doc = doc;
    this.behavior = behavior;
    this.block = block;
    this.inline = inline;
    this.children = [];
    this.typing = null;
    this.feedbackDisabled = false;

    this.build();
  }

  build() {
    const wrapper = this.doc.createElement('div');
    wrapper.className = CLASS.messageWrapperWrapper;

    const container = this.doc.createElement('div');
    container.className = CLASS.messageWrapperContainer;
    wrapper.appendChild(container);

    const observer = new this.doc.defaultView.MutationObserver((mutationList) => {
      for (const mutation of mutationList) {
        if (mutation.type === 'childList') this.scrollToBottom();
      }
    });
    observer.observe(container, { attributes: true, childList: true, subtree: true });

    this.element = wrapper;
    this.container = container;
    this.observer = observer;
  }

  scrollToBottom() {
    this.container.scrollIntoView({
      behavior: this.behavior,
      block: this.block,
      inline: this.inline,
    });
  }

  showTyping({ avatar } = {}) {
    if (this.typing) return;
    this.typing = new Typing({ doc: this.doc, avatar });
    this.container.appendChild(this.typing.element);
  }

  hideTyping() {
    if (!this.typing) return;
    this.typing.destroy();
    this.typing = null;
  }

  /** Appends a bubble and returns the Message instance (its setText() drives streaming). */
  appendMessage(options) {
    // A bubble that appears while a rating is in flight joins the lock in force.
    const message = new Message({
      ...options,
      doc: this.doc,
      feedbackDisabled: this.feedbackDisabled,
    });
    this.children.push(message);
    this.container.appendChild(message.element);
    return message;
  }

  /** Locks every feedback pair in the conversation together (spec: same disable pattern as suggestions). */
  setFeedbackDisabled(disabled) {
    this.feedbackDisabled = disabled;
    this.children.forEach((child) => child.setFeedbackDisabled(disabled));
  }

  /** The most recent bubble with this id, or null. */
  findMessage(messageId) {
    for (let i = this.children.length - 1; i >= 0; i -= 1) {
      if (this.children[i].messageId === messageId) return this.children[i];
    }
    return null;
  }

  /** Removes one bubble — a failed turn's error or partial answer, cleared by a retry. */
  removeMessage(message) {
    const index = this.children.indexOf(message);
    if (index === -1) return;
    this.children.splice(index, 1);
    message.destroy();
  }

  destroy() {
    this.observer.disconnect();
    this.hideTyping();
    this.children.forEach((child) => child.destroy());
    this.element.remove();
  }
}
