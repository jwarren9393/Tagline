import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:uuid/uuid.dart';

import 'dart:convert';

import '../models/generation_result.dart';
import '../models/generation_session.dart';
import '../models/inspiration_dna.dart';
import '../models/lyric_rescue_input.dart';
import '../models/song_idea.dart';
import '../prompts/system_prompts.dart';
import '../services/export_service.dart';
import '../services/history_store.dart';
import '../services/inspiration_dna_service.dart';
import '../services/llm_judge.dart';
import '../services/lyric_pipeline.dart';
import '../services/nanogpt_client.dart';
import '../services/prompt_eval.dart';
import '../services/secure_settings.dart';
import 'settings_provider.dart';

enum AppView { idea, rescue, generating, results }

class ChatTurn {
  const ChatTurn({required this.role, required this.text});
  final String role; // user | assistant
  final String text;
}

class GenerationProvider extends ChangeNotifier {
  GenerationProvider(
    SecureSettings settings, {
    HistoryStore? historyStore,
    PromptEval? promptEval,
    ExportService? exportService,
  })  : _client = NanoGptClient(settings: settings),
        _history = historyStore ?? HistoryStore(),
        _eval = promptEval ?? const PromptEval(),
        _export = exportService ?? const ExportService() {
    _pipeline = LyricPipeline(_client);
    _judge = LlmJudge(_client);
  }

  final NanoGptClient _client;
  late final LyricPipeline _pipeline;
  late final LlmJudge _judge;
  final HistoryStore _history;
  final PromptEval _eval;
  final ExportService _export;
  final _uuid = const Uuid();

  AppView view = AppView.idea;
  SongIdea _newIdea = const SongIdea(rawIdea: '');
  SongIdea _rescueIdea = const SongIdea(
    rawIdea: '',
    mode: 'rescue',
    rescue: LyricRescueInput(),
  );
  SongIdea _sessionIdea = const SongIdea(rawIdea: '');
  AppView _generatingReturnView = AppView.idea;

  SongIdea get idea => switch (view) {
        AppView.idea => _newIdea,
        AppView.rescue => _rescueIdea,
        AppView.results => _sessionIdea,
        AppView.generating => _generatingReturnView == AppView.results
            ? _sessionIdea
            : (_generatingReturnView == AppView.rescue
                ? _rescueIdea
                : _newIdea),
      };

  SongIdea get newIdea => _newIdea;
  SongIdea get rescueIdea => _rescueIdea;
  SongIdea get sessionIdea => _sessionIdea;
  bool get hasActiveSession => result != null;

  GenerationResult? result;
  List<PipelinePass> passes = LyricPipeline.initialPasses();
  LyricFeedback? feedback;
  EvalSummary? evalSummary;
  String? error;
  bool busy = false;
  List<ChatTurn> chat = [];
  String? selectedSectionTag;

  String? currentSessionId;
  List<GenerationSession> history = [];
  bool historyLoaded = false;
  List<String> sessionTags = [];
  String sunoFeedback = '';
  String llmJudgeNotes = '';
  AbComparison? abComparison;

  /// Bumped when idea is loaded into the intake form so controllers resync.
  int ideaEditToken = 0;

  String historyQuery = '';
  String? historyTagFilter;

  DateTime _lastStreamNotify = DateTime.fromMillisecondsSinceEpoch(0);

  List<GenerationSession> get filteredHistory {
    final q = historyQuery.trim().toLowerCase();
    return history.where((s) {
      if (historyTagFilter != null &&
          historyTagFilter!.isNotEmpty &&
          !s.tags.contains(historyTagFilter)) {
        return false;
      }
      if (q.isEmpty) return true;
      final hay = [
        s.displayTitle,
        s.idea.rawIdea,
        s.result.lyrics,
        s.result.stylePrompt,
        s.sunoFeedback,
        ...s.tags,
      ].join(' ').toLowerCase();
      return hay.contains(q);
    }).toList();
  }

  Set<String> get allHistoryTags {
    final tags = <String>{};
    for (final s in history) {
      tags.addAll(s.tags);
    }
    return tags;
  }

  Future<void> loadHistory() async {
    history = await _history.loadAll();
    historyLoaded = true;
    notifyListeners();
  }

