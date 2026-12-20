import { describe, expect, it } from 'vitest'
import { columnGroupsDigits, groupDigits, maxMagnitude } from '../src/renderers/digits'

describe('columnGroupsDigits', () => {
  it('groups from 10,000 up', () => {
    expect([9_999, 10_000].map(max => columnGroupsDigits('total', max))).toEqual([false, true])
  })

  it('never groups a column whose name says its digits are a label', () => {
    const names = [
      'id', 'ID', 'year', 'zip', 'fips', 'code', 'ym', 'yyyymm', 'yyyymmdd',
      'station_id', 'zip_code', 'fiscal year', 'stationId', 'rideID', 'geo.fips',
    ]
    expect(names.filter(n => columnGroupsDigits(n, 1e9))).toEqual([])
  })

  it('isn\'t fooled by a name that merely ends in those letters', () => {
    const names = ['paid', 'bid', 'decode', 'years_total', 'id_count', 'grid']
    expect(names.filter(n => columnGroupsDigits(n, 1e9))).toEqual(names)
  })
})

describe('maxMagnitude', () => {
  it('spans signs and number types, skipping everything else', () => {
    expect(maxMagnitude([3, -12_000, 11_999n, null, '99999', NaN])).toBe(12_000)
    expect(maxMagnitude([])).toBe(0)
  })
})

describe('groupDigits', () => {
  it('groups the integer part and keeps the fraction as written', () => {
    expect([0, 999, 1000, -121_939, 1234.5, -9876.54321, 1e6].map(groupDigits)).toEqual(
      ['0', '999', '1,000', '-121,939', '1,234.5', '-9,876.54321', '1,000,000'])
  })

  it('is exact on bigints past 2^53', () => {
    expect(groupDigits(9_007_199_254_740_993n)).toBe('9,007,199,254,740,993')
  })

  it('leaves values that aren\'t plain digits alone', () => {
    expect([1e21, 1.5e-7, NaN, -Infinity].map(groupDigits)).toEqual(['1e+21', '1.5e-7', 'NaN', '-Infinity'])
  })
})
