import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tagline/models/generation_result.dart';
import 'package:tagline/models/generation_session.dart';
import 'package:tagline/models/lyric_rescue_input.dart';
import 'package:tagline/models/song_idea.dart';
import 'package:tagline/providers/generation_provider.dart';
import 'package:tagline/services/app_paths.dart';
import 'package:tagline/services/cliche_detector.dart';
import 'package:tagline/services/history_store.dart';
import 'package:tagline/services/line_lock_service.dart';
import 'package:tagline/services/lyric_pipeline.dart';
import 'package:tagline/services/nanogpt_client.dart';
import 'package:tagline/services/secure_settings.dart';
import 'package:tagline/services/suno_limits.dart';
import 'package:tagline/services/syllable_analyzer.dart';
import 'package:tagline/widgets/lyric_diff_view.dart';

class _MockNanoGptClient extends NanoGptClient {
  _MockNanoGptClient({
    required super.settings,
    required this.handler,
  });

  final Future<String> Function(
    int callIndex, {
    required String system,
    required String user,
  }) handler;

  int _calls = 0;
  final List<String> userPrompts = [];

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
    userPrompts.add(user);
    return handler(_calls++, system: system, user: user);
  }
}

void main() {
  late Directory tempDir;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('tagline_phase2_');
    await AppPaths.init(overrideRoot: tempDir);
  });

  tearDown(() async {
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  group('SongVersion & LockedLine JSON compatibility', () {
    test('legacy GenerationSession JSON loads with empty versions and locks',
        () {
      final legacyJson = {
        'id': 'legacy-1',
        'createdAt': '2026-11-01T12:00:00.000Z',
        'updatedAt': '2026-11-01T12:00:00.000Z',
        'idea': {'rawIdea': 'Rainy highway'},
        'result': {
          'lyrics': '[Verse 1]\nLine one',
          'stylePrompt': 'indie folk',
        },
      };

      final session = GenerationSession.fromJson(legacyJson);
      expect(session.versions, isEmpty);
      expect(session.currentVersionId, isNull);
      expect(session.lockedLines, isEmpty);
    });

    test('GenerationSession round-trips versions, currentVersionId, lockedLines',
        () {
      final now = DateTime.utc(2026, 12, 18, 10, 0);
      final session = GenerationSession(
        id: 's-1',
        createdAt: now,
        updatedAt: now,
        idea: const SongIdea(rawIdea: 'Late train'),
        result: const GenerationResult(
          title: 'Last Car',
          lyrics: '[Verse 1]\nTicket in my coat',
          stylePrompt: 'warm acoustic',
        ),
        versions: [
          SongVersion(
            id: 'v-1',
            createdAt: now,
            label: 'Initial draft',
            lyrics: '[Verse 1]\nTicket in my coat',
            stylePrompt: 'warm acoustic',
            title: 'Last Car',
          ),
        ],
        currentVersionId: 'v-1',
        lockedLines: const [
          LockedLine(
            text: 'Ticket in my coat',
            sectionTag: '[Verse 1]',
            lineIndex: 1,
            sectionLineIndex: 0,
          ),
        ],
      );

      final decoded = GenerationSession.fromJson(session.toJson());
      expect(decoded.versions, hasLength(1));
      expect(decoded.versions.first.label, 'Initial draft');
      expect(decoded.currentVersionId, 'v-1');
      expect(decoded.lockedLines, hasLength(1));
      expect(decoded.lockedLines.first.text, 'Ticket in my coat');
    });
  });

  group('In-song version history & undo/redo', () {
    test('records versions on mutations, supports undo/redo, and caps at 20',
        () async {
      final settings = SecureSettings();
      await settings.setApiKey('test-key');
      await settings.setModel('test-model');

      var step = 0;
      final client = _MockNanoGptClient(
        settings: settings,
        handler: (_, {required system, required user}) async {
          step++;
          return '[Verse 1]\nSpecific line $step\n[Chorus]\nHook line';
        },
      );
      final provider = GenerationProvider(
        settings,
        historyStore: HistoryStore(),
        client: client,
      );

      final legacy = GenerationSession(
        id: 'sess-undo',
        createdAt: DateTime.utc(2026, 12, 18),
        updatedAt: DateTime.utc(2026, 12, 18),
        idea: const SongIdea(rawIdea: 'Test song'),
        result: const GenerationResult(
          title: 'Test',
          lyrics: '[Verse 1]\nOriginal line\n[Chorus]\nHook line',
          stylePrompt: 'indie rock',
        ),
      );
      await provider.openSession(legacy);
      expect(provider.versions, hasLength(1));
      expect(provider.versions.first.label, 'Initial draft');
      expect(provider.canUndo, isFalse);

      await provider.makeMoreSpecific();
      expect(provider.versions, hasLength(2));
      expect(provider.versions.last.label, 'More specific');
      expect(provider.canUndo, isTrue);
      expect(provider.canRedo, isFalse);

      provider.undoVersion();
      expect(provider.result?.lyrics, contains('Original line'));
      expect(provider.canUndo, isFalse);
      expect(provider.canRedo, isTrue);

      provider.redoVersion();
      expect(provider.result?.lyrics, contains('Specific line 1'));

      // Push 22 more mutations to verify cap at 20 while preserving Initial draft.
      for (var i = 0; i < 22; i++) {
        await provider.makeMoreSpecific();
      }
      expect(provider.versions.length, 20);
      expect(provider.versions.first.label, 'Initial draft');
      expect(provider.versions.last.lyrics, contains('Specific line 23'));
    });
  });

  group('Line locking & restoration', () {
    test('LineLockService restores drifted locked lines in their section', () {
      const locks = [
        LockedLine(
          text: 'Your spare key burns inside my hand',
          sectionTag: '[Verse 1]',
          lineIndex: 2,
          sectionLineIndex: 1,
        ),
      ];
      const drifted = '''
[Verse 1]
Parking lot still smells like rain
The metal key is warm inside my palm
I almost turned around again

[Chorus]
Leave the porch light on''';

      final restored = LineLockService.restoreLockedLines(drifted, locks);
      expect(restored, contains('Your spare key burns inside my hand'));
      expect(restored, isNot(contains('The metal key is warm inside my palm')));
      expect(restored, contains('Parking lot still smells like rain'));
    });

    test('LyricPipeline.makeMoreSpecific & rescue inject and preserve locks',
        () async {
      final settings = SecureSettings();
      await settings.setApiKey('test-key');
      await settings.setModel('test-model');

      final client = _MockNanoGptClient(
        settings: settings,
        handler: (idx, {required system, required user}) async {
          if (system.contains('diagnostician')) {
            return '{"summary":"ok","keep":["hook"],"fix":["v1"],"structure_notes":"keep"}';
          }
          if (system.contains('optimizer')) {
            return '{"title":"Locked Song","lyrics":"[Verse 1]\\nCompletely rewritten line\\nSecond line\\n[Chorus]\\nKept chorus hook","notes":"ok"}';
          }
          if (system.contains('Style')) {
            return '{"style":"indie folk, acoustic","exclude_styles":"edm"}';
          }
          return '[Verse 1]\nCompletely rewritten line\nSecond line\n[Chorus]\nKept chorus hook';
        },
      );

      final pipeline = LyricPipeline(client);
      const locks = [
        LockedLine(
          text: 'My locked verse opener',
          sectionTag: '[Verse 1]',
          lineIndex: 1,
          sectionLineIndex: 0,
        ),
      ];

      final specificOut = await pipeline.makeMoreSpecific(
        '[Verse 1]\nMy locked verse opener\nSecond line\n[Chorus]\nKept chorus hook',
        lockedLines: locks,
      );
      expect(client.userPrompts.first, contains('LOCKED LINES'));
      expect(client.userPrompts.first, contains('My locked verse opener'));
      expect(specificOut, contains('My locked verse opener'));

      final rescueOut = await pipeline.rescue(
        input: const LyricRescueInput(
          lyrics:
              '[Verse 1]\nMy locked verse opener\nSecond line that is long enough to pass\n[Chorus]\nKept chorus hook',
        ),
        lockedLines: locks,
      );
      expect(rescueOut.lyrics, contains('My locked verse opener'));
    });
  });

  group('Before/After diff & section revert', () {
    test('computes diff and reverts a single section cleanly', () {
      const before = '''
[Verse 1]
Old verse line one
Old verse line two

[Chorus]
Old chorus hook''';
      const after = '''
[Verse 1]
New verse line one
Old verse line two

[Chorus]
New chorus hook''';

      final diff = LyricDiff.compute(before, after);
      expect(diff.any((d) => d.kind == DiffLineKind.removed), isTrue);
      expect(diff.any((d) => d.kind == DiffLineKind.added), isTrue);

      final reverted = LyricDiff.revertSection(
        beforeLyrics: before,
        currentLyrics: after,
        sectionTag: '[Verse 1]',
      );
      expect(reverted, contains('Old verse line one'));
      expect(reverted, contains('New chorus hook'));
    });
  });

  group('Inline syllables, clichés & Suno character gauges', () {
    test('SyllableAnalyzer.analyzeLines flags outlier lines', () {
      const lyrics = '''
[Verse 1]
Short line here
Another short line
This line is extraordinarily long and has way too many syllables to sing smoothly''';
      final metrics = SyllableAnalyzer.analyzeLines(lyrics);
      expect(metrics[1]?.isOutlier, isFalse);
      expect(metrics[3]?.isOutlier, isTrue);
      expect(metrics[3]!.syllables, greaterThan(12));
    });

    test('ClicheDetector.scan locates lineIndex and family for inline display',
        () {
      const lyrics = '[Verse 1]\nMy heart is broken in the neon lights';
      final hits = ClicheDetector.scan(lyrics);
      expect(hits, isNotEmpty);
      expect(hits.first.lineIndex, 2);
      expect(hits.first.familyLabel, isNotEmpty);
    });

    test('SunoLimits evaluates normal, warning, and overLimit thresholds', () {
      expect(SunoLimits.evaluateStyle('a' * 500).level, CharGaugeLevel.normal);
      expect(SunoLimits.evaluateStyle('a' * 900).level, CharGaugeLevel.warning);
      expect(
          SunoLimits.evaluateStyle('a' * 1001).level, CharGaugeLevel.overLimit);

      expect(
          SunoLimits.evaluateExclude('a' * 950).level, CharGaugeLevel.warning);
      expect(
          SunoLimits.evaluateLyrics('a' * 4500).level, CharGaugeLevel.warning);
      expect(
          SunoLimits.evaluateLyrics('a' * 5001).level, CharGaugeLevel.overLimit);
    });
  });
}
