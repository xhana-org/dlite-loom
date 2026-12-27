import type { InitializeConfig } from "mermaid";
import { vars } from "./theme.css";

const { color, font, mermaid: mToken, scheme } = vars;

const cssVar = (token: string) => token.match(/^var\((--[^,)]+)/)?.[1] ?? token;

/**
 * Resolves the active CSS tokens into a Mermaid v13 config with literal values,
 * because diagrams render inside an isolated `<img src="data:image/svg+xml,...">`.
 * Surfaces and text follow `vars.color.*`; accent/point colors come from `vars.mermaid.*`.
 */
export function mermaidTheme(element: Element): InitializeConfig {
  const styles = getComputedStyle(element);
  const read = (token: string) => styles.getPropertyValue(cssVar(token)).trim();

  const bg = read(color.bg);
  const surface = read(color.surface);
  const surfaceLight = read(color.surfaceLight);
  const raised = read(color.raised);
  const hover = read(color.hover);
  const border = read(color.border);
  const text = read(color.text);
  const textMuted = read(color.textMuted);
  const onAccent = read(color.onAccent);
  const success = read(color.success);
  const danger = read(color.danger);

  const node = read(mToken.node);
  const line = read(mToken.line);
  const label = read(mToken.label);
  const cluster = read(mToken.cluster);
  const actor = read(mToken.actor);
  const note = read(mToken.note);

  const series = [node, line, actor, label, cluster, danger, success, textMuted];

  return {
    theme: "base",
    output: { cssVariables: false },
    themeVariables: {
      darkMode: read(scheme) === "dark",
      fontFamily: read(font.family.ui),
      fontSize: styles.fontSize,
      strokeWidth: 1.5,
      radius: 6,
      diamondRadius: 4,

      // Surfaces & text follow the app's base theme (`vars.color.*`)
      background: bg,
      primaryColor: surface,
      primaryTextColor: text,
      primaryBorderColor: node,
      secondaryColor: raised,
      secondaryTextColor: text,
      secondaryBorderColor: actor,
      tertiaryColor: surfaceLight,
      tertiaryTextColor: textMuted,
      tertiaryBorderColor: cluster,

      // Point colors follow `vars.mermaid.*`
      mainBkg: surface,
      nodeBorder: node,
      nodeTextColor: text,
      clusterBkg: surfaceLight,
      clusterBorder: cluster,
      titleColor: cluster,
      lineColor: line,
      arrowheadColor: line,
      defaultLinkColor: line,
      textColor: text,
      edgeLabelBackground: raised,
      flowchartEdgeLabelBackground: raised,
      flowchartEdgeLabelColor: label,

      // Sequence, notes & errors
      actorBkg: surface,
      actorBorder: actor,
      noteBkgColor: hover,
      noteTextColor: text,
      noteBorderColor: note,
      errorBkgColor: surface,
      errorTextColor: danger,

      // ER diagram (avoid classic white zero-circle & near-black alt rows)
      rowOdd: surface,
      rowEven: surfaceLight,
      erMarkerFill: bg,
      erEdgeLabelBackground: raised,
      erEdgeLabelColor: label,

      // Gantt (avoid base theme's literal red/black/white defaults)
      sectionBkgColor: surfaceLight,
      sectionBkgColor2: surface,
      altSectionBkgColor: bg,
      excludeBkgColor: surfaceLight,
      gridColor: border,
      taskBkgColor: surface,
      taskBorderColor: node,
      activeTaskBkgColor: hover,
      activeTaskBorderColor: line,
      doneTaskBkgColor: surfaceLight,
      doneTaskBorderColor: textMuted,
      critBkgColor: surface,
      critBorderColor: danger,
      critTextColor: danger,
      todayLineColor: danger,
      taskTextColor: text,
      taskTextOutsideColor: text,
      taskTextDarkColor: text,

      // Pie (avoid literal black slice stroke)
      pieStrokeColor: bg,
      pieOuterStrokeColor: border,
      pieSectionTextColor: onAccent,
      pieLegendTextColor: text,
      pieTitleTextColor: text,

      // Journey
      faceColor: label,

      // Categorical series (pie, xychart, gitGraph, mindmap, etc.)
      cScale: series,
      cScaleLabel: series.map(() => onAccent),
      borderColorArray: series,
      seriesColorArray: series,
      seriesTextColor: onAccent,
      plotColorArray: series,
      git: series,
      gitBranchLabel: series.map(() => onAccent),
    },
  };
}
