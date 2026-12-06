import 'server-only'
import {
	GoogleGenAI,
	type Content,
	type FunctionDeclaration,
	type Part,
} from '@google/genai'
import { tools, runTool } from '../tools'
import { SYSTEM_PROMPT } from '../system-prompt'
import type { AgentRunner } from '../types'

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite'

// Registration: convert shared tools to Gemini function declarations.
const functionDeclarations: FunctionDeclaration[] = tools.map((t) => ({
	name: t.name,
	description: t.description,
	parametersJsonSchema: t.parameters,
}))

export const runGemini: AgentRunner = async ({
	messages,
	emit,
	signal,
	maxSteps,
}) => {
	// Map our chat history to Gemini's format ("assistant" → "model").
	const contents: Content[] = messages.map((m) => ({
		role: m.role === 'assistant' ? 'model' : 'user',
		parts: [{ text: m.content }],
	}))

	for (let step = 0; step < maxSteps; step++) {
		// ① Send the request (streaming).
		const stream = await ai.models.generateContentStream({
			model: MODEL,
			contents,
			config: {
				systemInstruction: SYSTEM_PROMPT,
				tools: [{ functionDeclarations }],
				abortSignal: signal,
			},
		})

		// ② Stream text and collect every part (text, functionCall, thoughtSignature).
		const modelParts: Part[] = []
		for await (const chunk of stream) {
			for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
				modelParts.push(part)
				if (part.text && !part.thought) emit({ type: 'text', delta: part.text })
			}
		}

		// ③ Append the full model turn.
		contents.push({ role: 'model', parts: modelParts })

		// ④ Any tool calls?
		const calls = modelParts.flatMap((p) =>
			p.functionCall ? [p.functionCall] : [],
		)
		if (calls.length === 0) return

		// ⑤ Run each tool.
		const resultParts: Part[] = []
		for (const call of calls) {
			const name = call.name ?? ''
			emit({ type: 'tool', name, status: 'running' })
			const result = await runTool(name, call.args)
			emit({ type: 'tool', name, status: result.ok ? 'done' : 'error' })
			resultParts.push({
				functionResponse: {
					id: call.id,
					name,
					response: result.ok
						? { output: result.output }
						: { error: result.error },
				},
			})
		}

		// ⑥ Append all results as ONE user turn, then loop.
		contents.push({ role: 'user', parts: resultParts })
	}

	emit({ type: 'text', delta: '\n\n_(Stopped: too many tool steps.)_' })
}
