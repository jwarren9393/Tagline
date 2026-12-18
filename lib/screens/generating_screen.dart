import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/generation_result.dart';
import '../providers/generation_provider.dart';
import '../providers/settings_provider.dart';
import '../theme/app_theme.dart';
import '../widgets/pass_progress.dart';

class GeneratingScreen extends StatelessWidget {
  const GeneratingScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final gen = context.watch<GenerationProvider>();
    final settings = context.watch<SettingsProvider>();
    final doneCount =
        gen.passes.where((p) => p.status == PassStatus.done).length;
    final stoppedOrFailed = gen.stoppedOrFailedPass;

    return SafeArea(
      bottom: true,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Multi-pass generation',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                Text(
                  'Scene → arc → draft → structure → anti-cliché → Suno polish → style. '
                  'This is slower than one-shot on purpose.',
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: AppColors.textMuted,
                        height: 1.4,
                      ),
                ),
                const SizedBox(height: 8),
                Text(
                  '$doneCount / ${gen.passes.length} passes',
                  style: const TextStyle(color: AppColors.amber),
                ),
                const SizedBox(height: 20),
                Expanded(
                  child: SingleChildScrollView(
                    child: PassProgressList(
                      passes: gen.passes,
                      showModelBadge: settings.splitModelEnabled,
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                if (gen.busy)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: OutlinedButton.icon(
                      onPressed: gen.cancelGeneration,
                      icon: const Icon(Icons.stop_rounded),
                      label: const Text('Stop'),
                    ),
                  )
                else if (stoppedOrFailed != null) ...[
                  if (gen.error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Text(
                        gen.error!,
                        style: const TextStyle(
                          color: AppColors.danger,
                          fontSize: 12.5,
                        ),
                      ),
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Text(
                        'Stopped at ${stoppedOrFailed.label}. Completed passes are saved.',
                        style: const TextStyle(
                          color: AppColors.amber,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                  Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      FilledButton.icon(
                        onPressed: gen.retryFromFailedPass,
                        icon: const Icon(Icons.play_arrow_rounded),
                        label: Text('Retry from ${stoppedOrFailed.label}'),
                      ),
                      OutlinedButton.icon(
                        onPressed: gen.restartGeneration,
                        icon: const Icon(Icons.refresh_rounded),
                        label: const Text('Start Over'),
                      ),
                      TextButton(
                        onPressed: gen.backToEditorFromGenerating,
                        child: const Text('Back to Editor'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
