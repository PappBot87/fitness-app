// Exercise library. img = Everkinetic illustration number (CC BY-SA 4.0);
// art = a simple drawing made for this app (src/figures.js).
// clip = a short looping video in assets/clips/<id>.mp4, shown instead of the picture.
// machine = gym weight stack (no dumbbell limit). avoid = areas that rule the exercise out when you mark them as needing care.
const x = (id, name, o) => ({ id, name, needs: [], avoid: [], unit: 'lb', ...o });

export const EXERCISES = [
  x('squat-bench', 'Dumbbell squat to bench', { img: '0136', needs: ['bench'], cues: ['Feet shoulder-width, dumbbells by your sides.', 'Sit back until you lightly touch the bench.', 'Chest up, knees follow your toes. Stand tall.'] }),
  x('db-squat', 'Dumbbell squat', { img: '0130', avoid: ['knee'], cues: ['Feet shoulder-width, dumbbells by your sides.', 'Sit down between your heels, chest up.', 'Push the floor away to stand.'] }),
  x('db-deadlift', 'Dumbbell deadlift', { img: '0107', avoid: ['lower back'], cues: ['Soft knees, push your hips back.', 'Back flat, weights close to your legs. Lower to about mid-shin, or higher if your back starts to round.', 'Squeeze your glutes to stand up.'] }),
  x('glute-bridge', 'Glute bridge', { img: '0109', unit: 'bw', cues: ['Lie on your back, feet flat and close to your hips.', 'Lift your hips until your body is straight from knees to shoulders.', 'Squeeze for one second, lower slowly.'] }),
  x('flat-press', 'Dumbbell bench press, palms in', { img: '0055', needs: ['bench'], drawing: 'The drawing shows the palms facing forward. Turn yours to face each other.', cues: ['Turn your palms to face each other.', 'Elbows about 45 degrees from your body.', 'Lower slowly to chest height, press up without clanking.'] }),
  x('incline-press', 'Incline press, palms in', { img: '0059', needs: ['incline'], cues: ['Set the bench to a low incline.', 'Palms face each other the whole way.', 'Lower with control, stop if a shoulder pinches.'] }),
  x('push-up', 'Push-up', { img: '0077', unit: 'bw', avoid: ['shoulder'], cues: ['Body in one straight line.', 'Lower your chest, elbows angled back.', 'Put your hands on the bench to make it easier.'] }),
  x('one-arm-row', 'One-arm dumbbell row', { img: '0024', needs: ['bench'], perSide: true, oneHand: true, cues: ['One knee and hand on the bench, back flat.', 'Pull your elbow toward your hip.', 'Lower all the way. Do both sides.'] }),
  x('rear-raise', 'Lying rear delt raise', { img: '0023', needs: ['bench'], avoid: ['shoulder'], cues: ['Lie face down on the bench, light weights.', 'Raise your arms out to the sides, no swinging.', 'Stop at shoulder height.'] }),
  x('rear-lunge', 'Dumbbell reverse lunge', { img: '0129', avoid: ['knee'], perSide: true, cues: ['Step back and lower your back knee toward the floor.', 'Front heel stays down.', 'Push through the front foot to return.'] }),
  x('step-up', 'Dumbbell step-up', { img: '0137', needs: ['bench'], avoid: ['knee'], perSide: true, cues: ['Use a sturdy bench, whole foot on top.', 'Stand up through the top leg.', 'Step down slowly.'] }),
  x('hammer-curl', 'Hammer curl', { img: '0227', cues: ['Palms face each other.', 'Keep your elbows by your ribs.', 'Lower slowly, no swinging.'] }),
  x('db-curl', 'Dumbbell curl', { img: '0224', cues: ['Palms forward, elbows by your ribs.', 'Curl up without leaning back.', 'Lower slowly.'] }),
  x('triceps-ext', 'Lying triceps extension', { img: '0184', needs: ['bench'], avoid: ['shoulder'], cues: ['Upper arms stay pointing up.', 'Bend only your elbows.', 'Use light weights.'] }),
  x('kickback', 'Triceps kickback', { img: '0204', needs: ['bench'], perSide: true, oneHand: true, cues: ['Back flat, upper arm along your side.', 'Straighten your elbow fully.', 'Light weight, slow return.'] }),
  x('dead-bug', 'Dead bug', { art: 'deadBug', unit: 'bw', cues: ['Press your lower back into the floor.', 'Lower the opposite arm and leg slowly.', 'Breathe out as you reach. Reps are per side.'] }),
  x('crunch', 'Crunch, legs on bench', { img: '0291', unit: 'bw', avoid: ['lower back'], needs: ['bench'], cues: ['Calves on the bench.', 'Curl your ribs toward your hips.', 'Do not pull on your neck.'] }),
  x('side-plank', 'Side plank', { img: '0113', unit: 'sec', avoid: ['shoulder'], perSide: true, cues: ['Elbow under your shoulder.', 'Lift your hips into a straight line.', 'Enter the seconds you held in the reps box.'] }),
  // Gym machines and cables. needs 'gym' keeps them out of home plans.
  x('leg-press', 'Leg press', { img: '0127', needs: ['gym'], machine: true, avoid: ['knee'], cues: ['Back and hips flat on the pad.', 'Feet shoulder-width on the plate.', 'Press up without locking your knees. Lower slowly.'] }),
  x('leg-curl', 'Lying leg curl', { img: '0117', needs: ['gym'], machine: true, avoid: ['knee', 'lower back'], cues: ['Pad just above your heels, hips down.', 'Bend your knees to bring the pad up.', 'Lower slowly.'] }),
  x('seated-leg-curl', 'Seated leg curl', { img: '0119', needs: ['gym'], machine: true, avoid: ['knee'], cues: ['Sit back with the knee joint at the edge of the seat.', 'Pull your heels down and back.', 'Return slowly.'] }),
  x('chest-press', 'Chest press machine', { img: '0066', needs: ['gym'], machine: true, avoid: ['shoulder'], cues: ['Set the seat so the handles are at chest height.', 'Press forward without locking your elbows.', 'Come back slowly.'] }),
  x('lat-pulldown', 'Lat pulldown', { img: '0096', needs: ['gym'], machine: true, avoid: ['shoulder'], cues: ['Use the close grip handle, thighs under the pad.', 'Pull to your upper chest, elbows down.', 'Let it rise slowly.'] }),
  x('cable-row', 'Seated cable row', { img: '0025', needs: ['gym'], machine: true, avoid: ['lower back'], cues: ['Sit tall with soft knees.', 'Pull the handle to your stomach.', 'Reach forward slowly without rounding your back.'] }),
  x('cable-curl', 'Cable curl', { img: '0212', needs: ['gym'], machine: true, cues: ['Elbows by your ribs.', 'Curl up without leaning back.', 'Lower slowly.'] }),
  x('rope-curl', 'Rope hammer curl', { img: '0216', needs: ['gym'], machine: true, cues: ['Palms face each other on the rope.', 'Keep your elbows still.', 'Lower slowly.'] }),
  x('pushdown', 'Triceps pushdown', { img: '0205', needs: ['gym'], machine: true, cues: ['Elbows tucked by your sides.', 'Push down until your arms are straight.', 'Let the bar rise to about chest height.'] }),
  x('cable-crunch', 'Cable crunch', { img: '0288', needs: ['gym'], machine: true, avoid: ['lower back'], cues: ['Hold the rope by your head.', 'Curl your ribs toward your hips.', 'Do not pull with your arms.'] }),
  // Warm-up, cardio and cooldown
  x('walk', 'Easy treadmill walk', { art: 'walk', unit: 'min', needs: ['treadmill'], cues: ['Easy pace: you can talk in full sentences.', 'Flat or very slight incline.', 'Slow down or stop if you feel unwell.'] }),
  x('march', 'March in place', { art: 'march', unit: 'min', cues: ['Easy pace: you can talk in full sentences.', 'Swing your arms gently.'] }),
  x('arm-circles', 'Arm circles', { art: 'armCircles', unit: 'move', cues: ['Small circles first, then a bit bigger.', 'Stay below any point that pinches.'] }),
  x('knee-circles', 'Knee circles', { img: '0277', unit: 'move', cues: ['Hands on knees or hips, feet together.', 'Slow, small circles both ways.'] }),
  x('ankle-circles', 'Ankle circles', { img: '0270', unit: 'move', cues: ['Lift one foot and circle the ankle.', 'Both directions, both feet.'] }),
  x('air-squat', 'Bodyweight squat', { art: 'squat', unit: 'move', cues: ['Sit back as far as is comfortable.', 'Chest up, heels down.'] }),
  x('chest-stretch', 'Chest opener', { art: 'chest', unit: 'move', cues: ['Open your arms wide and squeeze your shoulder blades gently.', 'Breathe slowly. No forcing.'] }),
  x('ham-stretch', 'Hamstring stretch', { art: 'hamstring', unit: 'move', cues: ['Sit with one leg straight.', 'Lean forward from the hips until you feel a gentle stretch.'] }),
  x('calf-stretch', 'Calf stretch', { art: 'calf', unit: 'move', cues: ['Hands on a wall, one foot back.', 'Keep the back heel down.'] }),
  x('child-pose', "Child's pose", { art: 'child', unit: 'move', cues: ['Sit back toward your heels.', 'Rest your arms where they are comfortable and breathe.'] }),
];

export const byId = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));
