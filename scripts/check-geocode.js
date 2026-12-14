// 出生地の検索候補の検証（ネットワークには接続しない）。
//   node scripts/check-geocode.js
const assert = require('assert');
const { buildCandidates } = require('../api/_geocode');

const queries = (place) => buildCandidates(place).map((c) => `${c.query}${c.broad ? ' (broad)' : ''}`);

assert.deepStrictEqual(queries('兵庫県神戸市中央区2丁目'), ['兵庫県神戸市中央区2丁目', '兵庫県神戸市中央区', '兵庫県神戸市', '兵庫県 (broad)']);
assert.deepStrictEqual(queries('大阪府大阪市北区梅田1-2-3'), ['大阪府大阪市北区梅田1-2-3', '大阪府大阪市北区梅田', '大阪府大阪市北区', '大阪府大阪市', '大阪府 (broad)']);
assert.deepStrictEqual(queries('東京都千代田区'), ['東京都千代田区', '東京都 (broad)']);
assert.deepStrictEqual(queries('神奈川県足柄上郡開成町'), ['神奈川県足柄上郡開成町', '神奈川県足柄上郡', '神奈川県 (broad)']);
assert.deepStrictEqual(queries('Tokyo, Japan'), ['Tokyo, Japan', 'Japan, Tokyo', 'Tokyo', 'Japan']);
assert.deepStrictEqual(queries('São Paulo'), ['São Paulo', 'Paulo (broad)']);

console.log('check:geocode OK');
