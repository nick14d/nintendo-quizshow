import type { ConnStatus } from '../lib/connection';

export function ConnectionBanner({ status }: { status: ConnStatus }) {
  if (status === 'online') return null;
  return (
    <div className="conn-banner" role="status" data-testid="conn-banner">
      {status === 'connecting' ? 'Verbinde …' : 'Verbindung unterbrochen – verbinde neu …'}
    </div>
  );
}
