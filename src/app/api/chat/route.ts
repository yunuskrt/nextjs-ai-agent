import { z } from 'zod'
import { getRunner, type Provider } from '@/lib/agent'
import type { AgentEvent } from '@/lib/agent/types'

export const runtime = 'nodejs' // the SDKs need Node.js APIs
export const maxDuration = 30 // seconds; must fit your hosting plan

const Body = z.object({
	messages: z
		.array(
			z.object({
				role: z.enum(['user', 'assistant']),
				content: z.string().max(4000),
			}),
		)
		.min(1)
		.max(30),
})

export async function POST(req: Request) {
	const parsed = Body.safeParse(await req.json().catch(() => null))
	if (!parsed.success)
		return Response.json({ error: 'Invalid request' }, { status: 400 })

	// Anthropic requires the history to start with a user turn.
	const messages = parsed.data.messages.filter((m) => m.content.trim() !== '')
	while (messages.length && messages[0].role === 'assistant') messages.shift()
	if (messages.at(-1)?.role !== 'user') {
		return Response.json(
			{ error: 'Last message must be from the user' },
			{ status: 400 },
		)
	}

	const provider = (process.env.AI_PROVIDER ?? 'gemini') as Provider
	const run = await getRunner(provider)
	const encoder = new TextEncoder()

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const emit = (e: AgentEvent) =>
				controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'))
			try {
				await run({ messages, emit, signal: req.signal, maxSteps: 5 })
				emit({ type: 'done' })
			} catch (err) {
				console.error(`[agent:${provider}]`, err) // details stay in server logs
				if (!req.signal.aborted)
					emit({ type: 'error', message: 'Something went wrong.' })
			} finally {
				controller.close()
			}
		},
	})

	return new Response(stream, {
		headers: {
			'Content-Type': 'application/x-ndjson; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform',
		},
	})
}
