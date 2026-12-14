const easing = "cubic-bezier(.22,.8,.22,1)";
const expand = { duration: 240, easing } as const;

export const motion = {
  feedback: "130ms ease",
  slide: `${expand.duration}ms ${easing}`,
  expand,
  enter: { duration: 180, easing },
  toggle: "380ms",
  spring: "cubic-bezier(.22,1.12,.32,1)",
  pulse: "1.2s ease-in-out",
} as const;
