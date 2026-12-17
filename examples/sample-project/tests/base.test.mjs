import test from 'node:test';
import assert from 'node:assert';
import { shippingFee } from '../src/shipping.mjs';

test('a large order ships free', () => assert.strictEqual(shippingFee(80), 0));
