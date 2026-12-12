import { describe, expect, it } from 'vitest';
import {
  afterHealth,
  bridgeNote,
  MAYBE_NETWORK_NOTE,
  needsNetworkText,
  offNetworkFor,
  offNetworkText,
  readNetwork,
  trackerNetworkNote,
} from './network';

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

  it('the tracker note, the note before any bridge, and the off-network line', () => {
    expect(trackerNetworkNote('')).toBe('Needs your company network (VPN). Without it, linked cards show their last synced status.');
    expect(trackerNetworkNote('Connect to the office VPN')).toBe(
      'Needs your company network: connect to the office VPN. Without it, linked cards show their last synced status.',
    );
    expect(MAYBE_NETWORK_NOTE).toMatch(/^Your tracker may need your company network \(VPN\)\./);
    expect(offNetworkText('Connect to the office VPN')).toBe('Needs your company network: connect to the office VPN.');
  });

  it('never names a specific network itself', () => {
    for (const s of [needsNetworkText(''), trackerNetworkNote(''), MAYBE_NETWORK_NOTE, offNetworkText('')]) {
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

  it('the bridge stop: "may" before any bridge, specific after, nothing for a bridge that needs none', () => {
    expect(bridgeNote(null)).toBe(MAYBE_NETWORK_NOTE);
    expect(bridgeNote({ networkHint: 'Connect to the office VPN', network: { needs: ['tracker'], reachable: null } })).toBe(
      trackerNetworkNote('Connect to the office VPN'),
    );
    expect(bridgeNote({ networkHint: '', network: { needs: ['ai'], reachable: null } })).toBeNull();
  });
});
