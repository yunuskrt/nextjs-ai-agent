import 'server-only'
import type { AgentRunner } from './types'

export type Provider = 'gemini' | 'openai' | 'anthropic'

export async function getRunner(provider: Provider): Promise<AgentRunner> {
	// Dynamic import: only the chosen provider's SDK is loaded.
	switch (provider) {
		case 'gemini':
			return (await import('./providers/gemini')).runGemini
		case 'openai':
			return (await import('./providers/openai')).runOpenAI
		case 'anthropic':
			return (await import('./providers/anthropic')).runAnthropic
	}
}
