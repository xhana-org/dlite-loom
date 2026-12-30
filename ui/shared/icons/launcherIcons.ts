const EXT_PRIORITY: Record<string, number> = {
  webp: 4,
  svg: 3,
  png: 2,
  jpg: 1,
  jpeg: 1,
};

const rawAssets = import.meta.glob<string>("../assets/launcher-icons/*.{png,webp,jpg,jpeg,svg}", {
  eager: true,
  import: "default",
});

const iconsById = new Map<string, { url: string; priority: number }>();

for (const [path, url] of Object.entries(rawAssets)) {
  const match = /\/([^/]+)\.([^.]+)$/.exec(path);
  if (!match) continue;
  const id = match[1]!.toLowerCase();
  const ext = match[2]!.toLowerCase();
  const priority = EXT_PRIORITY[ext] ?? 0;
  const prev = iconsById.get(id);
  if (!prev || priority > prev.priority) {
    iconsById.set(id, { url, priority });
  }
}

/** Returns the bundled image URL for a built-in launcher icon id (e.g. "files", "diff", "plugin"). */
export function builtInLauncherIcon(id: string): string | null {
  return iconsById.get(id.toLowerCase())?.url ?? null;
}

/**
 * Resolves the launcher tile image URL for a home screen item.
 * Future custom plugin icons can be passed via `customIcon` and take precedence over built-ins.
 */
export function resolveLauncherIcon(
  address: string,
  kind: string,
  customIcon?: string | null,
): string | null {
  if (customIcon) return customIcon;
  if (kind === "files") return builtInLauncherIcon("files");
  if (kind === "diff") return builtInLauncherIcon("diff");
  if (kind === "plugin" && /^plugin\/?$/i.test(address.trim())) {
    return builtInLauncherIcon("plugin");
  }
  return null;
}
