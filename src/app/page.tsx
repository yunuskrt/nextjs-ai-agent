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
		<main className='flex h-dvh flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100'>
			{/* Header */}
			<header className='border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/80'>
				<div className='mx-auto flex max-w-3xl items-center gap-3 px-4 py-3'>
					<div className='flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-sm font-semibold text-white shadow-sm'>
						AI
					</div>
					<div>
						<h1 className='text-base font-semibold leading-tight'>
							Minimal AI Agent
						</h1>
						<p className='text-xs text-zinc-500 dark:text-zinc-400'>
							Ask about the developer&apos;s projects, skills and contact
						</p>
					</div>
				</div>
			</header>

			{/* Messages: column-reverse keeps the view pinned to the newest message */}
			<div className='flex flex-1 flex-col-reverse overflow-y-auto'>
				<div className='mx-auto w-full max-w-3xl space-y-6 px-4 py-6'>
					{messages.length === 0 && (
						<div className='flex flex-col items-center gap-3 py-24 text-center'>
							<div className='flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 text-xl font-semibold text-white shadow-lg shadow-indigo-500/20'>
								AI
							</div>
							<h2 className='text-xl font-semibold'>How can I help?</h2>
							<p className='max-w-sm text-sm text-zinc-500 dark:text-zinc-400'>
								Try &ldquo;Which Next.js projects are there?&rdquo; or
								&ldquo;How can I get in touch?&rdquo;
							</p>
						</div>
					)}

					{messages.map((m, i) => {
						const isUser = m.role === 'user'
						const isPending =
							!isUser && busy && i === messages.length - 1 && !m.content
						return (
							<div
								key={i}
								className={`flex items-end gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
							>
								{!isUser && (
									<div className='flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-[10px] font-semibold text-white'>
										AI
									</div>
								)}
								<div
									className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed shadow-sm ${
										isUser
											? 'rounded-br-md bg-indigo-600 text-white'
											: 'rounded-bl-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
									}`}
								>
									{isPending ? (
										<span className='flex gap-1 py-1.5' aria-label='Thinking'>
											<span className='size-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.3s]' />
											<span className='size-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.15s]' />
											<span className='size-1.5 animate-bounce rounded-full bg-zinc-400' />
										</span>
									) : (
										m.content
									)}
								</div>
							</div>
						)
					})}

					{tool && (
						<div className='flex justify-start pl-9'>
							<span className='inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400'>
								<span className='size-3 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-500 dark:border-zinc-700' />
								Running tool: <code className='font-mono'>{tool}</code>
							</span>
						</div>
					)}
				</div>
			</div>

			{/* Composer */}
			<div className='border-t border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/80'>
				<form
					onSubmit={send}
					className='mx-auto flex max-w-3xl items-center gap-2 px-4 py-3'
				>
					<input
						value={input}
						onChange={(e) => setInput(e.target.value)}
						placeholder='Which Next.js projects are there?'
						className='h-11 flex-1 rounded-xl border border-zinc-200 bg-white px-4 text-[15px] outline-none transition placeholder:text-zinc-400 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 dark:border-zinc-800 dark:bg-zinc-950'
					/>
					{busy ? (
						<button
							type='button'
							onClick={() => abortRef.current?.abort()}
							className='h-11 rounded-xl border border-zinc-200 bg-white px-5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
						>
							Stop
						</button>
					) : (
						<button
							type='submit'
							disabled={!input.trim()}
							className='h-11 rounded-xl bg-indigo-600 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40'
						>
							Send
						</button>
					)}
				</form>
			</div>
		</main>
	)
}
