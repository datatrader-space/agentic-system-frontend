// A pose model's 17 points are COCO's (nose, eyes, ears, shoulders, elbows, wrists, hips, knees, ankles); its skeleton
// lines are numbered from 1. Another number of points is drawn as points only. Imports nothing, so Training Data's Node
// tests read it as the browser does (ADM-1517: one copy for the live overlay and the camera try).
export const COCO_POINTS = 17;
export const COCO_SKELETON = Object.freeze([[16, 14], [14, 12], [17, 15], [15, 13], [12, 13], [6, 12], [7, 13], [6, 7], [6, 8],
  [7, 9], [8, 10], [9, 11], [2, 3], [1, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7]]);
// A point the model is less sure of than this is not drawn (nor a line to it): it is most often a guess at a hidden joint.
export const POINT_MIN_SCORE = 0.3;
