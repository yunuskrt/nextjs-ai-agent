import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { tools, runTool } from '../tools'
import { SYSTEM_PROMPT } from '../system-prompt'
import type { AgentRunner } from '../types'

const client = new Anthropic() // reads ANTHROPIC_API_KEY or an `ant auth login` profile
const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5'

// Registration: name + description + input_schema.
const anthropicTools: Anthropic.Tool[] = tools.map((t) => ({
	name: t.name,
	description: t.description,
	input_schema: t.parameters as Anthropic.Tool.InputSchema,
	eager_input_streaming: true,
}))

export const runAnthropic: AgentRunner = async ({
	messages,
	emit,
	signal,
	maxSteps,
}) => {
	const history: Anthropic.MessageParam[] = messages.map((m) => ({
		role: m.role,
		content: m.content,
	}))

	for (let step = 0; step < maxSteps; step++) {
		// ① Send the request (streaming).
		const stream = client.messages.stream(
			{
				model: MODEL,
				max_tokens: 4096,
				system: SYSTEM_PROMPT,
				tools: anthropicTools,
				messages: history,
				output_config: { effort: 'low' },
			},
			{ signal },
		)

		// ② Stream text; finalMessage() resolves with the complete message.
		stream.on('text', (delta) => emit({ type: 'text', delta }))
		const message = await stream.finalMessage()

		if (message.stop_reason === 'refusal') {
			emit({ type: 'text', delta: "Sorry, I can't help with that." })
			return
		}

		// ④ Any tool calls?
		const toolUses = message.content.filter(
			(b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
		)
		if (toolUses.length === 0) return
		if (message.stop_reason === 'max_tokens')
			throw new Error('Tool input cut off by max_tokens')

		// ③ Append the FULL assistant content (text + thinking + tool_use).
		history.push({ role: 'assistant', content: message.content })

		// ⑤ Run each tool.
		const results: Anthropic.ToolResultBlockParam[] = []
		for (const toolUse of toolUses) {
			emit({ type: 'tool', name: toolUse.name, status: 'running' })
			const result = await runTool(toolUse.name, toolUse.input)
			emit({
				type: 'tool',
				name: toolUse.name,
				status: result.ok ? 'done' : 'error',
			})
			results.push({
				type: 'tool_result',
				tool_use_id: toolUse.id,
				content: JSON.stringify(
					result.ok ? result.output : { error: result.error },
				),
				is_error: !result.ok,
			})
		}

		// ⑥ All results in ONE user message.
		history.push({ role: 'user', content: results })
	}

	emit({ type: 'text', delta: '\n\n_(Stopped: too many tool steps.)_' })
}
