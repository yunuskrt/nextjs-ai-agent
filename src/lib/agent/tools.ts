import 'server-only'
import { z } from 'zod'
import type { ToolResult } from './types'

// ── Demo data. Replace with your own data, a database or an API. ──
const PROFILE = {
	name: 'Jane Doe',
	role: 'Software Engineer',
	skills: ['TypeScript', 'Next.js', 'Node.js'],
	contact: { email: 'jane@example.com', github: 'https://github.com/janedoe' },
}

const PROJECTS = [
	{
		name: 'Weather App',
		tech: ['Next.js', 'TypeScript'],
		summary: 'Forecasts with charts.',
	},
	{ name: 'Task CLI', tech: ['Go'], summary: 'A terminal to-do manager.' },
	{
		name: 'Blog Engine',
		tech: ['Next.js', 'MDX'],
		summary: 'Static blog with MDX posts.',
	},
]

// ── Tool helper ──
export type AgentTool = {
	name: string
	description: string
	parameters: Record<string, unknown>
	run: (rawArgs: unknown) => Promise<ToolResult>
}

function defineTool<S extends z.ZodObject>(def: {
	name: string
	description: string
	schema: S
	execute: (args: z.infer<S>) => unknown | Promise<unknown>
}): AgentTool {
	const parameters = z.toJSONSchema(def.schema) as Record<string, unknown>
	delete parameters.$schema // providers don't need the draft URL

	return {
		name: def.name,
		description: def.description,
		parameters,
		run: async (rawArgs) => {
			const parsed = def.schema.safeParse(rawArgs ?? {})
			if (!parsed.success)
				return {
					ok: false,
					error: `Invalid arguments: ${parsed.error.message}`,
				}
			try {
				return { ok: true, output: await def.execute(parsed.data) }
			} catch (err) {
				return {
					ok: false,
					error: err instanceof Error ? err.message : 'Tool failed',
				}
			}
		},
	}
}

// ── The tools ──
export const tools: AgentTool[] = [
	defineTool({
		name: 'get_profile',
		description:
			"Returns the developer's profile: name, role, skills and contact links. Use it for questions about who they are or how to reach them.",
		schema: z.object({}),
		execute: () => PROFILE,
	}),
	defineTool({
		name: 'search_projects',
		description:
			'Finds the developer\'s projects that use a technology. Pass "" to list all projects.',
		schema: z.object({
			tech: z
				.string()
				.describe('A technology such as "Next.js", or "" for all.'),
		}),
		execute: ({ tech }) => {
			const t = tech.trim().toLowerCase()
			const found = t
				? PROJECTS.filter((p) => p.tech.some((x) => x.toLowerCase() === t))
				: PROJECTS
			return { count: found.length, projects: found }
		},
	}),
]

export async function runTool(
	name: string,
	rawArgs: unknown,
): Promise<ToolResult> {
	const tool = tools.find((t) => t.name === name)
	if (!tool) return { ok: false, error: `Unknown tool: ${name}` }
	return tool.run(rawArgs)
}
