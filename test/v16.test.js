'use strict';
// 1.6.0: link naar Brickwatch bij items met de tag Lego (of een subtag). Het setnummer komt uit de naam.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

test('setnummers uit de naam halen voor Brickwatch', async () => {
  const { legoSetNumbers, brickwatchUrl } = await import(`data:text/javascript;base64,${fs.readFileSync(path.join(__dirname, '../public/lib.js')).toString('base64')}`);
  // lib.js is een browsermodule (ESM) in een CommonJS-pakket; daarom via een data-URL laden.
  assert.deepStrictEqual(legoSetNumbers('31077 Modular Sweet Surprises'), ['31077']);
  assert.deepStrictEqual(legoSetNumbers('Lego 60050-1'), ['60050']);
  assert.deepStrictEqual(legoSetNumbers('Ninjago 71730+71731'), ['71730', '71731']);
  assert.deepStrictEqual(legoSetNumbers('Harry Potter div (4704/4729/4704)'), ['4704', '4729']);
  assert.deepStrictEqual(legoSetNumbers('Doos 101'), []);
  assert.deepStrictEqual(legoSetNumbers('Treinrails 1,5 m'), []);
  assert.deepStrictEqual(legoSetNumbers(''), []);
  assert.strictEqual(brickwatchUrl('10297'), 'https://brickwat.ch/10297');
});
