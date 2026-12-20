import { parquetMetadataAsync } from 'hyparquet'
import { describe, expect, it } from 'vitest'
import { PATH_2013_PARQUET } from '../site/src/fixtures/path2013'
import { columnMagnitude, indexFirst, pandasIndexColumns, type ParquetColumn, type RowGroupInfo } from '../src/renderers/parquetData'

const pandas = (md: unknown) => [{ key: 'other', value: 'x' }, { key: 'pandas', value: JSON.stringify(md) }]

describe('pandasIndexColumns', () => {
  it('reads the index off a file pandas wrote', async () => {
    const bytes = PATH_2013_PARQUET
    const md = await parquetMetadataAsync({
      byteLength: bytes.byteLength,
      slice: (a, b) => Promise.resolve(bytes.slice(a, b).buffer),
    })
    expect(pandasIndexColumns(md.key_value_metadata)).toEqual(['month', 'station'])
  })

  it('skips a RangeIndex, which has no column', () => {
    expect(pandasIndexColumns(pandas({ index_columns: [{ kind: 'range', start: 0, stop: 3, step: 1 }] }))).toEqual([])
  })

  it('is empty for files without the metadata, or with a mangled block', () => {
    expect([
      undefined, [], [{ key: 'pandas' }], [{ key: 'pandas', value: '{' }], pandas(null), pandas({ index_columns: 'a' }),
    ].map(pandasIndexColumns)).toEqual([[], [], [], [], [], []])
  })
})

describe('indexFirst', () => {
  it('moves the index ahead of the data, outermost level first', () => {
    const schema = ['x', 'station', 'y', 'month'].map(name => ({ name })) as ParquetColumn[]
    expect(indexFirst({ schema, indexColumns: ['month', 'station'] }).map(c => c.name)).toEqual(['month', 'station', 'x', 'y'])
  })
})

describe('columnMagnitude', () => {
  const groups = (...stats: ([unknown, unknown] | null)[]) => ({
    rowGroups: stats.map(s => ({ stats: new Map(s ? [['n', { min: s[0], max: s[1] }]] : []) })) as unknown as RowGroupInfo[],
  })

  it('is the largest bound across row groups', () => {
    expect(columnMagnitude(groups([-20_000n, 5n], [1, 12_000]), 'n')).toBe(20_000)
  })

  it('is undefined unless every row group bounds the column', () => {
    expect([groups([1, 2], null), groups(['a', 'z']), groups()].map(m => columnMagnitude(m, 'n'))).toEqual(
      [undefined, undefined, undefined])
  })
})
