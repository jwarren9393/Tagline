import 'dart:collection';

import 'syllable_analyzer.dart';

class RhymeSuggestions {
  const RhymeSuggestions({
    required this.query,
    required this.perfectRhymes,
    required this.slantRhymes,
    required this.synonymsBySyllables,
  });

  final String query;
  final List<String> perfectRhymes;
  final List<String> slantRhymes;
  final Map<int, List<String>> synonymsBySyllables;

  bool get isEmpty =>
      perfectRhymes.isEmpty &&
      slantRhymes.isEmpty &&
      synonymsBySyllables.isEmpty;
}

/// Fast, offline songwriting rhyme & syllable-grouped synonym helper.
class RhymeHelper {
  static final Map<String, List<String>> _rhymeFamilies = {
    'ight': [
      'night', 'light', 'bright', 'sight', 'fight', 'right', 'tight',
      'flight', 'might', 'white', 'tonight', 'alright', 'midnight', 'ignite',
    ],
    'ay': [
      'day', 'way', 'stay', 'say', 'play', 'gray', 'away', 'today', 'pray',
      'sway', 'fade', 'break', 'may', 'pay', 'stray', 'replay',
    ],
    'ow': [
      'know', 'go', 'show', 'slow', 'glow', 'low', 'grow', 'flow', 'below',
      'echo', 'shadow', 'window', 'tomorrow', 'alone', 'home',
    ],
    'ime': [
      'time', 'rhyme', 'climb', 'dime', 'prime', 'crime', 'chime', 'sublime',
      'line', 'mine', 'shine', 'fine', 'wine',
    ],
    'ine': [
      'line', 'mine', 'shine', 'fine', 'wine', 'pine', 'sign', 'design',
      'divine', 'align', 'define', 'time', 'rhyme',
    ],
    'art': [
      'heart', 'part', 'start', 'apart', 'smart', 'chart', 'dart', 'dark',
      'spark', 'mark', 'hard',
    ],
    'ire': [
      'fire', 'wire', 'higher', 'desire', 'tire', 'choir', 'liar', 'inspire',
      'empire', 'admire',
    ],
    'one': [
      'alone', 'stone', 'bone', 'home', 'phone', 'tone', 'zone', 'throne',
      'unknown', 'own', 'grown', 'shown', 'blown',
    ],
    'ain': [
      'rain', 'pain', 'train', 'chain', 'stain', 'vein', 'brain', 'remain',
      'again', 'lane', 'plane', 'name', 'same', 'flame',
    ],
    'ame': [
      'name', 'same', 'flame', 'game', 'blame', 'shame', 'frame', 'claim',
      'tame', 'aim', 'came',
    ],
    'ake': [
      'break', 'make', 'take', 'wake', 'shake', 'ache', 'fake', 'lake',
      'mistake', 'awake', 'heartbreak',
    ],
    'all': [
      'fall', 'call', 'wall', 'all', 'tall', 'small', 'hall', 'stall',
      'recall', 'hold', 'cold', 'gold',
    ],
    'old': [
      'cold', 'hold', 'gold', 'told', 'old', 'bold', 'sold', 'fold',
      'unfold', 'control', 'soul', 'roll',
    ],
    'oul': [
      'soul', 'control', 'roll', 'whole', 'goal', 'toll', 'cold', 'hold',
      'gold',
    ],
    'ear': [
      'hear', 'near', 'fear', 'tear', 'clear', 'year', 'dear', 'disappear',
      'here', 'there', 'air', 'care',
    ],
    'air': [
      'air', 'care', 'dare', 'fair', 'hair', 'pair', 'share', 'stare',
      'swear', 'tear', 'wear', 'where', 'there', 'prayer',
    ],
    'ove': [
      'love', 'above', 'dove', 'glove', 'shove', 'of', 'enough', 'rough',
      'tough',
    ],
    'ee': [
      'free', 'see', 'me', 'be', 'tree', 'key', 'sea', 'knee', 'degree',
      'believe', 'leave', 'breathe',
    ],
    'eep': [
      'deep', 'sleep', 'keep', 'weep', 'sweep', 'cheap', 'leap', 'steep',
      'asleep',
    ],
    'ide': [
      'side', 'ride', 'hide', 'wide', 'pride', 'slide', 'tide', 'inside',
      'outside', 'collide', 'decide', 'divide',
    ],
    'ound': [
      'sound', 'ground', 'found', 'round', 'bound', 'pound', 'around',
      'down', 'town', 'drown', 'crown',
    ],
    'own': [
      'down', 'town', 'drown', 'crown', 'brown', 'frown', 'around', 'sound',
      'ground',
    ],
    'and': [
      'hand', 'stand', 'land', 'sand', 'band', 'brand', 'plan', 'man',
      'understand',
    ],
    'end': [
      'end', 'friend', 'bend', 'mend', 'send', 'spend', 'tend', 'pretend',
      'defend', 'depend',
    ],
    'ing': [
      'sing', 'ring', 'wing', 'bring', 'king', 'spring', 'string', 'swing',
      'thing', 'everything', 'nothing',
    ],
    'ong': [
      'song', 'long', 'strong', 'wrong', 'belong', 'along', 'gone', 'on',
    ],
    'ue': [
      'true', 'blue', 'you', 'through', 'new', 'do', 'who', 'view', 'knew',
      'flew', 'crew',
    ],
    'urn': [
      'burn', 'turn', 'learn', 'return', 'yearn', 'earn',
    ],
    'ust': [
      'dust', 'rust', 'trust', 'must', 'just', 'crust', 'rush', 'crush',
    ],
    'ash': [
      'crash', 'flash', 'ash', 'dash', 'smash', 'trash', 'glass', 'pass',
      'fast', 'last',
    ],
    'ore': [
      'more', 'door', 'floor', 'before', 'core', 'pour', 'roar', 'sore',
      'shore', 'war', 'anymore',
    ],
    'ace': [
      'face', 'place', 'space', 'grace', 'trace', 'chase', 'race', 'base',
      'case', 'embrace',
    ],
    'ood': [
      'good', 'hood', 'stood', 'wood', 'understood', 'blood', 'flood', 'mud',
    ],
    'eat': [
      'beat', 'heat', 'street', 'sweet', 'meet', 'feet', 'seat', 'repeat',
      'complete', 'retreat',
    ],
    'ost': [
      'lost', 'cost', 'ghost', 'most', 'almost', 'post', 'coast',
    ],
    'ate': [
      'late', 'wait', 'fate', 'gate', 'hate', 'state', 'weight', 'straight',
      'great', 'break',
    ],
  };

