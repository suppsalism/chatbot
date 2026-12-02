import { describe, it, expect, vi } from 'vitest';
import { useWidget, flush, deferred } from '../helpers/boot';

describe('ctx.signal and destroy()', () => {
  const w = useWidget();

  it('passes a fresh, live AbortSignal to onSendMessage on every turn', async () => {
    const signals = [];
    w.boot({
      onSendMessage: (message, ctx) => {
        signals.push(ctx.signal);
        return 'ok';
      },
    });

    await w.bot.submit('a');
    await w.bot.submit('b');

    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals.every((s) => !s.aborted)).toBe(true);
  });

  it('passes it to onSendSuggestion too', async () => {
    const onSendSuggestion = vi.fn(() => 'ok');
    w.boot({ suggestedMessages: ['Chip'], onSendSuggestion, onSendMessage: () => 'no' });

    w.$('.ss-suggestion').click();
    await flush();

    expect(onSendSuggestion.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('aborts the signal of a reply in flight when destroyed, and stays silent', async () => {
    let signal;
    const onMessageError = vi.fn();
    const afterSubmitMessage = vi.fn();
    const bot = w.boot({
      onMessageError,
      afterSubmitMessage,
      onSendMessage: (message, ctx) => {
        signal = ctx.signal;
        return new Promise((resolve, reject) => {
          ctx.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
        });
      },
    });

    const turn = bot.submit('hi');
    await flush();
    bot.destroy();
    w.bot = null;
    await turn;

    expect(signal.aborted).toBe(true);
    expect(onMessageError).not.toHaveBeenCalled();
    expect(afterSubmitMessage).not.toHaveBeenCalled();
  });

  it('stops reading a stream and closes its generator when destroyed', async () => {
    const gate = deferred();
    let closed = false;
    const seen = [];
    const bot = w.boot({
      onSendMessage: async function* () {
        try {
          yield 'one';
          seen.push('one');
          await gate.promise;
          yield 'two';
          seen.push('two');
        } finally {
          closed = true;
        }
      },
    });

    const turn = bot.submit('hi');
    await flush();
    bot.destroy();
    w.bot = null;
    gate.resolve();
    await turn;

    expect(closed).toBe(true);
    expect(seen).not.toContain('two');
  });

  it('ignores a reply that resolves after destroy, even one that ignores the signal', async () => {
    const reply = deferred();
    const afterSubmitMessage = vi.fn();
    const bot = w.boot({ afterSubmitMessage, onSendMessage: () => reply.promise });

    const turn = bot.submit('hi');
    await flush();
    bot.destroy();
    w.bot = null;
    reply.resolve('too late');
    await turn;

    expect(afterSubmitMessage).not.toHaveBeenCalled();
  });

  it('does not start a turn after destroy', async () => {
    const onSendMessage = vi.fn(() => 'ok');
    const bot = w.boot({ onSendMessage });
    bot.destroy();
    w.bot = null;

    await bot.submit('hi');
    expect(onSendMessage).not.toHaveBeenCalled();
  });
});
