// app/page.tsx
'use client'

import { useRef, useState } from 'react'
import type { AgentEvent, ChatMessage } from '@/lib/agent/types'

export default function ChatPage() {
	const [messages, setMessages] = useState<ChatMessage[]>([])
	const [input, setInput] = useState('')
	const [busy, setBusy] = useState(false)
	const [tool, setTool] = useState<string | null>(null)
	const abortRef = useRef<AbortController | null>(null)

	const appendToLast = (delta: string) =>
		setMessages((prev) => {
			const next = [...prev]
			const last = next[next.length - 1]
			next[next.length - 1] = { ...last, content: last.content + delta }
			return next
		})

	async function send(e: React.FormEvent) {
		e.preventDefault()
		const text = input.trim()
		if (!text || busy) return

		const history: ChatMessage[] = [
			...messages,
			{ role: 'user', content: text },
		]
		setMessages([...history, { role: 'assistant', content: '' }]) // empty bubble to fill
		setInput('')
		setBusy(true)
		const controller = new AbortController()
		abortRef.current = controller

		try {
			const res = await fetch('/api/chat', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ messages: history }),
				signal: controller.signal,
			})
			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)

			// Read the NDJSON stream: split on newlines, parse each complete line.
			const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
			let buffer = ''
			while (true) {
				const { value, done } = await reader.read()
				if (done) break
				buffer += value
				const lines = buffer.split('\n')
				buffer = lines.pop() ?? '' // keep a partial line for the next chunk
				for (const line of lines) {
					if (!line.trim()) continue
					const event = JSON.parse(line) as AgentEvent
					if (event.type === 'text') appendToLast(event.delta)
					if (event.type === 'tool')
						setTool(event.status === 'running' ? event.name : null)
					if (event.type === 'error') appendToLast(`\n\n⚠️ ${event.message}`)
				}
			}
		} catch {
			if (!controller.signal.aborted) appendToLast('\n\n⚠️ Connection error.')
		} finally {
			setBusy(false)
			setTool(null)
			abortRef.current = null
		}
	}

	return (
		<main
			style={{
				maxWidth: 680,
				margin: '40px auto',
				padding: 16,
				fontFamily: 'system-ui',
			}}
		>
			<h1>Minimal AI agent</h1>

			{messages.map((m, i) => (
				<div key={i} style={{ margin: '12px 0', whiteSpace: 'pre-wrap' }}>
					<strong>{m.role === 'user' ? 'You' : 'Agent'}:</strong> {m.content}
				</div>
			))}

			{tool && <p style={{ opacity: 0.6 }}>Running tool: {tool}…</p>}

			<form onSubmit={send} style={{ display: 'flex', gap: 8 }}>
				<input
					value={input}
					onChange={(e) => setInput(e.target.value)}
					placeholder='Which Next.js projects are there?'
					style={{ flex: 1, padding: 8 }}
				/>
				{busy ? (
					<button type='button' onClick={() => abortRef.current?.abort()}>
						Stop
					</button>
				) : (
					<button type='submit'>Send</button>
				)}
			</form>
		</main>
	)
}
