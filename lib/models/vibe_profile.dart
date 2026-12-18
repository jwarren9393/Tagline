import 'lyric_rescue_input.dart';
import 'song_idea.dart';

/// Reusable sound profile (Style + Exclude + optional DNA blueprint).
/// Never stores copyrighted lyric text — only sonic/craft traits.
class VibeProfile {
  const VibeProfile({
    required this.id,
    required this.name,
    required this.createdAt,
    required this.updatedAt,
    this.pinned = false,
    this.stylePrompt = '',
    this.excludeStyles = '',
    this.genreId,
    this.moods = const [],
    this.dnaSummary,
    this.dnaSourceLabel,
    this.bpmHint,
  });

  final String id;
  final String name;
  final DateTime createdAt;
  final DateTime updatedAt;
  final bool pinned;
  final String stylePrompt;
  final String excludeStyles;
  final String? genreId;
  final List<String> moods;
  final String? dnaSummary;
  final String? dnaSourceLabel;
  final String? bpmHint;

  bool get hasDnaBlueprint =>
      (dnaSummary != null && dnaSummary!.trim().isNotEmpty) ||
      (dnaSourceLabel != null && dnaSourceLabel!.trim().isNotEmpty) ||
      (bpmHint != null && bpmHint!.trim().isNotEmpty);

  VibeProfile copyWith({
    String? id,
    String? name,
    DateTime? createdAt,
    DateTime? updatedAt,
    bool? pinned,
    String? stylePrompt,
    String? excludeStyles,
    String? genreId,
    List<String>? moods,
    String? dnaSummary,
    String? dnaSourceLabel,
    String? bpmHint,
    bool clearGenre = false,
    bool clearDna = false,
  }) {
    return VibeProfile(
      id: id ?? this.id,
      name: name ?? this.name,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      pinned: pinned ?? this.pinned,
      stylePrompt: stylePrompt ?? this.stylePrompt,
      excludeStyles: excludeStyles ?? this.excludeStyles,
      genreId: clearGenre ? null : (genreId ?? this.genreId),
      moods: moods ?? this.moods,
      dnaSummary: clearDna ? null : (dnaSummary ?? this.dnaSummary),
      dnaSourceLabel: clearDna ? null : (dnaSourceLabel ?? this.dnaSourceLabel),
      bpmHint: clearDna ? null : (bpmHint ?? this.bpmHint),
    );
  }

  /// Build a concise reference-vibes string for New Song intake without
  /// overwriting the user's raw story/idea.
  String toReferenceVibesBlock() {
    final parts = <String>[];
    if (stylePrompt.trim().isNotEmpty) {
      parts.add(stylePrompt.trim());
    }
    if (bpmHint != null &&
        bpmHint!.trim().isNotEmpty &&
        !stylePrompt.toLowerCase().contains(bpmHint!.trim().toLowerCase())) {
      parts.add('Tempo: ${bpmHint!.trim()}');
    }
    if (dnaSummary != null && dnaSummary!.trim().isNotEmpty) {
      final prefix = (dnaSourceLabel != null && dnaSourceLabel!.trim().isNotEmpty)
          ? 'DNA (${dnaSourceLabel!.trim()}): '
          : 'DNA: ';
      parts.add('$prefix${dnaSummary!.trim()}');
    }
    return parts.join('\n');
  }

  /// Apply this vibe to a [SongIdea] (New Song or Lyric Rescue) without
  /// clobbering unrelated fields like rawIdea, titleHint, or pasted lyrics.
  SongIdea applyToIdea(SongIdea target) {
    if (target.isRescue) {
      final existing = target.rescue ?? const LyricRescueInput();
      final nextStyle = stylePrompt.trim().isNotEmpty
          ? stylePrompt.trim()
          : existing.stylePrompt;
      final nextExclude = excludeStyles.trim().isNotEmpty
          ? excludeStyles.trim()
          : existing.excludeStyles;
      return target.copyWith(
        genreId: genreId ?? target.genreId,
        moods: moods.isNotEmpty ? List<String>.from(moods) : target.moods,
        rescue: existing.copyWith(
          stylePrompt: nextStyle,
          excludeStyles: nextExclude,
        ),
      );
    }

    final refBlock = toReferenceVibesBlock();
    var nextConstraints = target.constraints.trim();
    final excl = excludeStyles.trim();
    if (excl.isNotEmpty) {
      final avoidLine = 'Exclude styles: $excl';
      if (!nextConstraints.toLowerCase().contains(excl.toLowerCase())) {
        nextConstraints = nextConstraints.isEmpty
            ? avoidLine
            : '$nextConstraints\n$avoidLine';
      }
    }

    return target.copyWith(
      genreId: genreId ?? target.genreId,
      moods: moods.isNotEmpty ? List<String>.from(moods) : target.moods,
      referenceVibes: refBlock.isNotEmpty ? refBlock : target.referenceVibes,
      constraints: nextConstraints,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'createdAt': createdAt.toUtc().toIso8601String(),
        'updatedAt': updatedAt.toUtc().toIso8601String(),
        'pinned': pinned,
        'stylePrompt': stylePrompt,
        'excludeStyles': excludeStyles,
        if (genreId != null) 'genreId': genreId,
        'moods': moods,
        if (dnaSummary != null && dnaSummary!.trim().isNotEmpty)
          'dnaSummary': dnaSummary,
        if (dnaSourceLabel != null && dnaSourceLabel!.trim().isNotEmpty)
          'dnaSourceLabel': dnaSourceLabel,
        if (bpmHint != null && bpmHint!.trim().isNotEmpty) 'bpmHint': bpmHint,
      };

  factory VibeProfile.fromJson(Map<String, dynamic> json) {
    final now = DateTime.now().toUtc();
    return VibeProfile(
      id: '${json['id'] ?? ''}',
      name: '${json['name'] ?? 'Untitled Vibe'}',
      createdAt: DateTime.tryParse('${json['createdAt'] ?? ''}') ?? now,
      updatedAt: DateTime.tryParse('${json['updatedAt'] ?? ''}') ?? now,
      pinned: json['pinned'] as bool? ?? false,
      stylePrompt: json['stylePrompt'] as String? ?? '',
      excludeStyles: json['excludeStyles'] as String? ?? '',
      genreId: json['genreId'] as String?,
      moods: (json['moods'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .where((e) => e.trim().isNotEmpty)
              .toList() ??
          const [],
      dnaSummary: json['dnaSummary'] as String?,
      dnaSourceLabel: json['dnaSourceLabel'] as String?,
      bpmHint: json['bpmHint'] as String?,
    );
  }
}
