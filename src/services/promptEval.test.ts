import { describe, expect, it } from 'vitest'
import {
  kBadLyricsFixture,
  kBadStyleFixture,
  kGoodExcludeFixture,
  kGoodLyricsFixture,
  kGoodStyleFixture,
} from '@/data/evalFixtures'
import { PromptEval } from '@/services/promptEval'

describe('PromptEval regression gate', () => {
  const harness = new PromptEval()

  it('scores the good fixture >= 85%', () => {
    const result = harness.evaluate({
      lyrics: kGoodLyricsFixture,
      style: kGoodStyleFixture,
      exclude: kGoodExcludeFixture,
    })
    const pct = result.score / result.maxScore
    expect(result.maxScore).toBeGreaterThan(0)
    expect(pct).toBeGreaterThanOrEqual(0.85)
  })

  it('scores the bad fixture < 65%', () => {
    const result = harness.evaluate({
      lyrics: kBadLyricsFixture,
      style: kBadStyleFixture,
    })
    const pct = result.score / result.maxScore
    expect(pct).toBeLessThan(0.65)
  })

  it('flags inline negatives and story text in style', () => {
    const result = harness.evaluate({
      lyrics: kGoodLyricsFixture,
      style: 'indie folk, song about heartbreak, no drums, [Chorus], 90 BPM',
    })
    const byId = new Map(result.checks.map((c) => [c.id, c]))
    expect(byId.get('style_no_story')?.passed).toBe(false)
    expect(byId.get('style_no_negatives')?.passed).toBe(false)
  })

  it('ignores parenthetical ad-libs when checking verbatim chorus repeats', () => {
    const lyrics = `[Verse 1]
You left your jacket on my chair
I almost hung it up right there

[Chorus]
Don't say it out loud yet (oh no)
Leave the light the way it is

[Verse 2]
I typed "you home?" about three times
Deleted twice, then crossed the line

[Chorus]
Don't say it out loud yet (yeah)
Leave the light the way it is (stay)
`
    const result = harness.evaluate({ lyrics, style: kGoodStyleFixture })
    const repeat = result.checks.find((c) => c.id === 'chorus_repeat')
    expect(repeat?.passed).toBe(true)
  })
})
