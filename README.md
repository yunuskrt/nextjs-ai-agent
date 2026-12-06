# Minimal AI Agent (Next.js)

A small, working reference for building **custom AI agents** with Next.js. One streaming chat agent that calls tools, with three interchangeable providers: **Gemini**, **OpenAI** and **Anthropic (Claude)**.

It is a demo and a personal reference: read this file for the concepts, then open the files it points to for the implementation.

---

## 1. What an AI agent is

A plain LLM call is *text in, text out*. An **agent** is an LLM placed in a **loop** with **tools**.

| Part | What it is | Who owns it |
|---|---|---|
| **Model** | Reasons and decides the next action | The provider |
| **Tools** | Your functions, each with a name, a description and an argument schema | You |
| **Loop** | Calls the model, runs the tools it asks for, sends the results back, repeats | You |

The model **never runs code**. It only *asks* for a tool call, for example `search_projects` with `tech: "Next.js"`. Your server decides whether to run it, runs it, and sends the result back. The model then either asks for another tool or writes the final answer.

---

## 2. Architecture

<p align="center"><img src="public/2%20-%20Architecture.png" alt="Architecture" width="720"></p>

> The diagram shows `app/…` and `lib/…`; in this repo they live under `src/`.

Key decisions:

- **All AI code runs on the server.** API keys never reach the browser. Agent files import `server-only`, so the build fails if browser code imports them.
- **Stateless server.** The browser sends the whole visible conversation on every request. No database. Tool calls and tool results exist only inside one request.
- **Streaming.** The route answers with **NDJSON** (one JSON event per line: `text`, `tool`, `done`, `error`), so text appears as it is generated and the UI can show "Running tool…".
- **One tool list, three adapters.** Tools are defined once with `zod`. Each provider file converts them to its own format.

---

## 3. The agent loop

<p align="center"><img src="public/3%20-%20The%20agent%20loop%20step%20by%20step.png" alt="The agent loop, step by step" width="520"></p>

Every provider follows the same loop; only the *shape* of the messages differs. The rules that matter:

- **Resend everything each step.** The API is stateless: system prompt, full history and tool definitions go with every request.
- **Append the model's full response, not only its text** (step 3). Models attach hidden state that the next step needs: Gemini *thought signatures*, OpenAI *reasoning items*, Anthropic *thinking blocks*. Dropping them breaks or degrades tool calling.
- **Treat tool arguments as untrusted input.** Validate them against the schema before running the tool.
- **Return errors as results, don't throw.** The model reads the error and can recover.
- **Match each result to its call by id,** and send all results of one step together in one message (the model may ask for several tools at once).
- **Cap the steps.** `maxSteps` (5 here) stops a model that keeps calling tools forever.

---

## 4. Tool calling

A tool definition always has three parts:

- **name**: what the model calls (`snake_case`).
- **description**: the model chooses tools from this text alone, so say *what it returns* and *when to use it*.
- **parameters**: a JSON Schema for the arguments, generated here from a `zod` schema.

There is **no registry** on the provider side. "Registering" a tool means sending its definition in the `tools` field of **every** request.

