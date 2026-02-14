import { tool } from '@strands-agents/sdk'
import { z } from 'zod'

export const calculateExpressionTool = tool({
  name: 'calculate_expression',
  description: 'Evaluate a basic arithmetic expression with + - * / and parentheses.',
  inputSchema: z.object({ expression: z.string().min(1) }),
  callback: ({ expression }) => {
    if (!/^[0-9+\-*/().\s]+$/.test(expression)) {
      throw new Error('Only numeric arithmetic expressions are allowed.')
    }

    const result = Function(`'use strict'; return (${expression})`)()
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      throw new Error('Expression did not produce a finite numeric result.')
    }

    return { expression, result }
  },
})
