/** A visible chat turn. This is all the browser stores and sends. */
export type ChatMessage = { role: 'user' | 'assistant'; content: string }

/** One line of the stream from server to browser. */
export type AgentEvent =
	| { type: 'text'; delta: string }
	| { type: 'tool'; name: string; status: 'running' | 'done' | 'error' }
	| { type: 'done' }
	| { type: 'error'; message: string }

/** What a tool returns. Errors are results too, so the model can recover. */
export type ToolResult =
	| { ok: true; output: unknown }
	| { ok: false; error: string }

/** Every provider file exports one function with this signature. */
export type AgentRunner = (args: {
	messages: ChatMessage[]
	emit: (event: AgentEvent) => void // send an event to the browser
	signal: AbortSignal // cancelled when the browser disconnects
	maxSteps: number
}) => Promise<void>
