#!/usr/bin/env node
/**
 * Generate compact offline Hanzi -> Pinyin dictionary (`dictionaries/pinyin-map.json`)
 * using macOS native CFStringTokenizer (ICU Mandarin phrase-level disambiguation).
 *
 * Output schema:
 * {
 *   "s": { "<syllable>": "<hanzi...>", ... }, // primary reading per unique Han character
 *   "p": { "<phrase>": "<concatenated_pinyin>", ... } // phrase-level polyphone overrides
 * }
 *
 * Notes:
 * - Preserves `ü` after `l`/`n` as `v` (`lv`, `nv`, `lve`, `nve`); runtime also aliases `v` <-> `u`
 *   so both `lvse` and `luse`, `lvxing` and `luxing`, `xiaolv` and `xiaolu` match seamlessly.
 * - Zero runtime dependency on macOS/Node: the generated JSON is gzipped into
 *   `dist/ciyu-study/dictionaries/pinyin-map.json.gz` and decompressed via Web Streams on iPadOS.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');

const project = path.join(__dirname, '..');
const dictDir = path.join(project, 'dictionaries');
const outPath = path.join(dictDir, 'pinyin-map.json');
const packs = ['common', 'cet4', 'cet6', 'ky', 'ielts', 'toefl', 'gre', 'gk'];

const SWIFT_SCRIPT = `
import Foundation

func stripTones(_ raw: String) -> String {
    let nfd = raw.decomposedStringWithCanonicalMapping
    var out = ""
    let scalars = Array(nfd.unicodeScalars)
    var i = 0
    while i < scalars.count {
        let sc = scalars[i]
        if sc == "u" {
            var j = i + 1
            var hasDiaeresis = false
            while j < scalars.count && scalars[j].properties.generalCategory == .nonspacingMark {
                if scalars[j].value == 0x0308 { hasDiaeresis = true }
                j += 1
            }
            if hasDiaeresis, let last = out.last, (last == "l" || last == "n") {
                out.append("v")
            } else {
                out.append("u")
            }
            i = j
            continue
        }
        if sc.properties.generalCategory == .nonspacingMark {
            i += 1
            continue
        }
        if sc >= "a" && sc <= "z" {
            out.append(Character(sc))
        } else if sc >= "A" && sc <= "Z" {
            out.append(Character(sc).lowercased())
        }
        i += 1
    }
    return out
}

let locale = CFLocaleCreate(nil, CFLocaleIdentifier("zh-Hans" as CFString))

func tokPinyin(_ s: String) -> String {
    let cf = s as CFString
    let tok = CFStringTokenizerCreate(nil, cf, CFRangeMake(0, CFStringGetLength(cf)), kCFStringTokenizerUnitWord, locale)
    var out = ""
    while CFStringTokenizerAdvanceToNextToken(tok) != CFStringTokenizerTokenType(rawValue: 0) {
        if let attr = CFStringTokenizerCopyCurrentTokenAttribute(tok, kCFStringTokenizerAttributeLatinTranscription) as? String {
            out += stripTones(attr)
        }
    }
    return out
}

let stdinData = FileHandle.standardInput.readDataToEndOfFile()
guard let inputStr = String(data: stdinData, encoding: .utf8) else { exit(1) }
var results: [String] = []
for line in inputStr.split(separator: "\\n", omittingEmptySubsequences: false) {
    if line.isEmpty { continue }
    let s = String(line)
    results.append(tokPinyin(s))
}
print(results.joined(separator: "\\n"))
`;

function extractCleanZhSegments(rawTranslation) {
  const results = [];
  const rawLines = String(rawTranslation || '').split(/\r?\n/u);
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const withoutPos = trimmed.replace(/^(?:[a-z]{1,6}\.\s*)+/iu, '').trim();
    const parts = withoutPos.split(/[；;，,、。！？!?\s/]+/u);
    for (const part of parts) {
      const cleaned = part
        .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）|<[^>]*>/gu, '')
        .replace(/^使/u, '')
        .trim();
      if (!cleaned) continue;
      if (/^\p{Script=Han}{2,6}$/u.test(cleaned)) {
        results.push(cleaned);
        if (cleaned.length >= 3 && /[的地]$/u.test(cleaned)) {
          results.push(cleaned.slice(0, -1));
        }
      }
    }
  }
  return results;
}

function main() {
  const charSet = new Set();
  const phraseCount = new Map();

  for (const id of packs) {
    const p = path.join(dictDir, `${id}.json`);
    if (!fs.existsSync(p)) continue;
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const rec of Object.values(data)) {
      const trans = String(rec?.[1] || '');
      for (const ch of trans) {
        if (/\p{Script=Han}/u.test(ch)) charSet.add(ch);
      }
      const segs = extractCleanZhSegments(trans);
      for (const seg of segs) {
        phraseCount.set(seg, (phraseCount.get(seg) || 0) + 1);
      }
    }
  }

  const chars = Array.from(charSet).sort();
  // Consider all 2-4 char segments appearing >= 2 times across packs (plus any 2-char segment)
  const phrases = Array.from(phraseCount.entries())
    .filter(([seg, count]) => (seg.length <= 4 && count >= 2) || (seg.length === 2 && count >= 1))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([seg]) => seg);

  console.log(`Scanning ${chars.length} unique Han chars and ${phrases.length} Chinese segments via CFStringTokenizer...`);

  const allInputs = [...chars, ...phrases];
  const swiftOut = execFileSync('swift', ['-e', SWIFT_SCRIPT], {
    input: allInputs.join('\n') + '\n',
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const outputs = swiftOut.trimEnd().split('\n');
  if (outputs.length !== allInputs.length) {
    throw new Error(`Length mismatch: expected ${allInputs.length}, got ${outputs.length}`);
  }

  const charPinyin = new Map();
  const syllableToChars = new Map();

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const py = outputs[i].trim();
    if (!py || !/^[a-z]+$/u.test(py)) continue;
    charPinyin.set(ch, py);
    if (!syllableToChars.has(py)) syllableToChars.set(py, []);
    syllableToChars.get(py).push(ch);
  }

  // Compute phrase-level overrides where CFStringTokenizer differs from default char-by-char
  const phraseOverrides = {};
  let overrideCount = 0;
  for (let i = 0; i < phrases.length; i++) {
    const phrase = phrases[i];
    const tokPy = outputs[chars.length + i].trim();
    if (!tokPy || !/^[a-z]+$/u.test(tokPy)) continue;
    let defaultPy = '';
    let ok = true;
    for (const ch of phrase) {
      const py = charPinyin.get(ch);
      if (!py) { ok = false; break; }
      defaultPy += py;
    }
    if (!ok) continue;
    if (tokPy !== defaultPy) {
      phraseOverrides[phrase] = tokPy;
      overrideCount++;
    }
  }

  // Sort syllables deterministically
  const s = {};
  for (const py of Array.from(syllableToChars.keys()).sort()) {
    s[py] = syllableToChars.get(py).join('');
  }

  // Sort phrase overrides deterministically
  const p = {};
  for (const key of Object.keys(phraseOverrides).sort()) {
    p[key] = phraseOverrides[key];
  }

  const payload = { s, p };
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(outPath, jsonText, 'utf8');
  const gzBytes = gzipSync(Buffer.from(jsonText, 'utf8'), { level: 9 });

  console.log(`Generated ${outPath}:`);
  console.log(`  - Syllables: ${Object.keys(s).length}`);
  console.log(`  - Mapped chars: ${charPinyin.size}`);
  console.log(`  - Polyphone phrase overrides: ${overrideCount}`);
  console.log(`  - Raw JSON: ${(jsonText.length / 1024).toFixed(1)} KB`);
  console.log(`  - Gzipped: ${(gzBytes.length / 1024).toFixed(1)} KB`);

  // Sanity-check key test words
  const resolvePhrase = (word) => {
    if (p[word]) return p[word];
    return Array.from(word).map(ch => charPinyin.get(ch) || '?').join('');
  };
  const samples = [
    '责任', '重要', '重复', '银行', '行为', '快乐', '音乐', '效率', '率领',
    '绿色', '旅行', '女人', '时间', '事件', '实践', '坚持', '好奇心', '影响',
    '觉得', '睡觉', '成长', '长度', '勤奋', '诚信', '会计', '便宜', '角色',
    '投降', '归还', '反省', '省略', '出差', '参加', '人参',
  ];
  console.log('Sanity check:');
  for (const w of samples) {
    console.log(`  ${w} -> ${resolvePhrase(w)}`);
  }
}

main();
