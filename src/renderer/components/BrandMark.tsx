import { ogs } from '../tokens.js';

/**
 * AIR IDE mark without its plate. Three quadrants take the surrounding text colour, so
 * they follow the app theme; the fourth keeps the logo orange.
 */
export function BrandMark({ size = 18 }: { size?: number }): React.ReactElement {
  return (
    <svg aria-hidden viewBox="2 2 12 12" width={size} height={size}>
      <path fill="currentColor" d="M8 2h1v1h-1zM6 3h1v1h-1zM8 3h2v1h-2zM5 4h2v1h-2zM8 4h3v1h-3zM4 5h3v1h-3zM8 5h4v1h-4zM3 6h4v1h-4zM8 6h5v1h-5zM2 7h5v1h-5zM9 8h5v1h-5zM9 9h4v1h-4zM9 10h3v1h-3zM9 11h2v1h-2zM9 12h1v1h-1z" />
      <path fill={ogs.orange} d="M3 9h5v1h-5zM4 10h4v1h-4zM5 11h3v1h-3zM6 12h2v1h-2zM7 13h1v1h-1z" />
    </svg>
  );
}
