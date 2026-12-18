import 'package:flutter/material.dart';

import '../models/generation_result.dart';
import '../providers/generation_provider.dart';
import '../services/cliche_detector.dart';
import '../services/line_lock_service.dart';
import '../services/suno_limits.dart';
import '../services/syllable_analyzer.dart';
import '../theme/app_theme.dart';
import 'copy_button.dart';
import 'lyric_diff_view.dart';

enum _LyricsViewMode { edit, lines, compare }

class LyricsEditorPanel extends StatefulWidget {
  const LyricsEditorPanel({
    super.key,
    required this.gen,
    required this.footer,
  });

  final GenerationProvider gen;
  final Widget footer;

  @override
  State<LyricsEditorPanel> createState() => _LyricsEditorPanelState();
}

class _LyricsEditorPanelState extends State<LyricsEditorPanel> {
  late final TextEditingController _controller;
  late final FocusNode _focus;
  _LyricsViewMode _mode = _LyricsViewMode.edit;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.gen.result?.lyrics ?? '');
    _focus = FocusNode();
  }

  @override
  void didUpdateWidget(covariant LyricsEditorPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    final latest = widget.gen.result?.lyrics ?? '';
    if (latest != _controller.text && !_focus.hasFocus) {
      _controller.text = latest;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _jumpToLineOrTerm(String query) {
    setState(() => _mode = _LyricsViewMode.edit);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final text = _controller.text;
      final idx = text.toLowerCase().indexOf(query.toLowerCase());
      _focus.requestFocus();
      if (idx >= 0) {
        _controller.selection = TextSelection(
          baseOffset: idx,
          extentOffset: idx + query.length,
        );
      }
    });
  }

  List<CompareSourceOption> _buildCompareSources() {
    final gen = widget.gen;
    final result = gen.result;
    final sources = <CompareSourceOption>[];

    if (gen.idea.isRescue &&
        (gen.idea.rescue?.lyrics.trim().isNotEmpty ?? false)) {
      sources.add(
        CompareSourceOption(
          id: 'rescue_input',
          label: 'Original Input',
          lyrics: gen.idea.rescue!.lyrics.trim(),
        ),
      );
    }
    if (gen.versions.isNotEmpty) {
      sources.add(
        CompareSourceOption(
          id: 'initial_version',
          label: gen.versions.first.label,
          lyrics: gen.versions.first.lyrics,
        ),
      );
    }
    if (gen.canUndo) {
      final prev = gen.versions[gen.currentVersionIndex - 1];
      if (!sources.any((s) => s.lyrics == prev.lyrics)) {
        sources.add(
          CompareSourceOption(
            id: 'prev_version',
            label: 'Previous (${prev.label})',
            lyrics: prev.lyrics,
          ),
        );
      }
    }
    if (result != null) {
      final abA = result.passArtifacts['ab_a'];
      if (abA != null && abA.trim().isNotEmpty) {
        sources.add(
          CompareSourceOption(
            id: 'ab_a',
            label: 'A/B Variant A',
            lyrics: abA,
          ),
        );
      }
      final abB = result.passArtifacts['ab_b'];
      if (abB != null && abB.trim().isNotEmpty) {
        sources.add(
          CompareSourceOption(
            id: 'ab_b',
            label: 'A/B Variant B',
            lyrics: abB,
          ),
        );
      }
    }
    return sources;
  }

  @override
  Widget build(BuildContext context) {
    final gen = widget.gen;
    final result = gen.result!;
    final lyrics = result.lyrics;
    final gauge = SunoLimits.evaluateLyrics(lyrics);
    final clicheHits = ClicheDetector.scan(lyrics);
    final lockCount = gen.lockedLines.length;

    return Container(
      decoration: BoxDecoration(
        color: AppColors.inkElevated,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 12, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            result.title.isEmpty ? 'Lyrics' : result.title,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const Text(
                            'Paste into Suno Lyrics · structure tags on their own lines',
                            style: TextStyle(
                              color: AppColors.textMuted,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    _CharGaugeBadge(gauge: gauge),
                    const SizedBox(width: 8),
                    CopyButton(label: 'Copy', text: lyrics),
                  ],
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    SegmentedButton<_LyricsViewMode>(
                      showSelectedIcon: false,
                      style: ButtonStyle(
                        visualDensity: VisualDensity.compact,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      segments: const [
                        ButtonSegment(
                          value: _LyricsViewMode.edit,
                          icon: Icon(Icons.edit_outlined, size: 15),
                          label: Text('Edit'),
                        ),
                        ButtonSegment(
                          value: _LyricsViewMode.lines,
                          icon: Icon(Icons.tune, size: 15),
                          label: Text('Lines & Locks'),
                        ),
                        ButtonSegment(
                          value: _LyricsViewMode.compare,
                          icon: Icon(Icons.compare_arrows, size: 15),
                          label: Text('Compare'),
                        ),
                      ],
                      selected: {_mode},
                      onSelectionChanged: (sel) {
                        setState(() => _mode = sel.first);
                      },
                    ),
                    IconButton(
                      tooltip: 'Undo version',
                      onPressed:
                          gen.busy || !gen.canUndo ? null : gen.undoVersion,
                      icon: const Icon(Icons.undo_rounded, size: 19),
                      visualDensity: VisualDensity.compact,
                    ),
                    IconButton(
                      tooltip: 'Redo version',
                      onPressed:
                          gen.busy || !gen.canRedo ? null : gen.redoVersion,
                      icon: const Icon(Icons.redo_rounded, size: 19),
                      visualDensity: VisualDensity.compact,
                    ),
                    OutlinedButton.icon(
                      onPressed: gen.versions.isEmpty
                          ? null
                          : () => _showVersionsSheet(context),
                      icon: const Icon(Icons.history_rounded, size: 16),
                      label: Text(
                        gen.versions.isEmpty
                            ? 'Versions'
                            : 'v${gen.currentVersionIndex + 1}/${gen.versions.length}',
                      ),
                      style: OutlinedButton.styleFrom(
                        visualDensity: VisualDensity.compact,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 8,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          if (_mode != _LyricsViewMode.compare &&
              (lockCount > 0 || clicheHits.isNotEmpty)) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (lockCount > 0)
                    Chip(
                      avatar: const Icon(
                        Icons.lock,
                        size: 14,
                        color: AppColors.amber,
                      ),
                      label: Text(
                        '$lockCount locked',
                        style: const TextStyle(fontSize: 12),
                      ),
                      deleteIcon: const Icon(Icons.close, size: 14),
                      onDeleted: gen.clearLockedLines,
                      visualDensity: VisualDensity.compact,
                    ),
                  for (final hit in clicheHits.take(4))
                    ActionChip(
                      avatar: const Icon(
                        Icons.warning_amber_rounded,
                        size: 14,
                        color: AppColors.amber,
                      ),
                      label: Text(
                        '“${hit.term}” · ${hit.familyLabel}',
                        style: const TextStyle(fontSize: 11.5),
                      ),
                      visualDensity: VisualDensity.compact,
                      onPressed: () => _jumpToLineOrTerm(hit.term),
                    ),
                  if (clicheHits.length > 4)
                    Text(
                      '+${clicheHits.length - 4} more clichés',
                      style: const TextStyle(
                        color: AppColors.amber,
                        fontSize: 11.5,
                      ),
                    ),
                ],
              ),
            ),
          ],
          Padding(
            padding: const EdgeInsets.all(12),
            child: switch (_mode) {
              _LyricsViewMode.edit => TextField(
                  controller: _controller,
                  focusNode: _focus,
                  onChanged: gen.setLyricsLocally,
                  maxLines: null,
                  minLines: 8,
                  keyboardType: TextInputType.multiline,
                  textInputAction: TextInputAction.newline,
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 13.5,
                    height: 1.45,
                    color: AppColors.text,
                  ),
                  decoration: const InputDecoration(
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    filled: false,
                    contentPadding: EdgeInsets.zero,
                  ),
                ),
              _LyricsViewMode.lines => _LineCraftList(
                  lyrics: lyrics,
                  gen: gen,
                  clicheHits: clicheHits,
                  onTapLine: _jumpToLineOrTerm,
                ),
              _LyricsViewMode.compare => LyricDiffView(
                  sources: _buildCompareSources(),
                  currentLyrics: lyrics,
                  onRevertSection: (reverted) {
                    gen.setLyricsLocally(reverted);
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Section reverted')),
                    );
                  },
                ),
            },
          ),
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.all(12),
            child: widget.footer,
          ),
        ],
      ),
    );
  }

  void _showVersionsSheet(BuildContext context) {
    final gen = widget.gen;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.inkElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (sheetCtx) {
        final reversed = gen.versions.reversed.toList();
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Text(
                      'Version History (${gen.versions.length})',
                      style: Theme.of(sheetCtx).textTheme.titleMedium,
                    ),
                    const Spacer(),
                    IconButton(
                      onPressed: () => Navigator.pop(sheetCtx),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Flexible(
                  child: ListView.separated(
                    shrinkWrap: true,
                    itemCount: reversed.length,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (_, idx) {
                      final v = reversed[idx];
                      final isActive = v.id == gen.currentVersionId;
                      final localTime = v.createdAt.toLocal();
                      final hh = localTime.hour.toString().padLeft(2, '0');
                      final mm = localTime.minute.toString().padLeft(2, '0');
                      return ListTile(
                        dense: true,
                        leading: Icon(
                          isActive
                              ? Icons.radio_button_checked
                              : Icons.history_rounded,
                          color:
                              isActive ? AppColors.amber : AppColors.textMuted,
                          size: 20,
                        ),
                        title: Text(
                          v.label,
                          style: TextStyle(
                            fontWeight:
                                isActive ? FontWeight.w600 : FontWeight.normal,
                            color: isActive ? AppColors.amber : AppColors.text,
                          ),
                        ),
                        subtitle: Text(
                          '$hh:$mm · ${v.lyrics.split('\n').where((l) => l.trim().isNotEmpty).length} lines',
                          style: const TextStyle(
                            color: AppColors.textMuted,
                            fontSize: 12,
                          ),
                        ),
                        trailing: isActive
                            ? const Text(
                                'Active',
                                style: TextStyle(
                                  color: AppColors.amber,
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                ),
                              )
                            : TextButton(
                                onPressed: () {
                                  gen.restoreVersion(v.id);
                                  Navigator.pop(sheetCtx);
                                },
                                child: const Text('Restore'),
                              ),
                        onTap: isActive
                            ? null
                            : () {
                                gen.restoreVersion(v.id);
                                Navigator.pop(sheetCtx);
                              },
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _LineCraftList extends StatelessWidget {
  const _LineCraftList({
    required this.lyrics,
    required this.gen,
    required this.clicheHits,
    required this.onTapLine,
  });

  final String lyrics;
  final GenerationProvider gen;
  final List<ClicheHit> clicheHits;
  final ValueChanged<String> onTapLine;

  @override
  Widget build(BuildContext context) {
    final parsed = LineLockService.parseLines(lyrics);
    final metrics = SyllableAnalyzer.analyzeLines(lyrics);
    final hitsByLine = <int, List<ClicheHit>>{};
    for (final h in clicheHits) {
      hitsByLine.putIfAbsent(h.lineIndex - 1, () => []).add(h);
    }

    if (parsed.every((l) => l.isEmpty)) {
      return const Text(
        'No lyrics yet.',
        style: TextStyle(color: AppColors.textMuted),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final info in parsed)
          if (info.isEmpty)
            const SizedBox(height: 6)
          else if (info.isTag)
            Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 2),
              child: Text(
                info.text.trim(),
                style: const TextStyle(
                  fontFamily: 'monospace',
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: AppColors.mint,
                ),
              ),
            )
          else
            _LineCraftRow(
              info: info,
              locked: gen.isLineLocked(
                sectionTag: info.sectionTag,
                text: info.text,
              ),
              metric: metrics[info.lineIndex],
              hits: hitsByLine[info.lineIndex] ?? const [],
              onToggleLock: () => gen.toggleLineLock(
                lineIndex: info.lineIndex,
                sectionTag: info.sectionTag,
                sectionLineIndex: info.sectionLineIndex,
                text: info.text,
              ),
              onTap: () => onTapLine(info.text.trim()),
            ),
      ],
    );
  }
}

class _LineCraftRow extends StatelessWidget {
  const _LineCraftRow({
    required this.info,
    required this.locked,
    required this.metric,
    required this.hits,
    required this.onToggleLock,
    required this.onTap,
  });

  final LyricLineInfo info;
  final bool locked;
  final ({int syllables, bool isOutlier})? metric;
  final List<ClicheHit> hits;
  final VoidCallback onToggleLock;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final syl = metric?.syllables ?? 0;
    final isOutlier = metric?.isOutlier ?? false;
    final hasCliche = hits.isNotEmpty;

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 2),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: locked
            ? AppColors.amber.withValues(alpha: 0.10)
            : (hasCliche
                ? AppColors.danger.withValues(alpha: 0.06)
                : AppColors.ink),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: locked
              ? AppColors.amber.withValues(alpha: 0.5)
              : (hasCliche
                  ? AppColors.danger.withValues(alpha: 0.35)
                  : AppColors.line.withValues(alpha: 0.5)),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          IconButton(
            tooltip: locked ? 'Unlock line' : 'Lock line for rewrites',
            onPressed: onToggleLock,
            visualDensity: VisualDensity.compact,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            icon: Icon(
              locked ? Icons.lock : Icons.lock_open,
              size: 16,
              color: locked ? AppColors.amber : AppColors.textMuted,
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            child: InkWell(
              onTap: onTap,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _HighlightedLyricText(text: info.text, hits: hits),
                  if (hasCliche)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Wrap(
                        spacing: 4,
                        children: [
                          for (final h in hits)
                            Text(
                              'Cliché: ${h.familyLabel}',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.amber,
                              ),
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
            decoration: BoxDecoration(
              color: isOutlier
                  ? AppColors.amber.withValues(alpha: 0.16)
                  : AppColors.inkSoft,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: isOutlier
                    ? AppColors.amber.withValues(alpha: 0.55)
                    : AppColors.line,
              ),
            ),
            child: Text(
              '$syl syl',
              style: TextStyle(
                fontSize: 11,
                fontWeight: isOutlier ? FontWeight.w600 : FontWeight.normal,
                color: isOutlier ? AppColors.amber : AppColors.textMuted,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _HighlightedLyricText extends StatelessWidget {
  const _HighlightedLyricText({required this.text, required this.hits});
  final String text;
  final List<ClicheHit> hits;

  @override
  Widget build(BuildContext context) {
    const baseStyle = TextStyle(
      fontFamily: 'monospace',
      fontSize: 13,
      height: 1.4,
      color: AppColors.text,
    );
    if (hits.isEmpty) {
      return Text(text, style: baseStyle);
    }
    final lower = text.toLowerCase();
    final spans = <TextSpan>[];
    var cursor = 0;

    // Find earliest non-overlapping matches.
    final ranges = <({int start, int end})>[];
    for (final h in hits) {
      final term = h.term.toLowerCase();
      var idx = lower.indexOf(term);
      while (idx >= 0) {
        ranges.add((start: idx, end: idx + term.length));
        idx = lower.indexOf(term, idx + term.length);
      }
    }
    ranges.sort((a, b) => a.start.compareTo(b.start));

    for (final r in ranges) {
      if (r.start < cursor) continue;
      if (r.start > cursor) {
        spans.add(TextSpan(text: text.substring(cursor, r.start)));
      }
      spans.add(
        TextSpan(
          text: text.substring(r.start, r.end),
          style: baseStyle.copyWith(
            color: AppColors.amber,
            backgroundColor: AppColors.danger.withValues(alpha: 0.22),
            decoration: TextDecoration.underline,
            decorationColor: AppColors.danger,
          ),
        ),
      );
      cursor = r.end;
    }
    if (cursor < text.length) {
      spans.add(TextSpan(text: text.substring(cursor)));
    }
    return RichText(text: TextSpan(style: baseStyle, children: spans));
  }
}

class _CharGaugeBadge extends StatelessWidget {
  const _CharGaugeBadge({required this.gauge});
  final SunoCharGauge gauge;

  @override
  Widget build(BuildContext context) {
    final Color color = switch (gauge.level) {
      CharGaugeLevel.normal => AppColors.textMuted,
      CharGaugeLevel.warning => AppColors.amber,
      CharGaugeLevel.overLimit => AppColors.danger,
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: gauge.level == CharGaugeLevel.normal
            ? AppColors.inkSoft
            : color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: gauge.level == CharGaugeLevel.normal
              ? AppColors.line
              : color.withValues(alpha: 0.5),
        ),
      ),
      child: Text(
        gauge.label,
        style: TextStyle(
          fontSize: 11.5,
          fontWeight: gauge.level == CharGaugeLevel.normal
              ? FontWeight.normal
              : FontWeight.w600,
          color: color,
        ),
      ),
    );
  }
}
