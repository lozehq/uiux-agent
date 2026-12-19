import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { build, transform } from "esbuild";
import type { StyleCatalogStore } from "./catalog.js";
import { mapJsdelivrNpmPath } from "./vendor-bundler.js";

// Private, single-purpose decoration. The accessible panel stays in the shell's DOM.
const entry = `
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import SpotlightCard from 'vault:feature';
import css from 'vault:styles';
const host = document.getElementById('index-spotlight');
if (host && !host.shadowRoot) {
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css + '.spotlight-card { height:100%; box-sizing:border-box; padding:0; border-radius:inherit; }';
  const mount = document.createElement('div');
  mount.style.cssText = 'height:100%;border-radius:inherit';
  shadow.append(style, mount);
  const media = matchMedia('(pointer:fine) and (hover:hover) and (prefers-reduced-motion:no-preference)');
  let root;
  const update = () => {
    if (!media.matches) { root?.unmount(); root = null; return; }
    const light = document.documentElement.dataset.studioAppearance === 'porcelain';
    root ??= createRoot(mount);
    root.render(createElement(SpotlightCard, {
      theme: light ? 'light' : 'dark', spotlightColor: light ? '#18191b' : '#f2f1ec',
      intensity: light ? .09 : .08, borderGlow: .18, spotlightSize: 180,
      proximity: 8, smoothing: .14, ambient: false, flare: false, grain: 0,
      style: { '--spotlight-card-surface':'transparent', '--spotlight-card-border':'transparent', '--spotlight-card-shadow':'none' }
    }));
  };
  new MutationObserver(update).observe(document.documentElement, {attributes:true, attributeFilter:['data-studio-appearance']});
  media.addEventListener('change', update);
  update();
}`;

/** Build in memory from one indexed TS/CSS pair. No source path or output is caller-selectable. */
export async function buildStudioSpotlight(catalog: StyleCatalogStore, styleLibDir: string): Promise<string | null> {
  const item = catalog.getComponentDetail('reactbits/spotlightcard-ts-css', false);
  const tsx = item?.sourceFiles.find(f => f.fileName === 'SpotlightCard.tsx')?.content;
  const css = item?.sourceFiles.find(f => f.fileName === 'SpotlightCard.css')?.content;
  if (!tsx || !css) return null;
  const license = await readFile(join(styleLibDir, 'sources/reactbits/LICENSE.upstream.txt'), 'utf8');
  const styles = await transform(css, {loader:'css', minify:true});
  const out = await build({
    stdin: {contents: entry, sourcefile:'studio-index'}, bundle:true, minify:true, write:false,
    format:'esm', platform:'browser', jsx:'automatic', target:'es2022', sourcemap:false, logLevel:'silent',
    banner:{js:'/*!\n' + license.replaceAll('*/', '* /') + '\n*/'},
    plugins:[{name:'fixed-studio-feature', setup(builder) {
      builder.onResolve({filter:/^vault:(feature|styles)$/}, args => ({path:args.path, namespace:'feature'}));
      builder.onResolve({filter:/^\.\/SpotlightCard\.css$/, namespace:'feature'}, () => ({path:'vault:styles', namespace:'feature'}));
      builder.onResolve({filter:/^(react|react-dom\/client|react\/jsx-runtime)$/}, args => ({path:mapJsdelivrNpmPath(args.path), external:true}));
      builder.onLoad({filter:/^vault:feature$/, namespace:'feature'}, () => ({contents:tsx, loader:'tsx'}));
      builder.onLoad({filter:/^vault:styles$/, namespace:'feature'}, () => ({contents:styles.code, loader:'text'}));
    }}],
  });
  return out.outputFiles[0]?.text ?? null;
}
