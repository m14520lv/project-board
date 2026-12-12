import { describe, expect, it } from 'vitest';
import { FROM_YOUR_MAC, MAC_ONLY, bridgeSupport, devicePlatform, requirementText, unavailableText, type DevicePlatform } from './platform';

const UA = {
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  linuxWebKit: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  chromeos: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.0.0 Mobile/15E148 Safari/604.1',
  ipadOld: 'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1',
};

describe('devicePlatform', () => {
  it.each<[string, DevicePlatform]>([
    ['macOS', 'mac'],
    ['Windows', 'windows'],
    ['Linux', 'linux'],
    ['Android', 'android'],
    ['Chrome OS', 'chromeos'],
    ['ChromeOS', 'chromeos'],
    ['iOS', 'ios'],
    [' macos ', 'mac'],
  ])('trusts userAgentData.platform %j over the user agent', (uaPlatform, expected) => {
    // Playwright's "Desktop Chrome" says Windows in its user agent while Chromium reports the real platform here.
    expect(devicePlatform({ uaPlatform, userAgent: UA.windows })).toBe(expected);
    expect(devicePlatform({ uaPlatform, userAgent: UA.macSafari })).toBe(expected);
  });

  it('falls back to the user agent when userAgentData is missing, empty, or unknown', () => {
    expect(devicePlatform({ userAgent: UA.macSafari })).toBe('mac');
    expect(devicePlatform({ uaPlatform: null, userAgent: UA.macFirefox })).toBe('mac');
    expect(devicePlatform({ uaPlatform: '', userAgent: UA.macChrome })).toBe('mac');
    expect(devicePlatform({ uaPlatform: 'Fuchsia', userAgent: UA.windowsFirefox })).toBe('windows');
  });

  it.each<[keyof typeof UA, DevicePlatform]>([
    ['macSafari', 'mac'],
    ['macChrome', 'mac'],
    ['macFirefox', 'mac'],
    ['windows', 'windows'],
    ['windowsFirefox', 'windows'],
    ['linux', 'linux'],
    ['linuxWebKit', 'linux'],
    ['chromeos', 'chromeos'],
    ['android', 'android'],
    ['iphone', 'ios'],
    ['iphoneChrome', 'ios'],
    ['ipadOld', 'ios'],
  ])('reads %s from the user agent', (name, expected) => {
    expect(devicePlatform({ userAgent: UA[name] })).toBe(expected);
  });

  it('tells an iPad that calls itself a Mac by its touch points', () => {
    expect(devicePlatform({ userAgent: UA.macSafari, maxTouchPoints: 5 })).toBe('ios');
    expect(devicePlatform({ userAgent: UA.macSafari, maxTouchPoints: 1 })).toBe('mac');
    expect(devicePlatform({ userAgent: UA.macSafari, maxTouchPoints: 0 })).toBe('mac');
  });

  it('says unknown for anything else', () => {
    expect(devicePlatform({ userAgent: '' })).toBe('unknown');
    expect(devicePlatform({ userAgent: 'curl/8.7.1' })).toBe('unknown');
  });
});

describe('bridgeSupport and unavailableText', () => {
  it('a Mac, or a device it cannot tell, can run the bridge and needs no note', () => {
    for (const p of ['mac', 'unknown'] as const) {
      expect(bridgeSupport(p)).toBe('mac');
      expect(unavailableText(bridgeSupport(p))).toBeNull();
    }
  });

  it('iPhone and iPad connect from the Mac and show its synced data', () => {
    expect(bridgeSupport('ios')).toBe('ios');
    expect(unavailableText('ios')).toBe(FROM_YOUR_MAC);
    expect(FROM_YOUR_MAC).toBe('Connect from your Mac; this device shows the last synced data.');
  });

  it('every other device needs a Mac', () => {
    for (const p of ['windows', 'linux', 'android', 'chromeos'] as const) {
      expect(bridgeSupport(p)).toBe('other');
      expect(unavailableText(bridgeSupport(p))).toBe(MAC_ONLY);
    }
    expect(MAC_ONLY).toBe('Needs a Mac. Windows isn’t supported yet.');
  });
});

describe('requirementText', () => {
  it('on a Mac, one line for the Mac and the company network', () => {
    expect(requirementText('mac')).toBe(MAC_ONLY);
    expect(requirementText('mac', null)).toBe(MAC_ONLY);
    expect(requirementText('mac', 'maybe')).toBe(
      'Needs a Mac, and maybe your company network (VPN). Windows isn’t supported yet.',
    );
    expect(requirementText('mac', { clause: 'connect to the office VPN' })).toBe(
      'Needs a Mac on your company network: connect to the office VPN. Windows isn’t supported yet.',
    );
    expect(requirementText('mac', { clause: '' })).toBe('Needs a Mac on your company network (VPN). Windows isn’t supported yet.');
  });

  it('elsewhere, only why it can’t run here, whatever the network', () => {
    expect(requirementText('other', { clause: 'connect to the office VPN' })).toBe(MAC_ONLY);
    expect(requirementText('ios', 'maybe')).toBe(FROM_YOUR_MAC);
  });
});