  void setHistoryQuery(String value) {
    historyQuery = value;
    notifyListeners();
  }

  void setHistoryTagFilter(String? tag) {
    historyTagFilter = tag;
    notifyListeners();
  }

  void _setActiveIdea(SongIdea next) {
    switch (view) {
      case AppView.idea:
        _newIdea = next.copyWith(mode: 'generate');
      case AppView.rescue:
        _rescueIdea = next.copyWith(mode: 'rescue');
      case AppView.results:
        _sessionIdea = next;
      case AppView.generating:
        if (_generatingReturnView == AppView.results) {
          _sessionIdea = next;
        } else if (_generatingReturnView == AppView.rescue) {
          _rescueIdea = next.copyWith(mode: 'rescue');
        } else {
          _newIdea = next.copyWith(mode: 'generate');
        }
    }
  }

  void updateIdea(SongIdea next) {
    // Drop stale DNA when inspiration sources change.
    if (next.hasInspirationSource &&
        next.inspirationDna != null &&
        next.inspirationDna!.sourceFingerprint != next.inspirationFingerprint) {
      _setActiveIdea(next.copyWith(clearInspirationDna: true));
    } else if (!next.hasInspirationSource && next.inspirationDna != null) {
      _setActiveIdea(next.copyWith(clearInspirationDna: true));
    } else {
      _setActiveIdea(next);
    }
    notifyListeners();
  }

