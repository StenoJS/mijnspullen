'use strict';
// 1.6.0: link naar Brickwatch bij items met de tag Lego (of een subtag). Het setnummer komt uit de naam.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

test('setnummer uit de naam halen voor Brickwatch (één per item)', async () => {
  const { legoSetNumber, brickwatchUrl } = await import(`data:text/javascript;base64,${fs.readFileSync(path.join(__dirname, '../public/lib.js')).toString('base64')}`);
  // lib.js is een browsermodule (ESM) in een CommonJS-pakket; daarom via een data-URL laden.
  assert.strictEqual(legoSetNumber('31077 Modular Sweet Surprises'), '31077');
  assert.strictEqual(legoSetNumber('Lego 60050-1'), '60050');
  assert.strictEqual(legoSetNumber('Ninjago 71730+71731'), '71730');
  // 1.7.1: typenummer van de Enterprise is geen setnummer, en er komt maar één link.
  assert.strictEqual(legoSetNumber('10356 Star Trek: U.S.S. Enterprise NCC-1701-D'), '10356');
  assert.strictEqual(legoSetNumber('Star Trek NCC-1701 10356'), '10356');
  assert.strictEqual(legoSetNumber('Star Trek NCC-1701'), null);
  assert.strictEqual(legoSetNumber('Harry Potter div (4704/4729)'), '4704');
  assert.strictEqual(legoSetNumber('Kasteel uit 1989 set 10305'), '10305');
  assert.strictEqual(legoSetNumber('Doos 101'), null);
  assert.strictEqual(legoSetNumber('Treinrails 1,5 m'), null);
  assert.strictEqual(legoSetNumber(''), null);
  assert.strictEqual(brickwatchUrl('10297'), 'https://brickwat.ch/10297');
});
