import { getTextColorForBackground } from '../utils/color';
import { renderRichText } from '../utils/rich-text';
import { CLASS } from '../constants/class-names';
import { Feedback } from './feedback';
import { Form } from './form';

export class Message {
  constructor({
    doc,
    role, // 'user' | 'agent'
    text,
    avatar,
    brandColor = '#2563eb',
    error = false,
    messageId,
    onFeedback,
    feedback = null, // the rating to show as active, e.g. one restored from history
    isFeedbackClearable,
    feedbackDisabled = false, // the conversation-wide lock in force when this bubble appears
    deferFeedback = false, // streaming: the thumbs only appear once showFeedback() is called
    onRetry, // error bubbles only: shows a retry button that calls this
    form, // normalized spec, its onSubmit already wired by core/view
    rich = false, // parse markers in `text`; only ever true for agent-authored text
  }) {
    this.doc = doc;
    this.role = role;
    this.rich = rich;
    this.avatar = avatar;
    this.brandColor = brandColor;
    this.error = error;
    this.messageId = messageId;
    this.onFeedback = onFeedback;
    this.feedbackValue = feedback;
    this.isFeedbackClearable = isFeedbackClearable;
    this.onRetry = onRetry;
    this.formSpec = form;
    this.children = [];
    // Kept as a field because setFeedbackDisabled() reaches for it later; the
    // Form needs no such handle, so it lives only in `children` for teardown.
    this.feedback = null;
    this.retryButton = null;
    this.retryListener = null;

    this.build(text);
    if (this.onFeedback && !deferFeedback) this.showFeedback({ disabled: feedbackDisabled });
  }

  build(text) {
    const position = this.role === 'user' ? CLASS.messageRight : CLASS.messageLeft;

    const wrapper = this.doc.createElement('div');
    wrapper.className = `${CLASS.messageWrapper} ${position}`;
    wrapper.style.setProperty('--ss-bg-color', this.brandColor);
    wrapper.style.setProperty('--ss-txt-color', getTextColorForBackground(this.brandColor));

    const container = this.doc.createElement('div');
    container.className = CLASS.messageContainer;
    wrapper.appendChild(container);

    const group = this.doc.createElement('div');
    group.className = CLASS.messageGroup;
    container.appendChild(group);

    if (this.role === 'agent') {
      const avatarWrapper = this.doc.createElement('div');
      avatarWrapper.className = CLASS.messageAvatarWrapper;

      if (this.avatar) {
        const img = this.doc.createElement('img');
        img.className = CLASS.messageAvatar;
        img.src = this.avatar;
        img.alt = 'Brand logo';
        avatarWrapper.appendChild(img);
      }

      group.appendChild(avatarWrapper);
    }

    const bubble = this.doc.createElement('span');
    bubble.className = `${CLASS.message} ${position}${this.error ? ` ${CLASS.messageError}` : ''}`;
    group.appendChild(bubble);

    const textSpan = this.doc.createElement('span');
    bubble.appendChild(textSpan);
    // Assigned before setText() so the first render goes through the same path
    // every streamed update will.
    this.textSpan = textSpan;
    this.setText(text);

    // A form belongs to the bubble it arrived with, so it sits inside the
    // message rather than in a shared region of the panel.
    if (this.formSpec) {
      const form = new Form({ doc: this.doc, spec: this.formSpec });
      this.children.push(form);
      container.appendChild(form.element);
    }

    if (this.onRetry) {
      const retry = this.doc.createElement('button');
      retry.type = 'button';
      retry.className = CLASS.messageRetry;
      retry.textContent = 'Retry';
      this.retryListener = () => this.onRetry();
      retry.addEventListener('click', this.retryListener);
      container.appendChild(retry);
      this.retryButton = retry;
    }

    this.element = wrapper;
    this.container = container;
    this.bubble = bubble;
  }

  /**
   * Adds the thumbs. Called from the constructor for a complete message, and by
   * core once a stream has finished, so a half-written answer can't be rated
   * and its thumbs never flash on in a disabled state. `messageId` is the id the
   * stream ended with, which may not be the one the bubble started with.
   */
  showFeedback({ messageId = this.messageId, disabled = false } = {}) {
    this.messageId = messageId;
    if (!this.onFeedback || this.feedback) return;

    const feedback = new Feedback({
      doc: this.doc,
      messageId,
      value: this.feedbackValue,
      isClearable: this.isFeedbackClearable,
      onSubmit: this.onFeedback,
    });
    feedback.setDisabled(disabled);
    this.feedback = feedback;
    this.children.push(feedback);
    this.container.appendChild(feedback.element);
  }

  /** Removes the retry button, leaving the error text; a no-op on other bubbles. */
  removeRetry() {
    if (!this.retryButton) return;
    this.retryButton.removeEventListener('click', this.retryListener);
    this.retryButton.remove();
    this.retryButton = null;
  }

  /** Marks a user bubble whose message was refused, so it reads as never having been sent. */
  markUnsent() {
    if (this.element.classList.contains(CLASS.messageUnsent)) return;
    this.element.classList.add(CLASS.messageUnsent);

    const status = this.doc.createElement('span');
    status.className = CLASS.messageStatus;
    status.textContent = 'Not sent';
    this.container.appendChild(status);
  }

  /**
   * Replaces the bubble's content. Streaming calls this once per chunk with the
   * full accumulated text, so a rich message is re-parsed from scratch each
   * time — which is what lets a marker split across two chunks resolve as soon
   * as its closing pair arrives.
   */
  setText(text) {
    if (!this.rich) {
      this.textSpan.textContent = text;
      return;
    }

    this.textSpan.textContent = '';
    this.textSpan.appendChild(renderRichText(this.doc, text));
  }

  /** No-op when this message has no feedback pair (user messages, or collectFeedback off). */
  setFeedbackDisabled(disabled) {
    this.feedback?.setDisabled(disabled);
  }

  destroy() {
    this.removeRetry();
    this.children.forEach((child) => child.destroy());
    this.element.remove();
  }
}
