import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tagline/models/lyric_rescue_input.dart';
import 'package:tagline/models/song_idea.dart';
import 'package:tagline/models/songwriting_draft.dart';
import 'package:tagline/providers/generation_provider.dart';
import 'package:tagline/services/app_paths.dart';
import 'package:tagline/services/history_store.dart';
import 'package:tagline/services/lyric_pipeline.dart';
import 'package:tagline/services/metronome_service.dart';
import 'package:tagline/services/nanogpt_client.dart';
import 'package:tagline/services/rhyme_helper.dart';
import 'package:tagline/services/secure_settings.dart';
import 'package:tagline/services/songwriting_draft_store.dart';
import 'package:tagline/services/songwriting_helpers.dart';
import 'package:tagline/services/vibe_vault_store.dart';

class _FakeStyleClient extends NanoGptClient {
  _FakeStyleClient({required super.settings});

  final List<String> userPrompts = [];

  @override
  Future<String> chat({
    required String system,
    required String user,
    String? model,
    double temperature = 0.7,
    int? maxTokens,
    void Function(String accumulated)? onToken,
    PipelineCancellationToken? cancelToken,
  }) async {
    userPrompts.add(user);
    if (system.contains('Style prompt engineer') ||
        system.contains('Style remaster engineer')) {
      return '{"style": "Indie folk, 96 BPM, warm acoustic guitar", "exclude_styles": "trap"}';
    }
    return '[Verse 1]\nLine one in the rain\nLine two down the lane\n\n[Chorus]\nHold onto the light\nThrough the quiet night';
  }
}

