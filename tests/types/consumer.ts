// A consumer of the published package, compiled by `npm run check:types`
// against the built dist/ — never run. scripts/check-types.mjs copies it into
// a scratch project as .mts (ESM), .cts (CommonJS) and .ts (bundler, node10
// resolution), so the same code must type-check under every one of them.
//
// Each `@ts-expect-error` is an assertion that the types stay strict: if a
// change makes the line below it compile, the check fails as an unused
// directive.

import {
  createChatbot,
  defineChatElement,
  parseAttributes,
  resolveConfig,
  CONFIG_SCHEMA,
  echoReply,
} from '@suppsalismjs/chatbot';
import type {
  ChatbotInstance,
  ConversationEntry,
  CreateChatbotOptions,
  FeedbackPayload,
  FormSpec,
  HistoryEntry,
  Message,
  RenderedReply,
  ResolvedConfig,
  SendContext,
  SendErrorOptions,
  SendResult,
  StreamChunk,
} from '@suppsalismjs/chatbot';

// --- createChatbot: the 3.1 surface ------------------------------------------

const history: HistoryEntry[] = [
  { role: 'user', text: 'Where is my order?', messageId: 'u-1' },
  { role: 'agent', text: 'It ships **today**.', messageId: 'a-1', feedback: 'up' },
  { role: 'agent', text: 'Anything else?', messageId: 'a-2', feedback: null, timestamp: 1 },
];

const leadForm: FormSpec = {
  id: 'lead',
  title: 'Where can we reach you?',
  fields: [
    { name: 'email', type: 'email', required: true },
    { name: 'plan', type: 'select', options: ['Free', { value: 'pro', label: 'Pro' }] },
    { name: 'optIn', type: 'checkbox', value: false },
  ],
  onSubmit: async (values, ctx) => {
    const email: string | boolean = values.email;
    const formId: string = ctx.formId;
    if (!email || !formId) return false;
    return { text: 'Thanks!', messageId: 'srv-form' };
  },
};

const bot: ChatbotInstance = createChatbot({
  mount: document.body,
  theme: 'dark',
  brandColor: '#7c3aed',
  collectFeedback: true,
  feedbackClearable: true,
  history,

  beforeSubmitMessage: (draft) => ({ ...draft, text: draft.text.trim() }),

  onSendMessage: async (message: Message, ctx: SendContext) => {
    const past: readonly ConversationEntry[] = ctx.history;
    const signal: AbortSignal = ctx.signal;
    const config: ResolvedConfig = ctx.config;
    const sessionId: string = config.sessionId;

    if (past.length > 100) {
      const options: SendErrorOptions = { displayText: 'Slow down.', restoreDraft: true };
      throw Object.assign(new Error('RATE_LIMITED'), options);
    }
    if (!signal.aborted && sessionId) {
      return { text: message.text, messageId: 'srv-1', suggestions: ['More'], form: leadForm };
    }
    return [{ text: 'one' }, { text: 'two', messageId: 'srv-2' }];
  },

  onSendSuggestion: (message) => (message.text === 'More' ? 'more' : undefined),

  afterSubmitMessage: (message, reply) => {
    const replies: RenderedReply[] = reply === undefined ? [] : [reply].flat();
    const id: string | undefined = replies[0]?.messageId;
    void [message.messageId, id];
  },

  onFeedbackSubmit: async (feedback: FeedbackPayload) => {
    const value: 'up' | 'down' | null = feedback.value;
    void value;
  },

  onMessageError: (error, message) => {
    const text: string | undefined = message?.text;
    void [error, text];
  },

  onReady: (instance) => instance.open(),
});

async function* streamed(): AsyncGenerator<StreamChunk> {
  yield 'Hello';
  yield { text: ' world' };
  yield { messageId: 'srv-stream' };
}
const fromStream: SendResult = streamed();
const shorthand: SendResult = 'just text';
void [fromStream, shorthand];

const options: CreateChatbotOptions = { onSendMessage: echoReply };
void options;

bot.updateConfig({ theme: 'light', feedbackClearable: false });
const state = bot.getState();
const pending: boolean = state.pending;
const role: 'user' | 'agent' | undefined = state.messages[0]?.role;
void [pending, role];
void bot.submit('hi').then(() => bot.destroy());

// --- the other exports ---------------------------------------------------------

defineChatElement({ tagName: 'my-chat', name: 'Support', onSendMessage: echoReply });

const parsed = parseAttributes(document.body);
const resolved: ResolvedConfig = resolveConfig([parsed, { autoOpen: true }, null]);
const avatar: string | undefined = resolved.avatar;
const attribute: string = CONFIG_SCHEMA[0].attribute;
void [avatar, attribute];

// --- what must not compile ---------------------------------------------------------

// @ts-expect-error onSendMessage is required
createChatbot({ theme: 'dark' });

// @ts-expect-error theme is 'light' | 'dark'
createChatbot({ theme: 'blue', onSendMessage: echoReply });

// @ts-expect-error a history role is 'user' | 'agent'
const badRole: HistoryEntry = { role: 'system', text: 'x', messageId: 'x' };

// @ts-expect-error feedback is 'up' | 'down' | null
const badFeedback: HistoryEntry = { role: 'agent', text: 'x', messageId: 'x', feedback: 'meh' };

// @ts-expect-error a reply needs text
const noText: SendResult = { messageId: 'srv' };

// @ts-expect-error a chunk's text is a string
const badChunk: StreamChunk = { text: 42 };

// @ts-expect-error a feedback value is 'up' | 'down' | null
const badValue: FeedbackPayload = { messageId: 'x', value: 'meh' };

// @ts-expect-error there is no password field type
const password: FormSpec = { fields: [{ name: 'p', type: 'password' }] };

// @ts-expect-error history is read once at creation, so updateConfig does not take it
bot.updateConfig({ history });

void [badRole, badFeedback, noText, badChunk, badValue, password];
