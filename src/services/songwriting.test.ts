import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/db/taglineDb'
import {
  createBlankDraft,
  deleteDraftWithMemos,
  listDrafts,
  saveDraft,
} from '@/services/draftService'
import { calculateTapTempoBpm, clampBpm } from '@/services/metronome'
import { RhymeHelper } from '@/services/rhymeHelper'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
import {
  appendToBoneyard,
  extractWordAtSelection,
  insertStructureTag,
  replaceWordRange,
} from '@/services/songwritingHelpers'
import {
  deleteVoiceMemo,
  formatDurationMs,
  listVoiceMemosForDraft,
  saveVoiceMemo,
} from '@/services/voiceMemoService'

describe('RhymeHelper', () => {
  it('fetches phonetic rhymes from /api/rhymes, deduplicates lists, and keeps local synonyms', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        word: 'night',
        perfectRhymes: ['light', 'bright', 'light'],
        slantRhymes: ['bright', 'bite', 'white'],
      }),
    )

    try {
      const res = await RhymeHelper.lookup('night')
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/rhymes?word=night',
        expect.objectContaining({ method: 'GET' }),
      )
      expect(res.query).toBe('night')
      expect(res.isEmpty).toBe(false)
      expect(res.error).toBeUndefined()
      expect(res.perfectRhymes).toEqual(['light', 'bright'])
      expect(res.slantRhymes).toEqual(['bite', 'white'])
      expect(Object.keys(res.synonymsBySyllables).length).toBeGreaterThan(0)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('handles empty or punctuation-only queries without hitting the network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      expect((await RhymeHelper.lookup('   ')).isEmpty).toBe(true)
      expect((await RhymeHelper.lookup('...')).isEmpty).toBe(true)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('returns a clean offline error fallback instead of junk vowel matches', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'))
    try {
      const res = await RhymeHelper.lookup('comfort')
      expect(res.perfectRhymes).toEqual([])
      expect(res.slantRhymes).toEqual([])
      expect(res.error).toMatch(/internet connection/i)
    } finally {
      fetchSpy.mockRestore()
    }
  })
})

describe('SyllableAnalyzer.hasAnalyzableLyrics', () => {
  it('treats empty, tag-only, and ad-lib-only drafts as having no analyzable lyrics', () => {
    expect(SyllableAnalyzer.hasAnalyzableLyrics('')).toBe(false)
    expect(SyllableAnalyzer.hasAnalyzableLyrics('[Verse 1]\n\n[Chorus]\n')).toBe(false)
    expect(SyllableAnalyzer.hasAnalyzableLyrics('[Verse 1]\n(oh yeah)\n(mm-hmm)\n')).toBe(false)
    expect(SyllableAnalyzer.hasAnalyzableLyrics('[Verse 1]\nCoffee on the windowsill\n')).toBe(true)
  })
})

describe('songwritingHelpers', () => {
  it('inserts structure tags cleanly with blank line separation', () => {
    const out = insertStructureTag(
      { text: 'First line here', selectionStart: 15, selectionEnd: 15 },
      '[Chorus]',
    )
    expect(out.text).toBe('First line here\n\n[Chorus]\n')
    expect(out.selectionStart).toBe(out.text.length)
  })

  it('wraps selected text with () ad-lib tag', () => {
    const out = insertStructureTag(
      { text: 'Hold on yeah', selectionStart: 8, selectionEnd: 12 },
      '()',
    )
    expect(out.text).toBe('Hold on (yeah)')
    expect(out.selectionStart).toBe(out.text.length)
  })

  it('extracts and replaces the word at cursor', () => {
    const text = 'Walking through the neon night'
    const range = extractWordAtSelection(text, 27)
    expect(range).toEqual({ word: 'night', start: 25, end: 30 })
    const replaced = replaceWordRange(
      { text, selectionStart: 27, selectionEnd: 27 },
      range!.start,
      range!.end,
      'rain',
    )
    expect(replaced.text).toBe('Walking through the neon rain')
    expect(replaced.selectionStart).toBe(replaced.text.length)
  })

  it('appends spare lines to boneyard', () => {
    expect(appendToBoneyard('', 'Cut hook line')).toBe('Cut hook line')
    expect(appendToBoneyard('Line one', 'Line two')).toBe('Line one\nLine two')
  })
})

describe('metronome & voice memo utilities', () => {
  it('clamps BPM and calculates tap tempo from intervals', () => {
    expect(clampBpm(10)).toBe(40)
    expect(clampBpm(300)).toBe(240)
    expect(clampBpm(122.6)).toBe(123)
    expect(calculateTapTempoBpm([1000])).toBeNull()
    expect(calculateTapTempoBpm([0, 500, 1000, 1500])).toBe(120)
  })

  it('formats durations as m:ss', () => {
    expect(formatDurationMs(0)).toBe('0:00')
    expect(formatDurationMs(65000)).toBe('1:05')
  })
})

describe('draft & voice memo Dexie persistence', () => {
  beforeEach(async () => {
    await Promise.all([db.drafts.clear(), db.voiceMemos.clear()])
  })

  it('persists drafts, boneyard edits, and linked voice memos cleanly', async () => {
    const draft = createBlankDraft('Late Train')
    await saveDraft({ ...draft, boneyard: 'spare bridge line', bpm: 96 })

    const drafts = await listDrafts()
    expect(drafts).toHaveLength(1)
    expect(drafts[0].boneyard).toBe('spare bridge line')
    expect(drafts[0].bpm).toBe(96)

    const memoBlob = new Blob(['fake-audio-bytes'], { type: 'audio/webm' })
    await saveVoiceMemo({
      id: 'memo-1',
      draftId: draft.id,
      title: 'Take 1',
      mimeType: 'audio/webm',
      durationMs: 4200,
      blob: memoBlob,
      createdAt: '2026-12-27T01:00:00.000Z',
    })

    let memos = await listVoiceMemosForDraft(draft.id)
    expect(memos).toHaveLength(1)
    expect(memos[0].title).toBe('Take 1')

    await deleteVoiceMemo('memo-1')
    memos = await listVoiceMemosForDraft(draft.id)
    expect(memos).toHaveLength(0)

    await saveVoiceMemo({
      id: 'memo-2',
      draftId: draft.id,
      title: 'Take 2',
      mimeType: 'audio/webm',
      durationMs: 3000,
      blob: memoBlob,
      createdAt: '2026-12-27T01:05:00.000Z',
    })

    await deleteDraftWithMemos(draft.id)
    expect(await listDrafts()).toHaveLength(0)
    expect(await listVoiceMemosForDraft(draft.id)).toHaveLength(0)
  })
})
