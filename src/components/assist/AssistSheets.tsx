import { AnimatePresence } from 'motion/react';
import { createPortal } from 'react-dom';
import { useUi } from '../../store/ui';
import { CaptureSheet } from './CaptureSheet';
import { DigestSheet } from './DigestSheet';
import { MatchSheet } from './MatchSheet';
import { PlanDaySheet } from './PlanDaySheet';

const close = () => useUi.getState().openSheet(null);

/** The one open §18 sheet, if any. Its own chunk, loaded after the board like ⌘K and Settings. */
export function AssistSheets() {
  const sheet = useUi((s) => s.sheet);
  return createPortal(
    <AnimatePresence>
      {sheet?.kind === 'capture' && <CaptureSheet key="capture" mode={sheet.mode} projectId={sheet.projectId} eventTitle={sheet.eventTitle} onClose={close} />}
      {sheet?.kind === 'plan' && <PlanDaySheet key="plan" onClose={close} />}
      {sheet?.kind === 'digest' && <DigestSheet key="digest" onClose={close} />}
      {sheet?.kind === 'match' && <MatchSheet key={`match-${sheet.projectId ?? sheet.eventTitle}`} eventTitle={sheet.eventTitle} projectId={sheet.projectId} dismiss={sheet.dismiss} onClose={close} />}
    </AnimatePresence>,
    document.body,
  );
}
