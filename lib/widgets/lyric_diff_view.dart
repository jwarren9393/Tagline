import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/app_theme.dart';

enum DiffLineKind { unchanged, added, removed }

class DiffLine {
  const DiffLine({
    required this.kind,
    required this.text,
  });

  final DiffLineKind kind;
  final String text;
}

class CompareSourceOption {
  const CompareSourceOption({
    required this.id,
    required this.label,
    required this.lyrics,
  });

  final String id;
  final String label;
  final String lyrics;
}

/// Pure-Dart LCS line diffing + section revert helpers for Before/After Compare.
class LyricDiff {
  LyricDiff._();

  static List<DiffLine> compute(String before, String after) {
    final a = before.split('\n');
    final b = after.split('\n');
    final n = a.length;
    final m = b.length;

    // LCS DP table.
    final dp = List.generate(n + 1, (_) => List<int>.filled(m + 1, 0));
    for (var i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        if (a[i] == b[j]) {
          dp[i][j] = 1 + dp[i + 1][j + 1];
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    final out = <DiffLine>[];
    var i = 0;
    var j = 0;
    while (i < n && j < m) {
      if (a[i] == b[j]) {
        out.add(DiffLine(kind: DiffLineKind.unchanged, text: b[j]));
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.add(DiffLine(kind: DiffLineKind.removed, text: a[i]));
        i++;
      } else {
        out.add(DiffLine(kind: DiffLineKind.added, text: b[j]));
        j++;
      }
    }
    while (i < n) {
      out.add(DiffLine(kind: DiffLineKind.removed, text: a[i]));
      i++;
    }
    while (j < m) {
      out.add(DiffLine(kind: DiffLineKind.added, text: b[j]));
      j++;
    }
    return out;
  }

  static String formatUnifiedText(
    String before,
    String after, {
    String beforeLabel = 'Before',
    String afterLabel = 'Current',
  }) {
    final diff = compute(before, after);
    final buf = StringBuffer()
      ..writeln('--- $beforeLabel')
      ..writeln('+++ $afterLabel');
    for (final line in diff) {
      final prefix = switch (line.kind) {
        DiffLineKind.unchanged => '  ',
        DiffLineKind.removed => '- ',
        DiffLineKind.added => '+ ',
      };
      buf.writeln('$prefix${line.text}');
    }
    return buf.toString().trimRight();
  }

  /// Extracts `[Section]` blocks from lyrics in order.
  static Map<String, String> extractSections(String lyrics) {
    final tagRe = RegExp(r'^\s*(\[.+?\])\s*$');
    final lines = lyrics.split('\n');
    final sections = <String, String>{};
    String? currentTag;
    var buf = <String>[];

    void flush() {
      if (currentTag != null) {
        sections[currentTag] = buf.join('\n').trimRight();
      }
      buf = [];
    }

    for (final line in lines) {
      final m = tagRe.firstMatch(line);
      if (m != null) {
        flush();
        currentTag = m.group(1)!;
        buf.add(line);
      } else if (currentTag != null) {
        buf.add(line);
      }
    }
    flush();
    return sections;
  }

  /// Replaces [sectionTag] in [currentLyrics] with the block from [beforeLyrics].
  static String revertSection({
    required String beforeLyrics,
    required String currentLyrics,
    required String sectionTag,
  }) {
    final beforeSections = extractSections(beforeLyrics);
    final replacement = beforeSections[sectionTag];
    if (replacement == null) return currentLyrics;

    final tagRe = RegExp(r'^\s*(\[.+?\])\s*$');
    final lines = currentLyrics.split('\n');
    final out = <String>[];
    var skipping = false;
    var replaced = false;

    for (final line in lines) {
      final m = tagRe.firstMatch(line);
      if (m != null) {
        final tag = m.group(1)!;
        if (skipping) {
          skipping = false;
        }
        if (!replaced && tag == sectionTag) {
          out.addAll(replacement.split('\n'));
          skipping = true;
          replaced = true;
          continue;
        }
      }
      if (!skipping) {
        out.add(line);
      }
    }
    return out.join('\n').trim();
  }
}

class LyricDiffView extends StatefulWidget {
  const LyricDiffView({
    super.key,
    required this.sources,
    required this.currentLyrics,
    required this.onRevertSection,
  });

  final List<CompareSourceOption> sources;
  final String currentLyrics;
  final ValueChanged<String> onRevertSection;

  @override
  State<LyricDiffView> createState() => _LyricDiffViewState();
}

class _LyricDiffViewState extends State<LyricDiffView> {
  late String _selectedSourceId;

  @override
  void initState() {
    super.initState();
    _selectedSourceId =
        widget.sources.isNotEmpty ? widget.sources.first.id : '';
  }

  @override
  void didUpdateWidget(covariant LyricDiffView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!widget.sources.any((s) => s.id == _selectedSourceId)) {
      _selectedSourceId =
          widget.sources.isNotEmpty ? widget.sources.first.id : '';
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.sources.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(16),
        child: Text(
          'No earlier version or original input available to compare yet.',
          style: TextStyle(color: AppColors.textMuted),
        ),
      );
    }

    final source = widget.sources.firstWhere(
      (s) => s.id == _selectedSourceId,
      orElse: () => widget.sources.first,
    );
    final diff = LyricDiff.compute(source.lyrics, widget.currentLyrics);
    final addedCount =
        diff.where((d) => d.kind == DiffLineKind.added).length;
    final removedCount =
        diff.where((d) => d.kind == DiffLineKind.removed).length;

    final beforeSections = LyricDiff.extractSections(source.lyrics);
    final currentSections = LyricDiff.extractSections(widget.currentLyrics);
    final changedSections = currentSections.keys
        .where((tag) =>
            beforeSections.containsKey(tag) &&
            beforeSections[tag] != currentSections[tag])
        .toList();

    final wide = MediaQuery.sizeOf(context).width >= 880;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            const Text(
              'Compare with:',
              style: TextStyle(color: AppColors.textMuted, fontSize: 12),
            ),
            DropdownButtonHideUnderline(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: AppColors.inkSoft,
                  border: Border.all(color: AppColors.line),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: DropdownButton<String>(
                  value: source.id,
                  isDense: true,
                  items: widget.sources
                      .map(
                        (s) => DropdownMenuItem(
                          value: s.id,
                          child: Text(
                            s.label,
                            style: const TextStyle(fontSize: 13),
                          ),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setState(() => _selectedSourceId = v);
                  },
                ),
              ),
            ),
            _DiffStatPill(
              label: '+$addedCount',
              color: AppColors.mint,
            ),
            _DiffStatPill(
              label: '-$removedCount',
              color: AppColors.danger,
            ),
            OutlinedButton.icon(
              onPressed: () async {
                final text = LyricDiff.formatUnifiedText(
                  source.lyrics,
                  widget.currentLyrics,
                  beforeLabel: source.label,
                  afterLabel: 'Current',
                );
                await Clipboard.setData(ClipboardData(text: text));
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Diff copied')),
                  );
                }
              },
              icon: const Icon(Icons.copy_rounded, size: 16),
              label: const Text('Copy Diff'),
            ),
            if (changedSections.isNotEmpty)
              PopupMenuButton<String>(
                tooltip: 'Revert a section to ${source.label}',
                onSelected: (tag) {
                  final reverted = LyricDiff.revertSection(
                    beforeLyrics: source.lyrics,
                    currentLyrics: widget.currentLyrics,
                    sectionTag: tag,
                  );
                  widget.onRevertSection(reverted);
                },
                itemBuilder: (_) => changedSections
                    .map(
                      (tag) => PopupMenuItem(
                        value: tag,
                        child: Text('Revert $tag'),
                      ),
                    )
                    .toList(),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    border: Border.all(color: AppColors.line),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.restore, size: 16, color: AppColors.amber),
                      SizedBox(width: 6),
                      Text('Revert Section', style: TextStyle(fontSize: 13)),
                    ],
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 12),
        if (addedCount == 0 && removedCount == 0)
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.inkSoft,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: AppColors.line),
            ),
            child: const Text(
              'No differences — current lyrics match the selected baseline.',
              style: TextStyle(color: AppColors.textMuted),
            ),
          )
        else if (wide)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: _DiffPane(
                  title: source.label,
                  lines: diff
                      .where((d) => d.kind != DiffLineKind.added)
                      .toList(),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _DiffPane(
                  title: 'Current',
                  lines: diff
                      .where((d) => d.kind != DiffLineKind.removed)
                      .toList(),
                ),
              ),
            ],
          )
        else
          _DiffPane(
            title: '${source.label} → Current',
            lines: diff,
          ),
      ],
    );
  }
}

