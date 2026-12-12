import { Laptop } from 'lucide-react';
import { bridgeRequirementText } from '../../lib/platform';
import type { NetworkNeed } from '../../logic/network';
import styles from './BridgeReach.module.css';

/**
 * §17.5 what the bridge needs (D-166), wherever it's introduced, as one line: "Needs a Mac on your company network: … .
 * Windows isn’t supported yet.", or on an iPhone or iPad, that the Mac connects and this device shows its synced data.
 * Gray, with an icon beside the words.
 */
export function BridgeRequirement({ network = null }: { network?: NetworkNeed }) {
  const text = bridgeRequirementText(network);
  return (
    <p className={styles.requirement} data-bridge-requirement="">
      <Laptop size={14} strokeWidth={1.75} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}
