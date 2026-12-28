function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Shared title/artist matching for Inspiration DNA enrichment clients.
 * Prefer a miss over attaching the wrong song's metadata.
 */
export const TrackMatch = {
  norm(s: string): string {
    return s.toLowerCase().trim()
  },

  /**
   * True when `title` is the same song as `query` (exact, featured-suffix, or
   * whole-token containment). Rejects substring traps like Fortunate/Unfortunate.
   */
  titleMatches(title: string, query: string): boolean {
    const t = this.norm(title)
    const q = this.norm(query)
    if (t.length === 0 || q.length === 0) return false
    if (t === q) return true
    // "Red (feat. X)", "Red - Live", "Red (Remix)"
    if (
      t.startsWith(`${q} `) ||
      t.startsWith(`${q}(`) ||
      t.startsWith(`${q} -`) ||
      t.startsWith(`${q} [`)
    ) {
      return true
    }
    // Whole-token containment either way, but not bare substring.
    if (this._tokenContains(t, q) && !this._isSubstringTrap(t, q)) return true
    return false
  },

  /**
   * Soft artist check: exact or contains (case-insensitive).
   */
  artistMatches(artistName: string, query: string): boolean {
    const a = this.norm(artistName)
    const q = this.norm(query)
    if (a.length === 0 || q.length === 0) return true // no constraint
    return a === q || a.includes(q) || q.includes(a)
  },

  isJunkCover(blob: string): boolean {
    const b = this.norm(blob)
    const bad = [
      'made famous',
      'as made famous',
      'karaoke',
      'tribute',
      'originally performed',
      'sound-alike',
      'instrumental cover',
      'in the style of',
      'as performed by',
    ]
    return bad.some((term) => b.includes(term))
  },

  _isSubstringTrap(title: string, query: string): boolean {
    // e.g. query "Unfortunate", title "Fortunate"
    if (query.includes(title) && title.length >= 3 && query !== title) {
      return true
    }
    return false
  },

  _tokenContains(hay: string, needle: string): boolean {
    if (needle.length === 0 || hay.length === 0) return false
    if (hay === needle) return true
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle)}([^a-z0-9]|$)`)
    return pattern.test(hay)
  },
} as const
