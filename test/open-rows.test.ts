import { describe, expect, it } from 'vitest'
import { formatOpen, parseOpen, toggleOpen } from '../src/react/openRows'

describe('?open=', () => {
  it('lists names as they are, escaping only commas and percents', () => {
    const cases: [string[], string][] = [
      [[], ''],
      [['2013.pqt'], '2013.pqt'],
      [['a b.csv', 'Ω/c.csv'], 'a b.csv,Ω/c.csv'],
      [['1,5.csv', '100%.csv', '%2C.csv'], '1%2C5.csv,100%25.csv,%252C.csv'],
    ]
    expect(cases.map(([names]) => formatOpen(names))).toEqual(cases.map(([, text]) => text))
    expect(cases.map(([, text]) => parseOpen(text))).toEqual(cases.map(([names]) => names))
  })

  it('toggles a name, keeping the rest in the order opened', () => {
    expect([toggleOpen('', 'b'), toggleOpen('b', 'a'), toggleOpen('b,a,c', 'a'), toggleOpen('a', 'a')])
      .toEqual(['b', 'b,a', 'b,c', ''])
  })

  it('reads a malformed escape as itself', () => {
    expect(parseOpen('50%,x%zz')).toEqual(['50%', 'x%zz'])
  })
})
