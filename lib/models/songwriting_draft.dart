/// A hand-written songwriting draft stored in the Songwriting notebook.
class SongwritingDraft {
  const SongwritingDraft({
    required this.id,
    this.title = '',
    this.lyrics = '',
    this.bpm = 120,
    this.beatsPerBar = 4,
    this.boneyardNotes = '',
    this.voiceMemoPaths = const [],
    this.targetGenreOrMood = '',
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String title;
  final String lyrics;
  final int bpm;
  final int beatsPerBar;
  final String boneyardNotes;
  final List<String> voiceMemoPaths;
  final String targetGenreOrMood;
  final DateTime createdAt;
  final DateTime updatedAt;

  String get displayTitle {
    final t = title.trim();
    if (t.isNotEmpty) return t;
    for (final line in lyrics.split('\n')) {
      final trimmed = line.trim();
      if (trimmed.isEmpty) continue;
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) continue;
      return trimmed.length > 38 ? '${trimmed.substring(0, 38)}…' : trimmed;
    }
    return 'Untitled draft';
  }

  SongwritingDraft copyWith({
    String? id,
    String? title,
    String? lyrics,
    int? bpm,
    int? beatsPerBar,
    String? boneyardNotes,
    List<String>? voiceMemoPaths,
    String? targetGenreOrMood,
    DateTime? createdAt,
    DateTime? updatedAt,
  }) {
    return SongwritingDraft(
      id: id ?? this.id,
      title: title ?? this.title,
      lyrics: lyrics ?? this.lyrics,
      bpm: (bpm ?? this.bpm).clamp(40, 240),
      beatsPerBar: (beatsPerBar ?? this.beatsPerBar).clamp(2, 12),
      boneyardNotes: boneyardNotes ?? this.boneyardNotes,
      voiceMemoPaths: voiceMemoPaths ?? this.voiceMemoPaths,
      targetGenreOrMood: targetGenreOrMood ?? this.targetGenreOrMood,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'lyrics': lyrics,
        'bpm': bpm,
        'beatsPerBar': beatsPerBar,
        'boneyardNotes': boneyardNotes,
        'voiceMemoPaths': voiceMemoPaths,
        'targetGenreOrMood': targetGenreOrMood,
        'createdAt': createdAt.toIso8601String(),
        'updatedAt': updatedAt.toIso8601String(),
      };

  factory SongwritingDraft.fromJson(Map<String, dynamic> json) {
    final now = DateTime.now();
    return SongwritingDraft(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      lyrics: json['lyrics'] as String? ?? '',
      bpm: ((json['bpm'] as num?)?.toInt() ?? 120).clamp(40, 240),
      beatsPerBar: ((json['beatsPerBar'] as num?)?.toInt() ?? 4).clamp(2, 12),
      boneyardNotes: json['boneyardNotes'] as String? ?? '',
      voiceMemoPaths: (json['voiceMemoPaths'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .toList() ??
          const [],
      targetGenreOrMood: json['targetGenreOrMood'] as String? ?? '',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? now,
      updatedAt: DateTime.tryParse(json['updatedAt'] as String? ?? '') ?? now,
    );
  }
}
