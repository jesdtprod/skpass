// Publish the shared header as styled HTML, before its interaction script runs.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export function renderHeader(source, css, radii, base) {
  const template = source.match(/template\.innerHTML = `([\s\S]*?)`;/)?.[1];
  if (!template) throw new Error("Shared header template not found");
  const markup = template
    .replace(/\$\{\s*base\.href\s*\}/g, base)
    .replace(/\$\{\s*new URL\("([^"]+)", base\)\.href\s*\}/g, (_, path) => base + path);
  if (markup.includes("${")) throw new Error("Unresolved header URL");
  const styles = radii + "\n" + css.replace(/^@import[^\n]*\n/gm, "");
  return `<template shadowrootmode="open"><style>${styles}</style><link rel="stylesheet" href="${base}css/modal-system.css">${markup}</template>`;
}

export function prerenderHeaders(root) {
  const source = readFileSync(join(root, "js/header.js"), "utf8");
  const css = readFileSync(join(root, "css/header.css"), "utf8");
  const radii = readFileSync(join(root, "css/radii.css"), "utf8");
  let count = 0;
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.name.endsWith(".html")) {
        const page = readFileSync(path, "utf8");
        const prefix = relative(dirname(path), root).split(sep).join("/");
        const base = prefix ? prefix + "/" : "./";
        const result = page.replace(/<skpass-header([^>]*)>\s*<\/skpass-header>/g, (_, attrs) => {
          count++;
          return `<skpass-header${attrs}>${renderHeader(source, css, radii, base)}</skpass-header>`;
        });
        if (result !== page) writeFileSync(path, result);
      }
    }
  }
  visit(root);
  return count;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../web/", import.meta.url));
  console.log(`Prerendered ${prerenderHeaders(root)} shared headers`);
}
