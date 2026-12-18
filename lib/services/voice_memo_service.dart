import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:record/record.dart';

import 'app_paths.dart';

/// Handles per-draft voice memo recording and playback under `userdata/songwriting_memos/`.
class VoiceMemoService extends ChangeNotifier {
  VoiceMemoService();

  AudioRecorder? _recorder;
  AudioPlayer? _player;

  bool _isRecording = false;
  String? _playingPath;
  String? _error;

  bool get isRecording => _isRecording;
  String? get playingPath => _playingPath;
  String? get error => _error;

  void clearError() {
    if (_error == null) return;
    _error = null;
    notifyListeners();
  }

  Future<String?> toggleRecording(String draftId) async {
    _error = null;
    if (_isRecording) {
      return stopRecording();
    }
    try {
      await stopPlayback();
      _recorder ??= AudioRecorder();
      final hasPerm = await _recorder!.hasPermission();
      if (!hasPerm) {
        _error = 'Microphone permission was denied.';
        notifyListeners();
        return null;
      }
      final dir = AppPaths.isInitialized
          ? await AppPaths.instance.ensureSongwritingMemos()
          : Directory(
              p.join((await AppPaths.portableDocumentsDirectory()).path,
                  'songwriting_memos'),
            );
      if (!await dir.exists()) {
        await dir.create(recursive: true);
      }
      final ts = DateTime.now().millisecondsSinceEpoch;
      final filePath = p.join(dir.path, '${draftId}_$ts.m4a');
      await _recorder!.start(
        const RecordConfig(encoder: AudioEncoder.aacLc),
        path: filePath,
      );
      _isRecording = true;
      notifyListeners();
      return null;
    } catch (e) {
      _isRecording = false;
      _error = 'Voice recording unavailable on this device ($e).';
      notifyListeners();
      return null;
    }
  }

  Future<String?> stopRecording() async {
    if (!_isRecording || _recorder == null) return null;
    try {
      final path = await _recorder!.stop();
      _isRecording = false;
      notifyListeners();
      return path;
    } catch (e) {
      _isRecording = false;
      _error = 'Could not save voice memo ($e).';
      notifyListeners();
      return null;
    }
  }

  Future<void> togglePlayback(String path) async {
    _error = null;
    if (_playingPath == path) {
      await stopPlayback();
      return;
    }
    try {
      if (_isRecording) {
        await stopRecording();
      }
      final file = File(path);
      if (!await file.exists()) {
        _error = 'Memo file not found.';
        notifyListeners();
        return;
      }
      _player ??= AudioPlayer()
        ..onPlayerComplete.listen((_) {
          _playingPath = null;
          notifyListeners();
        });
      await _player!.stop();
      _playingPath = path;
      notifyListeners();
      await _player!.play(DeviceFileSource(path));
    } catch (e) {
      _playingPath = null;
      _error = 'Could not play voice memo ($e).';
      notifyListeners();
    }
  }

  Future<void> stopPlayback() async {
    if (_playingPath == null) return;
    try {
      await _player?.stop();
    } catch (_) {}
    _playingPath = null;
    notifyListeners();
  }

  Future<void> deleteMemoFile(String path) async {
    if (_playingPath == path) {
      await stopPlayback();
    }
    try {
      final f = File(path);
      if (await f.exists()) {
        await f.delete();
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    _recorder?.dispose();
    _player?.dispose();
    super.dispose();
  }
}
