// Workout photographs, chosen by the planned day. Sources and licences: assets/photo/CREDITS.md.
export const PHOTOS = { dumbbell: 'assets/photo/dumbbell.webp', treadmill: 'assets/photo/treadmill.webp', gym: 'assets/photo/gym.webp', recovery: 'assets/photo/recovery.webp' };
export const heroPhoto = ({ place, rest, lighter }) => (rest ? PHOTOS.recovery : place === 'gym' ? PHOTOS.gym : lighter ? PHOTOS.treadmill : PHOTOS.dumbbell);
