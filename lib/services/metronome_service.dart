import 'dart:async';
import 'dart:math' as math;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';

/// Generates crisp 16-bit mono PCM WAV click sounds in memory.
class WavClickGenerator {
  static Uint8List generateClick({
    required double frequencyHz,
    int durationMs = 28,
    int sampleRate = 44100,
    double amplitude = 0.85,
  }) {
    final numSamples = (sampleRate * durationMs / 1000).round();
    final dataByteLength = numSamples * 2;
    final totalLength = 44 + dataByteLength;
    final bytes = ByteData(totalLength);

    void writeAscii(int offset, String s) {
      for (var i = 0; i < s.length; i++) {
        bytes.setUint8(offset + i, s.codeUnitAt(i));
      }
    }

    // RIFF header
    writeAscii(0, 'RIFF');
    bytes.setUint32(4, totalLength - 8, Endian.little);
    writeAscii(8, 'WAVE');

    // fmt subchunk
    writeAscii(12, 'fmt ');
    bytes.setUint32(16, 16, Endian.little); // PCM
    bytes.setUint16(20, 1, Endian.little); // AudioFormat = 1 (PCM)
    bytes.setUint16(22, 1, Endian.little); // NumChannels = 1
    bytes.setUint32(24, sampleRate, Endian.little);
    bytes.setUint32(28, sampleRate * 2, Endian.little); // ByteRate
    bytes.setUint16(32, 2, Endian.little); // BlockAlign
    bytes.setUint16(34, 16, Endian.little); // BitsPerSample

    // data subchunk
    writeAscii(36, 'data');
    bytes.setUint32(40, dataByteLength, Endian.little);

    for (var i = 0; i < numSamples; i++) {
      final t = i / sampleRate;
      final env = math.exp(-t * 140.0);
      final transient = i < 40 ? (1.0 - i / 40.0) * 0.35 : 0.0;
      final sample = (math.sin(2 * math.pi * frequencyHz * t) * env + transient)
          .clamp(-1.0, 1.0);
      final pcm = (sample * amplitude * 32767).round().clamp(-32768, 32767);
      bytes.setInt16(44 + i * 2, pcm, Endian.little);
    }

    return bytes.buffer.asUint8List();
  }
}

/// Computes BPM from a rolling window of tap timestamps.
class TapTempoCalculator {
  TapTempoCalculator({
    this.maxTaps = 6,
    this.resetGap = const Duration(milliseconds: 2500),
    this.minBpm = 40,
    this.maxBpm = 240,
  });

  final int maxTaps;
  final Duration resetGap;
  final int minBpm;
  final int maxBpm;

  final List<DateTime> _taps = [];

  /// Records a tap at [now] and returns the computed BPM once >= 2 taps exist.
  int? tap([DateTime? now]) {
    final ts = now ?? DateTime.now();
    if (_taps.isNotEmpty && ts.difference(_taps.last) > resetGap) {
      _taps.clear();
    }
    _taps.add(ts);
    if (_taps.length > maxTaps) {
      _taps.removeAt(0);
    }
    if (_taps.length < 2) return null;

    var totalMicros = 0;
    for (var i = 1; i < _taps.length; i++) {
      totalMicros += _taps[i].difference(_taps[i - 1]).inMicroseconds;
    }
    final avgMicros = totalMicros / (_taps.length - 1);
    if (avgMicros <= 0) return null;
    final bpm = (60000000.0 / avgMicros).round();
    return bpm.clamp(minBpm, maxBpm);
  }

  void reset() => _taps.clear();
}

/// Abstract audio backend for metronome clicks (allows clean testing).
abstract class MetronomeAudioBackend {
  Future<void> playClick({required bool accented, required double volume});
  Future<void> dispose();
}

/// `audioplayers` backend configured NOT to steal or duck external media focus.
class AudioPlayersMetronomeBackend implements MetronomeAudioBackend {
  AudioPlayersMetronomeBackend() {
    _accentBytes = WavClickGenerator.generateClick(
      frequencyHz: 1320,
      durationMs: 30,
      amplitude: 0.9,
    );
    _beatBytes = WavClickGenerator.generateClick(
      frequencyHz: 880,
      durationMs: 24,
      amplitude: 0.75,
    );
  }

  late final Uint8List _accentBytes;
  late final Uint8List _beatBytes;

  AudioPlayer? _accentPlayer;
  AudioPlayer? _beatPlayer;
  bool _initialized = false;
  bool _disposed = false;

  static final AudioContext _nonIntrusiveContext = AudioContext(
    android: const AudioContextAndroid(
      isSpeakerphoneOn: false,
      stayAwake: false,
      contentType: AndroidContentType.sonification,
      usageType: AndroidUsageType.media,
      audioFocus: AndroidAudioFocus.none,
    ),
  );

  Future<void> _ensureInitialized() async {
    if (_initialized || _disposed) return;
    _initialized = true;
    try {
      await AudioPlayer.global.setAudioContext(_nonIntrusiveContext);
      _accentPlayer = AudioPlayer()
        ..setReleaseMode(ReleaseMode.stop)
        ..setPlayerMode(PlayerMode.lowLatency);
      _beatPlayer = AudioPlayer()
        ..setReleaseMode(ReleaseMode.stop)
        ..setPlayerMode(PlayerMode.lowLatency);
      await _accentPlayer!.setAudioContext(_nonIntrusiveContext);
      await _beatPlayer!.setAudioContext(_nonIntrusiveContext);
    } catch (_) {
      // Graceful fallback if audio hardware/backend is unavailable.
    }
  }