  static final List<List<String>> _synonymGroups = [
    ['love', 'adore', 'cherish', 'devotion', 'affection', 'desire', 'passion'],
    ['pain', 'ache', 'hurt', 'sting', 'agony', 'sorrow', 'misery', 'heartache'],
    ['night', 'dark', 'dusk', 'midnight', 'evening', 'twilight', 'shadows'],
    ['light', 'glow', 'shine', 'spark', 'beam', 'flame', 'radiance', 'glimmer'],
    ['fast', 'quick', 'swift', 'rapid', 'rushing', 'racing', 'hurried'],
    ['slow', 'calm', 'soft', 'gentle', 'quiet', 'steady', 'unhurried'],
    ['sad', 'blue', 'down', 'low', 'heavy', 'lonely', 'broken', 'hollow'],
    ['happy', 'glad', 'bright', 'warm', 'golden', 'alive', 'elated', 'joyful'],
    ['walk', 'step', 'stroll', 'wander', 'drift', 'pace', 'ramble', 'march'],
    ['run', 'sprint', 'race', 'dash', 'rush', 'bolt', 'hurry', 'fly'],
    ['look', 'see', 'stare', 'gaze', 'glance', 'watch', 'notice', 'behold'],
    ['talk', 'speak', 'say', 'tell', 'whisper', 'murmur', 'confess', 'shout'],
    ['cry', 'weep', 'sob', 'tear', 'ache', 'wail', 'breakdown'],
    ['break', 'crack', 'split', 'shatter', 'fracture', 'crumble', 'collapse'],
    ['hold', 'keep', 'grip', 'clutch', 'grasp', 'embrace', 'cradle'],
    ['leave', 'go', 'fade', 'drift', 'vanish', 'depart', 'escape', 'disappear'],
    ['stay', 'wait', 'linger', 'remain', 'bide', 'stand', 'endure'],
    ['cold', 'chill', 'numb', 'icy', 'frozen', 'bitter', 'frigid'],
    ['hot', 'warm', 'burn', 'fierce', 'blazing', 'burning', 'fiery'],
    ['home', 'house', 'room', 'place', 'shelter', 'harbor', 'haven'],
    ['road', 'street', 'lane', 'path', 'way', 'highway', 'alley', 'avenue'],
    ['dream', 'hope', 'wish', 'vision', 'fantasy', 'mirage', 'memory'],
    ['heart', 'soul', 'chest', 'core', 'spirit', 'pulse', 'center'],
    ['fear', 'dread', 'panic', 'terror', 'worry', 'tremble', 'shadow'],
    ['strong', 'bold', 'fierce', 'tough', 'steady', 'mighty', 'unbroken'],
    ['alone', 'solo', 'lone', 'apart', 'stranded', 'isolated', 'solitary'],
    ['fire', 'flame', 'spark', 'blaze', 'ember', 'inferno', 'wildfire'],
    ['rain', 'storm', 'pour', 'drizzle', 'downpour', 'thunder', 'deluge'],
    ['song', 'tune', 'track', 'hymn', 'ballad', 'melody', 'anthem', 'chorus'],
    ['old', 'worn', 'aged', 'faded', 'vintage', 'ancient', 'weathered'],
    ['new', 'fresh', 'young', 'clean', 'brand-new', 'modern', 'unwritten'],
  ];

