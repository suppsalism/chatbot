// Public type declarations for @suppsalismjs/chatbot.
//
// Hand-written, because the types are part of the public contract: the build
// copies this file to dist/index.d.ts (ESM) and dist/index.d.cts (CommonJS).
// `npm run check:types` compiles a consumer against the built package and
// fails if this file and the runtime exports ever drift apart.
//
// Change this file in the same commit as any change to the public surface —
// a config field, a callback, a payload shape, or an instance method.

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/**
 * Every config field. All optional: an invalid value falls back to its default
 * with a console warning, and never throws. Each one is also a `data-*`
 * attribute on `<ss-chat>`.
 */
export interface ChatbotConfig {
  /** Color theme inside the chat panel. @default 'light' */
  theme?: 'light' | 'dark';
  /** Which side of the screen the launcher and panel sit on. @default 'right' */
  orientation?: 'left' | 'right';
  /** Accent color, as `#rgb` or `#rrggbb`. Text contrast is derived from it. @default '#2563eb' */
  brandColor?: string;
  /** Title shown in the panel header. @default 'Assistant' */
  name?: string;
  /** Image URL for the header and every agent message. */
  avatar?: string;
  /** Placeholder text in the empty composer. @default 'Type a message…' */
  placeholder?: string;
  /** Agent messages rendered before any interaction, e.g. a greeting. @default [] */
  initialMessages?: string[];
  /** Suggestion chips above the composer. @default [] */
  suggestedMessages?: string[];
  /** Shows the footer credit. @default true */
  signature?: boolean;
  /** Opens the panel as soon as the widget mounts. @default false */
  autoOpen?: boolean;
  /** Thumbs up/down under every agent message. @default false */
  collectFeedback?: boolean;
  /** Clicking the active thumb clears the rating (`value: null`). @default false */
  feedbackClearable?: boolean;
  /** Stamped on every lifecycle payload. Generated when omitted. */
  sessionId?: string;
}

/** The config after defaults and validation — what `ctx.config` holds. */
export type ResolvedConfig = Readonly<
  Required<Omit<ChatbotConfig, 'avatar'>> & { avatar: string | undefined }
>;

