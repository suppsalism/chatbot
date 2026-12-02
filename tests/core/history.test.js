import { describe, it, expect, vi } from 'vitest';
import { normalizeHistory } from '../../src/core/history';
import { useWidget, isActive } from '../helpers/boot';

describe('normalizeHistory', () => {
  it('keeps valid entries exactly, ids included', () => {
    const [entry] = normalizeHistory([
      { role: 'user', text: 'hi', messageId: 'srv-1', feedback: null, timestamp: 5 },
    ]);
    expect(entry).toEqual({
      role: 'user',
      text: 'hi',
      messageId: 'srv-1',
      feedback: null,
      timestamp: 5,
    });
  });

  it('drops entries with a bad role or text, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const entries = normalizeHistory([
      { role: 'system', text: 'x', messageId: 'a' },
      { role: 'agent', text: 42, messageId: 'b' },
      null,
      { role: 'agent', text: 'ok', messageId: 'c' },
    ]);
    expect(entries.map((e) => e.messageId)).toEqual(['c']);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('generates a missing id and drops a bad rating rather than the message', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [entry] = normalizeHistory([{ role: 'agent', text: 'ok', feedback: 'meh' }]);
    expect(entry.messageId).toMatch(/.+/);
    expect(entry.feedback).toBeNull();
    warn.mockRestore();
  });

  it('treats a non-array as no history', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(normalizeHistory('nope')).toEqual([]);
    expect(normalizeHistory(undefined)).toEqual([]);
    warn.mockRestore();
  });
});

describe('the history option', () => {
  const w = useWidget();

  const history = [
    { role: 'user', text: 'Where is my order?', messageId: 'u-1', feedback: null },
    { role: 'agent', text: 'It ships **today**.', messageId: 'a-1', feedback: 'down' },
    { role: 'agent', text: 'Anything else?', messageId: 'a-2', feedback: null },
  ];

  it('renders after initialMessages, in order, without calling any callback', () => {
    const onSendMessage = vi.fn();
    const afterSubmitMessage = vi.fn();
    const onFeedbackSubmit = vi.fn();
    w.boot({
      initialMessages: ['Hello!'],
      history,
      collectFeedback: true,
      onSendMessage,
      afterSubmitMessage,
      onFeedbackSubmit,
    });

    expect(w.bubbles()).toEqual([
      'Hello!',
      'Where is my order?',
      'It ships today.',
      'Anything else?',
    ]);
    expect(w.$$('.ss-message.ss-right')).toHaveLength(1);
    expect(onSendMessage).not.toHaveBeenCalled();
    expect(afterSubmitMessage).not.toHaveBeenCalled();
    expect(onFeedbackSubmit).not.toHaveBeenCalled();
  });

  it('parses agent text for rich text, and leaves user text alone', () => {
    w.boot({
      history: [
        { role: 'user', text: '**not bold**', messageId: 'u' },
        { role: 'agent', text: '**bold**', messageId: 'a' },
      ],
      onSendMessage: () => 'ok',
    });
    expect(w.$('.ss-message.ss-right strong')).toBeNull();
    expect(w.$('.ss-message.ss-left strong').textContent).toBe('bold');
  });

  it('shows a stored rating as the active thumb', () => {
    w.boot({ history, collectFeedback: true, onSendMessage: () => 'ok' });

    // the greeting-less conversation: agent messages are a-1 then a-2
    const [first, second] = w.agentWrappers();
    expect(isActive(first.querySelector('.ss-feedback-down'))).toBe(true);
    expect(isActive(first.querySelector('.ss-feedback-up'))).toBe(false);
    expect(second.querySelectorAll('.ss-feedback-active')).toHaveLength(0);
  });

  it('shows no thumbs when collectFeedback is off, whatever the history says', () => {
    w.boot({ history, onSendMessage: () => 'ok' });
    expect(w.$$('.ss-feedback-wrapper')).toHaveLength(0);
  });

  it('rates a restored message under its own id', () => {
    const onFeedbackSubmit = vi.fn();
    w.boot({ history, collectFeedback: true, onSendMessage: () => 'ok', onFeedbackSubmit });

    w.agentWrappers()[1].querySelector('.ss-feedback-up').click();
    expect(onFeedbackSubmit).toHaveBeenCalledWith({ messageId: 'a-2', value: 'up' });
  });

  it('is part of ctx.history and getState(), with the usual entry shape', async () => {
    let seen;
    w.boot({
      initialMessages: ['Hello!'],
      history,
      onSendMessage: (message, ctx) => {
        seen = ctx.history;
        return 'ok';
      },
    });

    await w.bot.submit('next');

    expect(seen.map((e) => [e.role, e.text])).toEqual([
      ['agent', 'Hello!'],
      ['user', 'Where is my order?'],
      ['agent', 'It ships **today**.'],
      ['agent', 'Anything else?'],
      ['user', 'next'],
    ]);
    expect(seen[2]).toEqual({
      messageId: 'a-1',
      role: 'agent',
      text: 'It ships **today**.',
      timestamp: expect.any(Number),
    });
    expect(w.bot.getState().messages[1].messageId).toBe('u-1');
  });

  it('is not configuration: no warning, and absent from ctx.config', async () => {
    const warn = vi.spyOn(console, 'warn');
    let config;
    w.boot({
      history,
      onSendMessage: (message, ctx) => {
        config = ctx.config;
        return 'ok';
      },
    });
    await w.bot.submit('hi');

    expect(config).not.toHaveProperty('history');
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('history'));
  });
});
