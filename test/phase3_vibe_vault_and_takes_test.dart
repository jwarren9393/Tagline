import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tagline/models/generation_result.dart';
import 'package:tagline/models/generation_session.dart';
import 'package:tagline/models/inspiration_dna.dart';
import 'package:tagline/models/lyric_rescue_input.dart';
import 'package:tagline/models/song_idea.dart';
import 'package:tagline/models/suno_take.dart';
import 'package:tagline/models/vibe_profile.dart';
import 'package:tagline/providers/generation_provider.dart';
import 'package:tagline/services/export_service.dart';
import 'package:tagline/services/history_store.dart';
import 'package:tagline/services/nanogpt_client.dart';
import 'package:tagline/services/secure_settings.dart';
import 'package:tagline/services/vibe_vault_store.dart';

class _FakeNanoGptClient extends NanoGptClient {
  _FakeNanoGptClient() : super(settings: SecureSettings());

  String? lastSystem;
  String? lastUser;
  String nextReply = '[Verse 1]\nUpdated line\n[Chorus]\nUpdated hook';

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
    lastSystem = system;
    lastUser = user;
    return nextReply;
  }

  @override
  void close() {}
}

void main() {
  group('VibeProfile & VibeVaultStore', () {
    late Directory tempDir;
    late VibeVaultStore store;

    setUp(() async {
      tempDir = await Directory.systemTemp.createTemp('tagline_vibe_vault_');
      store = VibeVaultStore(overrideDir: tempDir);
    });

    tearDown(() async {
      if (await tempDir.exists()) {
        await tempDir.delete(recursive: true);
      }
    });

    test('VibeProfile JSON round-trip preserves all fields', () {
      final now = DateTime.utc(2026, 12, 18, 12);
      final vibe = VibeProfile(
        id: 'v-1',
        name: 'Midnight Tape',
        createdAt: now,
        updatedAt: now,
        pinned: true,
        stylePrompt: 'warm synthwave, analog bass, 108 BPM',
        excludeStyles: 'screaming, metal',
        genreId: 'synthwave',
        moods: const ['nostalgic', 'driving'],
        dnaSummary: 'Tight 8-syllable lines with analog tape warmth',
        dnaSourceLabel: 'The Midnight — Sunset',
        bpmHint: '108 BPM',
      );

      final decoded = VibeProfile.fromJson(vibe.toJson());
      expect(decoded.id, 'v-1');
      expect(decoded.name, 'Midnight Tape');
      expect(decoded.pinned, isTrue);
      expect(decoded.stylePrompt, vibe.stylePrompt);
      expect(decoded.excludeStyles, vibe.excludeStyles);
      expect(decoded.genreId, 'synthwave');
      expect(decoded.moods, ['nostalgic', 'driving']);
      expect(decoded.dnaSummary, vibe.dnaSummary);
      expect(decoded.dnaSourceLabel, vibe.dnaSourceLabel);
      expect(decoded.bpmHint, '108 BPM');
    });

    test('VibeVaultStore CRUD and pin-first sorting', () async {
      expect(await store.loadAll(), isEmpty);

      final older = VibeProfile(
        id: 'v-old',
        name: 'Older Vibe',
        createdAt: DateTime.utc(2026, 12, 1),
        updatedAt: DateTime.utc(2026, 12, 1),
        pinned: false,
        stylePrompt: 'indie folk, acoustic guitar',
      );
      final newer = VibeProfile(
        id: 'v-new',
        name: 'Newer Vibe',
        createdAt: DateTime.utc(2026, 12, 10),
        updatedAt: DateTime.utc(2026, 12, 10),
        pinned: false,
        stylePrompt: 'neo-soul, Rhodes, 86 BPM',
      );

      await store.upsert(older);
      await store.upsert(newer);
      var all = await store.loadAll();
      expect(all.map((v) => v.id), ['v-new', 'v-old']);

      // Pin older → moves to top
      await store.upsert(older.copyWith(pinned: true));
      all = await store.loadAll();
      expect(all.map((v) => v.id), ['v-old', 'v-new']);

      await store.delete('v-new');
      all = await store.loadAll();
      expect(all.map((v) => v.id), ['v-old']);
    });

    test('applyToIdea populates New Song without overwriting rawIdea or titleHint', () {
      final vibe = VibeProfile(
        id: 'v-1',
        name: 'Dusty Soul',
        createdAt: DateTime.utc(2026, 12, 18),
        updatedAt: DateTime.utc(2026, 12, 18),
        stylePrompt: 'dusty soul, warm Rhodes, upright bass',
        excludeStyles: 'autotune, EDM drops',
        genreId: 'neo_soul',
        moods: const ['intimate', 'late-night'],
        dnaSummary: 'Conversational verses with a 4-bar lift',
        dnaSourceLabel: 'Leon Bridges — River',
        bpmHint: '84 BPM',
      );

      const idea = SongIdea(
        rawIdea: 'Closing shift at the diner after midnight',
        titleHint: 'Last Booth',
        constraints: 'Keep chorus under 4 lines',
      );

      final applied = vibe.applyToIdea(idea);
      expect(applied.rawIdea, 'Closing shift at the diner after midnight');
      expect(applied.titleHint, 'Last Booth');
      expect(applied.genreId, 'neo_soul');
      expect(applied.moods, ['intimate', 'late-night']);
      expect(applied.referenceVibes, contains('dusty soul, warm Rhodes'));
      expect(applied.referenceVibes, contains('84 BPM'));
      expect(applied.referenceVibes, contains('Leon Bridges — River'));
      expect(applied.constraints, contains('Keep chorus under 4 lines'));
      expect(applied.constraints, contains('Exclude styles: autotune, EDM drops'));
    });

    test('applyToIdea populates Rescue style/exclude without overwriting lyrics', () {
      final vibe = VibeProfile(
        id: 'v-2',
        name: '80s Arena',
        createdAt: DateTime.utc(2026, 12, 18),
        updatedAt: DateTime.utc(2026, 12, 18),
        stylePrompt: '80s heartland rock, gated snare, 122 BPM',
        excludeStyles: 'trap hi-hats',
      );

      const rescueIdea = SongIdea(
        rawIdea: 'Keep chorus punchy',
        mode: 'rescue',
        rescue: LyricRescueInput(
          title: 'Highway Sign',
          lyrics: '[Verse 1]\nOriginal line here\n[Chorus]\nOriginal hook',
          creatorNotes: 'Keep chorus punchy',
        ),
      );

      final applied = vibe.applyToIdea(rescueIdea);
      expect(applied.isRescue, isTrue);
      expect(applied.rescue?.title, 'Highway Sign');
      expect(applied.rescue?.lyrics, contains('Original line here'));
      expect(applied.rescue?.creatorNotes, 'Keep chorus punchy');
      expect(applied.rescue?.stylePrompt, '80s heartland rock, gated snare, 122 BPM');
      expect(applied.rescue?.excludeStyles, 'trap hi-hats');
    });

    test('ExportService universal backup round-trips vibes and handles missing vibes', () {
      const export = ExportService();
      final now = DateTime.utc(2026, 12, 18);
      final vibe = VibeProfile(
        id: 'v-backup',
        name: 'Backup Vibe',
        createdAt: now,
        updatedAt: now,
        stylePrompt: 'alt-country, pedal steel, 96 BPM',
      );

      final encoded = export.encodeUniversalBackup(
        settings: const {'nanogpt_model': 'test-model'},
        sessions: const [],
        vibes: [vibe],
      );
      final parsed = export.parseUniversalBackup(encoded);
      expect(parsed.vibes, hasLength(1));
      expect(parsed.vibes.first.id, 'v-backup');
      expect(parsed.vibes.first.name, 'Backup Vibe');

      // Legacy backup without vibes key
      const legacyJson = '{"format":"tagline.backup","version":1,"settings":{},"sessions":[]}';
      final legacyParsed = export.parseUniversalBackup(legacyJson);
      expect(legacyParsed.vibes, isEmpty);
    });
  });

  group('SunoTake & Refine Integration', () {
    late Directory tempDir;
    late HistoryStore historyStore;
    late VibeVaultStore vibeStore;
    late _FakeNanoGptClient fakeClient;

    setUp(() async {
      tempDir = await Directory.systemTemp.createTemp('tagline_takes_');
      historyStore = HistoryStore(overrideDir: tempDir);
      vibeStore = VibeVaultStore(overrideDir: tempDir);
      fakeClient = _FakeNanoGptClient();
    });

    tearDown(() async {
      if (await tempDir.exists()) {
        await tempDir.delete(recursive: true);
      }
    });

    test('GenerationSession JSON backward compatibility with takes', () {
      final now = DateTime.utc(2026, 12, 18);
      final legacyJson = {
        'id': 'sess-legacy',
        'createdAt': now.toIso8601String(),
        'updatedAt': now.toIso8601String(),
        'idea': const SongIdea(rawIdea: 'Rain on a tin roof').toJson(),
        'result': const GenerationResult(
          title: 'Tin Roof',
          lyrics: '[Verse 1]\nDrops fall steady',
          stylePrompt: 'acoustic folk',
        ).toJson(),
      };

      final legacy = GenerationSession.fromJson(legacyJson);
      expect(legacy.takes, isEmpty);

      final take = SunoTake(
        id: 't-1',
        urlOrLabel: 'https://suno.com/song/abc',
        createdAt: now,
        status: SunoTakeStatus.needsWork,
        issueTags: const ['Chorus buried', 'Bridge rushed'],
        notes: 'Bridge enters half a beat early',
      );
      final withTake = legacy.copyWith(takes: [take]);
      final roundTripped = GenerationSession.fromJson(withTake.toJson());
      expect(roundTripped.takes, hasLength(1));
      expect(roundTripped.takes.first.urlOrLabel, 'https://suno.com/song/abc');
      expect(roundTripped.takes.first.status, SunoTakeStatus.needsWork);
      expect(roundTripped.takes.first.issueTags, ['Chorus buried', 'Bridge rushed']);
      expect(roundTripped.takes.first.notes, 'Bridge enters half a beat early');
    });

    test('GenerationProvider tracks takes, persists, and feeds into Refine & More Specific', () async {
      final provider = GenerationProvider(
        SecureSettings(),
        historyStore: historyStore,
        vibeVaultStore: vibeStore,
        client: fakeClient,
      );

      final now = DateTime.utc(2026, 12, 18);
      await provider.openSession(
        GenerationSession(
          id: 'sess-1',
          createdAt: now,
          updatedAt: now,
          idea: const SongIdea(
            rawIdea: 'Late-night diner coffee',
            inspirationArtist: 'The Midnight',
            inspirationSong: 'Sunset',
            inspirationDna: InspirationDna(
              sourceFingerprint: 'fp',
              summary: 'Warm analog synthwave',
              audioProfile: AudioProfile(source: 'deezer', bpm: 108),
            ),
          ),
          result: const GenerationResult(
            title: 'Counter Seat',
            lyrics: '[Verse 1]\nNeon buzzes on the glass\n[Chorus]\nStay until morning',
            stylePrompt: 'synthwave, warm pads, 108 BPM',
            excludeStyles: 'screaming',
          ),
        ),
      );

      // Save current result to Vibe Vault
      final savedVibe = await provider.saveCurrentResultToVibeVault(
        name: 'Diner Synth',
        pinned: true,
      );
      expect(savedVibe, isNotNull);
      expect(savedVibe!.bpmHint, '108 BPM');
      expect(savedVibe.dnaSourceLabel, 'The Midnight — Sunset');
      expect(provider.vibeVault, hasLength(1));

      // Add a needsWork take
      final take = await provider.addSunoTake(
        urlOrLabel: 'https://suno.com/song/123',
        status: SunoTakeStatus.needsWork,
        issueTags: const ['Chorus buried', 'Sloppy ending'],
        notes: 'Outro repeats too long',
      );
      expect(provider.sunoTakes, hasLength(1));

      // Persisted into HistoryStore
      final stored = await historyStore.loadAll();
      expect(stored.first.takes, hasLength(1));
      expect(stored.first.takes.first.id, take.id);

      // Send take feedback to Refine
      await provider.sendTakeFeedbackToRefine(take: take);
      expect(fakeClient.lastUser, contains('SUNO TAKES & ISSUES:'));
      expect(fakeClient.lastUser, contains('Chorus buried'));
      expect(fakeClient.lastUser, contains('Outro repeats too long'));

      // Make more specific also receives take feedback context
      await provider.makeMoreSpecific();
      expect(fakeClient.lastUser, contains('SUNO TAKES & ISSUES:'));
      expect(fakeClient.lastUser, contains('Sloppy ending'));

      // Remove take
      await provider.removeSunoTake(take.id);
      expect(provider.sunoTakes, isEmpty);
    });
  });
}
