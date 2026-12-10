import { describe, expect, it } from 'vitest';
import { browserEngine, httpBlocked, reachLabel, reachReason, unreachable } from './reach';

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
const HEADLESS = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.8154.6 Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15.0; rv:150.0) Gecko/20100101 Firefox/150.0';
const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/156.0 Mobile/15E148 Safari/604.1';
const FIREFOX_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/150.0 Mobile/15E148 Safari/605.1.15';

const HOSTED = { protocol: 'https:', hostname: 'you.github.io' };
const DEV = { protocol: 'http:', hostname: 'localhost' };

describe('browserEngine', () => {
  it('tells Safari, Chromium browsers, and Firefox apart; every iOS browser is WebKit', () => {
    expect(browserEngine(SAFARI)).toBe('webkit');
    expect(browserEngine(CHROME)).toBe('blink');
    expect(browserEngine(HEADLESS)).toBe('blink');
    expect(browserEngine(EDGE)).toBe('blink');
    expect(browserEngine(FIREFOX)).toBe('gecko');
    expect(browserEngine(CHROME_IOS)).toBe('webkit');
    expect(browserEngine(FIREFOX_IOS)).toBe('webkit');
    expect(browserEngine('')).toBe('webkit');
  });
});

describe('unreachable', () => {
  it('Safari on an https page needs the trusted certificate; on a loopback or http page nothing blocks it', () => {
    expect(unreachable(HOSTED, 'webkit', 'prompt')).toBe('needs_trust');
    expect(unreachable(DEV, 'webkit', 'unknown')).toBe('absent');
    expect(unreachable({ protocol: 'https:', hostname: 'localhost' }, 'webkit', 'unknown')).toBe('absent');
    expect(unreachable({ protocol: 'http:', hostname: 'board.example' }, 'webkit', 'unknown')).toBe('absent');
  });

  it('Chromium reads its Local network access permission, except on a loopback page', () => {
    expect(unreachable(HOSTED, 'blink', 'denied')).toBe('blocked');
    expect(unreachable(HOSTED, 'blink', 'prompt')).toBe('asking');
    expect(unreachable(HOSTED, 'blink', 'granted')).toBe('absent');
    expect(unreachable(HOSTED, 'blink', 'unknown')).toBe('absent');
    expect(unreachable(DEV, 'blink', 'denied')).toBe('absent');
    expect(unreachable({ protocol: 'http:', hostname: '127.0.0.1' }, 'blink', 'prompt')).toBe('absent');
    expect(unreachable({ protocol: 'http:', hostname: '[::1]' }, 'blink', 'denied')).toBe('absent');
    expect(unreachable({ protocol: 'http:', hostname: 'board.localhost' }, 'blink', 'denied')).toBe('absent');
  });

  it('Firefox lets https pages reach loopback, so a failure means nothing is running', () => {
    expect(unreachable(HOSTED, 'gecko', 'denied')).toBe('absent');
  });
});

describe('httpBlocked', () => {
  it('only Safari on a non-loopback https page', () => {
    expect(httpBlocked(HOSTED, 'webkit')).toBe(true);
    expect(httpBlocked(DEV, 'webkit')).toBe(false);
    expect(httpBlocked({ protocol: 'https:', hostname: 'localhost' }, 'webkit')).toBe(false);
    expect(httpBlocked(HOSTED, 'blink')).toBe(false);
    expect(httpBlocked(HOSTED, 'gecko')).toBe(false);
  });
});

describe('reachLabel and reachReason', () => {
  it('words for each state', () => {
    expect(reachLabel('absent')).toBe('Not found on this Mac');
    expect(reachLabel('needs_trust')).toBe('Safari can’t reach it yet');
    expect(reachLabel('blocked')).toBe('Blocked by your browser');
    expect(reachLabel('asking')).toBe('Waiting for your browser’s permission');
    for (const r of ['needs_trust', 'blocked', 'asking'] as const) expect(reachReason(r)).toBe('browser can’t reach the bridge');
    for (const r of ['absent', 'found', null] as const) expect(reachReason(r)).toBe('bridge not running');
  });
});
