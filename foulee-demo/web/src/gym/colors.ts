/** One colour per exercise (Cadence colour set), shared by the setup grid and the session pages. */
export const EX_COLORS = ['#A238FF', '#FF4FA3', '#3D8BFF', '#2EE6A6', '#FF8A3D', '#FFD23F'];
export const exColor = (i: number) => EX_COLORS[((i % EX_COLORS.length) + EX_COLORS.length) % EX_COLORS.length];
