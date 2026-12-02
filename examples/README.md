# Examples

Each page loads the widget from `../dist/`, so build first:

```bash
npm run build
npm run examples     # serves this folder at http://localhost:5000
```

`npm run examples` runs a static server rather than opening the files directly, because
the pages other than `cdn-umd.html` use `<script type="module">`, which browsers
refuse to load over `file://`.

| Page                                           | Shows                                                                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [`cdn-umd.html`](./cdn-umd.html)               | The `<script src>` + `window.ssChat.push([...])` queue, `SsChat.instances`, feedback buttons                      |
| [`custom-element.html`](./custom-element.html) | `defineChatElement()`, per-tag `data-*` overriding shared defaults, live attribute edits, auto-destroy on removal |
| [`playground.html`](./playground.html)         | `createChatbot()` against a fake in-page backend. A picker chooses the next reply — see below                     |

The two setup pages show the two ways of loading the widget that can't share a page: the UMD
bundle refuses to load twice, and `defineChatElement()` registers a tag name once per page.
Everything about _what the widget does_ is in the playground.

## Playground

Pick what the next reply should be, then send any message. Every callback is written to the log
under the controls; the other two pages log the same way.

| Group     | Choices                                                                                                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Replies   | Plain text with chips, several bubbles (an array), streamed with the server id sent last                                      |
| Rich text | Bullet list, numbered list, a stream split mid-marker, the cases that stay literal, a `<script>` tag rendered as text         |
| Forms     | A lead form, a select + checkbox form answered with two bubbles, a form the server rejects                                    |
| Failures  | Answer fails or stream breaks (`retry`), rate limited (`restoreDraft` + `displayText`) — each applies once, so Retry succeeds |

Options apply live through `updateConfig()`: `collectFeedback`, `feedbackClearable`, `theme`, and a
one-shot **Reject the next rating** that shows a refused rating undone. **Reload** destroys the
widget (aborting a stream in flight) and rebuilds it from the stored `history`, ratings included.
The chips show `onSendSuggestion`: one is answered there, the other is declined and falls through
to `onSendMessage`.

Each choice is one entry in the page's `REPLIES` object — its label, its group, and the function
that answers — so the code for any case is in one place.

None of them make a network call — every `onSendMessage` produces its reply locally, which is the
whole point of the package boundary.
