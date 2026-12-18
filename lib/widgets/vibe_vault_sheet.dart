import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../data/genre_templates.dart';
import '../models/vibe_profile.dart';
import '../providers/generation_provider.dart';
import '../theme/app_theme.dart';

Future<void> showVibeVaultSheet(
  BuildContext context, {
  bool forRescue = false,
}) async {
  final gen = context.read<GenerationProvider>();
  if (!gen.vibeVaultLoaded) {
    await gen.loadVibeVault();
  }
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.inkElevated,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder: (_) => VibeVaultSheet(forRescue: forRescue),
  );
}

Future<VibeProfile?> showSaveCurrentVibeDialog(BuildContext context) async {
  final gen = context.read<GenerationProvider>();
  final result = gen.result;
  if (result == null) return null;

  final defaultName = result.title.trim().isNotEmpty
      ? '${result.title.trim()} vibe'
      : 'Studio vibe';
  final nameCtrl = TextEditingController(text: defaultName);
  var pinned = false;

  final saved = await showDialog<VibeProfile?>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        title: const Text('Save to Vibe Vault'),
        content: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: nameCtrl,
                  autofocus: true,
                  decoration: const InputDecoration(
                    labelText: 'Vibe name',
                    hintText: 'e.g. Late-night synthwave EP',
                  ),
                ),
                const SizedBox(height: 12),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: pinned,
                  onChanged: (v) => setState(() => pinned = v ?? false),
                  title: const Text('Pin to top of Vibe Vault'),
                  controlAffinity: ListTileControlAffinity.leading,
                ),
                const SizedBox(height: 8),
                const Text(
                  'Captures Style, Exclude Styles, Genre/Moods, and any Inspiration DNA / BPM notes.',
                  style: TextStyle(color: AppColors.textMuted, fontSize: 12),
                ),
                if (result.stylePrompt.trim().isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.inkSoft,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: AppColors.line),
                    ),
                    child: Text(
                      result.stylePrompt.trim(),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 12, height: 1.35),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(null),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            onPressed: () async {
              final profile = await gen.saveCurrentResultToVibeVault(
                name: nameCtrl.text,
                pinned: pinned,
              );
              if (ctx.mounted) {
                Navigator.of(ctx).pop(profile);
              }
            },
            icon: const Icon(Icons.bookmark_add_outlined, size: 18),
            label: const Text('Save vibe'),
          ),
        ],
      ),
    ),
  );

  nameCtrl.dispose();
  return saved;
}

Future<VibeProfile?> showEditVibeDialog(
  BuildContext context, {
  VibeProfile? existing,
}) async {
  final gen = context.read<GenerationProvider>();
  final nameCtrl = TextEditingController(text: existing?.name ?? '');
  final styleCtrl = TextEditingController(text: existing?.stylePrompt ?? '');
  final excludeCtrl = TextEditingController(text: existing?.excludeStyles ?? '');
  final bpmCtrl = TextEditingController(text: existing?.bpmHint ?? '');
  final dnaCtrl = TextEditingController(text: existing?.dnaSummary ?? '');
  var pinned = existing?.pinned ?? false;

  final saved = await showDialog<VibeProfile?>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        title: Text(existing == null ? 'New Vibe' : 'Edit Vibe'),
        content: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 480),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: nameCtrl,
                  autofocus: existing == null,
                  decoration: const InputDecoration(
                    labelText: 'Vibe name',
                    hintText: 'e.g. Dusty 90s R&B ballad',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: styleCtrl,
                  minLines: 2,
                  maxLines: 4,
                  decoration: const InputDecoration(
                    labelText: 'Style prompt',
                    hintText: 'genre, mood, vocal, instruments, BPM…',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: excludeCtrl,
                  minLines: 1,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'Exclude styles (optional)',
                    hintText: 'negatives for Suno Exclude field',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: bpmCtrl,
                  decoration: const InputDecoration(
                    labelText: 'BPM hint (optional)',
                    hintText: 'e.g. 92 BPM',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: dnaCtrl,
                  minLines: 2,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'DNA / production note (optional)',
                    hintText: 'Abstract craft or sonic blueprint notes',
                  ),
                ),
                const SizedBox(height: 8),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: pinned,
                  onChanged: (v) => setState(() => pinned = v ?? false),
                  title: const Text('Pin to top'),
                  controlAffinity: ListTileControlAffinity.leading,
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(null),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () async {
              final profile = await gen.saveVibeProfile(
                name: nameCtrl.text,
                stylePrompt: styleCtrl.text,
                excludeStyles: excludeCtrl.text,
                genreId: existing?.genreId,
                moods: existing?.moods ?? const [],
                dnaSummary: dnaCtrl.text,
                dnaSourceLabel: existing?.dnaSourceLabel,
                bpmHint: bpmCtrl.text,
                pinned: pinned,
                existingId: existing?.id,
              );
              if (ctx.mounted) {
                Navigator.of(ctx).pop(profile);
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    ),
  );

  nameCtrl.dispose();
  styleCtrl.dispose();
  excludeCtrl.dispose();
  bpmCtrl.dispose();
  dnaCtrl.dispose();
  return saved;
}

class VibeVaultSheet extends StatefulWidget {
  const VibeVaultSheet({super.key, this.forRescue = false});

  final bool forRescue;

  @override
  State<VibeVaultSheet> createState() => _VibeVaultSheetState();
}

class _VibeVaultSheetState extends State<VibeVaultSheet> {
  late final TextEditingController _searchCtrl;

