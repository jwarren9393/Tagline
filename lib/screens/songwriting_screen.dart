import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/songwriting_draft.dart';
import '../providers/generation_provider.dart';
import '../services/metronome_service.dart';
import '../services/songwriting_helpers.dart';
import '../services/syllable_analyzer.dart';
import '../services/voice_memo_service.dart';
import '../theme/app_theme.dart';
import '../widgets/boneyard_sheet.dart';
import '../widgets/metronome_bar.dart';
import '../widgets/rhyme_drawer_sheet.dart';
import '../widgets/voice_memo_panel.dart';

class SongwritingScreen extends StatefulWidget {
  const SongwritingScreen({super.key});

  @override
  State<SongwritingScreen> createState() => _SongwritingScreenState();
}

class _SongwritingScreenState extends State<SongwritingScreen> {
  late final TextEditingController _titleCtrl;
  late final TextEditingController _genreMoodCtrl;
  late final TextEditingController _lyricsCtrl;
  late final FocusNode _lyricsFocus;
  late final MetronomeController _metronome;
  late final VoiceMemoService _memoService;

  String? _boundDraftId;
  int _boundToken = -1;
  bool _showFlowLines = false;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController();
    _genreMoodCtrl = TextEditingController();
    _lyricsCtrl = TextEditingController();
    _lyricsFocus = FocusNode();
    _memoService = VoiceMemoService();
    _metronome = MetronomeController(
      onTempoChanged: (bpm, beats) {
        if (!mounted) return;
        context.read<GenerationProvider>().updateActiveDraft(
              bpm: bpm,
              beatsPerBar: beats,
            );
      },
    );
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _genreMoodCtrl.dispose();
    _lyricsCtrl.dispose();
    _lyricsFocus.dispose();
    _metronome.dispose();
    _memoService.dispose();
    super.dispose();
  }

  void _syncFromDraft(SongwritingDraft draft, int token) {
    if (_boundDraftId == draft.id && _boundToken == token) return;
    _boundDraftId = draft.id;
    _boundToken = token;
    _titleCtrl.text = draft.title;
    _genreMoodCtrl.text = draft.targetGenreOrMood;
    _lyricsCtrl.text = draft.lyrics;
    _metronome.syncFromDraft(bpm: draft.bpm, beatsPerBar: draft.beatsPerBar);
  }

  @override
  Widget build(BuildContext context) {
    final gen = context.watch<GenerationProvider>();
    final draft = gen.activeDraft;
    if (draft == null) {
      return const Center(child: CircularProgressIndicator());
    }
    _syncFromDraft(draft, gen.draftEditToken);

    final lineAnalysis = SyllableAnalyzer.analyzeLines(_lyricsCtrl.text);
    final outlierCount =
        lineAnalysis.values.where((e) => e.isOutlier).length;
    final hasBoneyard = draft.boneyardNotes.trim().isNotEmpty;
    final memoCount = draft.voiceMemoPaths.length;

    return GestureDetector(
      onTap: () => FocusScope.of(context).unfocus(),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 880),
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Top Drafts + Tools + Send-to bar
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    ActionChip(
                      avatar: const Icon(
                        Icons.library_books_outlined,
                        size: 16,
                        color: AppColors.amber,
                      ),
                      label: Text(
                        draft.displayTitle,
                        overflow: TextOverflow.ellipsis,
                      ),
                      onPressed: () => _openDraftsSheet(context, gen),
                    ),
                    ActionChip(
                      avatar: Icon(
                        Icons.inventory_2_outlined,
                        size: 16,
                        color: hasBoneyard
                            ? AppColors.amber
                            : AppColors.textMuted,
                      ),
                      label: Text(hasBoneyard ? 'Boneyard •' : 'Boneyard'),
                      onPressed: () => _openBoneyard(context, gen, draft),
                    ),
                    ActionChip(
                      avatar: Icon(
                        Icons.mic_none_rounded,
                        size: 16,
                        color: memoCount > 0
                            ? AppColors.mint
                            : AppColors.textMuted,
                      ),
                      label: Text(
                        memoCount > 0 ? 'Memos ($memoCount)' : 'Memos',
                      ),
                      onPressed: () => _openVoiceMemos(context, gen, draft),
                    ),
                    ActionChip(
                      avatar: const Icon(
                        Icons.auto_fix_high,
                        size: 16,
                        color: AppColors.amber,
                      ),
                      label: const Text('Rhymes'),
                      onPressed: () => _openRhymeDrawer(context, gen),
                    ),
                  ],
                ),
                const SizedBox(height: 10),

                // Pinned Metronome & Tap Tempo bar
                MetronomeBar(controller: _metronome),
                const SizedBox(height: 12),

                // Title & Target Genre/Mood
                LayoutBuilder(
                  builder: (context, constraints) {
                    final wide = constraints.maxWidth >= 560;
                    final titleField = TextField(
                      controller: _titleCtrl,
                      onChanged: (v) => gen.updateActiveDraft(title: v),
                      decoration: const InputDecoration(
                        labelText: 'Working title',
                        hintText: 'Optional song title',
                        isDense: true,
                      ),
                    );
                    final vibeField = TextField(
                      controller: _genreMoodCtrl,
                      onChanged: (v) =>
                          gen.updateActiveDraft(targetGenreOrMood: v),
                      decoration: const InputDecoration(
                        labelText: 'Target genre / mood',
                        hintText: 'e.g. Indie folk, wistful, warm acoustic',
                        isDense: true,
                      ),
                    );
                    if (wide) {
                      return Row(
                        children: [
                          Expanded(child: titleField),
                          const SizedBox(width: 10),
                          Expanded(child: vibeField),
                        ],
                      );
                    }
                    return Column(
                      children: [
                        titleField,
                        const SizedBox(height: 10),
                        vibeField,
                      ],
                    );
                  },
                ),
                const SizedBox(height: 12),

                // One-tap [Tag] bar
                SizedBox(
                  height: 36,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: sunoQuickTags.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 6),
                    itemBuilder: (context, i) {
                      final tag = sunoQuickTags[i];
                      return ActionChip(
                        label: Text(
                          tag == '()' ? '(ad-lib)' : tag,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.amber,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        backgroundColor: AppColors.inkSoft,
                        side: const BorderSide(color: AppColors.line),
                        padding: const EdgeInsets.symmetric(horizontal: 6),
                        materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        onPressed: () {
                          final next = insertStructureTag(_lyricsCtrl.value, tag);
                          _lyricsCtrl.value = next;
                          gen.updateActiveDraft(lyrics: next.text);
                          _lyricsFocus.requestFocus();
                        },
                      );
                    },
                  ),
                ),
                const SizedBox(height: 10),

                // Flow check & Editor mode toggle row
                Row(
                  children: [
                    Icon(
                      outlierCount > 0
                          ? Icons.graphic_eq
                          : Icons.check_circle_outline,
                      size: 15,
                      color: outlierCount > 0
                          ? AppColors.amber
                          : AppColors.mint,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        _lyricsCtrl.text.trim().isEmpty
                            ? 'Tap a tag above and start writing'
                            : (outlierCount > 0
                                ? '$outlierCount line${outlierCount == 1 ? '' : 's'} with uneven syllable flow'
                                : 'Syllable flow looks even across sections'),
                        style: TextStyle(
                          fontSize: 12,
                          color: outlierCount > 0
                              ? AppColors.amber
                              : AppColors.textMuted,
                        ),
                      ),
                    ),
                    TextButton.icon(
                      onPressed: () =>
                          setState(() => _showFlowLines = !_showFlowLines),
                      icon: Icon(
                        _showFlowLines
                            ? Icons.edit_note
                            : Icons.format_list_numbered,
                        size: 17,
                      ),
                      label: Text(_showFlowLines ? 'Write' : 'Flow check'),
                    ),
                  ],
                ),
                const SizedBox(height: 6),

                // Lyrics editor or inline Flow Check view
                if (!_showFlowLines)
                  TextField(
                    controller: _lyricsCtrl,
                    focusNode: _lyricsFocus,
                    maxLines: null,
                    minLines: 12,
                    style: const TextStyle(fontSize: 15, height: 1.5),
                    onChanged: (v) {
                      gen.updateActiveDraft(lyrics: v);
                      setState(() {});
                    },
                    decoration: const InputDecoration(
                      hintText:
                          '[Verse 1]\nWrite your lines here...\n\n[Chorus]\n...',
                      alignLabelWithHint: true,
                    ),
                  )
                else
                  _FlowLinesView(
                    lyrics: _lyricsCtrl.text,
                    lineAnalysis: lineAnalysis,
                    onTapLine: () {
                      setState(() => _showFlowLines = false);
                      _lyricsFocus.requestFocus();
                    },
                    onTapWord: (word) =>
                        _openRhymeDrawer(context, gen, explicitWord: word),
                  ),

                const SizedBox(height: 16),

                // Send To... handoff bar with BPM carry-over
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: AppColors.inkElevated,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.line),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          const Icon(
                            Icons.send_rounded,
                            size: 16,
                            color: AppColors.mint,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'Send to Tagline Pipeline (${draft.bpm} BPM carried over)',
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 10,
                        runSpacing: 8,
                        children: [
                          FilledButton.icon(
                            onPressed: _lyricsCtrl.text.trim().length < 40
                                ? null
                                : () {
                                    _metronome.stop();
                                    gen.sendDraftToRescue(
                                      gen.activeDraft ?? draft,
                                    );
                                  },
                            icon: const Icon(Icons.healing_outlined, size: 18),
                            label: const Text('Send to Lyric Rescue'),
                          ),
                          OutlinedButton.icon(
                            onPressed: _lyricsCtrl.text.trim().length < 8
                                ? null
                                : () {
                                    _metronome.stop();
                                    gen.sendDraftToNewSong(
                                      gen.activeDraft ?? draft,
                                    );
                                  },
                            icon: const Icon(Icons.auto_awesome, size: 18),
                            label: const Text('Send to New Song'),
                          ),
                        ],
                      ),
                      if (_lyricsCtrl.text.trim().length < 40)
                        const Padding(
                          padding: EdgeInsets.only(top: 6),
                          child: Text(
                            'Write at least 40 characters for Lyric Rescue (8+ for New Song).',
                            style: TextStyle(
                              fontSize: 11,
                              color: AppColors.textMuted,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _openRhymeDrawer(
    BuildContext context,
    GenerationProvider gen, {
    String? explicitWord,
  }) {
    final extracted = explicitWord != null
        ? null
        : extractWordAtSelection(_lyricsCtrl.text, _lyricsCtrl.selection);
    final initialWord = explicitWord ?? extracted?.word ?? '';

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.inkElevated,
      builder: (_) => RhymeDrawerSheet(
        initialWord: initialWord,
        hasSelectionRange: extracted != null,
        onPickWord: (picked) {
          if (extracted != null) {
            final next = replaceWordRange(
              _lyricsCtrl.value,
              extracted.start,
              extracted.end,
              picked,
            );
            _lyricsCtrl.value = next;
            gen.updateActiveDraft(lyrics: next.text);
          } else {
            final sel = _lyricsCtrl.selection;
            final pos = sel.isValid
                ? sel.baseOffset.clamp(0, _lyricsCtrl.text.length)
                : _lyricsCtrl.text.length;
            final before = _lyricsCtrl.text.substring(0, pos);
            final space = before.isNotEmpty &&
                    !before.endsWith(' ') &&
                    !before.endsWith('\n')
                ? ' '
                : '';
            final next = replaceWordRange(
              _lyricsCtrl.value,
              pos,
              pos,
              '$space$picked',
            );
            _lyricsCtrl.value = next;
            gen.updateActiveDraft(lyrics: next.text);
          }
          setState(() {});
        },
      ),
    );
  }

  void _openBoneyard(
    BuildContext context,
    GenerationProvider gen,
    SongwritingDraft draft,
  ) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.inkElevated,
      builder: (_) => BoneyardSheet(
        initialNotes: draft.boneyardNotes,
        onChanged: (notes) => gen.updateActiveDraft(boneyardNotes: notes),
        onSendLineToDraft: (line) {
          final current = _lyricsCtrl.text.trimRight();
          final updated = current.isEmpty ? line : '$current\n$line';
          _lyricsCtrl.text = updated;
          _lyricsCtrl.selection = TextSelection.collapsed(
            offset: updated.length,
          );
          gen.updateActiveDraft(lyrics: updated);
          setState(() {});
        },
      ),
    );
  }

  void _openVoiceMemos(
    BuildContext context,
    GenerationProvider gen,
    SongwritingDraft draft,
  ) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.inkElevated,
      builder: (_) => VoiceMemoPanel(
        draftId: draft.id,
        memoPaths: gen.activeDraft?.voiceMemoPaths ?? draft.voiceMemoPaths,
        service: _memoService,
        onMemoAdded: (path) {
          final current = gen.activeDraft?.voiceMemoPaths ?? draft.voiceMemoPaths;
          gen.updateActiveDraft(
            voiceMemoPaths: [...current, path],
            immediateSave: true,
          );
        },
        onMemoDeleted: (path) {
          final current = gen.activeDraft?.voiceMemoPaths ?? draft.voiceMemoPaths;
          gen.updateActiveDraft(
            voiceMemoPaths: current.where((p) => p != path).toList(),
            immediateSave: true,
          );
        },
      ),
    );
  }

  void _openDraftsSheet(BuildContext context, GenerationProvider gen) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.inkElevated,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          final drafts = gen.songwritingDrafts;
          final activeId = gen.activeDraft?.id;
          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.sizeOf(context).height * 0.7,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Icon(
                          Icons.library_books_outlined,
                          color: AppColors.amber,
                          size: 20,
                        ),
                        const SizedBox(width: 8),
                        const Expanded(
                          child: Text(
                            'Songwriting Drafts',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        FilledButton.icon(
                          onPressed: () async {
                            await gen.createSongwritingDraft();
                            if (ctx.mounted) Navigator.of(ctx).pop();
                          },
                          icon: const Icon(Icons.add, size: 18),
                          label: const Text('New draft'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Flexible(
                      child: ListView.separated(
                        shrinkWrap: true,
                        itemCount: drafts.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 6),
                        itemBuilder: (_, i) {
                          final d = drafts[i];
                          final selected = d.id == activeId;
                          return Container(
                            decoration: BoxDecoration(
                              color: selected
                                  ? AppColors.inkSoft
                                  : AppColors.ink,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                color: selected
                                    ? AppColors.amber
                                    : AppColors.line,
                              ),
                            ),
                            child: ListTile(
                              dense: true,
                              title: Text(
                                d.displayTitle,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              subtitle: Text(
                                '${d.bpm} BPM · ${d.lyrics.trim().isEmpty ? 'Empty' : '${d.lyrics.trim().split('\n').length} lines'}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textMuted,
                                ),
                              ),
                              onTap: () {
                                gen.selectSongwritingDraft(d.id);
                                Navigator.of(ctx).pop();
                              },
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  IconButton(
                                    tooltip: 'Rename',
                                    icon: const Icon(
                                      Icons.edit_outlined,
                                      size: 18,
                                    ),
                                    onPressed: () async {
                                      final renamed =
                                          await _promptRename(ctx, d.title);
                                      if (renamed != null) {
                                        await gen.renameSongwritingDraft(
                                          d.id,
                                          renamed,
                                        );
                                        setSheetState(() {});
                                      }
                                    },
                                  ),
                                  IconButton(
                                    tooltip: 'Delete',
                                    icon: const Icon(
                                      Icons.delete_outline,
                                      size: 18,
                                      color: AppColors.danger,
                                    ),
                                    onPressed: () async {
                                      await gen.deleteSongwritingDraft(d.id);
                                      setSheetState(() {});
                                    },
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  Future<String?> _promptRename(BuildContext context, String current) async {
    final ctrl = TextEditingController(text: current);
    final res = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Rename draft'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Draft title'),
          onSubmitted: (v) => Navigator.of(ctx).pop(v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(ctrl.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    return res;
  }
}

class _FlowLinesView extends StatelessWidget {
  const _FlowLinesView({
    required this.lyrics,
    required this.lineAnalysis,
    required this.onTapLine,
    required this.onTapWord,
  });

  final String lyrics;
  final Map<int, ({int syllables, bool isOutlier})> lineAnalysis;
  final VoidCallback onTapLine;
  final ValueChanged<String> onTapWord;

  @override
  Widget build(BuildContext context) {
    final lines = lyrics.split('\n');
    if (lyrics.trim().isEmpty) {
      return InkWell(
        onTap: onTapLine,
        child: Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            color: AppColors.inkSoft,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.line),
          ),
          child: const Text(
            'Nothing written yet. Tap to switch back to Write mode.',
            style: TextStyle(color: AppColors.textMuted),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.inkSoft,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < lines.length; i++)
            _buildRow(lines[i], lineAnalysis[i]),
        ],
      ),
    );
  }

  Widget _buildRow(
    String rawLine,
    ({int syllables, bool isOutlier})? info,
  ) {
    final trimmed = rawLine.trim();
    if (trimmed.isEmpty) {
      return const SizedBox(height: 8);
    }
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      return Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 4),
        child: Text(
          trimmed,
          style: const TextStyle(
            color: AppColors.amber,
            fontWeight: FontWeight.w700,
            fontSize: 13,
          ),
        ),
      );
    }

    final words = trimmed.split(RegExp(r'\s+'));
    final isOutlier = info?.isOutlier ?? false;
    final syl = info?.syllables ?? 0;

    return Container(
      margin: const EdgeInsets.only(bottom: 4),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      decoration: BoxDecoration(
        color: isOutlier
            ? AppColors.amber.withValues(alpha: 0.12)
            : Colors.transparent,
        borderRadius: BorderRadius.circular(8),
        border: isOutlier
            ? Border.all(color: AppColors.amber.withValues(alpha: 0.45))
            : null,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 48,
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
            decoration: BoxDecoration(
              color: isOutlier
                  ? AppColors.amber.withValues(alpha: 0.22)
                  : AppColors.inkElevated,
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              '$syl syl',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: isOutlier ? AppColors.amber : AppColors.textMuted,
              ),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Wrap(
              spacing: 4,
              runSpacing: 2,
              children: words
                  .map(
                    (w) => InkWell(
                      onTap: () => onTapWord(
                        w.replaceAll(RegExp(r"[^a-zA-Z']"), ''),
                      ),
                      child: Text(
                        w,
                        style: const TextStyle(fontSize: 14, height: 1.4),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          InkWell(
            onTap: onTapLine,
            child: const Padding(
              padding: EdgeInsets.only(left: 6, top: 2),
              child: Icon(
                Icons.edit_outlined,
                size: 14,
                color: AppColors.textMuted,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
