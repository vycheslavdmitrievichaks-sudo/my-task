import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0'
import { pipeline } from 'npm:@supabase/middleware@1'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1'
import { z } from 'npm:zod@^4.3.6'

const MODULES = [
  'my-tasks',
  'my-tasks-calendar-day-marks',
  'my-tasks-finance',
  'my-tasks-nutrition-profile',
  'my-tasks-nutrition-foods',
  'my-tasks-nutrition-days',
  'my-tasks-training-v1',
  'my-tasks-habits',
  'my-tasks-goals',
  'my-tasks-profile-data',
  'my-tasks-profile-name',
] as const

const handler = async (req: Request, { supabase }: { supabase: any }) => {
  const mcp = createMcpHandler(() => {
    const server = new McpServer({ name: 'my-tasks', version: '0.1.0' })

    server.registerTool(
      'my_tasks_overview',
      {
        title: 'My Tasks overview',
        description: 'Read-only overview of the signed-in user My Tasks workspace: task counts, module availability and last cloud update.',
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async () => {
        const { data, error } = await supabase
          .from('my_tasks_data')
          .select('payload, updated_at')
          .maybeSingle()
        if (error) throw new Error(error.message)
        const payload = data?.payload ?? {}
        const modules = payload.modules ?? {}
        const tasks = Array.isArray(modules['my-tasks']) ? modules['my-tasks'] : Array.isArray(payload.tasks) ? payload.tasks : []
        const active = tasks.filter((task: any) => !task?.done)
        const done = tasks.filter((task: any) => Boolean(task?.done))
        const available = MODULES.filter((key) => Object.hasOwn(modules, key))
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              updated_at: data?.updated_at ?? null,
              task_count: tasks.length,
              active_tasks: active.length,
              completed_tasks: done.length,
              available_modules: available,
              note: 'Read-only data from the authenticated user account. RLS is enforced by Supabase.',
            }, null, 2),
          }],
        }
      },
    )

    server.registerTool(
      'my_tasks_read_module',
      {
        title: 'Read My Tasks module',
        description: 'Read data from one selected module in the signed-in user My Tasks account. This tool cannot change or delete data.',
        inputSchema: z.object({
          module: z.enum(MODULES),
        }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async ({ module }) => {
        const { data, error } = await supabase
          .from('my_tasks_data')
          .select('payload, updated_at')
          .maybeSingle()
        if (error) throw new Error(error.message)
        const payload = data?.payload ?? {}
        const modules = payload.modules ?? {}
        const value = modules[module] ?? (
          module === 'my-tasks' ? payload.tasks ?? null :
          module === 'my-tasks-calendar-day-marks' ? payload.dayMarks ?? null : null
        )
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              module,
              updated_at: data?.updated_at ?? null,
              data: value,
            }, null, 2),
          }],
        }
      },
    )

    server.registerTool(
      'my_tasks_read_all',
      {
        title: 'Read all My Tasks data',
        description: 'Read the complete synced data payload for the signed-in user. Read-only; never exposes another account.',
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async () => {
        const { data, error } = await supabase
          .from('my_tasks_data')
          .select('payload, updated_at')
          .maybeSingle()
        if (error) throw new Error(error.message)
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              updated_at: data?.updated_at ?? null,
              payload: data?.payload ?? null,
            }, null, 2),
          }],
        }
      },
    )

    return server
  })

  return mcp.fetch(req)
}

Deno.serve(
  pipeline(
    [withOAuthProtectedResource(), withSupabase({ auth: 'user' })],
    handler,
  ),
)
