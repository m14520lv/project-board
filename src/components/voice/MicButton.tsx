import { ExternalLink, Mic } from 'lucide-react';
import { useRef, useState } from 'react';
import { deviceBridgeSupport } from '../../lib/platform';
import { macAppReleaseUrl } from '../../logic/dockApp';
import { inMacApp, macHasVoice, postToMac } from '../../voice/mac';
import { Popover } from '../Popover';
import { Tooltip } from '../Tooltip';
import header from '../Header.module.css';
import styles from './Voice.module.css';

/**
 * §20 the header's mic: as quiet as the other gray icons, so the plan pills stay the loudest thing on screen. In the
 * Mac app it opens the voice panel; in a browser it says where voice lives. Only on a Mac, where the app runs.
 */
export function MicButton() {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (deviceBridgeSupport() !== 'mac') return null;

  const onClick = () => {
    if (macHasVoice() && postToMac({ type: 'open' })) return;
    setOpen((o) => !o);
  };

  return (
    <>
      <Tooltip content="Voice">
        <button
          ref={button}
          type="button"
          className={`${header.iconButton} ${styles.mic}`}
          onClick={onClick}
          aria-label="Voice"
          aria-haspopup={macHasVoice() ? undefined : 'dialog'}
          aria-expanded={macHasVoice() ? undefined : open}
          data-voice-trigger=""
        >
          <Mic size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>
      <Popover anchor={button.current} open={open} onClose={() => setOpen(false)} label="Voice" align="end" className={styles.micPopover}>
        <p className={styles.micTitle}>{inMacApp() ? 'Voice needs the latest Mac app' : 'Voice works in the Project Board Mac app'}</p>
        <p className={styles.micText}>
          {'Hold a shortcut and speak. It proposes to\u2011dos, notes, and Slack messages, and nothing is sent until you confirm.'}
        </p>
        <a className={styles.micLink} href={macAppReleaseUrl(window.location)} target="_blank" rel="noopener noreferrer" data-autofocus="">
          <ExternalLink size={13} strokeWidth={1.75} aria-hidden="true" />
          Get the Mac app
        </a>
      </Popover>
    </>
  );
}
