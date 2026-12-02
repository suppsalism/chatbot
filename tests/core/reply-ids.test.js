import { describe, it, expect, vi } from 'vitest';
import { useWidget, flush, deferred } from '../helpers/boot';

describe('caller-chosen ids on replies', () => {
  const w = useWidget();

  it('keeps a reply object messageId, in history, feedback and afterSubmitMessage', async () => {
    const onFeedbackSubmit = vi.fn();
    const afterSubmitMessage = vi.fn();
    w.boot({
      collectFeedback: true,
      onSendMessage: () => ({ text: 'ok', messageId: 'srv-42' }),
      onFeedbackSubmit,
      afterSubmitMessage,
    });

    await w.bot.submit('hi');

    expect(w.bot.getState().messages[1].messageId).toBe('srv-42');
    expect(afterSubmitMessage.mock.calls[0][1].messageId).toBe('srv-42');
    w.$('.ss-feedback-up').click();
    expect(onFeedbackSubmit).toHaveBeenCalledWith({ messageId: 'srv-42', value: 'up' });
  });

  it('keeps ids per element of an array, generating the missing ones', async () => {
    w.boot({ onSendMessage: () => [{ text: 'a', messageId: 'x' }, { text: 'b' }] });
    await w.bot.submit('hi');

    const [, first, second] = w.bot.getState().messages;
    expect(first.messageId).toBe('x');
    expect(second.messageId).toMatch(/.+/);
    expect(second.messageId).not.toBe('x');
  });

  it('replaces an invalid id with a generated one, with a warning', async () => {
    w.boot({ onSendMessage: () => ({ text: 'a', messageId: 7 }) });
    await w.bot.submit('hi');

    expect(w.bot.getState().messages[1].messageId).toEqual(expect.any(String));
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('invalid reply messageId'));
  });
});

describe('caller-chosen ids on streams', () => {
  const w = useWidget();

  it('takes the id from a { messageId } chunk without adding text', async () => {
    const onFeedbackSubmit = vi.fn();
    const afterSubmitMessage = vi.fn();
    w.boot({
      collectFeedback: true,
      onFeedbackSubmit,
      afterSubmitMessage,
      onSendMessage: async function* () {
        yield 'Hello';
        yield { text: ' world' };
        yield { messageId: 'srv-stream' };
      },
    });

    await w.bot.submit('hi');

    expect(w.bubbles()).toEqual(['hi', 'Hello world']);
    expect(w.bot.getState().messages[1]).toMatchObject({
      messageId: 'srv-stream',
      text: 'Hello world',
    });
    expect(afterSubmitMessage.mock.calls[0][1]).toEqual({
      messageId: 'srv-stream',
      text: 'Hello world',
    });
    w.$('.ss-feedback-down').click();
    expect(onFeedbackSubmit).toHaveBeenCalledWith({ messageId: 'srv-stream', value: 'down' });
  });

  it('accepts the id before any text, without opening an empty bubble', async () => {
    w.boot({
      onSendMessage: async function* () {
        yield { messageId: 'early' };
        yield 'text';
      },
    });
    await w.bot.submit('hi');

    expect(w.bubbles()).toEqual(['hi', 'text']);
    expect(w.bot.getState().messages[1].messageId).toBe('early');
  });

  it('hides the thumbs on the streaming bubble until the stream ends', async () => {
    const gate = deferred();
    w.boot({
      collectFeedback: true,
      onSendMessage: async function* () {
        yield 'partial';
        await gate.promise;
        yield { messageId: 'final' };
      },
    });

    const turn = w.bot.submit('hi');
    await flush();

    expect(w.bubbles()).toEqual(['hi', 'partial']);
    expect(w.$$('.ss-feedback-wrapper')).toHaveLength(0);

    gate.resolve();
    await turn;
    expect(w.$$('.ss-feedback-wrapper')).toHaveLength(1);
  });

  it('keeps earlier answers ratable while a new one streams', async () => {
    const gate = deferred();
    const onFeedbackSubmit = vi.fn();
    let call = 0;
    w.boot({
      collectFeedback: true,
      onFeedbackSubmit,
      onSendMessage: async function* () {
        call += 1;
        if (call === 1) {
          yield { text: 'first', messageId: 'one' };
          return;
        }
        yield 'second';
        await gate.promise;
      },
    });

    await w.bot.submit('a');
    const turn = w.bot.submit('b');
    await flush();

    const up = w.$('.ss-feedback-up');
    expect(up.disabled).toBe(false);
    up.click();
    expect(onFeedbackSubmit).toHaveBeenCalledWith({ messageId: 'one', value: 'up' });

    gate.resolve();
    await turn;
  });

  it('gives a stream that fails partway no thumbs', async () => {
    w.boot({
      collectFeedback: true,
      onMessageError: () => {},
      onSendMessage: async function* () {
        yield 'partial';
        throw new Error('upstream');
      },
    });

    await w.bot.submit('hi');

    expect(w.bubbles()).toEqual(['hi', 'partial', 'Something went wrong. Please try again.']);
    expect(w.$$('.ss-feedback-wrapper')).toHaveLength(0);
  });

  it('falls back to its own UUID when no id is streamed, exactly as before', async () => {
    const onFeedbackSubmit = vi.fn();
    w.boot({
      collectFeedback: true,
      onFeedbackSubmit,
      onSendMessage: async function* () {
        yield 'plain';
      },
    });

    await w.bot.submit('hi');
    w.$('.ss-feedback-up').click();

    const { messageId } = w.bot.getState().messages[1];
    expect(messageId).toMatch(/^[0-9a-f-]{36}$/);
    expect(onFeedbackSubmit).toHaveBeenCalledWith({ messageId, value: 'up' });
  });

  it('never appends "undefined" for a chunk without text', async () => {
    w.boot({
      onSendMessage: async function* () {
        yield 'a';
        yield {};
        yield { messageId: 'id' };
        yield 'b';
      },
    });
    await w.bot.submit('hi');
    expect(w.bubbles()).toEqual(['hi', 'ab']);
  });
});
