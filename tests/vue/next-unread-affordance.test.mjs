/**
 * The end-of-list affordance has to stay reachable at the end of the scroll.
 *
 * The auto-catchup spacer is a full viewport tall. When its height was counted
 * on top of its own padding the pill was pushed above the list's top edge, under
 * the header, where the tap landed on the toolbar instead of advancing.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { componentCss, ruleBody, ruleBodies } from './helpers/sfc-style.mjs';

const css = () => componentCss('HeadlinesList.vue');

test('the end affordance sticks below the list top instead of scrolling under the header', () => {
  const body = ruleBody(css(), '.headlines-end-next-unread[data-v-test]');
  assert.ok(body, 'the pill rule must exist');
  assert.match(body, /position:\s*sticky/);
  assert.match(body, /top:\s*var\(--ttrss-space-2,\s*8px\)/);
});

test('the auto-catchup spacer fits the visible list, padding included', () => {
  const bodies = ruleBodies(css(), "data-auto-catchup");
  const spacer = bodies.find((entry) => entry.includes('100dvh'));
  assert.ok(spacer, 'the auto-catchup spacer rule must size itself from the viewport');
  assert.match(spacer, /box-sizing:\s*border-box/);
  // The vh fallback keeps the spacer full height on browsers without dvh.
  // The dvh declaration must come last, or browsers that understand it would
  // be handed the vh fallback instead.
  const vh = spacer.search(/min-height:\s*calc\(100vh - var\(--app-header-height, 44px\)\)/);
  const dvh = spacer.search(/min-height:\s*calc\(100dvh - var\(--app-header-height, 44px\)\)/);
  assert.ok(vh >= 0, 'the vh fallback must be declared');
  assert.ok(dvh > vh, 'the dvh height must override the vh fallback');
});
