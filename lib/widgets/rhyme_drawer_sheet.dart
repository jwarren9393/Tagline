import 'package:flutter/material.dart';

import '../services/rhyme_helper.dart';
import '../theme/app_theme.dart';

/// Compact Rhyme & Synonym helper sheet with syllable-grouped synonyms.
class RhymeDrawerSheet extends StatefulWidget {
  const RhymeDrawerSheet({
    super.key,
    required this.initialWord,
    required this.hasSelectionRange,
    required this.onPickWord,
  });

  final String initialWord;
  final bool hasSelectionRange;
  final ValueChanged<String> onPickWord;

  @override
  State<RhymeDrawerSheet> createState() => _RhymeDrawerSheetState();
}

class _RhymeDrawerSheetState extends State<RhymeDrawerSheet> {
  late final TextEditingController _queryCtrl;
  late RhymeSuggestions _suggestions;

  @override
  void initState() {
    super.initState();
    _queryCtrl = TextEditingController(text: widget.initialWord);
    _suggestions = RhymeHelper.lookup(widget.initialWord);
  }

  @override
  void dispose() {
    _queryCtrl.dispose();
    super.dispose();
  }

  void _lookup(String value) {
    setState(() {
      _suggestions = RhymeHelper.lookup(value);
    });
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(16, 12, 16, 16 + bottomInset),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.72,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Icon(Icons.auto_fix_high, color: AppColors.amber, size: 20),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'Rhyme & Word Helper',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  Text(
                    widget.hasSelectionRange
                        ? 'Tap to replace'
                        : 'Tap to insert',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textMuted,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _queryCtrl,
                onChanged: _lookup,
                decoration: InputDecoration(
                  hintText: 'Type a word (e.g. night, heart, rain)...',
                  prefixIcon: const Icon(Icons.search, size: 18),
                  suffixIcon: _queryCtrl.text.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.clear, size: 18),
                          onPressed: () {
                            _queryCtrl.clear();
                            _lookup('');
                          },
                        )
                      : null,
                  isDense: true,
                ),
              ),
              const SizedBox(height: 12),
              Flexible(
                child: _suggestions.query.isEmpty
                    ? const Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: Text(
                          'Tap any word in your draft or type one above to see '
                          'perfect rhymes, slant rhymes, and syllable-grouped synonyms.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: AppColors.textMuted),
                        ),
                      )
                    : _suggestions.isEmpty
                        ? Padding(
                            padding: const EdgeInsets.symmetric(vertical: 24),
                            child: Text(
                              'No offline matches for "${_suggestions.query}". '
                              'Try a root word (e.g. light, fire, cold, run).',
                              textAlign: TextAlign.center,
                              style: const TextStyle(color: AppColors.textMuted),
                            ),
                          )
                        : SingleChildScrollView(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                if (_suggestions.perfectRhymes.isNotEmpty) ...[
                                  _SectionLabel('Perfect Rhymes'),
                                  const SizedBox(height: 6),
                                  _WordChipWrap(
                                    words: _suggestions.perfectRhymes,
                                    accent: AppColors.amber,
                                    onTap: _selectWord,
                                  ),
                                  const SizedBox(height: 14),
                                ],
                                if (_suggestions.slantRhymes.isNotEmpty) ...[
                                  _SectionLabel('Slant / Near Rhymes'),
                                  const SizedBox(height: 6),
                                  _WordChipWrap(
                                    words: _suggestions.slantRhymes,
                                    accent: AppColors.mint,
                                    onTap: _selectWord,
                                  ),
                                  const SizedBox(height: 14),
                                ],
                                if (_suggestions.synonymsBySyllables.isNotEmpty) ...[
                                  _SectionLabel('Synonyms by Syllable Count'),
                                  const SizedBox(height: 6),
                                  for (final entry
                                      in _suggestions.synonymsBySyllables.entries) ...[
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 8),
                                      child: Row(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Container(
                                            width: 50,
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 6,
                                              vertical: 4,
                                            ),
                                            decoration: BoxDecoration(
                                              color: AppColors.inkSoft,
                                              borderRadius: BorderRadius.circular(6),
                                              border: Border.all(
                                                color: AppColors.line,
                                              ),
                                            ),
                                            child: Text(
                                              '${entry.key} syl',
                                              textAlign: TextAlign.center,
                                              style: const TextStyle(
                                                fontSize: 11,
                                                fontWeight: FontWeight.w600,
                                                color: AppColors.textMuted,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: _WordChipWrap(
                                              words: entry.value,
                                              accent: AppColors.text,
                                              onTap: _selectWord,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ],
                              ],
                            ),
                          ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _selectWord(String word) {
    widget.onPickWord(word);
    Navigator.of(context).pop();
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text.toUpperCase(),
      style: const TextStyle(
        fontSize: 11,
        letterSpacing: 0.7,
        fontWeight: FontWeight.w700,
        color: AppColors.textMuted,
      ),
    );
  }
}

class _WordChipWrap extends StatelessWidget {
  const _WordChipWrap({
    required this.words,
    required this.accent,
    required this.onTap,
  });

  final List<String> words;
  final Color accent;
  final ValueChanged<String> onTap;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: words
          .map(
            (w) => ActionChip(
              label: Text(w, style: TextStyle(color: accent, fontSize: 13)),
              backgroundColor: AppColors.inkSoft,
              side: const BorderSide(color: AppColors.line),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 0),
              materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
              onPressed: () => onTap(w),
            ),
          )
          .toList(),
    );
  }
}
