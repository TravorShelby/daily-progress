// Allow side-effect CSS imports (web font variables in global.css). On native these
// are no-ops handled by Expo's Metro; this declaration just satisfies TypeScript.
declare module '*.css';
