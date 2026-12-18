import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;

import '../services/voice_memo_service.dart';
import '../theme/app_theme.dart';

/// Per-draft quick voice memo recorder & player sheet.
class VoiceMemoPanel extends StatelessWidget {
  const VoiceMemoPanel({
    super.key,
    required this.draftId,
    required this.memoPaths,
    required this.service,
    required this.onMemoAdded,
    required this.onMemoDeleted,
  });

  final String draftId;
  final List<String> memoPaths;
  final VoiceMemoService service;
  final ValueChanged<String> onMemoAdded;
  final ValueChanged<String> onMemoDeleted;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: service,
      builder: (context, _) {
        final recording = service.isRecording;
        final playingPath = service.playingPath;
        final error = service.error;

        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(context).height * 0.65,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.mic_none_rounded,
                        color: AppColors.amber,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Voice Memos',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      FilledButton.icon(
                        onPressed: () async {
                          final savedPath =
                              await service.toggleRecording(draftId);
                          if (savedPath != null && savedPath.isNotEmpty) {
                            onMemoAdded(savedPath);
                          }
                        },
                        style: FilledButton.styleFrom(
                          backgroundColor:
                              recording ? AppColors.danger : AppColors.amber,
                          foregroundColor: AppColors.ink,
                        ),
                        icon: Icon(
                          recording ? Icons.stop_rounded : Icons.fiber_manual_record,
                          size: 18,
                        ),
                        label: Text(recording ? 'Stop' : 'Record'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Catch a melody or cadence idea. Saved locally under userdata/songwriting_memos/.',
                    style: TextStyle(fontSize: 12, color: AppColors.textMuted),
                  ),
                  if (error != null) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.danger.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: AppColors.danger.withValues(alpha: 0.4),
                        ),
                      ),
                      child: Text(
                        error,
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.danger,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  if (memoPaths.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 20),
                      child: Text(
                        'No voice memos for this draft yet.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: AppColors.textMuted),
                      ),
                    )
                  else
                    Flexible(
                      child: ListView.separated(
                        shrinkWrap: true,
                        itemCount: memoPaths.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 6),
                        itemBuilder: (context, index) {
                          final path = memoPaths[index];
                          final isPlaying = playingPath == path;
                          final label = p.basename(path);
                          return Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.inkSoft,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                color: isPlaying
                                    ? AppColors.mint
                                    : AppColors.line,
                              ),
                            ),
                            child: Row(
                              children: [
                                IconButton(
                                  onPressed: () => service.togglePlayback(path),
                                  icon: Icon(
                                    isPlaying
                                        ? Icons.stop_circle_outlined
                                        : Icons.play_circle_outline,
                                    color: isPlaying
                                        ? AppColors.mint
                                        : AppColors.amber,
                                  ),
                                ),
                                Expanded(
                                  child: Text(
                                    'Memo ${index + 1} · $label',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 13),
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Delete memo',
                                  onPressed: () async {
                                    await service.deleteMemoFile(path);
                                    onMemoDeleted(path);
                                  },
                                  icon: const Icon(
                                    Icons.delete_outline,
                                    size: 18,
                                    color: AppColors.textMuted,
                                  ),
                                ),
                              ],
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
    );
  }
}
