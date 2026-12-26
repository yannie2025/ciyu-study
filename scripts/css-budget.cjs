'use strict';
const limit = 385000;
function assertCssBudget(css) {
  const bytes = Buffer.byteLength(css);
  if (!bytes || bytes > limit) throw new Error(`CSS size ${bytes} B outside 1..${limit} B`);
  return bytes;
}
module.exports = { limit, assertCssBudget };
