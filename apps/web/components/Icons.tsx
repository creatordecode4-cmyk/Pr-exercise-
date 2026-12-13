// Small original line icons (24px grid, 2px stroke, currentColor). Decorative: the label next to them is the name.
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
