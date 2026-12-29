import { useEffect, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { getVoiceRegisterOption } from '@/data/voiceRegisters'
import { db } from '@/db/taglineDb'
import type { VibeProfile, VoiceRegister } from '@/types/tagline'

interface VibeVaultSheetProps {
  open: boolean
  onClose: () => void
  onSelect: (vibe: VibeProfile) => void
  currentSeed?: {
    styleSeed?: string
    excludeSeed?: string
    genreId?: string | null
    moods?: string[]
    voiceRegister?: VoiceRegister
  }
}

export function VibeVaultSheet({
  open,
  onClose,
  onSelect,
  currentSeed,
}: VibeVaultSheetProps) {
  const [vibes, setVibes] = useState<VibeProfile[]>([])
  const [name, setName] = useState('')
  const [styleSeed, setStyleSeed] = useState('')
  const [excludeSeed, setExcludeSeed] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    if (!open) return
    let active = true
    void (async () => {
      const rows = await db.vibeVault.orderBy('updatedAt').reverse().toArray()
      if (!active) return
      setVibes(rows)
      setStyleSeed(currentSeed?.styleSeed ?? '')
      setExcludeSeed(currentSeed?.excludeSeed ?? '')
      setAdding(false)
      setName('')
    })()
    return () => {
      active = false
    }
  }, [open, currentSeed?.styleSeed, currentSeed?.excludeSeed])

  if (!open) return null

  const handleSaveNew = async (): Promise<void> => {
    const trimmedName = name.trim()
    if (!trimmedName) return
    const now = new Date().toISOString()
    const profile: VibeProfile = {
      id: `vibe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      styleSeed: styleSeed.trim() || undefined,
      excludeSeed: excludeSeed.trim() || undefined,
      genreId: currentSeed?.genreId ?? null,
      moods: currentSeed?.moods ?? [],
      ...(currentSeed?.voiceRegister && currentSeed.voiceRegister !== 'auto'
        ? { voiceRegister: currentSeed.voiceRegister }
        : {}),
      createdAt: now,
      updatedAt: now,
    }
    await db.vibeVault.put(profile)
    setVibes((prev) => [profile, ...prev])
    setName('')
    setAdding(false)
  }

  const handleDelete = async (id: string): Promise<void> => {
    await db.vibeVault.delete(id)
    setVibes((prev) => prev.filter((v) => v.id !== id))
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vibe Vault"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated p-4 sm:p-5 max-h-[85dvh] flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-text">Vibe Vault</h2>
            <p className="text-xs text-text-muted">Saved style presets stored locally.</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="studio-btn-outline text-xs py-1.5 px-2.5"
            >
              <Plus className="h-3.5 w-3.5 text-amber" />
              Save current
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Vibe Vault"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {adding && (
          <div className="rounded-xl border border-line bg-ink-soft p-3 space-y-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Preset name (e.g., Late-night acoustic)"
              aria-label="Vibe name"
              className="studio-input text-xs"
            />
            <input
              type="text"
              value={styleSeed}
              onChange={(e) => setStyleSeed(e.target.value)}
              placeholder="Reference vibes / style seed"
              aria-label="Vibe style seed"
              className="studio-input text-xs"
            />
            <input
              type="text"
              value={excludeSeed}
              onChange={(e) => setExcludeSeed(e.target.value)}
              placeholder="Exclude styles (optional)"
              aria-label="Vibe exclude seed"
              className="studio-input text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="studio-btn-outline text-xs py-1.5 px-3"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!name.trim()}
                onClick={() => void handleSaveNew()}
                className="studio-btn-primary text-xs py-1.5 px-3"
              >
                Save vibe
              </button>
            </div>
          </div>
        )}

        <div className="overflow-y-auto space-y-2 pr-0.5">
          {vibes.length === 0 ? (
            <p className="rounded-xl border border-line bg-ink-soft p-4 text-center text-xs text-text-muted">
              No saved vibes yet. Save a style from New Song or the Session tab.
            </p>
          ) : (
            vibes.map((v) => (
              <div
                key={v.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-line bg-ink-soft p-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(v)
                    onClose()
                  }}
                  className="text-left flex-1 min-w-0 cursor-pointer group"
                >
                  <div className="text-sm font-medium text-text group-hover:text-amber transition-colors truncate">
                    {v.name}
                  </div>
                  {v.styleSeed && (
                    <p className="text-[11px] text-text-muted line-clamp-2 mt-0.5">
                      {v.styleSeed}
                    </p>
                  )}
                  {(v.moods?.length ?? 0) > 0 && (
                    <p className="text-[10px] text-mint mt-1">
                      Moods: {v.moods?.join(', ')}
                    </p>
                  )}
                  {v.voiceRegister && v.voiceRegister !== 'auto' && (
                    <p className="text-[10px] text-amber mt-0.5">
                      Voice: {getVoiceRegisterOption(v.voiceRegister).label}
                    </p>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${v.name}`}
                  onClick={() => void handleDelete(v.id)}
                  className="p-1.5 text-text-muted hover:text-danger transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
