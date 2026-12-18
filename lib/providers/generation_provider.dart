import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:uuid/uuid.dart';

import '../models/generation_result.dart';
import '../models/generation_session.dart';
import '../models/inspiration_dna.dart';
import '../models/lyric_rescue_input.dart';
import '../models/song_idea.dart';
import '../models/songwriting_draft.dart';
import '../models/suno_take.dart';
import '../models/vibe_profile.dart';
import '../prompts/system_prompts.dart';
import '../services/export_service.dart';
import '../services/history_store.dart';
import '../services/inspiration_dna_service.dart';
import '../services/line_lock_service.dart';
import '../services/llm_judge.dart';
import '../services/lyric_pipeline.dart';
import '../services/nanogpt_client.dart';
import '../services/prompt_eval.dart';
import '../services/secure_settings.dart';
import '../services/songwriting_draft_store.dart';
import '../services/vibe_vault_store.dart';
import 'settings_provider.dart';

enum AppView { idea, rescue, songwriting, generating, results }

class ChatTurn {
  const ChatTurn({required this.role, required this.text});
  final String role; // user | assistant
  final String text;
}

class GenerationProvider extends ChangeNotifier {
  GenerationProvider(
    SecureSettings settings, {
    HistoryStore? historyStore,
    VibeVaultStore? vibeVaultStore,
    SongwritingDraftStore? songwritingDraftStore,
    PromptEval? promptEval,
    ExportService? exportService,
    NanoGptClient? client,
  })  : _client = client ?? NanoGptClient(settings: settings),
        _history = historyStore ?? HistoryStore(),
        _vibeVault = vibeVaultStore ?? VibeVaultStore(),
        _draftStore = songwritingDraftStore ?? SongwritingDraftStore(),
        _eval = promptEval ?? const PromptEval(),
        _export = exportService ?? const ExportService() {
    _pipeline = LyricPipeline(_client);
    _judge = LlmJudge(_client);
  }

  final NanoGptClient _client;
  late final LyricPipeline _pipeline;
  late final LlmJudge _judge;
  final HistoryStore _history;
  final VibeVaultStore _vibeVault;
  final SongwritingDraftStore _draftStore;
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
        AppView.songwriting => _newIdea,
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

  PipelineCancellationToken? _cancelToken;
  Map<String, String> _checkpointArtifacts = {};
  bool _checkpointCreateNewSession = true;
  bool _checkpointIsRescue = false;

  PipelinePass? get stoppedOrFailedPass {
    for (final p in passes) {
      if (p.status == PassStatus.failed || p.status == PassStatus.cancelled) {
        return p;
      }
    }
    return null;
  }

  void _clearCheckpoint() {
    _cancelToken = null;
    _checkpointArtifacts = {};
    _checkpointCreateNewSession = true;
    _checkpointIsRescue = false;
  }

  String? currentSessionId;
  List<GenerationSession> history = [];
  bool historyLoaded = false;
  List<String> sessionTags = [];
  String sunoFeedback = '';
  String llmJudgeNotes = '';
  AbComparison? abComparison;

  /// In-song version snapshots (capped at 20, preserving initial + latest).
  List<SongVersion> versions = [];
  String? currentVersionId;

  /// Lines locked by the user so rewrites/rescues preserve them verbatim.
  List<LockedLine> lockedLines = [];

  /// Suno links/takes logged against the active session.
  List<SunoTake> sunoTakes = [];

  /// Saved sound profiles & Inspiration DNA blueprints.
  List<VibeProfile> vibeVault = [];
  bool vibeVaultLoaded = false;
  String vibeVaultQuery = '';

  /// Songwriting Tab drafts (stored separately from History).
  List<SongwritingDraft> songwritingDrafts = [];
  String? activeDraftId;
  bool songwritingDraftsLoaded = false;
  Timer? _draftSaveTimer;
  int draftEditToken = 0;

  SongwritingDraft? get activeDraft {
    if (songwritingDrafts.isEmpty) return null;
    if (activeDraftId != null) {
      for (final d in songwritingDrafts) {
        if (d.id == activeDraftId) return d;
      }
    }
    return songwritingDrafts.first;
  }

  Timer? _editSnapshotTimer;
  static const int _maxSongVersions = 20;

  int get currentVersionIndex => currentVersionId == null
      ? -1
      : versions.indexWhere((v) => v.id == currentVersionId);

  bool get canUndo => currentVersionIndex > 0;

  bool get canRedo =>
      currentVersionIndex >= 0 && currentVersionIndex < versions.length - 1;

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

