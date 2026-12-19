// Small original line icons (24px grid, 2px stroke, currentColor). Decorative: the label next to them is the name.
import { TAB_HEADER, type TabKey } from '@pr/core';

type P = { size?: number };
const svg = (size: number, body: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{body}</svg>
);
export const HomeIcon = ({ size = 24 }: P) => svg(size, <><path d="M4 11.5 12 5l8 6.5" /><path d="M6.5 10v9h11v-9" /><path d="M10.5 19v-4.5h3V19" /></>);
export const ProgressIcon = ({ size = 24 }: P) => svg(size, <><path d="M5 19V13" /><path d="M10 19V9" /><path d="M15 19v-7" /><path d="M20 19V5" /></>);
export const ArenaIcon = ({ size = 24 }: P) => svg(size, <><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" /><path d="m13 7-3 5.5h4L11 17" /></>);
export const ProfileIcon = ({ size = 24 }: P) => svg(size, <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1.2-3.6 3.9-5.5 7-5.5s5.8 1.9 7 5.5" /></>);
export const PlusIcon = ({ size = 28 }: P) => svg(size, <><path d="M12 5v14" /><path d="M5 12h14" /></>);
export const FoodIcon = ({ size = 24 }: P) => svg(size, <><path d="M4 12h16a8 8 0 0 1-16 0Z" /><path d="M9 8c0-2 2-2 2-4" /><path d="M13 8c0-2 2-2 2-4" /></>);
export const WorkoutIcon = ({ size = 24 }: P) => svg(size, <><path d="M7 7v10" /><path d="M17 7v10" /><path d="M4 9.5v5" /><path d="M20 9.5v5" /><path d="M7 12h10" /></>);
export const ChallengeIcon = ({ size = 24 }: P) => svg(size, <><circle cx="8" cy="9" r="3" /><path d="M3 19c.8-2.8 2.7-4.3 5-4.3s4.2 1.5 5 4.3" /><path d="M17 6v6" /><path d="M14 9h6" /></>);
export const NutritionIcon = FoodIcon;
export const FlameIcon = ({ size = 24 }: P) => svg(size, <><path d="M12 21c3.9 0 6.5-2.6 6.5-6.2 0-3.4-2.3-5.6-3.6-7.8-.3 1.9-1.2 3-2.4 3.6.3-3.1-1.2-5.8-3.5-7.6.2 3-1.8 5.1-3.2 7.1C4.8 11.6 5.5 13 5.5 14.8 5.5 18.4 8.1 21 12 21Z" /><path d="M12 21c-1.7 0-2.9-1.2-2.9-2.9 0-1.8 1.6-2.9 2.9-4.6 1.3 1.7 2.9 2.8 2.9 4.6 0 1.7-1.2 2.9-2.9 2.9Z" /></>);
export const TrophyIcon = ({ size = 24 }: P) => svg(size, <><path d="M8 4h8v5a4 4 0 0 1-8 0Z" /><path d="M8 6H5a3 3 0 0 0 3 4" /><path d="M16 6h3a3 3 0 0 1-3 4" /><path d="M12 13v4" /><path d="M8.5 20h7" /><path d="M10 17h4v3h-4z" /></>);
export const MoonIcon = ({ size = 24 }: P) => svg(size, <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z" />);
export const TargetIcon = ({ size = 24 }: P) => svg(size, <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r=".6" /></>);
/** Icon chip in front of a page title, so the main screens do not all look the same (TAB_HEADER in @pr/core). */
const PAGE_ICON: Record<TabKey, (p: P) => React.JSX.Element> = { home: HomeIcon, train: WorkoutIcon, battle: ArenaIcon, food: FoodIcon, progress: ProgressIcon };
export const PageIcon = ({ tab }: { tab: TabKey }) => {
  const Icon = PAGE_ICON[tab];
  return <span className={`page-icon ${TAB_HEADER[tab].tone}`} aria-hidden="true"><Icon size={22} /></span>;
};
export const ChevronIcon = ({ size = 20 }: P) => svg(size, <path d="m9 6 6 6-6 6" />);
