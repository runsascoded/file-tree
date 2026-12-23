import { describe, expect, it } from 'vitest'
import { isValidElement, type ReactElement } from 'react'
import { alignFraction, columnFractionDigits, fractionDigitsOf, padFraction } from '../src/renderers/fraction'

describe('fractionDigitsOf', () => {
  it('counts digits after the point, as written', () => {
    expect([258, 257.5, 257.53, -0.125, 10n, '42', ' 3.10 ', '+7.0'].map(fractionDigitsOf)).toEqual([0, 1, 2, 3, 0, 0, 2, 1])
  })
  it('is undefined for anything but a plain decimal', () => {
    expect([1e-7, 1e21, NaN, Infinity, 'n/a', '1,234', '', null, new Date(0)].map(fractionDigitsOf)).toEqual(Array(9).fill(undefined))
  })
})

describe('columnFractionDigits', () => {
  it('is the most digits any value has; 0 when all are whole', () => {
    expect(columnFractionDigits([258, 257.53, 3.5])).toBe(2)
    expect(columnFractionDigits([258, 257, 0])).toBe(0)
    expect(columnFractionDigits(['100', '150', '200'])).toBe(0)
  })
  it('skips nulls, empties and non-finite numbers', () => {
    expect(columnFractionDigits([null, undefined, '', NaN, 1.25, Infinity])).toBe(2)
  })
  it('is undefined when a value isn\'t a plain decimal, there are none, or the digits are float noise', () => {
    expect(columnFractionDigits([1, 'n/a'])).toBe(undefined)
    expect(columnFractionDigits([null, ''])).toBe(undefined)
    expect(columnFractionDigits([0.1 + 0.2, 1])).toBe(undefined)
    expect(columnFractionDigits([0.123456])).toBe(6)
  })
})

/** A padded node as `[text, right padding]`; a bare node as `[node, null]`. */
const pad = (node: unknown): [unknown, string | null] => {
  if (!isValidElement(node)) return [node, null]
  const el = node as ReactElement<{ children: unknown; style: { paddingRight: string } }>
  return [el.props.children, el.props.style.paddingRight]
}

describe('padFraction / alignFraction', () => {
  it('pads by the digits a value lacks, and the point when it has none', () => {
    expect(pad(padFraction('$258', 0, 2))).toEqual(['$258', '3ch'])
    expect(pad(padFraction('257.5', 1, 2))).toEqual(['257.5', '1ch'])
    expect(pad(padFraction('257.53', 2, 2))).toEqual(['257.53', null])
    expect(pad(padFraction('258', 0, 0))).toEqual(['258', null])
  })
  it('aligns a value in a column of the given digits; leaves it be when there are none, or it isn\'t plain', () => {
    expect(pad(alignFraction('1,258', 1258, 2))).toEqual(['1,258', '3ch'])
    expect(pad(alignFraction('258', 258, 0))).toEqual(['258', null])
    expect(pad(alignFraction('258', 258, undefined))).toEqual(['258', null])
    expect(pad(alignFraction('1e-7', 1e-7, 2))).toEqual(['1e-7', null])
  })
})
