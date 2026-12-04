import { Heart } from './Heart';

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <div className={`logo logo-${size}`}>
      <Heart filled size={size === 'lg' ? 54 : size === 'md' ? 40 : 26} />
      <div className="logo-text">
        <span className="logo-top">Letztes</span>
        <span className="logo-bottom">Herz</span>
      </div>
    </div>
  );
}
