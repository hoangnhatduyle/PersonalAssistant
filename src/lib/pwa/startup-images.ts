/** CSS width, height and pixel ratio of the iPhones that get a navy launch image. */
const IPHONE_SCREENS = [
  [375, 667, 2],
  [414, 896, 2],
  [375, 812, 3],
  [414, 896, 3],
  [390, 844, 3],
  [393, 852, 3],
  [402, 874, 3],
  [420, 912, 3],
  [428, 926, 3],
  [430, 932, 3],
  [440, 956, 3],
] as const;

/** iOS shows a blank screen while a home-screen app starts unless an image matches the screen exactly. */
export const IOS_STARTUP_IMAGES = IPHONE_SCREENS.map(([width, height, ratio]) => ({
  url: `/splash/${width * ratio}x${height * ratio}.png`,
  media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
}));
