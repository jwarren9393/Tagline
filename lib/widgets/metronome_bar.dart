import 'package:flutter/material.dart';

import '../services/metronome_service.dart';
import '../theme/app_theme.dart';

class MetronomeBar extends StatelessWidget {
  const MetronomeBar({
    super.key,
    required this.controller,
  });

  final MetronomeController controller;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final isPlaying = controller.isPlaying;
        final bpm = controller.bpm;
        final beats = controller.beatsPerBar;
        final currentBeat = controller.currentBeat;
        final muted = controller.muted;

        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: AppColors.inkElevated,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: isPlaying
                  ? AppColors.amber.withValues(alpha: 0.55)
                  : AppColors.line,
            ),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  IconButton.filled(
                    onPressed: controller.toggle,
                    tooltip: isPlaying ? 'Stop metronome' : 'Start metronome',
                    style: IconButton.styleFrom(
                      backgroundColor:
                          isPlaying ? AppColors.amber : AppColors.inkSoft,
                      foregroundColor:
                          isPlaying ? AppColors.ink : AppColors.text,
                      minimumSize: const Size(38, 38),
                      padding: EdgeInsets.zero,
                    ),
                    icon: Icon(
                      isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded,
                      size: 22,
                    ),
                  ),
                  const SizedBox(width: 10),
                  // Beat indicator dots
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: List.generate(beats, (i) {
                      final active = isPlaying && currentBeat == i;
                      final accent = i == 0;
                      return AnimatedContainer(
                        duration: const Duration(milliseconds: 70),
                        margin: const EdgeInsets.only(right: 5),
                        width: accent ? 10 : 8,
                        height: accent ? 10 : 8,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: active
                              ? (accent ? AppColors.amber : AppColors.mint)
                              : AppColors.line,
                        ),
                      );
                    }),
                  ),
                  const SizedBox(width: 6),
                  // BPM stepper & tap-to-edit
                  InkWell(
                    onTap: () => _showBpmDialog(context),
                    borderRadius: BorderRadius.circular(8),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 4,
                      ),
                      child: Text(
                        '$bpm BPM',
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 15,
                          color: AppColors.text,
                        ),
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: () => controller.setBpm(bpm - 1),
                    tooltip: 'Decrease BPM',
                    visualDensity: VisualDensity.compact,
                    icon: const Icon(Icons.remove, size: 18),
                  ),
                  IconButton(
                    onPressed: () => controller.setBpm(bpm + 1),
                    tooltip: 'Increase BPM',
                    visualDensity: VisualDensity.compact,
                    icon: const Icon(Icons.add, size: 18),
                  ),
                  const Spacer(),
                  // Tap Tempo button
                  FilledButton.tonal(
                    onPressed: () => controller.tap(),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 6,
                      ),
                      minimumSize: const Size(0, 34),
                      backgroundColor: AppColors.inkSoft,
                      foregroundColor: AppColors.amber,
                    ),
                    child: const Text(
                      'Tap',
                      style: TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
                  const SizedBox(width: 6),
                  // Time signature selector
                  PopupMenuButton<int>(
                    tooltip: 'Time signature',
                    initialValue: beats,
                    onSelected: controller.setBeatsPerBar,
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: 4, child: Text('4 / 4')),
                      PopupMenuItem(value: 3, child: Text('3 / 4')),
                      PopupMenuItem(value: 6, child: Text('6 / 8')),
                      PopupMenuItem(value: 2, child: Text('2 / 4')),
                    ],
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: AppColors.inkSoft,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: AppColors.line),
                      ),
                      child: Text(
                        beats == 6 ? '6/8' : '$beats/4',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textMuted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: controller.toggleMute,
                    tooltip: muted ? 'Unmute click' : 'Mute click',
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      muted
                          ? Icons.volume_off_outlined
                          : Icons.volume_up_outlined,
                      size: 19,
                      color: muted ? AppColors.textMuted : AppColors.textMuted,
                    ),
                  ),
                ],
              ),
              SliderTheme(
                data: SliderTheme.of(context).copyWith(
                  trackHeight: 2.5,
                  thumbShape: const RoundSliderThumbShape(
                    enabledThumbRadius: 6,
                  ),
                  overlayShape: const RoundSliderOverlayShape(
                    overlayRadius: 12,
                  ),
                ),
                child: Row(
                  children: [
                    const Text(
                      'Tempo',
                      style: TextStyle(fontSize: 11, color: AppColors.textMuted),
                    ),
                    Expanded(
                      child: Slider(
                        value: bpm.toDouble(),
                        min: 40,
                        max: 240,
                        activeColor: AppColors.amber,
                        inactiveColor: AppColors.line,
                        onChanged: (v) => controller.setBpm(v.round()),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Icon(
                      Icons.graphic_eq,
                      size: 14,
                      color: AppColors.textMuted,
                    ),
                    SizedBox(
                      width: 72,
                      child: Slider(
                        value: muted ? 0 : controller.volume,
                        min: 0,
                        max: 1,
                        activeColor: AppColors.mint,
                        inactiveColor: AppColors.line,
                        onChanged: controller.setVolume,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Future<void> _showBpmDialog(BuildContext context) async {
    final textCtrl = TextEditingController(text: '${controller.bpm}');
    final result = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Set Tempo (BPM)'),
        content: TextField(
          controller: textCtrl,
          keyboardType: TextInputType.number,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'BPM (40–240)',
          ),
          onSubmitted: (v) => Navigator.of(ctx).pop(int.tryParse(v.trim())),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.of(ctx).pop(int.tryParse(textCtrl.text.trim())),
            child: const Text('Apply'),
          ),
        ],
      ),
    );
    textCtrl.dispose();
    if (result != null) {
      controller.setBpm(result);
    }
  }
}