/** One row of CONFIG_SCHEMA, the table config, attributes and validation derive from. */
export interface ConfigSchemaField {
  readonly key: keyof ChatbotConfig;
  readonly attribute: string;
  readonly type: 'string' | 'color' | 'url' | 'json' | 'boolean';
  readonly default: unknown;
  readonly validate: (value: unknown) => boolean;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** A user message, as every lifecycle stage receives it. */
export interface Message {
  text: string;
  /** Generated once, identical across all three stages. */
  messageId: string;
  sessionId: string;
  timestamp: number;
}

/** One entry of the conversation — `ctx.history` and `getState().messages`. */
export interface ConversationEntry {
  role: 'user' | 'agent';
  text: string;
  messageId: string;
  timestamp: number;
  /** Present on user messages. */
  sessionId?: string;
}

/** One message of an earlier conversation, passed as the `history` option. */
export interface HistoryEntry {
  role: 'user' | 'agent';
  /** Agent text is parsed for rich text; user text never is. */
  text: string;
  /** Kept exactly as given. Generated, with a warning, when missing. */
  messageId: string;
  /** Shown as the active thumb when `collectFeedback` is on. */
  feedback?: 'up' | 'down' | null;
  /** Defaults to the time the widget is created. */
  timestamp?: number;
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

/** One agent message. */
export interface Reply {
  /** Parsed for rich text: `**bold**`, `*italic*`, `* ` bullets, `1. ` numbered lists, `\n`. */
  text: string;
  /** Your id for this message — what feedback and `afterSubmitMessage` carry. Generated when omitted. */
  messageId?: string;
  /** Chips for the next turn. Across an array of replies, the last non-empty set wins. */
  suggestions?: string[];
  /** A form rendered inside this message's bubble. */
  form?: FormSpec;
}

/** A reply once rendered: its `messageId` is always set. */
export type RenderedReply = Reply & { messageId: string };

/**
 * One chunk of a streamed reply. A string is text. An object may carry `text`,
 * `messageId` (to give the bubble your id — the last one given wins), or both.
 */
export type StreamChunk = string | { text?: string; messageId?: string };

/**
 * What `onSendMessage`, `onSendSuggestion` and a form's `onSubmit` may return.
 * A string is shorthand for `{ text }`; an array renders one bubble per element;
 * an async iterable streams into a single bubble and carries no form.
 */
export type SendResult = string | Reply | Reply[] | AsyncIterable<StreamChunk>;

/** The second argument of `onSendMessage` and `onSendSuggestion`. */
export interface SendContext {
  /** The conversation so far, this message included. */
  history: readonly ConversationEntry[];
  /** The current resolved config — read it here rather than closing over a stale value. */
  config: ResolvedConfig;
  /** Aborted by `destroy()`. Pass it to `fetch()`. */
  signal: AbortSignal;
}

/**
 * Properties read off whatever `onSendMessage` or `onSendSuggestion` throws.
 * Any thrown object may carry them, not only an `Error`.
 *
 * @example
 * throw Object.assign(new Error('rate limited'), {
 *   displayText: 'Try again in 20 seconds.',
 *   restoreDraft: true,
 * });
 */
export interface SendErrorOptions {
  /** Replaces "Something went wrong. Please try again." */
  displayText?: string;
  /** Adds a Retry button that runs the reply stage again with the same message. */
  retry?: boolean;
  /** The message was refused: back to the composer, marked "Not sent", out of history. Wins over `retry`. */
  restoreDraft?: boolean;
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

export type FormFieldType =
  'text' | 'email' | 'tel' | 'url' | 'number' | 'textarea' | 'select' | 'checkbox';

export interface FormField {
  name: string;
  label?: string;
  /** @default 'text' */
  type?: FormFieldType;
  placeholder?: string;
  required?: boolean;
  /** For `select`: a string is both value and label. */
  options?: Array<string | { value: string; label?: string }>;
  /** Initial value: a string, or a boolean for `checkbox`. */
  value?: string | boolean;
}

export interface FormSubmitContext {
  formId: string;
  messageId: string;
  sessionId: string;
}

export interface FormSpec {
  /** Identifies the form on submit. Defaults to the message id. */
  id?: string;
  title?: string;
  /** @default 'Send' */
  submitLabel?: string;
  /** An invalid field is dropped with a warning rather than costing the whole reply. */
  fields: FormField[];
  /**
   * Return `false` to leave the form editable (a server-side rejection), a reply
   * to answer in the conversation, or nothing to just lock the form.
   */
  onSubmit?: (
    values: Record<string, string | boolean>,
    ctx: FormSubmitContext
  ) => void | false | SendResult | Promise<void | false | SendResult>;
}

// ---------------------------------------------------------------------------
// Callbacks
// ---------------------------------------------------------------------------

export interface FeedbackPayload {
  messageId: string;
  /** `null` means the rating was cleared — only with `feedbackClearable`. */
  value: 'up' | 'down' | null;
}

export interface ChatbotCallbacks {
  /**
   * Produces the reply. Required. A throw renders an error bubble, shaped by the
   * thrown value's {@link SendErrorOptions}.
   */
  onSendMessage: (message: Message, ctx: SendContext) => SendResult | Promise<SendResult>;
  /** Runs before anything renders. Return a changed draft, or `false` to cancel. */
  beforeSubmitMessage?: (
    draft: Message
  ) => Message | false | void | Promise<Message | false | void>;
  /**
   * Answers a suggestion chip in place of `onSendMessage`. Return nothing to hand
   * the chip to `onSendMessage`, or `false` synchronously to cancel the turn.
   */
  onSendSuggestion?: (
    message: Message,
    ctx: SendContext
  ) => SendResult | false | void | Promise<SendResult | false | void>;
  /**
   * Fires once the reply is rendered — an array in, an array out. `reply` is
   * undefined when the turn ended with no reply.
   */
  afterSubmitMessage?: (
    message: Message,
    reply: RenderedReply | RenderedReply[] | undefined
  ) => void | Promise<void>;
  onReady?: (bot: ChatbotInstance) => void;
  onOpen?: () => void;
  onClose?: () => void;
  /** Only fires when `collectFeedback` is on. Throw or reject to refuse the rating. */
  onFeedbackSubmit?: (feedback: FeedbackPayload) => void | Promise<void>;
  /**
   * Called after any failure has already been shown. `error` is whatever was
   * thrown; `message` is absent when the failure was not tied to a message.
   */
  onMessageError?: (error: unknown, message?: Message) => void;
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

export interface CreateChatbotOptions extends ChatbotConfig, ChatbotCallbacks {
  /**
   * Must be an attached element. Everything the widget creates is a descendant
   * of it, and `destroy()` removes exactly that. @default document.body
   */
  mount?: Element;
  /** Namespaces the DOM ids the widget generates. Generated when omitted. */
  instanceId?: string;
  /** An earlier conversation to restore, rendered after `initialMessages`. Read once. */
  history?: HistoryEntry[];
}

export interface ChatbotState {
  open: boolean;
  messages: ConversationEntry[];
  /** True while a reply is being produced. */
  pending: boolean;
}

export interface ChatbotInstance {
  readonly id: string;
  open(): void;
  close(): void;
  toggle(): void;
  /** Sends a message on the user's behalf, through the full lifecycle. */
  submit(text: string): Promise<void>;
  /** Re-validates, merges and re-applies a partial config live. */
  updateConfig(patch: Partial<ChatbotConfig>): void;
  getState(): ChatbotState;
  /** Removes everything the widget created, and aborts any reply in flight. */
  destroy(): void;
}

export interface DefineChatElementOptions extends ChatbotConfig, ChatbotCallbacks {
  /** @default 'ss-chat' */
  tagName?: string;
}

/** Mounts a widget and returns its instance. Throws if `mount` is detached or `onSendMessage` is missing. */
export declare function createChatbot(options: CreateChatbotOptions): ChatbotInstance;

/**
 * Registers the `<ss-chat>` custom element. Config passed here is the shared
 * default each tag's `data-*` attributes override. Call it once per tag name.
 */
export declare function defineChatElement(options: DefineChatElementOptions): void;

/** Reads an element's `data-*` attributes into a partial config. */
export declare function parseAttributes(element: Element): Partial<ChatbotConfig>;

/** Merges partial configs, lowest precedence first, over the defaults. Never throws. */
export declare function resolveConfig(
  layers?: ReadonlyArray<Partial<ChatbotConfig> | null | undefined>
): ResolvedConfig;

/** One row per config field: key, attribute, type, default and validation. */
export declare const CONFIG_SCHEMA: readonly ConfigSchemaField[];

/** A trivial `onSendMessage` for demos and tests: answers `You said: "…"`. */
export declare function echoReply(message: Pick<Message, 'text'>): string;
