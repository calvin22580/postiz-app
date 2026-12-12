// OURS: honest unavailable view for /auth/trial when public trials are off (served with HTTP 404).
import { TrialUnavailable } from '@gitroom/frontend/ours/trial/trial.unavailable';

export default function TrialNotFound() {
  return <TrialUnavailable />;
}
