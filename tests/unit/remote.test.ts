import { describe, expect, it } from 'vitest';
import { cleanCommand, cleanPanel, MAX_LASER_POINTS } from '@shared/remote';

/** The remote's link needs no sign-in, so what comes from it is read strictly. */
describe('what a remote control may ask', () => {
  it('passes what is listed, and only its own fields', () => {
    expect(cleanCommand({ do: 'camera', on: true, extra: 'x' })).toEqual({
      do: 'camera',
      on: true,
    });
    expect(cleanCommand({ do: 'end' })).toEqual({ do: 'end' });
    expect(cleanCommand({ do: 'record', what: 'stop' })).toEqual({ do: 'record', what: 'stop' });
  });

  it('refuses anything else', () => {
    for (const bad of [
      null,
      'camera',
      {},
      { do: 'delete' },
      { do: 'camera', on: 'yes' },
      { do: 'record', what: 'start' },
      { do: 'resolution', value: 4320 },
      { do: 'layout', layout: { shape: 'star' } },
      { do: 'stamp', stamp: 'x'.repeat(40), x: 1, y: 1 },
      { do: 'stamp', stamp: '⭐', x: NaN, y: 1 },
      { do: 'laser', points: [] },
      { do: 'laser', points: 'all' },
    ]) {
      expect(cleanCommand(bad)).toBeNull();
    }
  });

  it('keeps the camera on the slide and the laser to a bounded message', () => {
    expect(cleanCommand({ do: 'layout', layout: { x: -3, w: 9, shape: 'wide' } })).toEqual({
      do: 'layout',
      layout: { x: 0, w: 1, shape: 'wide' },
    });
    const many = Array.from({ length: 500 }, (_, x) => ({ x, y: 0, age: 1e9 }));
    const laser = cleanCommand({ do: 'laser', start: true, points: [null, ...many] });
    if (laser?.do !== 'laser') throw new Error('not a laser');
    expect(laser.points.length).toBeLessThanOrEqual(MAX_LASER_POINTS);
    expect(laser.points[0]).toEqual({ x: 0, y: 0, age: 1000 });
  });
});

describe('what a remote control is told', () => {
  it('fills in what is missing and drops what is not listed', () => {
    expect(cleanPanel({ camera: true, recording: 'exploding', secret: 1 })).toEqual({
      canRecord: false,
      audience: false,
      camera: true,
      mic: false,
      slideSound: false,
      layout: { x: 0, y: 0, w: 0.2, shape: 'circle' },
      resolution: 1080,
      recording: 'idle',
      recordedMs: 0,
      problem: null,
    });
    expect(cleanPanel(undefined)).toBeNull();
  });
});