  @override
  void initState() {
    super.initState();
    _searchCtrl = TextEditingController(
      text: context.read<GenerationProvider>().vibeVaultQuery,
    );
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final gen = context.watch<GenerationProvider>();
    final vibes = gen.filteredVibeVault;
    final height = MediaQuery.sizeOf(context).height * 0.78;

    return SafeArea(
      child: SizedBox(
        height: height,
        child: Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            12,
            16,
            16 + MediaQuery.viewInsetsOf(context).bottom,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: AppColors.line,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  const Icon(Icons.auto_awesome_motion, color: AppColors.amber),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Vibe Vault',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        Text(
                          widget.forRescue
                              ? 'Apply a saved Style + Exclude preset to Lyric Rescue'
                              : 'Apply a saved sound profile or DNA blueprint',
                          style: const TextStyle(
                            color: AppColors.textMuted,
                            fontSize: 12.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                  FilledButton.tonalIcon(
                    onPressed: () => showEditVibeDialog(context),
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('New vibe'),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _searchCtrl,
                onChanged: gen.setVibeVaultQuery,
                decoration: InputDecoration(
                  hintText: 'Search vibes by name, style, genre, or DNA…',
                  prefixIcon: const Icon(Icons.search),
                  isDense: true,
                  suffixIcon: _searchCtrl.text.isEmpty
                      ? null
                      : IconButton(
                          icon: const Icon(Icons.clear),
                          onPressed: () {
                            _searchCtrl.clear();
                            gen.setVibeVaultQuery('');
                          },
                        ),
                ),
              ),
              const SizedBox(height: 12),
              Expanded(
                child: vibes.isEmpty
                    ? Center(
                        child: Text(
                          gen.vibeVault.isEmpty
                              ? 'No saved vibes yet.\nSave one from Results or tap "New vibe" above.'
                              : 'No vibes match "${_searchCtrl.text.trim()}".',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: AppColors.textMuted,
                            height: 1.4,
                          ),
                        ),
                      )
                    : ListView.separated(
                        itemCount: vibes.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 10),
                        itemBuilder: (ctx, idx) => _VibeCard(
                          vibe: vibes[idx],
                          forRescue: widget.forRescue,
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

class _VibeCard extends StatelessWidget {
  const _VibeCard({required this.vibe, required this.forRescue});

  final VibeProfile vibe;
  final bool forRescue;

  @override
  Widget build(BuildContext context) {
    final gen = context.read<GenerationProvider>();
    final genre = vibe.genreId == null ? null : genreById(vibe.genreId!);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.inkSoft,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: vibe.pinned
              ? AppColors.amber.withValues(alpha: 0.6)
              : AppColors.line,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  vibe.name,
                  style: const TextStyle(
                    fontWeight: FontWeight.w600,
                    fontSize: 15,
                  ),
                ),
              ),
              IconButton(
                tooltip: vibe.pinned ? 'Unpin' : 'Pin',
                visualDensity: VisualDensity.compact,
                onPressed: () => gen.toggleVibePin(vibe),
                icon: Icon(
                  vibe.pinned ? Icons.push_pin : Icons.push_pin_outlined,
                  size: 18,
                  color: vibe.pinned ? AppColors.amber : AppColors.textMuted,
                ),
              ),
              IconButton(
                tooltip: 'Edit',
                visualDensity: VisualDensity.compact,
                onPressed: () => showEditVibeDialog(context, existing: vibe),
                icon: const Icon(
                  Icons.edit_outlined,
                  size: 18,
                  color: AppColors.textMuted,
                ),
              ),
              IconButton(
                tooltip: 'Delete',
                visualDensity: VisualDensity.compact,
                onPressed: () => gen.deleteVibeProfile(vibe.id),
                icon: const Icon(
                  Icons.delete_outline,
                  size: 18,
                  color: AppColors.textMuted,
                ),
              ),
            ],
          ),
          if (genre != null ||
              vibe.bpmHint != null ||
              vibe.hasDnaBlueprint ||
              vibe.moods.isNotEmpty) ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                if (genre != null)
                  _MetaPill(label: genre.label, color: AppColors.amber),
                if (vibe.bpmHint != null && vibe.bpmHint!.trim().isNotEmpty)
                  _MetaPill(label: vibe.bpmHint!, color: AppColors.mint),
                if (vibe.hasDnaBlueprint)
                  _MetaPill(
                    label: vibe.dnaSourceLabel?.trim().isNotEmpty == true
                        ? 'DNA: ${vibe.dnaSourceLabel}'
                        : 'DNA blueprint',
                    color: AppColors.mint,
                  ),
                for (final m in vibe.moods.take(3))
                  _MetaPill(label: m, color: AppColors.textMuted),
              ],
            ),
          ],
          if (vibe.stylePrompt.trim().isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              vibe.stylePrompt.trim(),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 12.5, height: 1.35),
            ),
          ],
          if (vibe.excludeStyles.trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              'Exclude: ${vibe.excludeStyles.trim()}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: AppColors.textMuted,
                fontSize: 12,
              ),
            ),
          ],
          if (vibe.dnaSummary != null && vibe.dnaSummary!.trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              vibe.dnaSummary!.trim(),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: AppColors.textMuted,
                fontSize: 12,
                fontStyle: FontStyle.italic,
              ),
            ),
          ],
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerRight,
            child: FilledButton.tonalIcon(
              onPressed: () {
                if (forRescue) {
                  gen.applyVibeToRescue(vibe);
                } else {
                  gen.applyVibeToNewSong(vibe);
                }
                Navigator.of(context).pop();
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('Applied vibe "${vibe.name}"')),
                );
              },
              icon: const Icon(Icons.check, size: 18),
              label: Text(forRescue ? 'Apply to Rescue' : 'Apply to New song'),
            ),
          ),
        ],
      ),
    );
  }
}

class _MetaPill extends StatelessWidget {
  const _MetaPill({required this.label, required this.color});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(color: color, fontSize: 11.5),
      ),
    );
  }
}