  List<VibeProfile> get filteredVibeVault {
    final q = vibeVaultQuery.trim().toLowerCase();
    if (q.isEmpty) return vibeVault;
    return vibeVault.where((v) {
      final hay = [
        v.name,
        v.stylePrompt,
        v.excludeStyles,
        v.genreId ?? '',
        v.dnaSummary ?? '',
        v.dnaSourceLabel ?? '',
        v.bpmHint ?? '',
        ...v.moods,
      ].join(' ').toLowerCase();
      return hay.contains(q);
    }).toList();
  }

  Future<void> loadVibeVault() async {
    vibeVault = await _vibeVault.loadAll();
    vibeVaultLoaded = true;
    notifyListeners();
  }

  void setVibeVaultQuery(String value) {
    vibeVaultQuery = value;
    notifyListeners();
  }

  Future<VibeProfile> saveVibeProfile({
    required String name,
    required String stylePrompt,
    String excludeStyles = '',
    String? genreId,
    List<String> moods = const [],
    String? dnaSummary,
    String? dnaSourceLabel,
    String? bpmHint,
    bool pinned = false,
    String? existingId,
  }) async {
    final now = DateTime.now().toUtc();
    VibeProfile? prior;
    if (existingId != null) {
      for (final v in vibeVault) {
        if (v.id == existingId) {
          prior = v;
          break;
        }
      }
    }
    final profile = VibeProfile(
      id: existingId ?? _uuid.v4(),
      name: name.trim().isEmpty ? 'Untitled Vibe' : name.trim(),
      createdAt: prior?.createdAt ?? now,
      updatedAt: now,
      pinned: prior?.pinned ?? pinned,
      stylePrompt: stylePrompt.trim(),
      excludeStyles: excludeStyles.trim(),
      genreId: genreId,
      moods: List<String>.from(moods),
      dnaSummary: dnaSummary?.trim().isEmpty == true ? null : dnaSummary?.trim(),
      dnaSourceLabel:
          dnaSourceLabel?.trim().isEmpty == true ? null : dnaSourceLabel?.trim(),
      bpmHint: bpmHint?.trim().isEmpty == true ? null : bpmHint?.trim(),
    );
    vibeVault = await _vibeVault.upsert(profile);
    vibeVaultLoaded = true;
    notifyListeners();
    return profile;
  }

  Future<VibeProfile?> saveCurrentResultToVibeVault({
    required String name,
    bool pinned = false,
  }) async {
    if (result == null) return null;
    final dna = idea.inspirationDna;
    String? sourceLabel;
    if (idea.inspirationArtist.trim().isNotEmpty ||
        idea.inspirationSong.trim().isNotEmpty) {
      final parts = [
        if (idea.inspirationArtist.trim().isNotEmpty)
          idea.inspirationArtist.trim(),
        if (idea.inspirationSong.trim().isNotEmpty) idea.inspirationSong.trim(),
      ];
      sourceLabel = parts.join(' — ');
    } else if (dna != null && dna.geniusTitle.trim().isNotEmpty) {
      sourceLabel = dna.geniusTitle.trim();
    }
    final bpm = dna?.audioProfile?.hasBpm == true
        ? '${dna!.audioProfile!.bpmLabel} BPM'
        : null;
    return saveVibeProfile(
      name: name,
      stylePrompt: result!.stylePrompt,
      excludeStyles: result!.excludeStyles,
      genreId: idea.genreId,
      moods: idea.moods,
      dnaSummary: dna?.summary,
      dnaSourceLabel: sourceLabel,
      bpmHint: bpm,
      pinned: pinned,
    );
  }

  Future<void> toggleVibePin(VibeProfile profile) async {
    final updated = profile.copyWith(
      pinned: !profile.pinned,
      updatedAt: DateTime.now().toUtc(),
    );
    vibeVault = await _vibeVault.upsert(updated);
    notifyListeners();
  }

  Future<void> deleteVibeProfile(String id) async {
    vibeVault = await _vibeVault.delete(id);
    notifyListeners();
  }

  void applyVibeToNewSong(VibeProfile profile) {
    _newIdea = profile.applyToIdea(_newIdea.copyWith(mode: 'generate'));
    view = AppView.idea;
    ideaEditToken++;
    notifyListeners();
  }

  void applyVibeToRescue(VibeProfile profile) {
    _rescueIdea = profile.applyToIdea(_rescueIdea.copyWith(mode: 'rescue'));
    view = AppView.rescue;
    ideaEditToken++;
    notifyListeners();
  }

  void applyVibeToActiveIntake(VibeProfile profile) {
    if (view == AppView.rescue) {
      applyVibeToRescue(profile);
    } else {
      applyVibeToNewSong(profile);
    }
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
      case AppView.songwriting:
        _newIdea = next.copyWith(mode: 'generate');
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
    _clearCheckpoint();
    error = null;
    view = AppView.idea;
    ideaEditToken++;
    notifyListeners();
  }

