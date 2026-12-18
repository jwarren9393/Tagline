import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:tagline/models/generation_result.dart';
import 'package:tagline/models/lyric_rescue_input.dart';
import 'package:tagline/models/song_idea.dart';
import 'package:tagline/providers/generation_provider.dart';
import 'package:tagline/providers/settings_provider.dart';
import 'package:tagline/services/export_service.dart';
import 'package:tagline/services/history_store.dart';
import 'package:tagline/services/lyric_pipeline.dart';
import 'package:tagline/services/nanogpt_client.dart';
import 'package:tagline/services/secure_settings.dart';

class _RecordingNanoGptClient extends NanoGptClient {
  _RecordingNanoGptClient({
    required super.settings,
    required this.handler,
  });

  final Future<String> Function(
    int callIndex, {
    required String system,
    required String user,
    String? model,
    TokenCallback? onToken,
    PipelineCancellationToken? cancelToken,
  }) handler;

  final List<String?> modelsCalled = [];
  int _calls = 0;

  @override
  Future<String> chat({
    required String system,
    required String user,
    double temperature = 0.7,
    int? maxTokens,
    String? model,
    TokenCallback? onToken,
    PipelineCancellationToken? cancelToken,
  }) async {
    cancelToken?.throwIfCancelled();
    final idx = _calls++;
    final resolvedModel = (model != null && model.trim().isNotEmpty)
        ? model.trim()
        : await settings.getModel();
    modelsCalled.add(resolvedModel);
    return handler(
      idx,
      system: system,
      user: user,
      model: resolvedModel,
      onToken: onToken,
      cancelToken: cancelToken,
    );
  }
}

