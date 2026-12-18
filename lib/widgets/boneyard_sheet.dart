import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Per-draft Boneyard scratchpad for stray lines, hook ideas, and imagery.
class BoneyardSheet extends StatefulWidget {
  const BoneyardSheet({
    super.key,
    required this.initialNotes,
    required this.onChanged,
    required this.onSendLineToDraft,
  });

  final String initialNotes;
  final ValueChanged<String> onChanged;
  final ValueChanged<String> onSendLineToDraft;

  @override
  State<BoneyardSheet> createState() => _BoneyardSheetState();
}

class _BoneyardSheetState extends State<BoneyardSheet> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.initialNotes);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    final lines = _ctrl.text
        .split('\n')
        .map((l) => l.trim())
        .where((l) => l.isNotEmpty)
        .toList();

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(16, 12, 16, 16 + bottomInset),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.78,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Icon(
                    Icons.inventory_2_outlined,
                    color: AppColors.amber,
                    size: 20,
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'The Boneyard',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Done'),
                  ),
                ],
              ),
              const Text(
                'Park stray lines, hook fragments, and imagery here without cluttering your draft.',
                style: TextStyle(fontSize: 12, color: AppColors.textMuted),
              ),
              const SizedBox(height: 10),
              Flexible(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      TextField(
                        controller: _ctrl,
                        maxLines: null,
                        minLines: 6,
                        onChanged: (v) {
                          widget.onChanged(v);
                          setState(() {});
                        },
                        decoration: const InputDecoration(
                          hintText:
                              'Stray lines, title ideas, half-rhymes, imagery...',
                          alignLabelWithHint: true,
                        ),
                      ),
                      if (lines.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        const Text(
                          'QUICK APPEND TO DRAFT',
                          style: TextStyle(
                            fontSize: 11,
                            letterSpacing: 0.7,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textMuted,
                          ),
                        ),
                        const SizedBox(height: 6),
                        for (final line in lines.take(8))
                          Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: InkWell(
                              borderRadius: BorderRadius.circular(8),
                              onTap: () {
                                widget.onSendLineToDraft(line);
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                    content: Text('Appended line to draft'),
                                    duration: Duration(seconds: 1),
                                  ),
                                );
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: AppColors.inkSoft,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(color: AppColors.line),
                                ),
                                child: Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        line,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontSize: 13),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    const Icon(
                                      Icons.add_circle_outline,
                                      size: 16,
                                      color: AppColors.mint,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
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
}
