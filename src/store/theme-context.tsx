/** 有效配色方案上下文:由 settings.theme(跟随系统/浅/深)解析后下发,供 useTheme 读取。 */
import { createContext, type ReactNode, useContext } from 'react';

export type Scheme = 'light' | 'dark';

const ThemeModeContext = createContext<Scheme>('light');

export function ThemeModeProvider({
  scheme,
  children,
}: {
  scheme: Scheme;
  children: ReactNode;
}) {
  return <ThemeModeContext.Provider value={scheme}>{children}</ThemeModeContext.Provider>;
}

export function useScheme(): Scheme {
  return useContext(ThemeModeContext);
}
