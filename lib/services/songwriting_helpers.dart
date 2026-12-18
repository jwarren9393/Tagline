import 'package:flutter/widgets.dart';

/// Standard Suno structure tags + ad-lib helper for the one-tap tag bar.
const List<String> sunoQuickTags = [
  '[Intro]',
  '[Verse 1]',
  '[Verse 2]',
  '[Pre-Chorus]',
  '[Chorus]',
  '[Bridge]',
  '[Outro]',
  '[Instrumental Break]',
  '()',
];

/// Inserts a Suno structure [tag] (or `()` ad-lib) cleanly with proper spacing
/// and returns the updated [TextEditingValue] with cursor placed ready to type.
TextEditingValue insertStructureTag(TextEditingValue value, String tag) {
  final text = value.text;
  final sel = value.selection;
  final start = sel.isValid ? sel.start.clamp(0, text.length) : text.length;
  final end = sel.isValid ? sel.end.clamp(0, text.length) : text.length;

  final before = text.substring(0, start);
  final after = text.substring(end);

  if (tag == '()') {
    final selected = start < end ? text.substring(start, end) : '';
    final prefixSpace =
        before.isNotEmpty && !before.endsWith(' ') && !before.endsWith('\n')
            ? ' '
            : '';
    final inserted = '$prefixSpace($selected)';
    final newText = '$before$inserted$after';
    final cursor = selected.isEmpty
        ? before.length + prefixSpace.length + 1
        : before.length + inserted.length;
    return TextEditingValue(
      text: newText,
      selection: TextSelection.collapsed(offset: cursor),
    );
  }

  // Structure tag: ensure blank line before if there's existing non-newline text,
  // and a newline after so the user can type immediately under the tag.
  var leading = '';
  if (before.isNotEmpty) {
    if (before.endsWith('\n\n')) {
      leading = '';
    } else if (before.endsWith('\n')) {
      leading = '\n';
    } else {
      leading = '\n\n';
    }
  }

  var trailing = '\n';
  if (after.startsWith('\n')) {
    trailing = '';
  }

  final inserted = '$leading$tag$trailing';
  final newText = '$before$inserted$after';
  final cursorOffset = before.length + leading.length + tag.length + 1;
  return TextEditingValue(
    text: newText,
    selection: TextSelection.collapsed(
      offset: cursorOffset.clamp(0, newText.length),
    ),
  );
}

/// Extracts the word under the cursor or selection, along with its [start, end]
/// range in [text]. Returns null if no word character is found.
({String word, int start, int end})? extractWordAtSelection(
  String text,
  TextSelection selection,
) {
  if (text.isEmpty || !selection.isValid) return null;
  final wordChar = RegExp(r"[a-zA-Z']");

  if (!selection.isCollapsed) {
    final raw = text.substring(selection.start, selection.end).trim();
    final cleaned = raw.replaceAll(RegExp(r"^[^a-zA-Z']+|[^a-zA-Z']+$"), '');
    if (cleaned.isEmpty) return null;
    final idx = text.indexOf(cleaned, selection.start);
    if (idx < 0) return null;
    return (word: cleaned, start: idx, end: idx + cleaned.length);
  }

  var pos = selection.baseOffset.clamp(0, text.length);
  if (pos == text.length && pos > 0) pos--;
  if (!wordChar.hasMatch(text[pos])) {
    if (pos > 0 && wordChar.hasMatch(text[pos - 1])) {
      pos--;
    } else {
      return null;
    }
  }

  var start = pos;
  while (start > 0 && wordChar.hasMatch(text[start - 1])) {
    start--;
  }
  var end = pos + 1;
  while (end < text.length && wordChar.hasMatch(text[end])) {
    end++;
  }
  final word = text.substring(start, end);
  if (word.isEmpty) return null;
  return (word: word, start: start, end: end);
}

/// Replaces [start..end] in [value] with [replacement] and places cursor after.
TextEditingValue replaceWordRange(
  TextEditingValue value,
  int start,
  int end,
  String replacement,
) {
  final text = value.text;
  final safeStart = start.clamp(0, text.length);
  final safeEnd = end.clamp(safeStart, text.length);
  final newText =
      text.substring(0, safeStart) + replacement + text.substring(safeEnd);
  return TextEditingValue(
    text: newText,
    selection: TextSelection.collapsed(offset: safeStart + replacement.length),
  );
}
