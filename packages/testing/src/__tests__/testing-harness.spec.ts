import { describe, expect, it } from 'vitest';
import {
  createSeededRandom,
  FakeClock,
  generateSyntheticTopology,
  RecordingRenderBackend,
} from '@nova-cbb/topo-testing';

describe('@nova-cbb/topo-testing Infrastructure Harness (GREEN Baseline)', () => {
  it('FakeClock advances deterministically', () => {
    const clock = new FakeClock(1000);
    expect(clock.now()).toBe(1000);
    expect(clock.advance(250)).toBe(1250);
  });

  it('generateSyntheticTopology is deterministic for identical seeds', () => {
    const a = generateSyntheticTopology({ nodeCount: 100, edgeCount: 120, seed: 2026 });
    const b = generateSyntheticTopology({ nodeCount: 100, edgeCount: 120, seed: 2026 });
    expect(a).toEqual(b);
    expect(a.graph.nodes).toHaveLength(100);
    expect(a.graph.edges).toHaveLength(120);
  });

  it('RecordingRenderBackend captures palette updates and frame submissions', () => {
    const backend = new RecordingRenderBackend();
    backend.updatePalette(new Uint8Array(16384), 4096);
    backend.submitFrame(12);
    expect(backend.paletteUploads).toEqual([{ slotCount: 4096, byteLength: 16384 }]);
    expect(backend.submittedFrames).toEqual([{ frameId: 1, dirtyCount: 12 }]);
    expect(createSeededRandom(7)()).toBeGreaterThanOrEqual(0);
  });
});
