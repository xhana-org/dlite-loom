import type { DialogGroup } from "../dialog";

export interface OpenSourceLicenseEntry {
  id: string;
  name: string;
  source: string;
  license: string;
  copyright: string;
  note?: string;
}

export interface LibraryLicenseEntry {
  name: string;
  license: string;
  source: string;
}

const MIT_TEXT =
  "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.";

/** Third-party assets bundled in DliteLoom (kept in sync with repository root `NOTICE`). */
export const OPEN_SOURCE_LICENSES: readonly OpenSourceLicenseEntry[] = [
  {
    id: "nerd-fonts",
    name: "Symbols Nerd Font Mono",
    source: "https://github.com/ryanoasis/nerd-fonts",
    license: "MIT License",
    copyright: "Copyright (c) 2014 Ryan L McIntyre",
    note: "Individual glyph sets retain their original licenses (Codicons & Font Awesome CC BY 4.0, Material Design Icons Apache-2.0, Pomicons & Weather Icons SIL OFL 1.1, others MIT).",
  },
  {
    id: "lobe-icons",
    name: "Lobe Icons",
    source: "https://github.com/lobehub/lobe-icons",
    license: "MIT License",
    copyright: "Copyright (c) 2023 LobeHub",
    note: "Used to identify agent and model providers.",
  },
  {
    id: "vscode-symbols",
    name: "Symbols (vscode-symbols)",
    source: "https://github.com/miguelsolorio/vscode-symbols",
    license: "MIT License",
    copyright: "Copyright (c) 2020-22 Miguel Solorio",
    note: "Used for file and folder icons.",
  },
];

/** Frontend runtime dependencies declared in `package.json`. */
export const OPEN_SOURCE_LIBRARIES: readonly LibraryLicenseEntry[] = [
  { name: "solid-js / @solidjs/web", license: "MIT", source: "https://solidjs.com" },
  { name: "@tauri-apps/api", license: "Apache-2.0 OR MIT", source: "https://github.com/tauri-apps/tauri" },
  { name: "@vanilla-extract/css & recipes", license: "MIT", source: "https://github.com/vanilla-extract-css/vanilla-extract" },
  { name: "@lucide/solid", license: "ISC", source: "https://lucide.dev" },
  { name: "shiki", license: "MIT", source: "https://github.com/shikijs/shiki" },
  { name: "markdown-it", license: "MIT", source: "https://github.com/markdown-it/markdown-it" },
  { name: "katex", license: "MIT", source: "https://katex.org" },
  { name: "mermaid", license: "MIT", source: "https://github.com/mermaid-js/mermaid" },
  { name: "@noble/curves & @noble/hashes", license: "MIT", source: "https://paulmillr.com/noble/" },
  { name: "nostr-tools", license: "Unlicense", source: "https://github.com/nbd-wtf/nostr-tools" },
  { name: "qr", license: "MIT OR Apache-2.0", source: "https://github.com/paulmillr/qr" },
];

export function licenseGroups(): DialogGroup[] {
  return [
    {
      id: "license-dliteloom",
      title: "DliteLoom",
      hint: "Apache-2.0 · Copyright 2026 xhana-org",
      items: [
        {
          kind: "note",
          id: "license-dliteloom-note",
          text: "Licensed under the Apache License, Version 2.0. This product includes the third-party open-source works listed below.",
        },
      ],
    },
    ...OPEN_SOURCE_LICENSES.map((entry): DialogGroup => ({
      id: `license-${entry.id}`,
      title: entry.name,
      hint: `${entry.license} · ${entry.copyright}`,
      items: [
        { kind: "note", id: `license-${entry.id}-src`, label: "Source", text: entry.source },
        ...(entry.note ? [{ kind: "note" as const, id: `license-${entry.id}-note`, text: entry.note }] : []),
        { kind: "note", id: `license-${entry.id}-body`, text: MIT_TEXT },
      ],
    })),
    {
      id: "license-libraries",
      title: "Open-Source Libraries",
      hint: "Frontend runtime dependencies bundled with the UI",
      items: OPEN_SOURCE_LIBRARIES.map((lib, idx) => ({
        kind: "note" as const,
        id: `license-lib-${idx}`,
        label: lib.name,
        text: `${lib.license} · ${lib.source}`,
      })),
    },
  ];
}
