import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import '../models/songwriting_draft.dart';
import 'app_paths.dart';

/// JSON file store for Songwriting Tab drafts under portable userdata.
class SongwritingDraftStore {
  SongwritingDraftStore({this.overrideDir});

  final Directory? overrideDir;
  static const _fileName = AppPaths.songwritingDraftsFileName;

  Future<File> _file() async {
    final dir = overrideDir ?? await AppPaths.portableDocumentsDirectory();
    return File(p.join(dir.path, _fileName));
  }

  Future<List<SongwritingDraft>> loadAll() async {
    final file = await _file();
    if (!await file.exists()) return [];
    try {
      final raw = await file.readAsString();
      final decoded = jsonDecode(raw);
      if (decoded is! List) return [];
      final list = decoded
          .whereType<Map>()
          .map((e) => SongwritingDraft.fromJson(Map<String, dynamic>.from(e)))
          .toList();
      _sort(list);
      return list;
    } catch (_) {
      return [];
    }
  }

  void _sort(List<SongwritingDraft> list) {
    list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
  }

  Future<void> _writeAll(List<SongwritingDraft> drafts) async {
    final list = List<SongwritingDraft>.from(drafts);
    _sort(list);
    final file = await _file();
    await file.parent.create(recursive: true);
    await file.writeAsString(
      const JsonEncoder.withIndent('  ').convert(
        list.map((d) => d.toJson()).toList(),
      ),
    );
  }

  Future<List<SongwritingDraft>> upsert(SongwritingDraft draft) async {
    final all = await loadAll();
    final idx = all.indexWhere((d) => d.id == draft.id);
    if (idx >= 0) {
      all[idx] = draft;
    } else {
      all.insert(0, draft);
    }
    await _writeAll(all);
    return loadAll();
  }

  Future<List<SongwritingDraft>> delete(String id) async {
    final all = await loadAll();
    all.removeWhere((d) => d.id == id);
    await _writeAll(all);
    return loadAll();
  }

  Future<List<SongwritingDraft>> clear() async {
    await _writeAll([]);
    return [];
  }
}