All arguments in this project are **required** (OpenAI's strict mode needs that); an empty string means "no filter". See [src/lib/agent/tools.ts](src/lib/agent/tools.ts).

---

## 5. Project structure

| File | Role |
|---|---|
| [src/app/page.tsx](src/app/page.tsx) | Chat UI (client). Keeps the visible history, POSTs it, reads the NDJSON stream. Imports **types only** from the agent code. |
| [src/app/api/chat/route.ts](src/app/api/chat/route.ts) | API route. Validates and caps the input, picks the provider, opens the stream, hides internal errors from the browser. |
| [src/lib/agent/types.ts](src/lib/agent/types.ts) | Shared types: chat message, stream event, tool result, and the `AgentRunner` signature every provider implements. |
| [src/lib/agent/tools.ts](src/lib/agent/tools.ts) | Tool definitions, demo data, argument validation, `runTool()`. |
| [src/lib/agent/system-prompt.ts](src/lib/agent/system-prompt.ts) | The system prompt: the agent's role and rules. |
| [src/lib/agent/index.ts](src/lib/agent/index.ts) | `getRunner()`: loads only the chosen provider's SDK. |
| [src/lib/agent/providers/](src/lib/agent/providers/) | **The agent loop**, one file per provider: `gemini.ts`, `openai.ts`, `anthropic.ts`. |
| [.env.example](.env.example) | Environment variable names. Copy to `.env.local`. |

---

## 6. Providers

| | Gemini | OpenAI | Anthropic |
|---|---|---|---|
| Default model | `gemini-3.1-flash-lite` | `gpt-6-luna` | `claude-haiku-5-5` |
| SDK | `@google/genai` | `openai` (Responses API) | `@anthropic-ai/sdk` |
| Key variable | `GEMINI_API_KEY` | `OPENAI_API_KEY` | `ANTHROPIC_API_KEY` |
| Free tier | Yes | No | No |
| Tool call arrives as | `functionCall` part | `function_call` item (arguments are a **JSON string**) | `tool_use` block |
| Result goes back as | `functionResponse` part in a `user` turn | `function_call_output` item | `tool_result` block in a `user` message |
| Hidden state to keep | thought signatures | reasoning items | thinking blocks |

A chat turn costs well under a cent with any of them. Models can be overridden with `GEMINI_MODEL`, `OPENAI_MODEL` and `ANTHROPIC_MODEL`.

Where to get keys:
- **Gemini:** [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Works right away on the free tier.
- **OpenAI:** [platform.openai.com/api-keys](https://platform.openai.com/api-keys). Needs credits; a ChatGPT subscription doesn't include API usage.
- **Anthropic:** [platform.claude.com](https://platform.claude.com) (separate from a claude.ai subscription). For local development without a key, install the `ant` CLI and run `ant auth login`; the SDK picks the sign-in up automatically.

Keys live only in `.env.local` (ignored by git) or your host's environment settings. Never prefix them with `NEXT_PUBLIC_`, which would ship them to the browser.

---

## 7. Run it

1. `npm install`
2. Copy `.env.example` to `.env.local`, set `AI_PROVIDER` (`gemini`, `openai` or `anthropic`; default `gemini`) and that provider's key.
3. `npm run dev` and open http://localhost:3000.

Restart the dev server after editing `.env.local`. To compare providers, change `AI_PROVIDER`, restart, and ask the same questions.

Prompts to try:

| Prompt | Expected behaviour |
|---|---|
| "Who is the developer?" | Calls `get_profile` |
| "Which Next.js projects are there?" | Calls `search_projects` and lists 2 projects |
| "Show all projects and how to contact them" | May call both tools in one step |
| "Do they know Rust?" | Finds nothing and says so, without inventing |
| "Write a poem about cats" | Politely declines |

---

## 8. Reusing this for a new agent

1. **Tools:** replace the demo data and tools in `tools.ts` with your own data or APIs. Write clear descriptions.
2. **System prompt:** rewrite the role and rules in `system-prompt.ts`.
3. **Provider:** keep only the provider files you need.
4. **Limits:** adjust the message caps and `maxDuration` in `route.ts`, and `maxSteps`.
5. **UI:** `page.tsx` is independent of the provider; restyle freely.

Before going public: add rate limiting and set a spending limit in the provider's console. For tools that *act* (send, write, pay), validate strictly and ask the user to confirm before running them.

---

## 9. Pitfalls

| Symptom | Cause / fix |
|---|---|
| 401 or "Something went wrong." right away | Missing or wrong key. The real error is in the `next dev` terminal. Restart after editing `.env.local`. |
| OpenAI 429 "insufficient quota" | Add credits. |
| Gemini 429 | Free-tier rate limit. Wait or enable billing. |
| Tool calling fails on the second step | The model's full response was not appended (hidden state lost). |
| Anthropic 400: `tool_use` without `tool_result` | Every tool call id needs a matching result in the next message. |
| Build error about `server-only` | A client component imports server code. Import only types in the browser. |
| Build error: `runtime` not compatible with `cacheComponents` | Don't export `runtime` from routes; Cache Components always uses Node.js. |

---

## 10. Further reading

- Anthropic: [platform.claude.com/docs](https://platform.claude.com/docs)
- OpenAI function calling: [developers.openai.com/api/docs/guides/function-calling](https://developers.openai.com/api/docs/guides/function-calling)
- Google Gen AI JS SDK: [googleapis.github.io/js-genai](https://googleapis.github.io/js-genai/)
- Next.js route handlers: [nextjs.org/docs/app/api-reference/file-conventions/route](https://nextjs.org/docs/app/api-reference/file-conventions/route)
- Zod JSON Schema: [zod.dev/json-schema](https://zod.dev/json-schema)

Shortcuts worth knowing once the manual loop is clear: the Vercel AI SDK wraps all three providers behind one API, and the Anthropic SDK has a Tool Runner that writes the loop for you.
