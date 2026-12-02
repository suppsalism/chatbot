import { describe, it, expect, vi } from 'vitest';
import { useWidget, flush } from '../helpers/boot';

const DEFAULT = 'Something went wrong. Please try again.';

function refusal(props) {
  return Object.assign(new Error('refused'), props);
}

describe('errors thrown from onSendMessage', () => {
  const w = useWidget();

  it('keeps the default wording and no button for a plain error', async () => {
    w.boot({ onSendMessage: () => Promise.reject(new Error('x')), onMessageError: () => {} });
    await w.bot.submit('hi');

    expect(w.bubbles()).toEqual(['hi', DEFAULT]);
    expect(w.$('.ss-message-retry')).toBeNull();
    expect(w.bot.getState().messages.map((m) => m.text)).toEqual(['hi']);
  });

  it('shows displayText in place of the default', async () => {
    w.boot({
      onSendMessage: () => {
        throw refusal({ displayText: 'Try again in 30 seconds.' });
      },
      onMessageError: () => {},
    });
    await w.bot.submit('hi');
    expect(w.bubbles()).toEqual(['hi', 'Try again in 30 seconds.']);
  });

  it('reads the options off a thrown plain object too', async () => {
    w.boot({
      onSendMessage: () => {
        throw { displayText: 'nope' }; // eslint-disable-line no-throw-literal
      },
      onMessageError: () => {},
    });
    await w.bot.submit('hi');
    expect(w.bubbles()).toEqual(['hi', 'nope']);
  });

  it('still calls onMessageError with the error and the message', async () => {
    const onMessageError = vi.fn();
    const error = refusal({ retry: true });
    w.boot({ onSendMessage: () => Promise.reject(error), onMessageError });
    await w.bot.submit('hi');
    expect(onMessageError).toHaveBeenCalledWith(error, expect.objectContaining({ text: 'hi' }));
  });

  describe('restoreDraft', () => {
    it('puts the text back, marks the bubble unsent, and drops it from history', async () => {
      let call = 0;
      const seen = [];
      w.boot({
        onSendMessage: (message, ctx) => {
          call += 1;
          seen.push(ctx.history.map((e) => e.text));
          if (call === 1) throw refusal({ restoreDraft: true, displayText: 'Slow down.' });
          return 'ok';
        },
        onMessageError: () => {},
      });

      await w.bot.submit('line one\nline two');

      expect(w.$('.ss-composer-textarea').innerHTML).toBe('line one<br>line two');
      const unsent = w.$('.ss-message-wrapper.ss-right');
      expect(unsent.classList.contains('ss-message-unsent')).toBe(true);
      expect(unsent.querySelector('.ss-message-status').textContent).toBe('Not sent');
      expect(w.bot.getState().messages).toEqual([]);
      expect(w.bot.getState().pending).toBe(false);

      // the composer is live again and holds the draft, so sending it just works
      w.$('.ss-composer-highlight').click();
      await flush();
      await flush();

      expect(seen[1]).toEqual(['line one\nline two']);
      expect(w.bot.getState().messages.map((m) => m.text)).toEqual(['line one\nline two', 'ok']);
    });

    it('wins over retry, with a warning', async () => {
      w.boot({
        onSendMessage: () => {
          throw refusal({ restoreDraft: true, retry: true });
        },
        onMessageError: () => {},
      });
      await w.bot.submit('hi');

      expect(w.$('.ss-message-retry')).toBeNull();
      expect(w.$('.ss-composer-textarea').textContent).toBe('hi');
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('ignoring retry'));
    });
  });

  describe('retry', () => {
    it('runs stage 2 again with the same message, and no second user bubble', async () => {
      const onSendMessage = vi
        .fn()
        .mockRejectedValueOnce(refusal({ retry: true }))
        .mockResolvedValueOnce('second time lucky');
      const afterSubmitMessage = vi.fn();
      w.boot({ onSendMessage, afterSubmitMessage, onMessageError: () => {} });

      await w.bot.submit('hi');
      expect(w.bubbles()).toEqual(['hi', DEFAULT]);

      w.$('.ss-message-retry').click();
      await flush();

      expect(w.bubbles()).toEqual(['hi', 'second time lucky']);
      const [first, firstCtx] = onSendMessage.mock.calls[0];
      const [second, secondCtx] = onSendMessage.mock.calls[1];
      expect(second).toBe(first);
      expect(secondCtx.history.map((e) => e.text)).toEqual(['hi']);
      expect(firstCtx.history.map((e) => e.text)).toEqual(['hi']);
      expect(afterSubmitMessage).toHaveBeenCalledWith(first, expect.any(Object));
      expect(w.bot.getState().messages.map((m) => m.text)).toEqual(['hi', 'second time lucky']);
    });

    it('removes the partial bubble of a stream that broke', async () => {
      let call = 0;
      w.boot({
        onSendMessage: async function* () {
          call += 1;
          if (call === 1) {
            yield 'half an ans';
            throw refusal({ retry: true });
          }
          yield 'a whole answer';
        },
        onMessageError: () => {},
      });

      await w.bot.submit('hi');
      expect(w.bubbles()).toEqual(['hi', 'half an ans', DEFAULT]);

      w.$('.ss-message-retry').click();
      await flush();
      expect(w.bubbles()).toEqual(['hi', 'a whole answer']);
    });

    it('can fail again, offering another retry', async () => {
      const onSendMessage = vi.fn().mockRejectedValue(refusal({ retry: true }));
      w.boot({ onSendMessage, onMessageError: () => {} });

      await w.bot.submit('hi');
      w.$('.ss-message-retry').click();
      await flush();

      expect(onSendMessage).toHaveBeenCalledTimes(2);
      expect(w.bubbles()).toEqual(['hi', DEFAULT]);
      expect(w.$$('.ss-message-retry')).toHaveLength(1);
    });

    it('goes back through onSendSuggestion when the turn came from a chip', async () => {
      const onSendSuggestion = vi
        .fn()
        .mockRejectedValueOnce(refusal({ retry: true }))
        .mockResolvedValueOnce('from the chip handler');
      const onSendMessage = vi.fn();
      w.boot({
        suggestedMessages: ['Pricing'],
        onSendSuggestion,
        onSendMessage,
        onMessageError: () => {},
      });

      w.$('.ss-suggestion').click();
      await flush();
      w.$('.ss-message-retry').click();
      await flush();

      expect(onSendSuggestion).toHaveBeenCalledTimes(2);
      expect(onSendMessage).not.toHaveBeenCalled();
      expect(w.bubbles()).toEqual(['Pricing', 'from the chip handler']);
    });

    it('is withdrawn once a new message is sent', async () => {
      const onSendMessage = vi
        .fn()
        .mockRejectedValueOnce(refusal({ retry: true }))
        .mockResolvedValue('ok');
      w.boot({ onSendMessage, onMessageError: () => {} });

      await w.bot.submit('first');
      await w.bot.submit('second');

      expect(w.$('.ss-message-retry')).toBeNull();
      expect(w.bubbles()).toEqual(['first', DEFAULT, 'second', 'ok']);
    });

    it('does nothing while another turn is in flight', async () => {
      let release;
      const onSendMessage = vi
        .fn()
        .mockRejectedValueOnce(refusal({ retry: true }))
        .mockImplementation(() => new Promise((resolve) => (release = resolve)));
      w.boot({ onSendMessage, onMessageError: () => {} });

      await w.bot.submit('hi');
      const retry = w.$('.ss-message-retry');
      retry.click();
      retry.click();
      await flush();

      expect(onSendMessage).toHaveBeenCalledTimes(2);
      release('done');
      await flush();
    });
  });
});
