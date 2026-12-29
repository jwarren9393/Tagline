export const GLOSSARY_CATEGORIES = [
  'Voice Types & Range',
  'Vocal Moves & Delivery',
  'Texture & Tone',
  'Groove & Rhythm',
  'Production & Mix',
] as const

export type GlossaryCategory = (typeof GLOSSARY_CATEGORIES)[number]

export interface GlossaryEntry {
  readonly term: string
  readonly category: GlossaryCategory
  readonly meaning: string
  readonly vibeCue: string
}

export const MUSIC_GLOSSARY: readonly GlossaryEntry[] = [
  // ── Voice Types & Range (18) ─────────────────────────────────────────────
  {
    term: 'lyric soprano',
    category: 'Voice Types & Range',
    meaning: 'A light, soaring high female voice known for warmth, clarity, and effortless melodies.',
    vibeCue: 'bright, floating high lead',
  },
  {
    term: 'coloratura soprano',
    category: 'Voice Types & Range',
    meaning: 'An ultra-high, agile voice built for fast vocal runs, trills, and sparkling leaps.',
    vibeCue: 'acrobatic, glittering top end',
  },
  {
    term: 'dramatic soprano',
    category: 'Voice Types & Range',
    meaning: 'A powerful, full-bodied high female voice that cuts boldly over heavy arrangements.',
    vibeCue: 'commanding, widescreen high vocal',
  },
  {
    term: 'mezzo-soprano',
    category: 'Voice Types & Range',
    meaning: 'A rich mid-high female voice sitting between soprano and alto with strong emotional weight.',
    vibeCue: 'warm, versatile mid-high lead',
  },
  {
    term: 'alto',
    category: 'Voice Types & Range',
    meaning: 'A deep, grounded female or lower treble voice with earthy chest resonance.',
    vibeCue: 'smoky, steady low-mid presence',
  },
  {
    term: 'contralto',
    category: 'Voice Types & Range',
    meaning: 'The lowest rare female vocal range, carrying a dark, velvety, unmistakable heft.',
    vibeCue: 'deep, rich, velvety lows',
  },
  {
    term: 'countertenor',
    category: 'Voice Types & Range',
    meaning: 'A male singer using a trained high head voice or falsetto as their primary range.',
    vibeCue: 'ethereal, floating high male tone',
  },
  {
    term: 'lyric tenor',
    category: 'Voice Types & Range',
    meaning: 'A bright, flexible high male voice that slides naturally through pop and R&B hooks.',
    vibeCue: 'clear, agile high male lead',
  },
  {
    term: 'tenor',
    category: 'Voice Types & Range',
    meaning: 'A standard high male vocal range built for soaring choruses and punchy melodic lines.',
    vibeCue: 'energetic, cutting male lead',
  },
  {
    term: 'dramatic tenor',
    category: 'Voice Types & Range',
    meaning: 'A thick, intense high male voice with brassy power on sustained belting notes.',
    vibeCue: 'huge, heroic rock/soul bite',
  },
  {
    term: 'baritenor',
    category: 'Voice Types & Range',
    meaning: 'A hybrid male range with comfortable warm lows and reliable high chorus reach.',
    vibeCue: 'balanced everyday powerhouse',
  },
  {
    term: 'baritone',
    category: 'Voice Types & Range',
    meaning: 'A warm, conversational middle male voice sitting right in the pocket of most grooves.',
    vibeCue: 'grounded, intimate storytelling tone',
  },
  {
    term: 'lyric baritone',
    category: 'Voice Types & Range',
    meaning: 'A smoother, lighter baritone that sounds effortless and intimate on mid-tempo songs.',
    vibeCue: 'silky, relaxed mid-range croon',
  },
  {
    term: 'bass-baritone',
    category: 'Voice Types & Range',
    meaning: 'A resonant low male voice blending deep chest rumble with melodic mid-range control.',
    vibeCue: 'heavy, brooding anchor vocal',
  },
  {
    term: 'bass',
    category: 'Voice Types & Range',
    meaning: 'The lowest male voice type, adding dark floor-shaking depth to leads or harmonies.',
    vibeCue: 'booming, subterranean low end',
  },
  {
    term: 'androgynous vocal',
    category: 'Voice Types & Range',
    meaning: 'A gender-blurring mid-range voice that feels modern, ambiguous, and magnetically distinct.',
    vibeCue: 'sleek, boundary-free mid range',
  },
  {
    term: 'wide vocal range',
    category: 'Voice Types & Range',
    meaning: 'A singer spanning from hushed low verses to soaring high choruses within one track.',
    vibeCue: 'big contrast, dynamic payoff',
  },
  {
    term: 'low register',
    category: 'Voice Types & Range',
    meaning: 'Singing mostly in the bottom end of a voice for relaxed, hushed, or moody phrasing.',
    vibeCue: 'quiet, confident late-night feel',
  },

  // ── Vocal Moves & Delivery (19) ──────────────────────────────────────────
  {
    term: 'whistle register',
    category: 'Vocal Moves & Delivery',
    meaning: 'The highest possible human vocal register, producing delicate, flute-like piercing notes.',
    vibeCue: 'crystalline, soaring peak moment',
  },
  {
    term: 'melismatic runs',
    category: 'Vocal Moves & Delivery',
    meaning: 'Sliding gracefully across several fast notes on a single syllable, classic in R&B and gospel.',
    vibeCue: 'expressive, liquid soul riffs',
  },
  {
    term: 'falsetto',
    category: 'Vocal Moves & Delivery',
    meaning: 'An airy, lighter upper-register voice detached from full chest power for delicate high notes.',
    vibeCue: 'weightless, vulnerable high float',
  },
  {
    term: 'head voice',
    category: 'Vocal Moves & Delivery',
    meaning: 'A connected, resonant upper register that sounds smoother and fuller than breathy falsetto.',
    vibeCue: 'clean, effortless top-end lift',
  },
  {
    term: 'chest belt',
    category: 'Vocal Moves & Delivery',
    meaning: 'Driving full lower-register power high into the chorus for thrilling emotional release.',
    vibeCue: 'goosebump, arena-sized climax',
  },
  {
    term: 'mixed voice',
    category: 'Vocal Moves & Delivery',
    meaning: 'A seamless blend of chest weight and head ease that keeps high melodies strong without strain.',
    vibeCue: 'controlled, modern pop power',
  },
  {
    term: 'vocal fry',
    category: 'Vocal Moves & Delivery',
    meaning: 'A low, creaky edge at the start or tail of words that adds casual intimacy or angst.',
    vibeCue: 'tired, close-up spoken grit',
  },
  {
    term: 'glottal breaks',
    category: 'Vocal Moves & Delivery',
    meaning: 'Tiny deliberate cracks or catches in the voice that signal raw emotion or indie vulnerability.',
    vibeCue: 'fragile, aching catch-in-throat',
  },
  {
    term: 'vibrato',
    category: 'Vocal Moves & Delivery',
    meaning: 'A gentle, steady shimmer in pitch on held notes that adds warmth and musical richness.',
    vibeCue: 'classic, lingering note shimmer',
  },
  {
    term: 'straight-tone',
    category: 'Vocal Moves & Delivery',
    meaning: 'Holding notes dead-flat without vibrato for a clean, stark, modern indie or pop edge.',
    vibeCue: 'focused, cool, unadorned delivery',
  },
  {
    term: 'rasp',
    category: 'Vocal Moves & Delivery',
    meaning: 'A rough, sandpaper-like grain in the throat that makes melodies sound lived-in and defiant.',
    vibeCue: 'weathered, soulful rock bite',
  },
  {
    term: 'laid-back conversational',
    category: 'Vocal Moves & Delivery',
    meaning: 'Delivering lines like natural speech behind the beat rather than stiffly belted singing.',
    vibeCue: 'effortless, diary-entry phrasing',
  },
  {
    term: 'spoken-word delivery',
    category: 'Vocal Moves & Delivery',
    meaning: 'Half-spoken rhythmic phrasing that prioritizes story, sarcasm, and timing over big notes.',
    vibeCue: 'deadpan, intimate story feel',
  },
  {
    term: 'talk-singing',
    category: 'Vocal Moves & Delivery',
    meaning: 'Blending casual speech cadences with light melody so lyrics land like an honest aside.',
    vibeCue: 'wry, off-the-cuff honesty',
  },
  {
    term: 'staccato phrasing',
    category: 'Vocal Moves & Delivery',
    meaning: 'Short, clipped, bouncy syllables with crisp gaps that lock tightly onto rhythmic drums.',
    vibeCue: 'snappy, percussive lyric punch',
  },
  {
    term: 'legato phrasing',
    category: 'Vocal Moves & Delivery',
    meaning: 'Connecting notes smoothly in long unbroken breaths for a swaying, romantic glide.',
    vibeCue: 'silky, unbroken melodic sweep',
  },
  {
    term: 'whispered intimacy',
    category: 'Vocal Moves & Delivery',
    meaning: 'Soft, barely-voiced phrasing sung close to the mic like sharing a secret at 2 a.m.',
    vibeCue: 'hushed, headphones-only closeness',
  },
  {
    term: 'call-and-response',
    category: 'Vocal Moves & Delivery',
    meaning: 'A lead line answered immediately by backing vocals or instruments to build crowd energy.',
    vibeCue: 'conversational, communal bounce',
  },
  {
    term: 'stacked harmonies',
    category: 'Vocal Moves & Delivery',
    meaning: 'Multiple sung layers of the same voice pitched in chords to widen choruses immediately.',
    vibeCue: 'lush, choir-like chorus lift',
  },

  // ── Texture & Tone (18) ──────────────────────────────────────────────────
  {
    term: 'crystalline',
    category: 'Texture & Tone',
    meaning: 'Glass-clear, spotless high frequencies with zero muddiness or gritty distortion.',
    vibeCue: 'sparkling, razor-clean sheen',
  },
  {
    term: 'airy/breathy',
    category: 'Texture & Tone',
    meaning: 'Audible soft breath woven into the tone, giving vocals a dreamy, weightless softness.',
    vibeCue: 'soft, wispy, dreamy exhale',
  },
  {
    term: 'smoky',
    category: 'Texture & Tone',
    meaning: 'Warm, hazy, slightly husky tone reminiscent of late-night jazz clubs and vinyl records.',
    vibeCue: 'velvety, dim-lit lounge aura',
  },
  {
    term: 'warm',
    category: 'Texture & Tone',
    meaning: 'Rounded low-mids without harsh highs, making tracks feel comforting and inviting.',
    vibeCue: 'cozy, golden, easy on the ears',
  },
  {
    term: 'gritty',
    category: 'Texture & Tone',
    meaning: 'Coarse, raw saturation or vocal edge that rejects slick studio perfection.',
    vibeCue: 'rough-edged, lived-in realism',
  },
  {
    term: 'dry',
    category: 'Texture & Tone',
    meaning: 'Minimal reverb or echo so voices and drums feel right in front of you with zero wash.',
    vibeCue: 'upfront, honest, zero-gloss feel',
  },
  {
    term: 'velvety',
    category: 'Texture & Tone',
    meaning: 'Supremely smooth, dense tone with soft rounded edges and zero sharp harshness.',
    vibeCue: 'plush, midnight R&B luxury',
  },
  {
    term: 'silky',
    category: 'Texture & Tone',
    meaning: 'Effortlessly smooth, polished tone that glides cleanly across melodies and pads.',
    vibeCue: 'liquid, slick, effortless glide',
  },
  {
    term: 'glassy',
    category: 'Texture & Tone',
    meaning: 'Translucent, shimmering tone with crisp delicate sparkle on bells, synths, or highs.',
    vibeCue: 'cool, frosty, reflective shine',
  },
  {
    term: 'huskiness',
    category: 'Texture & Tone',
    meaning: 'A soft, breathy roughness in a voice that adds warmth and lived-in tenderness.',
    vibeCue: 'tender, worn-in late-night voice',
  },
  {
    term: 'bright',
    category: 'Texture & Tone',
    meaning: 'Lifted upper frequencies that give guitars, pop vocals, and mixes immediate sparkle.',
    vibeCue: 'sunny, crisp, forward-leaning lift',
  },
  {
    term: 'dark',
    category: 'Texture & Tone',
    meaning: 'Shaded, heavy low-mid balance with rolled-off highs for moody, nocturnal tension.',
    vibeCue: 'brooding, shadows-down atmosphere',
  },
  {
    term: 'crisp',
    category: 'Texture & Tone',
    meaning: 'Sharp, well-defined note edges and snappy articulation that cut through busy mixes.',
    vibeCue: 'snappy, clean, high-definition',
  },
  {
    term: 'nasal edge',
    category: 'Texture & Tone',
    meaning: 'A forward, slightly pinched upper-mid resonance that adds punk bratty or country bite.',
    vibeCue: 'cheeky, cutting, unmistakable sneer',
  },
  {
    term: 'hollow',
    category: 'Texture & Tone',
    meaning: 'Scooped mid-range tone creating a haunting, cavernous, or lo-fi telephone feel.',
    vibeCue: 'ghostly, empty-room stillness',
  },
  {
    term: 'plush',
    category: 'Texture & Tone',
    meaning: 'Thick, cushioned low end and wide stereo layers that wrap comfortably around the listener.',
    vibeCue: 'expensive, cushioned, full-room hug',
  },
  {
    term: 'metallic',
    category: 'Texture & Tone',
    meaning: 'Hard, clanging overtone sheen common on industrial percussion, chimes, and sharp synths.',
    vibeCue: 'cold, steel-edged tension',
  },
  {
    term: 'organic',
    category: 'Texture & Tone',
    meaning: 'Natural wooden, acoustic, and human imperfections instead of quantized sterile synths.',
    vibeCue: 'hand-played, breathing room feel',
  },

  // ── Groove & Rhythm (18) ─────────────────────────────────────────────────
  {
    term: 'half-time',
    category: 'Groove & Rhythm',
    meaning: 'Snare hits land half as often, making a fast BPM feel slow, heavy, and head-nodding.',
    vibeCue: 'wide, syrupy, heavy head-nod',
  },
  {
    term: 'half-time trap bounce',
    category: 'Groove & Rhythm',
    meaning: 'Slow heavy snare drops paired with skittering hi-hats and elastic sub-bass glides.',
    vibeCue: 'modern, moody nocturnal bounce',
  },
  {
    term: 'swung groove',
    category: 'Groove & Rhythm',
    meaning: 'Off-beat notes lean slightly late in a loping shuffle instead of rigid robotic spacing.',
    vibeCue: 'loose, hip-swaying human pocket',
  },
  {
    term: 'syncopated',
    category: 'Groove & Rhythm',
    meaning: 'Accents hit unexpectedly between the main beats, pulling the ear forward playfully.',
    vibeCue: 'jumpy, funky, unpredictable twist',
  },
  {
    term: 'four-on-the-floor',
    category: 'Groove & Rhythm',
    meaning: 'A steady kick drum hitting every single beat (1-2-3-4) for instant dancefloor momentum.',
    vibeCue: 'hypnotic, relentless club pulse',
  },
  {
    term: 'driving',
    category: 'Groove & Rhythm',
    meaning: 'Relentless forward-pushing eighth-note bass or drums that refuse to sit still.',
    vibeCue: 'highway-at-night momentum',
  },
  {
    term: 'laid-back pocket',
    category: 'Groove & Rhythm',
    meaning: 'Instruments sit a fraction behind the strict grid for a relaxed, effortless head-bob.',
    vibeCue: 'unhurried, deeply locked chill',
  },
  {
    term: 'double-time',
    category: 'Groove & Rhythm',
    meaning: 'Doubling the rhythmic pace of drums or vocals to create sudden urgency and adrenaline.',
    vibeCue: 'racing, breathless burst of speed',
  },
  {
    term: 'shuffle',
    category: 'Groove & Rhythm',
    meaning: 'A rolling triplet bounce classic in blues, country, and soul that skips effortlessly forward.',
    vibeCue: 'rolling, barroom strut energy',
  },
  {
    term: 'backbeat',
    category: 'Groove & Rhythm',
    meaning: 'A crisp snare or clap slamming hard on beats 2 and 4 to anchor pop, rock, and soul.',
    vibeCue: 'familiar, chest-thumping snap',
  },
  {
    term: 'breakbeat',
    category: 'Groove & Rhythm',
    meaning: 'Chopped, funky syncopated drum loops built around unexpected snare ghosts and pauses.',
    vibeCue: 'raw, kinetic street-level pulse',
  },
  {
    term: 'boom-bap',
    category: 'Groove & Rhythm',
    meaning: 'Classic 90s hip-hop rhythm pairing a heavy punchy kick with a dry cracking snare.',
    vibeCue: 'nostalgic, head-nodding grit',
  },
  {
    term: 'waltz feel',
    category: 'Groove & Rhythm',
    meaning: 'A gentle ONE-two-three swaying pulse (3/4 or 6/8) that feels nostalgic and bittersweet.',
    vibeCue: 'slow-dance, spinning sway',
  },
  {
    term: 'rubato',
    category: 'Groove & Rhythm',
    meaning: 'Free-flowing elastic tempo that breathes with the singer instead of locking to a click.',
    vibeCue: 'fragile, cinematic stop-and-breathe',
  },
  {
    term: 'motorik beat',
    category: 'Groove & Rhythm',
    meaning: 'A trance-like, unwavering straight 4/4 drum pulse that glides smoothly forward for miles.',
    vibeCue: 'mesmerizing, endless-road cruise',
  },
  {
    term: 'off-beat skank',
    category: 'Groove & Rhythm',
    meaning: 'Short clipped guitar or key chops landing on the & counts, giving breezy island sway.',
    vibeCue: 'relaxed, sunlit bounce',
  },
  {
    term: 'ghost notes',
    category: 'Groove & Rhythm',
    meaning: 'Whisper-quiet snare taps tucked between loud hits that make drums sound alive and nimble.',
    vibeCue: 'silky, rolling drummer finesse',
  },
  {
    term: 'stuttering percussion',
    category: 'Groove & Rhythm',
    meaning: 'Chopped, glitchy drum repeats that briefly trip the beat for modern electronic tension.',
    vibeCue: 'jittery, wired, futuristic edge',
  },

  // ── Production & Mix (18) ────────────────────────────────────────────────
  {
    term: 'close-mic',
    category: 'Production & Mix',
    meaning: 'Recording inches from the microphone to capture breath, lip noise, and hyper-real detail.',
    vibeCue: 'intimate, right-in-your-ear feel',
  },
  {
    term: 'hall reverb',
    category: 'Production & Mix',
    meaning: 'Long, lush concert-hall echoes that make voices and snares bloom into epic space.',
    vibeCue: 'grand, cinematic, soaring echo',
  },
  {
    term: 'plate reverb',
    category: 'Production & Mix',
    meaning: 'A dense, smooth vintage shimmer echo that wraps vocals in classic retro sheen without mud.',
    vibeCue: 'silky, classic studio halo',
  },
  {
    term: 'spring reverb',
    category: 'Production & Mix',
    meaning: 'A twangy, metallic bouncy echo heard on surf guitars, dub snares, and indie rock rigs.',
    vibeCue: 'retro, dripping desert bounce',
  },
  {
    term: 'slapback delay',
    category: 'Production & Mix',
    meaning: 'One ultra-fast tight repeat behind a vocal or guitar for punchy 50s/rockabilly thickness.',
    vibeCue: 'snappy, vintage booth bounce',
  },
  {
    term: 'analog tape warmth',
    category: 'Production & Mix',
    meaning: 'Soft magnetic saturation that gently glues drums and smooths harsh digital treble edges.',
    vibeCue: 'nostalgic, rounded sunset sheen',
  },
  {
    term: 'wall of sound',
    category: 'Production & Mix',
    meaning: 'Dense stacked layers of instruments and echoes blended into one massive roaring wave.',
    vibeCue: 'overwhelming, euphoric full wash',
  },
  {
    term: 'sparse',
    category: 'Production & Mix',
    meaning: 'Stripping away clutter so only one or two instruments carry the song with tons of air.',
    vibeCue: 'lonely, exposed, maximum space',
  },
  {
    term: 'lo-fi crunch',
    category: 'Production & Mix',
    meaning: 'Intentional hiss, bit-crush, or muffled warmth that gives tracks dusty bedroom nostalgia.',
    vibeCue: 'cassette-tape, rainy-window grit',
  },
  {
    term: 'wide stereo',
    category: 'Production & Mix',
    meaning: 'Panning guitars, synths, and harmonies far left and right so the mix feels huge on headphones.',
    vibeCue: 'panoramic, wraparound immersion',
  },
  {
    term: 'sidechain pump',
    category: 'Production & Mix',
    meaning: 'Synths and bass briefly duck down every time the kick drum hits, creating a breathing pulse.',
    vibeCue: 'swelling, club-ready heartbeat',
  },
  {
    term: 'dry close-mic',
    category: 'Production & Mix',
    meaning: 'Zero cavernous echo paired with inches-away mic placement for stark, honest vulnerability.',
    vibeCue: 'whispered across a kitchen table',
  },
  {
    term: 'lush 90s hall reverb',
    category: 'Production & Mix',
    meaning: 'Big silky 1990s ballad tails blooming behind vocals and snares for nostalgic drama.',
    vibeCue: 'widescreen slow-jam glow',
  },
  {
    term: 'tape hiss',
    category: 'Production & Mix',
    meaning: 'A delicate blanket of analog static beneath quiet passages that feels unpolished and cozy.',
    vibeCue: 'midnight four-track nostalgia',
  },
  {
    term: 'sub-bass',
    category: 'Production & Mix',
    meaning: 'Deep low frequencies you feel in your chest more than hear clearly on tiny speakers.',
    vibeCue: 'heavy, vibrating night-drive weight',
  },
  {
    term: 'room tone',
    category: 'Production & Mix',
    meaning: 'Capturing the real natural bounce of drums and guitars in a physical wooden room.',
    vibeCue: 'live-band, sitting-in-the-room feel',
  },
  {
    term: 'stripped-back',
    category: 'Production & Mix',
    meaning: 'Raw acoustic or minimal arrangement with no glossy overdubs so lyrics stay front and center.',
    vibeCue: 'unplugged, bare-bones honesty',
  },
  {
    term: 'punchy compression',
    category: 'Production & Mix',
    meaning: 'Tight studio leveling that makes kick drums hit harder and keeps quiet vocals locked upfront.',
    vibeCue: 'tight, radio-ready impact',
  },
] as const