  static RhymeSuggestions lookup(String rawWord) {
    final word = rawWord.trim().toLowerCase().replaceAll(RegExp(r"[^a-z']"), '');
    if (word.isEmpty) {
      return const RhymeSuggestions(
        query: '',
        perfectRhymes: [],
        slantRhymes: [],
        synonymsBySyllables: {},
      );
    }

    final perfect = <String>{};
    final slant = <String>{};

    // 1. Direct family lookup
    String? matchedKey;
    for (final entry in _rhymeFamilies.entries) {
      if (entry.value.contains(word)) {
        matchedKey = entry.key;
        for (final w in entry.value) {
          if (w == word) continue;
          if (_sharesRhymeTail(word, w, entry.key)) {
            perfect.add(w);
          } else {
            slant.add(w);
          }
        }
      }
    }

    // 2. Suffix / vowel-coda fallback if not directly in a family
    if (matchedKey == null) {
      final tail = _rhymeTail(word);
      for (final entry in _rhymeFamilies.entries) {
        if (word.endsWith(entry.key) ||
            (tail.length >= 2 && entry.key.endsWith(tail))) {
          for (final w in entry.value) {
            if (w != word) perfect.add(w);
          }
        } else if (_vowelNucleus(word) == _vowelNucleus(entry.key) &&
            _vowelNucleus(word).isNotEmpty) {
          for (final w in entry.value.take(5)) {
            if (w != word) slant.add(w);
          }
        }
      }
    } else {
      // Also pull vowel-matched slant rhymes from neighboring families
      final nucleus = _vowelNucleus(matchedKey);
      if (nucleus.isNotEmpty) {
        for (final entry in _rhymeFamilies.entries) {
          if (entry.key == matchedKey) continue;
          if (_vowelNucleus(entry.key) == nucleus) {
            for (final w in entry.value.take(4)) {
              if (w != word && !perfect.contains(w)) {
                slant.add(w);
              }
            }
          }
        }
      }
    }

    // 3. Synonyms grouped by syllable count
    final synMap = SplayTreeMap<int, List<String>>();
    for (final group in _synonymGroups) {
      if (group.contains(word)) {
        for (final syn in group) {
          if (syn == word) continue;
          final syl = SyllableAnalyzer.countWord(syn).clamp(1, 6);
          synMap.putIfAbsent(syl, () => []);
          if (!synMap[syl]!.contains(syn)) {
            synMap[syl]!.add(syn);
          }
        }
      }
    }

    return RhymeSuggestions(
      query: word,
      perfectRhymes: perfect.take(18).toList(),
      slantRhymes: slant.take(14).toList(),
      synonymsBySyllables: synMap,
    );
  }

  static bool _sharesRhymeTail(String a, String b, String familyKey) {
    if (a.endsWith(familyKey) && b.endsWith(familyKey)) return true;
    final ta = _rhymeTail(a);
    final tb = _rhymeTail(b);
    return ta.length >= 2 && ta == tb;
  }

  static String _rhymeTail(String word) {
    final m = RegExp(r'[aeiouy]+[bcdfghjklmnpqrstvwxz]*$').firstMatch(word);
    return m?.group(0) ?? (word.length >= 2 ? word.substring(word.length - 2) : word);
  }

  static String _vowelNucleus(String s) {
    final m = RegExp(r'[aeiouy]+').firstMatch(s);
    return m?.group(0) ?? '';
  }
}