  void showRescueMode() {
    _clearCheckpoint();
    error = null;
    view = AppView.rescue;
    ideaEditToken++;
    notifyListeners();
  }

  void showSessionMode() {
    _clearCheckpoint();
    error = null;
    view = AppView.results;
    ideaEditToken++;
    notifyListeners();
  }

  Future<void> showSongwritingMode() async {
    _clearCheckpoint();
    error = null;
    if (!songwritingDraftsLoaded) {
      await loadSongwritingDrafts();
    }
    if (songwritingDrafts.isEmpty) {
      await createSongwritingDraft();
    }
    view = AppView.songwriting;
    draftEditToken++;
    notifyListeners();
  }

  Future<void> loadSongwritingDrafts() async {
    songwritingDrafts = await _draftStore.loadAll();
    if (songwritingDrafts.isNotEmpty &&
        (activeDraftId == null ||
            !songwritingDrafts.any((d) => d.id == activeDraftId))) {
      activeDraftId = songwritingDrafts.first.id;
    }
    songwritingDraftsLoaded = true;
    notifyListeners();
  }

  Future<SongwritingDraft> createSongwritingDraft({
    String title = '',
    int bpm = 120,
    int beatsPerBar = 4,
  }) async {
    final now = DateTime.now();
    final draft = SongwritingDraft(
      id: _uuid.v4(),
      title: title,
      bpm: bpm,
      beatsPerBar: beatsPerBar,
      createdAt: now,
      updatedAt: now,
    );
    songwritingDrafts = await _draftStore.upsert(draft);
    activeDraftId = draft.id;
    songwritingDraftsLoaded = true;
    draftEditToken++;
    notifyListeners();
    return draft;
  }

  void selectSongwritingDraft(String id) {
    if (!songwritingDrafts.any((d) => d.id == id)) return;
    _flushDraftSave();
    activeDraftId = id;
    draftEditToken++;
    notifyListeners();
  }

  void updateActiveDraft({
    String? title,
    String? lyrics,
    int? bpm,
    int? beatsPerBar,
    String? boneyardNotes,
    List<String>? voiceMemoPaths,
    String? targetGenreOrMood,
    bool immediateSave = false,
  }) {
    final current = activeDraft;
    if (current == null) return;
    final updated = current.copyWith(
      title: title,
      lyrics: lyrics,
      bpm: bpm,
      beatsPerBar: beatsPerBar,
      boneyardNotes: boneyardNotes,
      voiceMemoPaths: voiceMemoPaths,
      targetGenreOrMood: targetGenreOrMood,
      updatedAt: DateTime.now(),
    );
    final idx = songwritingDrafts.indexWhere((d) => d.id == current.id);
    if (idx >= 0) {
      songwritingDrafts = List<SongwritingDraft>.from(songwritingDrafts)
        ..[idx] = updated;
    }
    notifyListeners();
    if (immediateSave) {
      _draftSaveTimer?.cancel();
      _persistDraft(updated);
    } else {
      _draftSaveTimer?.cancel();
      _draftSaveTimer = Timer(const Duration(milliseconds: 450), () {
        _persistDraft(updated);
      });
    }
  }

  bool _disposed = false;

  Future<void> _persistDraft(SongwritingDraft draft) async {
    songwritingDrafts = await _draftStore.upsert(draft);
    if (!_disposed) {
      notifyListeners();
    }
  }

  void _flushDraftSave() {
    if (_draftSaveTimer?.isActive ?? false) {
      _draftSaveTimer?.cancel();
      final current = activeDraft;
      if (current != null) {
        _persistDraft(current);
      }
    }
  }

  Future<void> renameSongwritingDraft(String id, String title) async {
    final idx = songwritingDrafts.indexWhere((d) => d.id == id);
    if (idx < 0) return;
    final updated = songwritingDrafts[idx].copyWith(
      title: title.trim(),
      updatedAt: DateTime.now(),
    );
    songwritingDrafts = await _draftStore.upsert(updated);
    draftEditToken++;
    notifyListeners();
  }

  Future<void> deleteSongwritingDraft(String id) async {
    _draftSaveTimer?.cancel();
    songwritingDrafts = await _draftStore.delete(id);
    if (songwritingDrafts.isEmpty) {
      await createSongwritingDraft();
      return;
    }
    if (activeDraftId == id) {
      activeDraftId = songwritingDrafts.first.id;
      draftEditToken++;
    }
    notifyListeners();
  }

