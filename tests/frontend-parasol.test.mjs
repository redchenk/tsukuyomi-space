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
  assert.ok(previous.tips[0].x > closed.tips[0].x * 10);
});
