import { useTheme } from '../app/theme.ts';
import { Button } from './controls.tsx';

export function ThemeButton() {
  const { theme, toggle } = useTheme();
  return <Button variant="quiet" onClick={toggle}>{theme === 'dark' ? 'Use light mode' : 'Use dark mode'}</Button>;
}
