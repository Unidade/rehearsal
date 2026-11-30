# DeepSeek is the language model

Stakeholder replies and prompt-authoring drafts use DeepSeek through its OpenAI-compatible API. Fastify uses the official `openai` client; the Agent uses LiveKit's OpenAI plugin. Both read `DEEPSEEK_API_KEY`. API-owned profiles define models and retry budgets.

Requests disable thinking to avoid delaying spoken text with reasoning tokens. The Agent's narrow `chat()` override carries the provider field without weakening the SDK types. There is no runtime provider fallback, so failures remain attributable to the selected pipeline.

Typed replies are stored only after generation completes. Prompt authoring requests JSON output and validates the result with the domain schema; valid JSON alone does not establish a valid draft. This design depends on DeepSeek's OpenAI compatibility and incurs provider usage costs.
