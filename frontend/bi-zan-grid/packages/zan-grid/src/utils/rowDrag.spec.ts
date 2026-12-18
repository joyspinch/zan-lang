import { describe, expect, it } from 'vitest'
import {
  buildInitialGridRowDragState,
  buildInitialGridPointerRowDragState,
  buildTargetGridRowDragState,
  canBeginGridPointerRowDrag,
  canTargetGridRowDrag,
  canUseManagedClientRowDrag,
  getGridRowDragDropPosition,
  isSameGridRowId,
  moveRowById,
  resolveGridRowDragOptions,
  resolveGridRowDropPosition,
  resolveRowDragSourceId
} from './rowDrag'

describe('row drag', () => {
  const base = {
    enabled: true,
    managed: true,
    rowModelType: 'client' as const,
    treeData: false,
    masterDetail: false,
    grouped: false,
    sorted: false,
    filtered: false,
    paginated: false
  }

  it('allows pure managed client row drag', () => {
    expect(canUseManagedClientRowDrag(base)).toBe(true)
  })

  it('resolves row drag config defaults', () => {
    expect(resolveGridRowDragOptions(undefined)).toEqual({ enabled: true, managed: true, showHandle: false })
    expect(resolveGridRowDragOptions(true)).toEqual({ enabled: true, managed: true, showHandle: false })
    expect(resolveGridRowDragOptions(false)).toEqual({ enabled: false, managed: true, showHandle: false })
    expect(resolveGridRowDragOptions({})).toEqual({ enabled: true, managed: true, showHandle: false })
    expect(resolveGridRowDragOptions({ enabled: false })).toEqual({ enabled: false, managed: true, showHandle: false })
    expect(resolveGridRowDragOptions({ managed: false })).toEqual({ enabled: true, managed: false, showHandle: false })
  })

  it('resolves pointer row drag begin and initial state', () => {
    expect(canBeginGridPointerRowDrag({
      handleVisible: true,
      mouseButton: 0
    })).toBe(true)
    expect(canBeginGridPointerRowDrag({
      handleVisible: false,
      mouseButton: 0
    })).toBe(false)
    expect(canBeginGridPointerRowDrag({
      handleVisible: true,
      mouseButton: 2
    })).toBe(false)
    expect(buildInitialGridRowDragState(7)).toEqual({
      sourceRowId: 7,
      targetRowId: null,
      dropPosition: 'after'
    })
    expect(buildInitialGridPointerRowDragState(7)).toEqual({
      pointerRowDragState: {
        sourceRowId: 7
      },
      rowDragState: {
        sourceRowId: 7,
        targetRowId: null,
        dropPosition: 'after'
      }
    })
    expect(buildTargetGridRowDragState(7, 9, 'before')).toEqual({
      sourceRowId: 7,
      targetRowId: 9,
      dropPosition: 'before'
    })
  })

  it('blocks row drag outside the safe client-only scenario', () => {
    expect(canUseManagedClientRowDrag({ ...base, rowModelType: 'server' })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, sorted: true })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, filtered: true })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, paginated: true })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, grouped: true })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, treeData: true })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, masterDetail: true })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, enabled: false })).toBe(false)
    expect(canUseManagedClientRowDrag({ ...base, managed: false })).toBe(false)
  })

  it('compares row ids by strict value or string value', () => {
    expect(isSameGridRowId(1, 1)).toBe(true)
    expect(isSameGridRowId(1, '1')).toBe(true)
    expect(isSameGridRowId(1, '01')).toBe(false)
  })

  it('resolves drag source from state before data transfer', () => {
    expect(resolveRowDragSourceId({ sourceRowId: 3, targetRowId: null, dropPosition: 'after' }, '9')).toBe(3)
    expect(resolveRowDragSourceId(null, '9')).toBe('9')
    expect(resolveRowDragSourceId(null, '')).toBeNull()
  })

  it('resolves drop position by pointer y and row bounds', () => {
    expect(getGridRowDragDropPosition(12, { top: 10, height: 10 })).toBe('before')
    expect(getGridRowDragDropPosition(18, { top: 10, height: 10 })).toBe('after')
  })

  it('resolves row drag target eligibility and drop fallback', () => {
    expect(canTargetGridRowDrag({
      sourceRowId: 'a',
      targetRowId: 'b',
      targetHandleVisible: true
    })).toBe(true)
    expect(canTargetGridRowDrag({
      sourceRowId: null,
      targetRowId: 'b',
      targetHandleVisible: true
    })).toBe(false)
    expect(canTargetGridRowDrag({
      sourceRowId: 'a',
      targetRowId: 'b',
      targetHandleVisible: false
    })).toBe(false)
    expect(canTargetGridRowDrag({
      sourceRowId: 1,
      targetRowId: '1',
      targetHandleVisible: true
    })).toBe(false)
    expect(resolveGridRowDropPosition({
      sourceRowId: 'a',
      targetRowId: 'b',
      dropPosition: 'before'
    }, 'b', 'after')).toBe('before')
    expect(resolveGridRowDropPosition({
      sourceRowId: 'a',
      targetRowId: 'c',
      dropPosition: 'before'
    }, 'b', 'after')).toBe('after')
    expect(resolveGridRowDropPosition(null, 'b', 'after')).toBe('after')
  })

  it('moves rows by id before or after the target', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    const getRowId = (row: { id: string }) => row.id

    expect(moveRowById({
      rows,
      sourceRowId: 'a',
      targetRowId: 'c',
      dropPosition: 'after',
      getRowId
    })).toMatchObject({
      moved: true,
      rows: [{ id: 'b' }, { id: 'c' }, { id: 'a' }, { id: 'd' }],
      sourceIndex: 0,
      targetIndex: 2,
      insertionIndex: 2
    })

    expect(moveRowById({
      rows,
      sourceRowId: 'd',
      targetRowId: 'b',
      dropPosition: 'before',
      getRowId
    })).toMatchObject({
      moved: true,
      rows: [{ id: 'a' }, { id: 'd' }, { id: 'b' }, { id: 'c' }],
      sourceIndex: 3,
      targetIndex: 1,
      insertionIndex: 1
    })
  })

  it('does not move missing rows or same target rows', () => {
    const rows = [{ id: 'a' }, { id: 'b' }]
    const getRowId = (row: { id: string }) => row.id

    expect(moveRowById({
      rows,
      sourceRowId: 'x',
      targetRowId: 'b',
      dropPosition: 'before',
      getRowId
    }).moved).toBe(false)

    expect(moveRowById({
      rows,
      sourceRowId: 'a',
      targetRowId: 'a',
      dropPosition: 'after',
      getRowId
    }).moved).toBe(false)
  })
})