function normalizeGlossaryText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_/]+/g, ' ')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Finds the best matching local glossary entry for a tag/chip (exact, multi-word phrase, or stem overlap).
 */
export function findGlossaryEntry(rawTerm: string): GlossaryEntry | null {
  const query = normalizeGlossaryText(rawTerm)
  if (!query) return null

  // 1. Exact normalized match
  const exact = MUSIC_GLOSSARY.find((e) => normalizeGlossaryText(e.term) === query)
  if (exact) return exact

  // 2. Multi-word phrase containment (e.g. "half-time trap bounce" or "close-mic vocal")
  const phraseMatches = MUSIC_GLOSSARY.filter((e) => {
    const t = normalizeGlossaryText(e.term)
    return t.includes(' ') && (query.includes(t) || (query.length >= 6 && t.includes(query)))
  }).sort((a, b) => b.term.length - a.term.length)
  if (phraseMatches.length > 0) return phraseMatches[0]

  // 3. Token overlap (handles reordered/stemmed descriptors like "warm analog tape" -> "analog tape warmth")
  const qTokens = query.split(/[\s-]+/).filter((t) => t.length >= 4)
  if (qTokens.length > 0) {
    let best: { entry: GlossaryEntry; score: number } | null = null
    for (const entry of MUSIC_GLOSSARY) {
      const eNorm = normalizeGlossaryText(entry.term)
      const eTokens = eNorm.split(/[\s-]+/).filter((t) => t.length >= 4)
      let hits = 0
      for (const qt of qTokens) {
        if (eTokens.some((et) => et === qt || et.startsWith(qt) || qt.startsWith(et))) {
          hits++
        }
      }
      if (hits >= 2 && (!best || hits > best.score || (hits === best.score && entry.term.length > best.entry.term.length))) {
        best = { entry, score: hits }
      }
    }
    if (best) return best.entry
  }

  // 4. Single-word containment fallback (prefer longest matching term)
  const contained = MUSIC_GLOSSARY.filter((e) => {
    const t = normalizeGlossaryText(e.term)
    return t.length >= 3 && (query.includes(t) || (query.length >= 4 && t.includes(query)))
  }).sort((a, b) => b.term.length - a.term.length)
  if (contained.length > 0) return contained[0]

  return null
}

/**
 * Filters glossary entries by search text and optional category.
 */
export function searchGlossary(
  query: string,
  category?: GlossaryCategory | 'All',
): GlossaryEntry[] {
  const q = query.trim().toLowerCase()
  return MUSIC_GLOSSARY.filter((entry) => {
    if (category && category !== 'All' && entry.category !== category) return false
    if (!q) return true
    return (
      entry.term.toLowerCase().includes(q) ||
      entry.meaning.toLowerCase().includes(q) ||
      entry.vibeCue.toLowerCase().includes(q) ||
      entry.category.toLowerCase().includes(q)
    )
  })
}

/**
 * Appends a glossary term cleanly into a comma-separated Suno Style field without duplicating.
 */
export function appendStyleTerm(current: string, term: string): string {
  const cleanTerm = term.trim()
  if (!cleanTerm) return current
  const trimmedCurrent = current.trim().replace(/,+\s*$/, '')
  if (!trimmedCurrent) return cleanTerm
  const existing = trimmedCurrent
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
  if (existing.includes(cleanTerm.toLowerCase())) return current
  return `${trimmedCurrent}, ${cleanTerm}`
}
