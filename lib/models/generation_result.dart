/// Final (or intermediate) outputs ready for Suno Custom Mode / Studio.
class GenerationResult {
  const GenerationResult({
    required this.lyrics,
    required this.stylePrompt,
    this.excludeStyles = '',
    this.title = '',
    this.notes = '',
    this.passArtifacts = const {},
  });

  final String lyrics;
  final String stylePrompt;
  final String excludeStyles;
  final String title;
  final String notes;

  /// Named intermediate pass outputs for debugging / refinement UI.
  final Map<String, String> passArtifacts;

  GenerationResult copyWith({
    String? lyrics,
    String? stylePrompt,
    String? excludeStyles,
    String? title,
    String? notes,
    Map<String, String>? passArtifacts,
  }) {
    return GenerationResult(
      lyrics: lyrics ?? this.lyrics,
      stylePrompt: stylePrompt ?? this.stylePrompt,
      excludeStyles: excludeStyles ?? this.excludeStyles,
      title: title ?? this.title,
      notes: notes ?? this.notes,
      passArtifacts: passArtifacts ?? this.passArtifacts,
    );
  }

  static const empty = GenerationResult(
    lyrics: '',
    stylePrompt: '',
  );

  bool get hasLyrics => lyrics.trim().isNotEmpty;
  bool get hasStyle => stylePrompt.trim().isNotEmpty;

  Map<String, dynamic> toJson() => {
        'lyrics': lyrics,
        'stylePrompt': stylePrompt,
        'excludeStyles': excludeStyles,
        'title': title,
        'notes': notes,
        'passArtifacts': passArtifacts,
      };

  factory GenerationResult.fromJson(Map<String, dynamic> json) {
    final artifactsRaw = json['passArtifacts'];
    final artifacts = <String, String>{};
    if (artifactsRaw is Map) {
      artifactsRaw.forEach((k, v) {
        artifacts[k.toString()] = v?.toString() ?? '';
      });
    }
    return GenerationResult(
      lyrics: json['lyrics'] as String? ?? '',
      stylePrompt: json['stylePrompt'] as String? ?? '',
      excludeStyles: json['excludeStyles'] as String? ?? '',
      title: json['title'] as String? ?? '',
      notes: json['notes'] as String? ?? '',
      passArtifacts: artifacts,
    );
  }
}

/// Status of a single pipeline pass.
enum PassStatus { pending, running, done, failed, skipped, cancelled }

class PipelinePass {
  const PipelinePass({
    required this.id,
    required this.label,
    required this.description,
    this.status = PassStatus.pending,
    this.output = '',
    this.error,
    this.modelUsed,
  });

  final String id;
  final String label;
  final String description;
  final PassStatus status;
  final String output;
  final String? error;
  final String? modelUsed;

  PipelinePass copyWith({
    PassStatus? status,
    String? output,
    String? error,
    String? modelUsed,
  }) {
    return PipelinePass(
      id: id,
      label: label,
      description: description,
      status: status ?? this.status,
      output: output ?? this.output,
      error: error,
      modelUsed: modelUsed ?? this.modelUsed,
    );
  }
}

/// Local lyric quality feedback (cliché hits + syllable notes).
class LyricFeedback {
  const LyricFeedback({
    required this.clicheHits,
    required this.syllableNotes,
    required this.sectionSummaries,
  });

  final List<ClicheHit> clicheHits;
  final List<String> syllableNotes;
  final List<SectionSyllableSummary> sectionSummaries;

  bool get hasIssues => clicheHits.isNotEmpty || syllableNotes.isNotEmpty;
}

class ClicheHit {
  const ClicheHit({
    required this.term,
    required this.familyLabel,
    required this.line,
    required this.lineIndex,
  });

  final String term;
  final String familyLabel;
  final String line;
  final int lineIndex;
}

class SectionSyllableSummary {
  const SectionSyllableSummary({
    required this.tag,
    required this.lineCounts,
    required this.min,
    required this.max,
    required this.avg,
  });

  final String tag;
  final List<int> lineCounts;
  final int min;
  final int max;
  final double avg;

  bool get isInconsistent {
    if (lineCounts.length < 2) return false;
    return (max - min) > 4;
  }
}

/// A lightweight snapshot of a song's lyrics and Suno fields for in-song undo/history.
class SongVersion {
  const SongVersion({
    required this.id,
    required this.createdAt,
    required this.label,
    required this.lyrics,
    required this.stylePrompt,
    this.excludeStyles = '',
    this.title = '',
  });

  final String id;
  final DateTime createdAt;
  final String label;
  final String lyrics;
  final String stylePrompt;
  final String excludeStyles;
  final String title;

  bool matchesResult(GenerationResult r) =>
      lyrics == r.lyrics &&
      stylePrompt == r.stylePrompt &&
      excludeStyles == r.excludeStyles &&
      title == r.title;

  Map<String, dynamic> toJson() => {
        'id': id,
        'createdAt': createdAt.toIso8601String(),
        'label': label,
        'lyrics': lyrics,
        'stylePrompt': stylePrompt,
        'excludeStyles': excludeStyles,
        'title': title,
      };

  factory SongVersion.fromJson(Map<String, dynamic> json) {
    return SongVersion(
      id: json['id'] as String? ?? '',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0, isUtc: true),
      label: json['label'] as String? ?? 'Snapshot',
      lyrics: json['lyrics'] as String? ?? '',
      stylePrompt: json['stylePrompt'] as String? ?? '',
      excludeStyles: json['excludeStyles'] as String? ?? '',
      title: json['title'] as String? ?? '',
    );
  }
}

/// A lyric line locked by the user so rewrites/rescues preserve it verbatim.
class LockedLine {
  const LockedLine({
    required this.text,
    this.sectionTag = '',
    this.lineIndex = -1,
    this.sectionLineIndex = -1,
  });

  final String text;
  final String sectionTag;
  final int lineIndex;
  final int sectionLineIndex;

  String get normalizedText =>
      text.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');

  String get normalizedSection => sectionTag.trim().toLowerCase();

  Map<String, dynamic> toJson() => {
        'text': text,
        'sectionTag': sectionTag,
        'lineIndex': lineIndex,
        'sectionLineIndex': sectionLineIndex,
      };

  factory LockedLine.fromJson(Map<String, dynamic> json) {
    return LockedLine(
      text: json['text'] as String? ?? '',
      sectionTag: json['sectionTag'] as String? ?? '',
      lineIndex: json['lineIndex'] as int? ?? -1,
      sectionLineIndex: json['sectionLineIndex'] as int? ?? -1,
    );
  }
}
