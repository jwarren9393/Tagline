import 'package:flutter_test/flutter_test.dart';
import 'package:tagline/models/generation_result.dart';
import 'package:tagline/models/generation_session.dart';
import 'package:tagline/models/inspiration_dna.dart';
import 'package:tagline/models/lyric_rescue_input.dart';
import 'package:tagline/models/song_idea.dart';
import 'package:tagline/providers/generation_provider.dart';
import 'package:tagline/services/secure_settings.dart';

void main() {
  GenerationSession makeSession({
    String id = 'sess-1',
    String mode = 'generate',
  }) {
    final now = DateTime.utc(2026, 12, 18);
    return GenerationSession(
      id: id,
      createdAt: now,
      updatedAt: now,
      idea: SongIdea(
        rawIdea: 'A late-night drive through rain',
        titleHint: 'Rain on Glass',
        referenceVibes: 'warm synthwave',
        inspirationArtist: 'The Midnight',
        inspirationSong: 'Sunset',
        inspirationDna: const InspirationDna(
          sourceFingerprint: 'fp',
          summary: 'Warm mid-tempo synthwave',
          sonicPalette: ['analog synths'],
          vocalCharacter: 'breathy',
          avoidCopying: ['Sunset'],
        ),
        mode: mode,
        rescue: mode == 'rescue'
            ? const LyricRescueInput(
                title: 'Old Track',
                lyrics: '[Verse 1]\nLine one\nLine two\n[Chorus]\nHook line',
              )
            : null,
      ),
      result: const GenerationResult(
        title: 'Rain on Glass',
        lyrics: '[Verse 1]\nWipers keep time on the glass\n[Chorus]\nHold on',
        stylePrompt: 'synthwave, analog pads, 108 BPM',
        excludeStyles: 'screaming',
      ),
    );
  }

  group('GenerationProvider workspace isolation', () {
    test('openSession does not populate New song or Lyric Rescue drafts', () async {
      final provider = GenerationProvider(SecureSettings());
      final session = makeSession();

      await provider.openSession(session);

      expect(provider.view, AppView.results);
      expect(provider.idea.rawIdea, 'A late-night drive through rain');
      expect(provider.newIdea.rawIdea, isEmpty);
      expect(provider.newIdea.titleHint, isEmpty);
      expect(provider.newIdea.inspirationDna, isNull);
      expect(provider.rescueIdea.rescue?.lyrics, isEmpty);

      provider.showGenerateMode();
      expect(provider.view, AppView.idea);
      expect(provider.idea.rawIdea, isEmpty);
      expect(provider.idea.titleHint, isEmpty);
      expect(provider.idea.inspirationDna, isNull);

      provider.showSessionMode();
      expect(provider.view, AppView.results);
      expect(provider.idea.rawIdea, 'A late-night drive through rain');
      expect(provider.result?.title, 'Rain on Glass');
    });

    test('in-progress New song draft survives opening a History session', () async {
      final provider = GenerationProvider(SecureSettings());
      provider.updateIdea(
        const SongIdea(rawIdea: 'My brand new song idea', titleHint: 'New One'),
      );

      await provider.openSession(makeSession());
      expect(provider.view, AppView.results);
      expect(provider.idea.rawIdea, 'A late-night drive through rain');

      provider.showGenerateMode();
      expect(provider.idea.rawIdea, 'My brand new song idea');
      expect(provider.idea.titleHint, 'New One');

      provider.clearNewIdea();
      expect(provider.idea.rawIdea, isEmpty);
      expect(provider.idea.titleHint, isEmpty);
      expect(provider.result?.title, 'Rain on Glass');
    });

    test('clearRescueIdea clears only rescue draft', () async {
      final provider = GenerationProvider(SecureSettings());
      await provider.openSession(makeSession());

      provider.showRescueMode();
      provider.updateIdea(
        const SongIdea(
          rawIdea: 'Rescue note',
          mode: 'rescue',
          rescue: LyricRescueInput(
            title: 'Draft Rescue',
            lyrics: '[Verse 1]\nDraft lyrics here\nMore lines',
          ),
        ),
      );
      expect(provider.idea.rescue?.lyrics, contains('Draft lyrics'));

      provider.clearRescueIdea();
      expect(provider.idea.rescue?.lyrics, isEmpty);
      expect(provider.result?.title, 'Rain on Glass');
    });

    test('usePromptAsNewIdea and reusePromptFromSession copy explicitly', () async {
      final provider = GenerationProvider(SecureSettings());
      final session = makeSession();
      await provider.openSession(session);

      provider.usePromptAsNewIdea();
      expect(provider.view, AppView.idea);
      expect(provider.idea.rawIdea, 'A late-night drive through rain');
      expect(provider.idea.titleHint, 'Rain on Glass');

      provider.clearNewIdea();
      expect(provider.idea.rawIdea, isEmpty);

      final rescueSession = makeSession(id: 'sess-2', mode: 'rescue');
      provider.reusePromptFromSession(rescueSession);
      expect(provider.view, AppView.rescue);
      expect(provider.idea.rescue?.title, 'Old Track');
    });
  });
}
