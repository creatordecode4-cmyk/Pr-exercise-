// Privacy, consent and safety text. Shared by the phone app (Privacy screen, first-set screen) and
// the web app (/privacy, the URL the store listings link to).
import { BRAND } from './brand.ts';

export const MIN_AGE = 16;
export const AGE_GATE_TEXT = `You must be ${MIN_AGE} or older to use ${BRAND.name}.`;

// ---------- Safety ----------
export const FITNESS_DISCLAIMER =
  `${BRAND.name} is a fitness game, not medical advice. Check with a doctor before starting if you have ` +
  'an injury, a heart condition, are pregnant, or are unsure whether exercise is safe for you.';
export const WARM_UP_TEXT = 'Warm up first: 3 to 5 minutes of easy movement (marching, arm circles, a few slow squats).';
export const STOP_IF_PAIN = 'Stop if you feel pain, dizziness or chest tightness. A missed rep costs nothing; an injury costs weeks.';

// ---------- Consent ----------
export const CAMERA_CONSENT =
  'The camera watches your body to count reps and check form. The video stays on this phone and is never ' +
  'uploaded or saved. Only small rep events go to our server: rep number, whether it counted, a form score and timing.';

// ---------- Privacy policy ----------
// STUB: plain-language draft written from what the code does. A lawyer must review it before launch
// (India DPDP Act 2023, GDPR if EU users, Play / App Store rules). Fill in the contact address and entity.
export const PRIVACY_CONTACT = 'privacy@example.com'; // STUB: real address before launch
export const PRIVACY_UPDATED = '2026-12-13';
/** STUB: real support address before launch. While it is a placeholder, the apps say so instead of linking to it. */
export const SUPPORT_EMAIL = 'support@example.com';
export const isPlaceholderEmail = (e: string) => /@example\.(com|org|net)$/i.test(e);
/** Shown on both legal pages until a lawyer has reviewed them. */
export const LEGAL_DRAFT = 'Draft. This text needs a lawyer’s review before public launch.';

export const PRIVACY_POLICY: { heading: string; body: string }[] = [
  {
    heading: 'Who we are',
    body: `${BRAND.name} is a fitness app that counts reps with your phone camera. Contact: ${PRIVACY_CONTACT}.`,
  },
  {
    heading: 'Camera video stays on your phone',
    body: 'Rep counting runs on your device. We never upload, store or see your workout video. ' +
      'We receive rep events only: rep number, whether it counted, the reason it did not, a form score and timing. ' +
      'The website never uses your camera.',
  },
  {
    heading: 'What we store',
    body: 'Your account (email, display name, profile picture if you sign in with Google); your profile answers ' +
      '(goal, level, training days, sex, height, weight, age) used to build your plan and calorie estimate; workouts, XP and ranks; ' +
      'friends and battles; meals you log; push notification settings and device tokens; feedback you send.',
  },
  {
    heading: 'Food photos',
    body: 'Food photos are only used if you agree first: the phone app asks before your first scan. When you scan a meal, ' +
      'that photo is sent to our server and to Anthropic, our AI provider, to estimate nutrition. We delete it after the ' +
      'estimate unless you turn on "Keep photo". Meals you add by hand (phone or website) use no photo. Estimates are approximate.',
  },
  {
    heading: 'Who can see what',
    body: 'Only you can see your profile, workouts and meals. Friends you accept can see your name, picture, ranks ' +
      'and the battles you play with them. Nobody else can.',
  },
  {
    heading: 'Usage and error data',
    body: 'We record anonymous app events and error messages to fix bugs (for example "set finished" or a crash ' +
      'message). They carry no user ID, email or device ID, and times are rounded to the hour. You can turn this off in Settings.',
  },
  {
    heading: 'Notifications',
    body: 'Push messages go through Expo, Apple and Google. They name the exercise only, never your friends or scores. ' +
      'Turn each type off, or set quiet hours, in Settings.',
  },
  {
    heading: 'Service providers',
    body: 'Supabase (database, sign-in, hosting), Anthropic (food photo analysis), Expo, Apple and Google (push ' +
      'notifications, app delivery). We do not sell your data and show no ads.',
  },
  {
    heading: 'Delete your account',
    body: 'Delete account (Settings in the phone app, or Profile on the website) removes your account and every row ' +
      'linked to it at once, including battles with friends and stored food photos. Server backups roll off on their own schedule.', // STUB: confirm backup retention
  },
  {
    heading: 'Age',
    body: `You must be ${MIN_AGE} or older to use ${BRAND.name}.`,
  },
];

// ---------- Terms of use ----------
// STUB: plain-language draft written from what the apps do. A lawyer must review it before launch
// (governing law, liability limits, the company's legal name and address are still open).
export const TERMS_UPDATED = '2026-12-13';
export const TERMS: { heading: string; body: string }[] = [
  {
    heading: 'Who can use it',
    body: `You must be ${MIN_AGE} or older. One account per person. Keep your sign-in safe; you are responsible for what happens in your account.`,
  },
  {
    heading: 'Not medical advice',
    body: FITNESS_DISCLAIMER + ' Calorie and protein numbers are estimates, not prescriptions.',
  },
  {
    heading: 'Train safely',
    body: `${WARM_UP_TEXT} ${STOP_IF_PAIN} You choose how hard to train, and you train at your own risk.`,
  },
  {
    heading: 'Fair play',
    body: 'Ranks and battles only mean something if they are honest. Do not trick the camera referee, use someone else ' +
      'to do your reps, or tamper with the app. Sets and battles the referee flags can be held for review and may not count.',
  },
  {
    heading: 'Names and friends',
    body: 'Friends you accept can see your display name, picture, ranks and your battles with them. Anyone who knows your ' +
      'username can send you a friend request. ' +
      'Do not use a name that impersonates someone or is offensive; we may change or remove such names.',
  },
  {
    heading: 'The service can change',
    body: 'We are a small team building this in the open. Features can change or stop, and the app can be down at times. ' +
      'It is provided as it is, without promises we cannot keep.',
  },
  {
    heading: 'Your data and leaving',
    body: 'The privacy policy explains what we store. You can delete your account at any time from the phone app or the ' +
      'website; that removes your data as described there.',
  },
  {
    heading: 'Contact',
    body: `Questions about these terms: ${PRIVACY_CONTACT}.`,
  },
];
