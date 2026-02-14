import { tool } from '@strands-agents/sdk'
import { z } from 'zod'

export const getCurrentTimeTool = tool({
  name: 'get_current_time',
  description: 'Get the current ISO timestamp in UTC.',
  inputSchema: z.object({}),
  callback: () => new Date().toISOString(),
})
