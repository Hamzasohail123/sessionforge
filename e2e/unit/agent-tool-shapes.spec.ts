// S18 (launch design §1.2, §4.6): no tool input takes a path, file, dir or folder. Walks the zod shapes
// of every tool directly, so a nested or optional field cannot hide.
import { test, expect } from '@playwright/test'
import { z } from 'zod'
import { buildTools } from '../../src/main/agent/tools'
import { resolveSaveStub } from '../../src/main/save-dialog-core'

const FORBIDDEN = new Set(['path', 'paths', 'file', 'files', 'filename', 'filepath', 'dir', 'dirs', 'directory', 'folder', 'folders'])

/** Every property name anywhere in a zod schema (objects, arrays, optional/default/nullable, effects, unions, records). */
function propertyNames(schema: z.ZodTypeAny, out: string[] = []): string[] {
  if (schema instanceof z.ZodObject) {
    for (const [k, v] of Object.entries(schema.shape as Record<string, z.ZodTypeAny>)) {
      out.push(k)
      propertyNames(v, out)
    }
  } else if (schema instanceof z.ZodArray) propertyNames(schema.element as z.ZodTypeAny, out)
  else if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault) {
    propertyNames(schema._def.innerType as z.ZodTypeAny, out)
  } else if (schema instanceof z.ZodEffects) propertyNames(schema._def.schema as z.ZodTypeAny, out)
  else if (schema instanceof z.ZodUnion) for (const o of schema._def.options as z.ZodTypeAny[]) propertyNames(o, out)
  else if (schema instanceof z.ZodRecord) propertyNames(schema._def.valueType as z.ZodTypeAny, out)
  return out
}

const offending = (shape: z.ZodRawShape) =>
  propertyNames(z.object(shape)).filter((name) => name.toLowerCase().split('_').some((part) => FORBIDDEN.has(part)))

test('S18: no tool input shape has a path, file, dir or folder field', () => {
  const tools = buildTools()
  expect(tools).toHaveLength(20)
  for (const t of tools) expect(offending(t.shape), t.name).toEqual([])
  // The walk reaches nested fields (set_layout panes[].session, assert element.state)
  const names = tools.flatMap((t) => propertyNames(z.object(t.shape)))
  for (const n of ['follow_redirects', 'session', 'state', 'value_equals', 'last_steps']) expect(names).toContain(n)
})

test('S18 sanity: follow_redirects passes, out_path and nested folder fail', () => {
  expect(offending({ follow_redirects: z.boolean() })).toEqual([])
  expect(offending({ out_path: z.string() })).toEqual(['out_path'])
  expect(offending({ opts: z.object({ target_folder: z.string().optional() }).optional() })).toEqual(['target_folder'])
  expect(offending({ list: z.array(z.object({ File: z.string() })) })).toEqual(['File'])
})

test('S18: the Save-dialog stub ignores the folder without SESSIONFORGE_E2E=1', () => {
  expect(resolveSaveStub({ SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x' })).toBeNull()
  expect(resolveSaveStub({ SESSIONFORGE_E2E: '0', SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x' })).toBeNull()
  expect(resolveSaveStub({ SESSIONFORGE_E2E: '1', SESSIONFORGE_TEST_SAVE_DIR: '/tmp/x' })).not.toBeNull()
})