void main() {
  late Directory tempDir;
  late SecureSettings settings;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('tagline_split_resume_');
    settings = SecureSettings(overrideRoot: tempDir);
    await settings.setApiKey('test-key');
    await settings.setModel('primary/model-a');
  });

  tearDown(() async {
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  group('Split-model settings & backup', () {
    test('persists nanogpt_split_model_enabled and nanogpt_fast_model', () async {
      expect(await settings.getSplitModelEnabled(), isFalse);
      expect(await settings.getFastModel(), isNull);
      expect(await settings.getEffectiveFastModel(), 'primary/model-a');

      await settings.setSplitModelEnabled(true);
      expect(await settings.getSplitModelEnabled(), isTrue);
      // Still falls back to primary when fast model is unset
      expect(await settings.getEffectiveFastModel(), 'primary/model-a');

      await settings.setFastModel('fast/model-b');
      expect(await settings.getFastModel(), 'fast/model-b');
      expect(await settings.getEffectiveFastModel(), 'fast/model-b');

      // Universal backup round-trip includes split-model keys
      const export = ExportService();
      final encoded = export.encodeUniversalBackup(
        settings: await settings.exportRawSettings(),
        sessions: const [],
        apiKey: 'test-key',
      );
      final parsed = export.parseUniversalBackup(encoded);
      expect(parsed.settings[SecureSettings.splitModelEnabledKey], isTrue);
      expect(parsed.settings[SecureSettings.fastModelKey], 'fast/model-b');

      final otherDir = await Directory.systemTemp.createTemp('tagline_restore_');
      try {
        final otherSettings = SecureSettings(overrideRoot: otherDir);
        await otherSettings.restoreRawSettings(parsed.settings);
        final provider = SettingsProvider(otherSettings);
        await provider.load();
        expect(provider.splitModelEnabled, isTrue);
        expect(provider.fastModel, 'fast/model-b');
        expect(provider.effectiveFastModel, 'fast/model-b');
      } finally {
        await otherDir.delete(recursive: true);
      }
    });
  });

  group('Split-model pipeline routing', () {
    test('generate() routes prep/style to fastModel and writing to primaryModel', () async {
      await settings.setSplitModelEnabled(true);
      await settings.setFastModel('fast/prep');

      final client = _RecordingNanoGptClient(
        settings: settings,
        handler: (i, {required system, required user, model, onToken, cancelToken}) async {
          if (i == 4) {
            return jsonEncode({
              'lyrics': '[Verse 1]\nLine one\nLine two\n\n[Chorus]\nHook line',
              'title': 'Test Song',
              'notes': 'Clean',
            });
          }
          if (i == 5) {
            return jsonEncode({
              'style': 'Indie rock, 120 BPM',
              'exclude_styles': 'autotune',
            });
          }
          return 'output-$i';
        },
      );

      final pipeline = LyricPipeline(client);
      List<PipelinePass> finalPasses = const [];
      await pipeline.generate(
        idea: const SongIdea(rawIdea: 'A late train home in the rain'),
        onProgress: (p) => finalPasses = p,
      );

      // Order: scenes, arc, draft, cliche, optimize, style
      expect(client.modelsCalled, [
        'fast/prep',
        'fast/prep',
        'primary/model-a',
        'primary/model-a',
        'primary/model-a',
        'fast/prep',
      ]);
      expect(finalPasses.map((p) => p.modelUsed).toList(), [
        'fast/prep',
        'fast/prep',
        'primary/model-a',
        'primary/model-a',
        'primary/model-a',
        'fast/prep',
      ]);
    });

    test('generate() uses primaryModel for all passes when split mode is off', () async {
      await settings.setSplitModelEnabled(false);
      await settings.setFastModel('fast/prep');

      final client = _RecordingNanoGptClient(
        settings: settings,
        handler: (i, {required system, required user, model, onToken, cancelToken}) async {
          if (i == 4) {
            return jsonEncode({'lyrics': 'Lyric body', 'title': 'T', 'notes': ''});
          }
          if (i == 5) {
            return jsonEncode({'style': 'Folk', 'exclude_styles': ''});
          }
          return 'out-$i';
        },
      );

      final pipeline = LyricPipeline(client);
      await pipeline.generate(
        idea: const SongIdea(rawIdea: 'A late train home in the rain'),
      );

      expect(client.modelsCalled, List.filled(6, 'primary/model-a'));
    });

    test('rescue() routes diagnose/style to fastModel and rewrite/cliche/optimize to primaryModel', () async {
      await settings.setSplitModelEnabled(true);
      await settings.setFastModel('fast/prep');

      final client = _RecordingNanoGptClient(
        settings: settings,
        handler: (i, {required system, required user, model, onToken, cancelToken}) async {
          if (i == 0) {
            return jsonEncode({'keep': ['hook'], 'fix': ['verse'], 'summary': 'ok'});
          }
          if (i == 3) {
            return jsonEncode({'lyrics': '[Verse 1]\nBetter line', 'title': 'Rescued', 'notes': ''});
          }
          if (i == 4) {
            return jsonEncode({'style': 'Soul, 92 BPM', 'exclude_styles': 'metal'});
          }
          return 'rescue-$i';
        },
      );

      final pipeline = LyricPipeline(client);
      await pipeline.rescue(
        input: const LyricRescueInput(
          lyrics: '[Verse 1]\nSome existing lyrics that are long enough to pass validation easily.',
        ),
      );

      expect(client.modelsCalled, [
        'fast/prep',
        'primary/model-a',
        'primary/model-a',
        'primary/model-a',
        'fast/prep',
      ]);
    });
  });

  group('Cancellation & resume', () {
    test('NanoGptClient.chatStream aborts on cancelToken and stops onToken callbacks', () async {
      final controller = StreamController<List<int>>();
      final mockHttp = MockClient.streaming((request, bodyStream) async {
        return http.StreamedResponse(controller.stream, 200);
      });
      final client = NanoGptClient(settings: settings, httpClient: mockHttp);
      final token = PipelineCancellationToken();
      final tokens = <String>[];

      final future = client.chatStream(
        system: 'sys',
        user: 'usr',
        cancelToken: token,
        onToken: tokens.add,
      );

      controller.add(utf8.encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'));
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(tokens, ['Hello']);

      token.cancel();
      // Even if a late chunk arrives, onToken must not fire.
      controller.add(utf8.encode('data: {"choices":[{"delta":{"content":" world"}}]}\n\n'));
      await expectLater(future, throwsA(isA<PipelineCancelledException>()));
      expect(tokens, ['Hello']);
      await controller.close();
    });

    test('LyricPipeline.generate() resumes from failed pass without re-running completed passes', () async {
      final client = _RecordingNanoGptClient(
        settings: settings,
        handler: (i, {required system, required user, model, onToken, cancelToken}) async {
          // Since scenes, arc, draft are skipped, call 0 = cliche, 1 = optimize, 2 = style
          if (i == 0) return '[Verse 1]\nAnti-slop lyrics';
          if (i == 1) {
            return jsonEncode({
              'lyrics': '[Verse 1]\nPolished lyrics',
              'title': 'Resumed Song',
              'notes': 'Done',
            });
          }
          return jsonEncode({'style': 'Acoustic folk', 'exclude_styles': 'edm'});
        },
      );

      final pipeline = LyricPipeline(client);
      List<PipelinePass> progress = const [];
      final result = await pipeline.generate(
        idea: const SongIdea(rawIdea: 'A late train home in the rain'),
        resumeFromPassId: 'cliche',
        existingArtifacts: const {
          'scenes': '{"scene":"station"}',
          'arc': '{"arc":"homeward"}',
          'draft': '[Verse 1]\nDraft lyrics',
        },
        onProgress: (p) => progress = p,
      );

      // Only 3 passes ran (cliche, optimize, style)
      expect(client.modelsCalled.length, 3);
      expect(result.title, 'Resumed Song');
      expect(result.lyrics, '[Verse 1]\nPolished lyrics');
      expect(result.stylePrompt, 'Acoustic folk');
      expect(result.passArtifacts['scenes'], '{"scene":"station"}');
      expect(result.passArtifacts['draft'], '[Verse 1]\nDraft lyrics');
      expect(progress.every((p) => p.status == PassStatus.done), isTrue);
    });

    test('LyricPipeline.rescue() resumes from optimize without re-running diagnose/rewrite/cliche', () async {
      final client = _RecordingNanoGptClient(
        settings: settings,
        handler: (i, {required system, required user, model, onToken, cancelToken}) async {
          if (i == 0) {
            return jsonEncode({
              'lyrics': '[Verse 1]\nOptimized rescue',
              'title': 'Rescued',
              'notes': 'Notes',
            });
          }
          return jsonEncode({'style': 'Warm soul', 'exclude_styles': ''});
        },
      );

      final pipeline = LyricPipeline(client);
      final result = await pipeline.rescue(
        input: const LyricRescueInput(
          lyrics: '[Verse 1]\nSome existing lyrics that are long enough to pass validation easily.',
        ),
        resumeFromPassId: 'optimize',
        existingArtifacts: const {
          'diagnose': '{"keep":["hook"],"fix":["verse"]}',
          'rewrite': '[Verse 1]\nRewritten',
          'cliche': '[Verse 1]\nCleaned',
        },
      );

      expect(client.modelsCalled.length, 2);
      expect(result.lyrics, '[Verse 1]\nOptimized rescue');
      expect(result.stylePrompt, 'Warm soul');
    });

    test('GenerationProvider cancels mid-run and retries from cancelled pass', () async {
      var shouldCancelOnDraft = true;
      final draftPartialArrived = Completer<void>();

      final mockHttp = MockClient.streaming((request, bodyStream) async {
        final bodyBytes = await bodyStream.fold<List<int>>(
          [],
          (acc, chunk) => acc..addAll(chunk),
        );
        final bodyStr = utf8.decode(bodyBytes);

        final bodyMap = jsonDecode(bodyStr) as Map<String, dynamic>;
        final messages = bodyMap['messages'] as List<dynamic>;
        final userMsg = (messages[1] as Map<String, dynamic>)['content'] as String;

        String content;
        if (userMsg.startsWith('Optimize for Suno delivery:')) {
          content = jsonEncode({
            'lyrics': '[Verse 1]\nFinal line',
            'title': 'T',
            'notes': '',
          });
        } else if (userMsg.startsWith('Build Style + Exclude Styles')) {
          content = jsonEncode({'style': 'Rock', 'exclude_styles': ''});
        } else if (userMsg.startsWith('Rewrite for voice')) {
          content = '[Verse 1]\nCleaned line';
        } else if (userMsg.contains('ARC:')) {
          if (shouldCancelOnDraft) {
            final controller = StreamController<List<int>>();
            controller.add(utf8.encode('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'));
            if (!draftPartialArrived.isCompleted) {
              draftPartialArrived.complete();
            }
            return http.StreamedResponse(controller.stream, 200);
          }
          content = '[Verse 1]\nDrafted line';
        } else if (userMsg.contains('SCENE BANK:')) {
          content = '{"arc":"ok"}';
        } else {
          content = '{"scenes":"ok"}';
        }
        final sse = 'data: ${jsonEncode({'choices': [{'delta': {'content': content}}]})}\n\ndata: [DONE]\n\n';
        return http.StreamedResponse(
          Stream.value(utf8.encode(sse)),
          200,
        );
      });

      final client = NanoGptClient(settings: settings, httpClient: mockHttp);
      final provider = GenerationProvider(
        settings,
        historyStore: HistoryStore(overrideDir: tempDir),
        client: client,
      );
      provider.updateIdea(const SongIdea(rawIdea: 'A late train home in the rain'));

      final genFuture = provider.generate();
      await draftPartialArrived.future;
      await Future<void>.delayed(const Duration(milliseconds: 10));
      provider.cancelGeneration();
      await genFuture;

      expect(provider.view, AppView.generating);
      expect(provider.busy, isFalse);
      expect(provider.passes[0].status, PassStatus.done);
      expect(provider.passes[1].status, PassStatus.done);
      expect(provider.passes[2].status, PassStatus.cancelled);
      expect(provider.stoppedOrFailedPass?.id, 'draft');

      // Retry from draft
      shouldCancelOnDraft = false;
      await provider.retryFromFailedPass();

      expect(provider.view, AppView.results);
      expect(provider.result?.lyrics, '[Verse 1]\nFinal line');
      expect(provider.result?.passArtifacts['scenes'], '{"scenes":"ok"}');
      expect(provider.result?.passArtifacts['arc'], '{"arc":"ok"}');
    });
  });
}
