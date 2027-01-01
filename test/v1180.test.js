'use strict';
// 1.18.0: bladeren verbergt ook items met aantal 0, behalve items die op dit scherm nog voorraad hadden.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('emptyInBrowse: lege plekken en items op 0', async () => {
  const { emptyInBrowse } = await import(`data:text/javascript;base64,${fs.readFileSync(path.join(__dirname, '../public/lib.js')).toString('base64')}`);
  const things = [
    { id: 1, is_container: true, has_items: false, quantity: 1 },
    { id: 2, is_container: true, has_items: true, quantity: 0 }, // aantal van een container telt niet
    { id: 3, is_container: false, quantity: 0 },
    { id: 4, is_container: false, quantity: 0.5 },
    { id: 5, is_container: false, quantity: 0 }, // net met − op 0 gezet
  ];
  const ids = (r) => ({ places: r.places.map((t) => t.id), items: r.items.map((t) => t.id) });
  assert.deepStrictEqual(ids(emptyInBrowse(things)), { places: [1], items: [3, 5] });
  assert.deepStrictEqual(ids(emptyInBrowse(things, new Set([5]))), { places: [1], items: [3] });
});
