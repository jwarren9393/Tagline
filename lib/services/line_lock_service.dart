import '../models/generation_result.dart';

class LyricLineInfo {
  const LyricLineInfo({
    required this.lineIndex,
    required this.text,
    required this.sectionTag,
    required this.sectionLineIndex,
    required this.isTag,
    required this.isEmpty,
  });

  final int lineIndex;
  final String text;
  final String sectionTag;
  final int sectionLineIndex;
  final bool isTag;
  final bool isEmpty;
}

/// Parses lyric lines with section context, formats lock constraints for LLM
/// prompts, and restores any locked lines that drifted during an LLM rewrite.
class LineLockService {
  LineLockService._();

  static final tagRe = RegExp(r'^\s*\[.+\]\s*$');

  static List<LyricLineInfo> parseLines(String lyrics) {
    final rawLines = lyrics.split('\n');
    final out = <LyricLineInfo>[];
    var currentTag = '';
    var sectionLineIdx = 0;

    for (var i = 0; i < rawLines.length; i++) {
      final line = rawLines[i];
      final trimmed = line.trim();
      if (trimmed.isEmpty) {
        out.add(LyricLineInfo(
          lineIndex: i,
          text: line,
          sectionTag: currentTag,
          sectionLineIndex: -1,
          isTag: false,
          isEmpty: true,
        ));
        continue;
      }
      if (tagRe.hasMatch(trimmed)) {
        currentTag = trimmed;
        sectionLineIdx = 0;
        out.add(LyricLineInfo(
          lineIndex: i,
          text: line,
          sectionTag: currentTag,
          sectionLineIndex: -1,
          isTag: true,
          isEmpty: false,
        ));
        continue;
      }
      out.add(LyricLineInfo(
        lineIndex: i,
        text: line,
        sectionTag: currentTag,
        sectionLineIndex: sectionLineIdx,
        isTag: false,
        isEmpty: false,
      ));
      sectionLineIdx++;
    }
    return out;
  }

  static String formatLocksPromptBlock(List<LockedLine> locks) {
    if (locks.isEmpty) return '';
    final buf = StringBuffer()
      ..writeln(
        'LOCKED LINES (MANDATORY — keep these exact lines verbatim, '
        'word-for-word, inside their sections):',
      );
    for (final lock in locks) {
      final sec = lock.sectionTag.trim().isEmpty ? '(Song)' : lock.sectionTag.trim();
      buf.writeln('- $sec "${lock.text.trim()}"');
    }
    return buf.toString().trimRight();
  }

  /// Ensures every [LockedLine] appears verbatim in [rewrittenLyrics].
  /// If a locked line drifted or was paraphrased, restores it in its section.
  static String restoreLockedLines(
    String rewrittenLyrics,
    List<LockedLine> locks,
  ) {
    if (locks.isEmpty || rewrittenLyrics.trim().isEmpty) {
      return rewrittenLyrics;
    }

    final lines = rewrittenLyrics.split('\n');
    for (final lock in locks) {
      final target = lock.text.trim();
      if (target.isEmpty) continue;

      final parsed = parseLines(lines.join('\n'));
      final normTarget = _normalize(target);

      // 1. Already present verbatim (or only whitespace/case drift)?
      var exactFound = false;
      var normMatchIdx = -1;
      for (final info in parsed) {
        if (info.isTag || info.isEmpty) continue;
        if (info.text.trim() == target) {
          exactFound = true;
          break;
        }
        if (normMatchIdx == -1 && _normalize(info.text) == normTarget) {
          normMatchIdx = info.lineIndex;
        }
      }
      if (exactFound) continue;
      if (normMatchIdx != -1) {
        lines[normMatchIdx] = target;
        continue;
      }

      // 2. Search within the matching section tag first.
      final normSec = lock.normalizedSection;
      final sectionLines = parsed
          .where((l) =>
              !l.isTag &&
              !l.isEmpty &&
              (normSec.isEmpty || l.sectionTag.trim().toLowerCase() == normSec))
          .toList();

      if (sectionLines.isNotEmpty) {
        // Prefer highest word-overlap candidate if reasonably similar, else
        // fall back to sectionLineIndex.
        LyricLineInfo? best;
        var bestScore = 0.0;
        for (final cand in sectionLines) {
          final score = _similarity(target, cand.text.trim());
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        if (best != null && bestScore >= 0.35) {
          lines[best.lineIndex] = target;
          continue;
        }
        if (lock.sectionLineIndex >= 0 &&
            lock.sectionLineIndex < sectionLines.length) {
          lines[sectionLines[lock.sectionLineIndex].lineIndex] = target;
          continue;
        }
        // Append after last line of that section.
        lines.insert(sectionLines.last.lineIndex + 1, target);
        continue;
      }

      // 3. Fallback: if global lineIndex is valid and non-tag, restore there.
      if (lock.lineIndex >= 0 &&
          lock.lineIndex < lines.length &&
          !tagRe.hasMatch(lines[lock.lineIndex].trim()) &&
          lines[lock.lineIndex].trim().isNotEmpty) {
        lines[lock.lineIndex] = target;
      }
    }
    return lines.join('\n');
  }

  static String _normalize(String s) =>
      s.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');

  static double _similarity(String a, String b) {
    final wa = _normalize(a).split(' ').where((w) => w.isNotEmpty).toSet();
    final wb = _normalize(b).split(' ').where((w) => w.isNotEmpty).toSet();
    if (wa.isEmpty || wb.isEmpty) return 0;
    final inter = wa.intersection(wb).length;
    final union = wa.union(wb).length;
    return union == 0 ? 0 : inter / union;
  }
}
