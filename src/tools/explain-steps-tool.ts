import { tool } from '@strands-agents/sdk'
import { z } from 'zod'

export const explainStepsTool = tool({
  name: 'explain_steps',
  description: 'Convert a numeric answer into concise human-friendly reasoning steps.',
  inputSchema: z.object({ expression: z.string(), result: z.number() }),
  callback: ({ expression, result }) =>
    `For ${expression}, compute in order of operations and the final result is ${result}.`,
})
