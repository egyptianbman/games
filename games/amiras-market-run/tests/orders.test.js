import test from 'node:test';
import assert from 'node:assert/strict';
import { FOODS, FOOD_BY_ID, createRng, generateOrder, orderSummary } from '../src/orders.js';

test('food catalogue has unique ids and complete presentation data', () => {
  assert.equal(FOODS.length, 8);
  const ids = new Set(FOODS.map((f) => f.id));
  assert.equal(ids.size, FOODS.length);
  for (const f of FOODS) {
    assert.ok(f.id && f.name && f.emoji && /^#[0-9a-f]{6}$/i.test(f.color), `bad food entry: ${JSON.stringify(f)}`);
    assert.equal(FOOD_BY_ID[f.id], f);
  }
});

test('orders always contain three different valid foods', () => {
  const rng = createRng(12345);
  for (let i = 0; i < 300; i++) {
    const order = generateOrder(rng);
    assert.equal(order.length, 3);
    assert.equal(new Set(order).size, 3);
    for (const id of order) assert.ok(FOOD_BY_ID[id], `unknown food ${id}`);
  }
});

test('order generation explores many combinations (not stuck on one order)', () => {
  const rng = createRng(99);
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(generateOrder(rng).join(','));
  assert.ok(seen.size > 20, `expected varied orders, saw ${seen.size}`);
});

test('seeded rng is deterministic', () => {
  const a = createRng(7);
  const b = createRng(7);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('orderSummary maps ids to food records and skips unknown ids', () => {
  const summary = orderSummary(['apple', 'milk', 'nope', 'cheese']);
  assert.deepEqual(summary.map((f) => f.name), ['Apple', 'Milk', 'Cheese']);
});
