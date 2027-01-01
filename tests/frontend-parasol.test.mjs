import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parasolPose, RIB_COUNT } from '../src/frontend/components/about/parasol.js';

test('bamboo ribs pivot without stretching as the runner slides toward the crown', () => {
  const closed = parasolPose(0);
  const length = ({ x, y, z }) => Math.hypot(x, y, z);
  const ribLength = length(closed.tips[0]);
  let previous = closed;
  for (let i = 1; i <= 100; i++) {
    const pose = parasolPose(i / 100);
    assert.equal(pose.tips.length, RIB_COUNT);
    assert.ok(pose.runner <= previous.runner);
    for (const tip of pose.tips) {
      assert.ok(Math.abs(length(tip) - ribLength) < 1e-6);
    }
    previous = pose;
  }
  assert.ok(previous.runner < closed.runner / 4);
  assert.ok(parasolPose(.52).tips[0].x > closed.tips[0].x * 10);
});

test('the fully opened paper turns around the handle before the letter appears', () => {
  const open = parasolPose(.52);
  const closeup = parasolPose(.8);
  assert.equal(open.turn, 0);
  assert.equal(open.runner, closeup.runner);
  assert.ok(closeup.sin < open.sin);
  assert.ok(closeup.tips[0].x < open.tips[0].x / 2);
  assert.ok(closeup.tips[0].y > open.tips[0].y);
  assert.ok(Math.abs(closeup.roll - open.roll) < .1);
});
