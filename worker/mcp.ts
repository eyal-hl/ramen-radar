// The assistants' entrance: every action in actions.ts, as MCP tools.
import { McpServer } from '@modelcontextprotocol/server'
import { createMcpHandler } from 'agents/mcp/server'
import { actions, runAction } from './actions'
import { explain } from './api'
import { userById } from './auth'
import { today, type Ctx, type Env } from './core'

export const mcp = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { personId } = (ctx as ExecutionContext & { props: { personId: string } }).props
    const user = await userById(env.DB, personId)
    if (!user) return new Response('This person no longer has access.', { status: 403 })
    const session: Ctx = { env, db: env.DB, user, via: 'assistant' }
    const site = new URL(request.url).origin

    const createServer = () => {
      const server = new McpServer(
        { name: 'ramen-radar', version: '1.0.0' },
        {
          instructions:
            'Ramen Radar: ramen places in Israel, visits to them, and reviews with scores from 1 to 10. ' +
            `You are acting for ${user.name}. Today is ${today()}. A place is at ${site}/place/<id>. ` +
            "Reviews are often in Hebrew: keep people's words and language as they are.",
        },
      )
      for (const a of actions) {
        if (a.who === 'owner' && user.role !== 'owner') continue
        server.registerTool(
          a.name,
          {
            title: a.title,
            description: a.description,
            inputSchema: a.input,
            annotations: { readOnlyHint: a.kind === 'read', destructiveHint: a.kind === 'delete', openWorldHint: false },
          },
          async (args: unknown) => {
            try {
              const result = await runAction(session, a.name, args)
              return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] }
            } catch (err) {
              const known = explain(err)
              if (!known) console.error(err)
              const message = known?.message ?? 'Something went wrong on the server.'
              return { content: [{ type: 'text' as const, text: message }], isError: true }
            }
          },
        )
      }
      return server
    }
    return createMcpHandler(createServer)(request, env, ctx)
  },
}
