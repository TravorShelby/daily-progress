import { Colors } from '@/constants/theme';
import { useScheme } from '@/store/theme-context';

/** 当前有效配色(已考虑用户的「跟随系统/浅/深」偏好)。 */
export function useTheme() {
  return Colors[useScheme()];
}