  /// Extract abstract inspiration DNA without running the full lyric pipeline.
  Future<void> extractInspirationDna() async {
    if (!idea.hasInspirationSource) {
      error =
          'Add an artist, song title, and/or a short lyrics excerpt for inspiration.';
      notifyListeners();
      return;
    }
    busy = true;
    error = null;
    notifyListeners();
    try {
      final dna = await _pipeline.extractInspirationDna(
        artist: idea.inspirationArtist,
        song: idea.inspirationSong,
        lyricsExcerpt: idea.inspirationLyricsExcerpt,
      );
      _setActiveIdea(idea.copyWith(inspirationDna: dna));
    } on InspirationDnaException catch (e) {
      error = e.message;
    } catch (e) {
      error = e.toString();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  void _notifyStreamThrottled() {
    final now = DateTime.now();
    if (now.difference(_lastStreamNotify).inMilliseconds >= 40) {
      _lastStreamNotify = now;
      notifyListeners();
    }
  }

  void showGenerateMode() {
    error = null;
    view = AppView.idea;
    ideaEditToken++;
    notifyListeners();
  }

  void showRescueMode() {
    error = null;
    view = AppView.rescue;
    ideaEditToken++;
    notifyListeners();
  }

  void showSessionMode() {
    error = null;
    view = AppView.results;
    ideaEditToken++;
    notifyListeners();
  }

  void clearNewIdea() {
    error = null;
    _newIdea = const SongIdea(rawIdea: '');
    ideaEditToken++;
    notifyListeners();
  }

  void clearRescueIdea() {
    error = null;
    _rescueIdea = const SongIdea(
      rawIdea: '',
      mode: 'rescue',
      rescue: LyricRescueInput(),
    );
    ideaEditToken++;
    notifyListeners();
  }

  Future<void> generate({bool createNewSession = true}) async {
    final sourceIdea = createNewSession ? _newIdea : _sessionIdea;
    if (sourceIdea.isRescue) {
      await rescueLyrics(createNewSession: createNewSession);
      return;
    }
    if (!sourceIdea.isValid) {
      error = 'Enter a song idea (at least a short sentence).';
      notifyListeners();
      return;
    }
    final returnView = createNewSession ? AppView.idea : AppView.results;
    _generatingReturnView = returnView;
    _sessionIdea = sourceIdea;
    busy = true;
    error = null;
    result = null;
    feedback = null;
    evalSummary = null;
    llmJudgeNotes = '';
    abComparison = null;
    chat = [];
    if (createNewSession) {
      currentSessionId = null;
      sessionTags = [];
      // keep sunoFeedback only if regenerating same session — cleared for new
      sunoFeedback = '';
    }
    passes = LyricPipeline.initialPasses(
      withInspiration: sourceIdea.hasInspirationSource,
    );
    view = AppView.generating;
    notifyListeners();

    try {
      final out = await _pipeline.generate(
        idea: sourceIdea,
        onProgress: (p) {
          passes = p;
          _notifyStreamThrottled();
        },
      );
      notifyListeners();

      final inspRaw = out.passArtifacts['inspiration'];
      if (inspRaw != null && inspRaw.trim().isNotEmpty) {
        try {
          final dna = InspirationDna.fromJson(
            Map<String, dynamic>.from(jsonDecode(inspRaw) as Map),
          );
          _sessionIdea = _sessionIdea.copyWith(inspirationDna: dna);
        } catch (_) {
          // Keep prior idea DNA if parse fails.
        }
      }

      if (createNewSession) {
        _newIdea = const SongIdea(rawIdea: '');
      }
      result = out;
      feedback = _pipeline.feedbackFor(out.lyrics);
      evalSummary = _eval.evaluateResult(out);
      view = AppView.results;
      ideaEditToken++;
      chat = [
        ChatTurn(
          role: 'assistant',
          text: out.notes.isNotEmpty
              ? 'Ready. ${out.notes}\n\nQuality: ${evalSummary!.label}. '
                  'Your original prompt is at the top — edit & regenerate anytime.'
              : 'Ready. Quality: ${evalSummary!.label}. '
                  'Your original prompt is at the top — edit & regenerate anytime.',
        ),
      ];
      await _persistCurrent(createIfNeeded: true);
    } catch (e) {
      error = e.toString();
      view = returnView;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  /// Regenerate using the (possibly edited) idea while keeping the session.
  Future<void> regenerateFromPrompt() => generate(createNewSession: false);

  /// Remaster pasted Suno lyrics with Tagline craft (diagnose → rewrite → polish).
  Future<void> rescueLyrics({bool createNewSession = true}) async {
    final sourceIdea = createNewSession ? _rescueIdea : _sessionIdea;
    final rescue = sourceIdea.rescue;
    if (rescue == null || !rescue.isValid) {
      error = 'Paste the original lyrics (at least a short verse/chorus block).';
      notifyListeners();
      return;
    }
    final returnView = createNewSession ? AppView.rescue : AppView.results;
    _generatingReturnView = returnView;
    _sessionIdea = sourceIdea.copyWith(mode: 'rescue', rescue: rescue);
    busy = true;
    error = null;
    result = null;
    feedback = null;
    evalSummary = null;
    llmJudgeNotes = '';
    abComparison = null;
    chat = [];
    if (createNewSession) {
      currentSessionId = null;
      sessionTags = ['rescue'];
      sunoFeedback = '';
    } else if (!sessionTags.contains('rescue')) {
      sessionTags = [...sessionTags, 'rescue'];
    }
    passes = LyricPipeline.initialRescuePasses();
    view = AppView.generating;
    notifyListeners();

    try {
      final out = await _pipeline.rescue(
        input: rescue,
        onProgress: (p) {
          passes = p;
          _notifyStreamThrottled();
        },
      );
      notifyListeners();
      if (createNewSession) {
        _rescueIdea = const SongIdea(
          rawIdea: '',
          mode: 'rescue',
          rescue: LyricRescueInput(),
        );
      }
      result = out;
      feedback = _pipeline.feedbackFor(out.lyrics);
      evalSummary = _eval.evaluateResult(out);
      view = AppView.results;
      ideaEditToken++;
      chat = [
        ChatTurn(
          role: 'assistant',
          text: out.notes.isNotEmpty
              ? 'Rescue ready. ${out.notes}\n\nQuality: ${evalSummary!.label}. '
                  'Copy the pack back into Suno for a remix, cover, or reuse.'
              : 'Rescue ready. Quality: ${evalSummary!.label}. '
                  'Copy the pack back into Suno for a remix, cover, or reuse.',
        ),
      ];
      await _persistCurrent(createIfNeeded: true);
    } catch (e) {
      error = e.toString();
      view = returnView;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> runAbExperiment() async {
    if (result == null || busy) return;
    final scenes = result!.passArtifacts['scenes'];
    final arc = result!.passArtifacts['arc'];
    if (scenes == null ||
        scenes.isEmpty ||
        arc == null ||
        arc.isEmpty) {
      error =
          'A/B needs scene/arc artifacts from a full generate. Run Generate once first.';
      notifyListeners();
      return;
    }

    _generatingReturnView = AppView.results;
    busy = true;
    error = null;
    view = AppView.generating;
    passes = [
      const PipelinePass(
        id: 'ab_info',
        label: 'A/B setup',
        description: 'Reusing scene/arc; drafting variants A and B',
        status: PassStatus.done,
        output: 'Variant A = standard craft · Variant B = voice + section turns',
      ),
    ];
    notifyListeners();

    try {
      // Variant A
      final a = await _pipeline.generateLyricBranch(
        idea: idea,
        scenesJson: scenes,
        arcJson: arc,
        draftSystem: SystemPrompts.draftLyricsSystem(),
        branchLabel: 'A',
        onProgress: (p) {
          passes = [
            passes.first,
            ...p,
          ];
          _notifyStreamThrottled();
        },
      );
      final evalA = _eval.evaluate(
        lyrics: a.lyrics,
        style: result!.stylePrompt,
        exclude: result!.excludeStyles,
      );

      // Variant B
      final b = await _pipeline.generateLyricBranch(
        idea: idea,
        scenesJson: scenes,
        arcJson: arc,
        draftSystem: SystemPrompts.draftLyricsSystemVariantB(),
        branchLabel: 'B',
        onProgress: (p) {
          passes = [
            passes.first,
            ...p,
          ];
          _notifyStreamThrottled();
        },
      );
      final evalB = _eval.evaluate(
        lyrics: b.lyrics,
        style: result!.stylePrompt,
        exclude: result!.excludeStyles,
      );

      final pickB = evalB.score > evalA.score;
      final winner = pickB ? b : a;
      final winnerEval = pickB ? evalB : evalA;
      abComparison = AbComparison(
        winner: pickB ? 'B' : 'A',
        scoreA: evalA.score,
        scoreB: evalB.score,
        maxScore: evalA.maxScore,
        notes: pickB
            ? 'Kept voice/substance variant B.'
            : 'Kept standard craft variant A.',
      );

      result = result!.copyWith(
        lyrics: winner.lyrics,
        title: winner.title.isNotEmpty ? winner.title : result!.title,
        notes: winner.notes,
        passArtifacts: {
          ...result!.passArtifacts,
          'ab_a': a.lyrics,
          'ab_b': b.lyrics,
        },
      );
      evalSummary = winnerEval;
      feedback = _pipeline.feedbackFor(winner.lyrics);
      view = AppView.results;
      chat = [
        ...chat,
        ChatTurn(
          role: 'assistant',
          text:
              'A/B done. A ${evalA.score}/${evalA.maxScore} vs '
              'B ${evalB.score}/${evalB.maxScore} → kept ${abComparison!.winner}. '
              '${abComparison!.notes}',
        ),
      ];
      await _persistCurrent();
    } catch (e) {
      error = e.toString();
      view = AppView.results;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> runLlmJudge() async {
    if (result == null || busy) return;
    busy = true;
    error = null;
    notifyListeners();
    try {
      final judged = await _judge.judge(
        result: result!,
        localEvalLabel: evalSummary?.label ?? 'n/a',
      );
      llmJudgeNotes = judged.toDisplayNotes();
      chat = [
        ...chat,
        ChatTurn(role: 'assistant', text: llmJudgeNotes),
      ];
      await _persistCurrent();
    } catch (e) {
      error = e.toString();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> makeMoreSpecific() async {
    if (result == null || busy) return;
    busy = true;
    error = null;
    notifyListeners();
    try {
      final lyrics = await _pipeline.makeMoreSpecific(
        result!.lyrics,
        onToken: (acc) {
          result = result!.copyWith(lyrics: acc);
          _notifyStreamThrottled();
        },
      );
      result = result!.copyWith(lyrics: lyrics);
      feedback = _pipeline.feedbackFor(lyrics);
      evalSummary = _eval.evaluateResult(result!);
      chat = [
        ...chat,
        ChatTurn(
          role: 'assistant',
          text: 'Made lyrics more specific. ${evalSummary!.label}.',
        ),
      ];
      await _persistCurrent();
    } catch (e) {
      error = e.toString();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> regenerateSelectedSection() async {
    if (result == null || busy) return;
    final tag = selectedSectionTag;
    if (tag == null || tag.isEmpty) {
      error = 'Select a section tag to regenerate.';
      notifyListeners();
      return;
    }
    busy = true;
    error = null;
    notifyListeners();
    try {
      final lyrics = await _pipeline.regenerateSection(
        lyrics: result!.lyrics,
        sectionTag: tag,
        onToken: (acc) {
          result = result!.copyWith(lyrics: acc);
          _notifyStreamThrottled();
        },
      );
      result = result!.copyWith(lyrics: lyrics);
      feedback = _pipeline.feedbackFor(lyrics);
      evalSummary = _eval.evaluateResult(result!);
      chat = [
        ...chat,
        ChatTurn(
          role: 'assistant',
          text: 'Regenerated $tag. ${evalSummary!.label}.',
        ),
      ];
      await _persistCurrent();
    } catch (e) {
      error = e.toString();
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  void setLyricsLocally(String lyrics) {
    if (result == null) return;
    result = result!.copyWith(lyrics: lyrics);
    feedback = _pipeline.feedbackFor(lyrics);
    notifyListeners();
  }

  void setStyleLocally(String style) {
    if (result == null) return;
    result = result!.copyWith(stylePrompt: style);
    notifyListeners();
  }

  void setExcludeLocally(String exclude) {
    if (result == null) return;
    result = result!.copyWith(excludeStyles: exclude);
    notifyListeners();
  }

  void setSunoFeedback(String value) {
    sunoFeedback = value;
    notifyListeners();
  }

  void setSessionTags(List<String> tags) {
    sessionTags = tags
        .map((t) => t.trim())
        .where((t) => t.isNotEmpty)
        .toSet()
        .toList()
      ..sort();
    notifyListeners();
    if (result != null) {
      _persistCurrent(createIfNeeded: true);
    }
  }

  Future<void> saveEdits() async {
    if (result == null) return;
    evalSummary = _eval.evaluateResult(result!);
    await _persistCurrent(createIfNeeded: true);
    notifyListeners();
  }

  void reevaluate() {
    if (result == null) return;
    evalSummary = _eval.evaluateResult(result!);
    feedback = _pipeline.feedbackFor(result!.lyrics);
    notifyListeners();
  }

  Future<void> copyExportPack() async {
    if (result == null) return;
    final pack = _export.buildPack(idea: idea, result: result!);
    await Clipboard.setData(ClipboardData(text: pack));
  }

  /// Share Suno pack. Does not set [busy] so the UI stays responsive.
  Future<ShareOutcome> shareExportPack({Rect? sharePositionOrigin}) async {
    if (result == null) {
      throw const ExportException('Nothing to share yet.');
    }
    return _export.sharePack(
      idea: idea,
      result: result!,
      sharePositionOrigin: sharePositionOrigin,
    );
  }

  GenerationSession? get currentSessionSnapshot {
    if (result == null || currentSessionId == null) return null;
    GenerationSession? existing;
    for (final s in history) {
      if (s.id == currentSessionId) {
        existing = s;
        break;
      }
    }
    final now = DateTime.now().toUtc();
    return GenerationSession(
      id: currentSessionId!,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      idea: idea,
      result: result!,
      evalSummary: evalSummary,
      pinned: existing?.pinned ?? false,
      tags: sessionTags,
      sunoFeedback: sunoFeedback,
      llmJudgeNotes: llmJudgeNotes,
      abComparison: abComparison,
    );
  }

  Future<ShareOutcome> exportCurrentSession({
    Rect? sharePositionOrigin,
  }) async {
    await saveEdits();
    final session = currentSessionSnapshot;
    if (session == null) {
      throw const ExportException('Save a generation before exporting.');
    }
    return _export.exportSessionFile(
      session,
      sharePositionOrigin: sharePositionOrigin,
    );
  }

  Future<ShareOutcome> exportSession(
    GenerationSession session, {
    Rect? sharePositionOrigin,
  }) {
    return _export.exportSessionFile(
      session,
      sharePositionOrigin: sharePositionOrigin,
    );
  }

  Future<ShareOutcome> exportFullHistory({Rect? sharePositionOrigin}) async {
    await loadHistory();
    if (history.isEmpty) {
      throw const ExportException('History is empty.');
    }
    return _export.exportHistoryFile(
      history,
      sharePositionOrigin: sharePositionOrigin,
    );
  }

  /// Import session/history file(s) into local history (upsert by id).
  Future<int> importSessionsFromFile() async {
    final imported = await _export.pickAndParseImport();
    if (imported.isEmpty) return 0;
    history = await _history.upsertAll(imported);
    historyLoaded = true;
    notifyListeners();
    return imported.length;
  }

  /// Export all settings, model selections, favorites, API key, and sessions.
  Future<ShareOutcome> exportUniversalBackup(
    SettingsProvider settingsProvider, {
    Rect? sharePositionOrigin,
  }) async {
    await loadHistory();
    final rawSettings = await settingsProvider.settings.exportRawSettings();
    final apiKey = await settingsProvider.settings.getApiKey();
    return _export.exportUniversalBackupFile(
      settings: rawSettings,
      sessions: history,
      apiKey: apiKey,
      sharePositionOrigin: sharePositionOrigin,
    );
  }

  /// Import universal backup (settings + API key + sessions) and reload state.
  Future<({bool cancelled, int sessionCount, bool restoredSettings})>
      importUniversalBackup(SettingsProvider settingsProvider) async {
    final data = await _export.pickAndParseUniversalBackup();
    if (data == null) {
      return (cancelled: true, sessionCount: 0, restoredSettings: false);
    }
    var restoredSettings = false;
    if (data.settings.isNotEmpty) {
      await settingsProvider.settings.restoreRawSettings(data.settings);
      restoredSettings = true;
    }
    if (data.apiKey != null && data.apiKey!.trim().isNotEmpty) {
      await settingsProvider.settings.setApiKey(data.apiKey);
      restoredSettings = true;
    }
    if (restoredSettings) {
      await settingsProvider.load();
    }
    if (data.sessions.isNotEmpty) {
      history = await _history.upsertAll(data.sessions);
      historyLoaded = true;
      notifyListeners();
    }
    return (
      cancelled: false,
      sessionCount: data.sessions.length,
      restoredSettings: restoredSettings,
    );
  }

  Future<void> sendChat(String message) async {
    final msg = message.trim();
    if (msg.isEmpty || busy || result == null) return;
    busy = true;
    error = null;
    chat = [...chat, ChatTurn(role: 'user', text: msg)];
    notifyListeners();

    final context = StringBuffer()
      ..writeln('TITLE: ${result!.title}')
      ..writeln('ORIGINAL PROMPT:\n${idea.rawIdea}')
      ..writeln('LYRICS:\n${result!.lyrics}')
      ..writeln('\nSTYLE:\n${result!.stylePrompt}')
      ..writeln('\nEXCLUDE:\n${result!.excludeStyles}')
      ..writeln('\nQUALITY EVAL: ${evalSummary?.label ?? 'n/a'}');
    if (sunoFeedback.trim().isNotEmpty) {
      context.writeln('\nSUNO FEEDBACK (user notes after generating in Suno):');
      context.writeln(sunoFeedback.trim());
    }
    if (llmJudgeNotes.trim().isNotEmpty) {
      context.writeln('\nLLM JUDGE:\n$llmJudgeNotes');
    }

    try {
      chat = [...chat, const ChatTurn(role: 'assistant', text: '')];
      final reply = await _pipeline.refineChat(
        historyContext: context.toString(),
        userMessage: msg,
        onToken: (acc) {
          chat = [
            ...chat.sublist(0, chat.length - 1),
            ChatTurn(role: 'assistant', text: acc),
          ];
          _notifyStreamThrottled();
        },
      );
      chat = [
        ...chat.sublist(0, chat.length - 1),
        ChatTurn(role: 'assistant', text: reply),
      ];
    } catch (e) {
      error = e.toString();
      if (chat.isNotEmpty &&
          chat.last.role == 'assistant' &&
          chat.last.text.isEmpty) {
        chat = chat.sublist(0, chat.length - 1);
      }
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  void backToIdea({bool clearResult = false}) {
    if (clearResult) {
      result = null;
      currentSessionId = null;
    }
    view = _sessionIdea.isRescue ? AppView.rescue : AppView.idea;
    ideaEditToken++;
    notifyListeners();
  }

  /// Copy the active session's idea into New song / Lyric Rescue for a fresh run.
  void usePromptAsNewIdea() {
    final source = _sessionIdea;
    if (source.isRescue) {
      _rescueIdea = source.copyWith(mode: 'rescue');
      view = AppView.rescue;
    } else {
      _newIdea = source.copyWith(mode: 'generate');
      view = AppView.idea;
    }
    ideaEditToken++;
    notifyListeners();
  }

  void selectSection(String? tag) {
    selectedSectionTag = tag;
    notifyListeners();
  }

  Future<void> openSession(GenerationSession session) async {
    currentSessionId = session.id;
    _sessionIdea = session.idea;
    result = session.result;
    evalSummary = session.evalSummary ?? _eval.evaluateResult(session.result);
    feedback = _pipeline.feedbackFor(session.result.lyrics);
    sessionTags = List<String>.from(session.tags);
    sunoFeedback = session.sunoFeedback;
    llmJudgeNotes = session.llmJudgeNotes;
    abComparison = session.abComparison;
    chat = [
      ChatTurn(
        role: 'assistant',
        text:
            'Restored “${session.displayTitle}”. Quality: ${evalSummary!.label}.',
      ),
    ];
    view = AppView.results;
    ideaEditToken++;
    notifyListeners();
  }

  /// Open only the prompt into intake (reuse / tweak for a new run).
  void reusePromptFromSession(GenerationSession session) {
    if (session.idea.isRescue) {
      _rescueIdea = session.idea.copyWith(mode: 'rescue');
      view = AppView.rescue;
    } else {
      _newIdea = session.idea.copyWith(mode: 'generate');
      view = AppView.idea;
    }
    ideaEditToken++;
    notifyListeners();
  }

  Future<void> deleteSession(String id) async {
    history = await _history.delete(id);
    if (currentSessionId == id) {
      currentSessionId = null;
    }
    notifyListeners();
  }

  Future<void> togglePin(GenerationSession session) async {
    final updated = session.copyWith(
      pinned: !session.pinned,
      updatedAt: DateTime.now().toUtc(),
    );
    history = await _history.upsert(updated);
    notifyListeners();
  }

  Future<void> _persistCurrent({bool createIfNeeded = false}) async {
    if (result == null) return;
    final now = DateTime.now().toUtc();
    if (currentSessionId == null) {
      if (!createIfNeeded) return;
      currentSessionId = _uuid.v4();
      final session = GenerationSession(
        id: currentSessionId!,
        createdAt: now,
        updatedAt: now,
        idea: idea,
        result: result!,
        evalSummary: evalSummary,
        tags: sessionTags,
        sunoFeedback: sunoFeedback,
        llmJudgeNotes: llmJudgeNotes,
        abComparison: abComparison,
      );
      history = await _history.upsert(session);
      return;
    }
    GenerationSession? existing;
    for (final s in history) {
      if (s.id == currentSessionId) {
        existing = s;
        break;
      }
    }
    final session = GenerationSession(
      id: currentSessionId!,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      idea: idea,
      result: result!,
      evalSummary: evalSummary,
      pinned: existing?.pinned ?? false,
      tags: sessionTags,
      sunoFeedback: sunoFeedback,
      llmJudgeNotes: llmJudgeNotes,
      abComparison: abComparison,
    );
    history = await _history.upsert(session);
  }

  List<String> get sectionTags {
    final lyrics = result?.lyrics ?? '';
    final re = RegExp(r'^\s*(\[.+?\])\s*$', multiLine: true);
    return re.allMatches(lyrics).map((m) => m.group(1)!).toSet().toList();
  }

  @override
  void dispose() {
    _client.close();
    super.dispose();
  }
}
