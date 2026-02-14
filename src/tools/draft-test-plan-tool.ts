import { tool } from '@strands-agents/sdk'
import { z } from 'zod'

export const draftTestPlanTool = tool({
  name: 'draft_test_plan',
  description: 'Draft a concise bullet-point test plan for the user request.',
  inputSchema: z.object({ request: z.string().min(1) }),
  callback: ({ request }) => ({
    objective: request,
    checks: ['happy-path', 'tool-calls', 'edge-cases'],
  }),
})
