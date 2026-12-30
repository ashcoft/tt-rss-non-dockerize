/**
 * Scroll-linked presentation of the end-of-list "next unread" pill.
 *
 * The pill is clickable everywhere; these checks only pin how it looks while the
 * list scrolls: fading in as the end of the list comes into reach, and its label
 * dissolving while the opening swipe commits.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './helpers/load-ts-module.mjs';
import { componentCss, ruleBody } from './helpers/sfc-style.mjs';

const {
  approachProgress,
  affordanceOpacity,
  labelOpacity,
  APPROACH_RANGE_PX,
  RESTING_OPACITY,
  LABEL_FADE,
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

test('the label dissolves monotonically as the swipe commits', () => {
  assert.equal(labelOpacity(0), 1);
  assert.ok(Math.abs(labelOpacity(1) - (1 - LABEL_FADE)) < 1e-9);
  assert.ok(labelOpacity(0.5) < 1);
  assert.ok(labelOpacity(0.5) > labelOpacity(0.9));
  assert.equal(labelOpacity(-1), 1);
  assert.equal(labelOpacity(4), 1 - LABEL_FADE);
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

test('the label follows the commit pull', () => {
  const body = ruleBody(css(), '.headlines-end-label[data-v-test]');
  assert.ok(body, 'the label rule must exist');
  assert.match(body, /opacity:\s*var\(--next-unread-label-opacity, 1\)/);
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