  @override
  Future<void> playClick({required bool accented, required double volume}) async {
    if (_disposed || volume <= 0) return;
    try {
      await _ensureInitialized();
      final player = accented ? _accentPlayer : _beatPlayer;
      final bytes = accented ? _accentBytes : _beatBytes;
      if (player == null) return;
      await player.setVolume(volume.clamp(0.0, 1.0));
      await player.stop();
      await player.play(BytesSource(bytes, mimeType: 'audio/wav'));
    } catch (_) {
      // Never crash the UI if audio output fails.
    }
  }

  @override
  Future<void> dispose() async {
    _disposed = true;
    try {
      await _accentPlayer?.dispose();
      await _beatPlayer?.dispose();
    } catch (_) {}
  }
}

/// Drift-compensated metronome + tap tempo controller.
class MetronomeController extends ChangeNotifier {
  MetronomeController({
    MetronomeAudioBackend? backend,
    int initialBpm = 120,
    int initialBeatsPerBar = 4,
    this.onTempoChanged,
  })  : _backend = backend ?? AudioPlayersMetronomeBackend(),
        _bpm = initialBpm.clamp(40, 240),
        _beatsPerBar = initialBeatsPerBar.clamp(2, 12);

  final MetronomeAudioBackend _backend;
  final void Function(int bpm, int beatsPerBar)? onTempoChanged;
  final TapTempoCalculator _tapCalc = TapTempoCalculator();

  int _bpm;
  int _beatsPerBar;
  bool _isPlaying = false;
  int _currentBeat = 0; // 0-indexed while playing
  double _volume = 0.8;
  bool _muted = false;

  Timer? _timer;
  final Stopwatch _stopwatch = Stopwatch();
  int _nextTickUs = 0;
  int _beatCounter = 0;

  int get bpm => _bpm;
  int get beatsPerBar => _beatsPerBar;
  bool get isPlaying => _isPlaying;
  int get currentBeat => _currentBeat;
  double get volume => _volume;
  bool get muted => _muted;

  void syncFromDraft({required int bpm, required int beatsPerBar}) {
    final clampedBpm = bpm.clamp(40, 240);
    final clampedBeats = beatsPerBar.clamp(2, 12);
    if (_bpm == clampedBpm && _beatsPerBar == clampedBeats) return;
    _bpm = clampedBpm;
    _beatsPerBar = clampedBeats;
    if (_isPlaying) {
      _reschedule();
    }
    notifyListeners();
  }

  void setBpm(int value, {bool notifyDraft = true}) {
    final clamped = value.clamp(40, 240);
    if (_bpm == clamped) return;
    _bpm = clamped;
    if (_isPlaying) {
      _reschedule();
    }
    if (notifyDraft) {
      onTempoChanged?.call(_bpm, _beatsPerBar);
    }
    notifyListeners();
  }

  void setBeatsPerBar(int value, {bool notifyDraft = true}) {
    final clamped = value.clamp(2, 12);
    if (_beatsPerBar == clamped) return;
    _beatsPerBar = clamped;
    if (_currentBeat >= _beatsPerBar) {
      _currentBeat = 0;
    }
    if (notifyDraft) {
      onTempoChanged?.call(_bpm, _beatsPerBar);
    }
    notifyListeners();
  }

  void setVolume(double value) {
    _volume = value.clamp(0.0, 1.0);
    if (_volume > 0 && _muted) {
      _muted = false;
    }
    notifyListeners();
  }

  void toggleMute() {
    _muted = !_muted;
    notifyListeners();
  }

  int? tap([DateTime? now]) {
    final detected = _tapCalc.tap(now);
    if (detected != null) {
      setBpm(detected);
    }
    return detected;
  }

  void toggle() {
    if (_isPlaying) {
      stop();
    } else {
      start();
    }
  }

  void start() {
    if (_isPlaying) return;
    _isPlaying = true;
    _beatCounter = 0;
    _currentBeat = 0;
    _stopwatch
      ..reset()
      ..start();
    _nextTickUs = 0;
    _fireBeat();
  }

  void stop() {
    if (!_isPlaying) return;
    _isPlaying = false;
    _timer?.cancel();
    _timer = null;
    _stopwatch.stop();
    _currentBeat = 0;
    notifyListeners();
  }

  void _reschedule() {
    _timer?.cancel();
    _stopwatch
      ..reset()
      ..start();
    final intervalUs = (60000000 / _bpm).round();
    _nextTickUs = intervalUs;
    _timer = Timer(Duration(microseconds: intervalUs), _fireBeat);
  }

  void _fireBeat() {
    if (!_isPlaying) return;
    final beatIndex = _beatCounter % _beatsPerBar;
    _currentBeat = beatIndex;
    _beatCounter++;

    if (!_muted && _volume > 0) {
      unawaited(_backend.playClick(accented: beatIndex == 0, volume: _volume));
    }
    notifyListeners();

    final intervalUs = (60000000 / _bpm).round();
    _nextTickUs += intervalUs;
    final nowUs = _stopwatch.elapsedMicroseconds;
    var delayUs = _nextTickUs - nowUs;
    if (delayUs < 1000) {
      // Catch up cleanly without piling ticks.
      _nextTickUs = nowUs + intervalUs;
      delayUs = intervalUs;
    }
    _timer = Timer(Duration(microseconds: delayUs), _fireBeat);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _stopwatch.stop();
    unawaited(_backend.dispose());
    super.dispose();
  }
}
