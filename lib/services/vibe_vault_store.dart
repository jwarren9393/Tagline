import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import '../models/vibe_profile.dart';
import 'app_paths.dart';

/// JSON file store for reusable Vibe Vault profiles under portable userdata.
class VibeVaultStore {
  VibeVaultStore({this.overrideDir});

  final Directory? overrideDir;
  static const _fileName = AppPaths.vibeVaultFileName;

  Future<File> _file() async {
    final dir = overrideDir ?? await AppPaths.portableDocumentsDirectory();
    return File(p.join(dir.path, _fileName));
  }

  Future<List<VibeProfile>> loadAll() async {
    final file = await _file();
    if (!await file.exists()) return [];
    try {
      final raw = await file.readAsString();
      final decoded = jsonDecode(raw);
      if (decoded is! List) return [];
      final list = decoded
          .whereType<Map>()
          .map((e) => VibeProfile.fromJson(Map<String, dynamic>.from(e)))
          .toList();
      _sort(list);
      return list;
    } catch (_) {
      return [];
    }
  }

  void _sort(List<VibeProfile> list) {
    list.sort((a, b) {
      if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.compareTo(a.updatedAt);
    });
  }

  Future<void> _writeAll(List<VibeProfile> profiles) async {
    final list = List<VibeProfile>.from(profiles);
    _sort(list);
    final file = await _file();
    await file.writeAsString(
      const JsonEncoder.withIndent('  ').convert(
        list.map((v) => v.toJson()).toList(),
      ),
    );
  }

  Future<List<VibeProfile>> upsert(VibeProfile profile) async {
    final all = await loadAll();
    final idx = all.indexWhere((v) => v.id == profile.id);
    if (idx >= 0) {
      all[idx] = profile;
    } else {
      all.insert(0, profile);
    }
    await _writeAll(all);
    return loadAll();
  }

  Future<List<VibeProfile>> upsertAll(Iterable<VibeProfile> profiles) async {
    final all = await loadAll();
    for (final profile in profiles) {
      final idx = all.indexWhere((v) => v.id == profile.id);
      if (idx >= 0) {
        all[idx] = profile;
      } else {
        all.insert(0, profile);
      }
    }
    await _writeAll(all);
    return loadAll();
  }

  Future<List<VibeProfile>> delete(String id) async {
    final all = await loadAll();
    all.removeWhere((v) => v.id == id);
    await _writeAll(all);
    return loadAll();
  }

  Future<List<VibeProfile>> clear() async {
    await _writeAll([]);
    return [];
  }
}
