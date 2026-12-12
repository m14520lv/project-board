import { describe, expect, it } from 'vitest';
import {
  afterHealth,
  needsNetworkText,
  networkNeed,
  offNetworkFor,
  offNetworkText,
  readNetwork,
} from './network';
import { requirementText } from './platform';

describe('readNetwork', () => {
  it('keeps the known features in order and a boolean reachable', () => {
    expect(readNetwork({ needs: ['chat', 'tracker', 'bogus', 3, 'ai', 'calendar'], reachable: false }, 'x')).toEqual({
      needs: ['tracker', 'ai', 'calendar', 'chat'],
      reachable: false,
    });
    expect(readNetwork({ needs: [], reachable: true }, 'x')).toEqual({ needs: [], reachable: true });
  });

  it('reads anything else as unknown', () => {
    expect(readNetwork({ needs: ['ai'], reachable: 'no' }, '')).toEqual({ needs: ['ai'], reachable: null });
    expect(readNetwork({ needs: 'ai' }, '')).toEqual({ needs: [], reachable: null });
  });

  it('an older bridge with a network hint needs it for the tracker; one without needs nothing', () => {
    expect(readNetwork(undefined, 'Connect to the office VPN')).toEqual({ needs: ['tracker'], reachable: null });
    expect(readNetwork(null, '')).toEqual({ needs: [], reachable: null });
    expect(readNetwork('network', '')).toEqual({ needs: [], reachable: null });
  });
});

describe('the words', () => {
  it('uses the bridge hint as a clause, else generic words', () => {
    expect(needsNetworkText('Connect to the office VPN')).toBe('Needs your company network: connect to the office VPN.');
    expect(needsNetworkText('  Connect to the office VPN.  ')).toBe('Needs your company network: connect to the office VPN.');
    expect(needsNetworkText('VPN required')).toBe('Needs your company network: VPN required.');
    expect(needsNetworkText('')).toBe('Needs your company network (VPN).');
    expect(needsNetworkText(' . ')).toBe('Needs your company network (VPN).');
  });

  it('the off-network line', () => {
    expect(offNetworkText('Connect to the office VPN')).toBe('Needs your company network: connect to the office VPN.');
  });

  it('never names a specific network itself', () => {
    for (const s of [needsNetworkText(''), offNetworkText(''), requirementText('mac', 'maybe'), requirementText('mac', { clause: '' })]) {
      expect(s).not.toMatch(/roblox|globalprotect|\bros\b|sapi|rbx|gateway/i);
    }
  });
});

describe('when to say it', () => {
  it('after /health: the bridge decides when it knows, else what the app saw stays', () => {
    expect(afterHealth(true, true)).toBe(false);
    expect(afterHealth(false, false)).toBe(true);
    expect(afterHealth(true, null)).toBe(true);
    expect(afterHealth(false, null)).toBe(false);
  });

  it('only for a feature the bridge says needs it, while the network is out of reach', () => {
    const network = { needs: ['tracker', 'ai'] as const, reachable: false };
    const net = { ...network, needs: [...network.needs] };
    expect(offNetworkFor(net, 'ai', true)).toBe(true);
    expect(offNetworkFor(net, 'chat', true)).toBe(false);
    expect(offNetworkFor(net, 'ai', false)).toBe(false);
    expect(offNetworkFor(null, 'ai', true)).toBe(false);
    expect(offNetworkFor(undefined, 'ai', true)).toBe(false);
  });

  it('the requirements line: "maybe" before any bridge if asked, the clause for a needed feature, else nothing', () => {
    const hinted = { networkHint: 'Connect to the office VPN', network: { needs: ['tracker' as const], reachable: null } };
    expect(networkNeed(null, ['tracker'], 'maybe')).toBe('maybe');
    expect(networkNeed(undefined, ['ai'])).toBeNull();
    expect(networkNeed(hinted, ['tracker'])).toEqual({ clause: 'connect to the office VPN' });
    expect(networkNeed({ ...hinted, networkHint: '' }, ['ai', 'tracker'])).toEqual({ clause: '' });
    expect(networkNeed(hinted, ['ai', 'chat'])).toBeNull();
  });
});