class _DiffPane extends StatelessWidget {
  const _DiffPane({required this.title, required this.lines});

  final String title;
  final List<DiffLine> lines;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppColors.ink,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            title,
            style: const TextStyle(
              color: AppColors.textMuted,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          for (final line in lines) _DiffLineRow(line: line),
        ],
      ),
    );
  }
}

class _DiffLineRow extends StatelessWidget {
  const _DiffLineRow({required this.line});
  final DiffLine line;

  @override
  Widget build(BuildContext context) {
    final Color? bg;
    final Color fg;
    final String prefix;
    switch (line.kind) {
      case DiffLineKind.added:
        bg = AppColors.mint.withValues(alpha: 0.14);
        fg = AppColors.mint;
        prefix = '+ ';
      case DiffLineKind.removed:
        bg = AppColors.danger.withValues(alpha: 0.14);
        fg = AppColors.danger;
        prefix = '- ';
      case DiffLineKind.unchanged:
        bg = null;
        fg = AppColors.text;
        prefix = '  ';
    }
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      color: bg,
      child: Text(
        '$prefix${line.text}',
        style: TextStyle(
          fontFamily: 'monospace',
          fontSize: 13,
          height: 1.4,
          color: fg,
        ),
      ),
    );
  }
}

class _DiffStatPill extends StatelessWidget {
  const _DiffStatPill({required this.label, required this.color});
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
