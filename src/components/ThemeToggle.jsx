import { Moon, Sun } from 'lucide-react';
import { toggleTheme, useTheme } from '../lib/theme';

export default function ThemeToggle({ size = 16 }) {
  const label = useTheme() === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
  const Icon = useTheme() === 'light' ? Moon : Sun;
  return (
    <button type="button" className="icon-btn theme-btn" onClick={toggleTheme} aria-label={label} title={label}>
      <Icon size={size} strokeWidth={1.75} />
    </button>
  );
}
