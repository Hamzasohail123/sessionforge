import { test, expect } from '@playwright/test'
import { planNameMigration, sameName, uniqueSessionName } from '../../src/main/session-names'
import { SESSION_NAME_MAX } from '../../src/main/constants'

test.describe('sameName', () => {
  test('ignores case and surrounding spaces', () => {
    expect(sameName('Test', 'test')).toBe(true)
    expect(sameName(' test ', 'TEST')).toBe(true)
    expect(sameName('test', 'test 2')).toBe(false)
  })
})

test.describe('uniqueSessionName', () => {
  test('a free name is kept, trimmed', () => {
    expect(uniqueSessionName('Admin', [])).toBe('Admin')
    expect(uniqueSessionName('  Admin  ', ['Customer'])).toBe('Admin')
  })

  test('collisions ignore case and spaces', () => {
    expect(uniqueSessionName('test', ['Test'])).toBe('test 2')
    expect(uniqueSessionName(' test ', ['test'])).toBe('test 2')
    expect(uniqueSessionName('test', ['TEST', 'Test 2'])).toBe('test 3')
  })

  test('the base is cut so the suffix fits SESSION_NAME_MAX', () => {
    const a60 = 'a'.repeat(SESSION_NAME_MAX)
    expect(uniqueSessionName(a60, [a60.toUpperCase()])).toBe(`${'a'.repeat(SESSION_NAME_MAX - 2)} 2`)
    expect(uniqueSessionName(`${a60}bbb`, [])).toBe(a60)
  })
})

test.describe('planNameMigration', () => {
  test('later holders get a suffix; a name a later session holds is skipped', () => {
    const renames = planNameMigration([
      { id: 'id3', name: 'test 2', createdAt: 3 },
      { id: 'id1', name: 'test', createdAt: 1 },
      { id: 'id2', name: 'Test', createdAt: 2 }
    ])
    expect(renames).toEqual([{ id: 'id2', name: 'Test 3' }])
  })

  test('equal createdAt is ordered by id', () => {
    const renames = planNameMigration([
      { id: 'b', name: 'Twin', createdAt: 5 },
      { id: 'a', name: 'twin', createdAt: 5 },
      { id: 'c', name: 'TWIN', createdAt: 5 }
    ])
    expect(renames).toEqual([
      { id: 'b', name: 'Twin 2' },
      { id: 'c', name: 'TWIN 3' }
    ])
  })

  test('no duplicates, no renames', () => {
    expect(
      planNameMigration([
        { id: 'a', name: 'Admin', createdAt: 1 },
        { id: 'b', name: 'Customer', createdAt: 2 }
      ])
    ).toEqual([])
    expect(planNameMigration([])).toEqual([])
  })
})
