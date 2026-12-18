import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/suno_take.dart';
import '../providers/generation_provider.dart';
import '../theme/app_theme.dart';

/// Panel on ResultsScreen for logging Suno links/takes, tagging quick issues,
/// and sending take feedback straight into Refine.
class SunoTakesPanel extends StatefulWidget {
  const SunoTakesPanel({super.key, required this.gen});

  final GenerationProvider gen;

  @override
  State<SunoTakesPanel> createState() => _SunoTakesPanelState();
}

class _SunoTakesPanelState extends State<SunoTakesPanel> {
  final _urlCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  SunoTakeStatus _status = SunoTakeStatus.needsWork;
  final Set<String> _selectedIssues = {};
  bool _showAddForm = false;

  @override
  void dispose() {
    _urlCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitTake() async {
    await widget.gen.addSunoTake(
      urlOrLabel: _urlCtrl.text,
      status: _status,
      issueTags: _selectedIssues.toList(),
      notes: _notesCtrl.text,
    );
    _urlCtrl.clear();
    _notesCtrl.clear();
    setState(() {
      _selectedIssues.clear();
      _status = SunoTakeStatus.needsWork;
      _showAddForm = false;
    });
  }

  Future<void> _openUrl(BuildContext context, String url) async {
    final uri = Uri.tryParse(url.trim());
    if (uri == null || !(uri.scheme == 'http' || uri.scheme == 'https')) {
      return;
    }
    try {
      if (Platform.isWindows) {
        await Process.run('cmd', ['/c', 'start', '', uri.toString()]);
        return;
      }
      if (Platform.isLinux) {
        await Process.run('xdg-open', [uri.toString()]);
        return;
      }
    } catch (_) {
      // Fall back to clipboard copy below.
    }
    await Clipboard.setData(ClipboardData(text: uri.toString()));
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Suno link copied to clipboard')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final gen = widget.gen;
    final takes = gen.sunoTakes;
    final hasRefineFeedback =
        gen.buildTakesFeedbackContext().isNotEmpty ||
        gen.sunoFeedback.trim().isNotEmpty;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.inkElevated,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Takes & Links',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 2),
                    const Text(
                      'Log Suno track links, tap issue tags, and feed them into Refine.',
                      style: TextStyle(
                        color: AppColors.textMuted,
                        fontSize: 12,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
              TextButton.icon(
                onPressed: () => setState(() => _showAddForm = !_showAddForm),
                icon: Icon(_showAddForm ? Icons.close : Icons.add, size: 18),
                label: Text(_showAddForm ? 'Close' : 'Log take'),
              ),
            ],
          ),
          if (_showAddForm) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.inkSoft,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: AppColors.line),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: _urlCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Suno link or take label',
                      hintText: 'https://suno.com/song/… or Take 1 (v4)',
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final s in SunoTakeStatus.values)
                        ChoiceChip(
                          label: Text(s.label),
                          selected: _status == s,
                          onSelected: (_) => setState(() => _status = s),
                        ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Quick issue tags',
                    style: TextStyle(color: AppColors.textMuted, fontSize: 12),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final tag in SunoTake.presetIssueTags)
                        FilterChip(
                          label: Text(tag, style: const TextStyle(fontSize: 12)),
                          selected: _selectedIssues.contains(tag),
                          onSelected: (sel) {
                            setState(() {
                              if (sel) {
                                _selectedIssues.add(tag);
                              } else {
                                _selectedIssues.remove(tag);
                              }
                            });
                          },
                        ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _notesCtrl,
                    minLines: 1,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Take notes (optional)',
                      hintText: 'e.g. Pre-chorus drags; snare too loud',
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerRight,
                    child: FilledButton.tonalIcon(
                      onPressed: gen.busy ? null : _submitTake,
                      icon: const Icon(Icons.add_task, size: 18),
                      label: const Text('Add take'),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (takes.isNotEmpty) ...[
            const SizedBox(height: 12),
            for (final take in takes) ...[
              _TakeTile(
                take: take,
                busy: gen.busy,
                onStatusChanged: (next) =>
                    gen.updateSunoTake(take.copyWith(status: next)),
                onToggleIssue: (tag) {
                  final next = List<String>.from(take.issueTags);
                  if (next.contains(tag)) {
                    next.remove(tag);
                  } else {
                    next.add(tag);
                  }
                  gen.updateSunoTake(take.copyWith(issueTags: next));
                },
                onCopy: () async {
                  await Clipboard.setData(ClipboardData(text: take.urlOrLabel));
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Take link/label copied')),
                    );
                  }
                },
                onOpen: take.isUrl
                    ? () => _openUrl(context, take.urlOrLabel)
                    : null,
                onSendToRefine: () => gen.sendTakeFeedbackToRefine(take: take),
                onDelete: () => gen.removeSunoTake(take.id),
              ),
              const SizedBox(height: 8),
            ],
          ],
          if (hasRefineFeedback) ...[
            const SizedBox(height: 6),
            SizedBox(
              width: double.infinity,
              child: FilledButton.tonalIcon(
                onPressed:
                    gen.busy ? null : () => gen.sendTakeFeedbackToRefine(),
                icon: const Icon(Icons.auto_fix_high, size: 18),
                label: const Text('Send Take Feedback to Refine'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TakeTile extends StatelessWidget {
  const _TakeTile({
    required this.take,
    required this.busy,
    required this.onStatusChanged,
    required this.onToggleIssue,
    required this.onCopy,
    required this.onOpen,
    required this.onSendToRefine,
    required this.onDelete,
  });

  final SunoTake take;
  final bool busy;
  final ValueChanged<SunoTakeStatus> onStatusChanged;
  final ValueChanged<String> onToggleIssue;
  final VoidCallback onCopy;
  final VoidCallback? onOpen;
  final VoidCallback onSendToRefine;
  final VoidCallback onDelete;

  Color _statusColor(SunoTakeStatus s) => switch (s) {
        SunoTakeStatus.liked => AppColors.mint,
        SunoTakeStatus.needsWork => AppColors.amber,
        SunoTakeStatus.discarded => AppColors.textMuted,
      };

  @override
  Widget build(BuildContext context) {
    final color = _statusColor(take.status);

    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppColors.inkSoft,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              PopupMenuButton<SunoTakeStatus>(
                tooltip: 'Change status',
                initialValue: take.status,
                onSelected: onStatusChanged,
                itemBuilder: (_) => [
                  for (final s in SunoTakeStatus.values)
                    PopupMenuItem(value: s, child: Text(s.label)),
                ],
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: color.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: color.withValues(alpha: 0.45)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        take.status.label,
                        style: TextStyle(color: color, fontSize: 11.5),
                      ),
                      const SizedBox(width: 2),
                      Icon(Icons.arrow_drop_down, size: 14, color: color),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  take.urlOrLabel,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Copy',
                visualDensity: VisualDensity.compact,
                onPressed: onCopy,
                icon: const Icon(Icons.copy_outlined, size: 16),
              ),
              if (onOpen != null)
                IconButton(
                  tooltip: 'Open link',
                  visualDensity: VisualDensity.compact,
                  onPressed: onOpen,
                  icon: const Icon(Icons.open_in_new, size: 16),
                ),
              IconButton(
                tooltip: 'Remove take',
                visualDensity: VisualDensity.compact,
                onPressed: onDelete,
                icon: const Icon(Icons.delete_outline, size: 16),
              ),
            ],
          ),
          if (take.issueTags.isNotEmpty) ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                for (final tag in take.issueTags)
                  InputChip(
                    visualDensity: VisualDensity.compact,
                    label: Text(tag, style: const TextStyle(fontSize: 11.5)),
                    onDeleted: () => onToggleIssue(tag),
                  ),
              ],
            ),
          ],
          if (take.notes.trim().isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              take.notes.trim(),
              style: const TextStyle(
                color: AppColors.textMuted,
                fontSize: 12,
                height: 1.35,
              ),
            ),
          ],
          if (take.issueTags.isNotEmpty || take.notes.trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                onPressed: busy ? null : onSendToRefine,
                icon: const Icon(Icons.send_outlined, size: 15),
                label: const Text('Send to Refine'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
