/// Status of a generated Suno take logged against a session.
enum SunoTakeStatus {
  liked,
  needsWork,
  discarded;

  String get label => switch (this) {
        SunoTakeStatus.liked => 'Liked',
        SunoTakeStatus.needsWork => 'Needs work',
        SunoTakeStatus.discarded => 'Discarded',
      };

  static SunoTakeStatus fromString(String? raw) {
    switch (raw?.trim()) {
      case 'liked':
        return SunoTakeStatus.liked;
      case 'discarded':
        return SunoTakeStatus.discarded;
      case 'needsWork':
      case 'needs_work':
      default:
        return SunoTakeStatus.needsWork;
    }
  }
}

/// A Suno generation take/link logged against a [GenerationSession].
class SunoTake {
  const SunoTake({
    required this.id,
    required this.urlOrLabel,
    required this.createdAt,
    this.status = SunoTakeStatus.needsWork,
    this.issueTags = const [],
    this.notes = '',
  });

  static const List<String> presetIssueTags = [
    'Vocals too poppy',
    'Chorus buried',
    'Bridge rushed',
    'Rhythm/cadence off',
    'Sloppy ending',
    'Pronunciation/mushy',
    'Nailed it',
  ];

  final String id;
  final String urlOrLabel;
  final DateTime createdAt;
  final SunoTakeStatus status;
  final List<String> issueTags;
  final String notes;

  bool get isUrl {
    final uri = Uri.tryParse(urlOrLabel.trim());
    return uri != null &&
        (uri.scheme == 'http' || uri.scheme == 'https') &&
        uri.host.isNotEmpty;
  }

  SunoTake copyWith({
    String? id,
    String? urlOrLabel,
    DateTime? createdAt,
    SunoTakeStatus? status,
    List<String>? issueTags,
    String? notes,
  }) {
    return SunoTake(
      id: id ?? this.id,
      urlOrLabel: urlOrLabel ?? this.urlOrLabel,
      createdAt: createdAt ?? this.createdAt,
      status: status ?? this.status,
      issueTags: issueTags ?? this.issueTags,
      notes: notes ?? this.notes,
    );
  }

  /// Format this take as a concise bullet for Refine / Make-more-specific context.
  String toRefineContextLine() {
    final parts = <String>[
      '[${status.label}] ${urlOrLabel.trim()}',
      if (issueTags.isNotEmpty) 'Issues: ${issueTags.join(', ')}',
      if (notes.trim().isNotEmpty) 'Notes: ${notes.trim()}',
    ];
    return '- ${parts.join(' | ')}';
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'urlOrLabel': urlOrLabel,
        'createdAt': createdAt.toUtc().toIso8601String(),
        'status': status.name,
        'issueTags': issueTags,
        'notes': notes,
      };

  factory SunoTake.fromJson(Map<String, dynamic> json) {
    return SunoTake(
      id: '${json['id'] ?? ''}',
      urlOrLabel: '${json['urlOrLabel'] ?? ''}',
      createdAt:
          DateTime.tryParse('${json['createdAt'] ?? ''}') ?? DateTime.now().toUtc(),
      status: SunoTakeStatus.fromString(json['status'] as String?),
      issueTags: (json['issueTags'] as List<dynamic>?)
              ?.map((e) => e.toString())
              .where((e) => e.trim().isNotEmpty)
              .toList() ??
          const [],
      notes: json['notes'] as String? ?? '',
    );
  }
}