  void sendDraftToRescue(SongwritingDraft draft) {
    _flushDraftSave();
    _clearCheckpoint();
    error = null;
    final notes = draft.targetGenreOrMood.trim().isNotEmpty
        ? 'Target vibe: ${draft.targetGenreOrMood.trim()}'
        : '';
    _rescueIdea = SongIdea(
      rawIdea: '',
      mode: 'rescue',
      targetBpm: draft.bpm,
      rescue: LyricRescueInput(
        title: draft.title.trim(),
        lyrics: draft.lyrics.trim(),
        creatorNotes: notes,
        targetBpm: draft.bpm,
      ),
    );
    view = AppView.rescue;
    ideaEditToken++;
    notifyListeners();
  }

  void sendDraftToNewSong(SongwritingDraft draft) {
    _flushDraftSave();
    _clearCheckpoint();
    error = null;
    final lyrics = draft.lyrics.trim();
    final boneyard = draft.boneyardNotes.trim();
    final buf = StringBuffer();
    if (lyrics.isNotEmpty) {
      buf.writeln('Build/expand around these draft lyrics:');
      buf.writeln(lyrics);
    }
    if (boneyard.isNotEmpty) {
      if (buf.isNotEmpty) buf.writeln();
      buf.writeln('Extra notes / boneyard lines:');
      buf.writeln(boneyard);
    }
    _newIdea = SongIdea(
      rawIdea: buf.toString().trim(),
      titleHint: draft.title.trim(),
      referenceVibes: draft.targetGenreOrMood.trim(),
      targetBpm: draft.bpm,
    );
    view = AppView.idea;
    ideaEditToken++;
    notifyListeners();
  }

  void clearNewTargetBpm() {
    _newIdea = _newIdea.copyWith(clearTargetBpm: true);
    ideaEditToken++;
    notifyListeners();
  }

  void clearRescueTargetBpm() {
    final current = _rescueIdea.rescue ?? const LyricRescueInput();
    _rescueIdea = _rescueIdea.copyWith(
      clearTargetBpm: true,
      rescue: current.copyWith(clearTargetBpm: true),
    );
    ideaEditToken++;
    notifyListeners();
  }

  void clearNewIdea() {
    _clearCheckpoint();
    error = null;
    _newIdea = const SongIdea(rawIdea: '');
    ideaEditToken++;
    notifyListeners();
  }

  void clearRescueIdea() {
    _clearCheckpoint();
    error = null;
    _rescueIdea = const SongIdea(
      rawIdea: '',
      mode: 'rescue',
      rescue: LyricRescueInput(),
    );
    ideaEditToken++;
    notifyListeners();
  }

  void cancelGeneration() {
    _cancelToken?.cancel();
  }

  Future<void> retryFromFailedPass() async {
    if (busy) return;
    final failed = stoppedOrFailedPass;
    if (failed == null) return;
    if (_checkpointIsRescue) {
      await rescueLyrics(
        createNewSession: _checkpointCreateNewSession,
        resumeFromPassId: failed.id,
      );
    } else {
      await generate(
        createNewSession: _checkpointCreateNewSession,
        resumeFromPassId: failed.id,
      );
    }
  }

  Future<void> restartGeneration() async {
    if (busy) return;
    final createNew = _checkpointCreateNewSession;
    final isRescue = _checkpointIsRescue;
    _clearCheckpoint();
    if (isRescue) {
      await rescueLyrics(createNewSession: createNew);
    } else {
      await generate(createNewSession: createNew);
    }
  }

  void backToEditorFromGenerating() {
    _cancelToken?.cancel();
    _clearCheckpoint();
    error = null;
    view = _generatingReturnView;
    notifyListeners();
  }