void main() {
  late Directory tempDir;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('tagline_phase4_');
    await AppPaths.init(overrideRoot: tempDir);
  });

  tearDown(() async {
    AppPaths.debugReset();
    if (await tempDir.exists()) {
      try {
        await tempDir.delete(recursive: true);
      } on FileSystemException {
        // Windows may briefly hold temp directory handles after async writes.
      }
    }
  });

  group('SongwritingDraft & SongwritingDraftStore', () {
    test('serializes and deserializes with BPM/beats clamping', () {
      final now = DateTime(2026, 12, 18, 10, 30);
      final draft = SongwritingDraft(
        id: 'd1',
        title: 'Midnight Porch',
        lyrics: '[Verse 1]\nCoffee cooling on the rail',
        bpm: 96,
        beatsPerBar: 3,
        boneyardNotes: 'screen door slam',
        voiceMemoPaths: const ['/tmp/memo1.m4a'],
        targetGenreOrMood: 'Indie folk',
        createdAt: now,
        updatedAt: now,
      );

      final roundTrip = SongwritingDraft.fromJson(draft.toJson());
      expect(roundTrip.id, 'd1');
      expect(roundTrip.title, 'Midnight Porch');
      expect(roundTrip.bpm, 96);
      expect(roundTrip.beatsPerBar, 3);
      expect(roundTrip.boneyardNotes, 'screen door slam');
      expect(roundTrip.voiceMemoPaths, ['/tmp/memo1.m4a']);
      expect(roundTrip.targetGenreOrMood, 'Indie folk');

      final clamped = SongwritingDraft.fromJson({
        'id': 'd2',
        'bpm': 999,
        'beatsPerBar': 1,
      });
      expect(clamped.bpm, 240);
      expect(clamped.beatsPerBar, 2);
    });

    test('persists, sorts by updatedAt, and deletes drafts', () async {
      final store = SongwritingDraftStore(overrideDir: tempDir);
      final t1 = DateTime(2026, 12, 18, 9, 0);
      final t2 = DateTime(2026, 12, 18, 10, 0);

      await store.upsert(
        SongwritingDraft(
          id: 'old',
          title: 'Older',
          createdAt: t1,
          updatedAt: t1,
        ),
      );
      await store.upsert(
        SongwritingDraft(
          id: 'new',
          title: 'Newer',
          createdAt: t2,
          updatedAt: t2,
        ),
      );

      final loaded = await store.loadAll();
      expect(loaded.map((d) => d.id).toList(), ['new', 'old']);

      final afterDelete = await store.delete('new');
      expect(afterDelete.map((d) => d.id).toList(), ['old']);
    });
  });

  group('Metronome & Tap Tempo', () {
    test('TapTempoCalculator computes BPM and resets after >2.5s pause', () {
      final calc = TapTempoCalculator();
      final t0 = DateTime(2026, 12, 18, 12, 0, 0);

      // 500ms apart => 120 BPM
      expect(calc.tap(t0), isNull);
      expect(calc.tap(t0.add(const Duration(milliseconds: 500))), 120);
      expect(calc.tap(t0.add(const Duration(milliseconds: 1000))), 120);

      // Pause 3 seconds => resets history, returns null on first new tap
      final tReset = t0.add(const Duration(seconds: 4));
      expect(calc.tap(tReset), isNull);
      // 750ms apart => 80 BPM
      expect(calc.tap(tReset.add(const Duration(milliseconds: 750))), 80);
    });

    test('WavClickGenerator emits valid RIFF/WAVE PCM header', () {
      final bytes = WavClickGenerator.generateClick(frequencyHz: 1000);
      expect(String.fromCharCodes(bytes.sublist(0, 4)), 'RIFF');
      expect(String.fromCharCodes(bytes.sublist(8, 12)), 'WAVE');
      expect(bytes.length, greaterThan(44));
    });
  });

  group('Writing, Tag, Word & Rhyme Helpers', () {
    test('insertStructureTag inserts tag with clean spacing and cursor', () {
      const initial = TextEditingValue(
        text: 'First line',
        selection: TextSelection.collapsed(offset: 10),
      );
      final afterTag = insertStructureTag(initial, '[Chorus]');
      expect(afterTag.text, 'First line\n\n[Chorus]\n');
      expect(afterTag.selection.baseOffset, afterTag.text.length);

      final afterAdlib = insertStructureTag(afterTag, '()');
      expect(afterAdlib.text, 'First line\n\n[Chorus]\n()');
      expect(afterAdlib.selection.baseOffset, afterAdlib.text.length - 1);
    });

    test('extractWordAtSelection and replaceWordRange swap word cleanly', () {
      const text = 'Walking through the night';
      final extracted = extractWordAtSelection(
        text,
        const TextSelection.collapsed(offset: 22),
      );
      expect(extracted, isNotNull);
      expect(extracted!.word, 'night');

      final replaced = replaceWordRange(
        const TextEditingValue(text: text),
        extracted.start,
        extracted.end,
        'light',
      );
      expect(replaced.text, 'Walking through the light');
    });

    test('RhymeHelper returns perfect, slant, and syllable-grouped synonyms', () {
      final res = RhymeHelper.lookup('night');
      expect(res.perfectRhymes, contains('light'));
      expect(res.synonymsBySyllables.isNotEmpty, isTrue);
      expect(res.synonymsBySyllables[1], contains('dark'));
      expect(res.synonymsBySyllables[2], contains('midnight'));
    });
  });

  group('BPM Carry-Over & Handoff', () {
    test('SongIdea and LyricRescueInput include targetBpm in prompt blocks', () {
      const idea = SongIdea(
        rawIdea: 'A late train home',
        targetBpm: 92,
      );
      expect(idea.toPromptBlock(), contains('TARGET TEMPO: 92 BPM'));

      const rescue = LyricRescueInput(
        lyrics: '[Verse 1]\nSome lyrics that are long enough for rescue mode.',
        targetBpm: 108,
      );
      expect(rescue.toPromptBlock(), contains('TARGET TEMPO: 108 BPM'));
    });

    test('GenerationProvider sends draft to Rescue and New Song with BPM', () async {
      final secure = SecureSettings();
      final provider = GenerationProvider(
        secure,
        historyStore: HistoryStore(overrideDir: tempDir),
        vibeVaultStore: VibeVaultStore(overrideDir: tempDir),
        songwritingDraftStore: SongwritingDraftStore(overrideDir: tempDir),
      );

      final draft = await provider.createSongwritingDraft(
        title: 'Porch Light',
        bpm: 98,
        beatsPerBar: 4,
      );
      provider.updateActiveDraft(
        lyrics:
            '[Verse 1]\nCoffee cooling on the porch rail\nWaiting on the morning mail',
        targetGenreOrMood: 'Indie folk',
        immediateSave: true,
      );

      final current = provider.activeDraft ?? draft;
      provider.sendDraftToRescue(current);
      expect(provider.view, AppView.rescue);
      expect(provider.rescueIdea.targetBpm, 98);
      expect(provider.rescueIdea.rescue?.targetBpm, 98);
      expect(provider.rescueIdea.rescue?.title, 'Porch Light');

      provider.sendDraftToNewSong(current);
      expect(provider.view, AppView.idea);
      expect(provider.newIdea.targetBpm, 98);
      expect(provider.newIdea.titleHint, 'Porch Light');
      expect(provider.newIdea.referenceVibes, 'Indie folk');
      await Future<void>.delayed(const Duration(milliseconds: 30));
      provider.dispose();
    });

    test('LyricPipeline passes TARGET TEMPO CONSTRAINT to style prompts', () async {
      final secure = SecureSettings();
      await secure.setApiKey('test-key');
      final fakeClient = _FakeStyleClient(settings: secure);
      final pipeline = LyricPipeline(fakeClient);

      await pipeline.generate(
        idea: const SongIdea(
          rawIdea: 'A late night drive down coast highway',
          targetBpm: 96,
        ),
        onProgress: (_) {},
      );

      final stylePromptCall = fakeClient.userPrompts
          .firstWhere((p) => p.contains('Build Style + Exclude Styles'));
      expect(stylePromptCall, contains('TARGET TEMPO CONSTRAINT: 96 BPM'));

      fakeClient.userPrompts.clear();
      await pipeline.rescue(
        input: const LyricRescueInput(
          lyrics:
              '[Verse 1]\nDriving down the highway in the pouring rain\nTrying to outrun all the quiet pain',
          targetBpm: 114,
        ),
        onProgress: (_) {},
      );

      final rescueStyleCall = fakeClient.userPrompts
          .firstWhere((p) => p.contains('Remaster Style + Exclude'));
      expect(rescueStyleCall, contains('TARGET TEMPO CONSTRAINT: 114 BPM'));
    });
  });
}
