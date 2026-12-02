import { describe, it, expect, vi } from 'vitest';
import { useWidget, flush, isActive } from '../helpers/boot';

describe('feedback', () => {
  const w = useWidget();

  const thumbs = () => ({ up: w.$('.ss-feedback-up'), down: w.$('.ss-feedback-down') });

  async function bootWithReply(options) {
    w.boot({
      collectFeedback: true,
      onSendMessage: () => ({ text: 'ok', messageId: 'm' }),
      ...options,
    });
    await w.bot.submit('hi');
    return thumbs();
  }

  it('re-sends the same rating on the active thumb when not clearable (v3.0 behavior)', async () => {
    const onFeedbackSubmit = vi.fn();
    const { up } = await bootWithReply({ onFeedbackSubmit });

    up.click();
    await flush();
    up.click();
    await flush();

    expect(onFeedbackSubmit.mock.calls.map(([fb]) => fb.value)).toEqual(['up', 'up']);
    expect(isActive(up)).toBe(true);
  });

  it('clears the rating with value null when feedbackClearable is on', async () => {
    const onFeedbackSubmit = vi.fn();
    const { up, down } = await bootWithReply({ feedbackClearable: true, onFeedbackSubmit });

    up.click();
    await flush();
    up.click();
    await flush();

    expect(onFeedbackSubmit).toHaveBeenLastCalledWith({ messageId: 'm', value: null });
    expect(isActive(up)).toBe(false);
    expect(isActive(down)).toBe(false);
  });

  it('clears a rating restored from history', async () => {
    const onFeedbackSubmit = vi.fn();
    w.boot({
      collectFeedback: true,
      feedbackClearable: true,
      history: [{ role: 'agent', text: 'old', messageId: 'h', feedback: 'up' }],
      onSendMessage: () => 'ok',
      onFeedbackSubmit,
    });

    w.$('.ss-feedback-up').click();
    await flush();

    expect(onFeedbackSubmit).toHaveBeenCalledWith({ messageId: 'h', value: null });
    expect(isActive(w.$('.ss-feedback-up'))).toBe(false);
  });

  it('can be turned on with updateConfig', async () => {
    const onFeedbackSubmit = vi.fn();
    const { up } = await bootWithReply({ onFeedbackSubmit });

    up.click();
    await flush();
    w.bot.updateConfig({ feedbackClearable: true });
    up.click();
    await flush();

    expect(onFeedbackSubmit).toHaveBeenLastCalledWith({ messageId: 'm', value: null });
  });

  describe('a rating the callback rejects goes back to the previous one', () => {
    it('from up to down, back to up — on a rejected promise', async () => {
      const onFeedbackSubmit = vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('server said no'));
      const onMessageError = vi.fn();
      const { up, down } = await bootWithReply({ onFeedbackSubmit, onMessageError });

      up.click();
      await flush();
      down.click();
      await flush();

      expect(isActive(up)).toBe(true);
      expect(isActive(down)).toBe(false);
      expect(onMessageError).toHaveBeenCalledWith(expect.any(Error), undefined);
    });

    it('back to no rating — on a synchronous throw', async () => {
      const onFeedbackSubmit = vi.fn(() => {
        throw new Error('sync');
      });
      const { up } = await bootWithReply({ onFeedbackSubmit, onMessageError: () => {} });

      up.click();
      await flush();

      expect(isActive(up)).toBe(false);
    });

    it('a failed clear keeps the rating', async () => {
      const onFeedbackSubmit = vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('no'));
      const { up } = await bootWithReply({
        feedbackClearable: true,
        onFeedbackSubmit,
        onMessageError: () => {},
      });

      up.click();
      await flush();
      up.click();
      await flush();

      expect(isActive(up)).toBe(true);
    });

    it('shows the new rating while the callback is still deciding', async () => {
      let settle;
      const onFeedbackSubmit = vi.fn(() => new Promise((resolve) => (settle = resolve)));
      const { down } = await bootWithReply({ onFeedbackSubmit });

      down.click();
      await flush();
      expect(isActive(down)).toBe(true);
      expect(down.disabled).toBe(true);

      settle();
      await flush();
      expect(isActive(down)).toBe(true);
      expect(down.disabled).toBe(false);
    });
  });

  it('exposes the rating through aria-pressed', async () => {
    const { up, down } = await bootWithReply({});
    up.click();
    await flush();
    expect(up.getAttribute('aria-pressed')).toBe('true');
    expect(down.getAttribute('aria-pressed')).toBe('false');
  });
});
