import 'server-only'
import OpenAI from 'openai'
import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems'
import { tools, runTool } from '../tools'
import { SYSTEM_PROMPT } from '../system-prompt'
import type { AgentRunner } from '../types'

const client = new OpenAI() // reads OPENAI_API_KEY
const MODEL = process.env.OPENAI_MODEL ?? 'gpt-6-luna'

// Registration: flat function tools. strict: true guarantees args match the schema.
const openaiTools: OpenAI.Responses.Tool[] = tools.map((t) => ({
	type: 'function',
	name: t.name,
	description: t.description,
	parameters: t.parameters,
	strict: true,
}))

export const runOpenAI: AgentRunner = async ({
	messages,
	emit,
	signal,
	maxSteps,
}) => {
	const input: OpenAI.Responses.ResponseInput = messages.map((m) => ({
		role: m.role,
		content: m.content,
	}))

	for (let step = 0; step < maxSteps; step++) {
		// ① Send the request (streaming).
		const stream = await client.responses.create(
			{
				model: MODEL,
				instructions: SYSTEM_PROMPT,
				input,
				tools: openaiTools,
				store: false, // stateless: we resend history ourselves
				reasoning: { effort: 'low' }, // fast and cheap for chat
				stream: true,
			},
			{ signal },
		)

		// ② Stream text; keep the completed response.
		let response: OpenAI.Responses.Response | undefined
		for await (const event of stream) {
			if (event.type === 'response.output_text.delta')
				emit({ type: 'text', delta: event.delta })
			else if (event.type === 'response.completed') response = event.response
			else if (
				event.type === 'response.failed' ||
				event.type === 'response.incomplete'
			)
				throw new Error(`OpenAI response ${event.type}`)
			else if (event.type === 'error') throw new Error(event.message)
		}
		if (!response) throw new Error('Stream ended without a response')

		// ③ Append every output item (messages, reasoning, function calls).
		input.push(...toResponseInputItems(response.output))

		// ④ Any tool calls?
		const calls = response.output.filter(
			(item): item is OpenAI.Responses.ResponseFunctionToolCall =>
				item.type === 'function_call',
		)
		if (calls.length === 0) return

		// ⑤ + ⑥ Run each tool and append its output, matched by call_id.
		for (const call of calls) {
			emit({ type: 'tool', name: call.name, status: 'running' })
			let args: unknown = null
			try {
				args = JSON.parse(call.arguments) // arguments is a JSON string
			} catch {
				/* runTool reports invalid arguments */
			}
			const result = await runTool(call.name, args)
			emit({
				type: 'tool',
				name: call.name,
				status: result.ok ? 'done' : 'error',
			})
			input.push({
				type: 'function_call_output',
				call_id: call.call_id,
				output: JSON.stringify(
					result.ok ? result.output : { error: result.error },
				),
			})
		}
	}

	emit({ type: 'text', delta: '\n\n_(Stopped: too many tool steps.)_' })
}
