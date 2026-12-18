enum CharGaugeLevel { normal, warning, overLimit }

class SunoCharGauge {
  const SunoCharGauge({
    required this.length,
    required this.limit,
    required this.level,
    required this.label,
  });

  final int length;
  final int limit;
  final CharGaugeLevel level;
  final String label;
}

/// Live character-limit thresholds for Suno Custom Mode / Studio fields.
class SunoLimits {
  SunoLimits._();

  static const int styleLimit = 1000;
  static const int styleSafetyRail = 900;
  static const int excludeLimit = 1000;
  static const int excludeSafetyRail = 900;
  static const int lyricsLimit = 5000;
  static const int lyricsWarnAt = 4200;

  static SunoCharGauge evaluateStyle(String text) =>
      evaluate(text, limit: styleLimit, warnAt: styleSafetyRail);

  static SunoCharGauge evaluateExclude(String text) =>
      evaluate(text, limit: excludeLimit, warnAt: excludeSafetyRail);

  static SunoCharGauge evaluateLyrics(String text) =>
      evaluate(text, limit: lyricsLimit, warnAt: lyricsWarnAt);

  static SunoCharGauge evaluate(
    String text, {
    required int limit,
    required int warnAt,
  }) {
    final len = text.length;
    final CharGaugeLevel level;
    if (len > limit) {
      level = CharGaugeLevel.overLimit;
    } else if (len >= warnAt) {
      level = CharGaugeLevel.warning;
    } else {
      level = CharGaugeLevel.normal;
    }
    return SunoCharGauge(
      length: len,
      limit: limit,
      level: level,
      label: '$len / $limit',
    );
  }
}
