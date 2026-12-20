import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { breakable } from '../src/react/breakable'

describe('breakable', () => {
  it('offers a break after each `_` and `.`, but not inside a leading or doubled one', () => {
    expect(['avg_weekday_grouped.json', 'README', '.gitignore', '__init__.py', 'a..b', ''].map(n => renderToStaticMarkup(breakable(n)))).toEqual([
      'avg_<wbr/>weekday_<wbr/>grouped.<wbr/>json', 'README', '.gitignore', '__init__.<wbr/>py', 'a..<wbr/>b', '',
    ])
  })
})
