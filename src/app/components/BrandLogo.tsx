"use client";

import { useState } from "react";

const logoSources = [
  "/logo/mergegaurd_logo.png",
  "/logo/mergegaurd_favicon.jpg",
];

export default function BrandLogo() {
  const [sourceIndex, setSourceIndex] = useState(0);
  const source = logoSources[sourceIndex];

  if (!source) {
    return (
      <span
        aria-hidden="true"
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950 text-sm font-bold text-white"
      >
        M
      </span>
    );
  }

  return (
    <img
      alt="MergeGuard logo"
      className="h-8 w-auto object-contain sm:h-9"
      height={36}
      onError={() => setSourceIndex((index) => index + 1)}
      src={source}
      width={36}
    />
  );
}