  Future<void> generate({
    bool createNewSession = true,
    String? resumeFromPassId,
  }) async {
    final sourceIdea =
        resumeFromPassId != null ? _sessionIdea : (createNewSession ? _newIdea : _sessionIdea);
    if (sourceIdea.isRescue) {
      await rescueLyrics(
        createNewSession: createNewSession,
        resumeFromPassId: resumeFromPassId,
      );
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
    _checkpointCreateNewSession = createNewSession;
    _checkpointIsRescue = false;

    final token = PipelineCancellationToken();
    _cancelToken = token;
    busy = true;
    error = null;

    if (resumeFromPassId == null) {
      _editSnapshotTimer?.cancel();
      _checkpointArtifacts = {};
      if (createNewSession) {
        result = null;
        feedback = null;
        evalSummary = null;
        llmJudgeNotes = '';
        abComparison = null;
        chat = [];
        currentSessionId = null;
        sessionTags = [];
        sunoFeedback = '';
        versions = [];
        currentVersionId = null;
        lockedLines = [];
        sunoTakes = [];
      } else {
        _flushPendingEditSnapshot();
        _ensureInitialVersionSnapshot();
      }
      passes = LyricPipeline.initialPasses(
        withInspiration: sourceIdea.hasInspirationSource,
      );
    }
    view = AppView.generating;
    notifyListeners();

    try {
      final out = await _pipeline.generate(
        idea: sourceIdea,
        resumeFromPassId: resumeFromPassId,
        existingArtifacts:
            resumeFromPassId != null ? _checkpointArtifacts : null,
        cancelToken: token,
        lockedLines: createNewSession ? const [] : lockedLines,
        onArtifacts: (artifacts) {
          _checkpointArtifacts = Map<String, String>.from(artifacts);
        },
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
      _clearCheckpoint();
      result = out;
      feedback = _pipeline.feedbackFor(out.lyrics);
      evalSummary = _eval.evaluateResult(out);
      _recordVersion(
        createNewSession ? 'Initial draft' : 'Regenerated',
        resetHistory: createNewSession,
      );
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
    } on PipelineCancelledException {
      error = null;
      view = AppView.generating;
    } catch (e) {
      error = e.toString();
      view = AppView.generating;
    } finally {
      if (identical(_cancelToken, token)) {
        _cancelToken = null;
      }
      busy = false;
      notifyListeners();
    }
  }

  /// Regenerate using the (possibly edited) idea while keeping the session.
  Future<void> regenerateFromPrompt() => generate(createNewSession: false);

  /// Remaster pasted Suno lyrics with Tagline craft (diagnose → rewrite → polish).
  Future<void> rescueLyrics({
    bool createNewSession = true,
    String? resumeFromPassId,
  }) async {
    final sourceIdea =
        resumeFromPassId != null ? _sessionIdea : (createNewSession ? _rescueIdea : _sessionIdea);
    final rescue = sourceIdea.rescue;
    if (rescue == null || !rescue.isValid) {
      error = 'Paste the original lyrics (at least a short verse/chorus block).';
      notifyListeners();
      return;
    }
    final returnView = createNewSession ? AppView.rescue : AppView.results;
    _generatingReturnView = returnView;
    _sessionIdea = sourceIdea.copyWith(mode: 'rescue', rescue: rescue);
    _checkpointCreateNewSession = createNewSession;
    _checkpointIsRescue = true;

    final token = PipelineCancellationToken();
    _cancelToken = token;
    busy = true;
    error = null;

    if (resumeFromPassId == null) {
      _editSnapshotTimer?.cancel();
      _checkpointArtifacts = {};
      if (createNewSession) {
        result = null;
        feedback = null;
        evalSummary = null;
        llmJudgeNotes = '';
        abComparison = null;
        chat = [];
        currentSessionId = null;
        sessionTags = ['rescue'];
        sunoFeedback = '';
        versions = [];
        currentVersionId = null;
        lockedLines = [];
        sunoTakes = [];
      } else {
        _flushPendingEditSnapshot();
        _ensureInitialVersionSnapshot();
        if (!sessionTags.contains('rescue')) {
          sessionTags = [...sessionTags, 'rescue'];
        }
      }
      passes = LyricPipeline.initialRescuePasses();
    }
    view = AppView.generating;
    notifyListeners();

    try {
      final out = await _pipeline.rescue(
        input: rescue,
        resumeFromPassId: resumeFromPassId,
        existingArtifacts:
            resumeFromPassId != null ? _checkpointArtifacts : null,
        cancelToken: token,
        lockedLines: createNewSession ? const [] : lockedLines,
        onArtifacts: (artifacts) {
          _checkpointArtifacts = Map<String, String>.from(artifacts);
        },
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
      _clearCheckpoint();
      result = out;
      feedback = _pipeline.feedbackFor(out.lyrics);
      evalSummary = _eval.evaluateResult(out);
      _recordVersion(
        createNewSession ? 'Initial rescue' : 'Rescue remaster',
        resetHistory: createNewSession,
      );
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
    } on PipelineCancelledException {
      error = null;
      view = AppView.generating;
    } catch (e) {
      error = e.toString();
      view = AppView.generating;
    } finally {
      if (identical(_cancelToken, token)) {
        _cancelToken = null;
      }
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
    _flushPendingEditSnapshot();
    _ensureInitialVersionSnapshot();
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
      _recordVersion('A/B (${abComparison!.winner})');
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
    _flushPendingEditSnapshot();
    _ensureInitialVersionSnapshot();
    busy = true;
    error = null;
    notifyListeners();
    try {
      final fbContext = _buildRefineFeedbackBlock();
      final lyrics = await _pipeline.makeMoreSpecific(
        result!.lyrics,
        lockedLines: lockedLines,
        feedbackContext: fbContext.isEmpty ? null : fbContext,
        onToken: (acc) {
          result = result!.copyWith(lyrics: acc);
          _notifyStreamThrottled();
        },
      );
      result = result!.copyWith(lyrics: lyrics);
      feedback = _pipeline.feedbackFor(lyrics);
      evalSummary = _eval.evaluateResult(result!);
      _recordVersion('More specific');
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
    _flushPendingEditSnapshot();
    _ensureInitialVersionSnapshot();
    busy = true;
    error = null;
    notifyListeners();
    try {
      final lyrics = await _pipeline.regenerateSection(
        lyrics: result!.lyrics,
        sectionTag: tag,
        lockedLines: lockedLines,
        onToken: (acc) {
          result = result!.copyWith(lyrics: acc);
          _notifyStreamThrottled();
        },
      );
      result = result!.copyWith(lyrics: lyrics);
      feedback = _pipeline.feedbackFor(lyrics);
      evalSummary = _eval.evaluateResult(result!);
      _recordVersion('Regen $tag');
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
    _ensureInitialVersionSnapshot();
    result = result!.copyWith(lyrics: lyrics);
    feedback = _pipeline.feedbackFor(lyrics);
    _scheduleEditSnapshot();
    notifyListeners();
  }

  void setStyleLocally(String style) {
    if (result == null) return;
    _ensureInitialVersionSnapshot();
    result = result!.copyWith(stylePrompt: style);
    _scheduleEditSnapshot();
    notifyListeners();
  }

  void setExcludeLocally(String exclude) {
    if (result == null) return;
    _ensureInitialVersionSnapshot();
    result = result!.copyWith(excludeStyles: exclude);
    _scheduleEditSnapshot();
    notifyListeners();
  }

  void setTitleLocally(String title) {
    if (result == null) return;
    _ensureInitialVersionSnapshot();
    result = result!.copyWith(title: title);
    _scheduleEditSnapshot();
    notifyListeners();
  }

  void _ensureInitialVersionSnapshot() {
    if (result == null || versions.isNotEmpty) return;
    final v = SongVersion(
      id: _uuid.v4(),
      createdAt: DateTime.now().toUtc(),
      label: idea.isRescue ? 'Initial rescue' : 'Initial draft',
      lyrics: result!.lyrics,
      stylePrompt: result!.stylePrompt,
      excludeStyles: result!.excludeStyles,
      title: result!.title,
    );
    versions = [v];
    currentVersionId = v.id;
  }

  void _recordVersion(String label, {bool resetHistory = false}) {
    if (result == null) return;
    final now = DateTime.now().toUtc();
    final snap = SongVersion(
      id: _uuid.v4(),
      createdAt: now,
      label: label,
      lyrics: result!.lyrics,
      stylePrompt: result!.stylePrompt,
      excludeStyles: result!.excludeStyles,
      title: result!.title,
    );
    if (resetHistory || versions.isEmpty) {
      versions = [snap];
      currentVersionId = snap.id;
      return;
    }
    if (versions.last.matchesResult(result!)) {
      currentVersionId = versions.last.id;
      return;
    }
    var next = [...versions, snap];
    if (next.length > _maxSongVersions) {
      // Keep the initial draft/rescue plus the most recent 19 snapshots.
      next = [next.first, ...next.sublist(next.length - (_maxSongVersions - 1))];
    }
    versions = next;
    currentVersionId = snap.id;
  }

  void _scheduleEditSnapshot() {
    _editSnapshotTimer?.cancel();
    _editSnapshotTimer = Timer(const Duration(milliseconds: 1200), () {
      _flushPendingEditSnapshot();
      notifyListeners();
    });
  }

  void _flushPendingEditSnapshot() {
    _editSnapshotTimer?.cancel();
    _editSnapshotTimer = null;
    if (result == null) return;
    final idx = currentVersionIndex;
    final active = idx >= 0 ? versions[idx] : null;
    if (active != null && active.matchesResult(result!)) return;
    _recordVersion('Manual edit');
  }

  void undoVersion() {
    if (!canUndo) return;
    restoreVersion(versions[currentVersionIndex - 1].id);
  }

  void redoVersion() {
    if (!canRedo) return;
    restoreVersion(versions[currentVersionIndex + 1].id);
  }

  void restoreVersion(String versionId) {
    if (result == null || busy) return;
    _editSnapshotTimer?.cancel();
    final idx = versions.indexWhere((v) => v.id == versionId);
    if (idx < 0) return;
    final target = versions[idx];
    currentVersionId = target.id;
    result = result!.copyWith(
      lyrics: target.lyrics,
      stylePrompt: target.stylePrompt,
      excludeStyles: target.excludeStyles,
      title: target.title,
    );
    feedback = _pipeline.feedbackFor(target.lyrics);
    evalSummary = _eval.evaluateResult(result!);
    ideaEditToken++;
    notifyListeners();
    _persistCurrent();
  }

  bool isLineLocked({
    required String sectionTag,
    required String text,
  }) {
    final normText = text.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    if (normText.isEmpty) return false;
    final normSec = sectionTag.trim().toLowerCase();
    return lockedLines.any(
      (l) =>
          l.normalizedText == normText &&
          (l.normalizedSection.isEmpty || l.normalizedSection == normSec),
    );
  }

  void toggleLineLock({
    required int lineIndex,
    required String sectionTag,
    required int sectionLineIndex,
    required String text,
  }) {
    final trimmed = text.trim();
    if (trimmed.isEmpty || LineLockService.tagRe.hasMatch(trimmed)) return;
    final normText = trimmed.toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    final normSec = sectionTag.trim().toLowerCase();
    final existingIdx = lockedLines.indexWhere(
      (l) =>
          l.normalizedText == normText &&
          (l.normalizedSection.isEmpty || l.normalizedSection == normSec),
    );
    if (existingIdx >= 0) {
      lockedLines = List<LockedLine>.from(lockedLines)..removeAt(existingIdx);
    } else {
      lockedLines = [
        ...lockedLines,
        LockedLine(
          text: trimmed,
          sectionTag: sectionTag.trim(),
          lineIndex: lineIndex,
          sectionLineIndex: sectionLineIndex,
        ),
      ];
    }
    notifyListeners();
    if (result != null) {
      _persistCurrent();
    }
  }

  void clearLockedLines() {
    if (lockedLines.isEmpty) return;
    lockedLines = [];
    notifyListeners();
    if (result != null) {
      _persistCurrent();
    }
  }

  void setSunoFeedback(String value) {
    sunoFeedback = value;
    notifyListeners();
  }

  Future<SunoTake> addSunoTake({
    required String urlOrLabel,
    SunoTakeStatus status = SunoTakeStatus.needsWork,
    List<String> issueTags = const [],
    String notes = '',
  }) async {
    final cleanLabel = urlOrLabel.trim().isEmpty
        ? 'Take ${sunoTakes.length + 1}'
        : urlOrLabel.trim();
    final take = SunoTake(
      id: _uuid.v4(),
      urlOrLabel: cleanLabel,
      createdAt: DateTime.now().toUtc(),
      status: status,
      issueTags: issueTags
          .map((e) => e.trim())
          .where((e) => e.isNotEmpty)
          .toList(),
      notes: notes.trim(),
    );
    sunoTakes = [take, ...sunoTakes];
    notifyListeners();
    if (result != null) {
      await _persistCurrent(createIfNeeded: true);
    }
    return take;
  }

  Future<void> updateSunoTake(SunoTake updated) async {
    final idx = sunoTakes.indexWhere((t) => t.id == updated.id);
    if (idx < 0) return;
    final next = List<SunoTake>.from(sunoTakes);
    next[idx] = updated;
    sunoTakes = next;
    notifyListeners();
    if (result != null) {
      await _persistCurrent(createIfNeeded: true);
    }
  }

  Future<void> removeSunoTake(String takeId) async {
    sunoTakes = sunoTakes.where((t) => t.id != takeId).toList();
    notifyListeners();
    if (result != null) {
      await _persistCurrent(createIfNeeded: true);
    }
  }

  String buildTakesFeedbackContext() {
    if (sunoTakes.isEmpty) return '';
    final active = sunoTakes
        .where((t) => t.status == SunoTakeStatus.needsWork)
        .toList();
    final list = active.isNotEmpty ? active : sunoTakes;
    final withDetails = list
        .where((t) => t.issueTags.isNotEmpty || t.notes.trim().isNotEmpty)
        .toList();
    if (withDetails.isEmpty) return '';
    final buf = StringBuffer('SUNO TAKES & ISSUES:');
    for (final take in withDetails.take(6)) {
      buf.write('\n${take.toRefineContextLine()}');
    }
    return buf.toString();
  }

  String _buildRefineFeedbackBlock() {
    final parts = <String>[
      if (sunoFeedback.trim().isNotEmpty)
        'SUNO FEEDBACK (user notes after generating in Suno):\n${sunoFeedback.trim()}',
      if (buildTakesFeedbackContext().isNotEmpty) buildTakesFeedbackContext(),
    ];
    return parts.join('\n\n');
  }

  Future<void> sendTakeFeedbackToRefine({SunoTake? take}) async {
    if (result == null || busy) return;
    final buf = StringBuffer();
    if (take != null) {
      buf.writeln('Fix the issues from this Suno take (${take.urlOrLabel}):');
      if (take.issueTags.isNotEmpty) {
        buf.writeln('Issues: ${take.issueTags.join(', ')}.');
      }
      if (take.notes.trim().isNotEmpty) {
        buf.writeln('Notes: ${take.notes.trim()}');
      }
    } else {
      final ctx = buildTakesFeedbackContext();
      if (ctx.isEmpty && sunoFeedback.trim().isEmpty) return;
      buf.writeln('Please revise the lyrics/style to fix these Suno take issues:');
      if (ctx.isNotEmpty) buf.writeln(ctx);
      if (sunoFeedback.trim().isNotEmpty) {
        buf.writeln('Additional notes: ${sunoFeedback.trim()}');
      }
    }
    await sendChat(buf.toString().trim());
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
    _flushPendingEditSnapshot();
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
      versions: versions,
      currentVersionId: currentVersionId,
      lockedLines: lockedLines,
      takes: sunoTakes,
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

  /// Export all settings, model selections, favorites, API key, vibes, and sessions.
  Future<ShareOutcome> exportUniversalBackup(
    SettingsProvider settingsProvider, {
    Rect? sharePositionOrigin,
  }) async {
    await loadHistory();
    await loadVibeVault();
    final rawSettings = await settingsProvider.settings.exportRawSettings();
    final apiKey = await settingsProvider.settings.getApiKey();
    return _export.exportUniversalBackupFile(
      settings: rawSettings,
      sessions: history,
      vibes: vibeVault,
      apiKey: apiKey,
      sharePositionOrigin: sharePositionOrigin,
    );
  }

  /// Import universal backup (settings + API key + vibes + sessions) and reload state.
  Future<({bool cancelled, int sessionCount, int vibeCount, bool restoredSettings})>
      importUniversalBackup(SettingsProvider settingsProvider) async {
    final data = await _export.pickAndParseUniversalBackup();
    if (data == null) {
      return (
        cancelled: true,
        sessionCount: 0,
        vibeCount: 0,
        restoredSettings: false,
      );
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
    }
    if (data.vibes.isNotEmpty) {
      vibeVault = await _vibeVault.upsertAll(data.vibes);
      vibeVaultLoaded = true;
    }
    if (data.sessions.isNotEmpty || data.vibes.isNotEmpty) {
      notifyListeners();
    }
    return (
      cancelled: false,
      sessionCount: data.sessions.length,
      vibeCount: data.vibes.length,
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
    final takesBlock = buildTakesFeedbackContext();
    if (takesBlock.isNotEmpty) {
      context.writeln('\n$takesBlock');
    }
    if (llmJudgeNotes.trim().isNotEmpty) {
      context.writeln('\nLLM JUDGE:\n$llmJudgeNotes');
    }
    final locksBlock = LineLockService.formatLocksPromptBlock(lockedLines);
    if (locksBlock.isNotEmpty) {
      context.writeln('\n$locksBlock');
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
    _editSnapshotTimer?.cancel();
    _clearCheckpoint();
    currentSessionId = session.id;
    _sessionIdea = session.idea;
    result = session.result;
    evalSummary = session.evalSummary ?? _eval.evaluateResult(session.result);
    feedback = _pipeline.feedbackFor(session.result.lyrics);
    sessionTags = List<String>.from(session.tags);
    sunoFeedback = session.sunoFeedback;
    llmJudgeNotes = session.llmJudgeNotes;
    abComparison = session.abComparison;
    versions = List<SongVersion>.from(session.versions);
    currentVersionId = session.currentVersionId;
    if (versions.isEmpty) {
      _ensureInitialVersionSnapshot();
    } else if (currentVersionId == null ||
        !versions.any((v) => v.id == currentVersionId)) {
      currentVersionId = versions.last.id;
    }
    lockedLines = List<LockedLine>.from(session.lockedLines);
    sunoTakes = List<SunoTake>.from(session.takes);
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
        versions: versions,
        currentVersionId: currentVersionId,
        lockedLines: lockedLines,
        takes: sunoTakes,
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
      versions: versions,
      currentVersionId: currentVersionId,
      lockedLines: lockedLines,
      takes: sunoTakes,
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
    _disposed = true;
    _editSnapshotTimer?.cancel();
    _draftSaveTimer?.cancel();
    _client.close();
    super.dispose();
  }
}
