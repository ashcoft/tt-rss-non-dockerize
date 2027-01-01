/**
 * Scroll-linked presentation of the end-of-list "next unread" pill.
 *
 * The pill is clickable everywhere; these checks only pin how it looks while the
 * list scrolls: fading in as the end of the list comes into reach, and its copy
 * swapping from the click line to the swipe line while the opening swipe
 * commits.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';
import { componentCss, componentPath, ruleBody } from './helpers/sfc-style.mjs';

const {
  approachProgress,
  affordanceOpacity,
  labelSwap,
  APPROACH_RANGE_PX,
  RESTING_OPACITY,
} = loadTsModule(
  fileURLToPath(new URL('../../src/vue/utils/nextUnreadAffordance.ts', import.meta.url)),
  (id) => {
    throw new Error(`Unexpected module: ${id}`);
  }
);

const css = () => componentCss('HeadlinesList.vue');

/** Every `query { ... }` block in the compiled sheet, in source order. */
const blocks = (sheet, query) => {
  const found = [];
  let at = sheet.indexOf(query);
  while (at !== -1) {
    const open = sheet.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < sheet.length; i += 1) {
      if (sheet[i] === '{') depth += 1;
      else if (sheet[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          found.push(sheet.slice(open + 1, i));
          at = sheet.indexOf(query, i);
          break;
        }
      }
    }
    if (depth !== 0) break;
  }
  return found;
};

test('the pill stays at rest while the end of the list is out of reach', () => {
  assert.equal(approachProgress(APPROACH_RANGE_PX), 0);
  assert.equal(approachProgress(APPROACH_RANGE_PX * 3), 0);
});

test('the pill is fully approached once its edge reaches the fold', () => {
  assert.equal(approachProgress(0), 1);
  assert.equal(approachProgress(-40), 1);
});

test('approach tracks the distance across the fade range only', () => {
  assert.equal(approachProgress(APPROACH_RANGE_PX / 2), 0.5);
  assert.equal(approachProgress(APPROACH_RANGE_PX / 4), 0.75);
});

test('approach survives rubbish measurements', () => {
  assert.equal(approachProgress(Number.NaN), 0);
  assert.equal(approachProgress(Number.POSITIVE_INFINITY), 0);
  assert.equal(approachProgress(10, 0), 0);
  assert.equal(approachProgress(-10, 0), 1);
});

test('opacity rises from resting to solid across the approach', () => {
  assert.equal(affordanceOpacity(0), RESTING_OPACITY);
  assert.equal(affordanceOpacity(1), 1);
  assert.ok(affordanceOpacity(0.5) > RESTING_OPACITY);
  assert.ok(affordanceOpacity(0.5) < 1);
  assert.equal(affordanceOpacity(-2), RESTING_OPACITY);
  assert.equal(affordanceOpacity(7), 1);
});

test('the copy swaps from the click line to the swipe line as the pull commits', () => {
  assert.deepEqual(labelSwap(0), { rest: 1, swipe: 0 });
  assert.deepEqual(labelSwap(1), { rest: 0, swipe: 1 });
  // Out-of-range pulls clamp instead of inverting the two lines.
  assert.deepEqual(labelSwap(-1), { rest: 1, swipe: 0 });
  assert.deepEqual(labelSwap(4), { rest: 0, swipe: 1 });
});

test('the swap is a hand-over, not a smear of both lines', () => {
  for (let pull = 0; pull <= 1; pull += 0.02) {
    const { rest, swipe } = labelSwap(pull);
    assert.ok(
      rest <= 0.5 || swipe <= 0.5,
      `both lines were strong at pull ${pull.toFixed(2)}`
    );
  }
});

test('the resting line is gone by the time the swipe line arrives', () => {
  const half = labelSwap(0.5);
  assert.equal(half.rest, 0);
  assert.ok(half.swipe > 0 && half.swipe < 0.5);
});

test('both lines are in the markup wherever the pill appears', () => {
  const source = readFileSync(componentPath('HeadlinesList.vue'), 'utf8');
  assert.match(source, /class="headlines-end-label-rest">Click to open next unread feed\.</);
  assert.match(source, /class="headlines-end-label-swipe"[^>]*>Swipe up to open next unread feed\.</);
  // The end-of-list footer and the empty state both offer the pill.
  assert.equal(source.match(/class="headlines-end-label-swipe"/g).length, 2);
});

test('the pill opacity is driven by the measured approach, not a fixed value', () => {
  const body = ruleBody(css(), '.headlines-end-next-unread[data-v-test]');
  assert.ok(body, 'the pill rule must exist');
  assert.match(body, /opacity:\s*calc\(0\.15 \+ 0\.85 \* var\(--next-unread-approach, 1\)\)/);
});

test('the desktop layout keeps the offer visible', () => {
  const [wide] = blocks(css(), '@media (min-width: 901px)');
  assert.ok(wide, 'the wide-layout block must exist');
  const pill = ruleBody(wide, '.headlines-end-next-unread[data-v-test]');
  assert.ok(pill, 'the pill must opt out of the reveal on a wide window');
  assert.match(pill, /opacity:\s*1/);
});

test('each line is driven by its own share of the pull', () => {
  const rest = ruleBody(css(), '.headlines-end-label-rest[data-v-test]');
  assert.ok(rest, 'the resting line rule must exist');
  assert.match(rest, /opacity:\s*var\(--next-unread-rest-opacity, 1\)/);

  const swipe = ruleBody(css(), '.headlines-end-label-swipe[data-v-test]');
  assert.ok(swipe, 'the swipe line rule must exist');
  assert.match(swipe, /opacity:\s*var\(--next-unread-swipe-opacity, 0\)/);
});

test('the two lines share one grid cell so the pill does not resize', () => {
  const body = ruleBody(css(), '.headlines-end-label[data-v-test]');
  assert.ok(body, 'the label wrapper rule must exist');
  assert.match(body, /display:\s*inline-grid/);

  const cell = ruleBody(css(), '.headlines-end-label > span[data-v-test]');
  assert.ok(cell, 'the stacked lines must share a cell');
  assert.match(cell, /grid-area:\s*1\s*\/\s*1/);
});

test('reduced motion drops the pull transform rather than trailing the finger', () => {
  const bodies = blocks(css(), '@media (prefers-reduced-motion: reduce)')
    .map((block) => ruleBody(block, '.headlines-end-next-unread[data-v-test]'))
    .filter(Boolean);
  const reset = bodies.find(
    (body) => /transform:\s*none/.test(body) && /transition:\s*none/.test(body)
  );
  assert.ok(reset, 'a reduced-motion block must drop the pill transform and transition');
});
